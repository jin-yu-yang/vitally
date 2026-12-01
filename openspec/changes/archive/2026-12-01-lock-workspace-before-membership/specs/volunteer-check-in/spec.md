## ADDED Requirements

### Requirement: A check-in or check-out racing the person's removal never deadlocks
`vitally_check_in` and `vitally_check_out` SHALL take the workspace lock before they lock the caller's membership. A check-in or check-out sent while a removal of the same person is in progress SHALL never fail with a deadlock (40P01). Whichever takes the workspace lock first SHALL finish first. A call that waited behind a removal that deactivated the caller's account SHALL be refused with `FORBIDDEN`, writing nothing and storing no receipt.

#### Scenario: A volunteer checks in while being removed
- **WHEN** a cleared preparer presses Check in while a site coordinator's removal of them holds the workspace lock
- **THEN** the removal lands, the check-in is refused with `FORBIDDEN`, neither call fails with a deadlock, and the preparer has no open check-in

#### Scenario: A volunteer checks out while being removed
- **WHEN** a checked-in preparer presses Check out while a site coordinator's removal of them holds the workspace lock
- **THEN** the removal lands and checks out their open check-in, the check-out is refused with `FORBIDDEN`, and neither call fails with a deadlock

#### Scenario: The check-in comes first
- **WHEN** a cleared preparer's check-in takes the workspace lock before a removal of them
- **THEN** the check-in lands, the removal then checks it out (recorded as closed by the removal), and neither call fails with a deadlock

#### Scenario: The check-out comes first
- **WHEN** a checked-in preparer's check-out takes the workspace lock before a removal of them
- **THEN** the check-out lands, the removal closes nothing, and neither call fails with a deadlock

### Requirement: Whether a caller can check in is decided under the workspace lock
`vitally_check_in` and `vitally_check_out` SHALL test whether the caller can check in (cleared, with a current-season roster entry) after they take the workspace lock. A site coordinator's check-in that waited behind their own removal SHALL be refused with `NOT_CLEARED`, writing nothing and storing no receipt.

#### Scenario: A site coordinator checks in while being removed
- **WHEN** a cleared site coordinator presses Check in while another site coordinator's removal of them holds the workspace lock
- **THEN** the removal lands, the check-in is refused with `NOT_CLEARED`, no receipt is stored, and the removed site coordinator has no open check-in

#### Scenario: A site coordinator checks in just before being removed
- **WHEN** a cleared site coordinator's check-in takes the workspace lock before another site coordinator's removal of them
- **THEN** the check-in lands, the removal then checks it out (recorded as closed by the removal), their account stays active, and neither call fails with a deadlock
