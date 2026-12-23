## ADDED Requirements

### Requirement: The Remarks box shows what the Exit Form will print
Under the Remarks box, in the reviewer questionnaire and in the Return to signing… confirmation, ViTally SHALL show the Remarks as the Exit Form will print them, with the same line breaks and the same cut, including the Local tax details that go in front. It SHALL update as the person types or changes a Local tax, and SHALL stay correct after the page redraws. It SHALL be hidden while there is nothing to print. When the Remarks will be cut, ViTally SHALL warn "Too long for the Exit Form: only the text above prints. The full text stays in ViTally.", and assistive technology SHALL hear the warning when cutting starts. The warning SHALL NOT stop the approval or the Return to signing, and the full text SHALL be stored.

A character that no form font has, such as an emoji, SHALL print as "?"; the preview MAY show the character itself.

#### Scenario: A short remark
- **WHEN** the reviewer types "Bring the corrected W-2."
- **THEN** the preview shows it on one line, with no warning

#### Scenario: A remark that will be cut
- **WHEN** the reviewer types Remarks that two lines at 10 pt don't hold
- **THEN** the preview shows two lines ending in "…", the same two lines the PDF prints, and the warning shows

#### Scenario: Shortened again
- **WHEN** the reviewer shortens those Remarks until they fit
- **THEN** the warning goes, and the preview shows all of them

#### Scenario: Local tax details take room
- **WHEN** the reviewer fills Local SIT as e-filed and owed by direct debit on 04/15/2027, and types Remarks
- **THEN** the preview starts "SIT: e-filed, direct debit on 04/15/2027; " and then shows the Remarks

#### Scenario: The Return to signing confirmation
- **WHEN** an admin types long Remarks in the Return to signing… confirmation
- **THEN** the same preview and warning show there

#### Scenario: Approving with a cut remark
- **WHEN** the reviewer approves while the warning shows
- **THEN** the approval is accepted and the full Remarks are stored

### Requirement: An Exit Form whose font can't be downloaded leaves that value blank
When a font that the taxpayer's name or the Remarks need can't be downloaded or fails its check, ViTally SHALL still make the Exit Form, with that value left blank and never printed in part. Every other value SHALL be printed. The new tab SHALL first say "A font could not be downloaded, so this Exit Form has blanks. Write in by hand: <list>.", where the list names "Taxpayer name", "Remarks" or both, and SHALL offer "Open the form" and "Try again". Try again SHALL use the same tab. If the browser blocked the tab, the download link beside the button SHALL carry the same sentence. The case SHALL be unchanged.

#### Scenario: A Chinese name with no font
- **WHEN** staff make the Exit Form for 美 Chen and the Chinese font can't be downloaded
- **THEN** the tab names "Taxpayer name", and "Open the form" shows a one-page form with the name blank and every other value printed

#### Scenario: Only the value that needs the font is blank
- **WHEN** the name is Mei Chen, the Remarks are in Chinese, and the Chinese font can't be downloaded
- **THEN** the name is printed and only "Remarks" is listed

#### Scenario: Wrong bytes
- **WHEN** the downloaded font isn't the pinned one
- **THEN** it is not used, and the form is made with the blank

#### Scenario: Try again works
- **WHEN** staff press "Try again" and the font can now be downloaded
- **THEN** the same tab shows the complete form

#### Scenario: Open the form after waiting
- **WHEN** staff press "Open the form" more than 60 seconds after the tab said there were blanks
- **THEN** the form still opens

#### Scenario: A blocked tab
- **WHEN** the browser blocks the tab and the form has blanks
- **THEN** the download link beside the button carries the sentence that names them

#### Scenario: Signed out meanwhile
- **WHEN** the person who made the form signs out, and then presses "Open the form" or "Try again" in the tab
- **THEN** the tab closes and no form is shown

