## ADDED Requirements

### Requirement: Removing a volunteer never deadlocks with the volunteer's own calls
Every database call that takes the workspace lock SHALL take it before it locks the caller's own membership. A removal from the roster SHALL therefore never fail with a deadlock (40P01) against a call of the removed volunteer's own. This covers their check-in, their check-out, and, for a volunteer with the Admin role, their admin calls. Whichever takes the workspace lock first SHALL finish first. A call of theirs that waited behind the removal SHALL be refused, writing nothing.

#### Scenario: An Admin-role volunteer adds a volunteer to the Roster while being removed
- **WHEN** a volunteer with the Admin role adds a volunteer to the Roster while a site coordinator's removal of them holds the workspace lock
- **THEN** the removal lands and deactivates their account, the add is refused with `FORBIDDEN`, and neither call fails with a deadlock

#### Scenario: The volunteer's call comes first
- **WHEN** a volunteer's own check-in takes the workspace lock before a removal of them
- **THEN** the check-in lands first, the removal lands after it, and neither call fails with a deadlock
