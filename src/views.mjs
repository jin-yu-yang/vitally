import { esc, icon, button, officeContact, formatClientNumber, loadingLine, confirmBody } from "./ui.mjs";
import { viewLang } from "./language.mjs";
import { siteUrl } from "./site-root.mjs";
import { isStaffWindow, hasWorkspaceSwitch, workspaceSide } from "./contracts.mjs";
import { withdrawDialogBody } from "./client-views.mjs";
import { t, sentence } from "./client-text.mjs";
import { TOAST_ICONS } from "./toast.mjs";
import {
  renderStaffBoard,
  renderStaffCase,
  decorateStaffCase,
  correctionsDialogBody,
} from "./staff-views.mjs";
import {
  renderAdminCase,
  closeCaseDialogBody,
  markReadyToEfileDialogBody,
  markEfiledDialogBody,
  recordFilingResultDialogBody,
  returnToSigningDialogBody,
  requestDocumentsDialogBody,
  putOnHoldDialogBody,
  resumeFromHoldDialogBody,
} from "./admin-views.mjs";
import {
  renderAddCaseV2,
  renderFollowups,
  logCallDrawerBody,
  resolveHelpDrawerBody,
  closeUnsignedDialogBody,
} from "./office-views.mjs";
import { addCaseLocked, dialogLocked } from "./role-gates.mjs";
import { screenTaxYear, defaultTaxYear } from "./tax-year.mjs";
import { renderCasePool } from "./pool-views.mjs";
import {
  renderRoster,
  volunteerDrawerBody,
  deactivateAccountDialogBody,
  removeFromRosterDialogBody,
  sendInvitationTitle,
  sendInvitationDialogBody,
  cancelInvitationDialogBody,
} from "./volunteer-views.mjs";
import { volunteerTabs, renderWorkload, assignDrawerBody, assignDrawerTitle, DEFAULT_WORKLOAD_SORT } from "./workload-views.mjs";
import { workloadRows, unassignedCases, candidates } from "./volunteer-workload.mjs";
import { returningCandidates } from "./volunteer-roster.mjs";
import { awaitingClearance, workspaceAdmin, scheduleViewer, siteCoordinator } from "./clearance.mjs";
import { setupScreen, siteCheckScreen } from "./setup-views.mjs";
import { myProfilePage } from "./profile-views.mjs";
import {
  renderNotificationsPanel,
  renderPostUpdatePage,
  renderUpdatePeople,
  unpublishConfirm,
  deleteDraftConfirm,
  updateGoneBody,
} from "./update-views.mjs";
import { renderSeasonSettings, changeSidnDialogBody, startSeasonDialogBody, exportSeasonDialogBody, pauseServiceDialogBody } from "./season-settings-views.mjs";
import { timeLabel } from "./volunteer-check-in.mjs";
import {
  scheduleScreen,
  shiftDrawer,
  shiftDrawerTitle,
  removeShiftDialogBody,
  removeShiftTitle,
  checkInDrawer,
  checkInDrawerTitle,
  removeCheckInDialogBody,
  removeCheckInTitle,
} from "./schedule-views.mjs";

// The shared shell: the frame every screen sits in, the dialogs, the two
// screens that belong to nobody in particular (setup needed, no access), and
// the staff frame — the persona selector and the `<main>` that the work board
// or one case workspace sits in. The client screens live in
// `client-views.mjs` and the staff screens in `staff-views.mjs`; this file
// renders no intake, no progress and no workflow button of its own.

const when = (condition, html) => (condition ? html : "");

// The language switch (spec 2026-10-05 §2): three live buttons, each in its
// own language and named in it, whatever the screen language is. `data-value`
// is what brings the keyboard back to the pressed one after the redraw.
const SWITCH = Object.freeze([
  ["en", "English"],
  ["zh-Hans", "简体中文"],
  ["zh-Hant", "繁體中文"],
]);

export function languageSwitch(lang = "en") {
  const buttons = SWITCH.map(([code, name]) => {
    const pressed = code === lang;
    return `<button type="button" class="lang${pressed ? " current" : ""}" data-action="set-language" data-value="${code}" lang="${code}" aria-pressed="${pressed}">${name}</button>`;
  }).join("");
  return `<div class="language-switch" role="group" aria-label="${esc(t("frame.language", {}, lang))}">${buttons}</div>`;
}

// The version-2 form's wording switch (spec 2026-09-30 §3.2, §3.4): it edits
// form_version, so the wording changes at once and the answers stay as they are.
function seniorSwitch(pressed, lang = "en") {
  return `<button type="button" class="senior-switch" data-action="toggle-senior" aria-pressed="${pressed ? "true" : "false"}"><span class="switch-track" aria-hidden="true"><span class="switch-thumb"></span></span>${esc(t("frame.senior", {}, lang))}</button>`;
}

const LOGO_SRC = esc(siteUrl("src/pcdc-logo.png"));

// The client frame's top bar (spec section 7): the logo takes you home, then
// the language, help, Save & exit while a draft is open, and sign out.
export function clientHeader(state) {
  const lang = viewLang(state);
  const onDraft = state?.screen === "intake" && state?.savedCase?.stage === "draft";
  return `<header class="client-bar"><button class="client-brand" data-action="open-applications" aria-label="${esc(t("frame.home", {}, lang))}"><img src="${LOGO_SRC}" alt="PCDC" width="32" height="32"><span class="client-wordmark">ViTally<span class="brand-dot">.</span></span></button><div class="client-bar-actions">${languageSwitch(lang)}${when(
    onDraft,
    seniorSwitch(state?.draftAnswers?.form_version === "senior", lang),
  )}${button(
    `${icon("help")} ${esc(t("frame.help", {}, lang))}`,
    "open-help",
    "text",
  )}${when(onDraft, button(esc(t("frame.save_exit", {}, lang)), "save-exit", "secondary"))}${when(
    state?.principal,
    button(`${icon("signout")} ${esc(t("frame.sign_out", {}, lang))}`, "sign-out", "text"),
  )}</div></header>`;
}

