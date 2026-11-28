# Retrospective: ask-before-leaving-a-case-page

> Written: 2026-11-28 (after verify passed)
> Commit range: `bfda320..6c33d0d` (plus this retrospective's own commit)
> Worktree: `D:/dev/vitally-leave-case-page`

---

## 0. Evidence

- **Commit range**: `bfda320..6c33d0d`, 20 commits on the first-parent line, including one merge of `main` (`6c33d0d`).
- **Diff size**: against `origin/main`, 27 files, +1310 / −102. Of that, `src/`, `tests/` and `docs/` account for 17 files, +580 / −102. The rest is the change folder.
- **Tasks done**: 21/21 (`grep -cE '^\s*- \[x\]' tasks.md` → 21).
- **Active hours**: about 9 hours across 2026-11-27 and 2026-11-28, including planning reviews and about 25 minutes of CI.
- **Subagent dispatches**: 13 in total:
  - 5 implementers and 5 task reviewers;
  - 1 final whole-branch reviewer, on Opus;
  - 1 fix-wave implementer, on Opus;
  - 1 scoped re-reviewer, on Opus.
- **New external dependencies**: none.
- **Bugs encountered post-merge**: not merged yet.
- **OpenSpec validate state at archive**: not yet archived. At verify, 27/27 passed.
- **Test coverage signal**:
  - unit tests rose from 2605 (Task 6 local, before the fix wave) to 2618 after the fix wave (13 new in `tests/leave-exits.test.mjs`), and to 2625 after merging `main`;
  - 1 new standalone browser test, which passed in both story legs (12.3 s and 12.6 s);
  - CI run [46176042701](https://github.com/jin-yu-yang/vitally/actions/runs/46176042701) was green on every job on the first attempt.

Commit chain (in time order):

```
3f764c7 Plan: ask before leaving a case page with unsaved input
e2455ca Plan: restate the unsaved rule as "differs from the saved value"
3aa98b1 Case page: what counts as unsaved input                     (Task 1)
240fa41 Case page: the Leave without saving dialog                  (Task 2)
b49e412 Case page: every way out asks before dropping unsaved input (Task 3)
4bc6be7 Focus returns to the exact side or Switch to Cases          (Task 4)
e8e12be Browser: a case page asks before dropping a half-typed note (Task 5)
2a8c730 Plan: final-review fixes
4499f17 / 18b97d8 / e8bed6b / 08814b9 / a2fbc32                      (fix wave F4, F1, F2, F3, F5)
11d21c5 Docs: the leave exits live in src/leave-exits.mjs
6c33d0d Merge origin/main
(tasks.md tick commits 1ad767d, a8b6436, e9ad9b1, d8a4467, 0fd8e9b omitted)
```

---

## 1. Wins

- **Reading the code before propose changed what was promised** (brainstorm Q8). The agreed design included a browser test of `open-case` from a case page. Reading the code showed that no case page has an `open-case` control. So the spec stayed general, and `open-case` is covered by unit tests only. This avoided a browser test that couldn't be written.
- **Two plan-review rounds caught a self-contradicting rule before any code.**
  - Round 1 (Q11–Q15) found that `open-case` on the case already open drops drafts, so it must ask.
  - Round 2 (Q16) found that the rule "non-empty, or empty with a saved value" contradicted the typed-back test. The rule became "differs from the saved value" in `e2455ca`, and the three unit tests held unchanged.
- **The final whole-branch review found a real gap that every task reviewer missed.** "Continue in Add a case" on an office draft case left the page without asking (F1, fixed in `18b97d8`). The task reviews were scoped to their own diffs, and D1's list of exits had missed this exit. Only the whole-branch read found it.
- **The order-of-calls test turned a source regex into a behaviour check** (`a2fbc32`, `tests/leave-exits.test.mjs`). It runs each of the 11 exits against a fake controller and deep-equals the full call sequence, so "clear first" is now proven by behaviour.
- **The mutation checks were evidence, not assumption** (F6). Seven temporary breaks each failed their target assertion and were restored with `git diff` clean. They also corrected a premise: none of the negative assertions had doubled backslashes.
- **Comparing screenshots against `main` ruled out a false alarm** (verify §5). The sidebar overlay in two story screenshots looked like a possible effect of the focus change. `main`'s run 46014550558 shows the same overlay, so it was already there.

## 2. Misses

- 🟡 [painful | evidence: plan.md Task 3 Step 2, ledger ruling] **The plan's regexes were wrong.** `new RegExp` template strings with single backslashes can never match. I fixed one by hand during planning (it was confirmed with a scratch script), but missed the other two. The Task 3 implementer doubled them. Cost: one implementer detour and one ruling.
- 🟡 [painful | evidence: design.md D1, final review F1] **D1's list of exits was built from `leaveAddCaseFirst` call sites.** It was not built by searching for every handler that runs `formDrafts.clear()` on a case page, so `continue-add-case` was missed until the final review. A grep for `formDrafts.clear()` in handlers reachable from `staff-case` would have found it during planning.
- 🟡 [painful | evidence: push of `11d21c5`, then `6c33d0d`] **I pushed before syncing with `main`.** CLAUDE.md says to sync before pushing. The branch was 9 commits behind, and the merge hit a conflict in `tests/shell.test.mjs` (both sides appended tests). It was caught right after the push and fixed before CI ran, so CI tested the merged code.
- 📌 [nit | evidence: ledger Task 1 line] **Deferred minor findings left as they are**, by the final reviewer's triage. Each is minor, and the reviewers judged it not worth a round:
  - an extra blank line in `tests/form-values.test.mjs`;
  - no `checkDrafts` → `holdsUnsavedInput` test (the rule already covers it);
  - M3c: the confirm regex in `tests/shell.test.mjs` is an alternation, looser than needed;
  - M4a: no Office-side focus assertion;
  - M5a: the browser test's step-5 failure message could be clearer;
  - M5b: step 3's focus check could also check the text "Follow-ups";
  - M5c: the switch test's helpers are duplicated (the brief required this, to keep the test standalone).
- 📌 [nit | evidence: Task 2 review] **The golden fixture case for `leave-case` carries an unused `dialogContext`.** The plan required it, so I took no action.

## 3. Plan deviations

| Plan task | What changed | Why |
|-----------|--------------|-----|
| Task 3 (Step 2 test) | Backslashes doubled in three `new RegExp` templates | Plan defect: the templates as written could never match (ledger ruling) |
| Task 3 (Step 5) | The comment moved above `EXITS["open-case"]` | So `formDrafts.clear()` is the first statement, as the test's regex requires (ledger ruling, cosmetic) |
| Task 6 (now 7.2) | Stopped before the push until Hailey's word | Her explicit instruction (ledger ruling) |
| New tasks 6.1–6.6 | Added after the final review: guard Continue in Add a case; carry the case id through `leave-add-case`; `#main` fallback; comment; exits module; mutation checks | Final review F1–F4, plus Hailey's requests. design.md D1, D4 and D5 were updated first (`2a8c730`) |
| 6.5 | The exits moved to `src/leave-exits.mjs` | `app.mjs` has no exports or DOM harness, so a behaviour test of the exits couldn't run in-process. Hailey chose to extract (a pure move). Two more tests (`season-settings-views`, `update-views`) were repointed at the new module |
| 6.3 | The `#main` fallback goes first in the condition | Two existing tests pin the end of that line; the behaviour is the same |
| Docs | One line in `docs/developer/frontend.md` (`11d21c5`) | Hailey asked for it after the fix wave |

## 4. Skill / workflow compliance

| Skill                                            | Used |
|--------------------------------------------------|------|
| superpowers:brainstorming                        | ✓ (record mode: the design was agreed in the cloud session; brainstorm.md captures it plus Q8–Q16) |
| superpowers:writing-plans                        | ✓ |
| superpowers:using-git-worktrees                  | ✓ (the worktree was created before propose; apply reused it on the same branch, as Hailey asked) |
| superpowers:subagent-driven-development          | ✓ (per-task implementer and reviewer, final review, one fix wave, scoped re-review) |
| (transitive) superpowers:test-driven-development | ✓ (RED/GREEN evidence in each implementer report) |
| (transitive) superpowers:requesting-code-review  | ✓ (the final reviewer used `code-reviewer.md`) |
| superpowers:finishing-a-development-branch       | not yet run: lifecycle step 9, after archive. Hailey asked to stop before archive and the PR |

### Deliberately Skipped Skills

(none: `finishing-a-development-branch` is pending, not skipped)

## 5. Surprises

- **No case page has an `open-case` control.** The agreed design assumed you could open a case from a notification. The notifications panel shows posted updates only.
- **`app.mjs` can't be imported in a test.** It is a browser entry script with no exports and no DOM harness. Every wiring test in `tests/shell.test.mjs` is a source regex, which is why the "clear first" check needed the module extraction.
- **`describeFocus` ignored `data-side`.** So after any redraw, a focused Cases button was found again as the first `set-workspace-side` control, which is Office. That was a latent focus bug before this change. The fix (`4bc6be7`) improves focus after every redraw, not only after Keep editing.
- **Opening the case already open dropped drafts.** `open-case` cleared `formDrafts` unconditionally before `selectCase`, even though `selectCase` keeps the tab for the same case.
- **The sidebar overlay in story screenshots looked like a regression but was already on `main`.**

## 6. Promote candidates → long-term learning

- [ ] 🟡 **When the plan lists the ways out of a screen, derive them from the code that drops state, not from the existing guard's call sites** → **Promote to memory** (type: feedback)
  > **Why**: D1 listed the exits that already called `leaveAddCaseFirst`. It missed `continue-add-case`, which also runs `formDrafts.clear()` on a case page. Only the final whole-branch review found it (F1).
  > **How to apply**: when planning a guard, grep the handlers reachable from the screen for the state-dropping call (here `formDrafts.clear()`) and list every hit in design.md.

- [ ] 🟡 **Check every `new RegExp(` template string in a plan for doubled backslashes before committing the plan** → **Promote to memory** (type: feedback)
  > **Why**: three template regexes in plan.md Task 3 had single backslashes and could never match. I fixed one during planning but not the others, and the implementer had to fix them (ledger ruling).
  > **How to apply**: before committing plan.md, grep it for `new RegExp(` and run each pattern against the current source in a scratch script.

- [ ] 🟡 **Fetch and merge `main` before the first push of a change branch, not after** → **Promote to memory** (type: feedback)
  > **Why**: CLAUDE.md already says to sync before pushing. I pushed `11d21c5` 9 commits behind, and the merge then conflicted in `tests/shell.test.mjs`.
  > **How to apply**: right before any `git push` on a change branch, run `git fetch origin main && git rev-list --count HEAD..origin/main`. If it isn't 0, merge first and rerun `npm test`.

- [ ] 📌 **When a story screenshot looks wrong, compare it with the same file from `main`'s latest green run before blaming the branch** → **One-off** (this cycle's verify §5 records it)
  > **Why**: the sidebar overlay appeared in two screenshots. It was already in `main`'s run 46014550558, so it wasn't this change.
  > **How to apply**: during verify's screenshot review, download `main`'s story artifacts with `gh run download <id> -n story-screenshots-<leg>` and compare the same file names.
