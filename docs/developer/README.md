# ViTally developer guide

This guide is for the front-end, back-end and database developers who will turn the ViTally
demonstration into a production system for PCDC's VITA site. It explains how the demo is built,
why it is built that way, which parts are solid foundations and which are demo scaffolding, and
where the remaining work is.

Read this page first, then the guide for your area:

| You work on | Read | It covers |
| --- | --- | --- |
| Everything | [Architecture](architecture.md) | Components, request flow, identity and visibility model, key decisions |
| The database | [Database](database.md) | Schema, row-level security, the action API, the state machine, migrations, recipes |
| The browser app | [Front end](frontend.md) | Module map, controller, rendering, events, Realtime, recipes |
| Server, Auth, tooling, hosting | [Back end and operations](backend.md) | What runs where, configuration, Auth and email, privileged tooling, environments |
| Planning the next phase | [From demo to production](production-roadmap.md) | Gaps against the product spec, demo-only parts to remove, known limitations |

Setup instructions live in one place, [`docs/setup.md`](../setup.md): the Node runtime, the local
Supabase stack, test commands, rehearsal accounts, and the classroom project. This guide links to
it rather than repeating it.

## What ViTally is, in one paragraph

ViTally tracks a tax-return case through a VITA site's workflow: a client applies, the office
checks intake, a volunteer preparer claims the case and requests documents, an office admin
follows up with clients who do not respond, an independent reviewer approves or sends the case
back for corrections, and the reviewer records the follow-up conversation with the client.
Clients and staff work in different browsers on the same shared state, with live updates. The
actual tax preparation happens in external software (TaxSlayer); ViTally records assignments,
requests, milestones and hand-offs. The product requirements are in [`docs/spec.md`](../spec.md);
the demo's own design is in the
[design spec](../superpowers/specs/2026-09-15-vitally-shared-demo-design.md).

## The system in one picture

```mermaid
flowchart LR
  subgraph Browser["Browser (static files, no build step)"]
    App["app.mjs (DOM wiring)"] --> Views["views (state to HTML strings)"]
    App --> Controller["controller.mjs (state)"]
    Controller --> Store["supabase-store.mjs (data)"]
    Controller --> Auth["auth.mjs (email codes)"]
  end
  subgraph Supabase
    GoTrue["Auth (one-time email codes)"]
    PostgREST["REST API (PostgREST)"]
    Realtime["Realtime"]
    PG[("PostgreSQL: tables, RLS, SECURITY DEFINER functions")]
  end
  Auth --> GoTrue
  Store -- "SELECT (row-level security)" --> PostgREST
  Store -- "48 of the 50 RPC functions (all writes, some reads)" --> PostgREST
  PostgREST --> PG
  PG -- "INSERT/UPDATE events" --> Realtime
  Realtime -- "row ids only" --> Store
  Server["server.mjs or any static host"] -. "index.html, app/, signin/, landing/, src/*, public-config.json" .-> Browser
  Tools["tools/admin (migrate, roster)"] -. "privileged, guarded" .-> PG
```

There is no application server. The browser talks to Supabase directly with the public
(publishable) key. Every read goes through row-level security, and **every write goes through one
of fifty database functions** that check who may do what, in a fixed order, inside one
transaction. The database is the back end.

## Repository map