// A lost connection is stated plainly, and what is on screen stays readable.
// It never claims an action succeeded.
export function connectionNotice(state) {
  // Never over the paused screen (change add-pause-service).
  if (state.paused) return "";
  if (state.connection === "online" || state.connection === "unknown") return "";
  const reconnecting = state.connection === "reconnecting";
  return `<div class="connection-notice ${reconnecting ? "reconnecting" : "offline"}" role="status">${
    reconnecting ? icon("spinner", "spin") : icon("clock")
  }<span>${esc(t(reconnecting ? "frame.reconnecting" : "frame.offline", {}, viewLang(state)))}</span></div>`;
}

// "Back online" is said after a real loss, never on the first connection
// (design D7), and never over the paused screen (change add-pause-service).
export const announcesBackOnline = (drawn, state) =>
  !state.paused && ["offline", "reconnecting"].includes(drawn) && state.connection === "online";

// The office's drawers: the modal frame placed at the right edge.
// The Notifications panel (change add-posted-updates) is one too.
export const DRAWERS = Object.freeze(["log-call", "resolve-help", "volunteer", "assign", "notifications"]);

function problemBanner(state) {
  if (!state.error || state.saveState === "failed") return "";
  // The staff workspace states a failure in place, beside the action that
  // failed, with the same Try again and Dismiss controls. One announcement is
  // enough, and that one is the more useful of the two — but only when that
  // screen is really the one being rendered (see `staffScreen`).
  if (state.screen === "staff-case" && state.savedCase) return "";
  // While any dialog is open it says the failure itself (the drawers and the
  // corrections dialog in their own bodies, the others through `dialogError`);
  // a second alert behind an aria-modal dialog would be announced twice and
  // could not be reached.
  if (state.dialog) return "";
  const lang = viewLang(state);
  return `<div class="problem-banner" role="alert">${icon("help")}<span>${esc(sentence(state.error.message, lang))}</span>${when(state.retryable, button(esc(t("frame.try_again", {}, lang)), "retry-action", "inline"))}${button(esc(t("frame.dismiss", {}, lang)), "dismiss-error", "inline")}</div>`;
}

export function footer(lang = "en", taxYear = defaultTaxYear) {
  return `<footer class="site-footer"><span>${esc(t("footer.org", {}, lang))}</span><span>${esc(t("footer.note", { taxYear }, lang))}</span></footer>`;
}

// The redesigned staff frame: a collapsible sidebar beside the page body, with
// the toggle pinned to the top-left corner so it is always reachable. Nothing
// passes a sidebar yet (Phase 0), and without one the body comes back exactly
// as it went in, so no screen changes until it opts in.
// `strip` is the check-in strip (design D6): the first thing in the main area,
// so collapsing the sidebar never hides it.
export function appShell({ sidebar = "", body = "", open = true, strip = "" } = {}) {
  if (!sidebar) return body;
  const label = open ? "Hide the sidebar" : "Show the sidebar";
  return `<div class="app-shell${open ? "" : " sidebar-closed"}"><button type="button" class="sidebar-toggle" data-action="toggle-sidebar" aria-controls="app-sidebar" aria-expanded="${open}" aria-label="${label}" title="${label}">${icon("sidebar")}</button><aside id="app-sidebar" class="app-sidebar" aria-label="Workspace"${open ? "" : " hidden"}>${sidebar}</aside><div class="app-main">${strip}${body}</div></div>`;
}

// The check-in strip (change add-volunteer-check-in, design D6): a cleared
// staff window's, when the last `vitally_my_check_in` read said canCheckIn.
// Never on the setup screen (an uncleared window) or for a client.
export function checkInStrip(state) {
  if (!isStaffWindow(state?.principal) || awaitingClearance(state)) return "";
  const checkIn = state.checkIn;
  if (checkIn?.canCheckIn !== true) return "";
  const busy = checkIn.busy === true ? 'disabled aria-busy="true"' : "";
  const open = checkIn.open;
  return open
    ? `<div class="check-in-strip"><span class="check-in-since">Checked in since ${esc(timeLabel(open.checkedInAt))}</span>${button("Check out", "check-out", "secondary", busy)}</div>`
    : `<div class="check-in-strip">${button("Check in", "check-in", "primary", busy)}</div>`;
}

export function page(state, body) {
  // A paused window shows its paused screen and nothing around it (change
  // add-pause-service): no header, banner, footer or dialog.
  if (state.paused) return `<a class="skip" href="#main">${t("frame.skip", {}, viewLang(state))}</a>${body}`;
  // Staff accounts work in the staff frame, whose sidebar carries the brand,
  // help and sign-out. Everyone else gets the client frame.
  const staff = isStaffWindow(state?.principal);
  const top = staff ? "" : clientHeader(state);
  const main = staff ? body : `<div class="client-shell">${body}</div>`;
  return `<a class="skip" href="#main">${t("frame.skip", {}, viewLang(state))}</a>${top}${connectionNotice(state)}${problemBanner(state)}${main}${footer(viewLang(state), screenTaxYear(state))}${dialog(state)}`;
}

// The toast's parts (design D4). Its host lives outside the page, in app.mjs.
export function toastParts({ kind, text, lang = "en" }) {
  if (!Object.hasOwn(TOAST_ICONS, kind)) throw new Error(`unknown toast kind: ${kind}`);
  return {
    icon: icon(TOAST_ICONS[kind], "toast-icon"),
    text: String(text ?? ""),
    dismissLabel: t("frame.dismiss", {}, lang),
  };
}

// Shown when `/public-config.json` cannot be read or reports `configured:false`.
// It explains what to set and nothing about what the values are.
export function setupNeeded() {
  return `<main id="main" class="narrow" tabindex="-1"><div class="center-icon">${icon("shield")}</div><div class="page-intro centered"><span class="overline">SETUP NEEDED</span><h1>ViTally is not configured yet</h1><p>This browser could not read a usable <code>/public-config.json</code>, so there is no project to sign in to.</p></div><section class="panel setup-panel"><h2>Add a local environment file</h2><p>Copy <code>.env.example</code> to <code>.env.local</code> in the project root and fill in the two published values of your own Supabase project:</p><pre><code>SUPABASE_URL=https://your-project.supabase.co
SUPABASE_PUBLISHABLE_KEY=your-publishable-key</code></pre><p>Then restart the server with <code>npm start</code> and reload this page. Both values are the ones a browser is meant to hold; nothing private belongs in this file, and it is never committed.</p><p class="field-note">See <code>docs/setup.md</code> for the database migrations and workspace setup that come before this step.</p></section></main>`;
}

