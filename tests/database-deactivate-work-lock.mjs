import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createDatabaseFixture, applyArgs, assistanceArgs } from "./support/database-fixture.mjs";
import { openDatabase } from "../tools/admin/database.mjs";

// Migration 067 (#318): vitally_deactivate_account locks the person's
// membership and current-season roster entry FOR UPDATE before the account and
// their open work. A claim (which holds its membership FOR SHARE) or an Assign
// (which holds the assignee's entry FOR SHARE, 066) and a Deactivate of that
// person, at the same moment, never leave a deactivated account holding work:
//   - the work first: Deactivate waits, then refuses with OPEN_WORK;
//   - Deactivate first: the claim waits on its membership, then FORBIDDEN; the
//     Assign waits on the entry, then INELIGIBLE (the account isn't active).
// Start next season (unchanged) is raced the same way: its table locks and
// counts see an Assign or a help request claim that came first, and a claim
// that comes after waits on the membership it deactivates.
// Each race runs the first call in a transaction of its own, as the signed-in
// caller, and holds it open; the second goes through the RPC and must be seen
// waiting behind that transaction's own connection before the first commits.

const FORBIDDEN = "VT001";
const INVALID_TRANSITION = "VT004";
const INELIGIBLE = "VT006";
const DEADLOCK = "40P01";

const one = async (f, text, values) => (await f.sql(text, values)).rows[0];
const failure = (error) => `${error?.code} ${error?.message} ${error?.details ?? error?.detail ?? ""}`;
const caseOf = (f, caseId) =>
  one(f, "select stage,preparer_id,revision from public.cases where id=$1", [caseId]);
const itemOf = (f, itemId) =>
  one(f, "select status,assignee_person_id,revision from public.assistance_items where id=$1", [itemId]);
const clientOf = async (f, caseId) =>
  (await one(f, "select coalesce(client_number::text,reference) as n from public.cases where id=$1", [caseId])).n;
// The person's account status and whether their membership is active.
const signInOf = (f, personId) =>
  one(
    f,
    `select a.status,a.revision,m.active from public.accounts a
      join public.memberships m on m.workspace_id=a.workspace_id and m.user_id=a.user_id
      where a.workspace_id=$1 and a.person_id=$2`,
    [f.workspaceId, personId],
  );
const seasonOf = async (f) =>
  Number((await one(f, "select current_season from public.workspaces where id=$1", [f.workspaceId])).current_season);
// A help request with no case: it carries over a season start, so Start next
// season doesn't count it while it is open.
const caselessHelp = async (f) =>
  (
    await one(
      f,
      `insert into public.assistance_items(workspace_id,case_id,title,status,revision,assignee_person_id,language,contact_preference)
       values($1,null,$2,'open',1,null,$3,$4) returning id`,
      [f.workspaceId, f.sampleAssistance.title, f.sampleAssistance.language, f.sampleAssistance.contactPreference],
    )
  ).id;

// One call as SQL text (for the held transaction) and as an RPC (for the
// waiter).
const SQL = {
  vitally_deactivate_account: "select public.vitally_deactivate_account($1,$2,$3) as answer",
  vitally_start_next_season: "select public.vitally_start_next_season($1,$2::smallint,$3::smallint) as answer",
  vitally_apply_action: "select public.vitally_apply_action($1,$2,$3,$4,$5::jsonb) as answer",
  vitally_assistance_action: "select public.vitally_assistance_action($1,$2,$3,$4,$5) as answer",
};
const call = (fn, args) => ({
  fn,
  sql: { text: SQL[fn], values: Object.values(args) },
  rpc: (client) => client.rpc(fn, args),
});

// The first call, in an open transaction as `userId`: its locks are held
// until `commit`.
async function holdAs(userId, { text, values }) {
  const db = await openDatabase({ kind: "test" });
  let open = false;
  try {
    const pid = (await db.query("select pg_backend_pid() as pid")).rows[0].pid;
    await db.query("begin");
    open = true;
    await db.query("select set_config('request.jwt.claims',$1,true)", [
      JSON.stringify({ sub: userId, role: "authenticated" }),
    ]);
    await db.query("set local role authenticated");
    const answer = (await db.query(text, values)).rows[0].answer;
    const finish = async (statement) => {
      if (!open) return;
      open = false;
      try {
        await db.query(statement);
      } finally {
        await db.end();
      }
    };
    return { pid, answer, commit: () => finish("commit"), abort: () => finish("rollback") };
  } catch (error) {
    if (open) await db.query("rollback").catch(() => {});
    await db.end();
    throw error;
  }
}

