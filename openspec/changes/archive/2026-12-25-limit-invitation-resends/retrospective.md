# Retrospective: limit-invitation-resends

> Written: 2026-12-25 (after verify passed)
> Commit range: `53ddfad..4e4d83b` before this file; the archive commit follows
> Worktree: D:/dev/vitally-resend-gap (branch `limit-invitation-resends`)

---

## 0. Evidence

- **Commit range:** `53ddfad..4e4d83b` (7 commits, one of them the merge of `main`)
- **Diff size:** +955 / -9 lines across 21 files, planning files included. The change to the shipped code is one 3-line check in SQL and one message.
- **Tasks done:** 15/15 in `tasks.md`
- **Active hours:** about 1 hour of wall time from proposal to verify, half of it waiting for CI
- **Subagent dispatches:** 7: 3 implementers, 2 task reviews, 1 whole-branch review, 1 re-review of the fixes
- **New external dependencies:** none
- **Bugs encountered post-merge:** none yet; the change is not merged
- **OpenSpec validate state at archive:** pass (32/32 at verify)
- **Test coverage signal:** `npm test` went from 2932 to 2935. Five new database subtests; two existing browser tests gained steps. No test was removed or loosened.

Commit chain, in order:

```
f84b965 Plan
d0df000 Merge main (#327)
9e15367 Task 1: tests
a530b1f Task 1: migration 073
bc07a18 Task 2: staff message
28728fa Task 3: documents
4e4d83b Review fixes
```

---

## 1. Wins

- [evidence: design D3, `git diff` on `supabase/functions`] Reading the handler before choosing the refusal code meant that the function needs no redeploy.
- [evidence: runs 51855747184 and 51856479699] The tests ran without the migration first and failed in exactly the five expected places.
- [evidence: `tests/auth-browser.mjs`, run 51858238830] Hailey asked for proof that the browser shows the message. The sign-in suite now checks both screens through the real function, which the plan first left to unit tests.

## 2. Misses

- 📌 [nit | evidence: `4e4d83b`] The plan's list of document edits missed four migration counts ("seventy-two", "001 to 072") in `database.md`, `setup.md` and the developer `README.md`. The whole-branch review found them.
- 📌 [nit | evidence: `4e4d83b`] The first wording in `setup.md` used "Resend" for the button, straight after a paragraph that uses it for the email provider.

### Ledger summary

| Entry | Decision | Cost if wrong |
|---|---|---|
| Ruling: the controller ticks `tasks.md` | keeps implementer commits to code | an extra commit |
| Ruling: Task 1's commits keep a "Claude Sonnet 5.6" trailer | changing it needs a force-push. Tasks 2 and 3 carry it too | mixed trailers on the branch |
| Ruling: Task 3 (documents) was reviewed in the whole-branch review, not on its own | same diff, same moment | a wording fix |
| Ruling: the controller made the final review's small fixes, not a fix subagent | exact edits, then an independent re-review | none beyond the re-review |
| Minor M1: await the two started calls when the race test fails | fixed in `4e4d83b` | n/a |
| Minor M2: the drawer's browser step checks the message, not the email count | left. The panel step, the handler test and the function test count or rule out the email | a fault only in the drawer's path would be caught one layer down |

## 3. Plan deviations

| Plan task | What changed | Why |
|---|---|---|
| 2 | Browser steps added in review, before apply | Hailey asked for a test that the browser shows the message |
| 3 | Four more document edits | Stale migration counts, found in the final review |

## 4. Skill / workflow compliance

| Skill | Used |
|---|---|
| superpowers:brainstorming | ✓ for `brainstorm.md`. Hailey gave the rule and asked to start with the proposal, so there was no separate conversation first |
| superpowers:writing-plans | ✓ |
| superpowers:using-git-worktrees | ✗ |
| superpowers:subagent-driven-development | ✓ |
| (transitive) superpowers:test-driven-development | ✓ |
| (transitive) superpowers:requesting-code-review | ✓ |
| superpowers:finishing-a-development-branch | ✓ (next step; the choice, a pull request, is already made) |

### Deliberately Skipped Skills

- **`superpowers:using-git-worktrees`**
  - **What was skipped**: loading the skill. The worktree itself was made with `git worktree add`.
  - **Why this cycle**: Hailey asked for a new worktree before the proposal, so it already existed, with the plan committed in it, when apply started.
  - **How to prevent recurrence**: one-off. Apply normally makes the worktree. Here the request put that step first.

## 5. Surprises

- `invited_at` records when a send was *started*, not that it went out. The staff message had to be true after a failed send as well.
- `now()` is the transaction's start, so of two queued presses the later one can see a negative age. The check has to compare with `>` rather than test a range.

## 6. Promote candidates → long-term learning

- [ ] 📌 **A plan that adds a migration should search the documents for the current count** → **One-off** for now
  > **Why**: four places say how many migrations there are, and the plan listed only the tables.
  > **How to apply**: when a plan adds a migration, run `git grep -n "to 0NN\|001-0NN"` for the current newest number.
