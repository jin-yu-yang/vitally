import { TEST_SITE_NUMBER } from "./database-fixture.mjs";

// Next Saturday in New York, open 10 to 16, and a preparer shift at 12 to 13
// on it, for the schedule entry points below.
async function scheduleContext(f) {
  const { rows } = await f.sql(
    `select to_char((now() at time zone 'America/New_York')::date
        + ((6 - extract(isodow from (now() at time zone 'America/New_York')::date)::int + 7) % 7 + 7),'YYYY-MM-DD') as d,
       w.current_season as season
      from public.workspaces w where w.id=$1`,
    [f.workspaceId],
  );
  const before = (
    await f.sql("select site_hours,revision from public.schedule_settings where workspace_id=$1", [f.workspaceId])
  ).rows[0];
  await f.sql(
    `insert into public.schedule_settings(workspace_id,site_hours) values($1,'{"6":{"open":10,"close":16}}')
      on conflict (workspace_id) do update set site_hours=excluded.site_hours,revision=public.schedule_settings.revision+1`,
    [f.workspaceId],
  );
  const shift = await f.sql(
    `insert into public.shifts(workspace_id,season,person_id,shift_date,start_hour,end_hour,role)
      values($1,$2,$3,$4,12,13,'preparer') returning id`,
    [f.workspaceId, rows[0].season, f.preparerId, rows[0].d],
  );
  return {
    scheduleVolunteerId: f.preparerId,
    scheduleSaturday: rows[0].d,
    scheduleShiftId: shift.rows[0].id,
    scheduleSettingsBefore: before ?? null,
  };
}

// Leaves the workspace's shifts and schedule settings as scheduleContext found
// them (the suite calls an entry's `cleanup` after its member call).
async function scheduleCleanup(f, context) {
  await f.sql("delete from public.shifts where workspace_id=$1", [f.workspaceId]);
  const before = context.scheduleSettingsBefore;
  if (before)
    await f.sql("update public.schedule_settings set site_hours=$2,revision=$3 where workspace_id=$1", [
      f.workspaceId,
      before.site_hours,
      before.revision,
    ]);
  else await f.sql("delete from public.schedule_settings where workspace_id=$1", [f.workspaceId]);
}

// Leaves the workspace without check-ins (for the check-in entries).
async function checkInCleanup(f) {
  await f.sql("delete from public.check_ins where workspace_id=$1", [f.workspaceId]);
}

// Yesterday in New York and the preparer, for the admin check-in entries.
async function checkInContext(f) {
  const { rows } = await f.sql(
    "select to_char((now() at time zone 'America/New_York')::date-1,'YYYY-MM-DD') as d",
  );
  return { checkInVolunteerId: f.preparerId, checkInYesterday: rows[0].d };
}

