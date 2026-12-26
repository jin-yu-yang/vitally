## MODIFIED Requirements

### Requirement: The lists and the case page show every stage
**The work board** SHALL keep its three tabs:
- **Unclaimed:** Pending intake / filing with no preparer.
- **Waiting for preparation:** Filing in progress and Corrections in progress.
- **Waiting for review:** Pending review and Review in progress.

Its search SHALL reach a case in any stage.

**All cases** (the case pool) SHALL have one stage menu. It SHALL list All cases and then these phases, in this order, each with its stages indented under it and every entry with its count: Intake (Draft, Request sent, Screening in progress), Unclaimed, Waiting for preparation, Waiting for review, Waiting on client (Waiting for documents, Ready to exit), Filing (Ready to e-file, E-filed), Needs attention (Hold, Rejected), Done (Accepted), and Closed. A phase with one stage SHALL be listed once. While Closed is chosen, All cases SHALL have a reason filter: Any reason, each of the six reasons, and No reason (cases closed before reasons existed). The pool, Follow-ups and the case page SHALL show E-filed and Accepted by their staff name for the case's filing method.

**Follow-ups** SHALL show an admin **Close unsigned cases…** when it applies (see "An admin closes unsigned cases at season end"), and:
- a row for each case at Request sent ("New application: open it to start screening."), with **Open**;
- a row for each case at Screening in progress ("Finish screening."), with **Open**;
- a **Waiting for documents** row for each case at Waiting for documents ("Waiting for the client's documents."), with **Put on hold…**;
- a **Hold** row for each case on Hold: "Can't reach the client about documents." for a Hold that came from Waiting for documents, or "Can't reach the client to sign." for one that came from Ready to exit. It has **Got in touch…** and **Close…**;
- a **Withdrawn** row for each open `withdrawal_notice` follow-up, with **Resolve**. It reads "The client withdrew; tell <name> to stop work." for a client's own withdrawal during preparation or review, "The client withdrew; make sure the return is not transmitted in TaxSlayer." for an admin's withdrawn close at Ready to exit, a Hold from Ready to exit, or Ready to e-file, "The case was closed before filing; make sure the return is not transmitted in TaxSlayer." for an admin's individual close of a Hold from Ready to exit with any other reason when no return was filed, or "The case was closed after a return was filed; make sure the rejected return is not transmitted again in TaxSlayer." for that close when a return was already filed;
- a row for each case at Ready to exit ("Waiting for the client to sign."), with **Mark ready to e-file…**. While the reviewer's call with the client is still pending, the row SHALL read "Waiting for the reviewer's call with the client." instead, with the call-pending explanation in place of the button. For a case returned to signing after a rejection, the row SHALL read "Waiting for the client to sign again.". While the case has an open `go_over_return` follow-up, whatever its reviewer's call or a Return to signing, Follow-ups SHALL list no row for it here: its Call the client row stands for the case until that follow-up is resolved or cancelled (capability `office-follow-up`);
- a row for each case at Ready to e-file ("Ready to e-file."), with **Mark e-filed…**;
- a **Filing result** row for each case at E-filed, and for each case at Rejected with an e-filed return still waiting, with **Record filing result…**. It SHALL read "Waiting for the IRS and Pennsylvania." while both returns wait, or "Waiting for Pennsylvania's answer." or "Waiting for the IRS's answer." while one e-filed return waits. A return on paper SHALL never be waited for;
- a **Rejected** row for each case at Rejected ("Rejected: contact the client to fix and sign again."), followed by the latest fix note, as typed, if there is one. It has **Return to signing…**, or, while an e-filed return still waits, "Waiting for Pennsylvania's answer before the return can go back to signing." (or "…the IRS's answer…") in its place;

alongside today's rows. A case at Accepted SHALL have no row. Follow-ups' filter SHALL list every kind. A row's waiting time SHALL count from the case's last move or recorded result.

The amber (3 days) and red (5 days) colouring SHALL apply to a Waiting for documents row and to a Filing result row. A Hold row, a Withdrawn row and a Rejected row SHALL never be coloured.

