## Why

The pilot needs a way to stop ViTally quickly when something goes wrong (#258): a data problem, a wrong screen shown to clients, a suspected leak. Today there is no pause. A site coordinator should be able to stop all reads and writes in their workspace at once, send everyone to paper, and turn it back on, with a record of who did it. If the paused screen itself fails, someone with Supabase dashboard access needs one statement that resumes service.

## What Changes

- **Pause and resume a workspace.** A site coordinator presses "Pause service" on Season settings and confirms once. While the workspace is paused, the database refuses every RPC and every direct table read in it. The only exceptions are what the paused screen and resume need. A site coordinator resumes from the paused screen.
- **One gate in the database.** A shared gate in the membership helpers refuses RPCs with the new error `PAUSED` (SQLSTATE `VT010`). One restrictive SELECT policy per gated table refuses direct reads. The existing policies and RPC bodies stay as they are. A database test checks that every RPC and table granted to signed-in users is gated or on a short allowlist.
- **The paused screen.** Staff (in English) see "ViTally is paused", who paused it and when, and an instruction to use the paper forms and that unsaved input isn't kept. Site coordinators also see "Resume service". Clients (English, 简体, 繁體) see that ViTally is temporarily unavailable and that what they saved is safe. Sign-in still works but leads only to this screen.
- **Windows switch at once.** Realtime delivers the pause through the `workspaces` row. A `PAUSED` refusal also switches the window, and every screen checks the service state on load, sign-in, focus and wake. On resume, windows load again.
- **Pause waits for saves in flight.** Saves running when a pause starts finish first. Saves that arrive during the pause wait for it and are then refused.
- **A record.** Every pause and resume is recorded (who, when) in a new `service_pauses` table.
- **No invitation emails while paused.** The accounts function checks the service state again right before it sends an email.
- **Break-glass resume.** One documented SQL statement resumes every paused workspace from the Supabase dashboard.

## Capabilities

### New Capabilities
- `service-pause`: pausing and resuming a workspace, what the database refuses and allows while paused, the paused screens for staff, site coordinators and clients, how open windows switch, the pause record, the invitation email check and the break-glass resume.

### Modified Capabilities
- `season-settings`: the page gains a Service card with "Pause service" and its confirmation dialog, for site coordinators only.

## Impact

- **Database:** migration `072_pause_service.sql`. It adds two pause columns to `workspaces`, the `service_pauses` table, the gate functions, the changed membership helpers and `vitally_create_case`, restrictive SELECT policies on the gated tables, `vitally_service_state`, `vitally_pause_service`, `vitally_resume_service` and the break-glass function. The error code `VT010 PAUSED` is added to `src/contracts.mjs` and to the accounts function's copy.
- **Edge function:** `supabase/functions/accounts/handler.mjs` re-checks the service state before sending. It must be deployed with the migration.
- **Browser:** `src/supabase-store.mjs` (service state, pause and resume calls), `src/controller.mjs` (the paused state and the checks on load, sign-in, focus and wake), the views (the paused screens and the Season settings card), `src/client-text.mjs` and the generated `src/zh-hant.mjs`.
- **Docs:** `docs/setup.md` and `docs/developer/database.md` (the gate and the break-glass statement).
- **Tests:** unit tests, a new `tests/database-pause-service.mjs`, the auth browser suite and the story.
- **Hosted:** 072 and the accounts function are deployed together on merge day.