// Every public application entry point installed so far, with a valid argument
// shape, the exact receipt it answers with, and the member allowed to call it.
// The database suite asserts this list matches exactly what the database
// exposes, calls each one anonymously, and then calls the same shape as a
// member so blanket denial cannot pass. Later migrations add their entry point
// here as they install it.
export const RPC_SIGNATURES = Object.freeze([
  Object.freeze({
    name: "vitally_create_case",
    signature: "vitally_create_case(uuid,text,jsonb)",
    authorized: (f) => f.applicantA,
    receiptKeys: Object.freeze(["actionId", "caseId", "reference", "revision"]),
    args: () => ({
      p_action_id: crypto.randomUUID(),
      p_mode: "client",
      p_answers: {},
    }),
  }),
  Object.freeze({
    name: "vitally_apply_action",
    signature: "vitally_apply_action(uuid,uuid,bigint,text,jsonb)",
    authorized: (f) => f.applicantA,
    receiptKeys: Object.freeze(["actionId", "caseId", "reference", "revision"]),
    // The draft in `context` is the caller's own, so this shape is a legitimate
    // request: only the missing session makes the anonymous call fail.
    args: (context) => ({
      p_action_id: crypto.randomUUID(),
      p_case_id: context.draftCaseId,
      p_expected_revision: context.draftRevision,
      p_type: "SAVE_ANSWERS",
      p_payload: { answers: { addr_city: "Pittsburgh" } },
    }),
  }),
  Object.freeze({
    name: "vitally_assistance_action",
    signature: "vitally_assistance_action(uuid,uuid,bigint,text,text)",
    // Assistance is staff work, so its positive control is the Site
    // Coordinator, who holds `assist`, claiming the open item.
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["actionId", "itemId", "revision"]),
    args: (context) => ({
      p_action_id: crypto.randomUUID(),
      p_item_id: context.assistanceItemId,
      p_expected_revision: context.assistanceRevision,
      p_type: "CLAIM",
      p_note: "",
    }),
  }),
  // The contact log (OpenSpec change add-contact-log): staff work on any case
  // a staff member can open.
  Object.freeze({
    name: "vitally_log_contact",
    signature: "vitally_log_contact(uuid,uuid,uuid,jsonb)",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["actionId", "contactId", "caseId", "revision"]),
    args: (context) => ({
      p_action_id: crypto.randomUUID(),
      p_case_id: context.contactCaseId,
      p_followup_id: null,
      p_entry: context.contactEntry,
    }),
  }),
  // The season-end close (OpenSpec change adjust-filing-to-pcdc): an admin
  // closes the listed signing cases. An approved case is the target.
  Object.freeze({
    name: "vitally_close_unsigned",
    signature: "vitally_close_unsigned(uuid,jsonb,boolean)",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["actionId", "cases"]),
    args: (context) => ({
      p_action_id: crypto.randomUUID(),
      p_cases: [{ caseId: context.exitCaseId, revision: context.exitCaseRevision }],
      p_confirmed: true,
    }),
  }),
  Object.freeze({
    name: "vitally_edit_contact",
    signature: "vitally_edit_contact(uuid,uuid,bigint,jsonb)",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["actionId", "contactId", "caseId", "revision"]),
    // The entry in `context` was logged by the same staff member at revision 1.
    args: (context) => ({
      p_action_id: crypto.randomUUID(),
      p_contact_id: context.contactId,
      p_expected_revision: 1,
      p_entry: { ...context.contactEntry, note: "Corrected." },
    }),
  }),
  // The volunteer Roster (OpenSpec change add-volunteer-roster-records): an
  // admin adds a volunteer with no sign-in.
  Object.freeze({
    name: "vitally_save_volunteer",
    signature: "vitally_save_volunteer(uuid,uuid,bigint,jsonb)",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["actionId", "personId", "revision"]),
    args: () => ({
      p_action_id: crypto.randomUUID(),
      p_volunteer_id: null,
      p_expected_revision: null,
      p_volunteer: {
        name: "Sample Volunteer", email: `v-${crypto.randomUUID()}@example.org`, phone: null,
        works: "on_site", languages: ["english"], otherLanguage: null, roles: ["greeter"], certificates: ["vsc"],
        isNew: false, photoIdChecked: false,
      },
    }),
  }),
  // Case labels (OpenSpec change add-case-labels): staff create labels and put
  // them on cases they can open. `context.labelId` is a starter label of the
  // workspace; the new-label call carries a fresh name so it is unique.
  Object.freeze({
    name: "vitally_save_label",
    signature: "vitally_save_label(uuid,uuid,bigint,jsonb)",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["actionId", "labelId", "revision"]),
    args: () => ({
      p_action_id: crypto.randomUUID(),
      p_label_id: null,
      p_expected_revision: null,
      p_label: { name: `L-${crypto.randomUUID().slice(0, 8)}`, color: "sky" },
    }),
  }),
  Object.freeze({
    name: "vitally_set_case_label",
    signature: "vitally_set_case_label(uuid,uuid,uuid,boolean)",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["actionId", "caseId", "labelId", "on"]),
    args: (context) => ({
      p_action_id: crypto.randomUUID(),
      p_case_id: context.contactCaseId,
      p_label_id: context.labelId,
      p_on: true,
    }),
  }),
  // A staff member's own clearance (OpenSpec change add-volunteer-clearance).
  Object.freeze({
    name: "vitally_my_clearance",
    signature: "vitally_my_clearance()",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze([
      "capabilities",
      "cleared",
      "isAdmin",
      "isSiteCoordinator",
      "missing",
      "scheduleViewer",
      "siteCheck",
      "siteCoordinatorName",
      "uploadUrl",
    ]),
    args: () => ({}),
  }),
  // Sign-in accounts (OpenSpec change add-account-invitations). An entry's
  // optional `context(f)` adds the targets its arguments name; the suite calls
  // it before the anonymous call.
  // The read-only check: inviting an address nobody holds.
  Object.freeze({
    name: "vitally_prepare_account",
    signature: "vitally_prepare_account(uuid,text,jsonb)",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["accountRevision", "email", "op", "reusableUserId", "volunteerId"]),
    args: () => ({
      p_action_id: crypto.randomUUID(),
      p_op: "invite",
      p_target: { email: `invite-${crypto.randomUUID()}@example.org` },
    }),
  }),
  // Inviting a client: a confirmed auth user with no account, as the Edge
  // Function would have created it.
  Object.freeze({
    name: "vitally_record_account",
    signature: "vitally_record_account(uuid,text,jsonb,uuid)",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["accountRevision", "actionId", "email", "status"]),
    context: async (f) => {
      const { userId, email } = await f.provision();
      return { inviteUserId: userId, inviteEmail: email };
    },
    args: (context) => ({
      p_action_id: crypto.randomUUID(),
      p_op: "invite",
      p_target: { email: context.inviteEmail },
      p_user_id: context.inviteUserId,
    }),
  }),
  // Deactivating a staff member with no open work, at their account revision.
  Object.freeze({
    name: "vitally_deactivate_account",
    signature: "vitally_deactivate_account(uuid,uuid,bigint)",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["accountRevision", "actionId", "status"]),
    context: async (f) => {
      const key = `sig_off_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
      const { personId } = await f.staff({ key, name: "Morgan Hale", capabilities: ["prepare"], cleared: false });
      return { accountVolunteerId: personId, accountRevision: 1 };
    },
    args: (context) => ({
      p_action_id: crypto.randomUUID(),
      p_volunteer_id: context.accountVolunteerId,
      p_expected_revision: context.accountRevision,
    }),
  }),
  // Reactivating a staff member whose account is deactivated.
  Object.freeze({
    name: "vitally_reactivate_account",
    signature: "vitally_reactivate_account(uuid,uuid,bigint)",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["accountRevision", "actionId", "status"]),
    context: async (f) => {
      const key = `sig_on_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
      const { personId } = await f.staff({ key, name: "Quinn Darby", capabilities: ["prepare"], cleared: false });
      const { data, error } = await f.siteCoordinator.rpc("vitally_deactivate_account", {
        p_action_id: crypto.randomUUID(),
        p_volunteer_id: personId,
        p_expected_revision: 1,
      });
      if (error) throw new Error(`deactivate for the reactivate shape: ${error.code}`);
      return { accountVolunteerId: personId, accountRevision: data.accountRevision };
    },
    args: (context) => ({
      p_action_id: crypto.randomUUID(),
      p_volunteer_id: context.accountVolunteerId,
      p_expected_revision: context.accountRevision,
    }),
  }),
  // Making a staff member with an active account a site coordinator (change
  // add-season-settings, design D4), at their account revision.
  Object.freeze({
    name: "vitally_set_site_coordinator",
    signature: "vitally_set_site_coordinator(uuid,uuid,bigint,boolean)",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["accountRevision", "actionId", "isSiteCoordinator", "volunteerId"]),
    context: async (f) => {
      const key = `sig_sc_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
      const { personId } = await f.staff({ key, name: "Rory Vance", capabilities: ["prepare"], cleared: false });
      return { siteCoordinatorVolunteerId: personId, siteCoordinatorRevision: 1 };
    },
    args: (context) => ({
      p_action_id: crypto.randomUUID(),
      p_volunteer_id: context.siteCoordinatorVolunteerId,
      p_expected_revision: context.siteCoordinatorRevision,
      p_granted: true,
    }),
  }),
  // Applicant-safe OneDrive read: returns only the client upload URL and never
  // the certificate / photo-ID link reserved for site coordinators.
  Object.freeze({
    name: "vitally_client_documents_link",
    signature: "vitally_client_documents_link()",
    authorized: (f) => f.applicantA,
    receiptKeys: Object.freeze(["clientDocumentsUrl"]),
    args: () => ({}),
  }),
  // The Season settings page in one read, for a workspace admin (change
  // add-season-settings, design D5). It never carries the SIDN.
  Object.freeze({
    name: "vitally_season_settings",
    signature: "vitally_season_settings()",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze([
      "canEdit",
      "candidates",
      "certificateUploadUrl",
      "clientDocumentsUrl",
      "history",
      "lastExport",
      "revision",
      "schedule",
      "season",
      "siteCoordinators",
      "siteNumber",
    ]),
    args: () => ({}),
  }),
  // The season export (add-season-export): no action id, no receipt; the answer is the
  // whole season, recorded as an export.
  Object.freeze({
    name: "vitally_export_season",
    signature: "vitally_export_season()",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze([
      "cases",
      "clientEvents",
      "contactAttempts",
      "contactLog",
      "documentRequests",
      "events",
      "exportedAt",
      "exportedByName",
      "followups",
      "helpRequests",
      "season",
    ]),
    args: () => ({}),
  }),
  // Saving the two upload links at the settings revision (design D5): 0 while
  // the workspace has no row.
  Object.freeze({
    name: "vitally_save_season_settings",
    signature: "vitally_save_season_settings(uuid,bigint,jsonb)",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["certificateUploadUrl", "clientDocumentsUrl", "revision", "season"]),
    context: async (f) => {
      const { rows } = await f.sql("select revision::int as revision from public.season_settings where workspace_id=$1", [
        f.workspaceId,
      ]);
      return { seasonSettingsRevision: rows[0]?.revision ?? 0 };
    },
    args: (context) => ({
      p_action_id: crypto.randomUUID(),
      p_expected_revision: context.seasonSettingsRevision,
      p_settings: { certificateUploadUrl: "https://example.org/certificates", clientDocumentsUrl: null },
    }),
  }),
  // Saving the site hours and coverage targets at the schedule settings
  // revision (add-volunteer-schedule, design D4): 0 while the workspace has no
  // row.
  Object.freeze({
    name: "vitally_save_schedule_settings",
    signature: "vitally_save_schedule_settings(uuid,bigint,jsonb)",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["revision", "siteHours", "targets"]),
    context: async (f) => {
      const { rows } = await f.sql("select revision::int as revision from public.schedule_settings where workspace_id=$1", [
        f.workspaceId,
      ]);
      return { scheduleSettingsRevision: rows[0]?.revision ?? 0 };
    },
    args: (context) => ({
      p_action_id: crypto.randomUUID(),
      p_expected_revision: context.scheduleSettingsRevision,
      p_settings: {
        siteHours: { 6: { open: 10, close: 16 } },
        targets: { preparersNeeded: 2, reviewersNeeded: 1, onSiteNeeded: 1 },
      },
    }),
  }),
  // Saving and removing shifts (add-volunteer-schedule, design D2, D4). The
  // context opens next Saturday 10 to 16 in the site hours and gives each call
  // its own target: save adds a preparer shift for the fixture's preparer at
  // 10 to 11, remove takes a shift at 12 to 13 that it inserts.
  Object.freeze({
    name: "vitally_save_shift",
    signature: "vitally_save_shift(uuid,uuid,bigint,jsonb)",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["revision", "shiftId"]),
    context: async (f) => scheduleContext(f),
    cleanup: scheduleCleanup,
    args: (context) => ({
      p_action_id: crypto.randomUUID(),
      p_shift_id: null,
      p_expected_revision: null,
      p_shift: {
        volunteerId: context.scheduleVolunteerId,
        date: context.scheduleSaturday,
        startHour: 10,
        endHour: 11,
        role: "preparer",
      },
    }),
  }),
  Object.freeze({
    name: "vitally_remove_shift",
    signature: "vitally_remove_shift(uuid,uuid,bigint)",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["removed", "revision", "shiftId"]),
    context: async (f) => scheduleContext(f),
    cleanup: scheduleCleanup,
    args: (context) => ({
      p_action_id: crypto.randomUUID(),
      p_shift_id: context.scheduleShiftId,
      p_expected_revision: 1,
    }),
  }),
  // One day of the schedule (design D3, D5, D6): a read that writes nothing,
  // for an admin, so the answer carries the candidates.
  Object.freeze({
    name: "vitally_schedule_day",
    signature: "vitally_schedule_day(date)",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze([
      "anyOpen",
      "canEdit",
      "canEditSettings",
      "candidates",
      "date",
      "hours",
      "settingsRevision",
      "shifts",
      "checkIns", // 060
      "targets",
      "weekday",
    ]),
    args: () => ({ p_date: "2027-02-06" }),
  }),
  // The caller's own shifts this week (add-volunteer-schedule, design D5): a
  // read for the caller that writes nothing.
  Object.freeze({
    name: "vitally_my_shifts",
    signature: "vitally_my_shifts()",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["shifts", "weekEnd", "weekStart"]),
    args: () => ({}),
  }),
  // Self check-in and check-out (add-volunteer-check-in, design D3): the caller's
  // own day. The site coordinator is cleared and on the roster. A check-out
  // needs an open check-in, which its context inserts.
  Object.freeze({
    name: "vitally_my_check_in",
    signature: "vitally_my_check_in()",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["canCheckIn", "open", "today"]),
    args: () => ({}),
  }),
  Object.freeze({
    name: "vitally_check_in",
    signature: "vitally_check_in(uuid)",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["open"]),
    args: () => ({ p_action_id: crypto.randomUUID() }),
    cleanup: checkInCleanup,
  }),
  Object.freeze({
    name: "vitally_check_out",
    signature: "vitally_check_out(uuid)",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["checkInId", "checkedInAt", "checkedOutAt"]),
    args: () => ({ p_action_id: crypto.randomUUID() }),
    context: async (f) => {
      await f.sql(
        `insert into public.check_ins(workspace_id,season,person_id,check_in_date,checked_in_at)
          select w.id,w.current_season,$2,(now() at time zone 'America/New_York')::date,now()-interval '1 second'
          from public.workspaces w where w.id=$1`,
        [f.workspaceId, f.siteCoordinatorId],
      );
      return {};
    },
    cleanup: checkInCleanup,
  }),
  // Admin corrections and hours (add-volunteer-check-in, design D4, D8). The
  // site coordinator is an admin. A save adds a check-in for the preparer
  // yesterday, a removal takes one that its context inserts, and the hours are
  // a read.
  Object.freeze({
    name: "vitally_save_check_in",
    signature: "vitally_save_check_in(uuid,uuid,bigint,jsonb)",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze([
      "checkInId", "checkedInAt", "checkedOutAt", "correctedByName", "endsAt", "flags", "minutes", "name",
      "revision", "state", "volunteerId",
    ]),
    args: (context) => ({
      p_action_id: crypto.randomUUID(),
      p_check_in_id: null,
      p_expected_revision: null,
      p_check_in: { volunteerId: context.checkInVolunteerId, date: context.checkInYesterday, checkedIn: "10:00", checkedOut: "13:00" },
    }),
    context: async (f) => checkInContext(f),
    cleanup: checkInCleanup,
  }),
  Object.freeze({
    name: "vitally_remove_check_in",
    signature: "vitally_remove_check_in(uuid,uuid,bigint)",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["checkInId", "revision"]),
    args: (context) => ({
      p_action_id: crypto.randomUUID(),
      p_check_in_id: context.checkInId,
      p_expected_revision: 1,
    }),
    context: async (f) => {
      const context = await checkInContext(f);
      const { rows } = await f.sql(
        `insert into public.check_ins(workspace_id,season,person_id,check_in_date,checked_in_at,checked_out_at)
          select w.id,w.current_season,$2,$3::date,
           ($3::date+time '10:00')::timestamp at time zone 'America/New_York',
           ($3::date+time '11:00')::timestamp at time zone 'America/New_York'
          from public.workspaces w where w.id=$1 returning id`,
        [f.workspaceId, f.preparerId, context.checkInYesterday],
      );
      return { ...context, checkInId: rows[0].id };
    },
    cleanup: checkInCleanup,
  }),
  Object.freeze({
    name: "vitally_hours_this_week",
    signature: "vitally_hours_this_week()",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["hours", "weekEnd", "weekStart"]),
    args: () => ({}),
  }),
  // Setting the site's SIDN (design D5): the answer says only that it is set.
  // The fixture's own number (TEST_SITE_NUMBER), so the site check elsewhere
  // keeps passing.
  Object.freeze({
    name: "vitally_set_site_number",
    signature: "vitally_set_site_number(uuid,text)",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["set", "updatedAt"]),
    args: () => ({ p_action_id: crypto.randomUUID(), p_sidn: TEST_SITE_NUMBER }),
  }),
  // Start next season (change add-start-next-season). A start is one-way, and
  // the suite's own cases are open, so the member call is the domain refusal
  // (`memberRefusal`), which still proves the member reaches the function; the
  // starts themselves are in tests/database-start-next-season.mjs.
  Object.freeze({
    name: "vitally_start_next_season",
    signature: "vitally_start_next_season(uuid,smallint,smallint)",
    authorized: (f) => f.siteCoordinator,
    memberRefusal: "SEASON_NOT_FINISHED",
    receiptKeys: Object.freeze(["actionId", "deactivated", "defaultFollowupMoved", "season"]),
    context: async (f) => {
      const { rows } = await f.sql("select current_season::int as season from public.workspaces where id=$1", [
        f.workspaceId,
      ]);
      return { season: rows[0].season };
    },
    args: (context) => ({
      p_action_id: crypto.randomUUID(),
      p_expected_season: context.season,
      p_typed_year: context.season + 1,
    }),
  }),
  // A volunteer marking their own document sent (change add-clearance-uploads,
  // design D2). The Site Coordinator has a current-season entry of their own.
  Object.freeze({
    name: "vitally_mark_upload_sent",
    signature: "vitally_mark_upload_sent(uuid,text)",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["actionId", "document", "sentAt"]),
    args: () => ({ p_action_id: crypto.randomUUID(), p_document: "form13615" }),
  }),
  // An admin marking a sent document reviewed, at the volunteer revision
  // (design D3).
  Object.freeze({
    name: "vitally_mark_upload_reviewed",
    signature: "vitally_mark_upload_reviewed(uuid,uuid,bigint,text,text)",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["actionId", "personId", "revision"]),
    context: async (f) => {
      const key = `sig_rv_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
      const { personId } = await f.staff({ key, name: "Quinn Harlow", capabilities: ["prepare"], cleared: false });
      const { rows } = await f.sql("select revision::int as revision from public.volunteer_profiles where person_id=$1", [personId]);
      return { reviewVolunteerId: personId, reviewRevision: rows[0].revision };
    },
    args: (context) => ({
      p_action_id: crypto.randomUUID(),
      p_volunteer_id: context.reviewVolunteerId,
      p_expected_revision: context.reviewRevision,
      p_document: "form13615",
      p_reason: "Not signed",
    }),
  }),
  // A staff member's own profile (OpenSpec change add-my-profile, design D1, D2).
  Object.freeze({
    name: "vitally_my_profile",
    signature: "vitally_my_profile()",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze([
      "accountStatus",
      "certificates",
      "email",
      "form13615",
      "languages",
      "name",
      "otherLanguage",
      "personId",
      "phone",
      "revision",
      "roles",
      "siteCoordinatorName",
      "uploadUrl",
      "usualDays",
      "works",
    ]),
    args: () => ({}),
  }),
  Object.freeze({
    name: "vitally_save_my_profile",
    signature: "vitally_save_my_profile(uuid,bigint,jsonb)",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["actionId", "personId", "revision"]),
    context: async (f) => {
      const { rows } = await f.sql(
        "select vp.revision::int as revision from public.volunteer_profiles vp join public.people p on p.id=vp.person_id where p.workspace_id=$1 and p.person_key='site_coordinator'",
        [f.workspaceId],
      );
      return { profileRevision: rows[0].revision };
    },
    args: (context) => ({
      p_action_id: crypto.randomUUID(),
      p_expected_revision: context.profileRevision,
      p_profile: {
        name: "Avery Lin", phone: null, works: "on_site", languages: ["english"], otherLanguage: null, usualDays: [],
      },
    }),
  }),
  // Removing a staff member with no open work from this season's roster
  // (change add-remove-from-roster, migration 059), at their profile revision.
  Object.freeze({
    name: "vitally_remove_from_roster",
    signature: "vitally_remove_from_roster(uuid,uuid,bigint)",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["accountDeactivated", "actionId", "revision", "shiftsRemoved", "volunteerId"]),
    context: async (f) => {
      const key = `sig_rm_${crypto.randomUUID().replaceAll("-", "").slice(0, 12)}`;
      const { personId } = await f.staff({ key, name: "Jules Arden", capabilities: ["prepare"] });
      const { rows } = await f.sql(
        "select revision::int as revision from public.volunteer_profiles where workspace_id=$1 and person_id=$2",
        [f.workspaceId, personId],
      );
      return { removeVolunteerId: personId, removeRevision: rows[0].revision };
    },
    args: (context) => ({
      p_action_id: crypto.randomUUID(),
      p_volunteer_id: context.removeVolunteerId,
      p_expected_revision: context.removeRevision,
    }),
  }),
  // The office panel's client list: an array, each element of this shape.
  Object.freeze({
    name: "vitally_client_invitations",
    signature: "vitally_client_invitations()",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["accountRevision", "activatedAt", "email", "expiresAt", "invitedAt", "status"]),
    args: () => ({}),
  }),
  // Cancelling a client's invitation by email, at its revision (design D10).
  Object.freeze({
    name: "vitally_cancel_invitation",
    signature: "vitally_cancel_invitation(uuid,jsonb,bigint)",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["actionId", "status"]),
    context: async (f) => {
      const { userId, email } = await f.provision();
      const { error } = await f.siteCoordinator.rpc("vitally_record_account", {
        p_action_id: crypto.randomUUID(),
        p_op: "invite",
        p_target: { email },
        p_user_id: userId,
      });
      if (error) throw new Error(`invite for the cancel shape: ${error.code}`);
      return { cancelEmail: email };
    },
    args: (context) => ({
      p_action_id: crypto.randomUUID(),
      p_target: { email: context.cancelEmail },
      p_expected_revision: 1,
    }),
  }),
  // The Roster read's expiry sweep (design D11).
  Object.freeze({
    name: "vitally_expire_invitations",
    signature: "vitally_expire_invitations()",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["cancelled", "failed", "inUse"]),
    args: () => ({}),
  }),
  // The site check (design D12): only a volunteer whose account is invited may
  // call it, so the context makes one with Create account's record and keeps
  // their client on the fixture for `authorized`. A wrong number is a result.
  Object.freeze({
    name: "vitally_complete_site_check",
    signature: "vitally_complete_site_check(text,text)",
    authorized: (f) => f.siteCheckVolunteer,
    receiptKeys: Object.freeze(["attemptsLeft", "reason", "status"]),
    context: async (f) => {
      const { client, userId, email } = await f.provision();
      const saved = await f.siteCoordinator.rpc("vitally_save_volunteer", {
        p_action_id: crypto.randomUUID(),
        p_volunteer_id: null,
        p_expected_revision: null,
        p_volunteer: {
          name: "Sample Volunteer", email, phone: null, works: "on_site", languages: ["english"],
          otherLanguage: null, roles: [], certificates: [], isNew: false, photoIdChecked: false,
        },
      });
      if (saved.error) throw new Error(`volunteer for the site check shape: ${saved.error.code}`);
      const { error } = await f.siteCoordinator.rpc("vitally_record_account", {
        p_action_id: crypto.randomUUID(),
        p_op: "create",
        p_target: { volunteerId: saved.data.personId },
        p_user_id: userId,
      });
      if (error) throw new Error(`create account for the site check shape: ${error.code}`);
      f.siteCheckVolunteer = client;
      return {};
    },
    args: () => ({ p_name: "Sample Volunteer", p_sidn: "S99999999" }),
  }),
  // A client's first read (review round 2, design D15): the fixture's client,
  // whose account is already active, answers its status.
  Object.freeze({
    name: "vitally_activate_client_account",
    signature: "vitally_activate_client_account()",
    authorized: (f) => f.applicantA,
    receiptKeys: Object.freeze(["status"]),
    args: () => ({}),
  }),
  // Pause service (change add-pause-service, design D5, D7): the state, read by
  // any member; pause and resume, a site coordinator's. All three answer the
  // state. The pause is undone by the owner afterwards, so the entries after
  // it run in an open workspace and the workspace ends as it began.
  Object.freeze({
    name: "vitally_service_state",
    signature: "vitally_service_state()",
    authorized: (f) => f.preparer,
    receiptKeys: Object.freeze(["access", "canResume", "paused", "pausedAt", "pausedByName"]),
    args: () => ({}),
  }),
  Object.freeze({
    name: "vitally_pause_service",
    signature: "vitally_pause_service()",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["access", "canResume", "paused", "pausedAt", "pausedByName"]),
    args: () => ({}),
    cleanup: async (f) => {
      await f.sql("update public.workspaces set paused_at=null where id=$1", [f.workspaceId]);
      await f.sql("delete from public.service_pauses where workspace_id=$1", [f.workspaceId]);
    },
  }),
  Object.freeze({
    name: "vitally_resume_service",
    signature: "vitally_resume_service()",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["access", "canResume", "paused", "pausedAt", "pausedByName"]),
    args: () => ({}),
  }),
  // Posted updates (OpenSpec change add-posted-updates): a workspace admin writes
  // them; every staff member reads and marks the ones addressed to them. The
  // two reads and the mark store no receipt, so their keys are their answers.
  Object.freeze({
    name: "vitally_save_update",
    signature: "vitally_save_update(uuid,uuid,bigint,jsonb)",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["actionId", "updateId", "revision", "status"]),
    args: () => ({
      p_action_id: crypto.randomUUID(),
      p_update_id: null,
      p_expected_revision: null,
      p_update: {
        kind: "office_notice", title: "Sample notice", message: "The office opens at 10 am on Saturday.",
        irsLink: null, audience: "everyone", roles: [], keepTopUntil: null, askConfirm: false, post: false,
        askAgain: false,
      },
    }),
  }),
  Object.freeze({
    name: "vitally_update_action",
    signature: "vitally_update_action(uuid,uuid,bigint,text)",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["actionId", "updateId", "revision", "status"]),
    // The draft in `context` was saved by the Site Coordinator at revision 1.
    args: (context) => ({
      p_action_id: crypto.randomUUID(),
      p_update_id: context.updateId,
      p_expected_revision: 1,
      p_type: "POST",
    }),
  }),
  Object.freeze({
    name: "vitally_mark_updates",
    signature: "vitally_mark_updates(uuid[],boolean)",
    authorized: (f) => f.preparer,
    receiptKeys: Object.freeze(["marked"]),
    args: (context) => ({ p_update_ids: [context.updateId], p_confirm: false }),
  }),
  Object.freeze({
    name: "vitally_my_updates",
    signature: "vitally_my_updates()",
    authorized: (f) => f.preparer,
    receiptKeys: Object.freeze(["items", "unread"]),
    args: () => ({}),
  }),
  Object.freeze({
    name: "vitally_posted_updates",
    signature: "vitally_posted_updates()",
    authorized: (f) => f.siteCoordinator,
    receiptKeys: Object.freeze(["updates"]),
    args: () => ({}),
  }),
]);

