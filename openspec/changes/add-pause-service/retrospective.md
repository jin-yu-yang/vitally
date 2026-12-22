# Retrospective: add-pause-service

> Written: 2026-12-22 (after verify passed with warnings)
> Commit range: `f8b6284..2b748cc` before this file; the archive commit follows
> Worktree: D:/dev/vitally-pause-service (branch `add-pause-service`)

---

## 0. Evidence

- **Commit range:** `f8b6284..2b748cc` (37 commits)
- **Diff size:** +3753 / -65 lines across 48 files
- **Tasks done:** 21/21 in `tasks.md` (7.2 ticked at verify)
- **Active hours:** about 14 hours of wall time, from 2026-12-21 15:43 to 2026-12-22 09:27 New York time. This includes one `npm test` run that stalled for about 4.7 hours, probably while the machine slept (Task 7, fix round 1), and the overnight gap.
- **Subagent dispatches:** about 30. There were 9 implementers. Tasks 2, 6, 7, 8 and 9 each went through one or two fix rounds, which resume the same agent. Each task had a review and each fix round a scoped re-review. The final whole-branch review was followed by one fix wave and its re-review.
- **New external dependencies:** none
- **Bugs encountered post-merge:** none yet; the change is not merged
- **OpenSpec validate state at archive:** pass. `validate --all` passed 30/30 at verify.
- **Test coverage signal:**
  - `npm test`: 2851, up from 2790-something on main; the main baseline wasn't recorded.
  - The story keeps 41 phases. Its tests went from 17 to 18 and its asserts from 990 to 1015.
  - Sign-in has 32 tests and ty2026 has 4.
  - The full database suite (48 files) passed in run 50964762832.
  - Final CI run: [50979332545](https://github.com/jin-yu-yang/vitally/actions/runs/50979332545), every job green on `afa0b86`.

Commit chain, in order:

```
c208b8e Propose add-pause-service (#258): planning artifacts
2c63970..d339087  Task 1-3: 072 gate, record, RPCs, completeness tests (mutation check 695aeb7, reverted)
87edd2d..564bdf6  Task 4: PAUSED code; no invitation email while paused
fb9ae16..da09e83  Task 5-6: store calls; controller paused state (+2 fix rounds)
99134e0..1fc061b  Task 7: paused screens and the Service card (+busy-state fix)
da5e9e8..79f41a9  Task 8: browser suites; who paused off workspaces; §6 sign-in trigger; saved place
af1f072..ab1ffb2  Task 9: docs and break-glass
00554f7..5d25a4f  final-review fix wave; tick 7.1
69bc635 Update add-pause-service artifacts to match the code
2b748cc Verify add-pause-service
```

---

## 1. Wins

- [evidence: `95aea45`, `695aeb7`] The completeness tests call every executable public function and check every readable relation, so a later RPC or table that misses the gate fails CI. A deliberate mutation commit, reverted next, proved the test catches a missing gate (run 50901400419 failed as intended).
- [evidence: `bd4bb52`] The completeness test now also checks each `paused_gate` policy's expression, so a `using(true)` policy can't pass.
- [evidence: `tests/database-pause-service.mjs` top comment, run 50900768557] The open Realtime question was settled by an experiment rather than a guess. A change the gate blocks is not delivered, raises no error, and leaves the channel subscribed. That is why resume reloads the page.
- [evidence: ruling R5, Task 2 review] The lock order for pause and resume (check without a lock, then take the exclusive key, then lock the membership and check again) was found and reviewed during implementation, before any CI deadlock could show up.
- [evidence: `f81e285`, `45b9885`, `49af710`, `00554f7`] The task reviews caught three ways a window could end up in the wrong state, each of which the plan's tests had missed:
  - a late state read that arrives after sign-out;
  - a refresh refused mid-way that saved the window's place back;
  - a window that first loads while paused keeping its old saved place.
- [evidence: verify §2] The story screenshots of all three paused screens look right in Chrome and Firefox at 390 and 720 px.

## 2. Misses

- 🟡 [painful | evidence: run 50959464178 on `da5e9e8`] Two problems reached CI before anyone noticed them:
  - **Inventory tests.** Tasks 1–3 never updated the existing inventory tests: the 47-RPC count, the signature inventory and the Realtime column list. The database job failed on them.
  - **The sign-in trigger.** An invitation was accepted while paused, through 047's trigger on `auth.users`. The design had listed only `vitally_activate_client_account` as the activation path. Neither the RPC completeness test nor the design's function list can see a trigger.
- 🟡 [painful | evidence: ruling R7] At first, `workspaces.paused_by_person_id` went to every client over Realtime. The design had not checked the "carries nothing private" rule for the `workspaces` publication. You caught it in review.
- 🟡 [painful | evidence: Task 7 fix round 1] One local `npm test` took about 4.7 hours of wall time, and `timeout 900` did not stop it. The machine probably slept; this was not confirmed.
- 📌 [nit | evidence: verify §4] `brainstorm.md:85` still names `vitally_private.workspace_open`, left as the record of the design you agreed to.
- 📌 [nit | evidence: verify §2] At 720 px the client paragraph wraps to leave "can." alone on its last line.

### Follow-ups (from the ledger; not done in this change)

- **R12, deferred minors the final review triaged "leave":**
  - In `tests/database-pause-service.mjs`, the `finally` block's `rpcOk(resume)` can hide the real failure.
  - `break_glass_resume` closes an open record even if `paused_at` is already null. This is harmless while the invariant holds.
  - The three allowed RPCs pass the completeness test with any error other than `PAUSED`.
  - The accounts function answers `PAUSED` with HTTP 500; 503 is suggested.
  - No handler test feeds `prepare` a VT010.
  - A resume can reload the page twice, through the RPC and then the Realtime change or a wake. A reloading flag would prevent it.
  - The autosave timer fires while paused. It is refused and the refusal is ignored.
  - `verifyCode` while paused, and the `online` and visibility wakes, are untested except through `refresh({wake})`.
- **R13, parked:** if a pause lands between `load()`'s state read and `getPrincipal`, the window's saved place isn't cleared. After the resume that window reopens its last page instead of home. `setPaused` clears the place only when there is a principal.
- **Wording review (D8 and D13, Claude's wording):**
  - The staff time shows no year and is not pinned to New York time.
  - The dialog title is "Pause service?".
  - The overline is "OFFICE · ADMIN".
  - The note uses an icon.
  - The client paragraph's last line can be a single word.

## 3. Plan deviations

| Plan task | What changed | Why |
|-----------|--------------|-----|
| 1.5 | `workspace_open` lives in `vitally_policy`, not `vitally_private` (R3) | Policies run as the reading user, and signed-in users can't execute `vitally_private` |
| 1.2, 1.6 | `workspaces` has only `paused_at`; who paused is on `service_pauses` (R7) | The `workspaces` row goes to clients over Realtime |
| 1.6 | Pause and resume check without a lock, then take the key, then lock the membership and check again (R5) | Avoids a deadlock with 067's deactivate |
| 1.6 (added §6) | 047's `account_signed_in` trigger is re-created to skip paused workspaces (R8) | The trigger accepted invitations at sign-in, before any gated call |
| 1.1 (Task 1) | Three existing tests edited (catalog, clearance, `database.mjs`) (R4) | The new restrictive policies are new catalog facts |
| 3.2 | A pause clears the window's saved place; nothing is saved while paused (R9) | So that resume opens the home screen, as the spec requires |
| 5.1, 5.2 | Existing inventory tests updated (47 → 50 RPCs, signatures, Realtime columns) | Found by CI run 50959464178 |
| 7.x (final) | Three database tests added for spec scenarios, plus a check of the policy expression (R11) | Final review: verify checks scenario coverage |

## 4. Skill / workflow compliance

| Skill                                            | Used |
|--------------------------------------------------|------|
| superpowers:brainstorming                        | ✓ (the method in conversation; the skill wrote `brainstorm.md` at propose) |
| superpowers:writing-plans                        | ✓ (`plan.md`) |
| superpowers:using-git-worktrees                  | ✓ (`D:/dev/vitally-pause-service`) |
| superpowers:subagent-driven-development          | ✓ (ledger, per-task reviews, final review, one fix wave) |
| (transitive) superpowers:test-driven-development | ✓ (failing tests first: `2c63970`, `a88454b`; each fix round added its failing test) |
| (transitive) superpowers:requesting-code-review  | ✓ (`code-reviewer.md` for the final review) |
| superpowers:finishing-a-development-branch       | ✓ (run after archive: push and PR) |

### Deliberately Skipped Skills

(none)

## 5. Surprises

- Activation was not only an RPC: 047's trigger on `auth.users` accepts invitations at sign-in. A gate built into RPCs and policies can't see triggers.
- A restrictive policy that raises during Realtime delivery is silent. There is no error and the channel stays subscribed, so the client can't tell a gated change apart from no change.
- The `require_membership()` path locks the caller's membership `FOR SHARE` before it takes the shared pause key. That is harmless, but it contradicted the first wording of 072's §5 header.
- A window can enter the paused state with no principal (on first load). Every place that clears or saves the window's place had to handle that case, which is where R13 comes from.

## 6. Promote candidates → long-term learning

- [ ] 🟡 **A gate over RPCs and policies must also list the triggers that write the gated data.** → **Promote to memory** (type: feedback)
  > **Why**: 047's `auth.users` trigger accepted invitations while paused. The completeness test, which covers RPCs and tables, could not see it, and CI found it late (run 50959464178).
  > **How to apply**: whenever a design says "the database refuses X", search `supabase/migrations` for `create trigger` on the affected tables, and on `auth.users`, and list each trigger in the design.

- [ ] 🟡 **A new column on a Realtime-published table needs an explicit privacy check.** → **Promote to memory** (type: feedback)
  > **Why**: `paused_by_person_id` would have reached every client over Realtime (R7).
  > **How to apply**: at design time, for any column added to a table in the `supabase_realtime` publication, state who receives it and confirm it carries nothing private.

- [ ] 📌 **When a change adds RPCs or published columns, the plan names the existing inventory tests to update.** → **Promote to memory** (type: feedback)
  > **Why**: the 47-RPC count, the signature inventory and the Realtime column list failed in CI, not in their task.
  > **How to apply**: during writing-plans, `rg` the tests for the current RPC count and the inventory lists, and add them to the task that adds the RPC.
