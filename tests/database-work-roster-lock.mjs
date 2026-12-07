import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createDatabaseFixture, applyArgs, assistanceArgs } from "./support/database-fixture.mjs";
import { openDatabase } from "../tools/admin/database.mjs";

// Migration 066 (#312): every path that gives a person work locks their
// current-season roster entry FOR SHARE before it reads their capabilities or
// clearance, and vitally_save_volunteer locks it FOR UPDATE before it reads
// their open work. A claim or an assignment and a Save that drops the role the
// work needs, at the same moment, never both land:
//   - the work first: Save waits on the entry, then refuses with OPEN_WORK;
//   - Save first: the claim or assignment waits on the entry, then is refused
//     on the saved roles.
// Each race runs the first call in a transaction of its own, as the signed-in
// caller, and holds it open; the second goes through the RPC and must be seen
// waiting behind that transaction's own connection (a waiter of another test
// file on the same server is never taken for ours) before the first commits.

const FORBIDDEN = "VT001";
const INVALID_TRANSITION = "VT004";
const INELIGIBLE = "VT006";
const DEADLOCK = "40P01";

const one = async (f, text, values) => (await f.sql(text, values)).rows[0];
const failure = (error) => `${error?.code} ${error?.message} ${error?.details ?? error?.detail ?? ""}`;
const rolesOf = async (f, personId) =>
  (
    await one(
      f,
      `select r.roles from public.roster_entries r
        join public.workspaces w on w.id=r.workspace_id and w.current_season=r.season
        where r.workspace_id=$1 and r.person_id=$2`,
      [f.workspaceId, personId],
    )
  ).roles;
const caseOf = (f, caseId) =>
  one(f, "select stage,preparer_id,revision from public.cases where id=$1", [caseId]);
const itemOf = (f, itemId) =>
  one(f, "select status,assignee_person_id,revision from public.assistance_items where id=$1", [itemId]);
const clientOf = async (f, caseId) =>
  (await one(f, "select coalesce(client_number::text,reference) as n from public.cases where id=$1", [caseId])).n;

// A Save of the volunteer that keeps everything but the roles: Greeter only,
// so the role the work needs goes. The certificates already confirmed stay
// ticked.
async function dropRolesArgs(f, personId) {
  const profile = await one(f, "select email,revision from public.volunteer_profiles where person_id=$1", [personId]);
  const certificates = (
    await f.sql(
      `select c.certificate from public.certificates c
        join public.workspaces w on w.id=c.workspace_id and w.current_season=c.season
        where c.workspace_id=$1 and c.person_id=$2 and c.status='confirmed' order by c.certificate`,
      [f.workspaceId, personId],
    )
  ).rows.map((row) => row.certificate);
  return {
    p_action_id: randomUUID(),
    p_volunteer_id: personId,
    p_expected_revision: Number(profile.revision),
    p_volunteer: {
      name: "Greer Ashdown",
      email: profile.email,
      phone: null,
      works: "on_site",
      languages: ["english"],
      otherLanguage: null,
      roles: ["greeter"],
      certificates,
      isNew: false,
      photoIdChecked: false,
    },
  };
}

