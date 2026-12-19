## MODIFIED Requirements

### Requirement: The draft's spouse block appears only when the spouse signed
The draft SHALL fill page 3's second signature block only when filing with the spouse is possible (married, or widowed with the spouse's death in the tax year) and the spouse's 14446 signature (`vc_sp_signature`) is filled. It SHALL then fill:
- the spouse's printed name and date of birth;
- the spouse's 14446 date (`vc_sp_date`);
- the spouse's phone;
- the spouse's 14446 email (`vc_sp_email`);
- the typed signature.

Otherwise, the second block SHALL stay empty.

Years in this requirement follow the case's tax year (capability `case-tax-year`); the scenarios below are for a case whose tax year is 2025.

#### Scenario: A married couple who both signed
- **WHEN** the draft is built for a married client whose spouse, Wei Lin, signed "Wei Lin"
- **THEN** the second block reads the printed name "Wei Lin" and the typed signature "Wei Lin"

#### Scenario: A married client whose spouse didn't sign
- **WHEN** the draft is built for a married client who left the spouse signature empty
- **THEN** the second block is empty, the spouse's name included

#### Scenario: A spouse who died in 2025
- **WHEN** the draft is built for a widowed client whose spouse died in 2025, with the spouse signature filled
- **THEN** the second block reads the late spouse's name, date of birth and signature, with no phone or email