### Requirement: The Exit Form prints a row for every Local tax
Under Other Tax, the Exit Form SHALL cover the template's own boxes and print one row for each Local type (NPT, BIRT, EET, SIT, PAIBWTR), each with a box, an amount line, Owe and Refund, whether or not it applies, so the same layout can be filled by hand. A Local type on the questionnaire SHALL have its box ticked and, for a refund or an amount owed, its Owe or Refund ticked and its amount written. E-file, direct deposit, direct debit and a debit date have no place on a row, so they SHALL go to the front of the Remarks. These rows and their label SHALL be drawn with a small font shipped with the site that holds only their characters, so they SHALL NOT need a large font download.

#### Scenario: Every Local type has a row
- **WHEN** the questionnaire has no Local entry
- **THEN** the form still prints a row for each of NPT, BIRT, EET, SIT and PAIBWTR, with nothing ticked

#### Scenario: A Local tax that applies
- **WHEN** the questionnaire has Local SIT, owe 45.00
- **THEN** the SIT row has its box and Owe ticked, and 45.00 written

#### Scenario: A Local tax with no refund or amount owed
- **WHEN** the questionnaire has Local EET with a result of `none`
- **THEN** the EET row has only its box ticked, with no amount

#### Scenario: Details with no place on a row
- **WHEN** the questionnaire has a Local entry that is e-filed and paid by direct debit
- **THEN** those details are at the front of the Remarks

#### Scenario: The rows need no large font
- **WHEN** the Exit Form is made for a client whose name and Remarks Helvetica can draw
- **THEN** no form font but the small label font is downloaded, and every row and label is printed

#### Scenario: Every label has its characters
- **WHEN** the label font is checked against the form's fixed labels
- **THEN** it has a glyph for every character of every label

### Requirement: The Exit Form's values are readable and fit the template

Filled values SHALL be bold. A value Helvetica cannot draw in full SHALL be drawn in Noto Sans Bold, except the characters that font lacks, such as Chinese characters, which SHALL be drawn in the regular-weight Chinese font. This difference in weight is accepted. Federal and State debit dates SHALL fit in full at 9 pt. Their areas SHALL preserve consistent borders, underlines, readable bilingual labels and separation from Mail Check. Empty date areas SHALL remain suitable for handwriting.

Remarks SHALL be drawn at 12 pt on one line when they fit, otherwise at 10 pt on up to two lines, and SHALL never be drawn smaller than 10 pt. When two lines at 10 pt don't hold them, the second line SHALL end in “…”. The Local tax details at the front of the Remarks count as part of them. Lines SHALL break at spaces or between Chinese characters; a word SHALL be split only when it is wider than a line.

#### Scenario: Filled values shrink to fit their places

- **WHEN** the form lays out the tax year, form date, client number, name or amounts
- **THEN** those values SHALL start larger than the form's 12 pt English labels, Remarks SHALL start at 12 pt, and debit dates SHALL start at 9 pt
- **AND** a filled value other than Remarks that is wider than its place SHALL shrink to fit, down to 6 pt, and SHALL be cut and end in “…” if it still does not fit

#### Scenario: Header values and amounts are bold and larger than the labels

- **WHEN** the form shows a tax year, a date, a client number, the name Mei Chen and a Federal amount
- **THEN** each is drawn in bold, larger than 12 pt

#### Scenario: A name Helvetica can't draw is bold

- **WHEN** the taxpayer's name is "Nguyễn Chen"
- **THEN** the whole name is drawn in Noto Sans Bold

#### Scenario: Chinese characters are regular weight

- **WHEN** the taxpayer's name is "美 Chen"
- **THEN** 美 is drawn in the regular-weight Chinese font and Chen in Noto Sans Bold

#### Scenario: A debit date is readable

- **WHEN** the form shows the Federal or State debit date 04/15/2027
- **THEN** the full date is drawn at 9 pt without overlapping the labels, borders or Mail Check checkbox

#### Scenario: Empty debit dates preserve the template layout

- **WHEN** the form contains no Federal or State debit date
- **THEN** the date areas retain their borders, underlines and handwriting space

#### Scenario: A short remark is drawn whole

- **WHEN** the Remarks are "Bring the corrected W-2."
- **THEN** the form shows them whole, at 12 pt

