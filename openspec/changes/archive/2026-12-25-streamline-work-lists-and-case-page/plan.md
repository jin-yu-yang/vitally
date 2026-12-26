# Work Lists and Case Page Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Put the work board, the office queue, All cases and the case page in the approved layout, keeping every function they have today.

**Architecture:** Two small shared modules (`src/menu.mjs`, `src/page-header.mjs`) and one name helper feed the existing pure renderers. The controller gains the open menu, today's shift and the list a case was opened from. Actions, payloads and rules do not change.

**Tech Stack:** Vanilla ES modules returning HTML strings, node:test, Playwright, plain CSS.

**Spec:** `openspec/changes/streamline-work-lists-and-case-page/`: `specs/` (what), `design.md` (how), `brainstorm.md` (the 32 functions to keep)

## Global Constraints

- Front end only: no file under `supabase/`, no new RPC, no dependency.
- Every function listed in `brainstorm.md` under "What the preview leaves out" stays, with its `data-action`, permission check, refusal text, and loading, failed and empty state.
- Escape every value with `esc`. A phone number is text only, never an attribute.
- Staff text is English. Client screens and `src/client-text.mjs` do not change.
- Reuse the `--vt-*` tokens. No new colour. State is never shown by colour alone.
- 390, 720, 1280 and 1920 px: no sideways page scroll. At 390 px controls are at least 44 px tall. Narrow means 800 px or less.
- Every control that is redrawn has a stable id or is found again by `describeFocus`.
- A changed test is renamed or converted. Remove one only when the code it covered is gone, and name that code in the commit body.
- Fictional data only. Never change `src/pcdc-logo.png`.
- Never start Docker or Supabase. The `tests/browser*.mjs` and `tests/auth-browser.mjs` suites run in CI only.

## Review Focus

1. A live redraw while a filter or status menu is open: it stays open and keeps focus (Task 1).
2. A saved filter from before this change, such as a `poolStage` with no `poolPhase`, or a `poolStage` outside the saved phase: the list and the menu agree (Task 4).
3. A name with HTML characters, only a last name, or only spaces: escaped, shown, or "No name yet" (Task 3).
4. A case opened from a list the person can no longer open: the link back leads to their board (Task 5).
5. Switching Log contact from Phone to Text after choosing "No answer": the hidden outcome is not sent (Task 7).

---

### Task 1: Filter menus, on the office queue

**Files:**
- Create: `src/menu.mjs`, `tests/menu.test.mjs`
- Modify: `src/controller.mjs`, `src/app.mjs`, `src/office-views.mjs`, `src/views.mjs` (pass `openMenu`), `src/styles.css`
- Test: `tests/office-views.test.mjs`, `tests/controller.test.mjs`

**Interfaces:**
- Produces, in `src/menu.mjs`:
  - `menu({ id, label, items, open = false, on = false, name = "", className = "" }) → string`. Item: `{ label, action, attrs = "", count, checked, indent = false, disabled = false, reason = "" }`. With `checked` a boolean the item is `menuitemradio` with `aria-checked`; without it, `menuitem`.
  - `filterMenu({ key, value, options, open, name }) → string`. `options` is `[[value, label, count, indent?], …]` with `all` first. Items carry `data-action="set-board-filter" data-filter="<key>" data-value="<value>"`. Returns `""` when there are fewer than two options besides `all` and `value` is `all`.
  - `clearFilters(keys, on) → string`: a `Clear` text button, `id="clear-filters"`, `data-action="clear-filters" data-keys="a,b"`, or `""` when `on` is false.
  - `nextItem(key, at, count) → number|null` for ArrowDown, ArrowUp (both wrap), Home and End.
- Markup: button `id="menu-<id>"`, `data-action="toggle-menu" data-menu="<id>"`, `aria-haspopup="menu"`, `aria-expanded`; list `id="menu-<id>-list" role="menu"`, drawn only when open; items `id="menu-<id>-<index>"`, `tabindex="-1"`. A filter's menu id is `filter-<key>`.
- Produces, in the controller: `state.openMenu` (a menu id or `null`, not saved with the window) and `setOpenMenu(id | null)`. `navigate`, `selectCase`, `setCaseTab`, `setBoardFilter`, `clearBoardFilters` and opening a dialog set it to `null`.

- [ ] **Step 1: Write the failing tests** in `tests/menu.test.mjs`

