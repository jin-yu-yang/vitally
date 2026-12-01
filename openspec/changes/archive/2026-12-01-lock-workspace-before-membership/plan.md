# Take the workspace lock before the caller's membership: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** No public RPC holds the caller's membership while it waits for the workspace lock. Then a staff member's own call never deadlocks with Deactivate, Start next season or Remove from roster, and a site coordinator's check-in queued behind their removal is refused with `NOT_CLEARED` (#274, #305).

**Architecture:**
- Migration 065 adds `vitally_private.require_membership_under_workspace_lock()`. It reads the caller's active membership's workspace without a lock, takes that workspace's advisory lock, and then selects the membership `FOR SHARE` again, requiring it to be active and in the same workspace.
- 065 re-creates the 22 public RPCs that take the workspace lock. Each one calls the helper instead of `require_membership()` and is otherwise unchanged.
- A catalog guard and blocker-ordered race tests pin the behaviour.

**Tech Stack:** Postgres/PL/pgSQL (hand-written Supabase migrations), and Node `node:test` database tests through `tests/support/database-fixture.mjs` and `tools/admin/database.mjs` (`openDatabase`).

**Spec:** in `openspec/changes/lock-workspace-before-membership/`, read `design.md` (D1–D7), `brainstorm.md`, and `specs/{volunteer-check-in,volunteer-roster,sign-in-accounts,season-rollover}/spec.md`.

## Global Constraints

- **Never edit an applied migration.** 003, 047, 052, 055, 058, 059, 060, 061 and 063 stay byte-for-byte. The new file is `supabase/migrations/065_lock_workspace_before_membership.sql`. Before creating it, confirm 065 is free: run `ls supabase/migrations | tail -3` on `origin/main` (`git fetch` first) and `gh pr list --state open`. If 065 is taken, use the next free number and say so.
- **Same signatures, grants and answers** for all 22 RPCs. `tests/support/rpc-signatures.mjs` and the catalog's `RPCS` list don't change.
- **Every changed or added line in a re-created function ends with `-- 065`,** as 061 and 063 mark theirs.
- **Helper name, exactly:** `vitally_private.require_membership_under_workspace_lock()`, returning `public.memberships`.
- **Fictional data only:** use names such as Vic Ardent, Rowan Pike and Ines Dalton, and emails `@example.org`.
- **No Docker or local Supabase stack.** Never run `supabase start`, `npm run db:migrate:test` or `npm run test:database` locally.
  - Run database tests only with `gh workflow run database-quick.yml --ref lock-workspace-before-membership -f files="<space-separated files>"` on the pushed branch.
  - Find the run with `gh run list --workflow database-quick.yml --branch lock-workspace-before-membership --limit 1`.
  - Watch it with `timeout 1800 gh run watch <id> --exit-status`.
  - On failure, read `gh run view <id> --log-failed` before you change anything or rerun.
  - An intermittent failure: read the recorded error first, and don't rerun blindly.
- **No hanging commands.**
  - Give every shell command a timeout.
  - Run no server in the foreground.
  - If a command needs approval or would need Docker, stop and report **BLOCKED**.
- Commit on the change branch. Push only to run the quick workflow, or at the end. Never merge, never request reviewers, never deploy to hosted.

## Review Focus

1. **A queued call whose membership was deactivated meanwhile:** it must answer `FORBIDDEN` with no receipt, not a CONFLICT or an error from a null row. The helper's re-check handles it, and Task 1's "admin action first" cases pin it.
2. **Callers that are not staff:** a client's `vitally_activate_client_account`, and an invited volunteer's `vitally_complete_site_check`, must answer as before. The existing `tests/database-accounts.mjs` covers both, and Task 2 runs it.
3. **A repeated action id:** it must still return the stored answer. The receipt lookups are unchanged and now run under the lock. Covered by the replay tests in the suites Task 2 runs.
4. **Two site coordinators pressing Start together:** still one lands and one gets `CONFLICT`. The existing test in `tests/database-start-next-season.mjs` (about line 525) covers it, and Task 2 runs it.
5. **The queue order the tests rely on:** each call must be seen waiting before the next starts. Task 1's `queuedBehind` helper asserts it, so a test can't pass in the wrong order by accident.

---

### Task 1: Catalog guard and race tests (red)

