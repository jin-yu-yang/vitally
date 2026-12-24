# review-and-corrections Specification

## Purpose
What a return's hand-offs between preparer and reviewer record. A preparer answers a short questionnaire when sending a return to review and again on resubmit after corrections. A reviewer answers one when approving, including the Exit Form's Federal, State and Local results. It covers what each questionnaire asks and the database's validation, who may answer, one record per submission, the prefills (previous submission, contact log, signing default from the intake's service), the review-contact step an approval settles, and who can read the answers: staff on the case page, never the client. It also covers the Exit Form PDF that staff make from an approved review's questionnaire: where it is offered, what it shows, how staff see beforehand what its Remarks will print, and what is left blank when a font can't be downloaded.

## Requirements

### Requirement: Sending a return to review requires the preparer questionnaire
`SUBMIT_REVIEW` and `RESUBMIT_REVIEW` SHALL each carry a preparer questionnaire. The database SHALL refuse the action with `VALIDATION` unless all four answers are valid, and a refused action SHALL change nothing: no stage move, no new preparation version, no stored answer, no history line. The answers are:
1. who confirmed the intake information with the preparer: `client`, `spouse` or `other`. `other` SHALL require a name of 1 to 120 characters, and the name SHALL be absent otherwise. How they confirmed it: `phone`, `in_person`, `text`, `email` or `video`;
2. "I have completed the shaded parts of the 13614-C", which SHALL be true;
3. "Filing – PA State return: State Forgiveness set to Y", which SHALL be true on every case;
4. the date the return was marked ready to review in TaxSlayer (TSO), a calendar date with no time.

The form SHALL sit inline in "Your next step", never in a dialog, and SHALL fill in today's date for answer 4. `RESUBMIT_REVIEW` SHALL still require its `resolution` text. A payload with any key outside these SHALL be refused.

#### Scenario: A complete questionnaire sends the return to review
- **WHEN** the case's preparer, on a case at Filing in progress (preparing), answers client / phone, ticks both confirmations, keeps today's date and records that preparation is complete
- **THEN** the case moves to Pending review (`review_ready`) at the next preparation version, and the answers are stored for that version

#### Scenario: An unticked State Forgiveness confirmation is refused
- **WHEN** the preparer sends `SUBMIT_REVIEW` with `stateForgivenessSet` false
- **THEN** the database refuses it with `VALIDATION`, and the case's stage, revision and preparation version are unchanged

#### Scenario: Other needs a name
- **WHEN** the preparer answers `other` for who confirmed the intake and gives no name
- **THEN** the database refuses the action with `VALIDATION`

#### Scenario: The old empty payload is refused
- **WHEN** a browser sends `SUBMIT_REVIEW` with an empty payload
- **THEN** the database refuses it with `VALIDATION`

#### Scenario: The date defaults to today
- **WHEN** the preparer opens "Your next step" on a case at Filing in progress (preparing)
- **THEN** the preparer form is shown inline, and its TaxSlayer date input holds the browser's current local date

### Requirement: TaxSlayer dates fall within the case's season
Each TaxSlayer date SHALL be a real calendar date from 1 January of the case's season (the workspace's current season if the case has none) through the day after the database's current date, or the action SHALL be refused with `VALIDATION`. The TaxSlayer dates are preparer answer 4, reviewer answer 1, and the reviewer's date gone over with the client.

#### Scenario: A date in the wrong year is refused
- **WHEN** the preparer enters a ready-to-review date in the year before the case's season
- **THEN** the database refuses the action with `VALIDATION`

#### Scenario: An impossible date is refused
- **WHEN** the reviewer enters `2026-02-30` as the completed date
- **THEN** the database refuses the approval with `VALIDATION`

### Requirement: Every preparer submission is kept, and resubmission starts from the last one
The system SHALL store one preparer questionnaire per case and preparation version and SHALL never overwrite an earlier one. On a case at Corrections in progress (`corrections_required`), the resubmit form SHALL open with the latest submission's answers filled in. The exception is the TaxSlayer date, which SHALL be today's date. A case whose earlier versions have no questionnaire SHALL open the form blank, with today's date.

#### Scenario: Resubmitting keeps both submissions
- **WHEN** a case was submitted at version 1, sent back for corrections, and resubmitted with a different confirmation method
- **THEN** the case holds two preparer questionnaires, version 1 and version 2, each with the answers given at that time

