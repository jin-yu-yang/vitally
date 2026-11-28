## MODIFIED Requirements

### Requirement: Pressing the switch on a list or a case keeps the person in place
Pressing the side that is not pressed SHALL switch the window. On Follow-ups or the Work board, it SHALL show the other side's home. On a case page, it SHALL show the same case as the other side's case page, on its Overview tab. On a case page that holds unsaved input, the window SHALL first ask to leave, as every other way out of a case page does (capability `staff-case-work`, "Every way out of a case page that would drop unsaved input asks first"), and SHALL switch only when the person leaves. Pressing the side that is already pressed SHALL do nothing.

#### Scenario: On a case page
- **WHEN** an Admin who is also a Reviewer, on the office side on a case's Contacts tab, presses Cases
- **THEN** the same case shows as the volunteer case page on its Overview tab

#### Scenario: On a case page with unsaved input
- **WHEN** an Admin who is also a Reviewer, on the office side, has typed half a contact note on a case's Contacts tab and presses Cases
- **THEN** the "Leave without saving?" dialog opens; Keep editing keeps the office side, the Contacts tab and the half note, with the keyboard back on Cases; and Leave and discard shows the same case as the volunteer case page on its Overview tab

#### Scenario: The pressed side
- **WHEN** they press Cases while Cases is already pressed
- **THEN** nothing changes