// The server could not be reached while establishing who this visitor is.
// Showing the sign-in form here would be a guess — and a misleading one for
// someone who is already signed in — so this says what is actually known and
// offers another attempt. Focus and `online` events retry on their own too.
export function unreachableScreen(state) {
  const lang = viewLang(state);
  return `<main id="main" class="narrow" tabindex="-1"><div class="center-icon">${icon("clock")}</div><div class="page-intro centered"><span class="overline">${esc(t("unreachable.overline", {}, lang))}</span><h1>${esc(t("unreachable.title", {}, lang))}</h1><p>${esc(sentence(state.error?.message ?? "Network error. Please try again later.", lang))}</p></div><div class="panel"><p>${esc(t("unreachable.body", {}, lang))}</p>${button(`${icon("refresh")} ${esc(t("frame.try_again", {}, lang))}`, "retry-connection", "primary full")}<p class="field-note">${esc(t("unreachable.note", {}, lang))}</p></div></main>`;
}

// Whether the window is on the no-access screen. It is sticky: the error that
// put it there may be dismissed, and the screen stays until a refresh finds a
// membership or the account signs out. Another error (the server cannot be
// reached) is shown instead.
export function showsNoAccess(state) {
  if (state?.principal) return false;
  if (state?.error?.code === "FORBIDDEN") return true;
  return state?.screen === "no-access" && !state?.error;
}

// Signed in, but this account has no active membership in a workspace.
export function noAccessScreen(state) {
  const lang = viewLang(state);
  return `<main id="main" class="narrow" tabindex="-1"><div class="center-icon">${icon("lock")}</div><div class="page-intro centered"><span class="overline">${esc(t("no_access.overline", {}, lang))}</span><h1>${esc(t("no_access.title", {}, lang))}</h1><p>${esc(sentence(state.error?.message ?? "You do not have access to this step.", lang))}</p></div><div class="panel"><p>${esc(t("no_access.body", {}, lang))}</p>${button(esc(t("frame.sign_out", {}, lang)), "sign-out", "primary full")}</div></main>`;
}

// ---------------------------------------------------------------------------
// The staff frame
// ---------------------------------------------------------------------------

// Which screens a staff account gets is decided by its own capabilities: an
// office administrator works in the follow-up and assistance workspace,
// everybody else in the preparation/review one (Ruling R55). This is a view
// choice — the database re-checks every capability on every action, so nothing
// here grants anything.
const isAdmin = (person) =>
  Array.isArray(person?.capabilities) && person.capabilities.includes("admin");

// What the staff sidebar holds: the brand, the screens this account can go to,
// and who is signed in. Screens that do not exist yet (Dashboard, Documents,
// Messages) are not shown. `office` is the effective admin (All cases,
// Follow-ups); `volunteers` is the workspace admin (the Roster); `schedule`
// is a schedule viewer, with the Schedule (change add-volunteer-schedule,
// design D11; My profile stays the account row's), and
// `board` is false on the setup screen, which has no work board.
// `side` and `canSwitch` (change add-workspace-switch, D4): with the switch,
// an Office / Cases group sits between the brand and the navigation.
export function staffSidebar(
  state,
  person,
  office,
  { volunteers = office, board = true, schedule = false, side = office ? "office" : "cases", canSwitch = false } = {},
) {
  // A staff account is its own person. A cleared window's row is the link to
  // My profile (change add-my-profile, D9); on the setup screen it stays the
  // plain "Signed in as".
  const accountName = person?.name ?? state.principal?.personName ?? "";
  const onProfile = state?.screen === "my-profile";
  const accountRow = board
    ? button(
        `<span>My profile</span><small class="account-name">${esc(accountName)}</small>`,
        "open-my-profile",
        `nav-link account-link${onProfile ? " current" : ""}`,
        onProfile ? 'aria-current="page"' : "",
      )
    : `<small>Signed in as</small> <strong>${esc(accountName)}</strong>`;
  const onBoard = state?.screen === "staff";
  const onPool = state?.screen === "office-cases";
  const onRoster = state?.screen === "office-volunteers";
  const onUpdates = state?.screen === "office-updates";
  const onSettings = state?.screen === "office-settings";
  const onSchedule = state?.screen === "schedule";
  const label = office ? "Follow-ups" : "Work board";
  // All cases, then the Roster (admin only, change add-volunteer-roster-records).
  const pool = office && board && isAdmin(person)
    ? button(
        `${icon("folder")} All cases`,
        "open-cases",
        `nav-link${onPool ? " current" : ""}`,
        onPool ? 'aria-current="page"' : "",
      )
    : "";
  // The uploads waiting for review (change add-clearance-uploads): the count
  // is drawn for the eye, and the name says it.
  const toReview = Math.max(0, Number(state?.uploadsToReview) || 0);
  const roster = volunteers
    ? button(
        `${icon("user")} Volunteers${when(
          toReview > 0,
          `<span class="nav-count" aria-hidden="true"> · ${toReview}</span>`,
        )}`,
        "open-volunteers",
        `nav-link${onRoster ? " current" : ""}`,
        [
          onRoster ? 'aria-current="page"' : "",
          toReview > 0
            ? `aria-label="Volunteers, ${toReview} upload${toReview === 1 ? "" : "s"} to review"`
            : "",
        ]
          .filter(Boolean)
          .join(" "),
      )
    : "";
  // The Schedule follows the Roster for a workspace admin, and the Work board
  // for anyone else: every schedule viewer's, cleared or not.
  const scheduleLink = schedule
    ? button(
        `${icon("calendar")} Schedule`,
        "open-schedule",
        `nav-link${onSchedule ? " current" : ""}`,
        onSchedule ? 'aria-current="page"' : "",
      )
    : "";
  // Post an update follows the Roster: the workspace admin's, cleared or not.
  const postUpdate = volunteers
    ? button(
        `${icon("megaphone")} Post an update`,
        "open-post-update",
        `nav-link${onUpdates ? " current" : ""}`,
        onUpdates ? 'aria-current="page"' : "",
      )
    : "";
  // Season settings follows Post an update (change add-season-settings).
  const settings = volunteers
    ? button(
        `${icon("settings")} Season settings`,
        "open-season-settings",
        `nav-link${onSettings ? " current" : ""}`,
        onSettings ? 'aria-current="page"' : "",
      )
    : "";
  // Every staff window has Notifications, cleared or not (change
  // add-posted-updates). The badge is drawn for the eye; the name says it.
  const unread = Math.max(0, Number(state?.updatesUnread) || 0);
  const notifications = button(
    `${icon("bell")} <span class="nav-label">Notifications</span>${when(
      unread > 0,
      `<span class="nav-badge" aria-hidden="true">${unread}</span>`,
    )}`,
    "open-notifications",
    "nav-link nav-notifications",
    `aria-haspopup="dialog"${unread > 0 ? ` aria-label="Notifications, ${unread} unread"` : ""}`,
  );
  // On the setup screen there is no board: a workspace admin's way back from
  // the Roster, and a schedule viewer's from the Schedule, is the setup
  // screen itself.
  const home = board || volunteers || schedule
    ? button(
        board ? `${icon(office ? "people" : "board")} ${label}` : `${icon("shield")} Finish your setup`,
        "open-board",
        `nav-link${onBoard ? " current" : ""}`,
        onBoard ? 'aria-current="page"' : "",
      )
    : "";
  const sideButton = (name, text) =>
    button(
      text,
      "set-workspace-side",
      `nav-link${side === name ? " current" : ""}`,
      `data-side="${name}" aria-pressed="${side === name}"`,
    );
  const switcher =
    canSwitch && board
      ? `<div class="workspace-switch" role="group" aria-label="Workspace">${sideButton("office", "Office")}${sideButton("cases", "Cases")}</div>`
      : "";
  const links = `${home}${pool}${roster}${scheduleLink}${postUpdate}${settings}${notifications}`;
  return `<div class="sidebar-brand"><img src="${LOGO_SRC}" alt="PCDC" width="36" height="36"><span class="sidebar-wordmark">ViTally<span class="brand-dot">.</span></span></div>${switcher}${when(links, `<nav class="sidebar-nav" aria-label="Main navigation">${links}</nav>`)}<div class="sidebar-account"><div class="account-row">${icon("user")}<span>${accountRow}</span></div>${button(
    `${icon("help")} Need help?`,
    "open-help",
    "text",
  )}${button(`${icon("signout")} Sign out`, "sign-out", "text")}</div>`;
}