#### Scenario: The resubmit form is prefilled
- **WHEN** the preparer opens the resubmit form after corrections were requested on a version answered client / in person
- **THEN** the form shows client and in person already chosen, both confirmations ticked, and today's date

### Requirement: Approving a review requires the reviewer questionnaire
`APPROVE_REVIEW` SHALL carry a reviewer questionnaire. The database SHALL refuse the approval with `VALIDATION`, changing nothing, unless:
1. the date the return was marked completed in TaxSlayer (TSO) is given;
2. PA forgiveness (Schedule SP) is `eligible` or `not_eligible`;
3. "Did you go over the return with the taxpayer/spouse" is yes or no. When yes, the date gone over SHALL be given, and how (`in_person`, `phone`, `video` or `other`) MAY be given. When no, neither SHALL be present;
4. how the client will sign Form 8879 is `portal` (e-sign in the TaxSlayer Customer Portal) or `in_person`;
5. an appointment to sign, a date and time to the minute, is given when answer 4 is `in_person` and the case's intake answer `service` is not `same_day`, and is absent otherwise.

Remarks SHALL be optional free text of at most 2000 characters. On a case at Review in progress (`reviewing`), the form SHALL sit inline in "Your next step", directly above the Approve button, never in a dialog. It SHALL fill in today's date for answer 1.

#### Scenario: A complete reviewer questionnaire approves the review
- **WHEN** the case's reviewer gives today's date, eligible, yes with today's date and phone, and portal, and approves
- **THEN** the case moves to Ready to exit (`review_approved`), and the answers are stored for that review attempt

#### Scenario: The form is above Approve
- **WHEN** the reviewer opens "Your next step" on a case at Review in progress
- **THEN** the reviewer questionnaire is shown inline, and the Approve button follows it, with no dialog

#### Scenario: Yes without the date is refused
- **WHEN** the reviewer answers yes to going over the return and gives no date
- **THEN** the database refuses the approval with `VALIDATION`, and the review attempt stays active

#### Scenario: An in-person signing on a drop-off case needs an appointment
- **WHEN** the case's `service` is `drop_off` and the reviewer chooses in person with no appointment
- **THEN** the database refuses the approval with `VALIDATION`

#### Scenario: A same-day case signs in person without an appointment
- **WHEN** the case's `service` is `same_day` and the reviewer chooses in person
- **THEN** the form asks no appointment, and the database accepts the approval without one and refuses one that is sent

#### Scenario: An appointment with seconds is refused
- **WHEN** the reviewer sends an appointment of `2026-11-02T14:30:15`
- **THEN** the database refuses the approval with `VALIDATION`

### Requirement: Going over the return is prefilled from the contact log
When the reviewer form opens, it SHALL look in the case's contact log for entries with purpose "go over tax return" (`go_over_return`) and outcome reached, in either direction. If there is one, the form SHALL start with going over the return answered yes, and with the date and how taken from the entry with the latest contact time:
- the date is that contact time's date in America/New_York;
- how is in person, phone or video for those methods, and other for text or email.

A reached contact for any other purpose, or a go-over contact with any other outcome, SHALL prefill nothing. The reviewer SHALL be able to change every prefilled answer, and the database SHALL check a prefilled answer exactly like a typed one.

#### Scenario: A logged go-over call prefills yes
- **WHEN** the case's contact log holds an outgoing phone call on 10/14/2026 at 3:05 PM, purpose go over tax return, outcome reached, and the reviewer opens the approval form
- **THEN** the form shows yes, 2026-10-14 and Phone

#### Scenario: The latest of two is used
- **WHEN** the log holds a reached go-over phone call on 10/12 and a reached go-over in-person visit on 10/15
- **THEN** the form shows yes, 2026-10-15 and In person

#### Scenario: The client wrote in
- **WHEN** the only go-over entry is an incoming email, which the log stores as reached
- **THEN** the form shows yes, its date, and Other

#### Scenario: Another purpose prefills nothing
- **WHEN** the only reached contact has purpose request documents, and another go-over call has outcome no answer
- **THEN** going over the return, its date and how start unanswered

### Requirement: The sign-8879 answer defaults from the client's service
The reviewer form SHALL preselect answer 4 from the case's intake answer `service`: `same_day` SHALL preselect in person, `online` SHALL preselect the Customer Portal, and `drop_off` or no answer SHALL preselect nothing. The reviewer SHALL be able to choose either option on any case. The database SHALL accept either for any `service`.

