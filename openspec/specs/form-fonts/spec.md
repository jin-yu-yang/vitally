# form-fonts Specification

## Purpose
The fonts ViTally draws its PDFs with when a value needs more than the standard PDF fonts: the draft 13614-C, the draft Form 14446, the shaded section's editing copy and the Exit Form. It covers where the font files come from (ViTally's own site, compressed), how the browser checks them against their pinned SHA-256 and keeps them for later drafts, when a stalled download fails, what the waiting tab says about a download, and which fonts a staff window loads ahead. What the Exit Form prints when a font can't be downloaded is in `review-and-corrections`.

## Requirements

### Requirement: Form fonts come from ViTally's own site
The fonts for the draft 13614-C, the draft Form 14446, the shaded section's editing copy and the Exit Form SHALL be files of ViTally's own site. No page SHALL request a font from another site. The font files' licence texts SHALL be published with them. The local server SHALL serve each font file by its exact name and nothing else in that folder but the fonts.

#### Scenario: A Chinese draft
- **WHEN** staff make a 简体 or 繁體 draft for a client with a Chinese name
- **THEN** every font request goes to ViTally's own site

#### Scenario: The local server's allowlist
- **WHEN** a browser requests a font file by its exact name, and then another name in the same folder
- **THEN** the first is served, and the second is not found

### Requirement: Form fonts are sent compressed
The large font files SHALL be stored and sent already compressed, so a download's size SHALL NOT depend on the host compressing it. The browser SHALL decompress them. A file that the browser already received decompressed SHALL also work.

#### Scenario: A compressed file
- **WHEN** the site sends the compressed file as it is
- **THEN** the browser decompresses it and the font is used

#### Scenario: A host that decompresses on the way
- **WHEN** the browser receives the font already decompressed
- **THEN** the font is used

### Requirement: A form font is used only when it is the pinned one
Each large font SHALL have a pinned SHA-256 of its decompressed bytes. ViTally SHALL check it every time it loads the font, from the site or from the browser's store, and SHALL never draw with bytes that don't match. A file that can't be decompressed SHALL be treated as one that doesn't match. A kept copy that doesn't match SHALL be deleted and the font downloaded again.

#### Scenario: Wrong bytes from the site
- **WHEN** the downloaded font isn't the pinned one
- **THEN** it is neither used nor kept, and a draft's error notice says "The draft font could not be checked. Try again later."

#### Scenario: A damaged download
- **WHEN** the downloaded file can't be decompressed
- **THEN** it is neither used nor kept, and a draft's error notice says "The draft font could not be checked. Try again later."

#### Scenario: A damaged kept copy
- **WHEN** the browser's kept copy doesn't match
- **THEN** the font is downloaded again and the draft is made

### Requirement: A downloaded form font is kept for later drafts
ViTally SHALL keep each checked large font in the browser, so later drafts and Exit Forms in that browser don't download it again, including after a reload, a new sign-in or a new release that doesn't change the font. When the browser can't keep it, the draft SHALL still be made.

#### Scenario: The second draft
- **WHEN** staff make a Chinese draft, reload the page and make it again
- **THEN** the second draft requests no font

#### Scenario: Nowhere to keep it
- **WHEN** the browser refuses to store the font
- **THEN** the draft is still made, and the next one downloads the font again

### Requirement: A stalled font download fails
A font download that receives no data for 30 seconds SHALL count as failed. A slow download that keeps receiving data SHALL NOT be stopped.

#### Scenario: No data
- **WHEN** a font download receives nothing for 30 seconds
- **THEN** it fails, and the draft's or the Exit Form's failure handling applies

#### Scenario: Slow but moving
- **WHEN** a font takes two minutes and data keeps arriving
- **THEN** the draft is made

### Requirement: The waiting tab says when it downloads fonts
While a draft or an Exit Form downloads 1 MB or more of fonts, its tab SHALL say that fonts are being downloaded, about how many MB, and that it can take a few minutes on slow Wi-Fi. The size SHALL be that of the files being downloaded. When the fonts are already kept, or none is needed, the tab SHALL show only its usual text. A draft's tab SHALL use the screen's language; the Exit Form's SHALL be English.

#### Scenario: The first 简体 draft
- **WHEN** staff make a 简体 draft for a client with a Chinese name in a browser that has no fonts yet
- **THEN** the tab says "Preparing your draft… The first Chinese draft on this device downloads fonts (about 7 MB). On slow Wi-Fi this can take a few minutes."

#### Scenario: Fonts already kept
- **WHEN** the same draft is made again
- **THEN** the tab says only "Preparing your draft…"

#### Scenario: A client's screen in 简体
- **WHEN** a client using 简体 makes a Form 14446 that needs fonts
- **THEN** the tab's text is in 简体

### Requirement: Staff windows load likely fonts ahead
In a staff window, when the browser is idle, ViTally SHALL load ahead:
- on a case's Intake answers tab, the 繁體 draft's fonts when the client's preferred language is Cantonese; otherwise the 简体 draft's fonts when it is Mandarin or when an answer contains a Chinese character;
- when a "Download Exit Form" button is in view, the fonts that form's own values need.

Each case and place SHALL be considered at most once per page load. ViTally SHALL load nothing ahead in a client's window or when the browser asks to save data. A failure SHALL show nothing. Making a draft while its font is loading ahead SHALL use that same download.

#### Scenario: A Cantonese-speaking client
- **WHEN** staff open the Intake answers tab of a case whose preferred language is Cantonese
- **THEN** the Traditional Chinese and Latin fonts load in the background, and the Simplified Chinese font doesn't

#### Scenario: An English-speaking client with a Chinese name
- **WHEN** staff open the Intake answers tab of a case whose preferred language is English and whose first name is 美
- **THEN** the Simplified Chinese and Latin fonts load in the background

#### Scenario: No Chinese at all
- **WHEN** the preferred language is English and no answer contains Chinese
- **THEN** nothing is loaded ahead

#### Scenario: An approved review
- **WHEN** staff open an approved review with its Exit Form button in view, for Nguyễn Chen with English Remarks
- **THEN** only Noto Sans Bold is loaded ahead

#### Scenario: Save data
- **WHEN** the browser asks to save data
- **THEN** nothing is loaded ahead

#### Scenario: Pressed while loading
- **WHEN** staff press a draft button while its font is loading ahead
- **THEN** the font is requested once
