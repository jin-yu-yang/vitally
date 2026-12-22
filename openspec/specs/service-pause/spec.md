# service-pause Specification

## Purpose
Pausing ViTally for one workspace during an incident: only a site coordinator pauses or resumes it, from Season settings or the paused screen. While paused, the database refuses every call and every direct read of the workspace's data except what the paused screen and resume need. Staff see an English paused screen saying who paused it and when; clients see that ViTally is temporarily unavailable. Open windows switch at once, every window checks the service state before it reads, and sign-in still leads only to the paused screen. No invitation email goes out. Every pause and resume is recorded, and one SQL statement resumes every paused workspace when the paused screen itself fails.

## Requirements

### Requirement: Only a site coordinator pauses or resumes their workspace
`vitally_pause_service` and `vitally_resume_service` SHALL be allowed only for an active site coordinator of the caller's workspace, cleared or not, and SHALL be refused with `FORBIDDEN` for anyone else, before any other check and changing nothing. A pause SHALL apply to the caller's own workspace only; other workspaces SHALL keep working. Pausing a workspace that is already paused, or resuming one that is not paused, SHALL change nothing, record nothing, and return the current state.

#### Scenario: A site coordinator pauses
- **WHEN** a site coordinator calls `vitally_pause_service` in an open workspace
- **THEN** the workspace is paused, with that person and the time as who paused it and when

#### Scenario: An admin who is not a site coordinator
- **WHEN** a staff member with the Admin role who is not a site coordinator calls `vitally_pause_service` or `vitally_resume_service`
- **THEN** it is refused with `FORBIDDEN`, and nothing changes

#### Scenario: A client
- **WHEN** a client calls `vitally_pause_service`
- **THEN** it is refused with `FORBIDDEN`

#### Scenario: Pausing twice
- **WHEN** a site coordinator calls `vitally_pause_service` twice
- **THEN** the second call returns the same state, and only one pause is recorded

#### Scenario: Another workspace keeps working
- **WHEN** one workspace is paused
- **THEN** a staff member of another workspace reads cases and saves actions as before

### Requirement: Every pause and resume is recorded
Each pause SHALL record the workspace, the person who paused it and when. Each resume SHALL record who resumed it and when, on the same record. A workspace SHALL have at most one open pause. Signed-in users SHALL have no direct read or write grant on the record.

#### Scenario: A pause and a resume
- **WHEN** a site coordinator pauses a workspace and another site coordinator resumes it
- **THEN** one record holds the pauser, the pause time, the resumer and the resume time

#### Scenario: No direct access
- **WHEN** a signed-in site coordinator reads or writes the pause record table directly
- **THEN** the read returns nothing or is refused, and the write is refused

### Requirement: A paused workspace refuses every call but the paused screen's
While a workspace is paused, every RPC that a signed-in member of it can call SHALL be refused with `PAUSED` (SQLSTATE `VT010`) and change nothing, except `vitally_service_state`, `vitally_pause_service` and `vitally_resume_service`.

#### Scenario: A staff action while paused
- **WHEN** a preparer calls `vitally_apply_action` in a paused workspace
- **THEN** it is refused with `PAUSED`, and the case is unchanged

#### Scenario: A client's draft save while paused
- **WHEN** a client saves their intake draft in a paused workspace
- **THEN** it is refused with `PAUSED`, and the draft is unchanged

### Requirement: A paused workspace refuses direct reads but its own workspace and membership rows
While a workspace is paused, a direct read by one of its members of any table granted to signed-in users SHALL be refused with `PAUSED` when it would return a row, except reads of `workspaces` and `memberships`. A read that matches no row MAY return an empty list. A member of another, open workspace SHALL never be refused because of the paused workspace.

#### Scenario: A direct read while paused
- **WHEN** a staff member reads `cases` directly in a paused workspace that has cases
- **THEN** the read is refused with `PAUSED`

#### Scenario: Every callable function and readable table is covered
- **WHEN** the database test lists every function signed-in users can execute and every table they can read
- **THEN** each function outside the three allowed is refused with `PAUSED` in a paused workspace, and each table except `workspaces` and `memberships` has the pause read policy

#### Scenario: Reads of the workspace row stay allowed
- **WHEN** a member reads their `workspaces` row in a paused workspace
- **THEN** the row is returned, with when it was paused

#### Scenario: A read in an open workspace
- **WHEN** one workspace is paused and a member of another workspace reads `cases` directly
- **THEN** the read returns their own workspace's cases, with no refusal

### Requirement: A pause waits for saves already running, and saves after it are refused
A pause SHALL take effect only after every gated call already running in the workspace has finished. A gated call that starts while a pause is being made SHALL wait for it and then be refused with `PAUSED`. Reads SHALL NOT wait for a pause. A pause SHALL NOT take the workspace's season lock.

#### Scenario: A save in flight finishes
- **WHEN** a staff action is running in a transaction and a site coordinator pauses
- **THEN** the pause waits until the action commits, and the action's change is kept

#### Scenario: A save during the pause
- **WHEN** a staff action starts while the pause is waiting to commit
- **THEN** the action waits, and is refused with `PAUSED` once the pause commits

#### Scenario: No deadlock with the season lock
- **WHEN** a call holding the workspace's season lock and a pause run at the same time
- **THEN** both finish (the call first, then the pause), and no deadlock is reported

### Requirement: The service state is readable while paused
`vitally_service_state` SHALL return, for the caller's workspace, whether it is paused, when, the name of the person who paused it, whether the caller can resume (a site coordinator), and whether the caller is staff or a client. For a client it SHALL return null for both the pause time and the pauser's name. It SHALL be refused with `FORBIDDEN` for a caller with no active membership. It SHALL work whether the workspace is paused or not.

