## RENAMED Requirements

- FROM: `### Requirement: The work board and the case pool show each client's phone masked`
- TO: `### Requirement: The work board and All cases show phones masked, and none on an unclaimed case`

- FROM: `### Requirement: Claiming a case unlocks its listed phone without a reload`
- TO: `### Requirement: Claiming a case shows its listed phone without a reload`

## MODIFIED Requirements

### Requirement: Language filters match any language the client speaks
The language filter menus of the work board, Follow-ups and All cases SHALL match a client when any language they speak, preferred or other, is the chosen language. The filter's options SHALL be the full names of every language that appears among the listed cases, preferred or other, sorted, each with its count (capability `staff-page-layout`). A saved filter value that names English, Cantonese, Mandarin or Other SHALL keep working; a saved free-text value (for example "Polish", from before this change) SHALL match no row until it is cleared, and the empty state SHALL offer to show all languages.

#### Scenario: Filtering by a second language
- **WHEN** staff choose "Mandarin" on the work board
- **THEN** the board shows both a client who prefers Mandarin and a client who prefers Cantonese and also speaks Mandarin

#### Scenario: The options include second languages
- **WHEN** the only Mandarin speaker in All cases named Mandarin in Q0.5
- **THEN** "Mandarin" is one of All cases' language options

#### Scenario: A saved free-text filter
- **WHEN** Follow-ups opens with a saved language filter of "Polish"
- **THEN** no row matches, and the empty state offers "Show all languages"

### Requirement: The work board and All cases show phones masked, and none on an unclaimed case
The volunteer work board and the admin's All cases SHALL each have a "Phone" column, placed right after the Stage column, except that the work board's Unclaimed tab SHALL have none. An unclaimed case (Pending intake / filing with no preparer) SHALL show no phone on the work board, not even masked: found by the search, its Phone cell reads "—". Every other row SHALL show the case's client phone, never the spouse phone, in the mask form and with the same rule as the staff case page: `(•••) •••-1234`, built from the last four digits only, revealable when the chosen persona may see the case's contact details and locked otherwise. A case with no client phone SHALL show "—" in that cell, for every viewer. In each row, the case's name link SHALL come before the phone in keyboard tab order. Each table's note SHALL say "Names are shown so you can recognize returning clients." and that phone numbers stay masked, and SHALL NOT say that a case's details stay hidden until it is claimed. The work board's note SHALL also say how to find a case that is on no tab.

#### Scenario: The board shows the phone column after Stage
- **WHEN** a staff persona opens the work board's Waiting for preparation tab and a listed case's client phone is `(215) 555-0123`
- **THEN** the table's columns read Client, Stage, Phone, then the rest, and that case's Phone cell shows `(•••) •••-0123`

#### Scenario: The case pool shows the phone column after Stage
- **WHEN** Sam opens All cases
- **THEN** the table's columns read Client, Stage, Phone, then the rest, and each case with a client phone shows its mask

#### Scenario: A case with no phone shows a dash
- **WHEN** a listed case has no client phone
- **THEN** its Phone cell reads "—", whoever is viewing

#### Scenario: No phone on an unclaimed case
- **WHEN** a volunteer opens the Unclaimed tab, or finds an unclaimed case by its client number
- **THEN** no part of its phone number is on the board

#### Scenario: The spouse phone is not listed
- **WHEN** a listed case has a spouse phone
- **THEN** no list cell shows the spouse phone or its last four digits

#### Scenario: The case link comes before the phone
- **WHEN** a viewer who may see a listed case's phone focuses that row's name link and presses Tab
- **THEN** focus moves to the row's phone mask, and the full number shows

### Requirement: A viewer who works on a listed case can reveal its phone
When the chosen persona may see a listed case's contact details, its phone cell SHALL be the revealable mask the case page uses: an eye icon, the full number shown on pointer hover and on keyboard focus, kept shown after a click until focus leaves, present only as page text and never in an attribute. Each revealable mask SHALL have an id unique to its row (`board-phone-<case id>` on the work board, `pool-phone-<case id>` in All cases), so that a redraw puts focus back on it.

