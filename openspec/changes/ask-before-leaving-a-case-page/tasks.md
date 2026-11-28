## 1. The unsaved-input rule

- [x] 1.1 Add `holdsUnsavedInput(drafts)` to `src/form-values.mjs` (design D2): true when any draft is not `""`, `null` or `undefined`
- [x] 1.2 Unit tests in `tests/form-values.test.mjs`: an empty map, only `""`, text, `{ value: "x" }`, `{ value: "" }`, `{ checked: false }` and `{ checked: true }`. Through `textDraft`, "emptied a saved value" counts and "typed back to the saved value" does not

## 2. The leave-case dialog

- [x] 2.1 Add the `leave-case` dialog to `dialog()` in `src/views.mjs`, built with `confirmBody` (design D3)
- [x] 2.2 Add `leave-case` to `NO_CAPABILITY_DIALOGS` in `src/role-gates.mjs`
- [x] 2.3 Unit test for the dialog body in `tests/shell.test.mjs`, a `leaveCase` state in `tests/confirm-dialogs.states.mjs`, and its golden in `tests/fixtures/confirm-dialogs.json`

## 3. One guard, screen first

- [x] 3.1 Rename `leaveAddCaseFirst` to `leaveFirst` in `src/app.mjs`, keep the Add a case branch unchanged, and add the `staff-case` branch that opens `leave-case` with `{ to, side, caseId }` (design D1, D4)
- [x] 3.2 Move the `open-case` body into `EXITS["open-case"]`, and guard `open-case` for any case, including the one already open (design D6)
- [x] 3.3 Add the `confirm-leave-case` handler, which closes the dialog and runs `EXITS[to](side, caseId)`
- [x] 3.4 Update the source-pinned wiring assertions in `tests/shell.test.mjs` for the rename. Add assertions for the `staff-case` branch, `confirm-leave-case`, the `open-case` guard, and Sign out staying unguarded

## 4. Keep editing finds the pressed control again

- [x] 4.1 Add `["side", "data-side"]` to `RELATED_KEYS` in `src/ui.mjs`, and `id="switch-to-cases"` to the Switch to Cases button in `src/admin-views.mjs` (design D5)
- [x] 4.2 Unit tests: `focusSelectors(describeFocus(...))` tells Office from Cases, and finds the hint by its id
- [x] 4.3 Update what finds the hint by its old selector: the `tests/browser.mjs` switch test's step 4 locator becomes `#switch-to-cases`. The `tests/admin-views.test.mjs:1857` regex still matches; the search found nothing else

## 5. Browser test

- [x] 5.1 Add a standalone top-level test to `tests/browser.mjs` (not part of the story):
  - On the office case page's Contacts tab, half a contact note, then Cases: the dialog opens, and Keep editing keeps the side, the tab and the text, with focus back on Cases.
  - The sidebar Follow-ups link: the dialog opens, then Keep editing.
  - Switch to Cases on the Overview, then Leave and discard: the volunteer case page opens, and pressing Office again shows an empty note box.
  - On the volunteer case page with nothing typed, My profile opens with no dialog.

## 6. Final review fixes

- [x] 6.1 Guard "Continue in Add a case" (`continue-add-case`) through `leaveFirst`, with an `EXITS` entry
- [x] 6.2 Carry the case id through `leave-add-case`'s context and confirm; its id and words are unchanged
- [x] 6.3 Add the `#main` fallback in `closeDialog()` for `leave-case` and `leave-add-case`, and update any test that pins focus after Keep editing on Add a case
- [x] 6.4 Fix the stale comment above the exits and the divider width
- [x] 6.5 Move the exits into `src/leave-exits.mjs` (`createExits`) as a pure move, with `tests/leave-exits.test.mjs` asserting for each exit that the drafts are cleared before the controller call
- [x] 6.6 For each negative regex assertion whose backslashes were doubled, break the code briefly, confirm the test fails, then restore it

## 7. Checks

- [x] 7.1 `npm test` and `npx openspec validate --all` pass locally
- [x] 7.2 Push the branch and run CI. The story legs run the new browser test, and every job passes