#### Scenario: A preparer reads the state
- **WHEN** a preparer calls `vitally_service_state` in a paused workspace
- **THEN** it returns paused, the pause time, the pauser's name, and that they cannot resume

#### Scenario: A site coordinator reads the state
- **WHEN** a site coordinator calls `vitally_service_state` in a paused workspace
- **THEN** it returns that they can resume

#### Scenario: A client reads the state
- **WHEN** a client calls `vitally_service_state` in a paused workspace
- **THEN** it returns paused, with no pause time and no pauser's name, and that they cannot resume

### Requirement: Staff see one paused screen in place of every page
While their workspace is paused, a staff window SHALL show only the paused screen, in English: "ViTally is paused", who paused it and when, that staff should use the paper forms until a site coordinator turns ViTally back on, and that input not saved before the pause wasn't kept. There SHALL be no reason field. The window SHALL keep the sign-out control and draw no sidebar, list or page. A site coordinator's paused screen SHALL also show "Resume service".

#### Scenario: A preparer's window when the pause lands
- **WHEN** a preparer has a case open and a site coordinator pauses the workspace
- **THEN** the preparer's window shows the paused screen with the pauser's name and the time, and the case page is gone

#### Scenario: A site coordinator resumes
- **WHEN** a site coordinator presses "Resume service" on the paused screen
- **THEN** the workspace is resumed, and their window loads again on their home screen

#### Scenario: A preparer has no resume
- **WHEN** a preparer sees the paused screen
- **THEN** there is no "Resume service"

### Requirement: Clients see that ViTally is temporarily unavailable
While their workspace is paused, a client window SHALL show only this, in the client's language: "ViTally is temporarily unavailable. Anything you've already saved is safe. We'll restore service as soon as we can." In 简体: "ViTally 暂时无法使用。您已保存的资料不会丢失。我们会尽快恢复服务。" The 繁體 text SHALL be generated from the 简体. It SHALL NOT show a phone number, who paused it, or any mention of paper or Airtable. The language switcher and sign-out SHALL stay.

#### Scenario: A client in 简体
- **WHEN** a client whose language is 简体 has their application open and the workspace is paused
- **THEN** the window shows "ViTally 暂时无法使用。您已保存的资料不会丢失。我们会尽快恢复服务。" and nothing else from the application

#### Scenario: A client switches to 繁體
- **WHEN** that client switches to 繁體 on the paused screen
- **THEN** the generated 繁體 text is shown

### Requirement: Open windows switch to the paused screen at once, and load again on resume
A window SHALL show the paused screen as soon as it learns of the pause: from the realtime change to its `workspaces` row, from any call refused with `PAUSED`, or from reading `vitally_service_state`. When the workspace is resumed, a paused window SHALL load again, and input that wasn't saved SHALL NOT be kept.

#### Scenario: Realtime
- **WHEN** a window with a realtime channel is open and the workspace is paused
- **THEN** it shows the paused screen without any action by its user

#### Scenario: Resume reloads other windows
- **WHEN** a staff window shows the paused screen and a site coordinator resumes elsewhere
- **THEN** the staff window loads again and shows its home screen

### Requirement: Every window checks the service state before it reads
Every window SHALL read `vitally_service_state` before any other read on load, after sign-in, on focus, on coming back online and on becoming visible, so that a window with no realtime channel, a missed message, or a read that returned no rows still shows the paused screen.

#### Scenario: A window with no channel
- **WHEN** a staff member on the setup screen (no realtime channel) returns to the tab after a pause
- **THEN** the window shows the paused screen

#### Scenario: An empty list is not mistaken for no work
- **WHEN** a client with no documents opens ViTally in a paused workspace
- **THEN** the window shows the paused screen, not an empty documents list

### Requirement: Sign-in still works while paused
Signing in SHALL work while a workspace is paused, and SHALL lead only to the paused screen. A client whose account is activated on first sign-in SHALL NOT be activated while paused; activation SHALL happen on their window's first read after the resume, with no new sign-in needed.

#### Scenario: Staff sign in while paused
- **WHEN** a staff member signs in with their email code while the workspace is paused
- **THEN** they reach the paused screen

#### Scenario: An invited client signs in while paused
- **WHEN** an invited client signs in for the first time while the workspace is paused
- **THEN** they see the client paused screen, and their invitation stays unaccepted until their window's first read after the resume

### Requirement: No invitation email is sent while paused
The accounts function SHALL read the service state immediately before sending an invitation email, and SHALL send nothing and report that no email was sent when the workspace is paused or the state can't be read. Preparing and recording an invitation SHALL be refused with `PAUSED` while paused. An invitation recorded before a pause commits MAY still be sent if its final check came before the pause.

#### Scenario: Inviting while paused
- **WHEN** an admin's window still open from before the pause sends an invitation
- **THEN** it is refused with `PAUSED`, and no email is sent

#### Scenario: The pause lands before the send
- **WHEN** an invitation is recorded and the workspace is paused before the function's final check
- **THEN** no email is sent, and the answer says the email wasn't sent

### Requirement: One SQL statement resumes every paused workspace
Someone with the database owner's access (the Supabase dashboard's SQL editor) SHALL be able to resume every paused workspace with one statement: `select vitally_private.break_glass_resume(id) from public.workspaces where paused_at is not null;`. It SHALL close each open pause record as resumed by break-glass, with no person. Signed-in users SHALL NOT be able to run it. The setup and database docs SHALL give the statement.

#### Scenario: The paused screen fails
- **WHEN** the owner runs the statement while one workspace is paused
- **THEN** the workspace is open again, its record is closed as resumed by break-glass, and open windows load again

#### Scenario: A signed-in user tries it
- **WHEN** a signed-in site coordinator calls `break_glass_resume`
- **THEN** it is refused