// The records are decorated here — once, with the roster this screen already
// holds — so the renderers never see a bare id.
const OFFICE_SCREENS = ["office-cases", "office-add-case", "office-volunteers", "office-updates", "office-settings"];
// The workspace admin's screens, cleared or not: the Roster, Post an update and
// Season settings.
const WORKSPACE_ADMIN_SCREENS = ["office-volunteers", "office-updates", "office-settings"];

// The Follow-ups queue reads the cases and the help requests; it is ready only
// when both are (a list that was never given counts as loaded).
const combineLists = (...states) => {
  const all = states.map((s) => s ?? "ready");
  return all.includes("failed") ? "failed" : all.includes("loading") ? "loading" : "ready";
};

// A staff page: its overline, title and intro, an optional way back to the
// board, the page's actions and its body.
const frame = (overline, title, intro, backLabel, body, actions = "") =>
  `<main id="main" class="narrow" tabindex="-1"><div class="page-intro"><span class="overline">${esc(overline)}</span><h1>${esc(title)}</h1>${when(intro, `<p>${esc(intro)}</p>`)}${when(
    backLabel,
    button(`${icon("back")} ${backLabel}`, "open-board", "text"),
  )}${when(actions, `<div class="page-actions">${actions}</div>`)}</div>${body}</main>`;

// The Workload's table, from the volunteers, the people and the case list
// this window already holds (change add-volunteer-workload, design D3).
const workloadPanel = (state) => {
  const view = state.workload ?? {};
  const cases = state.cases ?? [];
  return renderWorkload({
    rows: workloadRows({
      volunteers: state.volunteers ?? [],
      people: state.people ?? [],
      cases,
      now: Date.now(),
      // The checked-in minutes of this week, as the server counted them.
      hours: state.weekHours ?? [],
    }),
    unassigned: unassignedCases(cases),
    sort: view.sort ?? DEFAULT_WORKLOAD_SORT,
    search: view.search ?? "",
    expanded: view.expanded ?? [],
    now: Date.now(),
    list: combineLists(state.lists?.cases, state.lists?.volunteers),
  });
};

// The Volunteers page (change add-volunteer-roster-records): the Roster, for a
// workspace admin, cleared or not; and the Workload tab beside it, only when
// `workload` — a cleared, effective admin (change add-volunteer-workload, D1).
const rosterPage = (state, { workload = false } = {}) => {
  const tab = workload && state.volunteerTab === "workload" ? "workload" : "roster";
  const panel =
    tab === "workload"
      ? workloadPanel(state)
      : renderRoster(state.volunteers ?? [], {
          list: state.lists?.volunteers ?? "ready",
          filters: state.volunteerFilters ?? {},
          exportable: true,
        });
  return frame(
    "OFFICE · VOLUNTEERS",
    "Volunteers",
    "Volunteers work on cases only once they are cleared.",
    "",
    `${when(workload, volunteerTabs(tab, { workload }))}${panel}`,
    tab === "roster" ? button(`${icon("plus")} Add a volunteer`, "open-add-volunteer", "primary") : "",
  );
};