**Files:**
- Modify: `tests/database-catalog.mjs`: a new subtest inside `test("the catalog after the sample-case tools and presenter access are removed", …)`, next to "the digest still records the resolved person" (about line 307), and one line in the header comment.
- Modify: `tests/database-remove-from-roster.mjs`: a new top-level `test(...)` after `test("removal and the volunteer's own writes never deadlock", …)` (ends at about line 1026), and two lines in the header comment.

**Interfaces:**
- Consumes the file's existing helpers: `one`, `remove`, `refusal`, `failure`, `profileRevision`, `currentEntry`, `membershipOf`, `checkInsOf`, `addCheckIn`, `removalsOf`, `volunteer`, `fresh`, `seasonOf`, `FORBIDDEN`. It also uses `createDatabaseFixture()` (`f.siteCoordinator`, `f.workspaceId`, `f.staff({key,name,capabilities,siteCoordinator})` → `{client,userId,personId}`, `f.receiptsFor(actionId)`, `f.sql`, `f.close`) and `openDatabase({ kind: "test" })`.
- Produces: tests only. Task 2 makes them pass.

- [ ] **Step 1: Write the catalog guard**

```js
await t.test("every RPC that takes the workspace lock takes it before the caller's membership", async () => {
  const { rows } = await f.sql(
    "select p.proname, p.prosrc from pg_proc p where p.pronamespace='public'::regnamespace and p.prosrc ~ 'pg_advisory_xact_lock' order by 1",
  );
  assert.ok(rows.length > 0, "there are RPCs that take the workspace lock");
  for (const row of rows) {
    assert.match(row.prosrc, /vitally_private\.require_membership_under_workspace_lock\(\)/, row.proname);
    assert.doesNotMatch(row.prosrc, /vitally_private\.require_membership\(\)/, row.proname);
  }
});
```

Use whatever connection name the surrounding subtests use (`f` or a `db` handle), not necessarily `f.sql`.

- [ ] **Step 2: Write the shared race helpers in the new test**

Start the new test as `test("calls that take the workspace lock never deadlock with an admin action on the caller", async (t) => { ... })`. Inside it, define:
- `holdWorkspaceLock(workspaceId)`: opens a connection, runs `begin`, then `select pg_advisory_xact_lock(hashtextextended($1::text,0))`. It returns `{ release: () => commit then end, abort: () => rollback then end }`.
- `seenWaiting(fn)`: polls `pg_stat_activity` (`wait_event_type='Lock' and query ilike '%' || fn || '%' and pid<>pg_backend_pid()`) every 100 ms, up to 100 times. It returns a boolean, like `waitingOn` in the test above. Copy it; that one is scoped inside another test.
- `queuedBehind(workspaceId, first, second)`, where `first` and `second` are `{ fn, call: () => Promise<{data,error}> }`:
  1. Hold the lock.
  2. Start `first.call()`, and `assert.equal(await seenWaiting(first.fn), true)`.
  3. Start `second.call()`, and assert it is seen waiting.
  4. Release the lock.
  5. Return `[await firstPromise, await secondPromise]`.
  6. Abort the lock in `finally` if it is still held.
- `const DEADLOCK = "40P01"`, and `noDeadlock(...answers)`, which asserts `answer.error?.code !== DEADLOCK` for each answer.
- `checkIn(member)` = `member.client.rpc("vitally_check_in", { p_action_id: randomUUID() })`, and the same for `checkOut` with `vitally_check_out`.
- `removal(f, member)` = `remove(f.siteCoordinator, { volunteerId: member.personId, revision: <profileRevision read before queueing> })`.
- `addByAdmin(member, email)` = `member.client.rpc("vitally_save_volunteer", { p_action_id: randomUUID(), p_volunteer_id: null, p_expected_revision: null, p_volunteer: volunteer(email) })`. It landed if `select 1 from public.volunteer_profiles where workspace_id=$1 and email=$2` finds a row.
- `deactivate(f, member)`: `f.siteCoordinator.rpc("vitally_deactivate_account", { p_action_id, p_volunteer_id: member.personId, p_expected_revision: <accounts.revision read before queueing> })`.
- `startNext(f)`: `f.siteCoordinator.rpc("vitally_start_next_season", { p_action_id, p_expected_season: season, p_typed_year: season + 1 })`.

**Every race has both timings** (plan review item 1):
- **Admin action queued first:** the admin action is seen waiting behind the blocker, then the person's call.
- **The person's call queued first:** the person's call is seen waiting behind the blocker, then the admin action. Both land, with no 40P01, in that order.

