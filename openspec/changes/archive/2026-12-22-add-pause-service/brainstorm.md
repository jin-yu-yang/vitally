# Brainstorm: add-pause-service (#258)

Recorded from the design conversation with Hailey on 2026-12-21. The decisions
below were settled in that conversation; this file captures them as given.

## Background

The pilot needs a way to stop ViTally when something goes wrong (#258). There
is no pause today. While paused, PCDC falls back to paper forms. The incident
plan (how a problem is noticed, who is told, how to pause) is a separate PCDC
document and not part of this change; it will quote the break-glass statement
this change documents.

What the code does today (read during exploration):

- Every user has at most one active membership
  (`memberships_one_active_workspace`, 001). The RPCs find it through
  `vitally_private.require_membership()` (003) or
  `require_membership_under_workspace_lock()` (065). Of the 47
  `public.vitally_*` RPCs, only `vitally_create_case` (latest in 045) reads
  `memberships` inline instead of calling a helper.
- 35 tables grant SELECT to `authenticated`, guarded by permissive RLS
  policies; the browser reads about 30 of them directly
  (`src/supabase-store.mjs`).
- Every table the browser reads directly has a `workspace_id` column except
  `workspaces` (its key is `id`). `memberships` has `workspace_id`.
- Realtime `postgres_changes` watches `workspaces` in every window that
  has a channel (`CLIENT_TABLES`, `src/supabase-store.mjs:26`); Start next
  season already uses it to tell other windows. Some screens have no channel
  (setup, check-in) and learn on focus or wake.
- No Storage bucket: document uploads go to OneDrive directly
  (`src/document-upload.mjs`).
- The only outgoing email is the `accounts` edge function's invitation. It
  calls `vitally_prepare_account` and `vitally_record_account` as the
  signed-in user, then sends with the service role.
- The workspace advisory lock
  (`pg_advisory_xact_lock(hashtextextended(workspace_id::text,0))`) is taken
  by many RPCs, some of them before the membership is read (065's lock order).
- SQLSTATEs VT001–VT007 and VT009 map to client error codes
  (`src/contracts.mjs`, copied in the edge function); VT008 is the
  migration-guard code.
- `workspaces` holds `id`, `default_followup_person_id`,
  `current_season` and `default_intake_version`. No case data.

## Decisions (agreed Dec 21, not to be re-asked)

- Q1 Who pauses? Only site coordinators can pause and resume. No developer
  command.
- Q2 Where? "Pause service" on Season settings, one confirm dialog (no typed
  year).
- Q3 What does paused mean? The database refuses all reads and writes except
  what the paused screen and resume need.
- Q4 Staff screen (English): one screen in place of every page: "ViTally is
  paused", who paused it and when, use the paper forms until a site
  coordinator turns it back on, unsaved input isn't kept. No reason field.
- Q5 Site coordinators see the same screen with "Resume service" on it
  (Season settings can't load while paused).
- Q6 Client screen (EN / 简, 繁 generated): "ViTally is temporarily
  unavailable. Anything you've already saved is safe. We'll restore service as
  soon as we can." / "ViTally 暂时无法使用。您已保存的资料不会丢失。我们会尽快恢复服务。"
  No phone, no who, no paper/Airtable.
- Q7 Sign-in still works while paused but shows only the paused screen.
- Q8 Every pause and resume is recorded (who, when), like `season_starts`.
- Q9 No invitation emails or notifications go out while paused.
- Q10 Scope of a pause: **per workspace** (the site coordinator's own
  workspace). Other workspaces keep running.
- Q11 The incident plan is a separate document, out of scope.

## Approaches for "the database refuses everything"

A. **A check in every policy and every RPC.** Rewrite about 45 policies and
   47 RPCs; every future one must remember. Reads would come back empty, not
   refused. Rejected.

B. **Revoke grants while paused.** Global, not per workspace; needs the
   table owner at runtime; resume must rebuild exactly the migrations' grants
   and drifts with every later migration; a generic "permission denied" and a
   silent Realtime. Rejected.

C. **One shared gate (chosen).**
   - RPCs: `vitally_private.require_open(workspace)` raises `VT010 PAUSED`.
     It is called from both membership helpers and from
     `vitally_create_case`, so the RPC bodies don't change.
   - Direct reads: each gated table gets one **restrictive** SELECT policy
     (`as restrictive ... using (vitally_private.workspace_open(workspace_id))`),
     ANDed with the existing permissive ones, which stay as they are.
   - A database test lists every function granted to `authenticated` and
     every table with a SELECT grant, and asserts each refuses while paused,
     except a short allowlist. That keeps future RPCs and tables honest.

## Refinements agreed after the comparison

1. The shared pause-key lock is taken **only in the RPC gate**
   (`require_open` via the membership helpers), never in the restrictive
   policy's function. Reads don't wait for a pause.
2. A read that matches zero rows returns `[]`, not PAUSED (the policy
   function is never evaluated without a row). So no screen may rely on the
   error alone: every screen checks `vitally_service_state()` on load,
   sign-in, focus and wake. This goes in the design and is tested.
3. Gated tables without a `workspace_id` column must be listed with how
   each restrictive policy finds its workspace. Finding: `workspaces` is the
   only table without one (it uses `id`), and it stays ungated for SELECT
   (see Q-ws below). Every other gated table filters on its own
   `workspace_id`.
4. **Break-glass resume**: one SQL statement someone with Supabase dashboard
   access can run if the paused screen itself fails, documented in the setup
   and database docs; the PCDC incident plan will quote it. No new admin
   command.
5. During apply, confirm how Realtime behaves when a restrictive policy
   raises (whether the subscriber gets an error, nothing, or a dropped
   channel), and record the finding.
6. The invitation email: the edge function re-checks
   `vitally_service_state()` right before sending. An invitation recorded
   just before a pause can still go out a moment after it; that tiny gap is
   accepted.

## What stays readable while paused

- `vitally_service_state()` (new, outside the gate): `{paused, pausedAt,
  pausedByName, canResume}`; `canResume` = the caller is a site
  coordinator. The pauser's name comes through it, so `people` stays gated.
- `vitally_resume_service()` (new, site coordinators only, outside the gate).
- The caller's own `memberships` row and their `workspaces` row, so
  Realtime can deliver the pause and resume. Q-ws (open question 3, confirmed
  by Claude): `workspaces` holds only the id, the default follow-up person's
  id, the current season and the intake version, plus the new pause columns;
  no case data, so it stays readable while paused.
- Supabase Auth sign-in emails keep working, because sign-in does.
  `vitally_activate_client_account` is gated: a client signing in for the
  first time during a pause sees only the paused screen and is activated after
  resume.

## How windows switch

1. Realtime: the `workspaces` UPDATE reaches every subscribed window; it
   shows the paused screen at once. On resume the next UPDATE makes the window
   read everything again; unsaved input is dropped.
2. The PAUSED error: any call refused with PAUSED shows the paused screen.
3. `vitally_service_state()` on load, sign-in, focus and wake, for windows
   with no channel, missed messages and reads that return `[]`.

## Saves in flight and locks

- The gate takes a **shared** advisory lock on its own key
  (`hashtextextended('pause:'||workspace_id,0)`); pause and resume take it
  **exclusively**. Pause waits until every gated transaction in flight has
  committed; a gated call that arrives meanwhile waits, then reads
  `paused` and refuses.
- Pause does **not** take the workspace (season) lock. If it did, a writer
  holding the season lock and waiting on the gate, and pause holding the gate
  and waiting on the season lock, would deadlock. Pause takes only the pause
  key and the `workspaces` row.
- Start next season is gated like any write: in flight, pause waits for it;
  after the pause, it is refused.
- The record: `service_pauses` (workspace, paused by, paused at, resumed by,
  resumed at), RLS on with no grants, like `season_starts`.

## Migration and capabilities

- Migration **072** (main ends at 071; no open PR claims a number).
- New capability `service-pause`; MODIFIED `season-settings` (the button and
  the card).
- Checks: `npm test`, database (CI), `test:auth-browser`, `test:browser`,
  `build:hant -- --check`.

## Promotion criteria (checked before propose)

1. Scope: pause and resume one workspace's ViTally, with the paused screen,
   the record and the break-glass statement; the PCDC incident plan and any
   developer command are out.
2. Design: option C with the refinements above; no open questions left.
3. Dependencies: Supabase Realtime ready (in use; its behaviour with a raising
   policy is confirmed during apply); the accounts edge function ready (small
   change). None unknown.
4. Acceptance: listed in the proposal and specs.
5. Converged: the last turn confirmed decisions and added no alternatives.
