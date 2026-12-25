# Verification Report

**Change**: `limit-invitation-resends`
**Verified at**: `2026-12-25 18:05` (New York)
**Verifier**: Claude Opus 5.6 (controller), following `openspec instructions verify` by hand (the `openspec-verify-change` skill is not installed)

**Precheck:** 7 commits on the branch since `origin/main` (53ddfad), and 15 ticked tasks in `tasks.md`. Both are above zero, so verify proceeds.

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] Every item returns `"valid": true`

```text
totals: items 32, passed 32, failed 0  (change 1/1, spec 31/31)
```

The only messages are "Requirement text is very long" warnings, on this change and on older specs.

---

## 2. Task Completion (`tasks.md`)

- [x] Every `- [ ]` is now `- [x]` (15 of 15).

**Checks on the final code, `4e4d83b`:**

| Check | Where | Result |
|---|---|---|
| `ci.yml`: checks, database, sign-in, story (chrome-client), story (firefox-client) | [run 51858238830](https://github.com/jin-yu-yang/vitally/actions/runs/51858238830) | every job passed on its first attempt |
| `npm test` | local | 2935/2935 (2932 before the three new tests) |
| `npm run build:hant -- --check` | local and CI | passed |

An earlier full run also passed on its first attempt: [51857288340](https://github.com/jin-yu-yang/vitally/actions/runs/51857288340) on `bc07a18`.

**Failing first:** with the tests but no migration, exactly the five expected subtests failed ([run 51855747184](https://github.com/jin-yu-yang/vitally/actions/runs/51855747184)). With the migration, 84/84 passed ([run 51856479699](https://github.com/jin-yu-yang/vitally/actions/runs/51856479699)).

The local database, sign-in and story suites were not run: the CI run on this commit stands in for them. The migration changes no existing rows, so the extra run on an existing stack is not needed. Commits after `4e4d83b` change only OpenSpec files.

**Screenshots:** a sample of the story's screenshots from run 51858238830 was looked at (the Roster drawer and a case page, at 390 and 720 px, both browser orders). Nothing related to this change shows there: the story never presses Resend. The message itself is checked by the sign-in suite, which takes no screenshot of it.

**The points raised in review:**

| Point | Evidence |
|---|---|
| An existing code whose reason the function passes on | `VT007` / `VALIDATION` / `RESEND_TOO_SOON` in 073; the handler test covers a refusal from each of the two calls |
| No redeploy needed | `git diff origin/main...HEAD -- supabase/functions` is empty |
| The browser shows the message | `tests/auth-browser.mjs` presses Resend on the office panel and in the drawer, through the real function and database, in CI's `sign-in` job |
| Two presses at once send one email | the queue test in `database-accounts.mjs`, and the email count in `database-accounts-function.mjs` |
| A failed send doesn't leave the account stuck | after a recorded Resend the account is still `invited` and is accepted again past the gap. The database can't tell a failed send from a successful one |

---

## 3. Delta Spec Sync State

| Capability | Sync state | Notes |
|---|---|---|
| `sign-in-accounts` | ✗ needs sync | 1 added and 1 modified requirement |

Archive does the sync (CLAUDE.md lifecycle step 8). `/opsx:sync` was not run.

---

## 4. Design / Specs Coherence Spot Check

| Sample | Design | Spec | Gap |
|---|---|---|---|
| D1, D3 | refused in `account_check`, `VALIDATION` / `RESEND_TOO_SOON` | "Resend waits 60 seconds after the last invitation" | none |
| D2 | the workspace lock settles two presses | scenario "Two presses at the same moment" | none |
| D4 | a failed send keeps the gap | scenario "The email could not be sent" | none |
| D5 | the exact message | the requirement and two scenarios | none |

**Drift warnings:** none.

---

## 5. Implementation Signal

- [x] No uncommitted code in the worktree
- [x] Every code commit is pushed

**Commit range:** `53ddfad..4e4d83b`

---

## 6. Front-Door Routing Leak Detector (warning, not blocking)

- [x] This branch adds nothing under `docs/superpowers/`. The files already there are historical (CLAUDE.md).

---

## 7. Deferred Manual Dogfood vs Automated Test Equivalence

`plan.md` has no `[~]` rows.

---

## Overall Decision

- [x] ✅ PASS
- [ ] ⚠️ PASS WITH WARNINGS
- [ ] ❌ FAIL

**Next:** retrospective, archive, then the pull request.

**For merge day, outside this change:** confirm that the `accounts` function was redeployed for 072, then apply 073 to the hosted database.
