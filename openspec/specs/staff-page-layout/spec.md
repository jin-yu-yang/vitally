# staff-page-layout Specification

## Purpose
How every staff page is laid out: one header with the page's title and the check-in control, filter menus on the work lists, and a side menu that stays out of the way on narrow windows.

## Requirements

### Requirement: Staff lists narrow with filter menus
The work board, Follow-ups and All cases SHALL offer each of their filters as a filter menu: a text button with an arrow that opens a menu of choices. Each choice SHALL show how many rows the list would have with that choice and the other filters as they are. On All cases, choosing a stage SHALL turn off the closed-reason filter, and the stage menu's counts SHALL leave that filter out. A choice with a count of 0 SHALL be greyed and SHALL stay choosable. The chosen one SHALL carry a tick. When a filter is on, its button SHALL show the choice and be tinted, and a **Clear** button SHALL show beside the menus; Clear SHALL turn off that list's filters. A filter with nothing to choose between SHALL NOT show, unless it is on.

Enter, Space and the arrow keys SHALL open the menu from its button. In the menu, the up and down arrows, Home and End SHALL move between choices, Escape SHALL close it, and Tab SHALL close it and move on. After Escape or a choice, focus SHALL be on the menu's button. A press outside SHALL close it. At most one menu SHALL be open. A live update SHALL leave an open menu open, with focus where it was.

#### Scenario: Choosing a filter
- **WHEN** a volunteer opens Any language on the work board and chooses Cantonese
- **THEN** the list shows Cantonese speakers, the button reads "Cantonese" and is tinted, Clear shows, and focus is on that button

#### Scenario: A choice with no rows
- **WHEN** no case on the tab speaks Mandarin
- **THEN** Mandarin shows 0 and is greyed

#### Scenario: Keyboard only
- **WHEN** a person presses Down on a filter's button, then Down, then Escape
- **THEN** the menu opens, focus moves to the next choice, and the menu closes with focus back on the button

#### Scenario: A live update
- **WHEN** another window claims a case while a filter menu is open
- **THEN** the counts update and the menu stays open

### Requirement: Every staff page has one header
Every staff page past the setup screen SHALL start with one header holding the page's title as its only level-1 heading, the check-in control (capability `volunteer-check-in`), and the page's actions if it has any, except that All cases SHALL have Add a case at the right of its filter menus. Season settings, Post an update, Volunteers, My profile, Schedule, All cases and the case page SHALL show no capitals line and no intro sentence. The work board SHALL show the line "Volunteer workspace" and Follow-ups "Office workspace" above the title, and neither SHALL show an intro sentence. Add a case SHALL keep its line, intro and way back.

#### Scenario: Season settings
- **WHEN** an admin opens Season settings
- **THEN** its header shows the title and the check-in control, with no line above the title

#### Scenario: The work board
- **WHEN** a volunteer opens the work board
- **THEN** "Work board" appears as a heading once

### Requirement: The side menu never covers the page unasked
At 800 px wide or less, where the side menu lies over the page, it SHALL start closed, SHALL close when the person chooses a page in it, and SHALL close when a wider window becomes that narrow. Its button SHALL still open and close it. At wider sizes it SHALL keep the state the person left it in. No staff list or case page SHALL scroll sideways as a page at 390, 720, 1280 or 1920 px, and at 390 px every control in the header, the filters and the case page SHALL be at least 44 px tall.

#### Scenario: A small tablet
- **WHEN** a staff member opens the work board at 720 px
- **THEN** the side menu is closed and the whole list can be seen

#### Scenario: Choosing a page
- **WHEN** they open the side menu at 720 px and choose Schedule
- **THEN** Schedule shows with the side menu closed
