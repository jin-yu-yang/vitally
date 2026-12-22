## 1. Database: migration 072

- [x] 1.1 Write `tests/database-pause-service.mjs` first (failing): pause/resume authority and idempotence, the record, RPC refusal, direct-read refusal and `[]` for zero rows, another workspace unaffected, service state, the in-flight save waits, the pause-during-save refusal, no deadlock with the season lock, break-glass (and its refusal for signed-in users), and the completeness check over every executable function and readable table (design D9)
- [x] 1.2 `072_pause_service.sql` §1: `workspaces.paused_at` (who paused is kept only on the pause record), the `service_pauses` table with one open pause per workspace, RLS on and no grants
- [x] 1.3 §2: `vitally_private.require_membership_ungated()`, `require_open()` (shared pause key, then `VT010 PAUSED`), and both membership helpers re-created to call it, with the pause key before the season lock (D4, D5)
- [x] 1.4 §3: `vitally_create_case` re-created from 045 with the gate after its inline membership read; any RPC the completeness test finds validating before the gate is re-created with the gate first
- [x] 1.5 §4: `vitally_policy.workspace_open()` (no lock; raises only for the caller's own paused workspace) and one restrictive `paused_gate` SELECT policy per gated table, from an explicit list (D2)
- [x] 1.6 §5: `vitally_service_state`, `vitally_pause_service`, `vitally_resume_service` (site coordinators only, idempotent by state, no clearance check) and `vitally_private.break_glass_resume` (owner only), with grants, and §6: 047's first-sign-in trigger re-created to accept no invitation while paused (D5, D7, D11)
- [x] 1.7 Run the new file through `database-quick.yml` and record how Realtime behaves when `paused_gate` raises for a subscriber (refinement 5, design Open Questions)

## 2. Error code and edge function

- [x] 2.1 `VT010` → `PAUSED` in `src/contracts.mjs` and the accounts function's copy, with the equality unit test passing
- [x] 2.2 `supabase/functions/accounts/handler.mjs`: read `vitally_service_state` right before sending, and send nothing (`emailSent: false`) when paused or unreadable; unit tests in `tests/accounts-function.test.mjs` (D10)

## 3. Browser: store and controller

- [x] 3.1 `src/supabase-store.mjs`: `getServiceState`, `pauseService`, `resumeService`
- [x] 3.2 `src/controller.mjs`: `state.paused`; read the service state first in `load()` and in `onWake`; set it on any `PAUSED` refusal; on a realtime `workspaces` change, show the paused screen or reload on resume; the connection notice never drawn over the paused screen (D6); controller unit tests
- [x] 3.3 Pause and resume flows: the Season settings dialog sends the pause and shows the paused screen; "Resume service" sends the resume and reloads

## 4. Browser: screens and text

- [x] 4.1 The staff paused screen (English), with "Resume service" for a site coordinator and sign-out; no sidebar or lists (D8); view unit tests
- [x] 4.2 The client paused screen: keys in `src/client-text.mjs` (English and 简体), `npm run build:hant`, commit `src/zh-hant.mjs`; language switcher and sign-out kept
- [x] 4.3 Season settings: the Service card for site coordinators only, and its confirmation dialog in the shared shape (D13); view and dialog unit tests

## 5. Browser suites

- [x] 5.1 `tests/auth-browser.mjs`: sign-in while paused reaches the paused screen (staff and an invited client); resume reloads
- [x] 5.2 The story (`tests/browser.mjs`): a site coordinator pauses from Season settings, a second window (preparer with a case open, and a client) switches at once, a window with no channel switches on focus, and resume restores both; screenshots of the three paused screens

## 6. Docs

- [x] 6.1 `docs/developer/database.md`: the gate, the pause lock and its order, the allowlist, `VT010`, the completeness test, and the break-glass statement
- [x] 6.2 `docs/setup.md`: the break-glass statement under operations, and the merge-day order (072, then the accounts function, then the site)

## 7. Checks

- [x] 7.1 `npm test` and `npm run build:hant -- --check` locally
- [ ] 7.2 A full CI run on the pushed branch (checks, database, sign-in with ty2026, both story legs) linked in `verify.md`, and the story screenshots reviewed
