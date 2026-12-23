import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createDatabaseFixture, applyArgs } from "./support/database-fixture.mjs";
import { openDatabase } from "../tools/admin/database.mjs";

// Realtime while paused_gate raises (design Open Questions, refinement 5),
// observed once, not asserted: database-quick run 50900768557 on e785ff5
// (tests/database-pause-realtime-observation.mjs, removed afterwards). A
// preparer subscribed to cases and workspaces UPDATEs; the site coordinator
// paused; the owner changed a case the preparer can read. The preparer got
// nothing for that change: no payload, no error, and no status change (the
// channel stayed SUBSCRIBED). The change was not replayed after resume. The
// workspaces UPDATE for the pause and the one for the resume both arrived, a
// staff member of an open workspace still got its own case change after the
// paused one, and after resume the preparer's same channel delivered the next
// case change. So a paused window keeps its channel and learns of the resume
// through workspaces; no connection notice is raised by the gate.

// OpenSpec change add-pause-service (design D1, D2, D5), migration 072 §1-§4:
// while a workspace is paused, its members' actions are refused with PAUSED
// (VT010) and their reads of gated tables are refused too, a read that meets
// no rows still returns [], and workspaces and memberships stay readable.
// Another workspace is untouched. In this file the pause is written by SQL;
// the RPCs come later in 072.

const one = async (f, text, values) => (await f.sql(text, values)).rows[0];
const pause = (f) => f.sql("update public.workspaces set paused_at=now() where id=$1", [f.workspaceId]);
const unpause = (f) => f.sql("update public.workspaces set paused_at=null where id=$1", [f.workspaceId]);
const caseRow = (f, caseId) =>
  one(f, "select stage,revision from public.cases where id=$1 and workspace_id=$2", [caseId, f.workspaceId]);
// vitally_apply_action called directly: f.act reads the case first, and that
// read is refused too while paused.
const claim = (f, caseId, revision) =>
  f.preparer.rpc("vitally_apply_action", {
    p_action_id: randomUUID(),
    p_case_id: caseId,
    p_expected_revision: revision,
    p_type: "CLAIM_PREPARATION",
    p_payload: {},
  });

test("pause service: the gate and the read policies", async (t) => {
  const f = await createDatabaseFixture();
  try {
    const caseId = await f.readyCase();
    // A submitted case in the other workspace of this run.
    const foreignCase = await f.draftCase(f.outsider);
    await f.act(f.outsider, foreignCase.caseId, "SUBMIT", { confirmed: true });
    const before = await caseRow(f, caseId);
    // The zero-row read below relies on this workspace having no documents.
    assert.equal(
      (await one(f, "select count(*)::int as n from public.documents where workspace_id=$1", [f.workspaceId])).n,
      0,
    );

    await pause(f);
    try {
      await t.test("paused: an action is refused", async () => {
        const { data, error } = await claim(f, caseId, Number(before.revision));
        assert.equal(data, null);
        assert.equal(error?.message, "PAUSED");
        assert.equal(error?.code, "VT010");
        assert.deepEqual(await caseRow(f, caseId), before);
      });

      await t.test("paused: creating a case is refused", async () => {
        const { data, error } = await f.applicantB.rpc("vitally_create_case", {
          p_action_id: randomUUID(),
          p_mode: "client",
          p_answers: {},
        });
        assert.equal(data, null);
        assert.equal(error?.message, "PAUSED");
        const { n } = await one(
          f,
          "select count(*)::int as n from public.cases where workspace_id=$1 and owner_user_id=$2",
          [f.workspaceId, f.applicantBUserId],
        );
        assert.equal(n, 0);
      });

      await t.test("paused: a direct read with rows is refused", async () => {
        const { data, error } = await f.preparer.from("cases").select("id");
        assert.equal(data, null);
        assert.match(error?.message ?? "", /PAUSED/);
      });

      await t.test("paused: a read with no rows returns []", async () => {
        // applicantB has no case, and this workspace has no documents.
        const { data, error } = await f.applicantB.from("documents").select("id");
        assert.equal(error, null);
        assert.deepEqual(data, []);
      });

      await t.test("paused: workspaces and memberships stay readable", async () => {
        const workspaces = await f.preparer.from("workspaces").select("id,paused_at");
        assert.equal(workspaces.error, null);
        assert.equal(workspaces.data.length, 1);
        assert.equal(workspaces.data[0].id, f.workspaceId);
        assert.notEqual(workspaces.data[0].paused_at, null);
        const memberships = await f.preparer.from("memberships").select("workspace_id,active");
        assert.equal(memberships.error, null);
        assert.ok(memberships.data.some((row) => row.workspace_id === f.workspaceId && row.active));
      });

      await t.test("open workspace unaffected", async () => {
        const { data, error } = await f.foreignStaff.from("cases").select("id,workspace_id");
        assert.equal(error, null);
        assert.ok(data.some((row) => row.id === foreignCase.caseId));
        assert.ok(data.every((row) => row.workspace_id === f.foreignWorkspaceId));
        const people = await f.foreignStaff.from("people").select("id");
        assert.equal(people.error, null);
        assert.ok(people.data.some((row) => row.id === f.foreignStaffId));
      });
    } finally {
      await unpause(f);
    }

    await t.test("unpaused: everything as before", async () => {
      const { error } = await claim(f, caseId, Number(before.revision));
      assert.equal(error, null);
      assert.notDeepEqual(await caseRow(f, caseId), before);
      const read = await f.preparer.from("cases").select("id");
      assert.equal(read.error, null);
      assert.ok(read.data.some((row) => row.id === caseId));
    });
  } finally {
    await f.close();
  }
});