// Only a waiter blocked by our own held connection counts, so a waiter of
// another test file on the same server is never taken for ours.
async function seenWaiting(f, fn, blockerPid) {
  for (let i = 0; i < 100; i += 1) {
    const { w } = await one(
      f,
      `select exists(select 1 from pg_stat_activity where wait_event_type='Lock' and query ilike $1
        and $2 = any(pg_blocking_pids(pid))) as w`,
      [`%${fn}%`, blockerPid],
    );
    if (w) return true;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return false;
}

// `first` runs as `firstUserId` and holds its transaction; `second` is sent
// by `secondClient` and must wait behind it. Returns both answers.
async function race(f, { first, firstUserId, second, secondClient }) {
  const held = await holdAs(firstUserId, first.sql);
  try {
    const pending = second.rpc(secondClient).then((answer) => answer);
    assert.equal(await seenWaiting(f, second.fn, held.pid), true, `${second.fn} waits on ${first.fn}`);
    await held.commit();
    const answer = await pending;
    assert.notEqual(answer.error?.code, DEADLOCK, failure(answer.error));
    return { first: held.answer, second: answer };
  } finally {
    await held.abort();
  }
}

function refusedForOpenWork(error, label) {
  assert.equal(error?.code, INVALID_TRANSITION, failure(error));
  assert.equal(error.message, "OPEN_WORK");
  assert.deepEqual(JSON.parse(error.details), [label]);
}

function refusedAsUnfinished(error, counts) {
  assert.equal(error?.code, INVALID_TRANSITION, failure(error));
  assert.equal(error.message, "SEASON_NOT_FINISHED");
  assert.deepEqual(JSON.parse(error.details), counts);
}

const calls = (f) => ({
  claimPreparation: async (caseId) =>
    call(
      "vitally_apply_action",
      applyArgs({ caseId, revision: Number((await caseOf(f, caseId)).revision), type: "CLAIM_PREPARATION" }),
    ),
  assignPreparer: async (caseId, personId) =>
    call(
      "vitally_apply_action",
      applyArgs({
        caseId,
        revision: Number((await caseOf(f, caseId)).revision),
        type: "ASSIGN_CASE",
        payload: { slot: "preparer", personId, expectedHolderId: null },
      }),
    ),
  claimHelp: async (itemId) =>
    call(
      "vitally_assistance_action",
      assistanceArgs({ itemId, revision: Number((await itemOf(f, itemId)).revision), type: "CLAIM" }),
    ),
  deactivate: async (personId) =>
    call("vitally_deactivate_account", {
      p_action_id: randomUUID(),
      p_volunteer_id: personId,
      p_expected_revision: Number((await signInOf(f, personId)).revision),
    }),
  startNextSeason: async () => {
    const season = await seasonOf(f);
    return call("vitally_start_next_season", {
      p_action_id: randomUUID(),
      p_expected_season: season,
      p_typed_year: season + 1,
    });
  },
});

test("a claim or an assignment and a Deactivate of that person never both land (067)", async (t) => {
  const f = await createDatabaseFixture();
  const sc = f.siteCoordinator;
  const scUserId = f.siteCoordinatorUserId;
  const { claimPreparation, assignPreparer, deactivate } = calls(f);
  let n = 0;
  const preparer = () => {
    n += 1;
    return f.staff({ key: `deactivate_lock_${n}`, name: `Dana Lockhart ${n}`, capabilities: ["prepare"] });
  };
  try {
    await t.test("preparation claimed first: Deactivate waits, then OPEN_WORK", async () => {
      const member = await preparer();
      const caseId = await f.readyCase();
      const { second } = await race(f, {
        first: await claimPreparation(caseId),
        firstUserId: member.userId,
        second: await deactivate(member.personId),
        secondClient: sc,
      });
      refusedForOpenWork(second.error, `preparing client ${await clientOf(f, caseId)}`);
      const signIn = await signInOf(f, member.personId);
      assert.deepEqual([signIn.status, signIn.active], ["active", true]);
      assert.equal((await caseOf(f, caseId)).preparer_id, member.personId);
    });

    await t.test("Deactivate first, then the preparation claim: the claim waits, then FORBIDDEN", async () => {
      const member = await preparer();
      const caseId = await f.readyCase();
      const { first, second } = await race(f, {
        first: await deactivate(member.personId),
        firstUserId: scUserId,
        second: await claimPreparation(caseId),
        secondClient: member.client,
      });
      assert.equal(first.status, "deactivated");
      assert.equal(second.error?.code, FORBIDDEN, failure(second.error));
      const signIn = await signInOf(f, member.personId);
      assert.deepEqual([signIn.status, signIn.active], ["deactivated", false]);
      const after = await caseOf(f, caseId);
      assert.deepEqual([after.stage, after.preparer_id], ["preparation_ready", null]);
    });

    await t.test("assigned first: Deactivate waits, then OPEN_WORK", async () => {
      const member = await preparer();
      const caseId = await f.readyCase();
      const { second } = await race(f, {
        first: await assignPreparer(caseId, member.personId),
        firstUserId: scUserId,
        second: await deactivate(member.personId),
        secondClient: sc,
      });
      refusedForOpenWork(second.error, `preparing client ${await clientOf(f, caseId)}`);
      const signIn = await signInOf(f, member.personId);
      assert.deepEqual([signIn.status, signIn.active], ["active", true]);
      assert.equal((await caseOf(f, caseId)).preparer_id, member.personId);
    });

    await t.test("Deactivate first, then the assignment: Assign waits, then INELIGIBLE", async () => {
      const member = await preparer();
      const caseId = await f.readyCase();
      const { first, second } = await race(f, {
        first: await deactivate(member.personId),
        firstUserId: scUserId,
        second: await assignPreparer(caseId, member.personId),
        secondClient: sc,
      });
      assert.equal(first.status, "deactivated");
      assert.equal(second.error?.code, INELIGIBLE, failure(second.error));
      const signIn = await signInOf(f, member.personId);
      assert.deepEqual([signIn.status, signIn.active], ["deactivated", false]);
      const after = await caseOf(f, caseId);
      assert.deepEqual([after.stage, after.preparer_id], ["preparation_ready", null]);
    });
  } finally {
    await f.close();
  }
});

// A start is one-way, and work left behind refuses every later start, so each
// race has its own fixture.
test("Start next season never deactivates someone given work at the same moment", async (t) => {
  await t.test("assigned first: the start waits, then SEASON_NOT_FINISHED", async () => {
    const f = await createDatabaseFixture();
    try {
      const { assignPreparer, startNextSeason } = calls(f);
      const season = await seasonOf(f);
      const member = await f.staff({ key: "start_lock_assign", name: "Dana Lockhart", capabilities: ["prepare"] });
      const caseId = await f.readyCase();
      const { second } = await race(f, {
        first: await assignPreparer(caseId, member.personId),
        firstUserId: f.siteCoordinatorUserId,
        second: await startNextSeason(),
        secondClient: f.siteCoordinator,
      });
      refusedAsUnfinished(second.error, { openCases: 1, openFollowups: 0, claimedHelp: 0, unclaimedHelpOnCases: 0 });
      assert.equal(await seasonOf(f), season);
      const signIn = await signInOf(f, member.personId);
      assert.deepEqual([signIn.status, signIn.active], ["active", true]);
      assert.equal((await caseOf(f, caseId)).preparer_id, member.personId);
    } finally {
      await f.close();
    }
  });

  await t.test("help request claimed first: the start waits, then SEASON_NOT_FINISHED", async () => {
    const f = await createDatabaseFixture();
    try {
      const { claimHelp, startNextSeason } = calls(f);
      const season = await seasonOf(f);
      const member = await f.staff({ key: "start_lock_claim", name: "Dana Lockhart", capabilities: ["assist"] });
      const itemId = await caselessHelp(f);
      const { second } = await race(f, {
        first: await claimHelp(itemId),
        firstUserId: member.userId,
        second: await startNextSeason(),
        secondClient: f.siteCoordinator,
      });
      refusedAsUnfinished(second.error, { openCases: 0, openFollowups: 0, claimedHelp: 1, unclaimedHelpOnCases: 0 });
      assert.equal(await seasonOf(f), season);
      const signIn = await signInOf(f, member.personId);
      assert.deepEqual([signIn.status, signIn.active], ["active", true]);
      assert.equal((await itemOf(f, itemId)).assignee_person_id, member.personId);
    } finally {
      await f.close();
    }
  });

  await t.test("the start first, then the help request claim: the claim waits, then FORBIDDEN", async () => {
    const f = await createDatabaseFixture();
    try {
      const { claimHelp, startNextSeason } = calls(f);
      const season = await seasonOf(f);
      const member = await f.staff({ key: "start_lock_late", name: "Dana Lockhart", capabilities: ["assist"] });
      const itemId = await caselessHelp(f);
      const { first, second } = await race(f, {
        first: await startNextSeason(),
        firstUserId: f.siteCoordinatorUserId,
        second: await claimHelp(itemId),
        secondClient: member.client,
      });
      assert.equal(first.season, season + 1);
      assert.equal(second.error?.code, FORBIDDEN, failure(second.error));
      const signIn = await signInOf(f, member.personId);
      assert.deepEqual([signIn.status, signIn.active], ["deactivated", false]);
      const after = await itemOf(f, itemId);
      assert.deepEqual([after.status, after.assignee_person_id], ["open", null]);
    } finally {
      await f.close();
    }
  });
});