**The case page:**
- Its progress summary SHALL show the stage, "Step N of 10", the next step's name, a thin bar of ten parts, and an **All steps** button that opens the ten names and reads **Hide steps** while they are open. A case at Hold, Rejected, Waiting for documents or Corrections in progress SHALL name that stage first and the step it belongs to second. A closed case SHALL name Closed and its reason, and no step. An accepted case SHALL name no next step. Its list of steps, the lifecycle bar, SHALL show Request sent, Screening in progress, Pending intake / filing, Filing in progress, Pending review, Review in progress, Ready to exit, Ready to e-file, E-filed and Accepted. Accepted SHALL be the bar's last step: the bar SHALL NOT show Closed after Accepted for any case that is not closed. At Accepted every step SHALL be shown done, and no step SHALL be shown as the current one. A closed case's bar SHALL show Closed after Accepted as its only current step, and every step before it SHALL be shown neutral: neither done nor still to come. Where a closed case stopped SHALL be read in its History tab. Corrections in progress SHALL show on Filing in progress, and Rejected on E-filed. Waiting for documents SHALL show on the stage it was asked from. Hold SHALL show on the stage it came from: Ready to exit, or the stage the documents were asked from.
- For an admin, the intake-check form SHALL show at Screening in progress only.
- For an admin, the office actions panel SHALL offer Ask for documents…, Put on hold…, Got in touch… and Close… at the stages their moves allow. Close… SHALL offer the six reasons and the note.
- For an admin, the signing panel SHALL be headed "Signing". At a Hold that came from Ready to exit it SHALL say "The office could not reach the client to sign.", and before Ready to e-file it SHALL say "This is recorded once the client has signed.".
- At Request sent, the case page SHALL say that screening starts when an admin opens the case.
- A volunteer's "Your next step" SHALL say what each new stage is waiting for:
  - Waiting for documents: "The office is waiting for the client's documents.";
  - Hold: "The office is trying to reach the client.";
  - E-filed: "The office records the answers from the IRS and Pennsylvania.";
  - Rejected: "A return was rejected. The site coordinator fixes it in TaxSlayer, and the office contacts the client.";
  - Accepted: "The returns are accepted or given to the client on paper. Nothing more is needed here.".
- The case's history SHALL name each new move. Mark ready to e-file SHALL read "recorded the client's signature".

#### Scenario: The pool's Filing tab
- **WHEN** an admin chooses Filing in All cases' stage menu
- **THEN** it lists the cases at Ready to e-file and E-filed, and no other

#### Scenario: Needs attention and Done
- **WHEN** an admin chooses Needs attention in All cases, then Done
- **THEN** the first lists only cases on Hold and Rejected cases, and the second only Accepted cases

#### Scenario: Waiting on client
- **WHEN** an admin chooses Waiting on client in All cases
- **THEN** it lists the cases at Waiting for documents and Ready to exit, and no other

#### Scenario: One stage of a phase
- **WHEN** an admin chooses Pending review, under Waiting for review
- **THEN** it lists only cases at Pending review, and the button reads "Pending review"

#### Scenario: Step 3 of 10
- **WHEN** a staff member opens a case at Pending intake / filing
- **THEN** the summary reads "Step 3 of 10 · Next: Filing in progress"

#### Scenario: Closed by reason
- **WHEN** an admin chooses Closed in All cases and then the reason Withdrawn
- **THEN** it lists only cases closed with reason `withdrawn`

#### Scenario: Follow-ups shows signing
- **WHEN** a case is approved by its reviewer, and the reviewer has recorded the conversation with the client
- **THEN** Follow-ups shows its row, "Waiting for the client to sign.", with Mark ready to e-file…

#### Scenario: No Signing row during a go-over
- **WHEN** a case is approved by its reviewer with "no" to going over the return, so its go-over follow-up is open
- **THEN** Follow-ups lists the case once, as its Call the client row with 1 open task and Log contact, and lists no Signing row for it

#### Scenario: The Signing row follows the go-over
- **WHEN** the office resolves that go-over follow-up, with either outcome
- **THEN** the go-over no longer counts in the case's Call the client row (which goes when no other task is open), and Follow-ups lists its Signing row, "Waiting for the client to sign.", with Mark ready to e-file…

#### Scenario: Waiting for documents turns amber
- **WHEN** a case has waited three days at Waiting for documents
- **THEN** its row is amber, and reads "Waiting for the client's documents."

#### Scenario: A hold is never coloured
- **WHEN** a case has been on Hold for ten days
- **THEN** its Hold row is not coloured

#### Scenario: A late acknowledgment turns amber
- **WHEN** a both-e-filed case has waited three days at E-filed with no answer recorded
- **THEN** its Filing result row is amber, and reads "Waiting for the IRS and Pennsylvania."

#### Scenario: A mailing row is never coloured
- **WHEN** a case was filed with the federal return on paper and the state return e-filed, and has waited six days at E-filed
- **THEN** no row waits for a mailing: its Filing result row reads "Waiting for Pennsylvania's answer.", is coloured red for Pennsylvania's wait, and mentions nothing about the paper return

#### Scenario: The Rejected row shows the fix note
- **WHEN** a case is Rejected with the fix note "Site coordinator to correct the dependent's SSN in TaxSlayer"
- **THEN** its Rejected row reads "Rejected: contact the client to fix and sign again." followed by that note, with Return to signing…

#### Scenario: Accepted leaves the queue
- **WHEN** the last waiting return of a case is recorded as accepted
- **THEN** the case has no Follow-ups row

#### Scenario: The bar of an Accepted case
- **WHEN** a staff member opens a case at Accepted
- **THEN** its lifecycle bar shows every step from Request sent to Accepted as done, no step as current, and no Closed

