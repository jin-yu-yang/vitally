# Ask before leaving a case page — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** On a staff case page that holds unsaved input, every way out (the Office / Cases switch, Switch to Cases, every sidebar link, and `open-case`) first asks "Leave without saving?" (#283).

**Architecture:**
- `leaveAddCaseFirst` in `src/app.mjs` becomes one guard, `leaveFirst`, that switches on the screen first. Add a case is unchanged. The new `staff-case` branch asks a pure `holdsUnsavedInput(formDrafts)` and opens a new `leave-case` dialog.
- The dialog is built with `confirmBody`. Its confirm runs the chosen exit from the `EXITS` table, past the guard.

**Tech Stack:**
- Plain ES modules in the browser.
- `node --test` for the unit tests.
- Playwright through `tests/browser.mjs`, run in CI.

**Spec:** the artifacts in this change folder:
- `openspec/changes/ask-before-leaving-a-case-page/design.md`, decisions D1–D7;
- `specs/staff-case-work/spec.md`;
- `specs/staff-workspaces/spec.md`;
- `specs/screen-states/spec.md`;
- `specs/volunteer-clearance/spec.md`.

## Global Constraints

- Front end only: no migration, no RPC, no catalogue change, no `src/client-text.mjs` change. Staff screens are English.
- Dialog copy, verbatim:
  - title `Leave without saving?`;
  - lead `What you typed on this case is not saved yet. If you leave now, it is lost.`;
  - confirm `Leave and discard` (action `confirm-leave-case`);
  - keep `Keep editing`.
- The dialog key is `leave-case`.
- Add a case's rule and its `leave-add-case` dialog stay unchanged, including that dialog's golden HTML.
- Sign out stays unguarded.
- Fictional data only in tests.
- No Docker or local Supabase stack on this machine. Browser and database suites run in CI only. Every command gets a timeout. Never run a foreground server.
- Do not add the browser test to the story. It is its own top-level `test(...)`.

## Review Focus

1. **A box typed into and emptied again** leaves `""` in `formDrafts`, so it must not ask (spec "Typed and emptied again"). Pinned in Task 1.
2. **An edit that empties a saved value** (`{ value: "" }`) must ask. It would erase the saved value if sent. Pinned in Task 1 (this differs from `groupsToOpen` on purpose).
3. **Pressing the already-pressed side** with unsaved input must still do nothing: no dialog. The `aria-pressed` check must stay before the guard. Pinned in Task 3.
4. **Leave and discard on the switch** must carry the pressed side (`data-side`) through the dialog, or the window would not switch. Pinned in Task 3 and by the browser test in Task 4.
5. **Opening the case already open** drops the drafts today, so it must ask (design D6). The guard has no same-case exception. Pinned in Task 3.

---

### Task 1: The unsaved-input rule

**Files:**
- Modify: `src/form-values.mjs` (add an export after `groupsToOpen`)
- Test: `tests/form-values.test.mjs`

**Interfaces:**
- Produces: `holdsUnsavedInput(drafts: Map<string, string | { value: string } | { checked: boolean }>) => boolean`.

- [ ] **Step 1: Write the failing test.** Add `holdsUnsavedInput` to the import, then:

```js
test("a case page holds unsaved input unless every draft is an emptied box", () => {
  assert.equal(holdsUnsavedInput(new Map()), false);
  assert.equal(holdsUnsavedInput(new Map([["a", ""], ["b", ""]])), false);
  assert.equal(holdsUnsavedInput(new Map([["a", ""], ["b", "Half a note"]])), true);
  assert.equal(holdsUnsavedInput(new Map([["a", { value: "x" }]])), true);
  assert.equal(holdsUnsavedInput(new Map([["a", { value: "" }]])), true); // a saved value emptied
  assert.equal(holdsUnsavedInput(new Map([["a", { checked: false }]])), true);
  assert.equal(holdsUnsavedInput(new Map([["a", { checked: true }]])), true);
  assert.equal(holdsUnsavedInput(new Map([["a", null], ["b", undefined]])), false);
});

// The rule: an entry counts if it differs from the field's saved value
// (blank when nothing is saved) (design D2). Drafts are built the way app.mjs's
// keepDraft builds them: a null draft deletes the entry.
const draftsAfter = (field) => {
  const drafts = new Map();
  const draft = textDraft(field);
  if (draft !== null) drafts.set("f", draft);
  return drafts;
};

test("emptying a saved value is unsaved input", () => {
  assert.equal(holdsUnsavedInput(draftsAfter({ defaultValue: "Text after 6 pm", value: "" })), true);
});

test("typing back to the saved value is not unsaved input", () => {
  assert.equal(holdsUnsavedInput(draftsAfter({ defaultValue: "Text after 6 pm", value: "Text after 6 pm" })), false);
});

test("a blank box typed into and emptied again is not unsaved input", () => {
  assert.equal(holdsUnsavedInput(draftsAfter({ defaultValue: "", value: "" })), false);
});
```

