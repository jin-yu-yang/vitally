## Context

The staff case page (screen `staff-case`, on both the office and the volunteer side) draws its forms from saved data. What a person types but has not sent lives only in `formDrafts` (`src/app.mjs`), a `Map` from field id to draft:
- a string for text typed into a blank box (`textDraft`, `src/form-values.mjs`);
- `{ value }` for an edit to a saved value, including an edit back to empty;
- `{ checked }` for a tick or untick not yet sent (`checkDrafts`).

`restoreFormDrafts` puts these back after every redraw. It also clears the map when the signed-in user changes or another case opens. So while a case page is open, the map holds only that case's entries, across all of its tabs.

Every way off the page clears the map:
- the `EXITS` table (`open-board`, `open-cases`, `open-my-profile`, `open-volunteers`, `open-post-update`, `open-season-settings`, `open-schedule`, `set-workspace-side`, `open-add-case`);
- `open-case`.

Only Add a case asks first. `leaveAddCaseFirst(action, target)` runs at the top of each exit's handler. On `office-add-case`, it checks for unsaved version-2 answers and opens `leave-add-case`. `confirm-leave-add-case` then runs `EXITS[to](side)` past the guard.

On main today, no control on a case page sends `open-case`. It appears only on lists: board rows, the office queue, All cases, Workload, and the queue's log-call drawer. The notifications panel shows posted updates and opens no case.

Constraints:
- Front end only.
- Staff screens are English only.
- The story run is close to its 900 s limit, so new browser coverage goes in its own top-level test.
- No local Docker. Browser suites run in CI.

## Goals / Non-Goals

**Goals:**
- On a case page with unsaved input, the Office / Cases switch, the Switch to Cases hint, every sidebar link and `open-case` ask "Leave without saving?" before dropping it.
- Keep editing changes nothing: the same side, page, tab and text, with focus on the control that was pressed.
- Leave and discard runs exactly the exit that was pressed.
- With nothing typed, behaviour is unchanged.

**Non-Goals:**
- Sign out, browser refresh or close (no `beforeunload`), and a drawer's own Cancel.
- Changing Add a case's rule or its `leave-add-case` dialog.
- Specifying `open-case` from a case page in the canonical specs. No such control can be reached today.
- Saving drafts across a navigation.

## Decisions

### D1: One guard, screen first
- **Choice:** Replace `leaveAddCaseFirst` with one guard, `leaveFirst(action, target)`, that switches on the screen:
  - `office-add-case` keeps today's body unchanged: it sweeps the form, applies its rule and opens `leave-add-case`.
  - `staff-case` asks `holdsUnsavedInput(formDrafts)`. If that is true, it opens `leave-case`.
  - Every other screen returns false.

  Every call site that now calls `leaveAddCaseFirst` calls `leaveFirst` instead. `open-case` and `continue-add-case` gain a call too.

  The exits the guard covers on a case page:
  - the Office / Cases switch and the Switch to Cases hint (`set-workspace-side`);
  - the sidebar links (`open-board`, `open-cases`, `open-add-case`, `open-my-profile`, `open-volunteers`, `open-schedule`, `open-post-update`, `open-season-settings`);
  - `open-case`;
  - "Continue in Add a case" (`continue-add-case`). The final review found this one: it is on the Overview of an office case that is still a draft, beside the Contacts tab.

  `leave-add-case` keeps its id and its words. The one change on Add a case: its dialog context and its confirm also carry the case id (`caseId: target.dataset.caseId`, passed on as `exit(side, caseId)`). That way an `open-case` pressed on Add a case opens that case. No control on Add a case sends `open-case` today.
- **Why:** Every exit already has one guard call at the top of its handler. Making that call screen-aware covers the case page with no second call at each site, and Add a case's code is not touched.
- **Alternatives considered:**
  - A second guard (`leaveCaseFirst`) called next to the first. Rejected: every exit would need two lines that must stay in step.
  - A `beforeunload`-style global hook. Rejected: these exits are in-app actions, not page unloads, and refresh/close is out of scope.