#### Scenario: Online defaults to the Customer Portal
- **WHEN** the reviewer opens the approval form on a case whose `service` is `online`
- **THEN** "E-sign in the TaxSlayer Customer Portal" is selected

#### Scenario: Drop-off has no default
- **WHEN** the reviewer opens the approval form on a case whose `service` is `drop_off`
- **THEN** neither signing option is selected

#### Scenario: Online may still sign in person
- **WHEN** a case's `service` is `online` and the reviewer chooses in person with an appointment
- **THEN** the approval is accepted

### Requirement: The reviewer questionnaire records the Exit Form results
The reviewer questionnaire SHALL hold three optional Exit Form groups: Federal, State, and Local (the form's "Other Tax"). Federal and State SHALL appear at most once each. Local SHALL accept up to five entries, at most one per type. A group that is present SHALL have a filing method (`efile` or `paper`) and a result (`refund`, `owe` or `none`).

In the form, Federal, State and each Local type SHALL be a collapsible group, closed until the reviewer opens it. A group the reviewer filled in SHALL stay open when the form is shown again after a refusal. Each group SHALL have a "Clear this section" button that empties every field in that group, so a group filled in by mistake can be left out again.

A refund or an amount owed SHALL carry an amount from 0.00 to 999,999.99 with at most two decimal places. A result of `none` SHALL carry no amount. A refund SHALL say direct deposit or check. An amount owed SHALL say direct debit, with a debit date, or mail check.

Each Local entry SHALL have a type: `NPT`, `BIRT`, `EET`, `SIT` or `PAIBWTR`, shown with those labels (PAIBWTR is the Philadelphia Wage Tax refund petition). Tax year, date, client number and taxpayer name SHALL NOT be asked; they come from the case.

The Exit Form SHALL store only the payment method (direct deposit, check, direct debit or mail check), the amounts and the debit date. It SHALL NEVER store an account number, a routing number or any other banking detail. This revises historical ruling R28, which allowed no refund, banking or amount field in the review workflow. Any group that breaks these rules, or that carries any key outside them, SHALL refuse the approval with `VALIDATION`.

#### Scenario: No Exit Form groups at all
- **WHEN** the reviewer fills in answers 1 to 5 and no Exit Form group
- **THEN** the approval is accepted

#### Scenario: The groups start closed
- **WHEN** the reviewer opens the approval form
- **THEN** Federal, State, and the Local groups NPT, BIRT, EET, SIT and PAIBWTR are each collapsed, and each opens on its own

#### Scenario: A group chosen by mistake can be cleared
- **WHEN** the reviewer picks "Paper" in the Local EET group by mistake and presses its "Clear this section" button
- **THEN** every field in that group is empty again, and approving with no other Exit Form group is accepted

#### Scenario: A refund needs its amount and how it is paid
- **WHEN** the Federal group says e-file and refund with no amount
- **THEN** the database refuses the approval with `VALIDATION`

#### Scenario: Two Local entries of different types
- **WHEN** the reviewer adds a Local NPT entry (e-file, owe 120.00, mail check) and a Local BIRT entry (paper, none)
- **THEN** the approval is accepted and both entries are stored

#### Scenario: The same Local type twice is refused
- **WHEN** the reviewer adds two Local entries of type `SIT`
- **THEN** the database refuses the approval with `VALIDATION`

#### Scenario: Banking details are refused
- **WHEN** the Federal group says refund by direct deposit and also carries an `accountNumber` or a `routingNumber`
- **THEN** the database refuses the approval with `VALIDATION`, and nothing is stored

#### Scenario: A direct debit needs its date
- **WHEN** the State group says owe 45.50 by direct debit with no debit date
- **THEN** the database refuses the approval with `VALIDATION`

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

The go-over follow-up SHALL NOT be raised again. An approval without a questionnaire SHALL keep its existing line. The Independent review panel's "Client conversation" row SHALL keep describing each attempt as before.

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
- **THEN** the Independent review panel's "Client conversation" row for the approved attempt reads as it did before the Return to signing

#### Scenario: Recording a conversation after a questionnaire approval is refused
- **WHEN** the reviewer sends `RECORD_REVIEW_CONTACT` on a case approved with a questionnaire
- **THEN** the database refuses it with `INVALID_TRANSITION`

#### Scenario: A legacy pending approval can still be recorded
- **WHEN** a review approved before this change still has its contact step pending, and its reviewer records a reached conversation
- **THEN** the step is completed as today, and Mark ready to e-file is then offered

### Requirement: Only the case's preparer and reviewer answer
The preparer questionnaire SHALL be accepted only from the case's preparer, and the reviewer questionnaire only from the case's reviewer. These are the same checks the hand-off actions already make. Any other persona SHALL be refused as the action is refused today, and nothing SHALL be stored.

#### Scenario: Another volunteer cannot submit for the preparer
- **WHEN** a volunteer who is not the case's preparer sends `SUBMIT_REVIEW` with a valid questionnaire
- **THEN** the database refuses it with `FORBIDDEN`, and no preparer questionnaire is stored

#### Scenario: The preparer cannot approve their own case
- **WHEN** the case's preparer sends `APPROVE_REVIEW` with a valid questionnaire
- **THEN** the database refuses it as today, and no reviewer questionnaire is stored

### Requirement: Staff see the answers on the case page, and clients never do
Every staff member who can open a case SHALL see, in its Independent review panel, the preparer answers for each preparation version and the reviewer answers for each approved attempt. A version or attempt with no stored questionnaire SHALL read "No questionnaire was recorded for this version."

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
ViTally SHALL offer "Download Exit Form" for an approved review that has a reviewer questionnaire. On a volunteer's case page, each such review in the Independent review panel SHALL have the button, whether or not that volunteer is on the case. On the office's case page, which has no Independent review panel, the Overview SHALL have an Exit Form panel with the button for the latest approved review. If the latest approved review has no questionnaire, there SHALL be no panel: ViTally SHALL NOT fall back to an earlier approved review. Neither SHALL appear for a review with no questionnaire, or before there is an approved review. The office's panel SHALL stay on the case at later stages. What the form prints after a Return to signing is set by "The Exit Form after a Return to signing prints only what ViTally holds".

#### Scenario: A volunteer sees the button on the approved review
- **WHEN** a volunteer opens a case with an approved review that has a reviewer questionnaire
- **THEN** that review in the Independent review panel has "Download Exit Form"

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

### Requirement: The Exit Form's header comes from the case
The Exit Form SHALL show the tax year (the case's season − 1, matching the season's label "<season> for TY <season − 1>"), the date it was made, the client number, and the taxpayer's name. For a couple (married, or widowed in the tax year, by the intake's own spouse rule) the name SHALL read "Taxpayer & Spouse". The date SHALL be the day the form is made, not the day of the approval.