- [ ] **Step 2: Run it and see it fail.** `timeout 120 node --test tests/form-values.test.mjs`. Expected: a SyntaxError or failure because `holdsUnsavedInput` is not exported.
- [ ] **Step 3: Implement it.** Return true when any value is not `""`, `null` or `undefined`. Add a doc comment that says why `{ value: "" }` counts here but not in `groupsToOpen`.
- [ ] **Step 4: Run the test again.** Same command. Expected: PASS.
- [ ] **Step 5: Commit:** `git add src/form-values.mjs tests/form-values.test.mjs && git commit -m "Case page: what counts as unsaved input (#283)"`

### Task 2: The leave-case dialog

**Files:**
- Modify: `src/views.mjs`, next to the `leave-add-case` block (around line 749)
- Modify: `src/role-gates.mjs`, in `NO_CAPABILITY_DIALOGS` after `"leave-add-case"`
- Test: `tests/shell.test.mjs`, next to "the leave dialog asks before discarding the answers on Add a case"
- Test: `tests/confirm-dialogs.states.mjs`
- Test: `tests/fixtures/confirm-dialogs.json`

**Interfaces:**
- Produces: dialog key `leave-case`. It reads `dialogContext` `{ to: string, side?: string, caseId?: string }`, but its body uses none of them. Its confirm button sends `confirm-leave-case`.

- [ ] **Step 1: Write the failing test** in `tests/shell.test.mjs`:

```js
test("the leave dialog asks before discarding what was typed on a case", () => {
  const html = dialog({ dialog: "leave-case", dialogContext: { to: "open-board" } });
  assert.match(html, /<h2 id="modal-title">Leave without saving\?<\/h2>/);
  assert.match(html, /<p>What you typed on this case is not saved yet\. If you leave now, it is lost\.<\/p>/);
  assert.match(html, /<button type="button" class="btn primary full" data-action="confirm-leave-case"[^>]*>Leave and discard<\/button>/);
  assert.match(html, /<button type="button" class="btn text" data-action="close-dialog"[^>]*>Keep editing<\/button>/);
  assert.doesNotMatch(html, /Nothing has been sent to the office/);
});
```

- [ ] **Step 2: Run it.** `timeout 300 node --test tests/shell.test.mjs`. Expected: the new test fails. Also run `timeout 120 node --test tests/role-gates.test.mjs`, which passes for now: the key does not exist yet.
- [ ] **Step 3: Implement the dialog.** Add the `leave-case` block in `dialog()` with `confirmBody({ lead, confirm: button("Leave and discard", "confirm-leave-case", "primary full"), keep: "Keep editing" })`. Add `"leave-case"` to `NO_CAPABILITY_DIALOGS`, with a comment naming this change.
- [ ] **Step 4: Add the golden.** Add `leaveCase: ["dialog", { dialog: "leave-case", dialogContext: { to: "open-board" } }]` after `leaveAddCase` in `tests/confirm-dialogs.states.mjs`. Generate its string once:

  `timeout 60 node -e 'import("./src/views.mjs").then(m=>console.log(JSON.stringify(m.dialog({dialog:"leave-case",dialogContext:{to:"open-board"}}))))'`

  Check that the output holds exactly the copy from Global Constraints, then add it under `"leaveCase"` in `tests/fixtures/confirm-dialogs.json`. Do not touch any other entry.
- [ ] **Step 5: Run the tests.** `timeout 300 node --test tests/shell.test.mjs tests/confirm-dialogs.test.mjs tests/role-gates.test.mjs tests/client-views.test.mjs`. Expected: PASS. role-gates proves the key is classified exactly once.
- [ ] **Step 6: Commit:** `git commit -am "Case page: the Leave without saving dialog (#283)"`. Add the fixture and states files if they are not yet tracked.

### Task 3: One guard, screen first

