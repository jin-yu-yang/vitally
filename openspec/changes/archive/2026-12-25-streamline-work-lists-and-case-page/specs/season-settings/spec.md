## MODIFIED Requirements

### Requirement: Workspace admins open Season settings, and only site coordinators change it
The staff sidebar SHALL show a "Season settings" link after Post an update to every workspace admin (capability `volunteer-roster`), cleared or not, and SHALL open a screen titled "Season settings". A staff member who is not a workspace admin SHALL see no link, and a window of theirs left on Season settings SHALL get their home screen and no settings data.

A site coordinator (capability `site-coordinators`) SHALL see the page's inputs and buttons. Any other workspace admin SHALL see the same values as text, with no Save, Change, Add or Remove, and the note "Only site coordinators can change these settings."

#### Scenario: A site coordinator opens the page
- **WHEN** a site coordinator signs in and presses "Season settings"
- **THEN** the page shows the season card with both link inputs and Save, the SIDN row with Change, and the Site coordinators card with Remove, the picker and Add

#### Scenario: An admin who is not a site coordinator
- **WHEN** a staff member with the Admin role who is not a site coordinator opens Season settings
- **THEN** the page shows the same values as text, no inputs or buttons, and "Only site coordinators can change these settings."

#### Scenario: An uncleared site coordinator
- **WHEN** a site coordinator who is not cleared signs in
- **THEN** the setup screen's sidebar has the "Season settings" link, and the page opens with its controls

#### Scenario: A preparer
- **WHEN** a staff member with only the Preparer role signs in, or restores a window whose saved screen is Season settings
- **THEN** there is no "Season settings" link, and they get their home screen