#### Scenario: A single taxpayer's header
- **WHEN** the form is made on 11/01/2026 for Mei Chen, client number 31, season 2026
- **THEN** it shows 2025, 11/01/2026, 31 and Mei Chen

#### Scenario: A couple's header
- **WHEN** the form is made for a married taxpayer Mei Chen and spouse Lin Wu
- **THEN** the name reads "Mei Chen & Lin Wu"

### Requirement: The Exit Form shows the Federal and State results
For Federal and for State, when the questionnaire has that group, the Exit Form SHALL tick the filing method (e-file or paper). For a refund or an amount owed, it SHALL write the amount as money (for example `$1,234.50`) and tick how it is paid. For a direct debit, it SHALL write the debit date. For a result of `none`, it SHALL tick only the filing method. A group that is absent SHALL leave that section unmarked. Nothing about a bank account SHALL be drawn.

#### Scenario: A refund by direct deposit
- **WHEN** the Federal group says e-file, refund 1234.50 by direct deposit
- **THEN** the form ticks e-file and direct deposit, and writes `$1,234.50`

#### Scenario: An owed direct debit
- **WHEN** the State group says owe 45.50 by direct debit on 04/15/2027
- **THEN** the form ticks direct debit and writes `$45.50` and 04/15/2027

#### Scenario: No refund or amount owed
- **WHEN** the Federal group says paper with a result of `none`
- **THEN** the form ticks only paper, and writes no amount

### Requirement: The Exit Form's template and PDF carry no author
The blank template `src/forms/exit-form-pcdc.pdf` SHALL have no Author or Title in its document info. The template has no form fields, so each value SHALL be drawn at a fixed place on the page. The local server SHALL serve the template by its exact name. A generated Exit Form SHALL be one page, with an empty Author, and the Title "Exit Form".

#### Scenario: The template has no document info
- **WHEN** the committed template is read
- **THEN** it has no Author and no Title

#### Scenario: A generated form has no author
- **WHEN** the form is made
- **THEN** the PDF's Author is empty and its Title is "Exit Form"

#### Scenario: The server serves only the exact name
- **WHEN** a browser requests `/src/forms/exit-form-pcdc.pdf`, and then `/src/forms/exit-form.pdf`
- **THEN** the first is served, and the second is not found

