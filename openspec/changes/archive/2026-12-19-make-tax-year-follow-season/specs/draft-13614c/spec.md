## ADDED Requirements

### Requirement: The draft uses the form for the case's tax year
The draft Form 13614-C SHALL be built on the form files for the case's tax year (capability `case-tax-year`), in the chosen language (English, Simplified or Traditional Chinese). ViTally SHALL hold the form files, their pinned SHA-256 hashes and their field map per tax year; today it holds only tax year 2025 (Rev. 10-2025). When the case's tax year has no form, the draft SHALL NOT be built and no form file SHALL be fetched; the draft tab, and the preparer's editing copy, SHALL instead say "This year's Form 13614-C isn't in ViTally yet. Ask the person who maintains ViTally." (ViTally 还没有今年的 13614-C 表。请联系负责维护 ViTally 的人。, and its generated 繁體).

#### Scenario: A season-2026 case
- **WHEN** staff open the English draft for a case whose season is 2026
- **THEN** it is built on `f13614c-2025.pdf`, and its fields are exactly what they were before this change

#### Scenario: A season-2027 case
- **WHEN** staff open the draft for a case whose season is 2027
- **THEN** the draft tab says "This year's Form 13614-C isn't in ViTally yet. Ask the person who maintains ViTally.", and no form file is fetched

#### Scenario: The editing copy of a season-2027 case
- **WHEN** a preparer asks for the editing copy of a case whose season is 2027
- **THEN** it is refused with the same sentence

## MODIFIED Requirements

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