**Files:**
- Modify: `src/app.mjs`:
  - the `EXITS` table and `leaveAddCaseFirst` (around lines 2129–2199);
  - the `open-case` case (around line 2216);
  - every `leaveAddCaseFirst(` call (nine call sites);
  - after `confirm-leave-add-case` (around line 2574).
- Test: `tests/shell.test.mjs`:
  - "app.mjs wires the version-2 Add a case" (around lines 732–770);
  - "app.mjs opens the Roster and loads it, behind the Add a case guard" (around line 1435);
  - a new wiring test.

**Interfaces:**
- Consumes: `holdsUnsavedInput` (Task 1); the dialog key `leave-case` and the action `confirm-leave-case` (Task 2).
- Produces:
  - `leaveFirst(action: string, target: Element) => boolean`;
  - `EXITS["open-case"]: (side: undefined, caseId: string) => Promise<void>`.

- [ ] **Step 1: Update the existing pinned assertions.**
  - Rename every `leaveAddCaseFirst` to `leaveFirst` in the regexes of the two tests named above, including the `app.indexOf("function leaveAddCaseFirst(")` slice bound.
  - Keep the `openDialog("leave-add-case", …)` assertion as it is.
- [ ] **Step 2: Write the new failing wiring test:**

```js
test("app.mjs asks before leaving a case page with unsaved input", () => {
  const app = appSource();
  const handler = (action) => {
    const start = app.indexOf(`case "${action}":`);
    assert.ok(start >= 0, action);
    return app.slice(start, app.indexOf("\n      case ", start + 1));
  };
  const guard = app.slice(app.indexOf("function leaveFirst("), app.indexOf("function closeLabelMenu("));
  assert.match(guard, /screen === "office-add-case"/);
  assert.match(guard, /screen === "staff-case"/);
  assert.match(guard, /holdsUnsavedInput\(formDrafts\)/);
  assert.match(guard, /openDialog\("leave-case", \{ to: action, side: target\?\.dataset\?\.side, caseId: target\?\.dataset\?\.caseId \}, describeFocus\(target\)\)/);
  // Opening the case already open drops its drafts today, so it asks too:
  // the guard has no same-case exception (design D6).
  assert.doesNotMatch(guard, /savedCase\?\.id|selectedCaseId/);
  for (const action of ["open-board", "open-cases", "open-my-profile", "open-volunteers", "open-post-update",
    "open-season-settings", "open-schedule", "open-add-case", "set-workspace-side", "open-case"])
    assert.match(handler(action), new RegExp(`if \\(leaveFirst\\("${action}", target\\)\\) break;`), action);
  // The pressed side still does nothing: its check comes before the guard.
  assert.match(handler("set-workspace-side"), /aria-pressed"\) === "true"\) break;\s+if \(leaveFirst\("set-workspace-side", target\)\) break;/);
  const confirm = handler("confirm-leave-case");
  assert.match(confirm, /EXITS\[state\.dialogContext\?\.to\] \?\? EXITS\["open-board"\]/);
  assert.match(confirm, /closeDialog\(\);[\s\S]*await exit\(state\.dialogContext\?\.side, state\.dialogContext\?\.caseId\)|closeDialog\(\);[\s\S]*await exit\(side, caseId\)/);
  // Leave and discard drops the case's drafts: every exit clears them first (design D6a).
  const exits = app.slice(app.indexOf("const EXITS = Object.freeze({"), app.indexOf("function leaveFirst("));
  for (const action of ["open-board", "open-cases", "open-my-profile", "open-volunteers", "open-post-update",
    "open-season-settings", "open-schedule", "open-add-case", "set-workspace-side", "open-case"])
    assert.match(exits, new RegExp(`"${action}": (async )?\\([^)]*\\) => \\{\\s+formDrafts\\.clear\\(\\);`), action);
  assert.doesNotMatch(handler("sign-out"), /leaveFirst/);
  assert.equal(app.includes("leaveAddCaseFirst"), false);
});
```

- [ ] **Step 3: Run the tests.** `timeout 300 node --test tests/shell.test.mjs`. Expected: the new test and the renamed assertions fail.
- [ ] **Step 4: Implement it in `src/app.mjs`.**
  - Import `holdsUnsavedInput` from `./form-values.mjs`.
  - Rename the function to `leaveFirst`. Keep the Add a case body byte-for-byte under `if (screen === "office-add-case") { … }`.
  - Add the `staff-case` branch:
    1. Return false unless `holdsUnsavedInput(formDrafts)`. There is no same-case exception for `open-case` (design D6).
    2. Otherwise open `leave-case` with the context shown in the test, and return true.
  - Return false on every other screen.
  - Update the comment block above it.
- [ ] **Step 5: Move the open-case body into `EXITS["open-case"]`.** The body is: clear `formDrafts`; close any open dialog, with `focusBeforeDialog = null` (as now); then `await controller.selectCase(caseId)`. The `open-case` case becomes `if (leaveFirst("open-case", target)) break; await EXITS["open-case"](undefined, target.dataset.caseId);`.
- [ ] **Step 6: Replace every `leaveAddCaseFirst(` call with `leaveFirst(`.**
- [ ] **Step 7: Add the confirm handler.** `case "confirm-leave-case":` reads `to`, `side` and `caseId` from `state.dialogContext`, calls `closeDialog()`, then `await exit(side, caseId)`, with `EXITS["open-board"]` as the fallback.
- [ ] **Step 8: Run the full unit suite.** `timeout 600 npm test`. Expected: PASS, with no other test pinning the old name.
- [ ] **Step 9: Commit:** `git commit -am "Case page: every way out asks before dropping unsaved input (#283)"`

### Task 4: Keep editing finds the pressed control again

**Files:**
- Modify: `src/ui.mjs`: add `["side", "data-side"]` to `RELATED_KEYS` (around line 269), with a comment naming the workspace switch.
- Modify: `src/admin-views.mjs:1177`: the Switch to Cases button's extra attributes become `data-side="cases" id="switch-to-cases"`.
- Test: `tests/shell.test.mjs`, which already imports `describeFocus` and `focusSelectors`.
- Modify: everything that finds the hint by its old selector. This was searched on 2026-11-27 across `src`, `tests`, `tools`, `docs`, `.github` and `openspec/specs`:
  - `tests/browser.mjs:11886` ("one person switches between Office and Cases", step 4): `#main [data-action="set-workspace-side"][data-side="cases"]` becomes `#switch-to-cases`. The old selector still matches, but the id is the exact handle.
  - `tests/admin-views.test.mjs:1857`: `/data-action="set-workspace-side" data-side="cases"[^>]*>[^<]*Switch to Cases/` keeps matching, because the id comes after `data-side`. Leave it, and add the id assertion below.
  - Nothing else. `src/views.mjs` builds the sidebar's side buttons, not the hint. `tests/workspace-switch.test.mjs` checks only the sidebar buttons. `docs/developer/frontend.md:167` describes the sidebar switch. `openspec/specs` names the hint only by its words.

**Interfaces:**
- Consumes: `closeDialog()`'s existing `findField(focusBeforeDialog)`. It is unchanged. It is what leave-add-case uses, and `#main` stays the last resort (design D5).
- Produces: a `describeFocus` record for any `data-side` control that carries `{ attribute: "data-side", value }` in `related`.

- [ ] **Step 1: Write the failing tests:**

```js
test("Keep editing can tell the Office side from the Cases side", () => {
  const side = (value) => ({ id: "", name: "", tagName: "BUTTON", dataset: { action: "set-workspace-side", side: value } });
  const cases = focusSelectors(describeFocus(side("cases")));
  assert.ok(cases.some((s) => s.includes('data-action="set-workspace-side"') && s.includes('data-side="cases"')), cases.join(" | "));
  assert.ok(!cases.some((s) => s === '[data-action="set-workspace-side"]'), "the bare action could land on Office");
});

test("Keep editing finds Switch to Cases by its id, not the sidebar's Cases", () => {
  const hint = { id: "switch-to-cases", name: "", tagName: "BUTTON", dataset: { action: "set-workspace-side", side: "cases" } };
  assert.equal(focusSelectors(describeFocus(hint))[0], '[id="switch-to-cases"]');
});
```

  In `tests/admin-views.test.mjs`, next to the line-1857 assertion, add `assert.match(overview, /id="switch-to-cases"/, line);`.
- [ ] **Step 2: Run the tests.** `timeout 300 node --test tests/shell.test.mjs tests/admin-views.test.mjs`. Expected: the new assertions fail.
- [ ] **Step 3: Implement.** Make the two one-line changes listed under Files. Then update the `tests/browser.mjs:11886` locator to `#switch-to-cases`, and run `timeout 60 node --check tests/browser.mjs`.
- [ ] **Step 4: Run the full unit suite.** `timeout 600 npm test`. Expected: PASS. If a test pins a `set-workspace-side` selector without `data-side`, update it only after you have checked that the stricter selector is what that test means.
- [ ] **Step 5: Commit:** `git commit -am "Focus returns to the exact side or Switch to Cases after a dialog (#283)"`

### Task 5: Browser test, outside the story

**Files:**
- Modify: `tests/browser.mjs`: add a top-level `test(...)` right after "one person switches between Office and Cases" (around line 11804), and reuse that test's helpers and fixture calls.

**Interfaces:**
- Consumes:
  - the dialog copy, and the `confirm-leave-case` and `close-dialog` actions (Task 2);
  - the guard (Task 3);
  - `#switch-to-cases` (Task 4);
  - existing helpers: `createBrowserFixture`, `db.staff`, `db.preparedCase`, `caseById`, `loginTestUser`, `openCaseByReference`, `openCaseTab`, `clickAction`, `waitFor`, `waitForText`, `waitForQuiet`, `guardToast`, `watchAlerts`.

- [ ] **Step 1: Write the test** `"a case page asks before dropping a half-typed note"`, `{ timeout: 300_000 }`, with step timings in `t.diagnostic`, as in the switch test.
  - Setup: an Admin who is also a Reviewer (key `leave_case_page`, a fictional name, capabilities `["admin", "followup", "prepare", "review"]`) and `db.preparedCase()`. Sign in through Chrome at `DESKTOP`. Open the case from All cases.
  - The steps, each checked by its assertions:
    1. Open the Contacts tab with `openCaseTab(page, "contacts")`. Type `HALF_CONTACT_NOTE` into `[id="field-contact-new-note"]`. Press Cases (`[role="group"][aria-label="Workspace"] [data-side="cases"]`). Expected: `#modal-title` reads `Leave without saving?`.
    2. Press `.modal [data-action="close-dialog"]` (Keep editing). Expected: no `.modal`; Office is still `aria-pressed="true"`; the note box still holds `HALF_CONTACT_NOTE`; `document.activeElement` is the Cases button.
    3. Press the sidebar `#app-sidebar [data-action="open-board"]` (Follow-ups on the office side). Expected: the dialog opens. Press Keep editing. Expected: focus is on that link, and the note is still there.
    4. Open the Overview tab and press `#switch-to-cases`. Expected: the dialog opens. Press Keep editing. Expected: `document.activeElement.id === "switch-to-cases"`. Press it again, then `[data-action="confirm-leave-case"]`. Expected: `[data-case-action="CLAIM_REVIEW"]` shows, Cases is pressed, and there is no `.modal`.
    4a. Press Office in the switch. Expected: no dialog (nothing typed), and the office case page shows. Open Contacts. Expected: `[id="field-contact-new-note"]` is empty, so Leave and discard dropped the half note (design D6a). Then press Cases again (no dialog) to return to the volunteer case page.
    5. On the volunteer case page, with nothing typed, press the sidebar `open-my-profile`. Expected: My profile shows and no `.modal` ever appeared. Check this with a `waitFor` on the My profile heading, then assert that `.modal` is absent.
  - Finish with `assert.deepEqual(win.pageErrors, [])`, and close the fixture in `finally`.
- [ ] **Step 2: Syntax check.** `timeout 60 node --check tests/browser.mjs`. Expected: no output. Do not run the suite locally (no Docker).
- [ ] **Step 3: Commit:** `git commit -am "Browser: a case page asks before dropping a half-typed note (#283)"`

### Task 6: Checks

- [ ] **Step 1:** `timeout 600 npm test` and `timeout 120 npx openspec validate --all`. Expected: all pass.
- [ ] **Step 2:** `timeout 120 npm run build:hant -- --check`. Expected: no change (no client text was touched).
- [ ] **Step 3:** Push the branch (`git push -u origin ask-before-leaving-a-case-page`), then `gh workflow run ci.yml --ref ask-before-leaving-a-case-page`. Wait with a bounded watch: `timeout 1800 gh run watch <id> --exit-status`.
  - Expected: `checks`, `database`, `sign-in` and both `story` legs pass, and the story legs' logs list the new test as passed.
  - On a failure, read the job log before any rerun.
- [ ] **Step 4:** Tick `tasks.md` 1.1–6.2 as each lands. Record the CI run link for `verify.md`.
