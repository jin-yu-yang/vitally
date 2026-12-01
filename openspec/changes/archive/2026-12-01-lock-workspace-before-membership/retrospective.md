# Retrospective: lock-workspace-before-membership

> Written: 2026-12-01 (after verify passed)
> Commit range: `fb011c0..12646d9`, plus the verify, retrospective and archive commits
> Worktree: D:/dev/vitally-lock-workspace

---

## 0. Evidence

- **Commit range**: `fb011c0..12646d9` (9 commits before verify)
- **Diff size**: +3016 / -38 lines across 15 files. Most of it is `065_lock_workspace_before_membership.sql` (+1788), the 22 functions re-created in full.
- **Tasks done**: 18/18
- **Active hours**: about 9 (2026-11-30 afternoon to 2026-12-01), most of it waiting on CI
- **Subagent dispatches**: 13
  - 4 task implementers (2 of them resumed for fixes);
  - 4 task reviewers (Task 2 on opus);
  - 1 final reviewer (opus);
  - 1 fix-wave implementer;
  - 1 re-reviewer.
- **New external dependencies**: none
- **Bugs encountered post-merge**: none yet (not merged)
- **OpenSpec validate state at archive**: pass (29/29; length warnings only)
- **Test coverage signal**:
  - `npm test`: 2700 (+3);
  - database quick runs: 309/0 on the 9 relevant files;
  - full CI [46579031947](https://github.com/jin-yu-yang/vitally/actions/runs/46579031947): all 5 jobs green on the first attempt.

Commit chain:

```
f3587c3 Plan OpenSpec change lock-workspace-before-membership (#274, #305)
70b27c8 Race tests and catalog guard for the workspace lock order (red)
bf7d501 065: take the workspace lock before the caller's membership
cd4f99e tasks.md: tests and migration 065 done
119be3c database.md: one lock order for workspace-lock RPCs (065)
05841fb database.md: current definitions and admin check-in order for 065
bf5846d Pin check-in strip answers to FORBIDDEN and NOT_CLEARED (065)
3357f37 tasks.md: docs and front-end check done
12646d9 Final review fixes: wait on the blocker's own pid, 065 comment wording, spec scope, doc wording
```

---

## 1. Wins

- **The deadlock reproduced deterministically before the fix.** In red run 46572664900, the four "admin action queued first" races failed with 40P01 and the site coordinator's check-in landed (#305 item 1). A blocker connection holds the workspace lock and the calls queue behind it in a known order, so this works without sleeps or retries. In green runs 46573948849 and 46579031947 those cases pass with no 40P01.
- **The 22 re-created functions were checked mechanically, three times.** `diff-065.mjs` exits 0 only when every added line is marked `-- 065` against each function's latest earlier definition. The Task 2 reviewer re-ran it and checked the grants separately, and Hailey's cloud session confirmed it with its own script.
- **The inventory came from a code search, not from memory.** The brainstorm's list of 22 matched the design note exactly, and it also caught that Deactivate's and `record_account`'s latest bodies are in 052, not 047.
- **The catalog guard** (`tests/database-catalog.mjs`, "every RPC that takes the workspace lock takes it before the caller's membership") stops a new RPC from bringing the old order back.

## 2. Misses

- 🟡 [painful | evidence: 12646d9] **The first version of the race test's "seen waiting" check matched any session in `pg_stat_activity`.**
  - It wasn't tied to this test's blocker. CI runs `node --test tests/database*.mjs` with Node's default parallelism, and `database-start-next-season.mjs` creates its own waiting `vitally_start_next_season` calls, so the check could see the other file's waiter and flake.
  - The Task 1 review deferred it on the premise that the suite runs at concurrency 1. That's true on this machine, not in CI.
  - The final review caught it, and the fix polls `pg_blocking_pids(pid)` for the blocker's pid.
- 🟡 [painful | evidence: CLAUDE.md step 4] **I committed the planning artifacts before Hailey reviewed them,** then amended after the review (d355236 → f3587c3). Harmless, since the commit was local and unpushed, but out of order.
- 📌 [nit | evidence: Task 4 commit] **A subagent wrote its own model name in the commit trailer** instead of the session's attribution. Amended before push.
- 📌 [nit | evidence: run 46579031947] **The local `gh run watch` was stopped because the machine ran low on memory.** The CI run itself was unaffected, and a single status check gave the result.

**Deferred Task 1 minors** (ruling 2; listed here as Hailey asked):
1. `queuedBehind` doesn't `await Promise.allSettled` on the two in-flight calls after aborting the lock on a failed assertion. Left: `rpc` resolves `{data, error}` rather than rejecting, so nothing is left unhandled.
2. A no-op `.then((answer) => answer)` in `queuedBehind`. Left as cosmetic; the older test has the same pattern.
3. `seenWaiting` wasn't scoped to the test's own connections. **Fixed** in 12646d9 (see the first Miss); the deferral's premise was wrong.
4. The catalog guard checks that the helper is present and `require_membership()` absent, not that the lock comes first. Left: the helper is the first statement in all 22, and the docs now say "checks" rather than "enforces".

Other deferred minors:
- `vitally_start_next_season`'s site-coordinator re-check after the lock is now redundant. It was kept because it's harmless, and the docs say so.
- Task 4's re-read assertion uses `>=`, not `===`.

## 3. Plan deviations

| Plan task | What changed | Why |
|-----------|--------------|-----|
| Plan review (before apply) | Added the reverse timing to every race, the per-function diff for the PR, and Task 4 (the front-end check). Split the long requirements. | Hailey's plan review, items 1–5 |
| 1.4 | Added the site coordinator's check-in queued *before* their removal | Plan review item 1 |
| 2.3–2.5 | The comments above each function in the old files became short "From NNN" notes, not copies | Ruling 1: D4 needs only the bodies to diff cleanly; the old files keep the long comments |
| 4.1 | Also updated the "Current definition" table and the admin check-in order text | Ruling 3: otherwise the docs would be wrong about 065 |
| 4.2 | Added 3 controller tests although the handling didn't change | Ruling 4: no test pinned the exact answers a queued check-in now gets |
| 5.x | The final review and its fix wave ran before the full CI | Ruling 5: so CI covers the final code |
| volunteer-roster spec | Narrowed after the final review: a removed site coordinator's admin call still lands | Accuracy (059's design) |

