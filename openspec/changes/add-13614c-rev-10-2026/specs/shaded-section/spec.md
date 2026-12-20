## RENAMED Requirements

- FROM: `### Requirement: The shaded section has 106 fields in every form`
- TO: `### Requirement: The shaded section's fields follow the case's tax year`

## MODIFIED Requirements

### Requirement: The shaded section's fields follow the case's tax year
The system SHALL treat as the shaded section ("To be completed by certified volunteer", "Must be completed by certified volunteer" from Rev. 10-2026) the fields of the Form 13614-C for the case's tax year (capability `case-tax-year`).

For tax year 2025 (Rev. 10-2025) these SHALL be exactly 106 fields:
- on page 1, five cells for each of household rows 1 to 4: qualifying child or dependent, provided more than 50% of own support, had less than $5,200 of income, taxpayer provided more than 50% of support, and taxpayer paid more than half the cost of maintaining a home;
- on page 2, the 47 Income to be included fields and their notes;
- on page 3, the Standard or itemized deductions, Expenses to report, and Information to report fields, and each block's notes.

For tax year 2026 (Rev. 10-2026) these SHALL be exactly 103 fields: the same, except that the household cell reads less than $5,300 of income; that 1099-MISC, its count, Other income reported elsewhere, the energy-efficient home improvement credit, the vehicle credit and the VIN are gone; and that Qualified overtime, its count, and 1098-VLI are added.

Each field SHALL have one stable key. The same key SHALL name the field in the English, Simplified Chinese and Traditional Chinese forms of its tax year, whatever the form's own field name; the field SHALL be the one beside the key's printed label. A key SHALL never name a field with a different meaning in another tax year: a field whose meaning changed SHALL get a new key.

#### Scenario: Every key names a field in all three forms
- **WHEN** the tax year's keys are looked up in that year's English, Simplified Chinese and Traditional Chinese 13614-C forms, for 2025 and for 2026
- **THEN** every key names exactly one field in each form, and no shaded field of any form is left without a key

#### Scenario: The one name that differs
- **WHEN** the energy-efficient home improvement box is looked up for tax year 2025
- **THEN** its key names `informationToReport[0].efficientHomeImprovement[0].efficientHomeImprovement[0]` on the English form and `informationToReport[0].efficientHomeImprovement[0]` on both Chinese forms

#### Scenario: The W-2 count in Simplified Chinese, 2026
- **WHEN** the W-2 count and the qualified overtime count are looked up in the 2026 Simplified Chinese form
- **THEN** the W-2 count names `incomeIncluded[0].formW2sNumber[1]` and the overtime count names `incomeIncluded[0].formW2sNumber[0]`, each beside its own printed label

#### Scenario: 1098-VLI is a new key
- **WHEN** the 1098-VLI box is looked up for tax year 2026
- **THEN** its key is not the 2025 vehicle credit's key

### Requirement: Shaded values follow the rules of their field
A saved shaded section SHALL hold only filled values. A field left blank SHALL be absent, and a checkbox SHALL be stored only when ticked. Each value SHALL follow its field's rule, or the save SHALL be refused with `VALIDATION`, changing nothing:
- a household cell: Yes, No or N/A. Typed `Y`, `yes`, `N`, `no`, `N/A` or `NA`, in any case, SHALL be read as one of them;
- a checkbox: ticked. A pair's Yes and No SHALL NOT both be ticked. The pairs are itemized last year, capital loss carryover, alimony excluded from income, and alimony payments as an adjustment to income;
- a count ("#"): a whole number from 0 to 99;
- an amount ("$"): a whole number of dollars from 0 to 999999, with up to two decimal places. A `$` and commas SHALL be ignored when it is read;
- the VIN: 1 to 17 letters and digits;
- the year disallowed: a four-digit year from 2000 through the year before the case's season (the workspace's current season if the case has none);
- the reason disallowed: 1 to 120 characters;
- each block's notes: 1 to 500 characters, line breaks allowed.

