## ADDED Requirements

### Requirement: Resend waits 60 seconds after the last invitation
The database SHALL refuse a Resend with `VALIDATION`, giving `RESEND_TOO_SOON` as the error detail, while the `invited` account's last invitation is less than 60 seconds old. Create account, Invite and an accepted Resend SHALL each count as an invitation, from the time it is recorded, whether or not its email could be sent.

The refusal SHALL come before any email is sent, and SHALL change nothing, so a refused press never makes the wait longer. When several Resends for one account arrive at the same moment, the database SHALL accept only one, and only that one SHALL send an email.

The drawer for a volunteer, and the office panel for a client, SHALL say "Wait a minute between invitations to the same person. Try again shortly."

#### Scenario: Resend too soon
- **WHEN** an admin presses Resend for an invited volunteer whose last invitation was recorded 30 seconds ago
- **THEN** it is refused with `VALIDATION` and `RESEND_TOO_SOON`, no email is sent, the account's expiry and revision are unchanged, and the drawer says "Wait a minute between invitations to the same person. Try again shortly."

#### Scenario: Resend for a client straight after Invite
- **WHEN** an admin invites a client and presses Resend in the office panel a few seconds later
- **THEN** it is refused with `RESEND_TOO_SOON`, no second email is sent, and the panel says "Wait a minute between invitations to the same person. Try again shortly."

#### Scenario: Resend after a minute
- **WHEN** an admin presses Resend more than 60 seconds after the account's last invitation
- **THEN** the invitation is sent again and its seven days restart

#### Scenario: Two presses at the same moment
- **WHEN** two Resends for the same account, whose last invitation is more than 60 seconds old, arrive at the same moment
- **THEN** one is accepted and sends one email, and the other is refused with `RESEND_TOO_SOON` and sends none

#### Scenario: The email could not be sent
- **WHEN** a Resend is recorded but its email can't be sent, and the admin presses Resend again more than 60 seconds later
- **THEN** the account is still `invited`, and the second Resend is accepted

#### Scenario: Pressing during the wait
- **WHEN** an admin presses Resend 30 seconds after the last invitation, is refused, and presses again more than 60 seconds after that same invitation
- **THEN** the second press is accepted

## MODIFIED Requirements

### Requirement: Resend sends the invitation again to an invited account
While an account is `invited`, the drawer for a volunteer, and the office panel for a client, SHALL offer Resend. Resend SHALL send the invitation email to the account's address again through the same Edge Function, and SHALL start the invitation's seven days again, increasing the account revision. It SHALL change nothing else. The window SHALL say "Invitation sent", or "The invitation email wasn't sent. Use Resend later." when it cannot be sent. Resend SHALL be refused with `INVALID_TRANSITION` for an account that is not `invited`, including a volunteer's cancelled because it expired; a client named by an email that no longer has an account SHALL be refused with `NOT_FOUND`. Resend SHALL also be refused within 60 seconds of the account's last invitation (requirement "Resend waits 60 seconds after the last invitation"). Within its seven days, an invited person SHALL be able to request a code from the sign-in screen.

A Reactivate that gives `invited` SHALL say "Account reactivated. Use Resend to send the invitation."

#### Scenario: Resend
- **WHEN** an admin presses Resend for an invited volunteer whose invitation has one day left
- **THEN** a new invitation email reaches the volunteer, showing the new expiry, the account is still `invited`, it now expires seven days from the resend, and the drawer says "Invitation sent"

#### Scenario: Resend for an active account
- **WHEN** a Resend request names an `active` account
- **THEN** it is refused with `INVALID_TRANSITION`, and no email is sent

#### Scenario: Signing in without the email
- **WHEN** an invited volunteer who never opened the invitation asks for a code on the sign-in screen
- **THEN** a code is sent, and they can sign in