## 4. Skill / workflow compliance

| Skill                                            | Used |
|--------------------------------------------------|------|
| superpowers:brainstorming                        | ✓ (the design was agreed on Nov 30; brainstorm.md captures it) |
| superpowers:writing-plans                        | ✓ |
| superpowers:using-git-worktrees                  | ✓ (worktree D:/dev/vitally-lock-workspace; created directly, as CLAUDE.md says every apply uses one) |
| superpowers:subagent-driven-development          | ✓ |
| (transitive) superpowers:test-driven-development | ✓ (red run 46572664900 before 065) |
| (transitive) superpowers:requesting-code-review  | ✓ (per task, plus a final opus review and a re-review) |
| superpowers:finishing-a-development-branch       | ✓ (PR step) |

### Deliberately Skipped Skills

(none)

## 5. Surprises

- **The test parallelism I assumed was wrong.** The memory note "db suite at concurrency 1" describes this machine's runs, not CI. Any test that reads `pg_stat_activity` has to tie what it sees to its own connections.
- **#274 had a comment the agreed design didn't cover:** the `vitally_save_volunteer` / claim race. Moved to #312, with Hailey's choice made before propose.
- **`vitally_activate_client_account` used to take the lock only on the invited path.** It now takes it on every call. The answers are the same; the extra waiting is noted in the docs and the PR.

## 6. Promote candidates → long-term learning

- [ ] 🟡 **A DB test that reads `pg_stat_activity` must tie the waiter to its own blocker (`pg_blocking_pids`), because CI runs the database files in parallel.** → **Promote to memory** (type: feedback)
  > **Why**: The Task 1 deferral assumed concurrency 1 (true locally, false in CI). Only the final review caught it (12646d9).
  > **How to apply**: Whenever a plan or test waits for "a session blocked on a lock". Write it into the plan's test steps, and into reviewer briefs as a named risk.

- [ ] 📌 **Commit a change folder only after the user's plan review.** → **One-off** (CLAUDE.md already says so)
  > **Why**: I committed d355236 before the review and had to amend it afterwards.

- [ ] 📌 **Implementer briefs should give the exact commit trailer.** → **Promote to memory** (extend [[implementer-briefs-no-hang-rules]])
  > **Why**: A subagent used its own model name in the trailer.
  > **How to apply**: Put the attribution line verbatim in every implementer dispatch that commits.
