## ADDED Requirements

### Requirement: Deactivate never deadlocks with the person's own calls
Every database call that takes the workspace lock SHALL take it before it locks the caller's own membership. Deactivate SHALL therefore never fail with a deadlock (40P01) against a call of the deactivated person's own, for example an Admin-role volunteer's admin call, an invited volunteer's site check, or their check-in. Whichever takes the workspace lock first SHALL finish first. A call of the person's own that waited behind Deactivate SHALL be refused with `FORBIDDEN`, writing nothing.

#### Scenario: Deactivate first
- **WHEN** a site coordinator deactivates a volunteer with the Admin role while that volunteer's adding of a volunteer to the Roster is waiting for the workspace lock
- **THEN** the account is deactivated, the add is refused with `FORBIDDEN`, and neither call fails with a deadlock

#### Scenario: The person's call first
- **WHEN** a volunteer with the Admin role adds a volunteer to the Roster, and a site coordinator's Deactivate of them waits for the workspace lock behind it
- **THEN** the volunteer is added, the account is then deactivated, and neither call fails with a deadlock
