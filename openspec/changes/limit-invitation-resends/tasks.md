## 1. The database refuses a Resend that comes too soon (plan.md Task 1)

- [ ] 1.1 Add the ageing helper to `tests/database-accounts.mjs` and the invitation counter to `tests/support/mail-catcher.mjs`
- [ ] 1.2 Write the failing database tests: too soon, after a minute, unchanged row, failed send, two presses at once, Reactivate, null `invited_at`
- [ ] 1.3 Write the failing Edge Function database test: two simultaneous Resends send one email
- [ ] 1.4 Age the invitation in the existing tests that resend straight after inviting
- [ ] 1.5 Push and run `database-quick.yml` on the two files; confirm that only the new tests fail
- [ ] 1.6 Write `supabase/migrations/073_limit_invitation_resends.sql`
- [ ] 1.7 Run `database-quick.yml` until green, and commit

## 2. The staff message (plan.md Task 2)

- [ ] 2.1 Write the failing unit tests for the sentence, in the drawer and in the office panel
- [ ] 2.2 Add `RESEND_TOO_SOON` to `ACCOUNT_MESSAGES`
- [ ] 2.3 Add handler tests: both refusals pass the reason on and send no email, with no change to the function
- [ ] 2.4 In `tests/auth-browser.mjs`, press Resend straight after an invitation in the office panel and in the drawer, and check the message
- [ ] 2.5 Run `npm test`, and commit

## 3. Documents and final checks (plan.md Task 3)

- [ ] 3.1 Update `database.md`, `backend.md`, `setup.md` and `demo-script.md`
- [ ] 3.2 Confirm that the migration number is still free and that `supabase/functions` is unchanged
- [ ] 3.3 Run the local checks, push, and get a green full CI run on the final commit