```text
index.html                 The landing page (static; its files are in landing/).
landing/                   The landing page's CSS, script, generated text and images.
app/index.html             The app's page. Loads ../src/app.mjs.
signin/index.html          Sends the visitor on to /app/, keeping the query and hash.
server.mjs                 Local static server + /public-config.json (not needed on a static host).
src/
  app.mjs                  Bootstrap and DOM event wiring. No state, no HTML, no queries.
  controller.mjs           All browser state and every user-level operation.
  window-state.mjs         Per-window, per-user navigation memory (sessionStorage).
  supabase-store.mjs       The only data adapter: reads, forty-eight of the fifty RPCs, Realtime,
                           row mapping. (The accounts Edge Function calls the other two.)
  auth.mjs                 Email one-time-code sign-in, resend cooldown, neutral messages.
  contact-log.mjs          The contact log's summary line, labels and New York time helpers.
  contracts.mjs            Shared vocabulary: stages, actions, error codes.
  errors.mjs               The one mapper from database/transport errors to domain codes.
  domain.mjs               Stages, phases, stage wording.
  intake-catalogue-data.mjs  Generated: the version-2 question catalogue. Never edit by hand.
  intake-catalogue.mjs     Reads the catalogue: steps, questions, wording, visibility, value checks,
                           the missing list, contact fields, the materials list, who sees contact details.
  intake-form.mjs          The shared version-2 renderer: one question as HTML, reading it back,
                           read-only answers, and the draft rules (withheld invalid values).
  case-actions.mjs         Builds each action's payload from a button's data and its form.
  views.mjs                Page frame, dialogs, staff screen routing.
  client-views.mjs         Client screens: sign-in, applications, intake (steps 0–9), progress.
  staff-views.mjs          Volunteer work board and case page; staff eligibility rules.
  admin-views.mjs          The office's case page; admin eligibility rules.
  office-views.mjs         The office's Follow-ups queue and Add a case.
  role-gates.mjs           The dialog-to-capability table, and the "Your roles changed" line a form shows
                           when its capability is gone while its text stays.
  pool-views.mjs           All cases: every case this season, one filter row and one table.
  page-header.mjs          The header every staff page starts with, and the check-in control.
  menu.mjs                 The staff screens' one menu: filters and actions.
  case-names.mjs           How the staff screens name a case: client number, then the client's name.
  volunteer-views.mjs      The admin-only Volunteers Roster page and its Add / Edit drawer.
  volunteer-roster.mjs     The Roster's pure logic: roles, certificates, search, form reading, validation, the returning-volunteer picker, the CSV rows.
  csv.mjs                  `toCsv`: the shared CSV encoder (UTF-8 BOM, RFC 4180 quoting, CR LF, formula guard).
  workload-views.mjs       The Volunteers > Workload tab (admins) and its Assign / Reassign drawer; the tab strip.
  volunteer-workload.mjs   The Workload's pure logic: per-volunteer counts, stalled cases, Unassigned, drawer candidates.
  update-views.mjs         The Notifications panel, the admin's Post an update screen, and their dialogs.
  posted-updates.mjs       Posted updates' pure logic: the empty form, validation, audience text, pinning.
  form-fonts.mjs           The PDFs' fonts: the pinned list, the loader (decompress, check, keep), loading ahead.
  exit-form-remarks.mjs    The Exit Form's Remarks: the printed lines, for the PDF and the preview.
  exit-form-labels.mjs     The Exit Form's own labels, which its small font is made from.
  exit-form-widths.mjs     Generated: character widths for the Remarks. Never edit by hand.
  fonts/                   The PDFs' fonts, compressed (about 11 MB), the label font, and their licences.
  ui.mjs                   HTML helpers, escaping, labels, icons, focus preservation.
  sample-data.mjs          Fictional form filling for demos (version 2).
  styles.css               All styles.
  pcdc-logo.png            PCDC's own logo file, unchanged.
  vendor/supabase.mjs      Committed, pinned bundle of @supabase/supabase-js.
  vendor/pdf-lib.mjs       Committed, pinned bundle of pdf-lib and @pdf-lib/fontkit (the draft forms).
  vendor/pdfjs.mjs, vendor/pdfjs-worker.mjs
                           Committed copy of pdfjs-dist's legacy build (the shaded-section editor).
supabase/
  migrations/001-073       The whole schema, RLS, business logic and intake catalogue, in order.
  test-stack.config.example.toml   Reference config for the local test stack.
tools/
  admin/                   Privileged tooling: target guards, migrate, roster, workspace setup.
  build.mjs                Rebuilds the four files in src/vendor/.
  build-fonts.mjs          Builds the Exit Form's label font and the character widths from src/fonts.
  build-intake-catalogue.mjs  Builds the catalogue data module and its migration from docs/intake-questions.
tests/
  *.test.mjs               Unit tests (no network).
  database*.mjs            Database tests against the local stack.
  auth-browser.mjs         Real sign-in in Chrome and Firefox.
  browser.mjs              The full demonstration story, two browsers, both directions.
  support/                 Test fixtures: throwaway workspaces, browser helpers, cleanup.
docs/
  setup.md                 How to run and test everything.
  demo-script.md           The presentation script.
  spec.md, proposal.md     The product requirements and proposal (the target system).
  intake-questions/        The drafted intake questions (standard and senior wording): the catalogue's source.
  design/                  The redesign review, design system and screen images.
  superpowers/             Design specs and implementation plans, one pair per part.
  developer/               This guide.
```

