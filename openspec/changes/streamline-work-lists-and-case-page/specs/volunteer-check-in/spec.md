## RENAMED Requirements

- FROM: `### Requirement: Cleared staff windows show a check-in strip`
- TO: `### Requirement: Cleared staff windows show a check-in control beside the page title`

## MODIFIED Requirements

### Requirement: Cleared staff windows show a check-in control beside the page title
Every staff screen in a cleared window SHALL show a check-in control to the right of the page title when `canCheckIn` is true; at 800 px or less it SHALL be one line under the title. The control SHALL be outside the sidebar, so collapsing the sidebar does not hide it. It SHALL read:
- with no open check-in today, a "Check in" button, and beside it "Your shift: " with the caller's own shifts today (for example "Your shift: 1–5 pm") when they have one;
- with one, "Checked in since <time>" (for example "Checked in since 9:52 am", New York time) and a "Check out" button.

Pressing either button SHALL send its request at once, without asking first. The button SHALL be busy until the answer. A refusal with `ALREADY_CHECKED_IN` or `NOT_CHECKED_IN` SHALL re-read the caller's check-in state and redraw, with no error message.

The shifts SHALL come from the read My profile already uses. When it fails or has not answered, the control SHALL show no shift text and no error.

The control SHALL re-read:
- on sign-in and window restore;
- when the window regains focus;
- when one of the caller's own check-ins changes in another window or device;
- when a clearance re-read changes whether the caller is cleared.

An uncleared window, the setup screen and client screens SHALL have no check-in control. At 390 px wide the control SHALL cause no sideways scroll, and its button SHALL be at least 44 px tall. Staff screens SHALL be English only.

#### Scenario: Checking in from a phone
- **WHEN** a cleared preparer opens ViTally on a 390 px screen with the sidebar collapsed, and presses Check in at 9:52 am
- **THEN** the control under the title reads "Checked in since 9:52 am" with a Check out button, and the page has no sideways scroll

#### Scenario: Another device
- **WHEN** a volunteer has ViTally open on a laptop and checks in on their phone
- **THEN** the laptop's control shows "Checked in since …" and Check out without a reload

#### Scenario: Checking out
- **WHEN** a checked-in volunteer presses Check out
- **THEN** no confirmation is asked, and the control shows Check in again

#### Scenario: An uncleared volunteer
- **WHEN** a staff member who is not cleared signs in and sees the setup screen
- **THEN** there is no check-in control

#### Scenario: A shift today
- **WHEN** a volunteer with a shift today from 1 pm to 5 pm opens the work board
- **THEN** "Your shift: 1–5 pm" shows beside Check in

#### Scenario: No shift today
- **WHEN** a volunteer has no shift today
- **THEN** only the Check in button shows