#### Scenario: A longer remark uses two lines

- **WHEN** the Remarks are "Bring the corrected W-2 from the restaurant job and the state notice to the signing visit. Call us."
- **THEN** the form shows them whole at 10 pt, on two lines

#### Scenario: A remark too long for two lines is cut

- **WHEN** the Remarks are 2000 characters
- **THEN** the form shows the start of them on two lines at 10 pt, ending in "…"
- **AND** the full text stays in the review's answers in ViTally

## MODIFIED Requirements

### Requirement: Staff generate and download the Exit Form without storing it

Only staff SHALL generate the Exit Form, in the browser. The form SHALL open in a new tab, with a native download link as the blocked-popup fallback. The offer SHALL be scoped to the originating user, case and review, and its address SHALL be revoked after about 60 seconds. Making or downloading the form SHALL leave the case unchanged. The form SHALL NOT be uploaded or stored.

#### Scenario: The form uses the applicable review or case values

- **WHEN** staff generate the Exit Form
- **THEN** the browser SHALL use the approved review's questionnaire and the case, or, after a Return to signing, the case alone under “The Exit Form after a Return to signing prints only what ViTally holds”

#### Scenario: The form opens in a new tab

- **WHEN** a reviewer presses "Download Exit Form" on an approved review and every font it needs is available
- **THEN** a new tab shows a one-page PDF, and the case's stage and revision are unchanged

#### Scenario: A blocked tab offers the link beside the button

- **WHEN** the office presses "Download Exit Form" on the Overview tab and the browser blocks the new tab
- **THEN** no error shows, a download link appears beside the matching button, the tab does not switch, and the page explains how to regenerate the form

#### Scenario: Contact access is not needed for the Exit Form link

- **WHEN** an authorized volunteer who may not see the case's contact details uses an available Exit Form button and the browser blocks the tab
- **THEN** the same download link is offered beside that button without revealing contact details

#### Scenario: The offered link downloads the PDF

- **WHEN** an authorized staff member activates the blocked-popup Exit Form link in Chrome or Firefox
- **THEN** the browser downloads a valid one-page PDF named `exit-form-<client number>.pdf`, and the case's stage and revision are unchanged
- **AND** clearing the offer SHALL NOT interrupt the browser's download

#### Scenario: The offer belongs to its maker and review

- **WHEN** the displayed user, case or review does not match the originating offer
- **THEN** that Exit Form download link is not offered in the displayed context

#### Scenario: The link stops working

- **WHEN** about 60 seconds have passed since the form was made
- **THEN** the link's address is revoked and the expired link is no longer offered

#### Scenario: The form can be regenerated

- **WHEN** an authorized staff member needs the form again after its offered link expires
- **THEN** pressing Download Exit Form again makes a new PDF

#### Scenario: A failure says so and can be tried again

- **WHEN** the blank form or its label font can't be loaded, or the PDF can't be built
- **THEN** the tab SHALL say “The Exit Form could not be made. Close this tab and try again.” and the case page's error notice SHALL say “The Exit Form could not be made. Try again.”
- **AND** pressing the notice's Try again once the cause is gone SHALL build the form again

#### Scenario: A client window makes nothing

- **WHEN** a client session reaches the Exit Form's action
- **THEN** no form is made, and no client screen offers the button

## REMOVED Requirements

### Requirement: The Exit Form's Other Tax rows can be filled by hand

**Reason**: It recorded a known problem (#122): every Exit Form needed a large font download, and none could be made without it.

**Migration**: Replaced by "The Exit Form prints a row for every Local tax", which keeps every other scenario. "An Exit Form whose font can't be downloaded leaves that value blank" sets what happens when a font fails.

### Requirement: The Exit Form renders readable values within its template

**Reason**: It recorded Remarks cut at 6 pt with no warning (known problem, #122) and names printed in regular weight.

**Migration**: Replaced by "The Exit Form's values are readable and fit the template", which keeps every other scenario. "The Remarks box shows what the Exit Form will print" adds the preview and the warning.