// ---------------------------------------------------------------------------
// 072 §5 (design D4, D5, D7, D11): the pause, resume and state RPCs and the
// break-glass resume. Each concurrency test holds one call in a transaction
// of its own and ties the waiter to that transaction's connection with
// pg_blocking_pids, so a waiter of another test file is never taken for ours.

const DEADLOCK = "40P01";
const failure = (error) => `${error?.code} ${error?.message} ${error?.details ?? error?.detail ?? ""}`;
const PAUSE_SQL = "select public.vitally_pause_service() as answer";
const CLAIM_SQL = "select public.vitally_apply_action($1,$2,$3,$4,$5::jsonb) as answer";
const seasonKey = (f) => [f.workspaceId];
const SEASON_LOCK = "select pg_advisory_xact_lock(hashtextextended($1::text,0))";
const pausesOf = async (f) =>
  (
    await f.sql(
      `select paused_by_person_id,paused_at,resumed_by_person_id,resumed_at,resumed_by_break_glass
        from public.service_pauses where workspace_id=$1 order by paused_at`,
      [f.workspaceId],
    )
  ).rows;
const openPauses = async (f) => (await pausesOf(f)).filter((row) => row.resumed_at === null);
const pausedAtOf = async (f) =>
  (await one(f, "select paused_at from public.workspaces where id=$1", [f.workspaceId])).paused_at;
const nameOf = async (f, personId) =>
  (await one(f, "select name from public.people where id=$1 and workspace_id=$2", [personId, f.workspaceId])).name;
const rpcOk = async (promise) => {
  const { data, error } = await promise;
  assert.equal(error, null, failure(error));
  return data;
};
const pauseBy = (client) => client.rpc("vitally_pause_service");
const resumeBy = (client) => client.rpc("vitally_resume_service");
const stateOf = (client) => client.rpc("vitally_service_state");
const claimArgs = async (f, caseId) =>
  Object.values(
    applyArgs({ caseId, revision: Number((await caseRow(f, caseId)).revision), type: "CLAIM_PREPARATION" }),
  );

// A transaction on its own connection, as `userId` (or as the owner when
// userId is null). Its locks are held until commit or abort.
async function openAs(userId) {
  const db = await openDatabase({ kind: "test" });
  const pid = (await db.query("select pg_backend_pid() as pid")).rows[0].pid;
  await db.query("begin");
  await db.query("set local statement_timeout='20s'");
  if (userId) {
    await db.query("select set_config('request.jwt.claims',$1,true)", [
      JSON.stringify({ sub: userId, role: "authenticated" }),
    ]);
    await db.query("set local role authenticated");
  }
  let open = true;
  const finish = async (statement) => {
    if (!open) return;
    open = false;
    try {
      await db.query(statement);
    } finally {
      await db.end();
    }
  };
  return { db, pid, commit: () => finish("commit"), abort: () => finish("rollback").catch(() => {}) };
}