Text MAY be in any language. A key outside the case's tax year's shaded fields SHALL be refused. A household cell SHALL be refused on a row with no household member. The browser SHALL apply these rules before sending and SHALL name the field it refuses. The database SHALL remain the authority. A section stored under a key of another tax year SHALL stay stored as it is.

#### Scenario: A typed answer is read as its value
- **WHEN** the preparer types `y` in row 1's qualifying child cell and `n/a` in its own support cell, and saves
- **THEN** the saved section holds Yes and N/A for those cells

#### Scenario: A word that isn't Yes, No or N/A
- **WHEN** the preparer types `maybe` in row 1's qualifying child cell and saves
- **THEN** the save is refused, the browser names that cell, and nothing is stored

#### Scenario: Both Yes and No
- **WHEN** the preparer ticks both Yes and No for "Itemized last year" and saves
- **THEN** the save is refused with `VALIDATION`, and the stored section is unchanged

#### Scenario: An amount with a dollar sign
- **WHEN** the preparer enters `$1,250.50` as the refund amount and saves
- **THEN** the saved section holds `1250.50`

#### Scenario: A count out of range
- **WHEN** the preparer enters `120` as the number of W-2s and saves
- **THEN** the save is refused with `VALIDATION`

#### Scenario: A year in the case's own season
- **WHEN** the preparer enters 2026 as the year disallowed on a case whose season is 2026
- **THEN** the save is refused with `VALIDATION`, and 2025 is accepted

#### Scenario: A row with no household member
- **WHEN** the preparer fills a row 3 cell on a case whose household has two members, and saves
- **THEN** the save is refused with `VALIDATION`, and the browser names row 3

#### Scenario: A note in Chinese
- **WHEN** the preparer writes "收入说明：一份 W-2" in the income notes and saves
- **THEN** the note is stored as typed

#### Scenario: A key from the other tax year
- **WHEN** a save on a case whose tax year is 2026 holds the 1099-MISC count, or a save on a case whose tax year is 2025 holds the qualified overtime count
- **THEN** the save is refused with `VALIDATION`, and the stored section is unchanged

#### Scenario: An uploaded editing copy of another tax year
- **WHEN** the preparer of a case whose tax year is 2026 uploads an editing copy made for tax year 2025, with the 1099-MISC box ticked
- **THEN** the whole copy is refused with "1099-MISC is not on the tax year 2026 form. This copy is for another tax year: download the copy from this case and fill that one.", and nothing is saved

#### Scenario: Qualified overtime in 2026
- **WHEN** the preparer ticks Qualified overtime and enters 3 as its count on a case whose tax year is 2026, and saves
- **THEN** the saved section holds both

### Requirement: The editing copy keeps only the shaded fields fillable
The system SHALL make an editing copy of the English 13614-C of the case's tax year for the case's preparer. It SHALL show the client's answers as the draft does, and SHALL keep exactly that tax year's shaded fields fillable (106 for 2025, 103 for 2026), already holding the saved values on the visible section. A household cell stored on a row that is not visible SHALL NOT be filled in. Every other field SHALL be flattened. The copy SHALL be built for any client answers the draft supports, including names and addresses in Chinese, and with saved notes in Chinese. The editing copy SHALL never be uploaded or stored.

#### Scenario: Only the shaded fields are fillable
- **WHEN** the editing copy is built for a case whose tax year is 2025
- **THEN** it has exactly 106 form fields, the shaded ones, and the client's answers are drawn on the pages

#### Scenario: The 2026 copy
- **WHEN** the editing copy is built for a case whose tax year is 2026
- **THEN** it is built on `f13614c-2026.pdf` and has exactly 103 form fields, the shaded ones

#### Scenario: A client with a Chinese name
- **WHEN** the editing copy is built for a client whose first name is "美玲" and whose saved income note is in Chinese
- **THEN** it builds without an error, with exactly that tax year's shaded fields fillable

#### Scenario: Hidden cells are not prefilled, so Save still works
- **WHEN** the editing copy is built for a case whose stored section holds a row 1 cell and W-2s ticked, after the client changed the household answer to No
- **THEN** row 1's cells are empty and W-2s is ticked
- **AND** pressing Save without changes is accepted
