## Context

Staff screens are pure string renderers redrawn whole from the controller's snapshot, also on every realtime update. `app.mjs` handles events by `data-action` and restores focus by element id. Filters live in `state.boardFilters`, saved per window. `cases.answers` is already in the staff list, and `vitally_my_shifts` already returns the caller's week.

## Goals / Non-Goals

**Goals:** the approved layout for the lists and the case page; every function kept; shared pieces built once for Changes 2 and 3; no sideways scroll at 390, 720, 1280 and 1920 px.

**Non-Goals:** the bodies of the Change 2 and 3 pages; who may read a case (#162); any database change.

## Decisions

### D1: One menu component, open state in the controller
`src/menu.mjs` draws the button and its `role="menu"`. `state.openMenu` names the open one, so a live redraw keeps it open and focus returns by id. Alternative: DOM-only toggling, which a redraw would undo.

### D2: Filter choices keep their hooks and saved keys
Items carry `data-action="set-board-filter"`, `data-filter` and `data-value`. A count is what the list would show if that item were chosen with the other filters as they are. The stage menu sets `poolPhase` and `poolStage` together through `setBoardFilters`; a saved stage without its phase gets the phase, and a stage outside the saved phase is dropped.

### D3: One page header
`src/page-header.mjs` holds `pageHeader` and `checkInControl`. Every staff page uses it, so the check-in control cannot be missing from one.

### D4: Today's shift from `vitally_my_shifts`
It is read beside `vitally_my_check_in`, compared with that answer's `today`. A failed or missing read shows no shift text and raises no error.

### D5: The way back is remembered
`state.caseFrom` records the list a case was opened from and is saved with the window. If the person may not see that list on the side they are on, the link goes to their board.

### D6: Progress summary
The full step list stays in the page, hidden until All steps, with the same step states as before. Off-path stages name their stage first and the step they belong to second.

### D7: Folding answers use `openPanels`
Keys are `answers:<step id>`. They already survive redraws and tab changes and clear when another case opens.

### D8: Log contact keeps its field names
Dropdowns replace radios under the same names, so payloads, drafts and rules do not change. The outcome dropdown not in use is hidden and disabled.

### D9: Side menu below 801 px
There it lies over the page, so it starts closed, closes after a page is chosen, and closes when the window becomes narrow. At wider sizes nothing changes.

## Risks / Trade-offs

- [Names on shared screens] → accepted in the brief; phones stay masked; access itself is #162.
- [Folded answers can hide a required unanswered question] → Open all, and the count of "Not sure" answers above the sections.
- [Many browser tests find rows by Application ID] → rows carry `data-reference` for tests; the ID is not shown as text.
- [No local database stack] → the browser suites run in CI.

## Migration Plan

Front end only: deploy with the merge, roll back by reverting it. Saved filters from before still work.

## Open Questions

None.