The tables below list both rows for every race.

`fn` is the RPC name the waiting query contains: `vitally_remove_from_roster`, `vitally_check_in`, `vitally_check_out`, `vitally_save_volunteer`, `vitally_deactivate_account` or `vitally_start_next_season`.

The function names overlap as substrings in one place only: `vitally_check_in` doesn't match `vitally_check_out`, and no other name contains another. Keep it that way.

- [ ] **Step 3: Write the check-in and check-out cases against Remove**

Use one fixture (`createDatabaseFixture()`), closed in `finally`, with a fresh `f.staff({ key: \`lock_<n>\`, name: \`Vic Ardent <n>\`, capabilities: ["prepare"] })` per case. Each case calls `noDeadlock` on both answers.

| Subtest | Order (first, second) | Setup | Assertions |
|---|---|---|---|
| `Remove queued first, then the volunteer's check-in: the check-in is FORBIDDEN` | removal, checkIn | none | removal `error === null` and `data.accountDeactivated === true`; check-in `refusal(error)` deep-equals `{code: FORBIDDEN, message: "FORBIDDEN"}`; `checkInsOf` has no row with `checked_out_at === null` |
| `the volunteer's check-in queued first, then Remove: Remove checks it out` | checkIn, removal | none | check-in `error === null`; removal `error === null`; the latest `removalsOf` row has `check_in_closed === true`; no open check-in |
| `Remove queued first, then the volunteer's check-out: the check-out is FORBIDDEN` | removal, checkOut | `addCheckIn(f, personId)` | removal lands with `check_in_closed === true`; check-out is `FORBIDDEN` |
| `the volunteer's check-out queued first, then Remove: nothing left to close` | checkOut, removal | `addCheckIn(f, personId)` | check-out `error === null`; removal lands with `check_in_closed === false` |

Read `removalsOf`'s actual column shape in the file (it may camel-case the fields) and assert on that.

- [ ] **Step 4: Write the site coordinator's check-in cases (both timings)**

Subtest `a site coordinator's check-in queued behind their removal is NOT_CLEARED`:
- `const lead = await f.staff({ key: "lock_sc", name: "Rowan Pike", capabilities: ["prepare"], siteCoordinator: true })`.
- Queue: removal (by `f.siteCoordinator`) first, then `checkIn(lead)` with a known action id.
- Assert:
  - no deadlock;
  - the removal lands, and `data.accountDeactivated === false`;
  - the check-in's `refusal(error)` deep-equals `{ code: "VT009", message: "NOT_CLEARED" }`;
  - `await f.receiptsFor(actionId) === 0`;
  - no open check-in for `lead.personId`;
  - `(await membershipOf(f, lead.userId)).active === true`.

Subtest `a site coordinator's check-in queued before their removal lands, and the removal closes it`:
- A second site coordinator, `f.staff({ key: "lock_sc2", name: "Rowan Pike 2", capabilities: ["prepare"], siteCoordinator: true })`.
- Queue: `checkIn(lead2)` first, then the removal by `f.siteCoordinator`.
- Assert:
  - no deadlock;
  - both `error === null`;
  - the latest `removalsOf` row has `check_in_closed === true`;
  - no open check-in;
  - the membership is still active.

- [ ] **Step 5: Write the Deactivate cases**

On the same fixture, with `const ines = await f.staff({ key: \`lock_admin<n>\`, name: \`Ines Dalton <n>\`, capabilities: ["admin"] })` per case:

| Subtest | Order | Assertions |
|---|---|---|
| `Deactivate queued first, then the Admin-role volunteer's add: the add is FORBIDDEN` | deactivate, addByAdmin | Deactivate `error === null`; the add is `FORBIDDEN`, and the email has no profile; `membershipOf(ines.userId).active === false` |
| `the Admin-role volunteer's add queued first, then Deactivate: both land` | addByAdmin, deactivate | both `error === null`; the email has a profile; the membership is inactive |

- [ ] **Step 6: Write the Start next season cases**

Rollover is one-way, so each case gets its own `createDatabaseFixture()`, closed in its own `finally`. Make them separate subtests of the same top-level test, with an Admin-role volunteer from `f.staff({ capabilities: ["admin"] })`:

| Subtest | Order | Assertions |
|---|---|---|
| `Start queued first, then the Admin-role volunteer's add: the add is FORBIDDEN` | startNext, addByAdmin | start `error === null`; `seasonOf(f) === season + 1`; the add is `FORBIDDEN`, with no profile for the email |
| `the Admin-role volunteer's add queued first, then Start: both land` | addByAdmin, startNext | both `error === null`; the season moved by one; the email has a profile |

- [ ] **Step 7: Update both header comments**

Name the OpenSpec change `lock-workspace-before-membership` (#274, #305) and migration 065, in the file's existing style. In `tests/database-catalog.mjs` add one sentence about the guard.

- [ ] **Step 8: Run `npm test` locally (timeout 600 s)**

Expected: PASS. Database files are not part of it.

- [ ] **Step 9: Commit, push, and run the new tests red**

```bash
git add tests/database-catalog.mjs tests/database-remove-from-roster.mjs
git commit -m "Race tests and catalog guard for the workspace lock order (#274, #305)"
git push -u origin lock-workspace-before-membership
gh workflow run database-quick.yml --ref lock-workspace-before-membership -f files="tests/database-catalog.mjs tests/database-remove-from-roster.mjs"
```

Expected: FAIL on the old code. The catalog guard fails, the three "queued first" cases for Remove, Deactivate and Start fail with 40P01 on one side, and the site coordinator's case fails because its check-in lands. The "person's call first" cases pass on the old code too: they pin that the fix keeps that order working. Record the failing subtest names in your report. If a case you expected to fail passes, or one you expected to pass fails for another reason, stop and report it with the log excerpt. Don't adjust the test to match.

---

### Task 2: Migration 065 (green)

**Files:**
- Create: `supabase/migrations/065_lock_workspace_before_membership.sql`.

**Interfaces:**
- Consumes: the latest definitions below (path:lines from a search of `supabase/migrations/`; re-check each with your own search before copying):

| RPC | Latest definition |
|---|---|
| `vitally_prepare_account` | `047_accounts.sql:718-744` |
| `vitally_reactivate_account` | `047_accounts.sql:891-933` |
| `vitally_client_invitations` | `047_accounts.sql:942-963` |
| `vitally_cancel_invitation` | `047_accounts.sql:977-1042` |
| `vitally_expire_invitations` | `047_accounts.sql:1048-1061` |
| `vitally_activate_client_account` | `047_accounts.sql:1073-1101` |
| `vitally_complete_site_check` | `047_accounts.sql:1119-1171` |
| `vitally_record_account` | `052_season_settings.sql:400-471` |
| `vitally_set_site_coordinator` | `052_season_settings.sql:486-548` |
| `vitally_deactivate_account` | `052_season_settings.sql:600-648` |
| `vitally_save_season_settings` | `052_season_settings.sql:1236-1283` |
| `vitally_set_site_number` | `052_season_settings.sql:1296-1331` |
| `vitally_start_next_season` | `055_start_next_season.sql:175-318` |
| `vitally_save_schedule_settings` | `058_volunteer_schedule.sql:257-319` |
| `vitally_save_shift` | `058_volunteer_schedule.sql:341-468` |
| `vitally_remove_shift` | `058_volunteer_schedule.sql:477-516` |
| `vitally_check_in` | `060_volunteer_check_in.sql:226-264` |
| `vitally_check_out` | `060_volunteer_check_in.sql:273-311` |
| `vitally_save_check_in` | `060_volunteer_check_in.sql:376-535` |
| `vitally_remove_check_in` | `060_volunteer_check_in.sql:544-583` |
| `vitally_save_volunteer` | `061_admin_role_after_receipt.sql:17-270` |
| `vitally_remove_from_roster` | `063_close_check_in_on_roster_removal.sql:61-217` |

- Produces: `vitally_private.require_membership_under_workspace_lock() returns public.memberships`, which Task 1's guard looks for, and the behaviour Task 3 documents.

- [ ] **Step 1: Write the header**

In the style of 063's header, cover:
- what 065 does, citing OpenSpec change `lock-workspace-before-membership`, design D1–D7, #274 and #305;
- the 22 RPCs, grouped by source migration;
- the lock order now: the workspace advisory lock, then the caller's membership `FOR SHARE`, then whatever each RPC locks after (for Remove: the person's membership, the profile, the entry, the shifts, the check-in, the account);
- that every check in those RPCs, `can_check_in` included, now runs under the lock;
- the stale comments, corrected by naming each and saying what now holds:
  - 055's comments that a staff write takes `FOR SHARE` on its own membership first, and that another site coordinator holds `FOR SHARE` on their membership while waiting for the workspace lock;
  - 059's "Admins' writes take the workspace lock first … The person's own writes don't take it", and the "Known limit";
  - 063's "Two 060 lock shapes this change leaves as they are". Both are fixed here.