### Requirement: The Exit Form after a Return to signing prints only what ViTally holds
When a Return to signing came after a review's approval (by the case's staff history), that review's Exit Form SHALL print no value from its questionnaire. Only the latest such Return to signing SHALL count.

If that Return to signing stored corrected Exit Form values (capability `case-lifecycle`), the form SHALL print them:
- its Federal, State and Local groups and its Remarks;
- for a Federal or State group whose return is settled on the case (method set, result not `rejected`), the case's method;
- for a group whose return is not settled, the stored method.

A settled return with no stored group SHALL have its method ticked from the case, and nothing else.

If that Return to signing stored none, the form SHALL print the header, and SHALL tick a return's filing method from the case only when set and the result is not `rejected`. Results, amounts, payment methods, debit dates, Other Tax entries and Remarks SHALL be blank.

The values of an earlier Return to signing SHALL never be printed. A record without staff history SHALL offer no Exit Form.

#### Scenario: Returned to signing, one return rejected
- **WHEN** a case's federal return was e-filed and rejected, its state return was e-filed and accepted, and the office returned it to signing with no corrected values
- **THEN** the Exit Form ticks only the state's e-file box, writes no amount, payment method, debit date, Other Tax entry or Remarks, and the note lists the federal filing method, the refund or amount owed, Other Tax and Remarks

#### Scenario: Corrected values are printed
- **WHEN** the office returned a case to signing with Federal (e-file, refund 1,250.00, direct deposit), State (refund 85.00, check), a Local NPT entry (paper, none) and Remarks "Corrected dependent SSN", the state return being e-filed and accepted
- **THEN** the Exit Form ticks federal e-file and state e-file, shows the federal refund of 1,250.00 by direct deposit, the state refund of 85.00 by check, the NPT row on paper with no amount, and the Remarks

#### Scenario: The planned method until the refile
- **WHEN** the office returned a case to signing with a Federal group of method `paper` for the rejected federal return, before the refile
- **THEN** the Exit Form ticks the federal paper box

#### Scenario: The case's method wins once refiled
- **WHEN** that case's federal return is then e-filed again instead, and is waiting for an answer
- **THEN** the Exit Form ticks the federal e-file box, and still shows the stored federal result and amount

#### Scenario: The latest Return to signing decides
- **WHEN** a case was returned to signing with corrected values, rejected again, and returned to signing again with no corrected values
- **THEN** the Exit Form prints none of the first Return to signing's values

#### Scenario: Refiled after a Return to signing
- **WHEN** the rejected federal return of a case returned to signing with no corrected values has been e-filed again and is waiting for an answer
- **THEN** the Exit Form ticks the federal e-file box as well, and the note no longer lists the federal filing method

#### Scenario: Refiled on paper
- **WHEN** the rejected federal return was refiled on paper (given to the client)
- **THEN** the Exit Form ticks the federal paper box

#### Scenario: A return with no method
- **WHEN** a case returned to signing has no filing method for a return
- **THEN** that return has no box ticked

#### Scenario: No Return to signing
- **WHEN** a case was approved and has not been returned to signing
- **THEN** the Exit Form shows the questionnaire's results, amounts, payment methods, Other Tax entries and Remarks, and carries no fill-by-hand note

#### Scenario: Both paths follow the rule
- **WHEN** a case was returned to signing after its approval
- **THEN** the PDF made from the office's panel and from the volunteer's button has none of the questionnaire's values

#### Scenario: No staff history
- **WHEN** a case record carries no staff history
- **THEN** no "Download Exit Form" is offered

### Requirement: The Exit Form after a Return to signing says what to fill in by hand
After a Return to signing, the office's Exit Form panel and the volunteer's "Download Exit Form" SHALL carry a note.

When the latest Return to signing stored no corrected values, the note SHALL read "The return was corrected after this review (Return to signing). This form prints only what ViTally holds. Fill in by hand: <list>." The list SHALL name, in this order:
- "the federal filing method" and "the Pennsylvania filing method", each when that box is not ticked;
- then always "the federal and Pennsylvania refund or amount owed and how it is paid", "Other Tax" and "Remarks".

