## ADDED Requirements

### Requirement: Season settings has a Service card that pauses ViTally
Season settings SHALL end with a "Service" card for a site coordinator only, holding "Pause service". Any other workspace admin SHALL NOT see the card. Confirming its dialog SHALL pause the workspace, and the site coordinator's window SHALL then show the paused screen with "Resume service".

#### Scenario: A site coordinator pauses from Season settings
- **WHEN** a site coordinator presses "Pause service" and then the dialog's "Pause service"
- **THEN** the workspace is paused, and their window shows the paused screen with "Resume service"

#### Scenario: An admin who is not a site coordinator
- **WHEN** a staff member with the Admin role who is not a site coordinator opens Season settings
- **THEN** there is no Service card

### Requirement: The pause dialog asks once, with no typed year and no reason
"Pause service" SHALL open a confirmation dialog in the shared shape: the sentence "Everyone signed in to this workspace will see a paused screen at once, and clients will see that ViTally is temporarily unavailable.", the note "Anything not yet saved is lost. Only a site coordinator can turn ViTally back on.", the confirm control "Pause service" and the text button "Keep it running". It SHALL have no typed confirmation and no reason field.

#### Scenario: The dialog's parts
- **WHEN** a site coordinator presses "Pause service"
- **THEN** the dialog shows its sentence, its note, "Pause service" and "Keep it running", and no input

#### Scenario: Keep it running
- **WHEN** a site coordinator presses "Keep it running" in the dialog
- **THEN** the dialog closes, nothing is sent, and the keyboard returns to "Pause service"