#### Scenario: The bar of a closed case
- **WHEN** a staff member opens a case that was closed from Pending review
- **THEN** its lifecycle bar shows Closed after Accepted as the current step, and every step from Request sent to Accepted as neutral, neither done nor still to come

#### Scenario: The bar of an open case ends at Accepted
- **WHEN** a staff member opens a case at Pending review
- **THEN** its lifecycle bar shows the steps before Pending review as done, Pending review as current, the steps from Review in progress to Accepted as still to come, and no Closed

#### Scenario: Rejected and Corrections in progress are unchanged
- **WHEN** a staff member opens a case at Rejected, and another at Corrections in progress
- **THEN** the first bar shows Rejected on the E-filed step and the second shows Corrections in progress on the Filing in progress step, each as the current step with the steps before it done

### Requirement: An admin closes unsigned cases at season end
Follow-ups SHALL offer an admin **Close unsigned cases…** while Signing is the chosen type of work and at least one case is waiting for a signature. It SHALL list every case at Ready to exit and every Hold that came from Ready to exit, whatever its season. Otherwise the button SHALL NOT show. Volunteers SHALL NOT see it.

Its dialog SHALL:
- list each case, oldest wait first, with a checkbox ticked by default, its reference, the client's name (as Mark e-filed's dialog names them), its stage ("Ready to exit" or "Hold") and the days it has waited at that stage, counted as Follow-ups counts a row's waiting time;
- head the list with the number ticked: "Close {ticked} of {total} cases that are waiting for a signature, as Dismissed?", or "Close {n} cases that are waiting for a signature, as Dismissed?" when every case is ticked;
- require the box "These clients didn't come back to sign. None of these returns will be transmitted in TaxSlayer." to be ticked;
- keep the confirm button disabled while no case or the box is unticked.

The move SHALL be one database call, `vitally_close_unsigned`, sent the ticked cases with the revision each was shown at, and an explicit confirmation. The database SHALL:
- refuse a person without the admin capability as forbidden;
- refuse the call without the confirmation, with an empty list, or with a case named twice, with `VALIDATION`;
- refuse the whole call with `CONFLICT`, changing nothing, when any listed case has moved since it was shown or is no longer at Ready to exit or a Hold that came from Ready to exit;
- close only the listed cases, never a case that was not sent;
- otherwise close every listed case in one transaction, with reason `dismissed`, cancelling its open document requests and follow-ups as Close does.

For each closed case it SHALL record one `CLOSE_CASE` event marked as the season-end close, and add the client's one history line for reason `dismissed`. It SHALL open no `withdrawal_notice` follow-up (capability `office-follow-up`). A replay of the same call SHALL return the same result and close nothing again. The case's history SHALL read "closed the case at season end · Dismissed". On `CONFLICT`, the window SHALL re-read the cases and reopen the dialog with the current list.

The individual Close SHALL keep its rules: at Ready to exit it stays allowed only with reason `withdrawn`.

#### Scenario: Closing the unsigned cases
- **WHEN** an admin opens Close unsigned cases… with one case at Ready to exit and one on a Hold that came from Ready to exit, leaves both ticked, ticks the box and confirms
- **THEN** both cases are Closed with reason `dismissed`, each client's history gains "PCDC could not reach you, so this application was closed. Your return was not filed.", and Follow-ups shows no TaxSlayer notice for either

#### Scenario: Leaving a case out
- **WHEN** the admin unticks one of three listed cases
- **THEN** the heading reads "Close 2 of 3 cases that are waiting for a signature, as Dismissed?", and after confirming the unticked case stays where it was

#### Scenario: The days waited
- **WHEN** a case has been at Ready to exit for 12 days
- **THEN** its row in the dialog shows 12 days

#### Scenario: Only signing cases
- **WHEN** cases are at Ready to e-file, Rejected, Waiting for documents and a Hold that came from Waiting for documents
- **THEN** none of them is listed, and the database refuses the call with `CONFLICT` if one is sent

#### Scenario: All or nothing
- **WHEN** one of the listed cases is marked ready to e-file by another admin before the call lands
- **THEN** the call is refused with `CONFLICT`, no case is closed, and the dialog reopens without that case

#### Scenario: A replay closes nothing twice
- **WHEN** the same call is sent again with the same action ID
- **THEN** it returns the first result, and each case has one `CLOSE_CASE` event

#### Scenario: A volunteer can't close at season end
- **WHEN** a preparer or reviewer sends `vitally_close_unsigned`
- **THEN** it is refused as forbidden, and nothing is recorded

#### Scenario: Nothing to close
- **WHEN** no case is at Ready to exit or on a Hold that came from it
- **THEN** Close unsigned cases… does not show, whatever type of work is chosen

#### Scenario: Another type of work
- **WHEN** a case is at Ready to exit and no type of work, or one other than Signing, is chosen
- **THEN** Close unsigned cases… does not show