When it stored corrected values, the note SHALL read "The return was corrected after this review (Return to signing). This form was filled from the corrected values recorded on <date>." The date SHALL be when that Return to signing was made. If that date is not known, the sentence SHALL end "…recorded at Return to signing." instead. When something is still missing, the note SHALL go on " Fill in by hand: <list>." The list SHALL name, in this order and only when it applies:
- "the federal filing method" or "the Pennsylvania filing method", for a return with no box ticked and no stored group;
- "the federal refund or amount owed and how it is paid" or "the Pennsylvania refund or amount owed and how it is paid", for a return with a method on the case and no stored group;
- "Remarks", when none were stored.

Other Tax SHALL not be listed, because no stored entry means none.

#### Scenario: The note names the unticked method
- **WHEN** a case was returned to signing with its federal return rejected and its state return accepted, and no corrected values
- **THEN** both places carry the note, and its list reads "the federal filing method; the federal and Pennsylvania refund or amount owed and how it is paid; Other Tax; Remarks"

#### Scenario: Nothing missing
- **WHEN** a case was returned to signing with Federal and State groups and Remarks stored
- **THEN** both places read "The return was corrected after this review (Return to signing). This form was filled from the corrected values recorded on <date>." with no "Fill in by hand"

#### Scenario: Stored values with no known date
- **WHEN** a case's latest Return to signing stored corrected values but its date is not known
- **THEN** the note reads "The return was corrected after this review (Return to signing). This form was filled from the corrected values recorded at Return to signing.", followed by " Fill in by hand: <list>." only when something is missing

#### Scenario: Only the gaps are listed
- **WHEN** a case with both returns was returned to signing with a Federal group only and no Remarks, its state return being accepted
- **THEN** the note ends "Fill in by hand: the Pennsylvania refund or amount owed and how it is paid; Remarks."

#### Scenario: No note without a Return to signing
- **WHEN** a case was approved and has not been returned to signing
- **THEN** neither place carries the note

### Requirement: Staff generate and download the Exit Form without storing it

Only staff SHALL generate the Exit Form, in the browser. The form SHALL open in a new tab, with a native download link as the blocked-popup fallback. The offer SHALL be scoped to the originating user, case and review, and its address SHALL be revoked after about 60 seconds. Making or downloading the form SHALL leave the case unchanged. The form SHALL NOT be uploaded or stored.

#### Scenario: The form uses the applicable review or case values

- **WHEN** staff generate the Exit Form
- **THEN** the browser SHALL use the approved review's questionnaire and the case, or, after a Return to signing, the case alone under “The Exit Form after a Return to signing prints only what ViTally holds”

#### Scenario: The form opens in a new tab

- **WHEN** a reviewer presses "Download Exit Form" on an approved review and every font it needs is available
- **THEN** a new tab shows a one-page PDF, and the case's stage and revision are unchanged

#### Scenario: A blocked tab offers the link beside the button

- **WHEN** the office presses "Download Exit Form" on the Overview tab and the browser blocks the new tab
- **THEN** no error shows, a download link appears beside the matching button, the tab does not switch, and the page explains how to regenerate the form

#### Scenario: Contact access is not needed for the Exit Form link

- **WHEN** an authorized volunteer who may not see the case's contact details uses an available Exit Form button and the browser blocks the tab
- **THEN** the same download link is offered beside that button without revealing contact details

#### Scenario: The offered link downloads the PDF

- **WHEN** an authorized staff member activates the blocked-popup Exit Form link in Chrome or Firefox
- **THEN** the browser downloads a valid one-page PDF named `exit-form-<client number>.pdf`, and the case's stage and revision are unchanged
- **AND** clearing the offer SHALL NOT interrupt the browser's download

#### Scenario: The offer belongs to its maker and review

- **WHEN** the displayed user, case or review does not match the originating offer
- **THEN** that Exit Form download link is not offered in the displayed context

#### Scenario: The link stops working

- **WHEN** about 60 seconds have passed since the form was made
- **THEN** the link's address is revoked and the expired link is no longer offered

#### Scenario: The form can be regenerated

- **WHEN** an authorized staff member needs the form again after its offered link expires
- **THEN** pressing Download Exit Form again makes a new PDF

#### Scenario: A failure says so and can be tried again

- **WHEN** the blank form or its label font can't be loaded, or the PDF can't be built
- **THEN** the tab SHALL say “The Exit Form could not be made. Close this tab and try again.” and the case page's error notice SHALL say “The Exit Form could not be made. Try again.”
- **AND** pressing the notice's Try again once the cause is gone SHALL build the form again

#### Scenario: A client window makes nothing

- **WHEN** a client session reaches the Exit Form's action
- **THEN** no form is made, and no client screen offers the button

