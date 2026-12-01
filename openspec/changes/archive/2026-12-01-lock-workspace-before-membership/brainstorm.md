# Brainstorm: take the workspace lock before the caller's membership

Closes #305 and #274. Milestone: Before the pilot.

The design was agreed with Hailey on 2026-11-30. The full notes are in the
claude.ai project doc "workspace-lock-order-decisions.md". This file records
those decisions, plus what came out of reading both issues on the day of the
proposal.

## Background: what happens today

- Every RPC starts with `vitally_private.require_membership()` (003). It takes
  `FOR SHARE` on the caller's own active membership row and returns it.
- 22 public RPCs then take the workspace advisory lock
  (`pg_advisory_xact_lock(hashtextextended(workspace_id::text,0))`). The list
  comes from a search of the latest definition of every function in
  `supabase/migrations/`, not from memory:
  - 047: `vitally_activate_client_account`, `vitally_cancel_invitation`,
    `vitally_client_invitations`, `vitally_complete_site_check`,
    `vitally_deactivate_account`, `vitally_expire_invitations`,
    `vitally_prepare_account`, `vitally_reactivate_account`,
    `vitally_record_account` (re-created in 052; the latest body counts);
  - 052: `vitally_save_season_settings`, `vitally_set_site_coordinator`,
    `vitally_set_site_number`;
  - 055: `vitally_start_next_season`;
  - 058: `vitally_remove_shift`, `vitally_save_schedule_settings`,
    `vitally_save_shift`;
  - 060: `vitally_check_in`, `vitally_check_out`, `vitally_remove_check_in`,
    `vitally_save_check_in`;
  - 061: `vitally_save_volunteer`;
  - 063: `vitally_remove_from_roster`.

  The search also finds the private functions `add_staff_member`,
  `initialize_workspace`, `set_default_followup` and `account_signed_in`. None
  of them calls `require_membership()`, and no client can call them. The
  dropped `vitally_reset_fixtures` (009, dropped in 040) is gone.
- Deactivate (047/052), Start next season (055) and Remove from roster
  (059/063) take the workspace lock first, then lock the target's membership
  `FOR UPDATE`.
- So a call of the target's own that holds its membership `FOR SHARE` and then
  waits for the workspace lock can deadlock (40P01) with the admin action:
  - #274: an Admin-role volunteer's admin RPC, or an invited volunteer's site
    check, racing Deactivate, Start next season or Remove;
  - #305 item 2: a volunteer's own check-in or check-out racing their removal.
  Postgres aborts one side, and nothing half-written is left. The aborted user
  sees an error.
- #305 item 1: `vitally_check_in` and `vitally_check_out` test `can_check_in`
  before the workspace lock. A removal does not lock a site coordinator's
  membership, so a site coordinator's check-in can wait for the lock behind
  their removal and then insert an open check-in for someone off the roster.

## Decisions

### Q1. Where does the lock order get fixed?

Options considered:

- **A. A new helper that takes the workspace lock before the membership row.
  The 22 RPCs call it instead of `require_membership()`.** (chosen)
- B. Reorder each RPC by hand: take the workspace lock, then call
  `require_membership()`. Rejected: the workspace id comes from the caller's
  membership, so each RPC would need its own lockless read first, which is 22
  copies of the same pattern.
- C. Change `require_membership()` itself to take the workspace lock.
  Rejected: every RPC calls it, including the case actions, claims and My
  profile, which take no workspace lock today. They would all start
  serialising on the workspace.
- D. Retry on 40P01 in the browser. Rejected: it hides the cause, and #305
  item 1 isn't a deadlock at all.

### Q2. What does the helper do?

`vitally_private.require_membership_under_workspace_lock()` returns
`public.memberships`, as `require_membership()` does:

1. `auth.uid()` null: `FORBIDDEN`.
2. Read the caller's active membership's `workspace_id` without a lock.
   `FORBIDDEN` if there is none. There is at most one active membership per
   user (`memberships_one_active_workspace`).