```js
test("a filter menu shows its choice, counts and tick", () => {
  const html = filterMenu({ key: "language", value: "Cantonese", open: true, name: "Language",
    options: [["all", "Any language", 5], ["Cantonese", "Cantonese", 3], ["Mandarin", "Mandarin", 0]] });
  assert.match(html, /id="menu-filter-language"[^>]*aria-expanded="true"/);
  assert.match(html, /data-value="Cantonese"[^>]*aria-checked="true"|aria-checked="true"[^>]*data-value="Cantonese"/);
  assert.match(html, /class="menu-item is-zero"[^>]*data-value="Mandarin"/);
  assert.match(html, /class="menu-button is-on"/);
});
test("a closed menu draws no choices", () => { /* same call, open: false */ assert.doesNotMatch(html, /role="menu"/); });
test("a filter with one real choice is hidden unless it is on", () => {
  const options = [["all", "Any service", 2], ["In person", "In person", 2]];
  assert.equal(filterMenu({ key: "service", value: "all", options }), "");
  assert.notEqual(filterMenu({ key: "service", value: "In person", options }), "");
});
test("labels are escaped", () => assert.match(menu({ id: "x", label: "<b>", items: [] }), /&lt;b&gt;/));
test("nextItem wraps and knows Home and End", () => {
  assert.deepEqual([nextItem("ArrowDown", 2, 3), nextItem("ArrowUp", 0, 3), nextItem("Home", 2, 3), nextItem("End", 0, 3), nextItem("a", 0, 3)], [0, 2, 0, 2, null]);
});
```

- [ ] **Step 2: Write the failing queue and controller tests**
  - The queue has `menu-filter-officeKind` ("All work" first) and `menu-filter-language`, and no `toggle-queue-filters`.
  - An Intaker's open menu lists exactly `intakerKinds(person)`.
  - `Close unsigned cases…` shows with `officeKind: "signing"` and a case at `review_approved`; not with `officeKind: "all"`; not with no such case; never for a volunteer.
  - Counts: a type's count follows the chosen language, and a language's count follows the chosen type.
  - A realtime refresh in the controller keeps `openMenu`; `setBoardFilter` clears it.
- [ ] **Step 3: Run** `node --test tests/menu.test.mjs tests/office-views.test.mjs tests/controller.test.mjs`. Expected: the new tests FAIL.
- [ ] **Step 4: Implement** the module, the state and the queue. Keep "Office queue", "most urgent first", the "N open · N over 3 days" line and the two undo buttons. Remove `queueFiltersOpen`, `toggleQueueFilters` and the `.queue-filters-phone` rules.
- [ ] **Step 5: Wire `app.mjs`:** toggle on press, focus the ticked item (or the first) when opened by keyboard or press; ArrowDown, ArrowUp, Enter and Space open; arrows, Home and End move; Escape closes and returns to `#menu-<id>` before the label menu and sidebar peek handlers see it; Tab closes; a press outside closes without stopping that press; choosing returns focus to the button; `clear-filters` calls `clearBoardFilters(keys)` and focuses the first filter button.
- [ ] **Step 6: Style** from the preview: button borderless, 44 px tall, tinted when on; count pill; list 270 px wide and never wider than the window; ticked row; zero count in `--vt-muted`; indented item 20 px in. The filter row wraps, with no rule under it.
- [ ] **Step 7: Run** the three files again, then `npm test`. Expected: PASS.
- [ ] **Step 8: Commit** `Filter menus, first on the office queue`

### Task 2: Page header, check-in control and side menu

**Files:**
- Create: `src/page-header.mjs`, `tests/page-header.test.mjs`
- Modify: `src/views.mjs`, `src/profile-views.mjs`, `src/schedule-views.mjs`, `src/volunteer-check-in.mjs`, `src/controller.mjs`, `src/app.mjs`, `src/styles.css`
- Test: `tests/shell.test.mjs`, `tests/volunteer-check-in.test.mjs`, `tests/controller.test.mjs`, `tests/profile-views.test.mjs`, `tests/schedule-views.test.mjs`