- that those files are not edited.

The writes that take no workspace lock (`vitally_save_my_profile`, `vitally_mark_upload_sent`, the case actions and claims) keep `require_membership()`. Say so.

- [ ] **Step 2: Write §1, the helper**

```sql
create function vitally_private.require_membership_under_workspace_lock() returns public.memberships
language plpgsql security definer set search_path='' as $$
declare v_member public.memberships;
 v_user uuid=auth.uid();
 v_workspace uuid;
begin
 if v_user is null then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 select workspace_id into v_workspace from public.memberships where user_id=v_user and active;
 if not found then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(v_workspace::text,0));
 select * into v_member from public.memberships where user_id=v_user and active and workspace_id=v_workspace for share;
 if not found then
  raise sqlstate 'VT001' using message='FORBIDDEN';
 end if;
 return v_member;
end;
$$;
revoke all on function vitally_private.require_membership_under_workspace_lock() from public,anon,authenticated,service_role;
```

Give it a comment that says why the first read takes no lock.

- [ ] **Step 3: Write §2, the 22 RPCs**

For each RPC, in the table's order, grouped by source with a `-- From NNN` comment:
- `create or replace function` with the source's exact signature and body;
- change `v_member=vitally_private.require_membership();` to `v_member=vitally_private.require_membership_under_workspace_lock(); -- 065`;
- keep the later `pg_advisory_xact_lock` line (it's re-entrant);
- keep the source's own `-- 052`, `-- 061` and `-- 063` markers;
- in `vitally_start_next_season`, rewrite the in-body comments that the header names as stale. In `vitally_remove_from_roster` and `vitally_save_volunteer`, rewrite any in-body comment that says the caller holds their membership while waiting for the workspace lock. Mark each rewritten comment line `-- 065`;
- repeat the source's `revoke …` and `grant execute …` lines for that function after its body.

Use the function's own `create` keyword as `create or replace function` even where the source said `create function`.

- [ ] **Step 4: Produce the per-function diff for the PR (plan review item 3)**

Write a small Node script, `diff-065.mjs`, outside the repo in the system temp folder (`$TEMP/vitally-065-diff/`, never committed), and run it with a 60 s timeout. For each of the 22 RPCs it:
1. extracts the `create … function public.<name>(` … `$;` block from the latest source in the table above, and from 065;
2. prints a unified diff of the two, under a `### <name> (from NNN)` heading.

Write the output to `$TEMP/vitally-065-diff/diff-065.md`.

Expected: every `+` line in every diff ends with `-- 065`, and `create function` → `create or replace function` is the only other difference. Have the script check this and exit non-zero, naming the function and line, if not. Fix the migration until it exits 0.

In your report, give:
- the output path;
- the per-function summary (name: lines changed).

The controller pastes the output into the PR body (in a `<details>` block) for Zeye, and re-runs the script after the final merge of main.

- [ ] **Step 5: Run `npm test` (timeout 600 s)**

Expected: PASS. If a unit test pins the list of migrations, or the latest migration number, update it as that test's comment says.

- [ ] **Step 6: Commit, push, and run the quick workflow**

```bash
git add supabase/migrations/065_lock_workspace_before_membership.sql
git commit -m "065: take the workspace lock before the caller's membership (#274, #305)"
git push
gh workflow run database-quick.yml --ref lock-workspace-before-membership -f files="tests/database-catalog.mjs tests/database-remove-from-roster.mjs tests/database-check-in.mjs tests/database-start-next-season.mjs tests/database-accounts.mjs tests/database-schedule.mjs tests/database-season-settings.mjs tests/database-site-coordinators.mjs tests/database-volunteer-roster.mjs"
```

Expected: PASS, with every Task 1 case green and no 40P01 in the log (`gh run view <id> --log | grep -c 40P01` prints 0). If a failure is a deadlock, report the two sides from the log. Don't add retries.

---

### Task 3: Developer docs

**Files:**
- Modify: `docs/developer/database.md`:
  - the migration list under "## Migrations" (add 065 in the list's style);
  - "### Start next season" (about line 515);
  - "### Removing a volunteer from the roster" (about lines 631 and 645–660);
  - "### Volunteer check-in" (about line 752);
  - "## Concurrency and idempotency" (about line 1202).

**Interfaces:**
- Consumes: Task 2's helper name and header text.

- [ ] **Step 1: Document one lock order under "Concurrency and idempotency"**

A short paragraph:
- an RPC that takes the workspace lock gets the caller's membership through `require_membership_under_workspace_lock()`, so it takes the workspace lock first and the caller's membership `FOR SHARE` second;
- every other RPC uses `require_membership()` and takes no workspace lock;
- an admin action that locks another person's membership (Deactivate, Start next season, Remove from roster) holds the workspace lock first, so it can't deadlock with that person's own call;
- `tests/database-catalog.mjs` enforces the first point.

- [ ] **Step 2: Update the three sections**

- Start next season: say the caller check runs under the lock. Delete the sentence that site coordinators' memberships aren't locked because another site coordinator holds `FOR SHARE` while waiting; replace it with the reason that still holds (site coordinators keep their sign-in, so their memberships aren't changed).
- Removing a volunteer: step 3 of "Order of checks" now starts with the workspace lock, taken before step 1's check. Move it to the top in the list's style, or say so in step 1. In "Locks, in order", delete the "Known limit …" and "Two 060 shapes stay as they are (#305) …" sentences, and say the self check-in RPCs now take the workspace lock first.
- Volunteer check-in: say `can_check_in` is tested under the workspace lock (065), so a check-in queued behind the person's removal is refused.

- [ ] **Step 3: Add the 065 entry to the migration list**

- [ ] **Step 4: Check and commit**

Run `npx openspec validate --all` (timeout 120 s). Expected: valid, apart from the two long-requirement warnings already known.

```bash
git add docs/developer/database.md
git commit -m "database.md: one lock order for workspace-lock RPCs (065)"
```

---

### Task 4: Front-end answers check (plan review item 4)

**Files:** read only, unless the handling turns out to differ:
- `src/controller.mjs`: `checkInWrite`, about line 2347, and the Save volunteer and Remove handlers that test `FORBIDDEN` / `ADMIN_ROLE`, about lines 5500–6000;
- `src/errors.mjs`: `SAFE_MESSAGES`;
- `src/contracts.mjs`: `VT009` → `NOT_CLEARED`;
- `tests/controller.test.mjs`.

The RPCs' answers don't change: `FORBIDDEN` and `NOT_CLEARED` were already possible from check-in, check-out and Save. The new thing is only *when* a queued call gets them, instead of 40P01, which maps to `SERVER_ERROR` ("Something went wrong").

- [ ] **Step 1:** Confirm, by reading, that:
  - in the check-in strip, `FORBIDDEN` and `NOT_CLEARED` go through `noteFailure` with their known `SAFE_MESSAGES` sentence (not `SERVER_ERROR`) and then re-read `vitally_my_check_in`;
  - a staff window's `FORBIDDEN` follows the existing lost-membership path (`lostMembership`, about line 3327) where it applies;
  - in Save volunteer, `FORBIDDEN` is handled as today.
- [ ] **Step 2:** Find the existing unit tests in `tests/controller.test.mjs` that pin these (search for `checkIn` together with `FORBIDDEN` or `NOT_CLEARED`), and list them in your report.
- [ ] **Step 3:** If the code handles all three as above, change nothing and report that it was checked. If any of them falls to an unknown-error message, stop and report it with the line. Changing front-end handling is outside this change's design, so the controller decides. If it's agreed, add a unit test in `tests/controller.test.mjs` with the fix.

---

### Task 5: Full verification

- [ ] **Step 1:** `npm test`, and `npm run build:intake` followed by `git status --porcelain` (expected: empty). Timeout 600 s each.
- [ ] **Step 2:** `git fetch origin main` and `git merge origin/main`. If the merge brings in a migration numbered 065 or later, stop and report **BLOCKED** (renumbering is the controller's call).
- [ ] **Step 3:** Re-run `$TEMP/vitally-065-diff/diff-065.mjs` (Task 2, Step 4) after the merge. Expected: exit 0. Keep `diff-065.md` for the PR body.
- [ ] **Step 4:** Push, then `gh workflow run ci.yml --ref lock-workspace-before-membership`, and `timeout 3600 gh run watch <id> --exit-status`. Expected: `checks` and `database` pass. Report the run URL and each job's result.