// The backend pid of a statement matching `fn` that waits on a lock held by
// `blockerPid`, or null if none is seen within ten seconds.
async function waiterOf(f, fn, blockerPid) {
  for (let i = 0; i < 100; i += 1) {
    const row = await one(
      f,
      `select pid from pg_stat_activity where wait_event_type='Lock' and query ilike $1
        and $2 = any(pg_blocking_pids(pid)) limit 1`,
      [`%${fn}%`, blockerPid],
    );
    if (row) return row.pid;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  return null;
}

test("pause service: pause, resume, state and break-glass", async (t) => {
  const f = await createDatabaseFixture();
  const sc = f.siteCoordinator;
  try {
    const admin = await f.staff({ key: "pause_admin", name: "Morgan Hale", capabilities: ["admin"] });
    const secondSc = await f.staff({
      key: "pause_second_sc",
      name: "Quinn Arden",
      capabilities: ["admin"],
      siteCoordinator: true,
    });
    const scName = await nameOf(f, f.siteCoordinatorId);

    await t.test("state: open workspace, by access", async () => {
      const preparer = await rpcOk(stateOf(f.preparer));
      assert.deepEqual(preparer, {
        paused: false,
        pausedAt: null,
        pausedByName: null,
        canResume: false,
        access: "staff",
      });
      const coordinator = await rpcOk(stateOf(sc));
      assert.equal(coordinator.canResume, true);
      assert.equal(coordinator.access, "staff");
      const client = await rpcOk(stateOf(f.applicantA));
      assert.equal(client.canResume, false);
      assert.equal(client.access, "applicant");
      const { data, error } = await stateOf(f.unapproved);
      assert.equal(data, null);
      assert.equal(error?.message, "FORBIDDEN");
    });

    await t.test("pause: refused for an admin who isn't a site coordinator, a preparer and a client", async () => {
      for (const client of [admin.client, f.preparer, f.applicantA]) {
        const { data, error } = await pauseBy(client);
        assert.equal(data, null);
        assert.equal(error?.message, "FORBIDDEN");
      }
      assert.equal(await pausedAtOf(f), null);
      assert.deepEqual(await pausesOf(f), []);
    });

    await t.test("pause: a site coordinator pauses", async () => {
      const state = await rpcOk(pauseBy(sc));
      assert.equal(state.paused, true);
      assert.notEqual(state.pausedAt, null);
      assert.equal(state.pausedByName, scName);
      assert.equal(state.canResume, true);
      assert.equal(state.access, "staff");
      const open = await openPauses(f);
      assert.equal(open.length, 1);
      assert.equal(open[0].paused_by_person_id, f.siteCoordinatorId);
      assert.notEqual(await pausedAtOf(f), null);
    });

    await t.test("pause: twice records once", async () => {
      const first = await rpcOk(stateOf(sc));
      const again = await rpcOk(pauseBy(sc));
      assert.equal(again.paused, true);
      assert.equal(again.pausedAt, first.pausedAt);
      assert.equal((await pausesOf(f)).length, 1);
    });

    await t.test("state: preparer can't resume, site coordinator can", async () => {
      const preparer = await rpcOk(stateOf(f.preparer));
      assert.equal(preparer.paused, true);
      assert.equal(preparer.pausedByName, scName);
      assert.equal(preparer.canResume, false);
      const coordinator = await rpcOk(stateOf(sc));
      assert.equal(coordinator.canResume, true);
      const { data, error } = await resumeBy(f.preparer);
      assert.equal(data, null);
      assert.equal(error?.message, "FORBIDDEN");
      assert.notEqual(await pausedAtOf(f), null);
    });

    await t.test("state: a client gets no time or name while paused, staff get both", async () => {
      const client = await rpcOk(stateOf(f.applicantA));
      assert.deepEqual(client, {
        paused: true,
        pausedAt: null,
        pausedByName: null,
        canResume: false,
        access: "applicant",
      });
      const preparer = await rpcOk(stateOf(f.preparer));
      assert.equal(preparer.paused, true);
      assert.notEqual(preparer.pausedAt, null);
      assert.equal(preparer.pausedByName, scName);
    });

    await t.test("resume: closes the record", async () => {
      const state = await rpcOk(resumeBy(sc));
      assert.deepEqual(state, {
        paused: false,
        pausedAt: null,
        pausedByName: null,
        canResume: true,
        access: "staff",
      });
      const rows = await pausesOf(f);
      assert.equal(rows.length, 1);
      assert.equal(rows[0].resumed_by_person_id, f.siteCoordinatorId);
      assert.notEqual(rows[0].resumed_at, null);
      assert.equal(rows[0].resumed_by_break_glass, false);
      assert.equal(await pausedAtOf(f), null);
      // Resuming an open workspace changes nothing.
      assert.equal((await rpcOk(resumeBy(sc))).paused, false);
      assert.equal((await pausesOf(f)).length, 1);
      const caseId = await f.readyCase();
      const { error } = await claim(f, caseId, Number((await caseRow(f, caseId)).revision));
      assert.equal(error, null, failure(error));
    });

    await t.test("pause: two at once", async () => {
      const before = (await pausesOf(f)).length;
      const [a, b] = await Promise.all([pauseBy(sc), pauseBy(secondSc.client)]);
      assert.equal(a.error, null, failure(a.error));
      assert.equal(b.error, null, failure(b.error));
      assert.equal(a.data.paused, true);
      assert.equal(b.data.paused, true);
      assert.equal(a.data.pausedAt, b.data.pausedAt);
      assert.equal((await pausesOf(f)).length, before + 1);
      assert.equal((await openPauses(f)).length, 1);
      await rpcOk(resumeBy(secondSc.client));
      assert.equal(await pausedAtOf(f), null);
    });

    await t.test("resume: refused for an admin who isn't a site coordinator; a second site coordinator resumes", async () => {
      await rpcOk(pauseBy(sc));
      try {
        const { data, error } = await resumeBy(admin.client);
        assert.equal(data, null);
        assert.equal(error?.message, "FORBIDDEN");
        assert.notEqual(await pausedAtOf(f), null);
        assert.equal((await openPauses(f)).length, 1);
        const state = await rpcOk(resumeBy(secondSc.client));
        assert.equal(state.paused, false);
        const last = (await pausesOf(f)).at(-1);
        assert.equal(last.paused_by_person_id, f.siteCoordinatorId);
        assert.equal(last.resumed_by_person_id, secondSc.personId);
        assert.notEqual(last.resumed_at, null);
        assert.equal(last.resumed_by_break_glass, false);
        assert.equal(await pausedAtOf(f), null);
      } finally {
        await rpcOk(resumeBy(sc));
      }
    });

    await t.test("pause waits for a save in flight", async () => {
      const caseId = await f.readyCase();
      const held = await openAs(f.preparerUserId);
      try {
        await held.db.query(CLAIM_SQL, await claimArgs(f, caseId));
        const pausing = pauseBy(sc).then((answer) => answer);
        assert.notEqual(await waiterOf(f, "vitally_pause_service", held.pid), null, "the pause waits on the save");
        await held.commit();
        const { data, error } = await pausing;
        assert.equal(error, null, failure(error));
        assert.equal(data.paused, true);
        assert.equal((await one(f, "select preparer_id from public.cases where id=$1", [caseId])).preparer_id, f.preparerId);
      } finally {
        await held.abort();
        await rpcOk(resumeBy(sc));
      }
    });

    await t.test("a save during the pause is refused", async () => {
      const caseId = await f.readyCase();
      const before = await caseRow(f, caseId);
      const held = await openAs(f.siteCoordinatorUserId);
      try {
        await held.db.query(PAUSE_SQL);
        const saving = claim(f, caseId, Number(before.revision)).then((answer) => answer);
        assert.notEqual(await waiterOf(f, "vitally_apply_action", held.pid), null, "the save waits on the pause");
        await held.commit();
        const { data, error } = await saving;
        assert.equal(data, null);
        assert.equal(error?.message, "PAUSED");
        assert.deepEqual(await caseRow(f, caseId), before);
      } finally {
        await held.abort();
        await rpcOk(resumeBy(sc));
      }
    });

    await t.test("no deadlock with the season lock", async () => {
      // A writer holds the season lock, then reaches the gate while a pause
      // holds the pause key: the writer waits, then PAUSED. The pause itself
      // never waits on the season lock (its statement would time out).
      const writer = await openAs(null);
      const pausing = await openAs(f.siteCoordinatorUserId);
      try {
        await writer.db.query(SEASON_LOCK, seasonKey(f));
        await pausing.db.query(PAUSE_SQL);
        const gated = writer.db
          .query("select vitally_private.require_open($1)", [f.workspaceId])
          .then(() => null, (error) => error);
        assert.notEqual(await waiterOf(f, "require_open", pausing.pid), null, "the writer waits on the pause");
        await pausing.commit();
        const error = await gated;
        assert.notEqual(error?.code, DEADLOCK, failure(error));
        assert.equal(error?.code, "VT010", failure(error));
      } finally {
        await pausing.abort();
        await writer.abort();
        await rpcOk(resumeBy(sc));
      }
      // The writer through the gate first, holding the season lock: the pause
      // waits for it, then completes.
      const first = await openAs(null);
      try {
        await first.db.query(SEASON_LOCK, seasonKey(f));
        await first.db.query("select vitally_private.require_open($1)", [f.workspaceId]);
        const pausing2 = pauseBy(sc).then((answer) => answer);
        assert.notEqual(await waiterOf(f, "vitally_pause_service", first.pid), null, "the pause waits on the writer");
        await first.commit();
        const { data, error } = await pausing2;
        assert.notEqual(error?.code, DEADLOCK, failure(error));
        assert.equal(error, null, failure(error));
        assert.equal(data.paused, true);
      } finally {
        await first.abort();
        await rpcOk(resumeBy(sc));
      }
    });

    await t.test("break-glass", async () => {
      await rpcOk(pauseBy(sc));
      const refused = await sc.rpc("break_glass_resume", { p_workspace: f.workspaceId });
      assert.notEqual(refused.error, null);
      const { allowed } = await one(
        f,
        "select has_function_privilege('authenticated','vitally_private.break_glass_resume(uuid)','execute') as allowed",
      );
      assert.equal(allowed, false);
      assert.notEqual(await pausedAtOf(f), null);
      // The documented statement (design D11), scoped to this fixture's
      // workspace: CI runs database files in parallel.
      await f.sql("select vitally_private.break_glass_resume(id) from public.workspaces where paused_at is not null and id=$1;", [
        f.workspaceId,
      ]);
      assert.equal(await pausedAtOf(f), null);
      assert.equal((await openPauses(f)).length, 0);
      const last = (await pausesOf(f)).at(-1);
      assert.equal(last.resumed_by_break_glass, true);
      assert.equal(last.resumed_by_person_id, null);
      assert.notEqual(last.resumed_at, null);
      assert.equal((await rpcOk(stateOf(f.preparer))).paused, false);
    });

    await t.test("record table has no direct access", async () => {
      const { data, error } = await sc.from("service_pauses").select("id");
      assert.ok(error !== null || (Array.isArray(data) && data.length === 0), "no rows reach the client");
    });

    await t.test("record table refuses a direct insert and update", async () => {
      const before = await pausesOf(f);
      assert.ok(before.length > 0, "the earlier steps left records to update");
      for (const client of [sc, f.preparer]) {
        const inserted = await client.from("service_pauses").insert({
          workspace_id: f.workspaceId,
          paused_by_person_id: f.siteCoordinatorId,
          paused_at: new Date().toISOString(),
        });
        assert.notEqual(inserted.error, null, "a direct insert is refused");
        const updated = await client
          .from("service_pauses")
          .update({ resumed_by_break_glass: true, resumed_by_person_id: null })
          .eq("workspace_id", f.workspaceId);
        assert.notEqual(updated.error, null, "a direct update is refused");
      }
      assert.deepEqual(await pausesOf(f), before);
      assert.equal(await pausedAtOf(f), null);
    });
  } finally {
    await f.sql("update public.workspaces set paused_at=null where id=$1", [f.workspaceId]);
    await f.close();
  }
});


// ---------------------------------------------------------------------------
// Completeness (design D9): a new RPC or table added later without the gate
// fails here. Every function in public that authenticated can execute is
// called as a preparer of the paused fixture workspace, by its parameter
// names with null values, and must answer PAUSED, except the three that
// stay open while paused (D5). Every table authenticated can read, except
// workspaces and memberships, must carry the restrictive paused_gate policy.

const UNGATED_RPCS = new Set(["vitally_service_state", "vitally_pause_service", "vitally_resume_service"]);
// Functions PostgREST can't call by named null arguments, with the reason.
// None today; a function listed here is still reported by name.
const UNCALLABLE_RPCS = new Map();
const UNGATED_TABLES = ["memberships", "workspaces"];

// The input parameter names of a pg_proc row: all names when proargmodes is
// null, otherwise those of IN, INOUT and VARIADIC parameters.
const inputNames = ({ nargs, argnames, argmodes }) =>
  argmodes.length === 0
    ? argnames.slice(0, nargs)
    : argnames.filter((_, i) => ["i", "b", "v"].includes(argmodes[i]));

test("pause service: completeness", async (t) => {
  const f = await createDatabaseFixture();
  try {
    await t.test("every callable function is gated", async (t) => {
      const { rows } = await f.sql(
        `select p.proname as name, pg_get_function_identity_arguments(p.oid) as args, p.pronargs as nargs,
            coalesce(p.proargnames,'{}')::text[] as argnames, coalesce(p.proargmodes::text[],'{}') as argmodes
          from pg_proc p join pg_namespace n on n.oid=p.pronamespace
          where n.nspname='public' and has_function_privilege('authenticated',p.oid,'execute')
          order by 1,2`,
      );
      const names = rows.map((row) => row.name);
      for (const name of UNGATED_RPCS) assert.ok(names.includes(name), `${name} is executable`);
      assert.ok(rows.length > 40, `only ${rows.length} executable functions found`);
      await rpcOk(pauseBy(f.siteCoordinator));
      const offenders = [];
      try {
        for (const row of rows) {
          const signature = `${row.name}(${row.args})`;
          if (UNCALLABLE_RPCS.has(signature)) {
            offenders.push(`${signature}: not called (${UNCALLABLE_RPCS.get(signature)})`);
            continue;
          }
          const inputs = inputNames(row);
          if (inputs.length !== row.nargs || inputs.some((name) => !name)) {
            offenders.push(`${signature}: has an unnamed parameter, so it can't be called by name`);
            continue;
          }
          const args = Object.fromEntries(inputs.map((name) => [name, null]));
          const { error } = await f.preparer.rpc(row.name, args);
          const paused = error?.message === "PAUSED";
          if (UNGATED_RPCS.has(row.name)) {
            if (paused) offenders.push(`${signature}: answered PAUSED but must stay open`);
          } else if (!paused) {
            offenders.push(`${signature}: answered ${error ? failure(error) : "without an error"}`);
          }
        }
      } finally {
        await rpcOk(resumeBy(f.siteCoordinator));
      }
      t.diagnostic(`${rows.length} executable functions called, ${UNGATED_RPCS.size} allowed to stay open`);
      assert.deepEqual(offenders, [], `not refused with PAUSED while paused:\n${offenders.join("\n")}`);
    });

    await t.test("every readable table has the pause policy", async (t) => {
      const { rows } = await f.sql(
        `select c.relname as name, c.relrowsecurity as rls,
            exists(select 1 from pg_policies p where p.schemaname='public' and p.tablename=c.relname
              and p.policyname='paused_gate' and p.permissive='RESTRICTIVE' and p.cmd='SELECT'
              and 'authenticated'=any(p.roles)) as gated,
            (select p.qual from pg_policies p where p.schemaname='public' and p.tablename=c.relname
              and p.policyname='paused_gate') as qual
          from pg_class c join pg_namespace n on n.oid=c.relnamespace
          where n.nspname='public' and c.relkind in ('r','p','v','m','f')
            and has_any_column_privilege('authenticated',c.oid,'select')
          order by 1`,
      );
      const readable = rows.map((row) => row.name);
      for (const name of UNGATED_TABLES) assert.ok(readable.includes(name), `${name} is readable`);
      assert.ok(rows.length > 30, `only ${rows.length} readable tables found`);
      t.diagnostic(`${rows.length} readable tables, ${UNGATED_TABLES.length} allowed to stay open`);
      const offenders = rows
        .filter((row) => !UNGATED_TABLES.includes(row.name) && !(row.gated && row.rls))
        .map((row) => `${row.name}: ${row.rls ? "no restrictive paused_gate SELECT policy" : "row-level security is off"}`);
      assert.deepEqual(offenders, [], `readable while paused:\n${offenders.join("\n")}`);
      // The policy's expression, not only its name: it must call workspace_open
      // on the row's own workspace.
      const wrongExpression = rows
        .filter((row) => row.gated && !/\bworkspace_open\(workspace_id\)/.test(row.qual ?? ""))
        .map((row) => `${row.name}: paused_gate is ${row.qual}`);
      assert.deepEqual(wrongExpression, [], `paused_gate doesn't call workspace_open(workspace_id):\n${wrongExpression.join("\n")}`);
      const open = rows.filter((row) => UNGATED_TABLES.includes(row.name) && row.gated).map((row) => row.name);
      assert.deepEqual(open, [], "workspaces and memberships stay readable while paused");
    });
  } finally {
    await f.sql("update public.workspaces set paused_at=null where id=$1", [f.workspaceId]);
    await f.close();
  }
});

// ---------------------------------------------------------------------------
// The first sign-in (072 §6, design D5). 047's trigger on auth.users accepts a
// client's invitation when Auth stamps last_sign_in_at, before the window
// reads anything, so the completeness test above can't see it. Each client
// signs in again with their password, which stamps it. While the workspace is paused the invitation
// stays unaccepted, and so does the client's own first read; in another,
// open workspace a first sign-in still accepts. After the resume the client's
// first read accepts it.

test("pause service: a client's first sign-in while paused accepts no invitation", async (t) => {
  const f = await createDatabaseFixture();
  const statusOf = async (userId, workspaceId) =>
    (await one(f, "select status from public.accounts where workspace_id=$1 and user_id=$2", [workspaceId, userId]))
      ?.status;
  // A real sign-in through Auth, which stamps last_sign_in_at.
  const signIn = async ({ client, email, password }) => {
    const { error } = await client.auth.signInWithPassword({ email, password });
    assert.equal(error, null, `sign-in: ${error?.message}`);
  };
  // A client the office invited, as vitally_record_account leaves one: an
  // applicant membership and an invited account. Made after provisioning,
  // whose own password sign-in would otherwise accept it.
  const invite = async (workspaceId) => {
    const invited = await f.provision();
    await f.sql("begin");
    try {
      await f.sql("insert into public.memberships(workspace_id,user_id,access) values($1,$2,'applicant')", [
        workspaceId,
        invited.userId,
      ]);
      await f.sql(
        `insert into public.accounts(workspace_id,user_id,person_id,status,invited_at,expires_at)
          values($1,$2,null,'invited',now(),now()+interval '7 days')`,
        [workspaceId, invited.userId],
      );
      await f.sql("commit");
    } catch (error) {
      await f.sql("rollback").catch(() => {});
      throw error;
    }
    return invited;
  };
  try {
    const paused = await invite(f.workspaceId);
    const open = await invite(f.foreignWorkspaceId);
    const { error: pauseError } = await f.siteCoordinator.rpc("vitally_pause_service");
    assert.equal(pauseError, null);

    await t.test("paused: a first sign-in leaves the invitation unaccepted", async () => {
      await signIn(paused);
      assert.equal(await statusOf(paused.userId, f.workspaceId), "invited");
    });

    await t.test("paused: the client's first read is refused and accepts nothing", async () => {
      const { error } = await paused.client.rpc("vitally_activate_client_account");
      assert.equal(error?.message, "PAUSED");
      assert.equal(error?.code, "VT010");
      assert.equal(await statusOf(paused.userId, f.workspaceId), "invited");
    });

    await t.test("open workspace: a first sign-in still accepts", async () => {
      await signIn(open);
      assert.equal(await statusOf(open.userId, f.foreignWorkspaceId), "active");
    });

    await t.test("resumed: the client's first read accepts the invitation", async () => {
      const { error: resumeError } = await f.siteCoordinator.rpc("vitally_resume_service");
      assert.equal(resumeError, null);
      const { error } = await paused.client.rpc("vitally_activate_client_account");
      assert.equal(error, null);
      assert.equal(await statusOf(paused.userId, f.workspaceId), "active");
    });
  } finally {
    await f.sql("update public.workspaces set paused_at=null where id=$1", [f.workspaceId]);
    await f.close();
  }
});