#### Scenario: A volunteer reveals the phone of their own case on the board
- **WHEN** Alex prepares a listed case and moves the pointer over its masked phone on the work board
- **THEN** `(215) 555-0123` is shown in place of the mask

#### Scenario: An admin can reveal every phone in the case pool
- **WHEN** Sam opens All cases
- **THEN** every listed phone carries the eye icon and is focusable, including cases nobody has claimed

#### Scenario: A realtime update keeps a revealed listed number revealed
- **WHEN** Alex has the masked phone of their own case focused on the work board, so the number is revealed, and a realtime update redraws the board
- **THEN** that row's mask still has focus and the full number stays shown

#### Scenario: No attribute carries a listed number
- **WHEN** the work board or All cases is rendered for a viewer who may see the listed numbers
- **THEN** no attribute in the page contains a listed phone's digits beyond the last four

### Requirement: A listed case the viewer does not work on shows a locked phone
When the chosen persona may not see a listed case's contact details, which covers a case someone else prepares or reviews and, in All cases, an unclaimed case, its phone cell SHALL show the locked mask the case page uses: muted, with a lock icon and the tooltip "Claim this case to see the full number", not focusable, with no id, and read to screen readers as the last four digits and the sentence "Claim this case to see the full number." The full number SHALL NOT be anywhere in that row, in text or in any attribute.

#### Scenario: An available case is locked on the board
- **WHEN** Alex opens the work board's Waiting for review tab and a case nobody has claimed for review, which Alex did not prepare, is listed with client phone `(215) 555-0123`
- **THEN** its Phone cell shows `(•••) •••-0123` with a lock icon and the tooltip "Claim this case to see the full number", is not focusable, and `(215) 555-0123` appears nowhere in the row

#### Scenario: Someone else's case is locked on the board
- **WHEN** Morgan opens the work board and a case Alex prepares is listed
- **THEN** its Phone cell shows the locked mask

### Requirement: Claiming a case shows its listed phone without a reload
When the chosen persona claims preparation or review of a case, every work board showing that case to that persona SHALL show its phone as revealable after the claim, with no page reload and no navigation, including a board open in another window.

#### Scenario: Another window's board unlocks the row in place
- **WHEN** Alex has the work board open in one window, showing the search result for an unclaimed case with no phone, and claims preparation of that case in another window
- **THEN** in the first window, without a reload, that row's phone becomes the revealable mask with the id `board-phone-<case id>`

#### Scenario: The claiming window's board shows the row unlocked
- **WHEN** Alex claims preparation of a case from the work board and then returns to the work board
- **THEN** that case's phone is the revealable mask

