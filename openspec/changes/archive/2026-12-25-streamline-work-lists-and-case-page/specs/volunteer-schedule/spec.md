## MODIFIED Requirements

### Requirement: The Schedule shows one day at a time
The Schedule SHALL be titled "Schedule". It SHALL open on today's date in America/New_York, whatever the viewer's time zone. It SHALL have ‹ Prev, the date written as weekday, month and day (for example "Saturday, February 7"), Next › and Today.

For an open weekday it SHALL show:
- one column per open hour, labelled as hours ("10 am", "12 pm", "5 pm");
- one row per volunteer with a shift that day, and, for a workspace admin, also per volunteer with a check-in that day, ordered by name;
- each shift spanning its hours and showing its role.

A closed weekday SHALL say "The site is closed on <weekday>s." with no grid. When no weekday is open, an admin SHALL read "Set site hours in Season settings first.", and a site coordinator SHALL also get a link to Season settings. Every time SHALL be in America/New_York. The grid SHALL scroll sideways inside its own box, and the page SHALL NOT scroll sideways. Past and future days SHALL both be shown and, for admins, editable.

#### Scenario: Opening the Schedule
- **WHEN** an admin in another time zone opens the Schedule late on Friday evening, New York time
- **THEN** it shows Friday in New York, not Saturday

#### Scenario: A closed day
- **WHEN** a viewer presses Next › onto a Monday, and Mondays are closed
- **THEN** the screen says "The site is closed on Mondays." with no grid

#### Scenario: No site hours yet
- **WHEN** a site coordinator opens the Schedule in a workspace whose site hours were never set
- **THEN** it says "Set site hours in Season settings first." with a link to Season settings