// One call as SQL text (for the held transaction) and as an RPC (for the
// waiter).
const SQL = {
  vitally_save_volunteer: "select public.vitally_save_volunteer($1,$2,$3,$4::jsonb) as answer",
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
// by `secondClient` and must wait behind it. Returns the second's answer.
async function race(f, { first, firstUserId, second, secondClient }) {
  const held = await holdAs(firstUserId, first.sql);
  try {
    const pending = second.rpc(secondClient).then((answer) => answer);
    assert.equal(await seenWaiting(f, second.fn, held.pid), true, `${second.fn} waits on ${first.fn}`);
    await held.commit();
    const answer = await pending;
    assert.notEqual(answer.error?.code, DEADLOCK, failure(answer.error));
    return answer;
  } finally {
    await held.abort();
  }
}

function refusedForOpenWork(error, label) {
  assert.equal(error?.code, INVALID_TRANSITION, failure(error));
  assert.equal(error.message, "OPEN_WORK");
  assert.deepEqual(JSON.parse(error.details), [label]);
}

test("a claim or an assignment and a Save that drops its role never both land (066)", async (t) => {
  const f = await createDatabaseFixture();
  const sc = f.siteCoordinator;
  const scUserId = f.siteCoordinatorUserId;
  let n = 0;
  const staff = (capabilities) => {
    n += 1;
    return f.staff({ key: `roster_lock_${n}`, name: `Robin Lockwood ${n}`, capabilities });
  };
  const claimPreparation = async (caseId) =>
    call(
      "vitally_apply_action",
      applyArgs({ caseId, revision: Number((await caseOf(f, caseId)).revision), type: "CLAIM_PREPARATION" }),
    );
  const assignPreparer = async (caseId, personId) =>
    call(
      "vitally_apply_action",
      applyArgs({
        caseId,
        revision: Number((await caseOf(f, caseId)).revision),
        type: "ASSIGN_CASE",
        payload: { slot: "preparer", personId, expectedHolderId: null },
      }),
    );
  const claimHelp = async (itemId) =>
    call(
      "vitally_assistance_action",
      assistanceArgs({ itemId, revision: Number((await itemOf(f, itemId)).revision), type: "CLAIM" }),
    );
  const save = async (personId) => call("vitally_save_volunteer", await dropRolesArgs(f, personId));
  try {
    await t.test("preparation claimed first: Save waits, then OPEN_WORK", async () => {
      const member = await staff(["prepare"]);
      const caseId = await f.readyCase();
      const { error } = await race(f, {
        first: await claimPreparation(caseId),
        firstUserId: member.userId,
        second: await save(member.personId),
        secondClient: sc,
      });
      refusedForOpenWork(error, `preparing client ${await clientOf(f, caseId)}`);
      assert.deepEqual(await rolesOf(f, member.personId), ["preparer"]);
      assert.equal((await caseOf(f, caseId)).preparer_id, member.personId);
    });

    await t.test("Save first, then the preparation claim: the claim waits, then INELIGIBLE", async () => {
      const member = await staff(["prepare"]);
      const caseId = await f.readyCase();
      const { error } = await race(f, {
        first: await save(member.personId),
        firstUserId: scUserId,
        second: await claimPreparation(caseId),
        secondClient: member.client,
      });
      assert.equal(error?.code, INELIGIBLE, failure(error));
      assert.deepEqual(await rolesOf(f, member.personId), ["greeter"]);
      const after = await caseOf(f, caseId);
      assert.deepEqual([after.stage, after.preparer_id], ["preparation_ready", null]);
    });

    await t.test("assigned first: Save waits, then OPEN_WORK", async () => {
      const member = await staff(["prepare"]);
      const caseId = await f.readyCase();
      const { error } = await race(f, {
        first: await assignPreparer(caseId, member.personId),
        firstUserId: scUserId,
        second: await save(member.personId),
        secondClient: sc,
      });
      refusedForOpenWork(error, `preparing client ${await clientOf(f, caseId)}`);
      assert.deepEqual(await rolesOf(f, member.personId), ["preparer"]);
      assert.equal((await caseOf(f, caseId)).preparer_id, member.personId);
    });

    await t.test("Save first, then the assignment: Assign waits, then INELIGIBLE", async () => {
      const member = await staff(["prepare"]);
      const caseId = await f.readyCase();
      const { error } = await race(f, {
        first: await save(member.personId),
        firstUserId: scUserId,
        second: await assignPreparer(caseId, member.personId),
        secondClient: sc,
      });
      assert.equal(error?.code, INELIGIBLE, failure(error));
      assert.deepEqual(await rolesOf(f, member.personId), ["greeter"]);
      const after = await caseOf(f, caseId);
      assert.deepEqual([after.stage, after.preparer_id], ["preparation_ready", null]);
    });

    await t.test("help request claimed first: Save waits, then OPEN_WORK", async () => {
      const member = await staff(["assist"]);
      const { itemId } = await f.seedAssistance();
      const { error } = await race(f, {
        first: await claimHelp(itemId),
        firstUserId: member.userId,
        second: await save(member.personId),
        secondClient: sc,
      });
      refusedForOpenWork(error, "a help request");
      assert.deepEqual(await rolesOf(f, member.personId), ["intaker"]);
      assert.equal((await itemOf(f, itemId)).assignee_person_id, member.personId);
    });

    await t.test("Save first, then the help request claim: the claim waits, then FORBIDDEN", async () => {
      const member = await staff(["assist"]);
      const { itemId } = await f.seedAssistance();
      const { error } = await race(f, {
        first: await save(member.personId),
        firstUserId: scUserId,
        second: await claimHelp(itemId),
        secondClient: member.client,
      });
      assert.equal(error?.code, FORBIDDEN, failure(error));
      assert.deepEqual(await rolesOf(f, member.personId), ["greeter"]);
      const after = await itemOf(f, itemId);
      assert.deepEqual([after.status, after.assignee_person_id], ["open", null]);
    });
  } finally {
    await f.close();
  }
});
