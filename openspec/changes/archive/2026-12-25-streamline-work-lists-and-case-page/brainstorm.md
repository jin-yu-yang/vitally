# Work lists and the case page: what was agreed

Source: `ui-cleanup-brief.md` and `ui-cleanup-preview.html` (kept outside the repo, in `D:/dev/ui-cleanup/`). Hailey approved both on 2026-12-25 and asked for Change 1 only, carried through to the PR, with a question only if something would be lost. Changes 2 and 3 are later PRs.

## Background

The staff lists open with a full-width check-in strip, a capitals line, an intro sentence, a second heading, a wide search box and up to 13 filter buttons before the first case. The case page repeats the stage, preparer, reviewer and version in two or three cards. The brief keeps every function and removes the repetition.

## Decisions

- **Q1. Front end only?** Yes: no migration, RPC or Edge Function. The names are already in `cases.answers`, which `listCases` returns to staff, and today's shifts come from the existing `vitally_my_shifts`.
- **Q2. Does showing names widen access?** No. Every cleared staff member can already open every case. Narrowing it is #162. The note therefore promises nothing about hidden details.
- **Q3. What if the brief conflicts with a spec?** The brief wins and the spec is updated here.
- **Q4. Where the preview lacks a function?** The function stays (list below).
- **Q5. No phone on unclaimed cases: where?** On the work board. All cases keeps its masked phones for an admin, as the preview shows.
- **Q6. "Independent review" or "Review"?** The preview's "Review", as a part of the Case details card.
- **Q7. Which pages lose the capitals line and intro?** The ones the preview shows without them: Season settings, Post an update, Volunteers, My profile, Schedule, All cases and the case page. Work board and Follow-ups keep a plain line. Add a case is not in the preview and does not change. Only the header changes on the Change 2 and 3 pages.

## Approaches considered

1. **Shared menu and page header, drawn from state (chosen).** One menu component for filters and document status; the open menu lives in the controller, so a live update redraws it open and keeps focus.
2. **Native selects styled as text.** Less code, but no counts, no greyed zeros, no indented stages.
3. **Menus opened in the DOM only, as in the mock-up.** Simple, but any realtime redraw would close a menu under the person's hand.

## What the preview leaves out, and where each function goes

Taken from the code on `main` (698d194): `renderStaffBoard`, `renderFollowups`, `renderCasePool`, `renderStaffCase`, `renderAdminCase`, `checkInStrip` and the handlers in `app.mjs`. Everything here is kept.

### Every staff page
1. Check-in: busy button, hidden when `canCheckIn` is false or the window is not cleared, re-reads on focus and from another device.
2. Hide / show the side menu, and the peek on hover.
3. "Add a case" (its page is not in the preview): unchanged, with the check-in control added.

### Work board
4. Everyone / Mine on the two waiting tabs. It becomes a third filter menu there.
5. Claim and Claim review buttons, or the reason a person can't claim, and Open.
6. Label chips, stage badge, preparer, reviewer ("You" for yourself), updated day, masked phone with reveal.
7. Your own rows first and tinted.
8. "Showing N of M cases", "Search results", Clear search, and the empty sentences with Clear filters.
9. Search by client number (current season only) or Application ID, in every stage.
10. "This account isn't linked to a volunteer yet" read-only line; loading and failed states.
11. Language cell letters with the full names on hover and for screen readers.

### Office queue
12. What's needed, contact preference, stage badge, and every row action: Open, Finish and send, Put on hold, Got in touch, Close, Resolve, Mark ready to e-file, Mark e-filed, Record filing result, Return to signing, Send a reminder, Log contact, Take this request, Record as resolved. Each keeps its refusal reason.
13. Help requests with no case, or with a case outside this list.
14. Amber at 3 days and red at 5, and the kinds that are never coloured.
15. "Show every task" / "Show all languages" on an empty result.
16. An Intaker's narrower queue and menu.
17. Invite a client (panel below the queue), and Add a case.

### All cases
18. Closed reason filter for Closed, including "No reason".
19. Label chips, "Showing N of M cases", the two empty sentences, loading and failed states.
20. Preparer and reviewer names offered only for people who can hold work.

### Case page
21. The label menu: search, toggle, and for an admin create, rename and recolour; remove on a chip; read-only chips.
22. Stages off the ten steps, corrections and rejection shown on the step they return to, Accepted all done, Closed neutral with its reason.
23. "This account isn't linked to a volunteer yet" (it was in the "Signed in as" line).
24. Failure notice with Try again and Dismiss.
25. All of "Your next step": the preparer and reviewer forms, blockers, corrections, comparison of submissions, the review conversation, Auto-fill, and refusals.
26. Filing panel with fix notes; Last reminded; Prepared by (all versions); return version.
27. Office Overview: How this case reached the office, intake checks, screening, receipt, office actions, signing, Exit Form, and the line pointing to Cases.
28. Every review attempt with both questionnaires, findings, resolution, client conversation, Exit Form.
29. Intake answers: Wording used, masked phones, "Not answered", the draft 13614-C and 14446 buttons, the shaded section, Contact details, Materials received.
30. Documents: Asked by, reported time, both undo steps, both Move directions, refusal reasons, and the whole Request a document card.
31. Follow-up and History tabs, and the tab counts.
32. Contacts: Copy, Copy all, Edit, earlier versions, "edited", the linked task, drafts, "Leave without saving?".

### Dropped because the brief says so
- The capitals line and intro sentence on the pages where the preview has none. This includes "Volunteers work on cases only once they are cleared." on Volunteers; each row there still says Not cleared and why.
- The second "Work board" heading, the phase line under each stage in All cases, "Signed in as" on the case card, and the "no taxpayer names" notes.
- The `Filters` fold on a phone: two short menus replace the wall of chips it hid.
- Close unsigned cases… when Signing is not chosen, or nothing waits for a signature.
