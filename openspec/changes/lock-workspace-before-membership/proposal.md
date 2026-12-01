## Why

A staff member's own call can deadlock (40P01) with an admin action on that same person. Today the call locks the caller's membership first and waits for the workspace lock second. Deactivate, Start next season and Remove from roster do the reverse: workspace lock first, then that membership. Postgres aborts one side, and the user whose call was aborted sees an error (#274, #305 item 2). Also, a site coordinator's check-in tests `can_check_in` before the lock, so it can land just after their removal and leave an open check-in for someone off the roster (#305 item 1). Both are on the Before the pilot milestone.

## What Changes

**Lock order of the 22 public RPCs that take the workspace lock**
- From: `require_membership()` locks the caller's membership `FOR SHARE`, then the RPC waits for the workspace advisory lock.
- To: a new `vitally_private.require_membership_under_workspace_lock()` reads the caller's active membership's workspace without a lock, takes the workspace lock, and then locks the membership `FOR SHARE`, requiring it to be active and in that workspace. The 22 RPCs call it instead of `require_membership()`.
- Reason: no call then holds its membership while waiting for the workspace lock, so it can't deadlock with an admin action that holds the lock and wants that membership.
- Impact: non-breaking. Same signatures, grants and answers. Every check in those RPCs now runs under the workspace lock.

**Check-in and check-out after a removal**
- From: `can_check_in` is tested before the workspace lock.
- To: it is tested under the lock, so a check-in that waited behind the person's removal is refused with `NOT_CLEARED`.
- Reason: #305 item 1.
- Impact: non-breaking.

**Start next season's check order**
- From: `FORBIDDEN`, then the workspace lock.
- To: the workspace lock, then `FORBIDDEN`. The answers don't change.

Also:
- Migration 065 re-creates the 22 functions. Its header corrects the stale lock comments in 055, 059 and 063.
- A catalog guard checks that every public function that takes the workspace lock uses the new helper.
- Race tests cover check-in and check-out against Remove, and an Admin-role volunteer's admin call against Deactivate and Start next season, in both timings.
- `docs/developer/database.md` documents one lock order.

Out of scope: the `vitally_save_volunteer` race against a claim that commits at the same moment. It came from #274's comment and is now #312.

## Capabilities

### New Capabilities

(none)

### Modified Capabilities
- `volunteer-check-in`: a check-in or check-out racing the person's removal never deadlocks, and a site coordinator's check-in queued behind their removal is refused with `NOT_CLEARED`.
- `volunteer-roster`: Remove from roster never deadlocks with the removed person's own check-in, check-out or admin call.
- `sign-in-accounts`: Deactivate never deadlocks with the person's own calls that take the workspace lock.
- `season-rollover`: Start next season takes the workspace lock before the `FORBIDDEN` check, and never deadlocks with a staff member's own admin call.

## Impact

- Database: new migration `supabase/migrations/065_lock_workspace_before_membership.sql`, with one new private function and 22 public functions re-created. No table, policy, grant or Realtime change.
- Tests: `tests/database-catalog.mjs` (guard) and `tests/database-remove-from-roster.mjs` (race harness).
- Docs: `docs/developer/database.md` (migration list, lock order, the sections for Start next season, Remove and check-in).
- No browser, server or client-text change.
- Hosted database: apply 065 on merge day.