// The private roster functions (OpenSpec change add-staff-identity, design D6).
// They are not entry points: only the roster command calls them, over the
// database connection, so no public signature changes. The database suite calls
// each one through PostgREST, under its name in the public schema and in the
// private schema, as the anonymous client and as a staff member, and expects a
// refusal that leaves nothing behind: no permission (42501), or no such
// function or exposed schema (PGRST202, PGRST106).
export const PRIVATE_SETUP_DENIALS = Object.freeze(["42501", "PGRST202", "PGRST106"]);
export const PRIVATE_SETUP_FUNCTIONS = Object.freeze([
  Object.freeze({
    name: "add_staff_member",
    signature: "add_staff_member(uuid,uuid,text,text)",
    // A legitimate request for an account with no membership yet.
    args: (context) => ({
      p_workspace_id: context.workspaceId,
      p_user_id: context.userId,
      p_person_key: "mallory",
      p_name: "Mallory Stone",
    }),
  }),
  Object.freeze({
    name: "set_default_followup",
    signature: "set_default_followup(uuid,text)",
    args: (context) => ({
      p_workspace_id: context.workspaceId,
      p_person_key: context.personKey,
    }),
  }),
  // The site number (change add-account-invitations, design D12). Fictional.
  Object.freeze({
    name: "set_site_number",
    signature: "set_site_number(uuid,text)",
    args: (context) => ({
      p_workspace_id: context.workspaceId,
      p_sidn: "S99999999",
    }),
  }),
]);
