## REMOVED Requirements

### Requirement: Taxpayer names show only on the admin-only Workload
**Reason**: Staff recognize returning clients by name, and every cleared staff member can already open every case. Approved on 2026-12-25.
**Migration**: None. The lists name the client from data they already read; who can read a case is unchanged.

## ADDED Requirements

### Requirement: Staff lists and the Workload show the primary taxpayer's name
The primary taxpayer's name SHALL show in the Workload's case lists, in its Assign/Reassign drawer, on the work board, in All cases, in the office queue and in the case page's title. The Workload SHALL stay a cleared admin's only. No client SHALL see another client's name. Who can read case data SHALL NOT change.

#### Scenario: The board names the client
- **WHEN** a preparer opens the work board, and a listed case's primary taxpayer is Wei Chen
- **THEN** the row shows "Wei Chen"
