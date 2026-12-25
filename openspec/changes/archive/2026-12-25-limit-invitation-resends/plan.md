# Limit invitation resends: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** The database refuses Resend while the account's last invitation is less than 60 seconds old, and staff see a message to try again shortly.

**Architecture:**
- Migration 073 re-creates `vitally_private.account_check` from 047 with one added check. `vitally_prepare_account` and `vitally_record_account` both call it under the workspace lock.
- The refusal uses the existing `VT007` with a reason, so the Edge Function is unchanged.
- One sentence is added to `ACCOUNT_MESSAGES`.

**Tech Stack:** Postgres/PL/pgSQL (Supabase migrations), a Deno Edge Function (tested only, not changed), plain ES modules, `node:test`.

**Spec:** in `openspec/changes/limit-invitation-resends/`, read `design.md` (D1 to D6) and `specs/sign-in-accounts/spec.md`.

## Global Constraints

- **Never edit an applied migration.** 001 to 072 stay byte-for-byte. The new file is `supabase/migrations/073_limit_invitation_resends.sql`. If 073 is taken when the PR opens, use the next free number.
- **No change under `supabase/functions/`.** If a test seems to need one, stop and report BLOCKED.
- **Exact values:** SQLSTATE `VT007`, message `VALIDATION`, detail `RESEND_TOO_SOON`, interval `60 seconds`.
- **Exact copy:** `Wait a minute between invitations to the same person. Try again shortly.`
- Staff text is English only: no 简体 or 繁體 in this change.
- **Fictional data only:** `@example.org` addresses.
- **No Docker and no local stack.** Never run `supabase start`, `npm run db:migrate:test`, `npm run test:database` or `npm run test:browser` locally. Database tests run only by `gh workflow run database-quick.yml --ref limit-invitation-resends -f files="<files>"` on the pushed branch.
- **No hanging commands.** Put a timeout on every command. Wait for CI in bounded steps under 10 minutes. On a failure, read `gh run view <id> --log-failed` before changing or rerunning anything. If something needs approval, report BLOCKED.
- Work only in `D:/dev/vitally-resend-gap`. Don't touch `D:/dev/vitally-ui-cleanup-1`.
- Never merge or deploy.

## Review Focus

1. **Two presses at once** must send one email. Task 1 tests it at the lock and through the function.
2. **A press whose transaction started before the last invitation was recorded** gives a negative age and must be refused. Task 1 tests it with an `invited_at` two seconds ahead.
3. **Pressing again during the wait** must not extend it. Task 1 compares the whole row before and after a refusal.
4. **Invite, Deactivate, Reactivate, Resend within a minute** must still wait. Task 1 tests it.
5. **An `invited` account with no `invited_at`** must not be stuck. Task 1 tests it.

---

### Task 1: The migration and its database tests

**Files:**
- Create: `supabase/migrations/073_limit_invitation_resends.sql`
- Modify: `tests/database-accounts.mjs` (helpers near line 455; existing tests near lines 747, 1323 and 1339; new subtests after "resend starts the seven days again")
- Modify: `tests/database-accounts-function.mjs` (near line 116)
- Modify: `tests/support/mail-catcher.mjs`

**Interfaces:**
- Consumes: `rpc`, `refusedWith`, `prepare`, `recordArgs`, `changeArgs`, `invitedVolunteer`, `deactivate`, `accountOf`, `accountOfPerson` and `VALIDATION` in `tests/database-accounts.mjs`; `openDatabase({ kind: "test" })` from `tools/admin/database.mjs`.
- Produces: the refusal `VT007` / `VALIDATION` / `RESEND_TOO_SOON`, and `invitationCount(mailUrl, email): Promise<number>` in `mail-catcher.mjs`.

- [ ] **Step 1: Add the helpers**

In `tests/database-accounts.mjs`, next to `expire`:

```js
// Moves the last invitation back, so a Resend is past the 60-second gap (073).
const ageInvitation = (userId, seconds = 61) =>
  f.sql(
    "update public.accounts set invited_at=now()-make_interval(secs=>$3::float8) where workspace_id=$1 and user_id=$2",
    [f.workspaceId, userId, seconds],
  );
const resendArgs = (target) => ({ p_action_id: null, p_op: "resend", p_target: target, p_user_id: null });
```

In `mail-catcher.mjs`, export `invitationCount(mailUrl, email)`. It returns how many Mailpit messages to that address have a subject starting with `INVITATION_SUBJECT`, using the search URL that `fromMailpit` uses. It throws if Mailpit's API answers 404.

- [ ] **Step 2: Write the failing database subtests**