**Interfaces:**
- Produces: `pageHeader({ line = "", title, titleHtml, intro = "", back = null, checkIn = "", actions = "" }) → string` (`back` is `{ label, action }`; the root is `<div class="page-intro page-header">`; one `<h1>`), and `checkInControl(state) → string` in `src/page-header.mjs`; `shiftLine(shifts, today) → string` in `src/volunteer-check-in.mjs`.
- Produces: `state.checkIn.shifts` (`[{ startHour, endHour }]` for today). `readMyCheckIn` reads `store.myShifts()` beside its own read; a failure leaves `[]` and sets no error.
- `frame(...)` in `views.mjs` calls `pageHeader` and passes `checkInControl(state)`. `appShell` loses `strip`.

- [ ] **Step 1: Write the failing tests**
  - `shiftLine([{date:"2027-02-06",startHour:13,endHour:17}], "2027-02-06")` is `"Your shift: 1–5 pm"`; two shifts join with ", "; another day's shift gives `""`. Use the hour wording `volunteer-schedule.mjs` already has.
  - `checkInControl` keeps every case `checkInStrip` had in `shell.test.mjs` (busy, not cleared, client, `canCheckIn` false), with `data-action="check-in"` and `"check-out"`, and "Checked in since 9:52 am". The shift shows only while not checked in.
  - Each staff screen has exactly one `<h1>` and one check-in control; the setup screen has none.
  - Season settings, Post an update, Volunteers, My profile, Schedule and All cases have no `class="overline"`; the work board's line is "Volunteer workspace", Follow-ups' is "Office workspace"; neither has an intro.
  - The controller: a `myShifts` that rejects leaves `checkIn.open` and `canCheckIn` right and `error` null.
- [ ] **Step 2: Run** the listed test files. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** The page title for All cases is "All cases". Actions sit in the header; Add a case stays on Follow-ups and All cases.
- [ ] **Step 4: Side menu at 800 px or less:** in `app.mjs`, `matchMedia("(max-width: 800px)")` closes it at start, when the query starts to match, and after an action from `.app-sidebar` that changes the page. Add `controller.setSidebar(open, { remember = true })`; these closes use `remember: false`, so a wide window's choice is kept.
- [ ] **Step 5: Style:** title 36 px (28 px narrow); the control 40 px tall at the right, 44 px and on its own line under the title when narrow; checked in shows a green dot beside the words and an outlined Check out. Remove the `.check-in-strip` rules.
- [ ] **Step 6: Run** the files, then `npm test`. Expected: PASS.
- [ ] **Step 7: Commit** `One staff page header, with check-in beside the title`

### Task 3: Work board

**Files:**
- Create: `src/case-names.mjs`, `tests/case-names.test.mjs`
- Modify: `src/staff-views.mjs`, `src/office-views.mjs`, `src/domain.mjs`, `src/volunteer-workload.mjs`, `src/app.mjs`, `src/styles.css`
- Test: `tests/staff-views.test.mjs`, `tests/office-views.test.mjs`, `tests/domain.test.mjs`, `tests/fixtures/empty-states.json`, `tests/empty-states.states.mjs`

**Interfaces:**
- Consumes: `filterMenu`, `clearFilters` (Task 1).
- Produces, in `src/case-names.mjs`: `caseName(record) → string` (first and last name from `record.answers`, trimmed, or `"No name yet"`); `caseLink(record) → string`: `clientNumberTag(record)` then `<button class="board-reference" data-action="open-case" data-case-id data-reference="<Application ID>">name</button>`. `taxpayerName` in `volunteer-workload.mjs` keeps its "—" and shares the same joining code.

- [ ] **Step 1: Write the failing tests**
  - `caseName`: "Wei Chen"; only a last name gives "Chen"; spaces or no answers give "No name yet"; `caseLink` escapes `<img>`.
  - `BOARD_TABS[0]` is `["available", "Unclaimed"]`.
  - A row's text holds the number and name and not the reference; the reference is only in `data-reference`.
  - The Unclaimed tab has no Phone heading or cell. In search results an unclaimed case's Phone cell is "—" and the row holds none of its last four digits. A case someone else prepares keeps the locked mask.
  - Service menu is absent with one service, present with two. Everyone / Mine is `menu-filter-assignment` on the two waiting tabs only.
  - No `<h2>` "Work board"; the section has `aria-label="Cases"`; a search shows `<h2>Search results</h2>` and Clear search.
  - The note is "Names are shown so you can recognize returning clients. Submitted, approved and closed cases are not on these tabs; find one by its client number or Application ID. Phone numbers stay masked: on cases you work on, hover over or tab to a number to see it."
  - The search form: `placeholder="Client # or Application ID"`, a submit button with `aria-label="Find"` and no visible word.
