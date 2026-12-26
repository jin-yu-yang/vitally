## MODIFIED Requirements

### Requirement: An approval with a questionnaire settles the review-contact step
An approval that carries a reviewer questionnaire SHALL NOT leave the review's client-contact step pending, so no one else is asked to contact the client:
- on "yes" to going over the return, the step SHALL be completed with outcome reached;
- on "no", it SHALL be completed with no outcome, and the office follow-up takes the contact over.

In both cases the step SHALL carry the approval time.

`RECORD_REVIEW_CONTACT` SHALL remain. It SHALL be refused with `INVALID_TRANSITION` on such an approval, and SHALL keep working on an approval from before this change whose step is still pending. "Your next step" SHALL offer no "Record this conversation" form after a questionnaire approval.

An approval answered "yes" SHALL meet Mark ready to e-file's wait for the reviewer's conversation (capability `case-lifecycle`) at once.

After a Return to signing, the client's second signing does not repeat the conversation (capability `case-lifecycle`, "A rejected case returns to signing"), and "Your next step" SHALL place the latest approval's conversation at the first signing:
- on "yes", it SHALL read "At the first signing, the reviewer went over the return with the client on <date>. It isn't gone over again.", with the questionnaire's date;
- on "no", it SHALL read "At the first signing, going over the return with the client was passed to the office. It isn't gone over again.", and SHALL NOT say that the office will go over the return.

The go-over follow-up SHALL NOT be raised again. An approval without a questionnaire SHALL keep its existing line. The Case details' review's "Client conversation" row SHALL keep describing each attempt as before.

#### Scenario: Yes completes the step
- **WHEN** the reviewer approves with "yes" and a date
- **THEN** the review's contact step is completed with outcome reached, and "Your next step" says the reviewer went over the return with the client on that date

#### Scenario: Yes lets the admin mark ready to e-file
- **WHEN** the reviewer approves with "yes", and an admin opens the case at Ready to exit
- **THEN** the admin is offered Mark ready to e-file…, its Follow-ups row reads "Waiting for the client to sign.", and the database accepts the confirmed move

#### Scenario: No hands the step to the office
- **WHEN** the reviewer approves with "no"
- **THEN** the review's contact step is completed with no outcome, the case has an open office follow-up, and "Your next step" says the office will go over the return with the client, and Mark ready to e-file waits for that follow-up (capability `case-lifecycle`)

#### Scenario: After a Return to signing, a "yes" approval is placed at the first signing
- **WHEN** a case whose latest approval was answered "yes" with a date is returned to signing
- **THEN** "Your next step" reads "At the first signing, the reviewer went over the return with the client on <that date>. It isn't gone over again."

#### Scenario: After a Return to signing, a "no" approval names no coming go-over
- **WHEN** a case whose latest approval was answered "no" is returned to signing
- **THEN** "Your next step" reads "At the first signing, going over the return with the client was passed to the office. It isn't gone over again.", does not say "The office will go over the return with the client.", and the case has no new go-over follow-up

#### Scenario: The review history is unchanged after a Return to signing
- **WHEN** a staff member opens a case that was returned to signing
- **THEN** the Case details' review's "Client conversation" row for the approved attempt reads as it did before the Return to signing

#### Scenario: Recording a conversation after a questionnaire approval is refused
- **WHEN** the reviewer sends `RECORD_REVIEW_CONTACT` on a case approved with a questionnaire
- **THEN** the database refuses it with `INVALID_TRANSITION`

#### Scenario: A legacy pending approval can still be recorded
- **WHEN** a review approved before this change still has its contact step pending, and its reviewer records a reached conversation
- **THEN** the step is completed as today, and Mark ready to e-file is then offered

### Requirement: Staff see the answers on the case page, and clients never do
Every staff member who can open a case SHALL see, in its Case details' review, the preparer answers for each preparation version and the reviewer answers for each approved attempt. A version or attempt with no stored questionnaire SHALL read "No questionnaire was recorded for this version."

While a case is at Review in progress (`reviewing`) and its current version is not its first, "Your next step" SHALL show the reviewer the previous preparer answers next to the current ones, and SHALL mark each answer that changed.

A client session SHALL be able to read neither questionnaire table: row-level security SHALL return no rows to an applicant, and the client adapter SHALL never request them. The client SHALL learn only how and when they will sign (capability `case-lifecycle`), never an answer, amount or payment method.

#### Scenario: The office sees a reviewer's answers
- **WHEN** an office persona opens an approved case
- **THEN** the review panel shows the completed date, PA forgiveness, going over, the signing method and appointment, the Exit Form groups and the remarks

#### Scenario: The reviewer compares two submissions
- **WHEN** the reviewer opens a resubmitted case at Review in progress whose confirmation method changed from phone to in person
- **THEN** "Your next step" shows both versions' answers side by side, with the method marked as changed

#### Scenario: A client session reads nothing
- **WHEN** a signed-in applicant selects from `preparer_questionnaires` and `reviewer_questionnaires` for their own case
- **THEN** both queries return no rows

#### Scenario: A case reviewed before this change
- **WHEN** staff open a case whose review was approved before the questionnaires existed
- **THEN** that attempt reads "No questionnaire was recorded for this version."

### Requirement: An approved review offers the Exit Form
ViTally SHALL offer "Download Exit Form" for an approved review that has a reviewer questionnaire. On a volunteer's case page, each such review in the Case details' review SHALL have the button, whether or not that volunteer is on the case. On the office's case page, which has no Case details' review, the Overview SHALL have an Exit Form panel with the button for the latest approved review. If the latest approved review has no questionnaire, there SHALL be no panel: ViTally SHALL NOT fall back to an earlier approved review. Neither SHALL appear for a review with no questionnaire, or before there is an approved review. The office's panel SHALL stay on the case at later stages. What the form prints after a Return to signing is set by "The Exit Form after a Return to signing prints only what ViTally holds".

#### Scenario: A volunteer sees the button on the approved review
- **WHEN** a volunteer opens a case with an approved review that has a reviewer questionnaire
- **THEN** that review in the Case details' review has "Download Exit Form"

#### Scenario: A volunteer not on the case sees the button
- **WHEN** a volunteer who is neither the case's preparer nor its reviewer opens that case
- **THEN** the approved review has "Download Exit Form"

#### Scenario: A review with no questionnaire offers nothing
- **WHEN** a case's approved review has no reviewer questionnaire
- **THEN** neither a volunteer's case page nor the office's has "Download Exit Form"

#### Scenario: The office uses the latest approval
- **WHEN** an office persona opens a case with two approved reviews that each have a questionnaire
- **THEN** the Exit Form panel has one button, and it is for the later review

#### Scenario: No fallback to an earlier approval
- **WHEN** an office persona opens a case whose latest approved review has no questionnaire and an earlier approved review has one
- **THEN** the Overview has no Exit Form panel

#### Scenario: The office's panel stays after filing
- **WHEN** an office persona opens an e-filed case whose approved review has a questionnaire
- **THEN** the Overview still has the Exit Form panel

#### Scenario: The office sees no panel before approval
- **WHEN** an office persona opens a case with no approved review
- **THEN** the Overview has no Exit Form panel
