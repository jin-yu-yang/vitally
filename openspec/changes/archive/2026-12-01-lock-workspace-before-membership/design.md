## Context

Every RPC begins with `vitally_private.require_membership()` (003). It locks the caller's active membership `FOR SHARE`. Then 22 public RPCs take the workspace advisory lock, `pg_advisory_xact_lock(hashtextextended(workspace_id::text,0))`. The list comes from a search of the latest definition of each function in `supabase/migrations/`:

| Source | RPCs |
|---|---|
| 047 (record_account re-created in 052) | `vitally_activate_client_account`, `vitally_cancel_invitation`, `vitally_client_invitations`, `vitally_complete_site_check`, `vitally_deactivate_account`, `vitally_expire_invitations`, `vitally_prepare_account`, `vitally_reactivate_account`, `vitally_record_account` |
| 052 | `vitally_save_season_settings`, `vitally_set_site_coordinator`, `vitally_set_site_number` |
| 055 | `vitally_start_next_season` |
| 058 | `vitally_remove_shift`, `vitally_save_schedule_settings`, `vitally_save_shift` |
| 060 | `vitally_check_in`, `vitally_check_out`, `vitally_remove_check_in`, `vitally_save_check_in` |
| 061 | `vitally_save_volunteer` |
| 063 | `vitally_remove_from_roster` |

The implementer re-reads the latest definition of each one: some (for example `vitally_record_account`) were re-created after the file they first appeared in.

Deactivate, Start next season and Remove from roster hold the workspace lock and then lock the target's membership `FOR UPDATE`. A call of the target's own holds that membership `FOR SHARE` while it waits for the workspace lock, so the two can deadlock (40P01). That covers an Admin-role volunteer's admin RPC, an invited volunteer's site check, and a volunteer's own check-in or check-out (#274, #305 item 2). Separately, `vitally_check_in` and `vitally_check_out` test `can_check_in` before the lock. A removal doesn't lock a site coordinator's membership, so their check-in can land after their removal (#305 item 1).

The design was agreed with Hailey on 2026-11-30 (brainstorm.md). Zeye reviews, including a scratch-database deadlock check. Docker isn't run locally: database tests run in CI.

## Goals / Non-Goals

**Goals:**
- No public RPC holds the caller's membership while it waits for the workspace lock.
- Every check in those RPCs, including `can_check_in`, runs under the workspace lock.
- One documented lock order. A catalog guard keeps new RPCs in that order.
- Deterministic tests for both timings, with no 40P01.

