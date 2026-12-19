# Retrospective: make-tax-year-follow-season

> Written: 2026-12-19 (after verify passed)
> Commit range: `61bf945..979d500` (apply), plus the verify, retrospective and archive commits
> Worktree: D:/dev/vitally-tax-year

---

## 0. Evidence

- **Commit range**: `61bf945..979d500` (21 commits after main's merge base: the planning commit, the main merge, the renumber, 7 tasks with their fix rounds and tick commits, and the final-review fixes)
- **Diff size**: +10491 / -686 lines across 60 files. Most of it is generated:
  - `tests/fixtures/intake-catalogue-ty2025.json` (+6754, main's catalogue as the TY 2025 fixture);
  - `src/intake-catalogue-data.mjs` (502 lines changed);
  - `src/zh-hant.mjs` (138);
  - the planning artifacts.
- **Tasks done**: 21/21
- **Active hours**: about 10 (2026-12-18 to 2026-12-19), much of it waiting on CI
- **Subagent dispatches**: 19, plus 3 resumes:
  - 7 task implementers, resumed 3 times: Task 2 twice, Task 7 once;
  - 7 task reviewers (Tasks 2–4 on opus);
  - 2 scoped re-reviews (Task 2, Task 7);
  - 1 final reviewer (opus);
  - 1 fix-wave implementer;
  - 1 fix-wave re-reviewer.
- **New external dependencies**: none
- **Bugs encountered post-merge**: none yet (not merged)
- **OpenSpec validate state at archive**: pass (29/29; length warnings only)
- **Test coverage signal**:
  - `npm test`: 2738 (2702 before; +36).
  - database-quick: 50440941061 71/71, 50442544990 33/33, 50445224370 108/108.
  - Full CI [50448459120](https://github.com/jin-yu-yang/vitally/actions/runs/50448459120) on 979d500: all 5 jobs green on the first attempt. Full CI 50447107972 on e44ac17 was also all green.

Commit chain:

```
ec01d92 Plan OpenSpec change make-tax-year-follow-season (#250)
7539c56 Merge branch 'main' into make-tax-year-follow-season
716e266 Renumber the change's migrations to 068/069 after main took 066/067
79c44b7 Add the tax-year helper and {name±N} templates
4b087a1 Resolve intake year rules with the case's tax year (migration 068)
2368ba0 New workspaces start in season 2026: record the apply-time decision (D8)
978891b Refuse a bound object without taxYear; start new workspaces in season 2026 (068, D8)
f82a807 Start the refused-start test in season 2025, now that the default is 2026 (068, D8)
94ee005 Keep one active tax year for the intake catalogue in each window
4362d17 Intake years follow the case's tax year (catalogue placeholders, migration 069)
bf9b9c5 Screen text and cards name the case's tax year
29fd1e2 Pick the 13614-C by tax year; refuse a year without a form
e44ac17 Docs: the tax year follows the season
f052dc8 Docs: spouse rules follow the tax year
979d500 Final review: merge-day season check, blocked-tab refusal, comments
346fff9 Verify make-tax-year-follow-season (#250): full CI green on 979d500
(tick commits aeee61c, 419cadd, dc0c901, 91a7ade, ad0e773, ffd7e4d, 3b54a04 omitted)
```

---

## 1. Wins

- **Season 2026 was held unchanged by a fixture, not by inspection.** Task 4 saved main's catalogue as `tests/fixtures/intake-catalogue-ty2025.json` before rebuilding. "catalogueFor(2025) equals the TY 2025 fixture" compares every text in both variants and both languages. The story legs passed unedited in run 50448459120. Its screenshots read "Tax year 2025", "2025 报税年度" and "Your 2025 situation", as before.
- **The 068 copies were checked against their sources twice.** The Task 2 reviewer and the final reviewer each diffed every redefined function against its latest earlier definition (027, 011, 023, 032, 050). Every difference is a `-- 068` change. Main's 066/067, merged at 7539c56, touched none of them; a grep before Task 2 confirmed that.
- **Review caught a real loader hole.** The Task 2 review found that `intake_bound_ok` returned NULL for `{"taxyear": 0}`, so `put_intake_field` would have stored the field with no bound. 978891b makes it a definite boolean and adds the typo cases to the refusal tests.
- **Task 3's departure from the plan was better than the plan.** The brief said to read `everySubstepQuestions` from the default year, which would have frozen the visibility rules at 2025. The implementer kept it on the active catalogue, and the reviewer confirmed that was right.
- **The year sync has a test that fails without it.** Task 4 strengthened "switching cases switches the tax year" so it reads the year after the case assignment and before the first paint. With the sync in `applyCase` removed, the test fails.

## 2. Misses

- 🟡 [painful | evidence: 2368ba0, 978891b, f82a807] **The design missed 010's `current_season` default of 2025.**
  - The brainstorm listed that default as out of scope (Q6). But every fresh workspace (CI, database tests, the story's stack, new sites) would have become tax year 2024 once the catalogue held offsets.
  - The Task 2 implementer raised it. Hailey moved it into scope (D8): 068 sets the default to 2026.
  - That moved `database-client-numbers.mjs` to 2026, and made "starting the next season is refused" in `database-start-next-season.mjs` date-dependent (033's `check_taxslayer_date` refuses a date before Jan 1 of the new season). The ruling below fixed the test.
- 🟡 [painful | evidence: final review, 979d500] **The merge-day risk for existing databases was only caught at the final review.** D8 changes only the default, so a stack provisioned before 068 that is still at season 2025 silently becomes tax year 2024 after 069. Its drafts are then all refused. database.md and setup.md now say to check `current_season` and relabel first.
- 📌 [nit | evidence: 4362d17] **The Q9.2 tip "Some tips may be deductible starting in {taxYear}" names the year a law began, not the return's year.** The plan's rules (no fixed year; season 2026 unchanged) force the placeholder. It reads right for TY 2025 and wrong from season 2027. Hailey should decide whether this goes on #42 (the Rev. 10-2026 wording review) or a new issue.
- 📌 [nit | evidence: e44ac17 → f052dc8] **Task 7's first docs pass left "a 2025 death or married" in frontend.md.** Its review caught it.

**Ledger summary** (every ruling, parked item and deferred minor):

Rulings:
1. Pre-flight: the malformed-offset error is whatever 027's `put_intake_field` already raises (sqlstate VT007, message VALIDATION). The plan's VT007 and the design's "VALIDATION" turned out to be the same error. Cost if wrong: one assertion.
2. Pre-flight: `draftFields` throws an `Error` with `.code === "NO_FORM"` (the plan's interface), not the design's `NoFormForTaxYear`. Cost if wrong: a rename.
3. Pre-flight: the migration copy sources are 027, 011, 023, 032 and 050, confirmed by grep after merging main.
4. Task 2: "starting the next season is refused" sets `current_season = 2025` in its own workspace before it builds its cases. That restores the 2025 → 2026 move it always tested, and works on any date from 2026 on. Cost if wrong: one setup line.
5. Task 4: the Q9.2 tip keeps the placeholder (see Misses). Cost if wrong: one wording line in season 2027.

User decision: D8, 068 sets the default season to 2026 (Hailey, Dec 18; hosted was relabelled to 2026 on Nov 21).

No finding was parked at a fix-round cap. Every Important finding was fixed: Task 2's loader NULL, Task 7's stale rule text, and the final review's merge-day note.

Deferred minor findings (left as they are):
- **Task 1:**
  - `fill` has no test for a 0 or numeric-string param;
  - the no-offset-syntax guard skips strings holding `{taxYear±N}`.
- **Task 2:**
  - split changed lines are marked `-- 068` on the second half only;
  - the 4-digit cap on offsets isn't documented;
  - the UPDATE_CONTACT smoke test exercises no year (those fields have no year bounds);
  - the positive `put_intake_field` test writes a version-2 row inside begin/rollback.
- **Task 3:**
  - three ways to read the default-year catalogue, and a repeated flatten;
  - a stray blank line in a controller test.
  - "The client's first load depends on getWorkspace" was confirmed by the green sign-in and story jobs.
- **Task 4:**
  - the fixed-year guard skips the range line of fields other than `spouse_death_year`;
  - a lone `}` passes the guard;
  - `{taxYear±0}` is accepted;
  - the fixed-year tests have no case for a section title, heading or conventions line;
  - test tidiness: an import-order quirk in database-redesign, `COMMITTED` shadowing, the submit refusal not deep-equal to `["sp_last_name"]`, and `sampleValue` fixed at "2025".
- **Task 5:**
  - the progress-page regex `…|2026` is loose (the `!includes(">2025<")` check does the work);
  - `cardsFor` follows the active year.
- **Task 6:**
  - the refusal is tested by source regex only (the repo's `app.mjs` convention);
  - `familyOf` and the `viewDraft` fallback index the default year;
  - the year is read twice in `viewDraft`.
- **Task 7:** the database test counts in docs/developer/README.md (448) and database.md (599) are stale and disagree.
- **Final review:**
  - `viewDraft` reads the year before an await;
  - `openEditor`'s refusal comes after `createShadedSave`;
  - the `draftFields` precondition comment sits apart from its JSDoc.

## 3. Plan deviations

| Plan task | What changed | Why |
|-----------|--------------|-----|
| All | Migrations 066/067 renumbered to 068/069 (716e266) | main took 066/067 (#312, #318) |
| 2.1 | 068 also sets `workspaces.current_season` default 2026; the client-numbers and start-next-season tests changed with it | D8, Hailey's apply-time decision (see Misses) |
| 2.1 | A helper `intake_bound_ok`, not named in the design, shared by the loader and the show-if check | One check for "a number, or exactly `{taxYear: int}`" |
| 3.3 | No `paint` wrapper: `show()` already is the controller's only `render` caller, and it syncs first | Same effect, less indirection |
| 3.2 | `everySubstepQuestions` reads the active catalogue, not the default; `SECTION_OF`/`FIRST_SUBSTEP_OF` are per catalogue | The default would have frozen year rules at 2025 |
| 4.4 | Also edited `tests/support/language-sweep.mjs`, the field-table test in database-intake, a new `tests/support/complete-answers.mjs`, and 3 unit tests | A raw `{taxYear}` on a Chinese screen must fail the sweep; the offset columns needed checking; a shared helper |
| 6.2 | `viewDraft` also reports the refusal through `noteLocalFailure` when the tab is blocked | Final review: otherwise the refusal showed nowhere |
| 7.1 | database.md and setup.md gained the merge-day "check `current_season`, relabel 2025" note | Final review |

## 4. Skill / workflow compliance

| Skill                                            | Used |
|--------------------------------------------------|------|
| superpowers:brainstorming                        | ✓ (Dec 1, brainstorm.md) |
| superpowers:writing-plans                        | ✓ (Dec 1, plan.md) |
| superpowers:using-git-worktrees                  | ✓ (existing worktree D:/dev/vitally-tax-year detected; baseline 2702 pass) |
| superpowers:subagent-driven-development          | ✓ |
| (transitive) superpowers:test-driven-development | ✓ (RED/GREEN in each report; DB tests written before 068, run on CI) |
| (transitive) superpowers:requesting-code-review  | ✓ (7 task reviews, a final review on opus) |
| superpowers:finishing-a-development-branch       | pending: step 9, after archive, once Hailey says to open the PR |

### Deliberately Skipped Skills

None.

## 5. Surprises

- 010's season default was 2025, although every workspace anyone looks at is at 2026. Only hosted had been relabelled (Nov 21). Fresh stacks, which CI and the story use, still started at 2025.
- Changing a default exposed a date-dependent test. `database-start-next-season.mjs` had passed only because today (Dec 2026) is after Jan 1 of season 2026. Its start-next-season move, now 2026 → 2027, made 033's TaxSlayer date check refuse today's date.
- A JSON object with the wrong key (`{"taxyear": 0}`) gets past a SQL check written as `not (a and b and c)` because of three-valued logic. The check needed `coalesce(…, false)` or a `?` key test.

## 6. Promote candidates → long-term learning

- [ ] 🟡 **A change that makes behaviour depend on a stored setting must check that setting's column default and existing rows** → **Promote to memory** (type: feedback)
  > **Why**: make-tax-year-follow-season planned around "season 2026" but 010's default was 2025. Only the Task 2 implementer noticed, and the merge-day risk for old stacks surfaced only at the final review.
  > **How to apply**: in brainstorming, for any rule keyed on a workspace or case setting, grep its migration default and list which environments (hosted, CI, fresh stacks, teammates' stacks) hold which value.

- [ ] 📌 **SQL boolean validators over jsonb return a definite boolean** → **One-off** (record only)
  > **Why**: `intake_bound_ok` returned NULL for a wrong key, and `not NULL` skipped the raise. It's a general SQL fact, already pinned by the new refusal tests.

- [ ] 📌 **Generated-file-heavy diffs get a hand-written-only review package** → **One-off** (record only)
  > **Why**: Task 4's and the final review's packages excluded the fixture, the data module, 069 and zh-hant, with focused checks for each instead. That kept the reviews readable. It is specific to catalogue changes.
