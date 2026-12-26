## Why

Staff scroll past a check-in strip, two headings, an intro and a wall of filter buttons before they see a case, and the case page states the same facts in several cards. Site volunteers recognize returning clients by name, but the lists show only an Application ID. Hailey approved a cleaner layout on 2026-12-25. This change applies it to the work lists and the case page, without removing any function, before the February pilot.

## What Changes

**Filters**
- From: rows of filter buttons and labelled selects
- To: compact filter menus with counts, and Clear when one is on
- Impact: non-breaking; the same saved filters are used

**Check in**
- From: a full-width strip above every staff page
- To: a small control beside the page title, with today's shift when there is one
- Impact: non-breaking

**Work board, Office queue, All cases**
- From: rows named by Application ID; "Available"; "Case pool"; notes that say no names are shown
- To: rows named by client number and taxpayer name; "Unclaimed"; "All cases"; no phone on unclaimed cases on the work board
- Reason: returning clients are recognized by name
- Impact: names become visible on lists to staff who can already open every case

**Case page**
- From: "One case", a long lifecycle bar, repeated facts, all answers open, button groups in Log contact
- To: the client in the title with a link back, a one-line progress summary, one Case details card, folding answers, one row per document, dropdowns in Log contact
- Impact: non-breaking; every action stays

**Side menu**
- From: open over the page at phone and small tablet widths
- To: closed at first at those widths

## Capabilities

### New Capabilities
- `staff-page-layout`: the staff page header, filter menus and the side menu at narrow widths

### Modified Capabilities
- `staff-case-work`: list phones, name links, language filters, Log contact dropdowns, Contacts tab, who is signed in, case page header, answers and documents
- `case-lifecycle`: list phases and names, the progress summary, when Close unsigned cases shows
- `screen-states`: the changed words in empty and filtered lists
- `volunteer-check-in`: the strip becomes a control beside the title
- `volunteer-workload`: where taxpayer names show
- `case-labels`: where chips show, and the label filter's words
- `review-and-corrections`: the review panel becomes the Review part of Case details
- `season-settings`, `volunteer-schedule`, `volunteer-roster`: the page header text only

## Impact

Front end only: `src/views.mjs`, `staff-views.mjs`, `office-views.mjs`, `pool-views.mjs`, `admin-views.mjs`, `profile-views.mjs`, `schedule-views.mjs`, `controller.mjs`, `app.mjs`, `window-state.mjs`, `domain.mjs`, `styles.css`, two new modules, their tests, the browser suites and the docs. No migration, RPC, Edge Function or dependency change.