**Non-Goals:**
- RPCs that take no workspace lock: case actions, claims, My profile and mark sent. Their order is unchanged.
- The `vitally_save_volunteer` / claim race (#312).
- Any change to answers, signatures, grants, tables, policies or Realtime.
- Retrying on 40P01 anywhere.

## Decisions

### D1: A helper that takes the workspace lock before the membership row
- **Choice:** `vitally_private.require_membership_under_workspace_lock() returns public.memberships`, `security definer`, `set search_path=''`, with execute revoked from every client role. Steps:
  1. `auth.uid()` null: `FORBIDDEN`.
  2. `select workspace_id from public.memberships where user_id=auth.uid() and active`, with no lock. `FORBIDDEN` if not found. There is at most one row (`memberships_one_active_workspace`).
  3. `pg_advisory_xact_lock(hashtextextended(v_workspace::text,0))`.
  4. `select * ... where user_id=auth.uid() and active and workspace_id=v_workspace for share`. `FORBIDDEN` if not found. Return the row.
- **Why:** the workspace id comes from the membership, so it has to be read first. A lockless read followed by a locked re-check under the lock gives the right order without holding anything while waiting.
- **Alternatives considered:**
  - Reorder each RPC by hand: 22 copies of the same pattern.
  - Make `require_membership()` lock the workspace: it would serialise every case action on the workspace.
  - Retry on 40P01 in the browser: hides the cause and doesn't fix #305 item 1.

### D2: The 22 RPCs call the helper, and stay otherwise as they are
- **Choice:** each RPC's `v_member=vitally_private.require_membership();` becomes `v_member=vitally_private.require_membership_under_workspace_lock(); -- 065`. Its later advisory-lock line stays: the lock is re-entrant within a transaction, so taking it again is harmless.
- **Why:** this is the smallest diff. Each re-created function diffs against its source with one changed line (plus a marked comment where the old comment about the order no longer holds).
- **Alternatives considered:** deleting the later lock lines. They're harmless, and keeping them keeps the diff to one line per function.

### D3: #305 item 1 is fixed by D2, not by a second check
- **Choice:** no extra `can_check_in` call. It already follows the helper, so it now runs under the lock.
- **Why:** a removal holds the workspace lock while it deletes the entry. A check-in that waited behind it reads the entry after the commit and is refused with `NOT_CLEARED`.

### D4: Migration 065 re-creates the functions in full
- **Choice:** `supabase/migrations/065_lock_workspace_before_membership.sql`, with:
  - §1 the helper;
  - §2 the 22 functions, `create or replace` from each latest definition, every changed line marked `-- 065`, grants unchanged (`create or replace` keeps them; any revoke/grant lines in the source are repeated as the source has them).
  - The header names the change, lists the RPCs, and corrects the stale lock comments:
    - 055's "A staff write takes FOR SHARE on its own membership first", and "Another site coordinator pressing Start … holds FOR SHARE on their own membership while waiting for the workspace lock";
    - 059's "Admins' writes take the workspace lock first …";
    - 063's "Two 060 lock shapes this change leaves as they are".
  - 055, 059 and 063 are not edited.
- **Number:** 065 is the next free number on main today, and no PR is open. Check again before opening the PR, and renumber if main has moved.

### D5: Catalog guard
- **Choice:** a new subtest in `tests/database-catalog.mjs` reads `pg_proc` for `public`. Every function whose `prosrc` matches `pg_advisory_xact_lock` matches `require_membership_under_workspace_lock\(\)` and doesn't match `require_membership\(\)`. The set must be non-empty (22 today). The helper is private, so the existing "no client can execute any private function" check covers its grants.

### D6: Race tests use a blocker on the workspace lock
- **Choice:** extend `test("removal and the volunteer's own writes never deadlock")` in `tests/database-remove-from-roster.mjs` (or add a sibling test in that file with the same `waitingOn` helper):
  1. A blocker connection begins and takes the workspace advisory lock.
  2. Start the first call, and confirm it is waiting (`pg_stat_activity`, `wait_event_type='Lock'`).
  3. Start the second call, and confirm it is waiting.
  4. The blocker commits. The waiters get the lock in queue order.
- On the old code, the "admin action first" order reproduces the deadlock: the person's call holds its membership `FOR SHARE` while it queues behind the admin action, which then wants that membership. On the new code the person's call waits holding nothing.
- **Cases:**
  - check-in vs Remove: Remove first means Remove lands and the check-in is `FORBIDDEN` (membership inactive); check-in first means the check-in lands and Remove closes it (`check_in_closed`).
  - check-out vs Remove, with an open check-in: Remove first means Remove closes it and the check-out is `FORBIDDEN`; check-out first means the check-out lands and Remove closes nothing.
  - an Admin-role volunteer's admin RPC (`vitally_save_volunteer` adding a new volunteer, which the Admin role can call and whose landing is easy to see) vs Deactivate, both orders;
  - the same RPC vs Start next season, both orders. The fixture needs a season with no open work: use a fresh fixture, or the existing start-next-season tests' setup.
  - a cleared site coordinator's check-in queued behind another site coordinator's removal of them: `NOT_CLEARED`, and no open check-in. Queued before the removal, it lands, and the removal closes it (`check_in_closed = true`).
- Every race has both timings. Every case asserts no 40P01 on either side.
- Tests that check the first call landed and the second was refused also show that the queue order held.

### D7: Docs and specs
- `docs/developer/database.md`:
  - the 065 entry in the migration list;
  - one lock order under "Concurrency and idempotency";
  - remove the "known limit" and "#305" sentences under Start next season, Removing a volunteer and Volunteer check-in.
- Delta specs: race requirements in volunteer-check-in, volunteer-roster and sign-in-accounts. Season-rollover's check order puts the lock first.

## Risks / Trade-offs

- [Risk] Between the lockless read and the locked re-check, the caller's membership is deactivated, or moved to another workspace. → Mitigation: the re-check requires active and the same workspace and answers `FORBIDDEN`, which is what a call after that change answers anyway.
- [Trade-off] RPCs that took the lock only on some paths (`vitally_record_account`'s resend, and refusals before the lock) now hold it from the start. → Accepted: these are low-traffic admin calls, and the answers don't change.
- [Trade-off] Refusals such as `FORBIDDEN` and `NOT_CLEARED` now wait for the workspace lock before answering. → Accepted: the wait is as long as the longest admin write, which takes milliseconds.
- [Risk] The queue order of advisory-lock waiters makes the tests timing-sensitive. → Mitigation: each call is confirmed waiting before the next one starts. Postgres grants waiting lock requests in FIFO order.
- [Risk] A copy error while re-creating 22 functions. → Mitigation: the `-- 065` markers keep the diff readable, the existing database suites cover every RPC's answers, and Zeye reviews.

## Migration Plan

1. CI applies 065 on a fresh stack and runs `npm run test:database`. While iterating, use `database-quick.yml` on the changed test files.
2. 065 changes no rows, so CI's fresh-stack run covers it. Applying it to a stack already at 064 is the same `create or replace`.
3. On merge day, apply 065 to the hosted database (as with earlier migrations).
4. Rollback: a new migration re-creating the functions from 064's definitions. Nothing is stored differently, so there's no data to undo.

## Open Questions

- Whether Zeye's scratch-database deadlock check finds another shape. Owner: Zeye, at review. It may add a test case.
