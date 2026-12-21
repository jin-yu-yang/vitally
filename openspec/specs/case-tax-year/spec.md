# case-tax-year Specification

## Purpose
Which tax year a case is about, and how every year a client or staff member reads or answers follows it. A case's tax year is its season − 1, or its workspace's current season − 1 while it is a draft. The browser and the database compute it the same way, and the intake catalogue stores years as placeholders resolved with it. Created by change make-tax-year-follow-season (#250).

## Requirements

### Requirement: A case's tax year is its season − 1
A case's tax year SHALL be its season − 1. A case without a season (an unsubmitted draft) SHALL use its workspace's current season − 1. The browser and the database SHALL compute it the same way. A past-season case SHALL keep its own tax year after Start next season.

#### Scenario: A submitted case
- **WHEN** a case was submitted in season 2026
- **THEN** its tax year is 2025

#### Scenario: A draft in the 2027 season
- **WHEN** a client's unsubmitted draft is in a workspace whose current season is 2027
- **THEN** its tax year is 2026, also if the draft was started before the season moved

#### Scenario: A past-season case after Start next season
- **WHEN** a site coordinator starts season 2027, and a case from season 2026 is read afterwards
- **THEN** the database gives that case the tax year 2025. A widowed client's answers with the spouse's death in 2025 still put the spouse on the return and still make filing with the spouse possible, and the same answers with 2026 do neither

#### Scenario: A new workspace
- **WHEN** a workspace is created without a season
- **THEN** its current season is 2026, so its drafts' tax year is 2025

### Requirement: Intake text names the case's tax year
Every year a client or staff member reads in the intake SHALL be the case's tax year, or a fixed offset from it, with one exception named below. This covers:
- question wording, tips, headings and option labels;
- section intros, sub-step titles and leads;
- the Form 15080 consent date (tax year + 2): "November 30, 2027" for tax year 2025, and "October 30, 2028" for tax year 2026, as each year's Form 15080 prints it;
- the document cards' visa line and 1099-DA label;
- the reference card's tax-year line and the progress page's tax year;
- the printed summary's return line.

The intake catalogue SHALL store these years as placeholders (`{taxYear}`, or `{taxYear}` with an offset), never as fixed years. The build SHALL refuse a fixed year from 2000 to 2099 in any text it loads, except where the builder's documented list of exceptions allows it. That list SHALL hold only the tips question (Q9.2, `inc_tips`): its tip names 2025, the year the tips deduction started, in every tax year, in both versions and both languages. Each listed exception SHALL be in use. In Simplified and Traditional Chinese, the 繁體 text SHALL be looked up with the source string, placeholder included, and the year SHALL be filled in afterwards.

#### Scenario: Season 2026 is unchanged
- **WHEN** the catalogue is resolved for tax year 2025
- **THEN** every text in it, in English and Chinese and in both versions, equals the catalogue before this change

#### Scenario: A 2027 draft reads 2026
- **WHEN** a married client with a draft in a workspace whose current season is 2027 opens the wages sub-step
- **THEN** its lead reads "Did you or your spouse receive any of these in 2026?", and no screen of that draft shows "2025" except the tips tip

#### Scenario: In Traditional Chinese
- **WHEN** that client reads the same lead in 繁體 on the standard form
- **THEN** it is the 繁體 conversion of "{taxYear} 年，您或配偶是否有以下收入？" with 2026 filled in

#### Scenario: The visa card
- **WHEN** a client whose case's tax year is 2026 answered that they were in the U.S. on a visa
- **THEN** the visa card's line reads "You said you were in the U.S. on a visa in 2026"

#### Scenario: The consent date
- **WHEN** a client whose case's tax year is 2026 opens the Form 15080 sub-step
- **THEN** the consent is valid through October 30, 2028, and for tax year 2025 through November 30, 2027

#### Scenario: The tips tip in 2026
- **WHEN** a client whose case's tax year is 2026 reads the tip of the tips question on the standard form
- **THEN** it says some tips may be deductible starting in 2025

#### Scenario: A fixed year in a draft
- **WHEN** a question's wording in `docs/intake-questions/` names 2026 instead of `{taxYear}`
- **THEN** `npm run build:intake` fails, naming the line

#### Scenario: The exception covers only its tip
- **WHEN** the tip of any question other than Q9.2, or Q9.2's wording, names 2025
- **THEN** `npm run build:intake` fails, naming the line

### Requirement: The year rules follow the case's tax year
The spouse rules SHALL be relative to the case's tax year, and the browser and the server SHALL evaluate them identically, for visibility and for the answers missing before submission:
- "spouse on the return": married, or widowed with `spouse_death_year` from the tax year − 2 to the tax year;
- "filing with the spouse possible": married, or widowed with `spouse_death_year` equal to the tax year.

The upper bound of `spouse_death_year` is the tax year. The catalogue SHALL store these bounds and rule values as offsets from the tax year. The server SHALL take the tax year from the case it is checking whenever it:
- saves answers;
- updates contact details;
- submits;
- saves the preparer's shaded section.

#### Scenario: The 2027 season's rules
- **WHEN** a widowed client on a draft in a workspace whose current season is 2027 enters 2024 as the year of the spouse's death
- **THEN** the "Your late spouse" sub-step asks the spouse's name and date of birth, but not the job title. On the server, submitting without the spouse's last name is refused, naming it as missing

#### Scenario: The 2026 season's rules
- **WHEN** the same answers are given on a draft in a workspace whose current season is 2026
- **THEN** the spouse is asked for and required exactly as before this change

#### Scenario: A death two years too early
- **WHEN** a widowed client on a draft in a workspace whose current season is 2027 enters 2023
- **THEN** no spouse sub-step is shown, and the server requires no spouse answers

### Requirement: Text with no case uses the current season
Screen text that names the tax year but belongs to no case SHALL use the workspace's current season − 1. That text is the window title, the footer note and the sign-in footnote. The window title and footer note SHALL use the open case's tax year when a case is open. Client windows SHALL know their workspace's current season. Before sign-in, when no workspace is known, this text SHALL use the newest tax year that ViTally has a Form 13614-C for (2026 today).

#### Scenario: A signed-in client with no open case
- **WHEN** a client in a workspace whose current season is 2027 is signed in and has no application open
- **THEN** the footer note reads "Course prototype · Tax year 2026 · No real taxpayer data"

#### Scenario: Before sign-in
- **WHEN** the sign-in page is shown, and ViTally's newest 13614-C is for tax year 2026
- **THEN** the footnote reads "ViTally is a fictional walkthrough of the PCDC community tax service for tax year 2026. Never enter real taxpayer information."

#### Scenario: Season 2026 is unchanged
- **WHEN** any client screen is shown for a signed-in client in a workspace whose current season is 2026
- **THEN** its title, footer and footnote text are exactly what they were before this change

### Requirement: Catalogue items can be limited to tax years
An intake catalogue item (question, option, tip, page-text line or alternative wording) MAY be limited to a range of tax years, inclusive. An item out of the case's range SHALL NOT be shown, offered or required; saving an option out of range SHALL be refused with `VALIDATION`; a wording in range SHALL replace the question's own. The browser and the database SHALL apply the same ranges. Tax year 2025 SHALL read and accept exactly what it did before.

#### Scenario: A question asked from tax year 2026
- **WHEN** a client on a case whose tax year is 2026 answers Yes to contract or self-employment income
- **THEN** the gig income question is shown and required, and on a case whose tax year is 2025 the same answer shows no gig income question and the server does not require one

#### Scenario: An option offered until tax year 2025
- **WHEN** a save on a case whose tax year is 2026 sends "Check by mail" as the refund method
- **THEN** the server refuses it with `VALIDATION`, and on a case whose tax year is 2025 the same save is accepted

#### Scenario: A wording for tax year 2026
- **WHEN** a client on a case whose tax year is 2026 reads the vehicle event
- **THEN** it reads "Purchased a new vehicle", and on a case whose tax year is 2025 it reads "Other (for example: purchased a new vehicle)"

### Requirement: The build refuses a malformed tax-year range
`npm run build:intake` SHALL refuse a range with neither bound, a range whose first year is after its last, and two wordings of one question whose ranges overlap, naming the line.

#### Scenario: A range that ends before it starts
- **WHEN** a question in `docs/intake-questions/` is limited to tax years from 2027 to 2026
- **THEN** `npm run build:intake` fails, naming the line

#### Scenario: Overlapping wordings
- **WHEN** a question has two alternative wordings, one from tax year 2026 and one from 2027
- **THEN** `npm run build:intake` fails, naming the second