### D2: What counts as unsaved
- **Rule:** An entry counts if it differs from the field's saved value (blank when nothing is saved).
- **Choice:** A pure `holdsUnsavedInput(drafts)` in `src/form-values.mjs` implements the rule on the draft shapes:
  - `textDraft` records a blank box as a plain string, so `""` is the only empty entry with no saved value;
  - it records an edit to a saved value as `{ value }`, so `{ value: "" }` is an emptied saved value and counts;
  - typing back to the saved value records no draft at all (`textDraft` returns `null`, and `keepDraft` deletes the entry), so it does not count;
  - a tick follows the same rule. `checkDrafts` records `{ checked }` only when the box differs from how it was drawn (its saved state), and drops the entry when it is ticked back, so an unsent tick counts and a tick undone does not.

  The guard calls the check only when the screen is `staff-case`. The version-2 `editAnswers` controls are not on case pages, so they play no part.
- **Why:** A blank box emptied again has nothing to lose. An emptied saved value would erase that value if it were sent. This differs on purpose from `groupsToOpen`, which treats `{ value: "" }` as empty because it only decides which Exit Form groups to unfold. A pure function also lets the rule be unit-tested without a DOM.
- **Alternative considered:** Reading the DOM's fields at press time. Rejected: drafts on tabs not currently drawn would be missed, and `app.mjs` has no DOM test harness.

### D3: The `leave-case` dialog
- **Choice:** In `dialog()` (`src/views.mjs`), next to `leave-add-case`:
  - title "Leave without saving?";
  - `confirmBody({ lead: "What you typed on this case is not saved yet. If you leave now, it is lost.", confirm: button("Leave and discard", "confirm-leave-case", "primary full"), keep: "Keep editing" })`.

  Add `leave-case` to `NO_CAPABILITY_DIALOGS` (`src/role-gates.mjs`). It calls no RPC, so it is never replaced on a clearance change.
- **Why:** It is the same shape as every other confirmation (screen-states). The lead names the case rather than "answers", and it drops the "nothing has been sent to the office" line, because a case page is not an intake.

### D4: Confirm runs the exit past the guard
- **Choice:** The guard opens `leave-case` with context `{ to: action, side: target.dataset.side, caseId: target.dataset.caseId }`, and with `describeFocus(target)` as the opener. `confirm-leave-case` closes the dialog and then:
  - for `to === "open-case"`: clears `formDrafts` and calls `controller.selectCase(caseId)`, the body of the existing `open-case` branch;
  - otherwise: runs `EXITS[to](side)`, with `EXITS["open-board"]` as the fallback, mirroring `confirm-leave-add-case`.

  To keep one copy of the open-case body, move it into `EXITS["open-case"]` as `(_side, caseId) => …`. `continue-add-case` gets an entry of the same shape, `EXITS["continue-add-case"](_side, caseId)`, holding its existing body.

  **The exits live in their own module.** `src/leave-exits.mjs` exports `createExits({ formDrafts, controller, closeOpenDialog })`, which returns the frozen exit table. `app.mjs` builds it once and calls `EXITS[...]` exactly as before. This is a pure move: every exit's body, order and awaits stay as they were. `closeOpenDialog` is the only piece of `app.mjs` state the table needs. It holds the drawer branch of `open-case` (`focusBeforeDialog = null; controller.closeDialog()`).

  A unit test (`tests/leave-exits.test.mjs`) drives every exit with a real `Map` of drafts and a fake controller that records calls. For each exit it asserts that the drafts are empty, that the right controller call ran with the right arguments, and that the drafts were cleared before that call. That order is what the old source regex checked. The module exists so the test can check it by behaviour instead.
- **Why:** This reuses the table that already defines "the exit, once it may go". The dialog closes before the exit, so the drawer branch of `open-case` (closing a drawer) does not fire twice.

### D5: Keep editing finds the pressed control again
- **Choice:** Keep editing is `confirmBody`'s `close-dialog` text button. As with `leave-add-case`, the guard records the pressed control with `describeFocus(target)`. After the dialog closes and the page re-renders, `closeDialog()` finds the control again by its action and its target attributes (`findField(focusBeforeDialog)`). `#main` is only the last resort, when no such control is left. `closeDialog()`'s fallback names `leave-case` and `leave-add-case` for `#main`. Before this change it had none for them, so focus fell to `<body>`. Nothing clears `formDrafts`, and `restoreFormDrafts` puts the text back on that re-render.

  Two controls are told apart today only by attributes `describeFocus` ignores, so:
  - `["side", "data-side"]` joins `RELATED_KEYS` in `src/ui.mjs`, so Office and Cases in the switch are told apart;
  - the hint's Switch to Cases button gets `id="switch-to-cases"` (`src/admin-views.mjs`), so it is never mistaken for the sidebar's Cases, which has the same action and side. An id is matched first.