- [ ] **Step 2: Run** the listed files. Expected: the new tests FAIL.
- [ ] **Step 3: Implement**, and use `caseLink` in the office queue's rows; its note becomes "Waiting turns amber at 3 days and red at 5. Names are shown so you can recognize returning clients." Labels stay under the name. Column order does not change.
- [ ] **Step 4: Style:** find box 270 by 40 px at the right of the tabs row's title line (full width and 44 px narrow), with the magnifier inside; tabs, then menus to their right, wrapping. Update the phone card layout for the missing Phone cell.
- [ ] **Step 5: Run** the files, then `npm test`. Expected: PASS.
- [ ] **Step 6: Commit** `Work board: names, Unclaimed, filter menus and a small find box`

### Task 4: All cases

**Files:**
- Modify: `src/pool-views.mjs`, `src/controller.mjs`, `src/app.mjs`, `src/styles.css`
- Test: `tests/pool-views.test.mjs`, `tests/controller.test.mjs`, `tests/fixtures/empty-states.json`

**Interfaces:**
- Consumes: `menu`, `filterMenu`, `clearFilters` (Task 1); `caseLink` (Task 3).
- Produces: `stageChoices(cases, chosen) → [{ phase, stage, label, count, indent }]` in `pool-views.mjs`; `setBoardFilters(patch)` in the controller (one save, one render, closes the menu). A stage item is `data-action="set-pool-stage" data-phase data-stage`.

- [ ] **Step 1: Write the failing tests**
  - `stageChoices` gives All cases, then the phases in this order: Intake, Unclaimed, Waiting for preparation, Waiting for review, Waiting on client, Filing, Needs attention, Done, Closed. Unclaimed, Done and Closed appear once, with no stage under them; Waiting for review is followed by Pending review and Review in progress, indented.
  - Counts ignore the chosen phase, stage and reason, and follow the other filters.
  - A saved `{ poolStage: "review_ready" }` with no phase gives phase `review`, stage `review_ready`; `{ poolPhase: "filing", poolStage: "review_ready" }` drops the stage. A phase of one stage never needs `poolStage`.
  - Closed shows the reason menu; another phase does not, and its reason is "all".
  - Labels: "Any label", "Any preparer", "Any reviewer", "Unassigned", "No label". People with no capabilities are not offered.
  - Rows hold the number and name, not the reference, and no `pool-phase`. No `<h2>`; the section has `aria-label="Cases"`.
  - Clear shows with any filter on, the stage menu included, and is not repeated in the empty state.
  - The note is "Names are shown so you can recognize returning clients. Phone numbers stay masked until you hover over or tab to them, so they don't show on a shared screen."
- [ ] **Step 2: Run** both files. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** The stage menu's id is `filter-poolStage`; its button shows the chosen stage, else the phase, else "All cases". Its list is 300 px wide and scrolls inside itself. Remove the `select[data-board-filter]` handler and `clear-pool-filters` once nothing uses them.
- [ ] **Step 4: Run** the files, then `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `All cases: one stage menu, filter menus and names`

### Task 5: Case page header and Overview

**Files:**
- Modify: `src/staff-views.mjs`, `src/admin-views.mjs`, `src/views.mjs`, `src/controller.mjs`, `src/window-state.mjs`, `src/app.mjs`, `src/styles.css`
- Test: `tests/staff-views.test.mjs`, `tests/admin-views.test.mjs`, `tests/shell.test.mjs`, `tests/controller.test.mjs`, `tests/window-state.test.mjs`

**Interfaces:**
- Consumes: `pageHeader` (Task 2), `caseName` (Task 3).
- Produces: `state.caseFrom` (`"staff" | "office-cases" | "office-volunteers"`), saved with the window. `selectCase` sets it from the current screen when that is one of the three, and leaves it alone when a case page is already open. `caseHeader(record, person, principal, ui)` and `caseDetails(record, ui)` keep their names.

- [ ] **Step 1: Write the failing tests**
  - The `<h1 id="case-title" tabindex="-1">` is "#1044 Wei Chen"; with no name "#1044 No name yet"; with no number the words `clientNumberLabel` gives, then the name.
  - The link back: "Work board" or "Follow-ups" for `staff`, by side; "All cases" for `office-cases`; "Volunteers" for `office-volunteers`; a volunteer with a saved `office-cases` gets "Work board". Its action is the existing `open-board`, `open-cases` or `open-volunteers`, so "Leave without saving?" still asks.
  - Header card at `preparation_ready`: "Step 3 of 10 · Next: Filing in progress", ten bar parts with 2 done and 1 current. At `accepted`: "Step 10 of 10", no Next, all done. At `corrections_required`: "Corrections in progress" and step 4. At `on_hold`, `awaiting_documents` and `rejected`: the stage first, then "On step N of 10 · <step>". At `closed`: the stage with its reason, no "Step", bar neutral.
  - All steps toggles `#case-lifecycle`, which holds the ten names with today's states and `aria-current`; it reads "Hide steps" when open.
  - The card holds preparer, reviewer, labels with their menu, and the Application ID; not "Signed in as". `NO_LINKED_VOLUNTEER` shows when there is no person.
  - The volunteer Overview's order is next step, Case details, then Filing. Case details at `preparation_ready` has no "Not prepared yet", "Not recorded yet", "Nobody yet" or "Not reminded yet". At `review_ready` it says "Waiting for a reviewer. It can't be someone who prepared this return."
  - Two attempts: both show, with questionnaires, findings and resolution, and Download Exit Form on the approved one.
  - The TaxSlayer sentence shows at `preparing` and `corrections_required`.
  - The office Overview has every panel it has today.