// Post an update (change add-posted-updates): for a workspace admin, cleared or not.
const postUpdatePage = (state) =>
  frame(
    "OFFICE · ADMIN",
    "Post an update",
    "Post IRS policy updates and office notices to volunteers. Replies are turned off.",
    "",
    renderPostUpdatePage(state),
  );
// Season settings (change add-season-settings): for a workspace admin, cleared
// or not; only a site coordinator (the read's own `canEdit`) gets controls.
const seasonSettingsPage = (state) =>
  frame(
    "OFFICE · ADMIN",
    "Season settings",
    "",
    "",
    renderSeasonSettings(state.seasonSettings ?? null, {
      canEdit: state.seasonSettings?.canEdit === true,
      cleared: !awaitingClearance(state),
      selfId: state.principal?.personId ?? null,
      list: state.lists?.seasonSettings ?? "loading",
      ui: { ...(state.seasonSettingsUi ?? {}), busy: state.busy === true },
    }),
  );
const workspaceAdminPage = (state) =>
  state.screen === "office-updates"
    ? postUpdatePage(state)
    : state.screen === "office-settings"
      ? seasonSettingsPage(state)
      : rosterPage(state);

export function staffScreen(state) {
  const people = state.people ?? [];
  const person =
    people.find((entry) => entry.id === state.principal?.personId) ?? null;
  // The office screens follow the effective capabilities; the Roster follows
  // the workspace admin flag (design D10), so an admin can record their own roles.
  // The side decides the frame (change add-workspace-switch, D5); capabilities
  // still decide All cases, the Workload and Add a case.
  const admin = isAdmin(person);
  const canSwitch = hasWorkspaceSwitch(state.principal, person);
  const side = workspaceSide(state.principal, person, state.workspaceSide);
  const office = side === "office";
  const volunteers = workspaceAdmin(state.principal);
  // The Schedule is every schedule viewer's, cleared or not (design D11).
  const viewer = scheduleViewer(state.principal);
  const open = state.sidebarOpen !== false;
  // Not cleared: the setup screen, and for a workspace admin the Roster and
  // Post an update, and for a schedule viewer the Schedule. No work, and no
  // My profile (a cleared window's).
  if (awaitingClearance(state)) {
    const onWorkspaceAdminPage = volunteers && WORKSPACE_ADMIN_SCREENS.includes(state.screen);
    const onSchedule = viewer && state.screen === "schedule";
    return appShell({
      sidebar: staffSidebar(
        { ...state, screen: onWorkspaceAdminPage || onSchedule ? state.screen : "staff" },
        person,
        false,
        { volunteers, board: false, schedule: viewer, side },
      ),
      // An invited volunteer's first sign-in confirms the site first (the
      // site check, change add-account-invitations); nothing else shows.
      body:
        state.principal?.clearance?.siteCheck === true
          ? siteCheckScreen(state)
          : onWorkspaceAdminPage
            ? workspaceAdminPage(state)
            : onSchedule
              ? scheduleScreen(state)
              : setupScreen(state),
      open,
    });
  }
  // A volunteer whose window was left on an office screen gets the work board.
  // Post an update and Season settings follow the workspace admin flag only, as the
  // controller does.
  const allowed = (name) =>
    name === "office-updates" || name === "office-settings"
      ? volunteers
      : name === "office-cases"
        ? office && admin
        : name === "office-volunteers"
          ? admin || volunteers
          : // Add a case stays for a staff person who lost admin: its submits drop instead.
            // On the Cases side of a switch it goes back to the work board.
            name === "office-add-case" && state.principal?.access === "staff" && !(canSwitch && !office);
  const screen =
    (OFFICE_SCREENS.includes(state.screen) && !allowed(state.screen)) || (state.screen === "schedule" && !viewer)
      ? "staff"
      : state.screen;
  const main = (() => {
    const addCaseAction = admin ? button(`${icon("plus")} Add a case`, "open-add-case", "primary") : "";
    if (screen === "staff-case" && state.savedCase) {
      const record = decorateStaffCase(state.savedCase, people);
      const ui = {
        person,
        // The office case page hints toward Cases for a person with both sides.
        canSwitch: hasWorkspaceSwitch(state.principal, person),
        // The case header says "Signed in as" for a staff account.
        principal: state.principal,
        // The case header's labels and its open menu.
        labels: state.labels ?? [],
        labelMenu: state.labelMenu ?? null,
        // On a phone, whether the lifecycle shows every step (issue 147).
        lifecycleOpen: state.lifecycleOpen === true,
        // The demo-tools switch: it shows the Auto-fill button on the forms.
        demoTools: state.demoTools === true,
        busy: state.busy,
        // A dialog opened from the case page holds the only copy of the error.
        error: state.dialog ? null : state.error,
        retryable: state.retryable,
        // The shaded section's "Saved", beside its upload control.
        shadedStatus: state.shadedStatus,
        // What was read from an uploaded copy, held until Save these values.
        shadedReview: state.shadedReview,
        // The case's tax year: the shaded section's fields and labels follow it.
        taxYear: screenTaxYear(state),
        draftAnswers: state.draftAnswers,
        dirty: state.dirty,
        openPanels: state.openPanels,
        caseTab: state.caseTab,
        // The Log contact form's time field starts at now (New York).
        now: Date.now(),
      };
      return office
        ? frame(
            "OFFICE WORKSPACE",
            "One case",
            "What the office knows about this case, and the office work you may do on it.",
            "Back to Follow-ups",
            renderAdminCase(record, ui),
          )
        : frame(
            "VOLUNTEER WORKSPACE",
            "One case",
            // A staff account acts as no one but itself.
            state.principal?.access === "staff"
              ? "Everything this case holds, and the work you may do on it."
              : "Everything this case holds, and the work you may do on it as the volunteer you are acting as.",
            "Back to the work board",
            renderStaffCase(record, person, ui),
          );
    }
    if (screen === "office-add-case")
      return frame(
        office ? "OFFICE · ADD A CASE" : "ADD A CASE",
        "Add a case",
        "Enter a walk-in client's answers yourself. The case has no client account: the office owns it.",
        office ? "Back to Follow-ups" : "Back to the work board",
        addCasePage(state, person, people),
      );
    // Past the setup screen above, so cleared: the Workload follows the effective admin.
    if (screen === "my-profile") return myProfilePage(state);
    if (screen === "office-volunteers") return rosterPage(state, { workload: admin });
    if (screen === "office-updates") return postUpdatePage(state);
    if (screen === "office-settings") return seasonSettingsPage(state);
    if (screen === "schedule") return scheduleScreen(state);
    const cases = (state.cases ?? []).map((record) =>
      decorateStaffCase(record, people),
    );
    if (screen === "office-cases")
      return frame(
        "OFFICE · ALL CASES",
        "Case pool",
        "Every case in this workspace, in every stage.",
        "",
        renderCasePool(cases, people, {
          list: state.lists?.cases ?? "ready",
          person,
          filters: state.boardFilters,
          labels: state.labels ?? [],
          now: Date.now(),
        }),
        addCaseAction,
      );
    return office
      ? frame(
          "OFFICE",
          "Follow-ups",
          "Everything waiting on the office, most urgent first.",
          "",
          renderFollowups(
            cases,
            (state.assistance ?? []).map((item) => decorateAssistance(item, people)),
            {
              person,
              list: combineLists(state.lists?.cases, state.lists?.assistance),
              filters: state.boardFilters,
              // On a phone, whether the filter chips are open (issue 147).
              filtersOpen: state.queueFiltersOpen === true,
              busy: state.busy,
              now: Date.now(),
              invitations: state.invitations ?? null,
              invitationsFailed: state.invitationsFailed === true,
              inviteEmail: state.inviteEmail ?? "",
              inviteNotice: state.inviteNotice ?? null,
            },
          ),
          addCaseAction,
        )
      : frame(
          "VOLUNTEER WORKSPACE",
          "Work board",
          "Every case in this workspace, what it is waiting for, and the work you can take on.",
          "",
          renderStaffBoard(cases, people, {
            person,
            list: state.lists?.cases ?? "ready",
            filters: state.boardFilters,
            busy: state.busy,
            searchDraft: state.boardSearchDraft,
            currentSeason: state.workspace?.currentSeason ?? null,
          }),
        );
  })();
  return appShell({
    sidebar: staffSidebar({ ...state, screen }, person, office, { volunteers, schedule: viewer, side, canSwitch }),
    body: main,
    open,
    strip: checkInStrip(state),
  });
}

