## ADDED Requirements

### Requirement: Each form's boxes are mapped by their printed labels
ViTally's field map for each tax year and language SHALL name the field that sits beside the printed label the answer means, whatever the field's name or tooltip says. Every field the map names SHALL exist in its form with the expected type, and no box SHALL be ticked for an option or question that form doesn't have. For a Yes to the vehicle event on a Rev. 10-2026 form, "Purchased a new vehicle" SHALL be ticked.

#### Scenario: The English gig income No
- **WHEN** staff open the English draft for a tax-year-2026 case whose client answered Yes to contract income, Yes to a loss last year and No to gig income
- **THEN** the loss question's Yes and the gig income question's No are ticked, and nothing else in those two rows

#### Scenario: Balance due Other in Traditional Chinese
- **WHEN** staff open the Traditional Chinese draft for a tax-year-2026 case whose client chose Other and typed "現場付款"
- **THEN** the Other box beside the balance-due question is ticked and the "specify" box holds "現場付款"

#### Scenario: Two states in Simplified Chinese
- **WHEN** staff open the Simplified Chinese draft for a tax-year-2026 case whose client answered Yes to living in two or more states
- **THEN** the Yes box beside that question is ticked, not a box of the question about being claimed as a dependent

### Requirement: The consent page and Additional Comments follow each form
The draft SHALL fill Form 15080 only when the client consented, on whichever page and under whichever field names that form's Form 15080 has, and SHALL take every field's page from the form itself, not from the field's name. Additional Comments SHALL be the field that form uses for it.

#### Scenario: English Form 15080 in 2026
- **WHEN** staff open the English draft for a tax-year-2026 case whose client consented and signed Form 15080
- **THEN** the signatures and dates are on the Form 15080 page, and page 1 holds none of them

#### Scenario: No consent
- **WHEN** staff open the Simplified Chinese draft for a tax-year-2026 case whose client did not consent
- **THEN** the Form 15080 page is blank

#### Scenario: Long notes in Simplified Chinese
- **WHEN** staff open the Simplified Chinese draft for a tax-year-2026 case with additional notes longer than the box
- **THEN** the notes begin in that form's Additional Comments box and continue on a continued page

## MODIFIED Requirements

### Requirement: The draft uses the form for the case's tax year
The draft Form 13614-C SHALL be built on the form files for the case's tax year (capability `case-tax-year`), in the chosen language (English, Simplified or Traditional Chinese). ViTally SHALL hold the form files, their pinned SHA-256 hashes and their field map per tax year and per language: tax year 2025 (Rev. 10-2025) and tax year 2026 (Rev. 10-2026). A form file whose SHA-256 differs from its pin SHALL fail the unit tests. When the case's tax year has no form, the draft SHALL NOT be built and no form file SHALL be fetched; the draft tab, and the preparer's editing copy, SHALL instead say "This year's Form 13614-C isn't in ViTally yet. Ask the person who maintains ViTally." (ViTally 还没有今年的 13614-C 表。请联系负责维护 ViTally 的人。, and its generated 繁體).

#### Scenario: A season-2026 case
- **WHEN** staff open the English draft for a case whose season is 2026
- **THEN** it is built on `f13614c-2025.pdf`, and its fields are exactly what they were before this change

#### Scenario: A season-2027 case
- **WHEN** staff open the Traditional Chinese draft for a case whose season is 2027
- **THEN** it is built on `f13614ct-2026.pdf`

#### Scenario: A season-2028 case
- **WHEN** staff open the draft for a case whose season is 2028
- **THEN** the draft tab says "This year's Form 13614-C isn't in ViTally yet. Ask the person who maintains ViTally.", and no form file is fetched

#### Scenario: The editing copy of a season-2027 case
- **WHEN** a preparer asks for the editing copy of a case whose season is 2027
- **THEN** it is built on `f13614c-2026.pdf`

#### Scenario: The editing copy of a season-2028 case
- **WHEN** a preparer asks for the editing copy of a case whose season is 2028
- **THEN** it is refused with the same sentence
