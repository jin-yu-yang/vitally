import test from "node:test";
import assert from "node:assert/strict";

import { createExits } from "../src/leave-exits.mjs";

// Change ask-before-leaving-a-case-page (design D4, D6a): each exit from Add a
// case or a case page drops the form drafts before it goes anywhere. Leave and
// discard runs these exits directly, so this is what drops a half-typed note.

// A fake controller that records each call, in order, into `calls`.
function fakeController(calls, dialog = null) {
  const record = (name) => (...args) => {
    calls.push([name, ...args]);
  };
  return {
    navigate: record("navigate"),
    loadVolunteers: record("loadVolunteers"),
    loadPostedUpdates: record("loadPostedUpdates"),
    loadSeasonSettings: record("loadSeasonSettings"),
    openSchedule: record("openSchedule"),
    setWorkspaceSide: record("setWorkspaceSide"),
    openAddCase: record("openAddCase"),
    selectCase: record("selectCase"),
    closeDialog: record("closeDialog"),
    getState: () => ({ dialog }),
  };
}

// The form drafts, as a Map whose clear() is recorded with the controller's calls.
class RecordedDrafts extends Map {
  constructor(calls) {
    super();
    this.calls = calls;
  }
  clear() {
    this.calls.push(["formDrafts.clear"]);
    super.clear();
  }
}

function setUp({ dialog = null } = {}) {
  const calls = [];
  const formDrafts = new RecordedDrafts(calls);
  formDrafts.set("field-contact-new-note", "Half a fictional note");
  formDrafts.set("field-contact-bestContactNote", { value: "" });
  const exits = createExits({
    formDrafts,
    controller: fakeController(calls, dialog),
    closeOpenDialog: () => calls.push(["closeOpenDialog"]),
  });
  return { calls, formDrafts, exits };
}

const CASE_ID = "case-fictional-1";

// Each exit, the arguments it is run with, and the controller calls that must
// follow the clear, in order.
const EXPECTED = [
  ["open-board", [], [["navigate", "staff"]]],
  ["open-cases", [], [["navigate", "office-cases"]]],
  ["open-volunteers", [], [["navigate", "office-volunteers"], ["loadVolunteers"]]],
  ["open-post-update", [], [["navigate", "office-updates"], ["loadPostedUpdates"]]],
  ["open-my-profile", [], [["navigate", "my-profile"]]],
  ["open-season-settings", [], [["navigate", "office-settings"], ["loadSeasonSettings"]]],
  ["open-schedule", [], [["openSchedule"]]],
  ["set-workspace-side", ["cases"], [["setWorkspaceSide", "cases"]]],
  ["open-add-case", [], [["openAddCase"]]],
  ["open-case", [undefined, CASE_ID], [["selectCase", CASE_ID]]],
  ["continue-add-case", [undefined, CASE_ID], [["openAddCase", { caseId: CASE_ID }]]],
];

test("the exit table holds every exit the leave guard covers, frozen", () => {
  const { exits } = setUp();
  assert.deepEqual(Object.keys(exits).sort(), EXPECTED.map(([name]) => name).sort());
  assert.ok(Object.isFrozen(exits));
});

for (const [name, args, after] of EXPECTED) {
  test(`${name} drops the form drafts before it goes`, async () => {
    const { calls, formDrafts, exits } = setUp();
    await exits[name](...args);
    assert.equal(formDrafts.size, 0, "the drafts are empty");
    assert.deepEqual(calls[0], ["formDrafts.clear"], "the drafts go first");
    assert.deepEqual(calls, [["formDrafts.clear"], ...after]);
  });
}

test("open-case from inside a drawer clears, closes the drawer, then opens the case", async () => {
  const { calls, formDrafts, exits } = setUp({ dialog: "contact" });
  await exits["open-case"](undefined, CASE_ID);
  assert.equal(formDrafts.size, 0);
  assert.deepEqual(calls, [["formDrafts.clear"], ["closeOpenDialog"], ["selectCase", CASE_ID]]);
});
