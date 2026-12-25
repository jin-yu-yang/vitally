## RENAMED Requirements

- FROM: `### Requirement: The case pool filters by label`
- TO: `### Requirement: All cases filters by label`

## MODIFIED Requirements

### Requirement: Staff see a case's labels where they work
A case's active labels SHALL show as chips, sorted by name, in three places:
- in the staff case header, after the stage badge and the people;
- on the work board, under the client's name;
- in the admin's All cases, under the client's name.

Each chip SHALL show the label's name in its color's tokens. A case with no labels SHALL show no chip and no empty space for one.

#### Scenario: The three places
- **WHEN** case #093 carries City Tax
- **THEN** a City Tax chip in sky shows in its case header, under the client's name on the work board, and under it in All cases

#### Scenario: A rename shows everywhere
- **WHEN** an admin renames City Tax while another staff window shows the work board
- **THEN** that window shows the new name on every chip without a reload

### Requirement: All cases filters by label
The admin's All cases SHALL have a single-choice label filter menu. Its options SHALL be:
- `Any label` (the default);
- each workspace label, by name;
- `No label`.

The filter SHALL behave like the other filter menus there:
- choosing a label SHALL show only cases carrying it;
- `No label` SHALL show only cases with no active label;
- the stage menu's counts SHALL follow the filter;
- "Clear" SHALL reset it to `Any label`.

#### Scenario: Filtering by a label
- **WHEN** an admin chooses Multi-state in the label menu
- **THEN** the list shows only cases carrying Multi-state, and "Showing N of M cases" counts them

#### Scenario: No label
- **WHEN** an admin chooses `No label`
- **THEN** the list shows only cases with no active label

#### Scenario: Clearing
- **WHEN** an admin has chosen a label and presses "Clear"
- **THEN** the label menu shows `Any label` and every case is shown
