## ADDED Requirements

### Requirement: The form asks what the case's tax year's 13614-C asks
The intake SHALL ask what Form 13614-C asks for the case's tax year (capability `case-tax-year`): Rev. 10-2025 for tax year 2025, and Rev. 10-2026 for tax year 2026, in both versions of the form. For tax year 2025 every question, option and text SHALL be what it was before this change.

#### Scenario: Tax year 2025 keeps its questions
- **WHEN** a client on a case whose tax year is 2025 opens the refund and balance-due sub-step, the income sub-steps and the events sub-step
- **THEN** Check by mail, IRS.gov Direct Pay, Installment agreement and Mail payment to the IRS are offered, the energy improvements question is asked, and no gig income question appears

### Requirement: From tax year 2026 the two-states question asks only where the client lived
For tax year 2026 the form SHALL ask "Did you live in two or more states in {taxYear}?" in place of "live or work", and its tip SHALL NOT give working in another state as an example.

#### Scenario: The two-states question
- **WHEN** a client on a case whose tax year is 2026 opens Your 2026 situation
- **THEN** it asks "Did you live in two or more states in 2026?", and its tip doesn't mention working in another state

### Requirement: From tax year 2026 the refund and balance-due choices follow Rev. 10-2026
For tax year 2026 the refund question SHALL offer Direct deposit, Split between accounts and Other, without Check by mail. The balance-due question SHALL offer Bank account and Other only. When Other is chosen for a balance due, an optional "Please specify" text SHALL be asked.

#### Scenario: Balance due "Other"
- **WHEN** a client on a case whose tax year is 2026 chooses Other for how to pay a balance due and types "Pay at the site"
- **THEN** the answer is saved, and the form offers no other choice than Bank account and Other

#### Scenario: No check by mail
- **WHEN** a client on a case whose tax year is 2026 opens the refund question
- **THEN** it offers Direct deposit, Split between accounts and Other

### Requirement: From tax year 2026 the form asks about gig income
For tax year 2026, after a Yes to contract or self-employment income, the form SHALL ask, required, "Did you have gig income (rideshare, food or grocery delivery, etc.)?" with Yes, No and I'm not sure. Its tip SHALL ask for the app's yearly tax summary, and the contract-work question's tip SHALL no longer ask for it.

#### Scenario: Gig income
- **WHEN** a client on a case whose tax year is 2026 answers Yes to contract or self-employment income
- **THEN** the gig income question follows, it is missing until answered, and a Yes adds the app's yearly tax summary to the checklist

### Requirement: From tax year 2026 the app's yearly tax summary follows gig income
For tax year 2026 the document checklist SHALL ask for the app's yearly tax summary after a Yes or I'm not sure to gig income, or after an I'm not sure to contract or self-employment income (when gig income isn't asked), and not after a Yes to contract work with a No to gig income.

#### Scenario: Contract work without gig income
- **WHEN** a client on a case whose tax year is 2026 answers Yes to contract or self-employment income and No to gig income
- **THEN** the checklist doesn't ask for the app's yearly tax summary

#### Scenario: Not sure about contract work
- **WHEN** a client on a case whose tax year is 2026 answers I'm not sure to contract or self-employment income
- **THEN** the gig income question isn't asked, and the checklist still asks for the app's yearly tax summary

### Requirement: From tax year 2026 the events follow Rev. 10-2026
For tax year 2026 the energy-efficient home improvements question SHALL NOT be asked, and no energy improvements card SHALL appear in the checklist. The "Other (for example: purchased a new vehicle)" event SHALL read "Purchased a new vehicle", with its "Please describe" follow-up unchanged, and its card SHALL give buying a new vehicle as its reason.

#### Scenario: The events sub-step in 2026
- **WHEN** a client on a case whose tax year is 2026 opens the events sub-step
- **THEN** it doesn't ask about energy-efficient home improvements, and it asks whether they purchased a new vehicle

### Requirement: An answer whose option the tax year doesn't offer counts as unanswered
A stored answer whose option the case's tax year doesn't offer SHALL count as unanswered for that case, in the browser and the database: the form SHALL show no choice, a required question SHALL be missing before Submit, the draft 13614-C SHALL tick no box for it, and the checklist and the season export SHALL ignore it. A save SHALL NOT send it, and other answers SHALL still save. The stored value SHALL NOT be changed.

#### Scenario: A draft carried into tax year 2026
- **WHEN** a client's draft chose Check by mail while its workspace was in season 2026, and the site coordinator starts season 2027
- **THEN** the refund question shows no choice, Submit is refused naming it as missing, and choosing Direct deposit saves

#### Scenario: Saving other answers
- **WHEN** that client changes their phone number before choosing a refund method again
- **THEN** the save is accepted
