## Why

On a staff case page, every way off the page drops what was typed but not sent, and nothing warns first: a half-written contact note, an edit to a saved value, an unsent tick. Issue #283 came up in the workspace switch change. An Admin who is also a Reviewer types a contact note on the office case page, presses Cases, and the note is gone. Add a case already asks before it drops answers. A case page should ask in the same way.

## What Changes

**Leaving a case page with unsaved input**
- From: the Office / Cases switch, the "Switch to Cases" hint, every sidebar link (Work board, All cases, Add a case, My profile, Volunteers, Schedule, Post an update, Season settings) and `open-case` clear the case page's unsent entries straight away.
- To: when a case page is open and it holds any unsent entry that is not an empty string, each of these first opens a new dialog. It reads "Leave without saving?" and offers "Leave and discard" and "Keep editing". Leave and discard runs the exit. Keep editing leaves the person on the same side, page and tab, with the text, and focus goes back to the control they pressed.
- Reason: input is lost silently today (#283).
- Impact: non-breaking, front end only. With nothing typed, every exit works exactly as before. Add a case keeps its own rule and its own dialog, unchanged.

**Not changed:** Sign out still leaves without asking. A browser refresh or close does not ask. A drawer's own Cancel is untouched. `open-case` is guarded, but no case page offers it today, so the specs say nothing about it, and only unit tests cover it.

## Capabilities

### New Capabilities

None.

### Modified Capabilities
- `staff-case-work`: adds a requirement that every way out of a case page that would drop unsaved input asks first, with scenarios for a sidebar link and the Switch to Cases hint.
- `staff-workspaces`: "Pressing the switch on a list or a case keeps the person in place" gains a scenario with unsaved input on a case page.
- `screen-states`: the new leave-case dialog joins the dialogs built from the shared confirm body.
- `volunteer-clearance`: the new leave-case dialog joins the dialogs that need no capability.

## Impact

- `src/app.mjs`: `leaveAddCaseFirst` becomes one guard that checks the screen first. The new case-page branch, the `confirm-leave-case` handler, and the guard on `open-case`.
- `src/form-values.mjs`: a pure check for whether the drafts hold unsaved input, so it can be unit-tested.
- `src/views.mjs`: the `leave-case` dialog body, built with `confirmBody`.
- `src/role-gates.mjs`: `leave-case` in `NO_CAPABILITY_DIALOGS`.
- `src/ui.mjs`: `data-side` joins the attributes that find a focused control again. This changes where focus lands after every redraw, not only after Keep editing. A focused Office or Cases button, or Switch to Cases, is found again exactly; before, the first control with the same action was taken.
- `src/admin-views.mjs`: the Switch to Cases button gets an id, so Keep editing can return focus to it.
- Tests: unit tests (`tests/form-values.test.mjs`, `tests/shell.test.mjs`, the confirm-dialog fixture), plus a new standalone test in `tests/browser.mjs`, outside the story.
- No migration, no RPC, no catalogue or client-text change.
