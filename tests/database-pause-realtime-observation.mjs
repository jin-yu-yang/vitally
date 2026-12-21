import test from "node:test";
import assert from "node:assert/strict";
import { createDatabaseFixture } from "./support/database-fixture.mjs";

// A one-off observation for add-pause-service (design Open Questions,
// refinement 5): what a Realtime subscriber gets when the restrictive
// paused_gate policy raises PAUSED for a change it would otherwise receive.
// It asserts only that the channel worked before the pause; the rest is
// reported with t.diagnostic. Not part of the committed suite.

const WAIT_MS = 8_000;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const at = (start) => `+${Date.now() - start}ms`;

function watch(client, label, start) {
  const events = [];
  const channel = client.channel(`vitally-test:${crypto.randomUUID()}`);
  for (const table of ["cases", "workspaces"])
    channel.on("postgres_changes", { event: "UPDATE", schema: "public", table }, (payload) => {
      events.push({ at: at(start), kind: "payload", table, id: payload.new?.id, paused_at: payload.new?.paused_at, errors: payload.errors ?? null });
    });
  let settle;
  const subscribed = new Promise((resolve) => (settle = resolve));
  channel.subscribe((status, error) => {
    events.push({ at: at(start), kind: "status", status, error: error?.message ?? null });
    if (status === "SUBSCRIBED") settle();
  });
  return { label, events, subscribed, channel, payloadsFor: (table, id) => events.filter((e) => e.kind === "payload" && e.table === table && (!id || e.id === id)) };
}

async function until(predicate, ms) {
  const deadline = Date.now() + ms;
  while (Date.now() < deadline) {
    if (predicate()) return true;
    await sleep(200);
  }
  return predicate();
}

test("observation: Realtime while paused_gate raises", async (t) => {
  const f = await createDatabaseFixture();
  const start = Date.now();
  const watches = [];
  try {
    const caseId = await f.readyCase();
    await f.act(f.preparer, caseId, "CLAIM_PREPARATION", {});
    const foreign = await f.draftCase(f.outsider);
    await f.act(f.outsider, foreign.caseId, "SUBMIT", { confirmed: true });
    const touch = (id) => f.sql("update public.cases set revision=revision where id=$1", [id]);

    const preparer = watch(f.preparer, "preparer (paused workspace)", start);
    const foreignStaff = watch(f.foreignStaff, "foreign staff (open workspace)", start);
    watches.push(preparer, foreignStaff);
    await Promise.all([preparer.subscribed, foreignStaff.subscribed]);

    // Control: the preparer's channel delivers a case change while open.
    let seen = false;
    for (let i = 0; i < 6 && !seen; i += 1) {
      await touch(caseId);
      seen = await until(() => preparer.payloadsFor("cases", caseId).length > 0, 2_500);
    }
    assert.ok(seen, "control: the preparer's channel delivers a case change while open");
    const mark = (w) => w.events.length;
    const before = { preparer: mark(preparer), foreign: mark(foreignStaff) };

    const paused = await f.siteCoordinator.rpc("vitally_pause_service");
    assert.equal(paused.error, null);
    const pauseSeen = await until(() => preparer.events.slice(before.preparer).some((e) => e.table === "workspaces" && e.paused_at), WAIT_MS);
    t.diagnostic(`workspaces pause change reached the preparer: ${pauseSeen}`);

    const afterPause = { preparer: mark(preparer), foreign: mark(foreignStaff) };
    await touch(caseId);
    await sleep(WAIT_MS);
    // The open workspace's stream, after the change that raises.
    const afterPausedChange = { preparer: mark(preparer), foreign: mark(foreignStaff) };
    await touch(foreign.caseId);
    const foreignSeen = await until(() => foreignStaff.events.slice(afterPausedChange.foreign).some((e) => e.table === "cases" && e.id === foreign.caseId), WAIT_MS);
    t.diagnostic(`open workspace's case change delivered after the paused one: ${foreignSeen}`);

    const resumed = await f.siteCoordinator.rpc("vitally_resume_service");
    assert.equal(resumed.error, null);
    const afterResume = { preparer: mark(preparer) };
    await until(() => preparer.events.slice(afterResume.preparer).some((e) => e.table === "workspaces"), WAIT_MS);
    await touch(caseId);
    const resumedSeen = await until(() => preparer.events.slice(afterResume.preparer).some((e) => e.table === "cases" && e.id === caseId), WAIT_MS);
    t.diagnostic(`preparer's channel delivers a case change after resume: ${resumedSeen}`);

    t.diagnostic(`preparer events from the pause on: ${JSON.stringify(preparer.events.slice(afterPause.preparer - 0))}`);
    t.diagnostic(`preparer events from the paused change until resume: ${JSON.stringify(preparer.events.slice(afterPause.preparer, afterResume.preparer))}`);
    t.diagnostic(`all preparer events: ${JSON.stringify(preparer.events)}`);
    t.diagnostic(`all foreign staff events: ${JSON.stringify(foreignStaff.events)}`);
  } finally {
    for (const w of watches) await w.channel.unsubscribe().catch(() => {});
    await f.sql("update public.workspaces set paused_at=null,paused_by_person_id=null where id=$1", [f.workspaceId]);
    await f.close();
  }
});