### Requirement: The Remarks box shows what the Exit Form will print
Under the Remarks box, in the reviewer questionnaire and in the Return to signing… confirmation, ViTally SHALL show the Remarks as the Exit Form will print them, with the same line breaks and the same cut, including the Local tax details that go in front. It SHALL update as the person types or changes a Local tax, and SHALL stay correct after the page redraws. It SHALL be hidden while there is nothing to print. When the Remarks will be cut, ViTally SHALL warn "Too long for the Exit Form: only the text above prints. The full text stays in ViTally.", and assistive technology SHALL hear the warning when cutting starts. The warning SHALL NOT stop the approval or the Return to signing, and the full text SHALL be stored.

A character that no form font has, such as an emoji, SHALL print as "?"; the preview MAY show the character itself. A character that shows nothing, such as a zero-width space or a direction mark in pasted text, SHALL be left out of both the preview and the PDF, so that every printed line stays within the Remarks' width.

#### Scenario: Pasted text with invisible characters
- **WHEN** the reviewer pastes "call back" thirty times with a zero-width space after each
- **THEN** the preview and the PDF show the same lines as without those characters, and no printed line passes the Remarks' width

#### Scenario: A short remark
- **WHEN** the reviewer types "Bring the corrected W-2."
- **THEN** the preview shows it on one line, with no warning

#### Scenario: A remark that will be cut
- **WHEN** the reviewer types Remarks that two lines at 10 pt don't hold
- **THEN** the preview shows two lines ending in "…", the same two lines the PDF prints, and the warning shows

#### Scenario: Shortened again
- **WHEN** the reviewer shortens those Remarks until they fit
- **THEN** the warning goes, and the preview shows all of them

#### Scenario: Local tax details take room
- **WHEN** the reviewer fills Local SIT as e-filed and owed by direct debit on 04/15/2027, and types Remarks
- **THEN** the preview starts "SIT: e-filed, direct debit on 04/15/2027; " and then shows the Remarks

#### Scenario: The Return to signing confirmation
- **WHEN** an admin types long Remarks in the Return to signing… confirmation
- **THEN** the same preview and warning show there

#### Scenario: Approving with a cut remark
- **WHEN** the reviewer approves while the warning shows
- **THEN** the approval is accepted and the full Remarks are stored

### Requirement: An Exit Form whose font can't be downloaded leaves that value blank
When a font that the taxpayer's name or the Remarks need can't be downloaded or fails its check, ViTally SHALL still make the Exit Form, with that value left blank and never printed in part. Every other value SHALL be printed. The new tab SHALL first say "A font could not be downloaded, so this Exit Form has blanks. Write in by hand: <list>.", where the list names "Taxpayer name", "Remarks" or both, and SHALL offer "Open the form" and "Try again". Try again SHALL use the same tab. If the browser blocked the tab, the download link beside the button SHALL carry the same sentence. The case SHALL be unchanged.

#### Scenario: A Chinese name with no font
- **WHEN** staff make the Exit Form for 美 Chen and the Chinese font can't be downloaded
- **THEN** the tab names "Taxpayer name", and "Open the form" shows a one-page form with the name blank and every other value printed

#### Scenario: Only the value that needs the font is blank
- **WHEN** the name is Mei Chen, the Remarks are in Chinese, and the Chinese font can't be downloaded
- **THEN** the name is printed and only "Remarks" is listed

#### Scenario: Wrong bytes
- **WHEN** the downloaded font isn't the pinned one
- **THEN** it is not used, and the form is made with the blank

#### Scenario: Try again works
- **WHEN** staff press "Try again" and the font can now be downloaded
- **THEN** the same tab shows the complete form

#### Scenario: Open the form after waiting
- **WHEN** staff press "Open the form" more than 60 seconds after the tab said there were blanks
- **THEN** the form still opens

#### Scenario: A blocked tab
- **WHEN** the browser blocks the tab and the form has blanks
- **THEN** the download link beside the button carries the sentence that names them

#### Scenario: Signed out meanwhile
- **WHEN** the person who made the form signs out, and then presses "Open the form" or "Try again" in the tab
- **THEN** the tab closes and no form is shown

