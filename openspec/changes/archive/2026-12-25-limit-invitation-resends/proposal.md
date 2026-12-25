## Why

Since #227 the `accounts` Edge Function sends invitations straight to Resend, the email provider, and nothing limits the Resend button (#230). Each press sends another email. Invitations and sign-in codes share one provider account, 100 emails a day on the free tier. If repeated presses use it up, nobody can receive a sign-in code until the next day. Supabase Auth used to enforce one email per address every 60 seconds, so this restores a limit that was lost. It is wanted before the pilot.

## What Changes

**Resend within 60 seconds**
- From: every Resend for an `invited` account is accepted and sends an email.
- To: the database refuses it with `VALIDATION`, reason `RESEND_TOO_SOON`, while the account's last invitation is less than 60 seconds old. No email is sent and nothing changes. Create account, Invite and Resend all count as an invitation.
- Reason: protects the shared email quota.
- Impact: non-breaking. Tests that resend straight after inviting must first age the invitation.

**The staff message**
- To: the Roster drawer and the office panel say "Wait a minute between invitations to the same person. Try again shortly."

**Two presses at once:** only one is accepted and sends.

**A failed send:** starts the gap like any other. The account stays `invited`, and Resend works again after 60 seconds.

**Out of scope:**
- **Cancel, then invite again.** This still sends a second email at once, because Cancel deletes the account and its invitation time with it. It takes several confirmed steps, so it is left as it is.
- A countdown or a disabled button: Resend stays enabled.
- A daily or per-workspace limit, and the provider plan (#215).

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `sign-in-accounts`: Resend is refused within 60 seconds of the account's last invitation, with a staff message.

## Impact

- **Database:** one migration, `073_limit_invitation_resends.sql` (or the next free number when the PR opens). It re-creates `vitally_private.account_check` with one added check. No table, grant, row-level security, realtime or RPC signature change, and no existing row changes.
- **Edge Function:** no code change and **no redeploy**. The function already returns before sending when the database refuses, and already passes the reason on.
- **Browser:** one entry in `ACCOUNT_MESSAGES` (`src/volunteer-roster.mjs`). Staff text, English only.
- **Tests:** `database-accounts`, `database-accounts-function`, `accounts-function`, `volunteer-roster`, `controller`, `auth-browser` (the message in a real browser), and the mail-catcher helper.
- **Docs:** `docs/developer/database.md`, `docs/developer/backend.md`, `docs/setup.md`, `docs/demo-script.md`.
- **Hosted:** the migration has to be applied there for the limit to work. That is not part of this change's work.
