## 1. Failing tests first

- [x] 1.1 Add the catalog guard to `tests/database-catalog.mjs`. Every public function whose `prosrc` takes `pg_advisory_xact_lock` calls `vitally_private.require_membership_under_workspace_lock()` and none calls `require_membership()`. The set is non-empty. It fails on main, where all 22 call `require_membership()`.
- [x] 1.2 Every race in 1.3–1.5 has both timings: the admin action queued first (seen waiting behind the blocker), and the person's call queued first, where both land with no 40P01. In `tests/database-remove-from-roster.mjs`, add the blocker-ordered race harness (design D6): a connection holding the workspace advisory lock, calls confirmed waiting in order through `pg_stat_activity`, then the blocker commits.
- [x] 1.3 Race tests against Remove: a volunteer's check-in, both orders; a volunteer's check-out with an open check-in, both orders. None may fail with 40P01, and each asserts what landed and what was refused.
- [x] 1.4 Race tests: a cleared site coordinator's check-in queued behind another site coordinator's removal of them answers `NOT_CLEARED` with no receipt and leaves no open check-in. Queued before the removal, it lands, and the removal closes it (`check_in_closed = true`).
- [x] 1.5 Race tests: an Admin-role volunteer's admin RPC (`vitally_save_volunteer` adding a new volunteer) against a site coordinator's Deactivate of them, both orders, and against Start next season, both orders (each Start case on a fresh fixture). None may fail with 40P01.
- [x] 1.6 Run the new tests on the branch with `database-quick.yml` before the migration exists. Record which fail on the old code (expected: the catalog guard, the "admin action first" orders with 40P01, and the site coordinator's check-in).

## 2. Migration 065

- [x] 2.1 Confirm 065 is still the next free number on main and in open PRs. Create `supabase/migrations/065_lock_workspace_before_membership.sql` with a header: the change, the issues, the list of 22 RPCs, the new lock order, and the corrections to the stale lock comments in 055, 059 and 063 (not edited).
- [x] 2.2 §1: `vitally_private.require_membership_under_workspace_lock()` (design D1), with execute revoked from public, anon, authenticated and service_role.
- [x] 2.3 §2: re-create the nine 047-family RPCs from their latest definitions (`vitally_record_account` from 052). Swap the helper in, and mark each changed line `-- 065`.
- [x] 2.4 Re-create the three 052 RPCs and 055's `vitally_start_next_season` the same way, correcting 055's in-body comment about memberships held `FOR SHARE` while waiting.
- [x] 2.5 Re-create the three 058 RPCs, the four 060 RPCs, 061's `vitally_save_volunteer` and 063's `vitally_remove_from_roster` the same way. Correct 063's in-body lock comments where they name the 060 shapes.
- [x] 2.6 Check that every grant matches its source. Generate a per-function diff of each re-created function against its latest definition, with a script kept outside the repo. It must show only `-- 065` lines. Its output goes in the PR body for Zeye.

## 3. Green

- [x] 3.1 Run `npm test`.
- [x] 3.2 Run the catalog, remove-from-roster, check-in, start-next-season, accounts, schedule, season-settings, site-coordinators and volunteer-roster database files with `database-quick.yml`. Fix until green, with no 40P01.

## 4. Docs

- [ ] 4.1 `docs/developer/database.md`:
  - add the 065 entry to the migration list;
  - document one lock order under "Concurrency and idempotency";
  - remove the "known limit" and #305 sentences under Start next season, Removing a volunteer and Volunteer check-in;
  - note that the self check-in RPCs test `can_check_in` under the lock.

## 4b. Front-end answers

- [ ] 4.2 Confirm that the check-in strip handles `FORBIDDEN` and `NOT_CLEARED`, and Save handles `FORBIDDEN`, as today, with no unknown-error message. If the handling has to change, add a unit test.

## 5. Full verification

- [ ] 5.1 `npx openspec validate --all`, and `npm run build:intake` leaves nothing to commit.
- [ ] 5.2 Push the branch and run the full CI (`gh workflow run ci.yml --ref <branch>`). The checks and database jobs must pass. The sign-in and story jobs cover nothing this change touches, but they run on the PR anyway.