- [ ] **Step 2: Run** the listed files. Expected: the new tests FAIL.
- [ ] **Step 3: Implement.** Case details is one `section.case-details` with `<h2 id="details-title">Case details</h2>`, a facts grid (Intake checks, Updated, Return version, Prepared by, Last reminded), an `<h3 id="milestones-title">Preparation milestones</h3>` and an `<h3 id="review-title">Review</h3>`. The office's has the facts only.
- [ ] **Step 4: Style** from the preview: bar of ten 6 px parts; steps in five columns (two narrow); people, labels and Application ID on one wrapping line; back link 44 px tall when narrow.
- [ ] **Step 5: Run** the files, then `npm test`. Expected: PASS.
- [ ] **Step 6: Commit** `Case page: whose case it is, where it stands, and each fact once`

### Task 6: Intake answers and Documents

**Files:**
- Modify: `src/staff-views.mjs`, `src/controller.mjs`, `src/app.mjs`, `src/styles.css`
- Test: `tests/staff-views.test.mjs`, `tests/admin-views.test.mjs`, `tests/controller.test.mjs`, `tests/onedrive-documents.test.mjs`

**Interfaces:**
- Consumes: `menu` (Task 1).
- Produces: `openPanels` keys `answers:<step id>`; `toggleAnswers(stepId)` and `setAnswersOpen(stepIds)` in the controller; actions `toggle-answers` (`data-step`), `open-all-answers` and `close-all-answers`; document status menu id `doc-<slot>`.

- [ ] **Step 1: Write the failing answers tests**
  - Every step is `<button aria-expanded="false" aria-controls="answers-<step>">` inside an `<h3>`, and its body has `hidden`; with `openPanels: ["answers:income"]` only Income is open.
  - The rows, in order and wording, equal the rows `answersPanelV2` gives today for the fixture case (capture them before editing).
  - A step with two "Not sure" answers says "2 not sure"; one with none says nothing. The line above says "2 answers are "Not sure". Ask about them at the interview."
  - A sub-heading equal to its step's title is not drawn; the others are.
  - "Wording used", masked phones and "Not answered" are unchanged.
  - In the controller, open sections survive `setCaseTab` and a refresh, and are gone after another case is selected.
- [ ] **Step 2: Write the failing documents tests**
  - One row per document with its owner under the name.
  - The visible button is Mark received, then Mark verified, then none. The other actions, both undo steps and Move are in the menu with the same `data-action`, `data-slot` and `data-status`.
  - A refused action is in the menu as a disabled item with its reason as text.
  - Marks are only "Maybe needed", "Optional" and "Moved up by the office". "Asked by" and the reported time stay.
  - Someone who may not set documents gets the status as text.