// Add a case: the open office draft, or a new one. Before the workspace row
// has loaded the new draft has not started yet, so nothing is offered yet.
function addCasePage(state, person, people) {
  const saved = state.savedCase ?? null;
  if (!saved && !state.officeDraft && !state.workspace)
    return loadingLine("Loading…");
  return renderAddCaseV2({
    person,
    busy: state.busy,
    officeSaving: state.officeSaving,
    draftAnswers: state.draftAnswers,
    savedCase: decorateStaffCase(saved, people),
    openAddSubsteps: state.openAddSubsteps,
    openPanels: state.openPanels,
    addCaseShowMissing: state.addCaseShowMissing,
    revealed: state.revealed,
    dirty: state.dirty,
    saveState: state.saveState,
    conflict: state.conflict,
    error: state.error,
    retryable: state.retryable,
    people,
    demoTools: state.demoTools === true,
    locked: addCaseLocked(state),
  });
}

// The same id-to-name step `decorateStaffCase` performs, for the one field an
// assistance item holds: the helper who took it. The store returns ids; no
// renderer ever sees one.
function decorateAssistance(item, people = []) {
  if (!item) return item;
  return {
    ...item,
    assigneeName: item.assigneeId
      ? (people.find((person) => person?.id === item.assigneeId)?.name ??
        "Unknown person")
      : null,
  };
}

// ---------------------------------------------------------------------------
// Dialogs
// ---------------------------------------------------------------------------

// An error while a dialog is open is said inside it (design D2): the page's
// banner is behind an aria-modal and could not be reached or read. The drawers
// and the corrections dialog state their own failure in their bodies.
const OWN_ERROR_DIALOGS = Object.freeze([...DRAWERS, "request-corrections"]);
export function dialogError(state, lang) {
  if (!state.error || !state.dialog || OWN_ERROR_DIALOGS.includes(state.dialog)) return "";
  return errorNotice(state, lang);
}
// The notice itself, for a drawer that places it in its own body.
function errorNotice(state, lang) {
  const say = (key) => esc(t(key, {}, lang));
  return `<div class="notice error" role="alert" id="dialog-error">${icon("help")}<div><p>${esc(sentence(state.error.message, lang))}</p><div class="conflict-choices">${when(
    state.retryable,
    button(say("frame.try_again"), "retry-action", "secondary"),
  )}${button(say("frame.dismiss"), "dismiss-error", "text")}</div></div></div>`;
}

