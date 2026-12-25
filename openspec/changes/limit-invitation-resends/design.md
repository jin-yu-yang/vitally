## Context

A Resend request goes through the `accounts` Edge Function (`supabase/functions/accounts/handler.mjs`):

1. `vitally_prepare_account` checks the request and writes nothing.
2. `vitally_record_account` checks again, then sets `invited_at=now()` and `expires_at=now()+7 days` and raises the revision.
3. The function reads the pause state and sends the email.

The function returns on a refusal from step 1 or 2, before step 3. Both RPCs (065) take the workspace advisory lock through `require_membership_under_workspace_lock` before anything else, and both call `vitally_private.account_check` (047, not re-created since), which holds every refusal rule.

`invited_at` is written in two places only, both in `vitally_record_account`: the insert for Create account and Invite, and the update for Resend.

The decisions and the approaches compared are in `brainstorm.md`.

## Goals / Non-Goals

**Goals:**
- At most one Resend per account in any 60 seconds, counted from the last Create account, Invite or Resend.
- The refusal comes before any email, and holds for simultaneous presses.
- A failed send delays the next Resend by at most 60 seconds.
- Staff see what to do.

**Non-Goals:**
- A button countdown, a daily limit, or a limit across accounts.
- A gap after Cancel followed by a new invitation (see Risks).
- Any change to the Edge Function, or to sign-in codes, which Auth already limits.

## Decisions

### D1: The check goes in `account_check`
- **Choice:** in the `resend` branch, after the `INVALID_TRANSITION` check, refuse when `v_account.invited_at > now() - interval '60 seconds'`.
- **Why:** both RPCs call it, so one edit refuses early in `prepare` and again under the lock in `record`. An account that is not `invited` still answers `INVALID_TRANSITION` or `NOT_FOUND`, as today.
- **Alternatives:** in `vitally_record_account` alone (a longer function to re-create); in the Edge Function (not safe for two presses, needs a redeploy).
- **Boundaries:** exactly 60 seconds is allowed. A null `invited_at` is allowed, since the comparison is null.

### D2: Two presses at once are settled by the workspace lock
- **Choice:** no new lock. The first `record` commits its `invited_at` before the second gets the lock. The functions are volatile and run at read committed, so the second's query sees that commit and is refused.
- **`now()` is the transaction's start**, so the second press can have started before the first one's `invited_at`. The age is then negative, and the check still refuses. This is why it compares with `>` and doesn't test for an age between 0 and 60.
- A transaction that waited for the lock records its start time, so the gap can be shorter by the length of that wait. Accepted.

### D3: The refusal is `VT007` `VALIDATION` with detail `RESEND_TOO_SOON`
- **Why:** this is how the account refusals with their own sentence already work (`ALREADY_INVITED`, `EMAIL_IN_USE`). `refusal()` in the handler answers 400 `{code, reason}`, the store maps it back, and both the drawer and the panel look the reason up with `accountMessage`. **The deployed function needs no change.**
- **Alternative:** a new SQLSTATE. It would need `contracts.mjs`, the handler's copy of the map and a redeploy, and would read `SERVER_ERROR` until then.

### D4: A failed send keeps the gap
- **Choice:** nothing resets `invited_at` when the email fails.
- **Why the account isn't stuck:** it stays `invited`, only `invited_at` counts, and a refusal rolls back, so waiting 60 seconds after the failed attempt is always enough. The same holds if the function stops between the record and the send.
- **Alternative:** clear `invited_at` on failure. A timeout may be an email that was delivered, so this could send twice. It also needs a new RPC and a redeploy, and contradicts "It SHALL change nothing in the database" in the canonical spec.

### D5: The message
- "Wait a minute between invitations to the same person. Try again shortly."
- It is true after a successful and a failed send. The existing "The invitation email wasn't sent. Use Resend later." stays as it is.

### D6: The migration
- Hand-written, `073_limit_invitation_resends.sql`. `account_check` is copied from 047 with only the new lines marked `-- 073`, as 065 and 067 do. Same signature, same revoke.
- Before the PR opens, check `origin/main` and the open PRs. If 073 is taken, rename the file and update its `-- 073` marks and the docs.

## Risks / Trade-offs

- **[Trade-off]** After a failed send, staff wait up to a minute → accepted; "Use Resend later" already says so.
- **[Trade-off]** Resend straight after Create account or Invite is refused → intended: that email was sent moments ago.
- **[Risk]** Cancel then Create account or Invite again sends another email at once, because Cancel deletes the account row → accepted: it needs several deliberate steps. Closing it would need a record that outlives the account.
- **[Risk]** The daily quota can still run out through many different accounts → out of scope, #215.
- **[Risk]** If the answer to a Resend is lost, pressing again within the minute says to wait, though the first may have worked → safe: today it would send a second email.

## Migration Plan

Merge day, none of it part of this change's work:

1. **Confirm that the `accounts` function was redeployed for 072.** The team's notes say 072 was applied to hosted on 2026-12-22, but don't confirm the deploy. If in doubt, redeploy it as 072's release steps in `docs/setup.md` say.
2. Apply this change's migration to the hosted database.
3. **This change itself needs no redeploy.** Either order with the merge is safe. Migration first: an open old page shows its general error instead of the new sentence. Merge first: nothing is limited until the migration is applied.

**Rollback:** a later migration re-creates `account_check` from 047. No data to undo.

**Acceptance:**
- the database tests for the gap, the simultaneous presses and the failed send pass;
- the function test shows one email for two simultaneous Resends;
- both screens show the message, in unit tests and in a real browser (the sign-in suite);
- a full CI run on the final commit is green;
- `git diff origin/main -- supabase/functions` is empty.

## Open Questions

None. Hailey confirmed P1 to P5 in review (`brainstorm.md`).