```js
await t.test("a resend within 60 seconds is refused and changes nothing", async () => {
  const volunteer = await invitedVolunteer();
  const client = await f.provision();
  await rpc(admin, "vitally_record_account", recordArgs("invite", { email: client.email }, client.userId));
  for (const [userId, target] of [
    [volunteer.userId, { volunteerId: volunteer.personId }],
    [client.userId, { email: client.email }],
  ]) {
    const tooSoon = async (label) => {
      const before = await accountOf(f, userId);
      await refusedWith(admin, "vitally_prepare_account", prepare("resend", target), VALIDATION, "RESEND_TOO_SOON", label);
      await refusedWith(admin, "vitally_record_account", resendArgs(target), VALIDATION, "RESEND_TOO_SOON", label);
      assert.deepEqual(await accountOf(f, userId), before, `${label}: unchanged`);
    };
    await tooSoon("straight after the invitation");
    await ageInvitation(userId, 50);
    await tooSoon("after 50 seconds");
    await ageInvitation(userId, -2);
    await tooSoon("a press that started before the last invitation");
    await ageInvitation(userId);
    await rpc(admin, "vitally_record_account", resendArgs(target));
    // The database is never told whether the email went, so this is also the
    // state after a failed send: still invited, and open again after the gap.
    assert.equal((await accountOf(f, userId)).status, "invited");
    await tooSoon("straight after a resend");
    await ageInvitation(userId);
    await rpc(admin, "vitally_record_account", resendArgs(target));
  }
});

await t.test("an invited account with no invitation time can be resent", async () => {
  const volunteer = await invitedVolunteer();
  await f.sql("update public.accounts set invited_at=null where workspace_id=$1 and user_id=$2", [f.workspaceId, volunteer.userId]);
  await rpc(admin, "vitally_record_account", resendArgs({ volunteerId: volunteer.personId }));
  assert.ok((await accountOf(f, volunteer.userId)).invited_at);
});

await t.test("Reactivate does not skip the gap", async () => {
  const volunteer = await invitedVolunteer();
  await deactivate(volunteer.personId);
  const { revision } = await accountOfPerson(volunteer.personId);
  const answer = await rpc(admin, "vitally_reactivate_account", changeArgs(volunteer.personId, revision));
  assert.equal(answer.status, "invited");
  const target = { volunteerId: volunteer.personId };
  await refusedWith(admin, "vitally_record_account", resendArgs(target), VALIDATION, "RESEND_TOO_SOON");
  await ageInvitation(volunteer.userId);
  await rpc(admin, "vitally_record_account", resendArgs(target));
});
```

Then `"two resends at the same moment: one is accepted"`, for one volunteer aged with `ageInvitation`:

1. Open a connection with `openDatabase({ kind: "test" })`, `begin`, read `pg_backend_pid()`, and take `pg_advisory_xact_lock(hashtextextended(workspaceId::text,0))`.
2. Start two `admin.rpc("vitally_record_account", resendArgs(target))` calls without awaiting them. Chain `.then((answer) => answer)` on each, because a Supabase call is sent only when `.then` is called.
3. Poll, for at most ten seconds, until **two** waiters are blocked by that pid. Follow `seenWaiting` in `tests/database-remove-from-roster.mjs`, with `count(*)` and `$2 = any(pg_blocking_pids(pid))`, so another test file's waiter is never counted.
4. Commit, await both answers, and assert:

```js
assert.equal(answers.filter((answer) => answer.error === null).length, 1, "one accepted");
const refusal = answers.find((answer) => answer.error).error;
assert.equal(refusal.code, VALIDATION);
assert.equal(refusal.details, "RESEND_TOO_SOON");
assert.equal((await accountOf(f, volunteer.userId)).revision, before.revision + 1);
```

Roll back if step 3 or 4 throws, and always close the connection in a `finally`.

- [ ] **Step 3: Write the failing Edge Function tests**

In `tests/database-accounts-function.mjs`, add `ageInvitation(email)`, which sets `invited_at=now()-interval '61 seconds'` for that email's account in `f.workspaceId`.

In "invite then resend sends a second invitation", replace the comment about there being no cooldown, and before the existing resend add:

```js
const early = await call(f.siteCoordinator, { op: "resend", email });
assert.equal(early.status, 400, JSON.stringify(early.body));
assert.deepEqual(early.body, { code: "VALIDATION", reason: "RESEND_TOO_SOON" });
assert.equal(await invitationCount(mailUrl, email), 1, "a refused resend sends nothing");
await ageInvitation(email);
```

Add a subtest:

