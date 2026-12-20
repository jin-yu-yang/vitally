# Retrospective: add-13614c-rev-10-2026

> Written: 2026-12-20 (after verify passed)
> Commit range: `f26b93b..7e514b0` (propose, apply, verify), plus the retrospective and archive commits
> Worktree: D:/dev/vitally-13614c-2026

---

## 0. Evidence

- **Commit range**: `f26b93b..7e514b0`, 29 commits on top of #322's head (`make-tax-year-follow-season`). That is the propose commit, the CI-step naming commit, 12 tasks with their fix rounds, 4 tick commits, the 3 final-review fixes and verify. `main` (61bf945) was already contained, so no merge was needed.
- **Diff size**: +5425 / -513 lines across 76 files before verify. The largest pieces:
  - `supabase/migrations/070_tax_year_ranges.sql` (+518, hand-written);
  - `src/intake-catalogue-data.mjs` (475 lines changed, generated);
  - `tests/browser-tax-year-2026.mjs` (+349);
  - the three Rev. 10-2026 PDFs (binary);
  - the planning artifacts.
- **Tasks done**: 34/34
- **Active hours**: about 9 for apply (2026-12-19 evening to 2026-12-20 morning), much of it waiting on CI. Propose and the rulings were earlier on Dec 19.
- **Subagent dispatches**: 29 fresh dispatches, plus 5 resumes:
  - 12 task implementers and 1 fix-wave implementer;
  - 11 task reviewers (Tasks 1–11) and 1 final reviewer;
  - 4 scoped re-reviews (Tasks 2, 3, 4 and the fix wave);
  - Task 12 (verification) was run by an implementer and had no reviewer;
  - the 5 resumes: Task 2 fix, Task 3 R6, Task 3 fix, Task 4 fix, Task 5 R8.