### Requirement: The Exit Form prints a row for every Local tax
Under Other Tax, the Exit Form SHALL cover the template's own boxes and print one row for each Local type (NPT, BIRT, EET, SIT, PAIBWTR), each with a box, an amount line, Owe and Refund, whether or not it applies, so the same layout can be filled by hand. A Local type on the questionnaire SHALL have its box ticked and, for a refund or an amount owed, its Owe or Refund ticked and its amount written. E-file, direct deposit, direct debit and a debit date have no place on a row, so they SHALL go to the front of the Remarks. These rows and their label SHALL be drawn with a small font shipped with the site that holds only their characters, so they SHALL NOT need a large font download.

#### Scenario: Every Local type has a row
- **WHEN** the questionnaire has no Local entry
- **THEN** the form still prints a row for each of NPT, BIRT, EET, SIT and PAIBWTR, with nothing ticked

#### Scenario: A Local tax that applies
- **WHEN** the questionnaire has Local SIT, owe 45.00
- **THEN** the SIT row has its box and Owe ticked, and 45.00 written

#### Scenario: A Local tax with no refund or amount owed
- **WHEN** the questionnaire has Local EET with a result of `none`
- **THEN** the EET row has only its box ticked, with no amount

#### Scenario: Details with no place on a row
- **WHEN** the questionnaire has a Local entry that is e-filed and paid by direct debit
- **THEN** those details are at the front of the Remarks

#### Scenario: The rows need no large font
- **WHEN** the Exit Form is made for a client whose name and Remarks Helvetica can draw
- **THEN** no form font but the small label font is downloaded, and every row and label is printed

#### Scenario: Every label has its characters
- **WHEN** the label font is checked against the form's fixed labels
- **THEN** it has a glyph for every character of every label

### Requirement: The Exit Form's values are readable and fit the template

Filled values SHALL be bold. A value Helvetica cannot draw in full SHALL be drawn in Noto Sans Bold, except the characters that font lacks, such as Chinese characters, which SHALL be drawn in the regular-weight Chinese font. This difference in weight is accepted. Federal and State debit dates SHALL fit in full at 9 pt. Their areas SHALL preserve consistent borders, underlines, readable bilingual labels and separation from Mail Check. Empty date areas SHALL remain suitable for handwriting.

Remarks SHALL be drawn at 12 pt on one line when they fit, otherwise at 10 pt on up to two lines, and SHALL never be drawn smaller than 10 pt. When two lines at 10 pt don't hold them, the second line SHALL end in “…”. The Local tax details at the front of the Remarks count as part of them. Lines SHALL break at spaces or between Chinese characters; a word SHALL be split only when it is wider than a line.

#### Scenario: Filled values shrink to fit their places

- **WHEN** the form lays out the tax year, form date, client number, name or amounts
- **THEN** those values SHALL start larger than the form's 12 pt English labels, Remarks SHALL start at 12 pt, and debit dates SHALL start at 9 pt
- **AND** a filled value other than Remarks that is wider than its place SHALL shrink to fit, down to 6 pt, and SHALL be cut and end in “…” if it still does not fit

#### Scenario: Header values and amounts are bold and larger than the labels

- **WHEN** the form shows a tax year, a date, a client number, the name Mei Chen and a Federal amount
- **THEN** each is drawn in bold, larger than 12 pt

#### Scenario: A name Helvetica can't draw is bold

- **WHEN** the taxpayer's name is "Nguyễn Chen"
- **THEN** the whole name is drawn in Noto Sans Bold

#### Scenario: Chinese characters are regular weight

- **WHEN** the taxpayer's name is "美 Chen"
- **THEN** 美 is drawn in the regular-weight Chinese font and Chen in Noto Sans Bold

#### Scenario: A debit date is readable

- **WHEN** the form shows the Federal or State debit date 04/15/2027
- **THEN** the full date is drawn at 9 pt without overlapping the labels, borders or Mail Check checkbox

#### Scenario: Empty debit dates preserve the template layout

- **WHEN** the form contains no Federal or State debit date
- **THEN** the date areas retain their borders, underlines and handwriting space

#### Scenario: A short remark is drawn whole

- **WHEN** the Remarks are "Bring the corrected W-2."
- **THEN** the form shows them whole, at 12 pt

#### Scenario: A longer remark uses two lines

- **WHEN** the Remarks are "Bring the corrected W-2 from the restaurant job and the state notice to the signing visit. Call us."
- **THEN** the form shows them whole at 10 pt, on two lines

#### Scenario: A remark too long for two lines is cut

- **WHEN** the Remarks are 2000 characters
- **THEN** the form shows the start of them on two lines at 10 pt, ending in "…"
- **AND** the full text stays in the review's answers in ViTally
