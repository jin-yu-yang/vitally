import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createDatabaseFixture } from "./support/database-fixture.mjs";

// OpenSpec change add-pause-service (design D1, D2, D5), migration 072 §1-§4:
// while a workspace is paused, its members' actions are refused with PAUSED
// (VT010) and their reads of gated tables are refused too, a read that meets
// no rows still returns [], and workspaces and memberships stay readable.
// Another workspace is untouched. In this file the pause is written by SQL;
// the RPCs come later in 072.

const one = async (f, text, values) => (await f.sql(text, values)).rows[0];
const pause = (f) =>
  f.sql("update public.workspaces set paused_at=now(),paused_by_person_id=$2 where id=$1", [
    f.workspaceId,
    f.siteCoordinatorId,
  ]);
const unpause = (f) =>
  f.sql("update public.workspaces set paused_at=null,paused_by_person_id=null where id=$1", [f.workspaceId]);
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