- **New external dependencies**: none. The three IRS forms are committed as downloaded and pinned by SHA-256.
- **Bugs encountered post-merge**: none yet (not merged; the PR waits for #322).
- **OpenSpec validate state at archive**: pass (30/30; length warnings only).
- **Test coverage signal**:
  - `npm test`: 2800 (2738 before; +62).
  - New database tests in `database-intake.mjs` and `database-shaded.mjs`.
  - A new browser test, `test:browser:ty2026` (4 tests).
  - Full CI [50587209002](https://github.com/jin-yu-yang/vitally/actions/runs/50587209002) on bc5b2f1: all 5 jobs green on the first attempt.

Commit chain:

```
f9103cc Propose add-13614c-rev-10-2026: Form 13614-C Rev. 10-2026 (#42)
4214717 add-13614c-rev-10-2026: name the CI step; document test:browser:ty2026 (#42)
93909ea Add the Rev. 10-2026 13614-C files, pinned (#42)
f19a36c Catalogue builder: tax-year ranges and the Q9.2 fixed-year exception (#42)
2f02ebe Catalogue builder: refuse a "- [tax years …]" line in page text (#42)
9101202 Resolve tax-year ranges in the browser; options not offered count as unanswered (#42)
43fa970 Resolve a question's tax-year range away: dropped out of range, condition removed in range (#42)
3ff90cb A stale option is missing, never invalid; one page-text join for builder and browser (#42)
97c3cd9 Catalogue: the Rev. 10-2026 questions, options and wording for tax year 2026 (#42)
963fe0f visibleAnswers drops answers to questions the tax year doesn't ask (#42)
654029a Database tests: tax-year ranges and shaded keys by tax year (#42)
7911dc5 070: tax-year ranges in the loader and checks; shaded keys by tax year (#42)
9a79e09 Database tests: browser at tax year 2025 in the mirror; probe in version 2; SC for season 2027 (#42)
9ebef2c Sample answers complete a draft in every tax year; taxYear for one year's shape (#42)
efdea18 database-redesign: complete answers at tax year 2025, the catalogue it reads (#42)
fb0d005 Tasks: groups 1–5 done (#42)
9321f5c Draft 13614-C for tax year 2026: per-form maps by printed label; pages from the PDF (#42)
6b6b626 Shaded section by tax year: 103 keys for 2026 (#42)
c9095b1 Document cards follow the 2026 questions (#42)
474a2aa Note why the empty-state fixture's Tax year row reads 2026 (#42)
b9e3527 Tasks: groups 6–9 done (#42)
e5da573 Browser acceptance for a tax-year-2026 workspace in EN, zh-s and zh-t (#42)
7f78dab Developer guide: 13614-C revisions by tax year (#42)
7db5d65 Tasks: groups 10–11 done (#42)
b1f4727 A choice the tax year doesn't offer is never printed as its raw value (#42)
94c60e8 Test: no consent leaves the zh-s and zh-t 2026 Form 15080 blank (#42)
bc5b2f1 Review notes: meta description year, guide fixes, shaded_keys against shadedFieldsFor (#42)
a7887c3 Tasks: group 12 done; apply complete (#42)
7e514b0 Verify add-13614c-rev-10-2026: pass with warnings (#42)
```

---

## 1. Wins

- **Tax year 2025 was held by evidence, not inspection.**
  - #250's untouched fixture `tests/fixtures/intake-catalogue-ty2025.json` still equals `catalogueFor(2025)` after the 2026 content landed (R6 made that possible).
  - The Task 6 reviewer showed every 2025 draft page's content stream is byte-identical to the base commit.
  - The story legs passed unedited in run 50587209002.
- **Mapping by printed label was checked three times.**
  - Each implementer read the pdfjs text beside every widget it mapped.
  - The Task 6 and Task 7 reviewers spot-checked with their own scripts.
  - Task 12 tabulated every answer-driven and shaded item on all three forms against the blank form's labels.
  - The known traps held: EN `reportLossNo[1]` is the gig No; the zh-s W-2 and overtime counts are swapped against zh-t; `numberVIN` is the vehicle credit in 2025 and 1098-VLI in 2026.
- **The browser and the database agree, and tests tie them together.**
  - The browser's `offeredAnswers` and `missingToSubmit` mirror 070's `intake_offered` and `intake_missing`. A database test compares their missing lists for 7 answer sets in both years.
  - `shaded_keys(year)` is compared directly with `shadedFieldsFor(year)` for 2024–2027 (bc5b2f1).
- **The acceptance test passed on its first CI run.** `tests/browser-tax-year-2026.mjs` checks:
  - the served PDF's SHA-256;
  - each box of the flattened drafts. `tests/support/flattened-draft.mjs` reads them back, and its unit test proves negatives both ways.
- **The final review found a real client-visible leak.** No task review saw it: a stale option printed as its raw value ("check", "direct_pay") on the summary, submitted page, staff answers, office summary and conflict form. b1f4727 fixed all five readers.

## 2. Misses

- 🟡 [painful | evidence: run 50574300606, ruling R8] **A test helper changed meaning under the new default year.** Task 4 made `makeSampleAnswers()` keep only the active year's questions. With the default at 2026 it dropped `evt_energy`, so 16 database tests failed at Submit on tax-year-2025 cases. Seeding through `tools/admin/seed-values.mjs` would have made incomplete cases too. Task 5 found it only by running every database file; a run of just the touched files would have missed it.
- 🟡 [painful | evidence: Task 3 review ⚠️1, 3ff90cb; final review I-1, b1f4727] **"Counts as unanswered" was delivered reader by reader.** Task 3 made it hold for the missing list. Its review found Submit still called the value invalid. The final review found five display readers still printing the raw value. Each reader that formats a case's answers had to opt in to `offeredAnswers`.
- 🟡 [painful | evidence: Task 2 NEEDS_CONTEXT, R2/R4] **The builder numbers its migration after the highest file, so 070/071 needed a manual rename twice.** The generated file came out as 070 in Task 2 and again in Task 4. Each time it was renamed to 071 by hand, because 070 was reserved for the hand-written migration.
- 📌 [nit | evidence: Task 11 review, bc5b2f1] **The new docs named the wrong test file for the 2026 pins.** Fixed in the fix wave.
- 📌 [nit | evidence: ledger] **Some subagents left background work running after they reported.** Tasks 9, 11 and 12 did this, and their tasks were stopped by id to save memory on this ~1 GB machine.

## 3. Plan deviations

| Plan task | What changed | Why |
|-----------|--------------|-----|
| 1 | Absorbed all default-year test fallout (96 tests in 13 files pinned to 2025) | R1: every task ends green |
| 2, 4 | The generated catalogue migration was renamed to 071 by hand | R2/R4: the build numbers after the highest file; 070 is hand-written |
| 2 | The page-text `- [tax years` refusal was added | Task 2 review: a plain bullet bypassed the fixed-year guard |
| 3 | `resolveCatalogue` drops out-of-range questions; `isQuestionId` and the shared `tidyLines` were added; Submit treats a stale option as missing only | R6, and the Task 3 review |
| 4 | Sub-step pruning, per-year 繁體 sources, a `makeSampleAnswers` filter; `visibleAnswers` drops questions the year doesn't ask | needed for R6 parity, 繁體 coverage, and R7 |
| 5 | Sample answers complete every year by default, with `{ taxYear }` for one year; `database-redesign` pinned to 2025 | R8, after the full database run failed |
| 6 | `draftFields`/`draftFieldNames` need a year (default dropped); per-form `commentLines` | the 2026 Chinese comment boxes have unevenly spaced ruled lines |
| 7 | An uploaded copy of another tax year is refused | plan Review Focus 4; a spec scenario was added in Task 11 |
| 9 | Only a fixture comment | R1 had already moved the no-case text |
| 10 | Added a flattened-draft reader and moved 4 story helpers to `tests/browser-helpers.mjs`; also listed in README and setup.md | the drafts are flattened, and the command lists must stay consistent |
| 11 | Also: Design Conventions in both intake documents (with YYYY), the D5 note, the shaded-section scenario, migration counts | carried from Tasks 4, 6 and 7 |
| — | The final review and its fix wave ran before Task 12 | so verification covered the final commit |

## 4. Skill / workflow compliance

| Skill                                            | Used |
|--------------------------------------------------|------|
| superpowers:brainstorming                        | ✓ (Dec 1 scope; Dec 19 brainstorm.md with the comparison report) |
| superpowers:writing-plans                        | ✓ (plan.md, 12 tasks) |
| superpowers:using-git-worktrees                  | ✓ (worktree D:/dev/vitally-13614c-2026 created for propose, reused for apply; baseline 2738 pass) |
| superpowers:subagent-driven-development          | ✓ (ledger, pre-flight scan, per-task reviews, final review and one fix wave) |
| (transitive) superpowers:test-driven-development | ✓ (RED/GREEN in each report; database tests written before 070 and run red on CI first, run 50573609607) |
| (transitive) superpowers:requesting-code-review  | ✓ (11 task reviews, 4 re-reviews, a final review on opus) |
| superpowers:finishing-a-development-branch       | pending: step 9, once #322 merges and Hailey says to open the PR |

### Deliberately Skipped Skills

None.

## 5. Surprises

- **The 2026 Chinese comment boxes aren't ruled at an even pitch.** zh-s rules are about 20 pt apart, but unevenly, so the 2025 fixed 18 pt spacing would have printed off the lines. Hence `commentLines` per form (Task 6).
- **Design Conventions prose is catalogue text.** A real year in its examples trips the build's fixed-year guard, so the docs use YYYY (Task 11).
- **The drafts are flattened, so pdf-lib reads no fields back.** The browser acceptance test needed its own reader that matches what is drawn at each widget (Task 10).
- **zh-s puts Form 15080 under `page7[0].`** The old `.page6[0].` rule would not have held its consent back. That made the zh-s no-consent test (94c60e8) the one most likely to catch a regression.
- **Site coordinators need SC clearance again in a new season.** The database and browser tests that move a workspace to 2027 must re-clear staff (Task 5).

## 6. Promote candidates → long-term learning

Ledger summary (the ledger itself was deleted after this retrospective):

- **Rulings:**
  - R1–R8 (see §3);
  - the no-case text moved to 2026;
  - stale non-option values are refused only on save;
  - ranges are top-level only;
  - `shaded_keys` year rule: before 2026 or null uses 2025;
  - `database-tax-year.mjs` unchanged;
  - the 2026 vehicle card drops "You wrote";
  - the final review ran before Task 12;
  - one fix wave.
- **Parked findings:** none. Every Critical or Important finding was fixed.
- **Deferred minors still open:**
  - builder: a misplaced tag gives a "fixed year" error; a not-married line ignores a wording range;
  - a fully ranged-out page-text variant becomes null;
  - `noteState` on a household sub-field that shares a top-level id;
  - test quality: `CHECK_TO_2025` now equals the real catalogue;
  - hant-sources `rangeYears` loose check;
  - the refund tip's `≠ check` condition in 2026;
  - 070 holds the 2025 key list twice;
  - a database-intake test name;
  - `fieldPage` throws a bare TypeError for a field with no widget;
  - the `RULED` fallback duplicates `LINES_2025`;
  - `allShadedNames` is only right for "en";
  - no 2026 tests for the editing copy's Chinese name and hidden cells;
  - no views-level `screenTaxYear` test;
  - the `shadedCaseRules` fallback year differs from SQL's null (unreachable);
  - `note.page` still comes from the field name;
  - no 2026 stale-hidden `inc_gig` card test;
  - Task 10 test hygiene (duplicated stream decoding, constant evidence fields, no empty-text-box case, client console errors not asserted);
  - a staff 2025 "Not answered" assertion depends on the fixture.

  The final reviewer triaged all of these as safe to leave.

- [ ] 🟡 **When a change moves the default tax year, run every database test file once, not just the touched ones.** → **Promote to memory** (type: feedback)
  > **Why**: a helper that read the active year (`makeSampleAnswers`) broke 16 tests in 6 untouched files (run 50574300606). A run of the touched files alone was green.
  > **How to apply**: any change to `defaultTaxYear`, the catalogue's years or shared test helpers. Run database-quick over all `tests/database-*.mjs` before the task review.

- [ ] 🟡 **A rule about how an answer reads ("counts as unanswered") must be applied in every reader of a case's answers. Find them by searching for `formatAnswer`/`labelOf` and the missing/invalid checks, not from the plan's list.** → **Promote to memory** (type: feedback; links to derive-lists-by-searching-code)
  > **Why**: Task 3 covered the missing list, its review found Submit, and the final review found five display readers (b1f4727).
  > **How to apply**: when a design says a stored value is treated differently, grep for every formatter or checker of answers and list each one in the brief.

- [ ] 📌 **The catalogue build numbers its migration after the highest file, so a hand-written migration in the same change needs a manual rename.** → **One-off** (recorded in docs/developer "Adding the next 13614-C revision")
  > **Why**: R2/R4 renamed the generated file to 071 twice.
  > **How to apply**: write the hand-written migration first, or rename the generated one after each `build:intake`.

- [ ] 📌 **Subagent briefs should say to stop their own background commands before reporting.** → **Promote to memory** (extends implementer-briefs-no-hang-rules)
  > **Why**: three agents left work running after their hand-back on a machine with about 1 GB free.
  > **How to apply**: every implementer dispatch.