```js
await t.test("two resends at the same moment send one email", async () => {
  const email = newEmail();
  const invited = await call(f.siteCoordinator, { op: "invite", actionId: randomUUID(), email });
  assert.equal(invited.body.emailSent, true, JSON.stringify(invited.body));
  await ageInvitation(email);
  const answers = await Promise.all([1, 2].map(() => call(f.siteCoordinator, { op: "resend", email })));
  assert.deepEqual(answers.map((answer) => answer.status).sort(), [200, 400], JSON.stringify(answers));
  assert.equal(answers.find((answer) => answer.status === 200).body.emailSent, true);
  assert.equal(answers.find((answer) => answer.status === 400).body.reason, "RESEND_TOO_SOON");
  // Both answers are in, and the function answers only after its send.
  assert.equal(await invitationCount(mailUrl, email), 2, "the invitation and one resend");
});
```

- [ ] **Step 4: Age the invitation in the existing tests**

Call `ageInvitation(<userId>)` before the first Resend in each of these. No assertion is removed or loosened:
- "resend is refused unless invited": the volunteer and the client, before their `prepare("resend", …)` calls;
- the failed-sweep test near line 1323: the volunteer it resends;
- "resend starts the seven days again": the volunteer, before `before` is read.

- [ ] **Step 5: Commit, push and confirm the failures**

```bash
git add tests && git commit -m "Tests: Resend waits 60 seconds after the last invitation (#230)"
git push -u origin limit-invitation-resends
gh workflow run database-quick.yml --ref limit-invitation-resends -f files="tests/database-accounts.mjs tests/database-accounts-function.mjs"
```

Expected: these fail because the Resend is accepted: "a resend within 60 seconds…", "Reactivate does not skip the gap", "two resends at the same moment: one is accepted", "invite then resend…" and "two resends at the same moment send one email". "An invited account with no invitation time…" passes already. Everything else passes.

- [ ] **Step 6: Write the migration**

A header comment in the style of 067: what changes, why the check is safe under the workspace lock, why the comparison also refuses a negative age, and that a failed send keeps the gap. Then `create or replace function vitally_private.account_check(p_workspace_id uuid,p_op text,p_target jsonb)`, copied exactly from `047_accounts.sql:374-478` with its `revoke` line. The only change goes in the `resend` branch, right after the `INVALID_TRANSITION` check:

```sql
  if v_account.invited_at>now()-interval '60 seconds' then -- 073
   raise sqlstate 'VT007' using message='VALIDATION',detail='RESEND_TOO_SOON'; -- 073
  end if; -- 073
```

Compare the function with 047's using `diff`: only `create or replace` and the three marked lines may differ.

- [ ] **Step 7: Commit, push and run again**

```bash
git add supabase/migrations && git commit -m "Migration 073: refuse a Resend within 60 seconds of the last invitation (#230)"
git push
gh workflow run database-quick.yml --ref limit-invitation-resends -f files="tests/database-accounts.mjs tests/database-accounts-function.mjs tests/database-catalog.mjs"
```

Expected: all pass.

---

### Task 2: The staff message

**Files:**
- Modify: `src/volunteer-roster.mjs` (`ACCOUNT_MESSAGES`, near line 385)
- Test: `tests/volunteer-roster.test.mjs` (near line 290), `tests/controller.test.mjs` (near lines 8867 and 9255), `tests/accounts-function.test.mjs` (near line 204), `tests/auth-browser.mjs` (near lines 672 and 839)

**Interfaces:**
- Consumes: the reason `RESEND_TOO_SOON` from Task 1.
- Produces: `accountMessage("RESEND_TOO_SOON")`. The controller needs no change: the drawer and the panel both already show `accountMessage(error.cause.details)`.

- [ ] **Step 1: Write the failing tests**

```js
// volunteer-roster.test.mjs, in "accountMessage maps each reason"
assert.equal(accountMessage("RESEND_TOO_SOON"), "Wait a minute between invitations to the same person. Try again shortly.");
```

```js
// controller.test.mjs
const TOO_SOON = "Wait a minute between invitations to the same person. Try again shortly.";
test("a resend too soon is said in the drawer", async () => {
  const store = rosterStore();
  const { controller } = await accountDrawer(store);
  store.failAccount = accountRefusal("VALIDATION", "VALIDATION", "RESEND_TOO_SOON");
  assert.equal(await controller.resendAccount(), false);
  const state = controller.getState();
  assert.deepEqual(state.volunteerAccountNotice, { kind: "error", text: TOO_SOON });
  assert.equal(state.dialog, "volunteer");
  assert.equal(state.error, null);
  assert.equal(state.busy, false);
  controller.stop();
});

test("a client's resend too soon is said in the panel", async () => {
  const store = inviteStore();
  const { controller } = build({ store, newActionId: () => "action-1" });
  await controller.start();
  store.failInvite = accountRefusal("VALIDATION", "VALIDATION", "RESEND_TOO_SOON");
  assert.equal(await controller.resendClient("ana@example.org"), false);
  assert.deepEqual(controller.getState().inviteNotice, { kind: "error", text: TOO_SOON });
  assert.equal(controller.getState().error, null);
  controller.stop();
});
```