- **Why:** The existing dialog focus contract (screen-states "When a dialog closes, focus SHALL return to the control that opened it") gives this behaviour once each pressed control can be found again exactly.
- **Alternative considered:** Focusing `#main` straight away. Rejected: it loses the person's place, and leave-add-case already returns to the pressed control.

### D6: open-case asks for any case, the open one included
- **Choice:** The guard on `open-case` has no same-case exception. Today `open-case` clears `formDrafts` before `selectCase`, even for the case already open. `selectCase` keeps the tab for the same case, but the text is gone. Because it resets the drafts, it must ask. Leave and discard then runs the same exit (`EXITS["open-case"]`).
- **Why:** The rule is to ask before dropping unsaved input. Opening the open case drops it today, so it is a way out like the others. No case-page control sends `open-case` today, so a unit test pins this.
- **Alternative considered:** Keeping the drafts and the text when the same case is opened, so no dialog is needed. Rejected for this change: it would change `open-case`'s behaviour off the case page as well.

### D6a: Leave and discard drops the case's input
- **Choice:** Every `EXITS` entry starts with `formDrafts.clear()`, and `EXITS["open-case"]` keeps that. So Leave and discard drops the half note, and coming back to the case (by the switch or a link) shows an empty box. The browser test asserts this.

### D7: Tests
- **Choice:**
  - Unit tests in `tests/form-values.test.mjs`: `holdsUnsavedInput` with an empty map, only `""`, text, `{ value: "x" }`, `{ value: "" }` and `{ checked: false }`. Two more run through `textDraft` on a field with a saved value: "emptied a saved value" (counts) and "typed back to the saved value" (no draft, so it does not count).
  - Unit tests in `tests/shell.test.mjs` for focus: `focusSelectors(describeFocus(…))` tells Office from Cases by `data-side`, and finds the hint by its id.
  - Unit tests in `tests/shell.test.mjs`: the `leave-case` dialog body, and source-pinned wiring in the style already used there:
    - every exit handler starts with `if (leaveFirst("<action>", target)) break;`;
    - the guard's `staff-case` branch;
    - `confirm-leave-case` uses `EXITS[to]`;
    - `open-case` calls the guard.
  - A `leaveCase` entry in `tests/confirm-dialogs.states.mjs`, with its golden HTML added to `tests/fixtures/confirm-dialogs.json`.
  - `tests/role-gates.test.mjs` already fails on an unclassified key, so it proves the `NO_CAPABILITY_DIALOGS` entry.
  - A new top-level test in `tests/browser.mjs`, next to "one person switches between Office and Cases". It is not part of the story.
- **Why:** `app.mjs` has no DOM harness, so the unit tests pin the wiring and the browser test proves the behaviour.

## Risks / Trade-offs

- [Risk] A stray draft from a field no longer on the page (for example, a form that went away after a realtime change) makes the dialog ask with nothing visible to lose. → Mitigation: drafts are dropped when they are sent and when the case changes, and the map holds only this case's entries. The cost is one extra question, never lost input.
- [Risk] Adding `data-side` to `RELATED_KEYS` changes how every `set-workspace-side` control is found again after a redraw, not just after this dialog. → Mitigation: this is only more exact. The bare-action selector it replaces could land on the wrong side. Unit tests pin both sides.
- [Risk] Renaming `leaveAddCaseFirst` breaks the source-pinned regexes in `tests/shell.test.mjs`. → Mitigation: the plan updates those assertions in the same task as the rename.
- [Trade-off] `open-case` from a case page is covered only by unit tests. → Accepted: no UI reaches it today. A future control on a case page gets the guard without extra work.
- [Trade-off] Refresh and close still drop input. → Accepted as out of scope (#283 is about in-app exits).

## Migration Plan

N/A. This is a front-end change only, with no migration, no RPC and no hosted deploy step. It ships with the PR merge. To roll back, revert the commit.

## Open Questions

None. The plan review settled D2, D5, D6 and D6a (brainstorm Q11–Q16). The final whole-branch review added `continue-add-case`, the case id on `leave-add-case`'s confirm, the `#main` fallback and the exits module. Hailey agreed to each one before it was made.
