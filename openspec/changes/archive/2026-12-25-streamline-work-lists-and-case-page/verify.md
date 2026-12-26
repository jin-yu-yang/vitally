# Verification Report

**Change**: `streamline-work-lists-and-case-page`
**Verified at**: `2026-12-26 00:54` (New York)
**Verifier**: Claude Opus 5.6 (controller), following `openspec instructions verify` by hand (the `openspec-verify-change` skill is not installed)

**Precheck:** 18 commits on the branch since `origin/main`, and 14 ticked tasks in `tasks.md`. Both are above zero, so verify proceeds.

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] Every item returns `"valid": true`

```text
totals: items 32, passed 32, failed 0  (change 1/1, spec 31/31)
```

The only messages are "Requirement text is very long" warnings.

---

## 2. Task Completion (`tasks.md`)

- [x] Every `- [ ]` is now `- [x]` (14 of 14).

**Checks on the final code, `7ae1748`:**

| Check | Where | Result |
|---|---|---|
| `ci.yml`: checks, database, sign-in (with "Tax year 2026 intake and drafts"), story (chrome-client), story (firefox-client) | [run 51871802133](https://github.com/jin-yu-yang/vitally/actions/runs/51871802133) | every job passed on its first attempt |
| `npm test` | local, on `e17ad44` (the commits after it change no code) | 3021/3021 (before the change: 2932/2932) |

**Earlier CI runs:**

- [51868625799](https://github.com/jin-yu-yang/vitally/actions/runs/51868625799) on `47fae45`: checks and sign-in passed. **Both story legs failed**, at one new check (`tests/browser.mjs:1285`) that expected "—" for the phone of a case still in intake. The spec and the code show the locked mask there, so the check was wrong; it now asserts the locked mask (`d7aec92`). The run was cancelled before its database job ended.
- [51869520850](https://github.com/jin-yu-yang/vitally/actions/runs/51869520850) on `738b108`: every job passed on its first attempt.

The local database, sign-in and story suites were not run (no local Docker here): the CI run on this commit stands in for them. No file under `supabase/` changed, and no client text.

**The story:** 61 tests, none removed. Its phases took 747 s (chrome-client) and 685 s (firefox-client) on this run, and 787 s and 708 s on run 51869520850. The limit is 900 s. `main`'s last run took 681 s and 709 s.

**Screenshots reviewed** (run 51869520850, 390 and 720 px, both browser orders): the work board, All cases, Follow-ups, the case page's Overview, Intake answers, Documents, Follow-up and Contacts tabs, the label menu, the office's Resolve drawer, Add a case, the Roster, Schedule, Season settings and Post an update. Two rough spots on them are the same on `main`: the Schedule's day panel has no padding at 390 px, and "Resolve this task" touches the sentence under it.

**Before and after screenshots** at 390, 720, 1280 and 1920 px: nine views, 72 pictures, taken from the real app on an in-memory store with fictional data. No view scrolls sideways at any of the four widths. They are linked from the pull request.

---

## 3. Delta Spec Sync State

| Capability | Sync state | Notes |
|---|---|---|
| `staff-page-layout` | ✗ needs sync | A new capability |
| `case-labels`, `case-lifecycle`, `review-and-corrections`, `screen-states`, `season-settings`, `staff-case-work`, `volunteer-check-in`, `volunteer-roster`, `volunteer-schedule`, `volunteer-workload` | ✗ needs sync | Changed, renamed or replaced requirements |

Archive does the sync (CLAUDE.md lifecycle step 8). `/opsx:sync` was not run.

---

## 4. Design / Specs Coherence Spot Check

| Sample | design.md | specs | Gap |
|---|---|---|---|
| Phones of unclaimed cases | The work board only; All cases keeps masked phones for an admin | `staff-case-work`, listed phones | none |
| One menu open at a time | `openMenu` in the controller | `staff-page-layout`, filter menus | none |
| One Case details card with Review inside | Overview | `staff-case-work` and `review-and-corrections` | none |
| Log contact's columns | Follow the form's own width | `staff-case-work` | corrected in `bf6130b`: the first wording counted by window width |

**Drift found and fixed:** the final review found seven sentences in the deltas that didn't match the screens. They were corrected in `738b108`.

---

## 5. Implementation Signal

- [x] No unstaged files in the worktree
- [x] Every commit is pushed

**Commit range**: `53ddfad..7ae1748`

---

## 6. Front-Door Routing Leak Detector (warning, non-blocking)

- [x] The eight files in `docs/superpowers/specs/` are dated 2026-09-14 to 2026-10-05, before the schema was in use. This change adds and edits nothing under `docs/superpowers/`.

---

## 7. Deferred Manual Dogfood vs Automated Test Equivalence

`plan.md` has no `[~]` rows.

---

## Overall Decision

- [x] ✅ PASS

**Next step**: retrospective, archive, then the pull request.