- [ ] **Step 2: Run them**

Run: `timeout 300 node --test tests/volunteer-roster.test.mjs tests/controller.test.mjs`
Expected: the three new assertions fail, everything else passes.

- [ ] **Step 3: Add `RESEND_TOO_SOON` to `ACCOUNT_MESSAGES`** with the exact copy, then run Step 2 again. Expected: PASS.

- [ ] **Step 4: Pin the unchanged Edge Function**

These pass at once, because the function needs no change. They keep it that way.

```js
// accounts-function.test.mjs
test("a resend too soon passes its reason on and sends no email", async () => {
  const error = { code: "VT007", message: "VALIDATION", details: "RESEND_TOO_SOON" };
  for (const refusedBy of ["prepare", "record"]) {
    const { deps, calls } = fakes({ [refusedBy]: { data: null, error } });
    const response = await handleAccountRequest(post({ op: "resend", volunteerId: VOLUNTEER }), deps);
    assert.equal(response.status, 400, refusedBy);
    assert.deepEqual(await response.json(), { code: "VALIDATION", reason: "RESEND_TOO_SOON" }, refusedBy);
    assert.ok(!names(calls).includes("sendInvitation"), refusedBy);
  }
});
```

- [ ] **Step 5: Show the message in a real browser**

In `tests/auth-browser.mjs`, with `TOO_SOON` as a constant holding the exact copy, and `invitationCount` imported from `mail-catcher.mjs`:

- **The office panel**, in "an admin invites a client who signs in with a requested code", right after the row shows "Invited" and before the mail is read:

```js
await row.locator('[data-action="client-resend"]').click();
await panel.getByText(TOO_SOON, { exact: true }).waitFor();
```

  Then, right after `assertInvitation(...)`: `assert.equal(await invitationCount(mailUrl, email), 1, "a refused Resend sends nothing");`

- **The drawer**, in "an admin creates a volunteer's account…", for `otherEmail`, right after its status shows "Invited" and its user is added to `created`, before Cancel invitation:

```js
await admin.page.locator('[data-action="account-resend"]').click();
await admin.page.getByText(TOO_SOON, { exact: true }).waitFor();
```

This file can't run locally. Check it with `node --check tests/auth-browser.mjs`; CI's `sign-in` job runs it in Task 3.

- [ ] **Step 6: Run `timeout 600 npm test`** (expected: PASS) and commit

```bash
git add src tests && git commit -m "Staff message when Resend comes within a minute (#230)"
```

---

### Task 3: Documents and final checks

**Files:**
- Modify: `docs/developer/database.md`, `docs/developer/backend.md`, `docs/setup.md`, `docs/demo-script.md`

- [ ] **Step 1: Update the documents**

- `database.md`, migrations table: a row for `073_limit_invitation_resends.sql` after 072's (hand-written, #230, what `account_check` now refuses, nothing else changes).
- `database.md`, "Current definition" table: a row giving `vitally_private.account_check` as 073's (was 047's).
- `backend.md`, after "An invitation lasts seven days (Resend starts them again)…": Resend is refused with `RESEND_TOO_SOON` within 60 seconds of the last invitation, a failed send included; the check is in the database, under the workspace lock.
- `setup.md`, "Shared quota": the 60-second gap per account, that it doesn't cap the daily total, and that 073 needs no redeploy of the `accounts` function.
- `demo-script.md`, step 3 (Invite a client): Resend within a minute of the last invitation says "Wait a minute between invitations to the same person. Try again shortly."

- [ ] **Step 2: Check the number and the function**

```bash
git fetch origin && git ls-tree --name-only origin/main supabase/migrations/ | tail -3
gh pr list --state open --json number,files --jq '.[] | select(any(.files[]; .path | startswith("supabase/migrations/"))) | .number'
git diff --stat origin/main...HEAD -- supabase/functions
```

Expected: 072 is still the newest on `main`, no open PR adds a 073, and the last command prints nothing. If 073 is taken, rename the file and update its marks, header and the two `database.md` rows. Repeat this check just before the PR opens.

- [ ] **Step 3: Run the local checks**

```bash
timeout 600 npm test
timeout 120 npx openspec validate --all
timeout 120 npm run build:hant -- --check
```

Expected: all pass.

- [ ] **Step 4: Commit, push and run full CI**

```bash
git add docs && git commit -m "Docs: the 60-second gap on Resend (#230)"
git push
gh workflow run ci.yml --ref limit-invitation-resends
```

Expected: `checks`, `database`, `sign-in` and both `story` legs pass on the final commit. The run stands in for the local database, sign-in and story runs, and is linked in `verify.md`. The migration changes no existing rows, so the extra run on an existing stack is not needed.