3. Take that workspace's advisory lock.
4. Select the membership again `FOR SHARE`, requiring `active` and the same
   workspace. Otherwise `FORBIDDEN`.

So a call never holds its membership while it waits for the workspace lock.
Every check after the helper runs under the lock.

### Q3. Does this also fix #305 item 1?

Yes. `can_check_in` now runs after the helper, so it runs under the workspace
lock. A site coordinator's check-in that waited behind their removal sees the
deleted entry and is refused with `NOT_CLEARED`. No extra re-check is needed.

### Q4. The RPCs' existing advisory-lock lines

They may stay. `pg_advisory_xact_lock` is re-entrant within a transaction, so
taking it again is harmless. Two RPCs take it only on some paths today
(`vitally_record_account`'s `resend` branch and its main path). With the
helper they hold it from the start on every path. That serialises a little
more, and the answers don't change.

### Q5. Migration shape

- The next free number on main when the PR opens. Today: main is at 064 and no
  PR is open, so **065**. Check again before opening the PR.
- Re-create all 22 functions in full, from their latest definition. Mark each
  changed line `-- 065`, as 061 and 063 do, so a reviewer can diff each one
  against its source.
- Same signatures, grants and answers.
- The header corrects the lock comments in 055, 059 and 063 that no longer
  hold. Those files are not edited.

### Q6. Guard against a new RPC getting it wrong

A catalog check in `tests/database-catalog.mjs`: every public function whose
`prosrc` takes `pg_advisory_xact_lock` calls
`require_membership_under_workspace_lock()`, and none calls
`require_membership()`. The check also requires that set to be non-empty.

### Q7. Tests

Extend the "never deadlock" harness in `tests/database-remove-from-roster.mjs`.
These run without Docker locally (CI's database job and `database-quick.yml`).
- A volunteer's check-in, and their check-out, racing Remove, in both timings:
  no 40P01.
- An Admin-role volunteer's admin RPC racing Deactivate, and racing Start next
  season, in both timings.
- A site coordinator's check-in racing their removal: `NOT_CLEARED` and no open
  check-in.

How to make the timings deterministic (proposal, the builder may refine it): a
blocker connection holds the workspace advisory lock. The admin action is
started and confirmed waiting (pg_stat_activity), then the person's call. The
blocker commits, and the waiters get the lock in queue order. On the old code
the "admin action first" order is exactly the deadlock: the person's call
takes its membership `FOR SHARE` and queues behind the admin action, which
then wants that membership. On the new code the person's call waits holding
nothing, and is refused once the admin action commits. The "person's call
first" order queues the person's call first.

### Q8. Scope

In: the helper, the 22 RPCs, the catalog guard, the race tests, and the
developer docs (#274's acceptance asks for one lock order documented in
`docs/developer/database.md`). The canonical specs gain the race behaviour,
and season-rollover's check order puts the lock first.

Out: #274's comment about `vitally_save_volunteer` missing a claim that
commits at the same moment. The work-giving paths take no workspace lock, so
this fix doesn't reach them. Hailey chose to move it to a new issue: **#312**
(Before the pilot), linked from #274. This change still closes #274.

## Dependencies

- Supabase local stack: not started locally (no Docker on this machine).
  Database tests run in CI: `gh workflow run database-quick.yml` while
  iterating, the full CI run on the PR. Ready.
- Hosted database: gets 065 on merge day, as with earlier migrations. Ready.
- Zeye (Haileyyy0730) reviews, including his scratch-database deadlock check.
  Ready.

## Acceptance

- 065 applies on a fresh stack and on one at 064. The 22 RPCs give the same
  answers.
- The catalog guard passes.
- The new race tests pass with no 40P01, and the site coordinator's check-in is
  refused with `NOT_CLEARED`, leaving no open check-in.
- `npm test`, `npm run test:database` (CI) pass, and
  `npx openspec validate --all` passes.
- `docs/developer/database.md` documents one lock order.
