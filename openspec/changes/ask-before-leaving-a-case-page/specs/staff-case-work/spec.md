## ADDED Requirements

### Requirement: Every way out of a case page that would drop unsaved input asks first
On a staff case page, on either side, every way out that would drop unsaved input SHALL first open the "Leave without saving?" dialog: "What you typed on this case is not saved yet. If you leave now, it is lost.", with "Leave and discard" and "Keep editing". The ways out include the Office / Cases switch, Switch to Cases and every sidebar link. Leave and discard SHALL go where the pressed control leads. Sign out SHALL still leave without asking.

#### Scenario: A sidebar link with a half-typed contact note
- **WHEN** a staff member has typed half a contact note on a case's Contacts tab and presses Work board in the sidebar (Follow-ups on the office side)
- **THEN** the "Leave without saving?" dialog opens, and the case page stays behind it

#### Scenario: Leave and discard
- **WHEN** they press Leave and discard
- **THEN** the Work board shows, and opening the case again shows an empty note box

#### Scenario: Switching back after Leave and discard
- **WHEN** an Admin who is also a Reviewer leaves the office case page with a half note through Switch to Cases and Leave and discard, then presses Office
- **THEN** the office case page's note box is empty

#### Scenario: Switch to Cases with unsaved input
- **WHEN** an Admin who is also a Reviewer has typed half a contact note on the office case page and presses Switch to Cases on its Overview
- **THEN** the "Leave without saving?" dialog opens; and Leave and discard shows the same case as the volunteer case page on its Overview tab

#### Scenario: Sign out does not ask
- **WHEN** a staff member with a half-typed contact note presses Sign out
- **THEN** Sign out leaves without asking: no dialog opens, and they are signed out

### Requirement: Unsaved input on a case page is what was typed and not sent
Unsaved input on a case page SHALL be any entry on that case that was typed or ticked but not sent. An entry SHALL count if it differs from the field's saved value (blank when nothing is saved); a box SHALL count if its tick differs from its saved state. A blank box typed into and emptied again, a saved value typed back as it was, or a tick undone SHALL NOT count. With no unsaved input, every way out SHALL leave at once, without the dialog.

#### Scenario: Nothing typed
- **WHEN** a staff member on a case page has typed nothing and presses My profile
- **THEN** My profile shows without a dialog

#### Scenario: Typed and emptied again
- **WHEN** a staff member types into a blank contact note, deletes it all, and presses Work board
- **THEN** the Work board shows without a dialog

#### Scenario: A saved value emptied
- **WHEN** a staff member deletes the whole of a saved best-time note and presses Work board
- **THEN** the "Leave without saving?" dialog opens

#### Scenario: Typed back to the saved value
- **WHEN** a staff member edits a saved best-time note and then types it back exactly as saved, and presses Work board
- **THEN** the Work board shows without a dialog

### Requirement: Keep editing leaves the case page as it was
Keep editing SHALL close the leave dialog and keep the window on the same side, case page and tab, with the unsaved input as it was. The keyboard SHALL return to the control that was pressed, found again on the redrawn page by what it does and what it belongs to (the Office or Cases side, the Switch to Cases line), and SHALL go to the main content only when that control is gone.

#### Scenario: Keep editing
- **WHEN** a staff member with half a contact note pressed Work board and then presses Keep editing
- **THEN** the dialog closes, the Contacts tab still shows the half note, and the keyboard is back on the Work board link
