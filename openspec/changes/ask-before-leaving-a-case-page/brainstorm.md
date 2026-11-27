# Brainstorm: ask before leaving a case page (#283)

The brainstorm was held in a cloud session, and Hailey agreed to the design there.
This file records that design. Three points were settled afterwards in the
local session (Q8–Q10).

## Background

On a case page (screen `staff-case`, office and volunteer side), staff type
into forms: contact notes, edits to saved values, ticks not yet sent. These
entries live only in `formDrafts` (src/app.mjs) until they are sent. Today
every way off the case page drops them without warning:

- The `EXITS` table (`open-board`, `open-cases`, `open-my-profile`,
  `open-volunteers`, `open-post-update`, `open-season-settings`,
  `open-schedule`, `set-workspace-side`, `open-add-case`) clears `formDrafts`.
- `open-case` clears `formDrafts` before it selects the other case.

Only Add a case asks first (`leaveAddCaseFirst` and its `leave-add-case`
dialog). Issue #283 came up in the workspace switch change: an Admin who is
also a Reviewer, partway through a contact note on the office case page,
presses **Cases** and loses the note.

## Decision log

**Q1 — Scope.** On a case page, every way out that would drop unsaved input
asks "Leave without saving?" first:
- the Office / Cases switch;
- the office case page's "Switch to Cases" hint (it also uses `set-workspace-side`);
- every sidebar link: Work board, All cases, Add a case, My profile,
  Volunteers, Schedule, Post an update, Season settings;
- opening a different case (`open-case`).

Out of scope: Sign out (it still leaves without asking), browser
refresh or close, and a drawer's own Cancel.

**Q2 — What counts as unsaved.** A case page is open, and `formDrafts` holds at
least one entry that is not an empty string. That covers typed text, an edit to
a saved value (`{ value }`, including an edit back to empty) and an unsent tick
(`{ checked }`). The version-2 controls (`editAnswers`) appear only on client
intake and Add a case, so they play no part here.

**Q3 — Where the guard lives.** Generalise `leaveAddCaseFirst` into one guard
that checks the screen first. Add a case keeps its own rule and its
`leave-add-case` dialog, unchanged. The case-page branch applies the Q2 rule
and opens the new dialog.

Alternatives considered: a separate case-page guard called beside the existing
one was rejected, because every exit would then need two calls; a
`beforeunload`-style global hook was rejected, because the exits are in-app
actions rather than page unloads, and refresh/close is out of scope.

**Q4 — The dialog.** A new dialog, `leave-case`:
- title "Leave without saving?";
- lead "What you typed on this case is not saved yet. If you leave now, it is lost.";
- buttons "Leave and discard" (`confirm-leave-case`) and "Keep editing".

It is built with `confirmBody`, like the other confirmation dialogs.

**Q5 — Confirm.** `confirm-leave-case` runs the chosen exit past the guard. The
dialog context carries `to` (the action), `side` (for `set-workspace-side`) and,
for `open-case`, the case id.

**Q6 — Keep editing.** It stays on the same side, page and tab, with the text
still there. Focus returns to the control that was pressed.

**Q7 — Specs to touch.**
- staff-workspaces: a scenario with unsaved input under "Pressing the switch on
  a list or a case keeps the person in place".
- volunteer-clearance: add `leave-case` to the dialogs that need no capability
  in "Every dialog is classified…". Without it, the "new key in no category"
  check fails.
- screen-states: add `leave-case` to the list of dialogs built from the shared
  confirm body.
- staff-case-work, probably: the sidebar links from a case page.

**Q8 — open-case is not reachable from a case page today (settled in the local
session).** Reading the code on main showed that no case page, office or
volunteer, has an `open-case` control. `open-case` appears only on lists: Work
board rows, the office queue, All cases, Workload, and the log-call drawer,
which opens from the queue. The notifications panel shows posted updates and
opens no case. Decision: the guard still covers `open-case`, so a control added
to a case page later is covered from day one. That coverage is proven by unit
tests on the guard and the handler wiring only, with no browser step.

**Q9 — Spec wording for open-case (settled in the local session).** No spec
scenario covers `open-case` from a case page, because canonical specs describe
testable behaviour and this path cannot be reached through the UI. The
requirement is worded generally ("every way out of a case page that would drop
unsaved input asks first"). Its scenarios cover the switch, the Switch to Cases
hint and a sidebar link.

**Q10 — Acceptance.**
- Unit tests: the guard (an empty string versus text, an edit or a tick; only on
  a case page) and the dialog body.
- A separate browser test, not part of the story, because the story's running
  time is close to its 900 s limit. An Admin who is also a Reviewer types half a
  contact note on the office case page and presses Cases, and the dialog opens.
  Keep editing keeps the text and the side. Leave and discard shows the volunteer
  case page. The test also covers one sidebar link. Per Q8, it has no open-case
  step.
- Checks: `npm test`, `npx openspec validate --all`, and the browser suites
  through the PR's CI.

## Constraints

- Front end only: no migration, no RPC change, no catalogue change.
- Staff screens stay English, so no client-text or 繁體 build is involved.
- Don't start Docker or the local stack on this machine. The browser and
  database suites run in CI.

## Plan review (Hailey, local session)

Before this round, the builder made three calls of its own: same-case `open-case`
does not ask; an emptied saved value counts; focus falls back to `#main`.
The review settled them as follows:

**Q11 — Opening the case already open.** Confirm "it does not ask" only if it keeps the drafts, the tab and the text. If it resets any of them, it must ask. Add a unit test either way. Checked against the code: `open-case` clears `formDrafts` before `selectCase`, even for the same case. `selectCase` keeps the tab, but the text goes. So it must ask, and the guard has no same-case exception.

**Q12 — The unsaved rule, in one line.** An entry counts if it is non-empty, or if it is empty and the field has a saved value. Add unit tests for "emptied a saved value" (counts) and "typed back to the saved value" (does not count).

**Q16 — The rule restated (second review).** That wording contradicted the typed-back test: a value typed back is non-empty, so it would count. The rule is now: an entry counts if it differs from the field's saved value (blank when nothing is saved). Ticks follow the same rule. The three unit tests stay. The review also asked for two things: proposal.md must say the focus fix applies after every redraw, and the plan must update everything that finds Switch to Cases by its old selector.

**Q13 — Focus after Keep editing.** `#main` is the last resort only. First find the control again by its action and target after the re-render, as leave-add-case does. Checked against the code: `describeFocus` ignores `data-side`, and the hint's button has the same action and side as the sidebar's Cases. So `data-side` joins `RELATED_KEYS`, and the hint's button gets an id.

**Q14 — Leave and discard clears the case's drafts.** Assert that switching back does not bring back the half note, either in the browser test or in a unit test.

**Q15 — Sign out.** Its scenario must say that it leaves without asking.