export function dialog(state) {
  if (!state.dialog) return "";
  // The client's dialogs speak the view language; on staff screens it is English.
  const lang = viewLang(state);
  const say = (key) => esc(t(key, {}, lang));
  let title = "";
  let body = "";
  if (state.dialog === "help") {
    title = t("help.title", {}, lang);
    body = `<p>${say("help.body")}</p><div class="contact-option">${icon("home")}<div><strong>${say("help.contact")}</strong>${officeContact()}</div></div><div class="info-note">${icon("shield")}<p>${say("help.identity")}</p></div>`;
  }
  if (state.dialog === "regenerate") {
    title = t("regenerate.title", {}, lang);
    body = confirmBody({
      lead: say("regenerate.body"),
      note: { icon: "help", html: say("regenerate.note") },
      confirm: button(say("regenerate.confirm"), "confirm-regenerate", "primary full"),
      keep: say("regenerate.keep"),
    });
  }
  if (state.dialog === "leave-add-case") {
    title = "Leave without saving?";
    body = confirmBody({
      lead: "The answers on this page are not saved yet. If you leave now, they are lost. Nothing has been sent to the office.",
      confirm: button("Leave and discard", "confirm-leave-add-case", "primary full"),
      keep: "Keep editing",
    });
  }
  if (state.dialog === "leave-case") {
    title = "Leave without saving?";
    body = confirmBody({
      lead: "What you typed on this case is not saved yet. If you leave now, it is lost.",
      confirm: button("Leave and discard", "confirm-leave-case", "primary full"),
      keep: "Keep editing",
    });
  }
  if (state.dialog === "deactivate-account") {
    const volunteerId = state.dialogContext?.volunteerId ?? null;
    const volunteer = (state.volunteers ?? []).find((entry) => entry?.id === volunteerId) ?? null;
    title = "Deactivate this account?";
    body = deactivateAccountDialogBody({ volunteer });
  }
  if (state.dialog === "remove-from-roster") {
    const volunteerId = state.dialogContext?.volunteerId ?? null;
    const volunteer = (state.volunteers ?? []).find((entry) => entry?.id === volunteerId) ?? null;
    title = `Remove ${volunteer?.name ?? "this volunteer"} from this season's roster?`;
    body = removeFromRosterDialogBody({ volunteer, error: state.removeFromRosterError ?? null });
  }
  if (state.dialog === "send-invitation") {
    // From the drawer (the saved profile email) or the office panel (the typed one).
    const volunteerId = state.dialogContext?.volunteerId ?? null;
    const volunteer = volunteerId
      ? ((state.volunteers ?? []).find((entry) => entry?.id === volunteerId) ?? null)
      : null;
    title = sendInvitationTitle(volunteer ? (volunteer.email ?? "") : (state.dialogContext?.email ?? ""));
    body = sendInvitationDialogBody();
  }
  if (state.dialog === "cancel-invitation") {
    const volunteerId = state.dialogContext?.volunteerId ?? null;
    const volunteer = volunteerId
      ? ((state.volunteers ?? []).find((entry) => entry?.id === volunteerId) ?? null)
      : null;
    title = "Cancel this invitation?";
    body = cancelInvitationDialogBody({ volunteer, email: state.dialogContext?.email ?? "" });
  }
  if (state.dialog === "withdraw") {
    title = t("withdraw.title", {}, lang);
    body = withdrawDialogBody(state);
  }
  if (state.dialog === "close-case") {
    title = "Close this case?";
    // The office screens own their own copy; this frame only places it.
    body = closeCaseDialogBody(state);
  }
  if (state.dialog === "mark-ready-to-efile") {
    title = "Mark ready to e-file?";
    body = markReadyToEfileDialogBody(state);
  }
  if (state.dialog === "mark-efiled") {
    title = "Mark e-filed?";
    body = markEfiledDialogBody(state);
  }
  if (state.dialog === "record-filing-result") {
    title = "Record the filing result?";
    body = recordFilingResultDialogBody(state);
  }
  if (state.dialog === "return-to-signing") {
    title = "Return to signing?";
    body = returnToSigningDialogBody(state);
  }
  if (state.dialog === "request-documents") {
    title = "Ask for documents?";
    body = requestDocumentsDialogBody(state);
  }
  if (state.dialog === "put-on-hold") {
    title = "Put this case on hold?";
    body = putOnHoldDialogBody(state);
  }
  if (state.dialog === "resume-from-hold") {
    title = "Got in touch?";
    body = resumeFromHoldDialogBody(state);
  }
  if (state.dialog === "close-unsigned") {
    title = "Close unsigned cases?";
    body = closeUnsignedDialogBody({ ...state, cases: state.cases ?? [], now: Date.now() });
  }
  if (state.dialog === "request-corrections") {
    title = "Ask the preparer for corrections";
    body = correctionsDialogBody(state);
  }
  // Posted updates (change add-posted-updates): the who-has-read list and
  // the two confirmations, each for the row it was opened from.
  const update = (state.postedUpdates ?? []).find((entry) => entry?.id === state.dialogContext?.updateId) ?? null;
  if (state.dialog === "update-people") {
    title = update ? `Who has read “${update.title}”` : "Who has read it";
    body = update ? renderUpdatePeople(update) : updateGoneBody();
  }
  if (state.dialog === "unpublish-update") {
    title = "Unpublish this update?";
    body = update ? unpublishConfirm(update, { busy: state.busy }) : updateGoneBody();
  }
  if (state.dialog === "delete-update") {
    title = "Delete this draft?";
    body = update ? deleteDraftConfirm(update, { busy: state.busy }) : updateGoneBody();
  }
  if (state.dialog === "change-sidn") {
    title = "Change the SIDN";
    body = changeSidnDialogBody({ error: state.seasonSettingsUi?.sidnError ?? null, busy: state.busy === true });
  }
  // The service pause (change add-pause-service, design D13).
  if (state.dialog === "pause-service") {
    title = "Pause service?";
    body = pauseServiceDialogBody({ busy: state.busy === true });
  }
  // Start next season (change add-start-next-season, design D8). The typed
  // year is the wiring's draft, put back after a redraw (app.mjs).
  if (state.dialog === "start-season") {
    // The season it was opened at (the controller closes it if that moves).
    const season =
      state.dialogContext?.expectedSeason ?? state.seasonSettings?.season ?? state.workspace?.currentSeason ?? null;
    title = season == null ? "Start the next season" : `Start the ${Number(season) + 1} season`;
    body = startSeasonDialogBody({
      season,
      refusal: state.seasonSettingsUi?.startRefusal ?? null,
      busy: state.busy === true,
    });
  }
  // Season export (change add-season-export, design D8): the season the page read.
  if (state.dialog === "export-season") {
    const season = state.seasonSettings?.season ?? state.workspace?.currentSeason ?? null;
    title = season == null ? "Export the season" : `Export the ${season} season`;
    body = exportSeasonDialogBody({ season, busy: state.seasonSettingsUi?.exportBusy === true });
  }
  // The Schedule's shift drawer and its Remove shift confirmation (change
  // add-volunteer-schedule). The drawer's refusals are said above its body.
  if (state.dialog === "shift") {
    title = shiftDrawerTitle(state);
    body = shiftDrawer(state);
  }
  if (state.dialog === "remove-shift") {
    title = removeShiftTitle(state);
    body = removeShiftDialogBody(state);
  }
  // The check-in drawer and its Remove check-in confirmation (change
  // add-volunteer-check-in, design D7), the same way.
  if (state.dialog === "check-in") {
    title = checkInDrawerTitle(state);
    body = checkInDrawer(state);
  }
  if (state.dialog === "remove-check-in") {
    title = removeCheckInTitle(state);
    body = removeCheckInDialogBody(state);
  }
  if (state.dialog === "notifications") {
    title = "Notifications";
    // A drawer says its own failure (a confirm that did not go through).
    body = `${state.error ? errorNotice(state, lang) : ""}${renderNotificationsPanel(state)}`;
  } else if (DRAWERS.includes(state.dialog)) {
    const people = state.people ?? [];
    const person = people.find((entry) => entry.id === state.principal?.personId) ?? null;
    const ui = {
      busy: state.busy,
      error: state.error,
      retryable: state.retryable,
      now: Date.now(),
      locked: dialogLocked(state),
    };
    // Before log-call: the last branch below assumes resolve-help.
    if (state.dialog === "assign") {
      const context = state.dialogContext ?? {};
      const cases = state.cases ?? [];
      const volunteers = state.volunteers ?? [];
      const record = cases.find((entry) => entry?.id === context.caseId) ?? null;
      const slot = context.slot === "reviewer" ? "reviewer" : "preparer";
      const rows = workloadRows({ volunteers, people, cases, now: Date.now() });
      title = record ? assignDrawerTitle(record) : slot === "reviewer" ? "Assign a reviewer" : "Assign a preparer";
      body = assignDrawerBody({
        record,
        slot,
        result: candidates({ record, slot, volunteers, people, rows }),
        search: context.search ?? "",
        ui,
      });
    } else if (state.dialog === "volunteer") {
      // A picked returning volunteer (change add-returning-volunteers-and-roster-csv)
      // is not on this season's list: the drawer stays Add, filled from them.
      const earlier = state.earlierVolunteers ?? [];
      const returningPick = state.dialogContext?.returning === true;
      const picked = returningPick
        ? (earlier.find((entry) => entry?.id === state.dialogContext?.volunteerId) ?? null)
        : null;
      const volunteerId = returningPick ? null : (state.dialogContext?.volunteerId ?? null);
      const volunteer = volunteerId
        ? ((state.volunteers ?? []).find((entry) => entry?.id === volunteerId) ?? null)
        : null;
      // A pick whose person is gone can't be added: it says so, like a gone Edit.
      const stalePick = returningPick && !picked;
      const query = state.returningSearch ?? "";
      title = volunteerId ? (volunteer?.name ?? "Edit a volunteer") : "Add a volunteer";
      body = volunteerDrawerBody({
        volunteer,
        isNew: !volunteerId && !stalePick,
        returning:
          !volunteerId && !stalePick && (picked || earlier.length)
            ? { query, candidates: picked ? [] : returningCandidates(earlier, query), picked }
            : null,
        canChangeAdmin: siteCoordinator(state.principal),
        viewerId: state.principal?.personId ?? null,
        ui: {
          ...ui,
          formError: state.volunteerFormError ?? null,
          accountNotice: state.volunteerAccountNotice ?? null,
          reviewReasonFor: state.reviewReasonFor ?? null,
        },
      });
    } else if (state.dialog === "log-call") {
      title = "Log contact";
      body = logCallDrawerBody({
        record: decorateStaffCase(state.savedCase, people),
        person,
        ui,
        caseId: state.dialogContext?.caseId,
      });
    } else {
      title = "Resolve a help request";
      const item = (state.assistance ?? []).find(
        (entry) => entry?.id === state.dialogContext?.itemId,
      );
      body = resolveHelpDrawerBody({ item: decorateAssistance(item, people), person, ui });
    }
  }
  if (state.dialog === "print") {
    title = t("print.title", {}, lang);
    body = `<div class="print-card"><strong>${say("print.org")}</strong><span>${say("id.application_caps")}</span><b>${esc(state.savedCase?.reference)}</b>${state.savedCase?.clientNumber != null ? `<span>${say("id.client_number_caps")}</span><b>${esc(formatClientNumber(state.savedCase.clientNumber))}</b>` : ""}<p>${esc(t("print.return", { taxYear: screenTaxYear(state) }, lang))}</p></div><p class="field-note">${say("print.note")}</p>${button(`${icon("print")} ${say("print.button")}`, "print-now", "primary full")}`;
  }
  const drawer = DRAWERS.includes(state.dialog) || state.dialog === "shift" || state.dialog === "check-in";
  const overline =
    state.dialog === "volunteer"
      ? "OFFICE · VOLUNTEERS"
      : state.dialog === "assign"
        ? "OFFICE · WORKLOAD"
        : state.dialog === "notifications"
          ? "FROM THE OFFICE"
          : ["update-people", "unpublish-update", "delete-update", "change-sidn", "start-season", "export-season", "pause-service"].includes(state.dialog)
            ? "OFFICE · ADMIN"
            : ["shift", "remove-shift", "check-in", "remove-check-in"].includes(state.dialog)
              ? "VOLUNTEERS · SCHEDULE"
              : drawer
                ? "OFFICE FOLLOW-UP"
                : t("dialog.overline", {}, lang);
  return `<div class="modal-backdrop"><section class="modal${drawer ? " office-drawer" : ""}" role="dialog" aria-modal="true" aria-labelledby="modal-title" tabindex="-1"><button class="close-btn" data-action="close-dialog" aria-label="${say("dialog.close")}"${state.dialog === "export-season" && state.seasonSettingsUi?.exportBusy === true ? " disabled" : ""}>${icon("close")}</button><span class="overline">${esc(overline)}</span><h2 id="modal-title">${esc(title)}</h2>${dialogError(state, lang)}${body}</section></div>`;
}
