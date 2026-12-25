# Brainstorm: limit-invitation-resends (#230)

The rule came from Hailey with the request to propose, so it is not reopened here. The request also listed four things to check. This file records the decisions given, what the code shows for the four checks, the approaches compared, and the calls the proposer made. Those calls are marked, for Hailey's review.

## Background

Until #227, invitations went through Supabase Auth, which allows one email per address every 60 seconds. They now go from the `accounts` Edge Function straight to Resend (the email provider), and nothing limits the Resend button. Each press sends an email and restarts the seven days. Invitations and sign-in codes share one provider account: 100 emails a day on the free tier. If repeated presses use it up, nobody can receive a sign-in code until the next day.

## Given (Hailey)

- **G1.** The database refuses Resend if that account's last invitation was sent less than 60 seconds ago.
- **G2.** Staff see a message to try again shortly.
- **G3.** The migration takes the next free number when the PR opens. The latest on `main` is 072.
- **G4.** No Docker and no local stack: database tests run through `database-quick.yml`. No merge and no deploy.

## The four checks

1. **Where `invited_at` is updated, and whether the refusal comes before the email.**
   - Two places write it, both in `vitally_record_account` (latest definition in 065): Create account / Invite insert the row with `now()`, and Resend sets it to `now()`. Reactivate, Cancel and sign-in don't write it.
   - The function's order for a Resend is `vitally_prepare_account`, `vitally_record_account`, then the email (`handler.mjs:96-156`). A refusal from either call returns at once (`handler.mjs:97`, `:136`), so it always comes before the email.
   - So `invited_at` is the time the send was *recorded*, moments before the email goes out. It is not proof that the email went.
2. **Two presses at the same moment.** Both calls take the workspace advisory lock first (065) and hold it to the end of their transaction. Both presses can pass `prepare`, which writes nothing. The two `record` calls then run one after the other, and the second reads the `invited_at` the first committed. The check must therefore run in `record`. A check only in `prepare` would let both through.
3. **A failed send.** The record is committed before the send, so a failed send still starts the gap. The account stays `invited`, and Resend works again 60 seconds after the failed attempt. A refusal raises an error and rolls back, so pressing during the gap never extends it.
4. **The Edge Function.** No redeploy, provided the refusal uses the existing shape: `VT007` with a reason in the error detail. `handler.mjs` has passed that reason through since the function was first added (#197). A new SQLSTATE would reach the browser as `SERVER_ERROR` until the function was redeployed.

## Approaches considered

| Approach | Trade-off | Outcome |
|---|---|---|
| **A. Check in `vitally_private.account_check`**, which both RPCs call | One small function re-created. It refuses early in `prepare` and safely in `record`. | **Chosen** |
| B. Check in `vitally_record_account` only | Also correct, but re-creates a longer function, and splits Resend's refusals over two places. | Rejected |
| C. Check in the Edge Function | Not safe for two presses without a shared store, and needs a redeploy. #230 names the database as the natural place. | Rejected |
| D. Disable the button for 60 seconds in the browser | A second window or admin gets round it. Could be added later on top of A. | Rejected |

For a failed send:

| Approach | Trade-off | Outcome |
|---|---|---|
| **Keep the gap** | After a failure, staff wait up to a minute. No new write path. | **Chosen** |
| Clear `invited_at` when the send fails | Needs a new RPC and a redeploy. A timeout can also be an email that did go out, so clearing would allow a second one. It breaks the spec line that a failed send "SHALL change nothing in the database". | Rejected |

## Calls made by the proposer, for review

- **P1.** Create account and Invite start the gap too, because they set `invited_at` and send an invitation.
- **P2.** The reason code is `RESEND_TOO_SOON`.
- **P3.** The message is "Wait a minute between invitations to the same person. Try again shortly." It doesn't say an email was sent, because after a failed send that would be false.
- **P4.** Out of scope: Cancel followed by a new Create account or Invite. Cancel deletes the account row, so the new account has no earlier invitation. It takes several deliberate steps with a confirmation at each end.
- **P5.** The Resend button stays enabled, with no countdown.

## Review (Hailey, 2026-12-25)

The plan is approved, P1 to P5 included. Cancel followed by a new invitation stays out of scope and is noted in the proposal. Added in the review:

1. The refusal must use an existing code whose reason `handler.mjs` passes on (`VALIDATION` or `INVALID_TRANSITION`), because a new SQLSTATE would need a redeploy. The design already does this: `VALIDATION` with `RESEND_TOO_SOON`.
2. A test must show that the browser displays the message. The sign-in suite now presses Resend in a real browser, on both screens, through the real function and database.
3. The team's notes say 072 was applied to hosted on 2026-12-22. They don't confirm the `accounts` deploy that goes with it, so that check is on the merge-day list.
4. Merge `main` (53ddfad, #327) before the PR.