## Rules the whole codebase keeps

These are load-bearing. Changing any of them is an architecture decision, not a refactor.

1. **The database decides.** Stages, permissions, eligibility and transitions are enforced only
   in PostgreSQL. The browser predicts what is allowed so it can hide buttons, but a prediction is
   never permission. See [Database: the action API](database.md#the-action-api).
2. **Browser roles can read, never write, tables.** `authenticated` has `SELECT` only; all
   changes go through the fifty `SECURITY DEFINER` functions. See
   [Database: visibility](database.md#who-can-see-what).
3. **Every write is idempotent and revision-fenced.** A write carries a client-generated action
   id and the revision the person saw. Replaying the same envelope returns the same receipt;
   acting on a stale revision is refused with `CONFLICT`. See
   [Architecture: writes](architecture.md#how-a-write-works).
4. **Clients never see staff information.** Internal history, findings, follow-up notes and
   the contact log is unreadable to applicants by row-level security, and the client adapter
   never even asks for them.
5. **Errors are codes, not messages.** Database errors carry `SQLSTATE` codes `VT001`-`VT007`,
   `VT009` and `VT010`, mapped once to domain codes in [`src/errors.mjs`](../../src/errors.mjs). (`VT008`
   never reaches the browser: only a migration that refuses to run raises it.) Nothing parses
   error text.
6. **Fictional data only.** Until the production security work is done (see the
   [roadmap](production-roadmap.md)), no real client data goes into any environment.

## Glossary

| Term | Meaning |
| --- | --- |
| Workspace | One site's shared data set. Every row belongs to exactly one workspace. The demo has one per class. |
| Membership | An Auth account's access to a workspace: `applicant` (a client) or `staff` (a staff member, linked to exactly one person). One active membership per account. |
| Person | A staff member record in `people` with capabilities. A staff member's person is linked to their account (`people.user_id`), and the database makes that account act as it. |
| Capability | What a person may do: `prepare`, `review`, `admin`, `followup`, `receive_documents`, `assist`. Set on the person (by the roster), and checked on every action. |
| Case | One client's tax-return application, with a readable reference such as `VT-ABCD-2345`. |
| Stage | Where a case is in the workflow: `draft` through `efiled` (with `screening` after `received` and `ready_to_efile` before `efiled`), or `closed`. |
| Revision | A counter on each case (and assistance item) that moves on every accepted action. |
| Action | A named workflow step (`CLAIM_PREPARATION`, `APPROVE_REVIEW`, ...) sent to the database as an envelope. |
| Receipt | The stored result of an accepted action, keyed by its action id, returned again on replay. |
| Preparation version | Which hand-off to review this is; it moves each time a preparer submits or resubmits. |
| Participation | The permanent record that a person helped prepare a case. It blocks them from reviewing it. |
| Client number | `#001`-style number a case gets when it is submitted, one sequence per workspace and season (migration 010). |
| Intake version | Which intake a case uses, fixed when it is created. `2`, the catalogue form of steps 0–9 with sub-steps, is the only version since migration 023 (the original four-step version 1 was removed). New cases take `workspaces.default_intake_version`. |
| Catalogue | The version-2 questions (ids, types, options, show-if rules, standard and senior wording), built from `docs/intake-questions/` into `src/intake-catalogue-data.mjs` and the private `intake_fields` table. |
| Contact details | A version-2 case's phones, best time to reach and note, kept in `case_contacts` apart from the answers. Staff see them only on cases they work on (D5). |
| Materials | The eleven-item checklist of documents the site has received for a case (`case_materials`), recorded by staff. |