### Requirement: Staff can log a contact on any case they can open
Every staff persona SHALL be able to log a contact on any case staff can read (every case except a client's private draft), at any stage, whatever the persona's capabilities. An entry SHALL record:
- **Direction**: we contacted the client (outgoing) or the client contacted us (incoming); "we contacted" by default;
- **Contact time**: when the contact happened, now by default, settable when logging, and no later than five minutes from now;
- **Logged by** and **logged at**: the chosen persona and the time of logging, filled in, never typed and never changed afterwards;
- **With**: client, spouse, or other; "other" SHALL require a name of 1 to 80 characters, and client or spouse SHALL carry no name;
- **Method**: phone, text, email, in person or video; phone by default;
- **Purpose**: go over tax return, ask a question, request documents, schedule an appointment, or other; required;
- **Outcome**, which follows the method: for phone and video, reached, no answer, left voicemail, or wrong or invalid number; for text and email, sent, client replied, or failed to deliver; for in person, and for every incoming contact, always reached, with no choice offered;
- **Note**: optional free text of at most 1000 characters; a blank note SHALL be stored as no note.

Direction, with, method, purpose and outcome SHALL be dropdowns, in a grid with the contact time, the note and the button. The grid SHALL have as many columns as the form's own width can hold without cutting a choice short: at most three in a window wider than 800 px, at most two at 800 px or less, and one in a form 480 px wide or less. Direction and method SHALL start on their defaults; with, purpose and outcome SHALL start at "Choose". When no outcome is offered, no outcome dropdown SHALL show. The same form SHALL be used on the Contacts tab, in Follow-up tasks, in the office drawer and for editing an entry. The stored values SHALL be the keys `outgoing`, `incoming`; `phone`, `text`, `email`, `in_person`, `video`; `go_over_return`, `ask_question`, `request_documents`, `schedule_appointment`, `other`; `reached`, `no_answer`, `left_voicemail`, `wrong_number`, `sent`, `replied`, `failed`. The database SHALL refuse an entry that breaks any of these rules. Logging a contact SHALL NOT change the case's stage, revision or history, and SHALL send the client nothing.

#### Scenario: Each staff persona logs a contact
- **WHEN** Alex, Morgan and Sam each log a phone call on a case in a different stage
- **THEN** each entry shows its contact time and the persona's name, and none of them typed the name or the logged-at time

#### Scenario: The defaults
- **WHEN** a persona opens the Log contact form
- **THEN** "We contacted" and "Phone" are already chosen, the contact time is now in New York time, and with, purpose and outcome read "Choose"

#### Scenario: Outcomes follow the method
- **WHEN** a persona chooses "Text"
- **THEN** the outcome choices are Sent, Client replied and Failed to deliver
- **AND WHEN** the persona chooses "In person"
- **THEN** no outcome is offered, and the entry is stored as reached

#### Scenario: An incoming contact is reached
- **WHEN** a persona logs that the client phoned in
- **THEN** no outcome is offered, the entry is stored as reached, and the database refuses an incoming entry with any other outcome

#### Scenario: A contact time in the past
- **WHEN** a persona logs a call that happened yesterday at 2:10 PM, setting the contact time
- **THEN** the entry's contact time is yesterday 2:10 PM in New York time, and its logged-at time is now

#### Scenario: Required choices
- **WHEN** a persona leaves purpose or a shown outcome unchosen, or picks "Other" with no name
- **THEN** the entry is not logged, and the database refuses the same entry sent directly

#### Scenario: Logging leaves the case alone
- **WHEN** Sam logs a contact on a case that Alex has open in another window
- **THEN** the case's revision is unchanged and Alex's open forms raise no conflict

#### Scenario: A private draft cannot be logged on
- **WHEN** a persona logs a contact on a case that is a client's private draft
- **THEN** the database refuses it as not found

### Requirement: Staff screens have no persona picker or sample controls
A `staff` account SHALL get the staff screens: the work board, the case pages and the office screens its capabilities allow. Its screens SHALL NOT show a persona picker, "Reset the sample cases" or "Load a sample checkpoint". The side menu SHALL show the staff member's person name: "Signed in as <name>" on the setup screen, and the name under My profile everywhere else. The case page SHALL NOT repeat it. A staff window SHALL never save or restore a chosen persona, and SHALL ignore one left in its browser storage. Staff screens SHALL stay in English whatever language the browser chose. No account SHALL be offered a persona picker, a sample reset or a checkpoint.

#### Scenario: A staff member signs in
- **WHEN** Riley Park signs in with a staff account
- **THEN** the work board opens with "Riley Park" under My profile in the side menu, with no "Acting as" buttons and no reset or checkpoint controls

#### Scenario: A leftover persona in browser storage
- **WHEN** a browser whose storage still holds a persona chosen as Sam, left by an earlier version of the app, signs in as staff member Riley
- **THEN** Riley's window acts as Riley, never as Sam

## ADDED Requirements

### Requirement: Staff lists name each case by client number and name
The client cell of each row for a case on the work board, Follow-ups and All cases SHALL show the client number and then the primary taxpayer's name as the link that opens the case. A case with no name SHALL read "No name yet" as its link. A case with no client number yet SHALL say so as it does today. The Application ID SHALL NOT be in the row. A help request with no case SHALL show the name or words it shows today.

#### Scenario: A named case
- **WHEN** client #1044 is Wei Chen
- **THEN** the row reads "#1044" then "Wei Chen", and pressing the name opens the case

#### Scenario: No name yet
- **WHEN** a case has no first or last name for its primary taxpayer
- **THEN** the link reads "No name yet" and opens the case

### Requirement: The work board finds a case from one small box
The work board SHALL have a search box with a magnifier button inside it and no separate Find button. Enter or the magnifier SHALL search. It SHALL accept a client number of the current season or an Application ID, and SHALL find a case in any stage, whether or not a tab lists it. While a search is on, the board SHALL say "Search results" and offer Clear search.

#### Scenario: A closed case
- **WHEN** a volunteer types a closed case's Application ID and presses Enter
- **THEN** the case shows under "Search results"

#### Scenario: The magnifier
- **WHEN** they type "1044" and press the magnifier
- **THEN** this season's client #1044 shows

### Requirement: The case page says whose case it is and where it stands
The case page's title SHALL be the client number and the primary taxpayer's name, or "No name yet", with a link above it back to the list the person came from: "Work board", "Follow-ups", "All cases" or "Volunteers". When that list is not one they can open now, it SHALL lead to their own board.

Under the title, a card SHALL show the stage, the progress summary (capability `case-lifecycle`), and on one line the preparer, the reviewer, the case's labels and the Application ID. A person whose account is not linked to a volunteer SHALL be told so there.

#### Scenario: Back to All cases
- **WHEN** an admin opens a case from All cases with a filter on, then presses the link back
- **THEN** All cases shows with the same filter

#### Scenario: After a reload
- **WHEN** they reload the case page first
- **THEN** the link still reads "All cases"

#### Scenario: The Application ID
- **WHEN** a staff member opens a case
- **THEN** its Application ID is in the card

### Requirement: The Overview starts with the next step and states each fact once
A volunteer's Overview SHALL show "Your next step" first. One "Case details" card SHALL then hold the intake checks, when the case was updated, the return version, who prepared it, the preparation milestones and the review. It SHALL show only what has happened; a case waiting for a reviewer SHALL say so, and that it can't be someone who prepared the return. Every review attempt, questionnaire, correction and Download Exit Form SHALL show once it exists. The office's Overview SHALL keep every office panel. While a return is being prepared, the volunteer's Overview SHALL say that it is prepared in TaxSlayer.

#### Scenario: A case nobody has started
- **WHEN** a volunteer opens an unclaimed case
- **THEN** Case details names no preparation version, no milestone and no review

#### Scenario: Two review attempts
- **WHEN** a case was sent back once and then approved
- **THEN** both attempts show with their questionnaires, and Download Exit Form shows on the approved one

### Requirement: Intake answers fold by section
The Intake answers tab SHALL keep every question in its full wording, in the same order, one per row, with the answer in a fixed column beside the question at 17 px; at 800 px or less the answer SHALL be under its question. Each intake step SHALL be a section that folds, and every section SHALL be folded when a case is first opened. A section's title SHALL say how many of its answers are "Not sure", when any are, and those rows SHALL be shaded. Open all and Close all SHALL open and fold every section. Opened sections SHALL stay open while the person moves between that case's tabs and through live updates. A required question with no answer SHALL read "Not answered". A sub-heading that repeats its section's title SHALL NOT show.

#### Scenario: First opened
- **WHEN** a staff member opens a case's Intake answers with two "Not sure" answers under Income
- **THEN** every section is folded, and Income's title says "2 not sure"

#### Scenario: Between tabs
- **WHEN** they open Income, go to Documents and come back
- **THEN** Income is still open

#### Scenario: Another case
- **WHEN** they then open another case
- **THEN** its sections are all folded

### Requirement: Each document is one row with its status as a menu
The document checklist SHALL show each document as one row, with whose it is under its name. For a person who may set documents, the next step SHALL stay a visible button: Mark received, then Mark verified. The status SHALL be a menu holding the row's other actions, including undo and Move, and each refused action SHALL keep its reason. For anyone else the status SHALL be plain text. The list SHALL mark a document only when it is maybe needed, optional or moved up by the office. "Asked by" and the reported time SHALL stay.

#### Scenario: Receiving a document
- **WHEN** a preparer presses Mark received on a row
- **THEN** its status reads Received, its visible button reads Mark verified, and focus stays on the row

#### Scenario: Undoing
- **WHEN** they open that row's status menu
- **THEN** it offers the step back

#### Scenario: Someone who may not set documents
- **WHEN** a volunteer who is not on the case opens its Documents tab
- **THEN** each status is text and no menu shows
