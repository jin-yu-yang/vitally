# draft-13614c Specification

## Purpose
What the draft Form 13614-C, which ViTally fills from a client's intake answers for the volunteer, shows: which answers go into which fields on the form, when the spouse's lines are filled, and how a household member's name reads on the dependents rows and in Additional Comments.

## Requirements

### Requirement: A household member's name on the draft shows first, middle and last name
On the draft Form 13614-C, each household member's name SHALL read first, middle and last name, with the full middle name, separated by single spaces and skipping any part that is empty. This SHALL hold on the dependents row (`nameFirstLast`, rows 1–4) and on the Additional Comments line for every member past row 4. The taxpayer's and spouse's middle initials at the top of the form SHALL be unchanged.

#### Scenario: A member with a middle name
- **WHEN** the draft is built for a household member with first name "Ana", middle name "Mei" and last name "Lin"
- **THEN** that member's dependents row name reads "Ana Mei Lin"

#### Scenario: A member without a middle name
- **WHEN** the draft is built for a household member with first name "Ana", last name "Lin" and no middle name
- **THEN** that member's dependents row name reads "Ana Lin"

#### Scenario: A member past row 4
- **WHEN** the draft is built for five household members and the fifth has first name "Eva", middle name "Q" and last name "Lin"
- **THEN** the Additional Comments line for that member gives the name as "Eva Q Lin"

### Requirement: The draft's not-sure lines quote the wording the client saw
When the draft Form 13614-C lists a question answered "Not sure" in Additional Comments, it SHALL quote the question in the wording that application's client saw. The rule is "filing with the spouse possible": married, or widowed with the spouse's death in the tax year. When filing with the spouse isn't possible, the line SHALL use the wording without a spouse. When it is possible, the line SHALL use the wording with the spouse.

Years in this requirement follow the case's tax year (capability `case-tax-year`); the scenarios below are for a case whose tax year is 2025.

#### Scenario: An unmarried client unsure whether someone can claim them
- **WHEN** the draft is built for a never-married client who answered Q5.2 "Not sure"
- **THEN** the Additional Comments line quotes "Can anyone else (such as a parent or adult child) claim you as a dependent on their tax return?"

#### Scenario: A married client unsure whether someone can claim them
- **WHEN** the draft is built for a married client who answered Q5.2 "Not sure"
- **THEN** the Additional Comments line quotes "Can anyone else (such as a parent or adult child) claim you or your spouse as a dependent on their tax return?"

#### Scenario: A client whose spouse died in 2025
- **WHEN** the draft is built for a widowed client whose spouse died in 2025 and who answered Q5.2 "Not sure"
- **THEN** the Additional Comments line quotes the wording with the spouse

### Requirement: The draft's spouse lines appear only when a joint return is possible
The draft Form 13614-C SHALL fill the spouse's name, middle initial, date of birth and job title only when filing with the spouse is possible: married, or widowed with the spouse's death in the tax year. For a widowed client, it SHALL tick the widowed box and fill the year of the spouse's death. For a widowed client whose spouse died in one of the two years before the tax year, the spouse lines SHALL stay empty, even though the intake asked for the spouse's name and date of birth.

Years in this requirement follow the case's tax year (capability `case-tax-year`); the scenarios below are for a case whose tax year is 2025.

#### Scenario: A spouse who died in 2025
- **WHEN** the draft is built for a widowed client whose spouse, Wei Lin, died in 2025
- **THEN** the widowed box is ticked, the year reads 2025, and the spouse's first name reads "Wei"

#### Scenario: A spouse who died in 2024
- **WHEN** the draft is built for a widowed client whose spouse, Wei Lin, died in 2024
- **THEN** the widowed box is ticked, the year reads 2024, and the spouse's name lines are empty

### Requirement: The draft shows the preparer's shaded section
When the case has a saved shaded section (capability `shaded-section`), the staff draft Form 13614-C SHALL show its values in the English, Simplified Chinese and Traditional Chinese forms:
- each household cell SHALL read Yes, No or N/A, in English on every form;
- each ticked checkbox SHALL be ticked;
- counts, amounts, the VIN, the year and the reason SHALL read as saved. An amount SHALL have no dollar sign.

A household cell SHALL be printed only on a visible household row (`shaded-section` rule "Household cells follow the household the client shows"). A cell stored on a row that is not visible SHALL stay empty on the draft. Text in Chinese SHALL be printed as typed. A field left blank SHALL stay empty. Household members past row 4 SHALL keep their Additional Comments lines unchanged. A case with no saved section SHALL have a draft that is unchanged by this requirement.

#### Scenario: The values in every form
- **WHEN** the staff draft is built in English, Simplified Chinese and Traditional Chinese for a case whose saved section has row 1 qualifying child Yes, W-2s ticked and 2 W-2s
- **THEN** each draft shows Yes in row 1's qualifying child cell, the W-2s box ticked and 2 as their number

#### Scenario: No saved section
- **WHEN** the staff draft is built for a case with no saved shaded section
- **THEN** the shaded section of the draft is empty

#### Scenario: Cells for members the client no longer shows
- **WHEN** the staff draft is built for a case whose saved section has Yes in rows 1 and 2's qualifying child cells and W-2s ticked, after the client changed the household answer from Yes to No
- **THEN** rows 1 and 2's cells are empty, and the W-2s box is ticked

#### Scenario: Three visible members
- **WHEN** the staff draft is built for a case with three household members and saved cells on rows 1 to 3
- **THEN** rows 1 to 3 show their cells

### Requirement: Long shaded notes continue in Additional Comments
Each block's shaded notes SHALL be printed in their own box, wrapped to its width at its font size, with line breaks kept. What doesn't fit SHALL continue in Additional Comments under the line "Continued from page <n>, <block> notes:", followed by the rest of the note, and from there onto continued pages as Additional Comments does. No part of a note SHALL be cut off.

#### Scenario: A note longer than its box
- **WHEN** the staff draft is built for a case whose Standard or itemized deductions notes are 400 characters long
- **THEN** the box shows the note's first lines, and Additional Comments continues it under "Continued from page 3, Standard or itemized deductions notes:", with every character of the note printed

### Requirement: The draft's stamp says whether it holds preparer entries
The draft Form 13614-C SHALL carry the stamp "DRAFT – prepared from online answers, <date>, <reference>" at the top of every page, continued pages included. When the case has any saved shaded value that the draft prints (household cells on rows that are not visible don't count), the stamp SHALL instead read "DRAFT – online answers and preparer entries, <date>, <reference>". The date SHALL read MM/DD/YYYY and the reference SHALL be the case's reference.

#### Scenario: A draft with preparer entries
- **WHEN** the staff draft is built on 2026-02-14 for case VT-ABCD-EFGH, which has a saved shaded section
- **THEN** every page reads "DRAFT – online answers and preparer entries, 02/14/2026, VT-ABCD-EFGH"

#### Scenario: A draft without preparer entries
- **WHEN** the staff draft is built on 2026-02-14 for case VT-ABCD-EFGH, which has no saved shaded section
- **THEN** every page reads "DRAFT – prepared from online answers, 02/14/2026, VT-ABCD-EFGH"

#### Scenario: Only hidden cells are stored
- **WHEN** the staff draft is built on 2026-02-14 for case VT-ABCD-EFGH, whose saved section holds only row 1 cells, after the client changed the household answer to No
- **THEN** every page reads "DRAFT – prepared from online answers, 02/14/2026, VT-ABCD-EFGH"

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
