## MODIFIED Requirements

### Requirement: Every dialog is classified by the capability it needs
Every dialog SHALL be in exactly one category: an effective capability (`admin`, `followup`, `assist` or `review`), the roster-ceiling dialogs, or the dialogs that need no capability. The last are the client dialogs Help, Regenerate, Print and Withdraw, and the two Leave without saving dialogs (Add a case and a case page), which call no RPC. A dialog that needs no capability SHALL never be replaced.

#### Scenario: Every dialog is classified
- **WHEN** the dialog keys are listed
- **THEN** each is in exactly one category, and a new key in none of them fails the check

#### Scenario: Leaving a case page needs no capability
- **WHEN** the dialog keys are listed
- **THEN** the leave-a-case-page dialog is among the dialogs that need no capability