- [ ] **Step 3: Run** the listed files. Expected: the new tests FAIL.
- [ ] **Step 4: Implement.** After a document action focus goes to `#menu-doc-<slot>`, or to the row when it is gone, as today.
- [ ] **Step 5: Style:** answers grid `1.25fr 1fr` at 17 px, one column narrow; "Not sure" rows shaded; document rows at least 60 px with a 202 px status menu, wrapping narrow.
- [ ] **Step 6: Run** the files, then `npm test`. Expected: PASS.
- [ ] **Step 7: Commit** `Intake answers fold by section; one row per document`

### Task 7: Log contact dropdowns

**Files:**
- Modify: `src/staff-views.mjs`, `src/app.mjs`, `src/form-values.mjs` (only if a select's draft needs it), `src/styles.css`
- Test: `tests/staff-views.test.mjs`, `tests/admin-views.test.mjs`, `tests/contact-log.test.mjs`, `tests/form-values.test.mjs`

**Interfaces:**
- Consumes: `logContactForm(...)` with its present arguments; field names `direction`, `withWhom`, `otherName`, `method`, `purpose`, `outcome`, `contactAt`, `note` as they are in the code today.
- Produces: a `<select>` for each choice, with the ids the groups' scope gives today. The two outcome selects sit in `fieldset[data-outcome-group]`, one hidden and disabled.

- [ ] **Step 1: Write the failing tests**
  - A new form: `direction` is `outgoing` and `method` is `phone`; `withWhom`, `purpose` and `outcome` start on a disabled, empty "Choose" and are `required`.
  - The option values and labels equal the button groups' today (capture them before editing).
  - Editing an entry selects its values.
  - An incoming or in-person entry shows no outcome select, and one is never sent.
  - Phone with "No answer", then Text: the voice select is disabled, so `FormData` has no `no_answer`.
  - A changed select is unsaved input; changed back, it is not.
  - The form in Follow-up tasks, the office drawer and Edit is the same markup.
- [ ] **Step 2: Run** the listed files. Expected: the new tests FAIL.
- [ ] **Step 3: Implement**, reading select values in `syncContactForm`. Remove `segGroup` and its styles only if nothing else uses them.
- [ ] **Step 4: Style:** three columns, two at 800 px or less, one at 480 px or less; controls 44 px when narrow; the note spans the row beside the button.
- [ ] **Step 5: Run** the files, then `npm test`. Expected: PASS.
- [ ] **Step 6: Commit** `Log contact uses dropdowns`

### Task 8: Browser suites and docs

**Files:**
- Modify: `tests/browser.mjs`, `tests/browser-tax-year-2026.mjs`, `tests/auth-browser.mjs`, `tests/browser-helpers.mjs`, `tests/support/story-pages.mjs`
- Modify: `docs/developer/frontend.md`, `docs/demo-script.md`, `docs/setup.md`

**Interfaces:**
- Consumes: every id, action and label above.
- Produces, in `tests/support/story-pages.mjs`: `rowFor(page, reference)` (the row holding `[data-reference="<reference>"]`), `chooseFilter(page, key, value)`, `choosePoolStage(page, { phase, stage })`, `chooseStatusAction(page, slot, attributes)`, `openAnswers(page, stepId)`.

- [ ] **Step 1: Find every use** of a changed hook or word: `board-reference` text matches, `field-pool`, `clear-pool-filters`, `toggle-queue-filters`, `check-in-strip`, "Case pool", "One case", "Available", "Signed in as", radio names of Log contact, `mark-card`, `doc-`, `answers-`, "Independent review".
- [ ] **Step 2: Move each use** to a helper or the new word. Keep each assertion's purpose; where it checked that a list shows no name, it now checks the name and that an unclaimed case shows no phone digits.
- [ ] **Step 3: Add browser checks:** a filter menu by keyboard only (open, move, Escape, focus back); a menu that stays open through another window's claim; All cases' back link after a reload; sections open across tabs; the 720 px side menu closed at first; no sideways scroll on the three lists and each case tab at 390, 720, 1280 and 1920 px.
- [ ] **Step 4: Update the docs** where they quote a changed word, control, module or state field, and add `menu.mjs`, `page-header.mjs` and `case-names.mjs` to the module map.
- [ ] **Step 5: Run** `npm test`, `node --check` on each changed suite, `npm run build:hant -- --check` and `npx openspec validate --all`. Expected: all pass.
- [ ] **Step 6: Commit** `Browser suites and docs follow the new lists and case page`
