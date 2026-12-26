import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef, decodePDFRawStream } from "pdf-lib";
import {
  createBrowserFixture,
  describeSiteFailures,
  loginTestUser,
  loginTestUserById,
  requestCode,
  siteFailures,
  submitVerificationCode,
} from "./support/browser-fixture.mjs";
import { applyArgs } from "./support/database-fixture.mjs";
import { consent14446, draftBytes, sign14446, startApplication } from "./browser-helpers.mjs";
import { exitFormPicture, exitFormText, pdfFromTab } from "./support/exit-form-pdf.mjs";
import { fontName, forgetFonts, holdFont, keptFonts, spoilFont, waitForKeptFonts, watchFonts } from "./support/font-traffic.mjs";
import { readZip } from "./support/read-zip.mjs";
import { EXPORT_FILES } from "../src/season-export.mjs";
import { openDatabase } from "../tools/admin/database.mjs";
import { SEED_SCENARIOS, resolveSeedTargets, seedCases } from "../tools/admin/seed-cases.mjs";
import {
  ALL_CASES_HEADING,
  ARRIVAL_MS,
  CLICK_MS,
  DESKTOP,
  MOBILE_WIDTH,
  OFFICE_BOARD_HEADING,
  REFUSAL_LINES,
  REFUSAL_NOTICE,
  RENDER_MS,
  HAS_BADGE,
  HAS_DETAIL,
  HAS_TEXT,
  WORK_BOARD_HEADING,
  alertText,
  assertConsoleQuiet,
  capture,
  caseActionCount,
  chooseAnswer,
  chooseFilter,
  choosePoolStage,
  chooseStatusAction,
  clearToast,
  clickAction,
  clickCaseAction,
  clickCaseActionUntil,
  continueToSubmit,
  fieldByLabel,
  findOnBoard,
  guardToast,
  measureOverflow,
  openAllCases,
  openAnswers,
  openBoard,
  openCaseByReference,
  openCaseTab,
  openMenu,
  pageText,
  pressControl,
  pressToastDismiss,
  pressUntil,
  pressUntilEffect,
  railJump,
  railSub,
  readAlerts,
  readBoardTotals,
  readClientPlace,
  readSignedInAs,
  readWindowState,
  rebuiltBy,
  redeliveredPresses,
  redactAddresses,
  revealCaseControl,
  rowFor,
  screenshotDir,
  showBoardTab,
  submitCaseFormUntil,
  tickBox,
  waitFor,
  waitForBadge,
  waitForCaseWorkspace,
  waitForDetail,
  waitForHeading,
  waitForIntakeV2,
  waitForQuiet,
  waitForSubstep,
  waitForText,
  waitForTextGone,
  watchAlerts,
} from "./support/story-pages.mjs";
import { REFERENCE_PATTERN, SQLSTATE_ERROR_CODES } from "../src/contracts.mjs";
import { screeningCheckKeys } from "../src/case-actions.mjs";
import { layoutRemarks } from "../src/exit-form-remarks.mjs";
import { FORM_FONTS } from "../src/form-fonts.mjs";
import { cardsFor } from "../src/document-cards.mjs";
import { CONTACT_NOT_SHOWN } from "../src/staff-views.mjs";
import { todayIso } from "../src/questionnaires.mjs";
import { nowInput } from "../src/contact-log.mjs";
import { SENT_DAY } from "../src/ui.mjs";
import { findSubstep } from "../src/intake-catalogue.mjs";
import { t as say, sentence } from "../src/client-text.mjs";
import { describeStage } from "../src/domain.mjs";
import { POOL_TABS } from "../src/pool-views.mjs";
import HANT from "../src/zh-hant.mjs";

// Task 10A: the demonstration story (spec §9) driven through two real engines,
// twice with the roles swapped, against the isolated local stack — plus the
// regression list, the window-isolation checks and repeatable evidence.
//
// What is real here and what is not:
//
//   * **Real:** every click, every form, every workflow action, the database
//     that answers them, the Realtime notifications that carry them to the
//     other window, and the one-time-code *verification* each sign-in performs.
//   * **Simulated:** the code *send* only (`/auth/v1/otp` is intercepted by the
//     Task 5A fixture so automation never asks a mail server for anything), and
//     the demo's own simulated document upload and time jumps,
//     which the application labels as simulated on screen.
//
// Two denials cannot be expressed by any screen — an applicant sending a staff
// action on their own case, and an applicant asking for another applicant's case by id or
// reference. Those are exercised from this process with the applicant's own
// authenticated client and asserted as FORBIDDEN/NOT_FOUND (Ruling R62).
// Everything else runs through the pages.
//
// Nothing here logs an address, a code or a token, and no screenshot is taken
// of a screen that carries one.

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const SHOTS = screenshotDir(ROOT);

// Enough for a database fixture, two engines, every window and tab the story
// opens and the whole story with its regressions, on a slower machine too
// (a clean order took about 12–15 minutes in November 2026, with the slower
// one close to the old 15-minute limit; see #126). A run that reaches this
// has stopped, not slowed.
const PERMUTATION_TIMEOUT_MS = 1_200_000;

// The fictional text this story types. Every sentence is invented, names a
// fictional person or a simulated step, and carries no address or contact
// detail of any kind.
const REQUEST_TITLE = "Mileage record";
const REQUEST_MESSAGE = "Please add the fictional sample mileage record.";
const ESCALATION_REASON =
  "The fictional client has not sent the sample yet; the office can ask about it.";
const CONTACT_NOTE = "Simulated call: the fictional client will send the sample.";
// The contact log phase (OpenSpec change add-contact-log). No note is a part
// of another, so a line is found by its note alone.
const HALF_CONTACT_NOTE = "Half a fictional note";
const SAM_CONTACT_NOTE = "Simulated call: the fictional client asked about the sample.";
const ALEX_TEXT_NOTE = "Simulated text: asked for the fictional mileage record.";
const SAM_CORRECTION_NOTE = "Simulated text: asked for the fictional mileage log by Friday.";
const INCOMING_NOTE = "Simulated call: the fictional client phoned to book a time.";
// Every contact line starts with its New York time and an em dash.
const CONTACT_LINE = /^\d{1,2}\/\d{1,2}\/\d{4} \d{1,2}:\d{2} (AM|PM) — /;
const HELP_NOTE = "Simulated help: walked the fictional client through the intake forms.";
const RESOLUTION_NOTE = "Simulated call ended; the office task is done.";
// Internal staff text. It must never appear in a client window.
const FINDINGS = "Internal only: recheck the simulated mileage total before approval.";
const CORRECTION_NOTE = "Recorded the corrected simulated total in TaxSlayer.";
// The Exit Form's Remarks (#122): one short, one too long for two printed lines
// (300 characters), and the one the class case is approved with, "fictional
// remarks" in Traditional Chinese, so its form needs the large Chinese font.
const SHORT_REMARKS = "Bring the corrected W-2.";
const LONG_REMARKS = "Please bring the corrected fictional W-2. ".repeat(8).slice(0, 300);
const PRINTED_REMARKS = "虛構備註";
const REMARKS_CUT = "Too long for the Exit Form: only the text above prints. The full text stays in ViTally.";
const EDITED_BEST_TIME_NOTE = "Text first; a fictional call after 6 pm is fine.";
const OFFLINE_CITY = "Riverbend";
const MINE_CITY = "Keepmine City";
const OTHER_CITY = "Otherwindow City";

// Words a client screen must never carry: this demo records a workflow and
// shows no amounts. A version-2 client does choose a refund method (and a
// direct-deposit document card), so the check leaves out the client's own
// `.open-documents` card list, which names the papers to bring; every other
// part of the screen must stay free of them.
const MONEY_WORDS = Object.freeze(["$", "refund", "routing", "deposit", "direct debit"]);

// What counts as the keyboard being somewhere a person can use it.
const CONTROLS = Object.freeze(["BUTTON", "INPUT", "TEXTAREA", "SELECT", "A"]);

// The city a draft is saved with before Save & exit, to see it come back.
const RETURN_CITY = "Comebackton";

// The names the database fixture gives its role-named staff accounts (#132),
// as their pages say "Signed in as". Fictional people only.
const ROLE_NAMES = Object.freeze({
  siteCoordinator: "Avery Lin",
  preparer: "Taylor Brooks",
  reviewer: "Jamie Ellis",
});
// How a contact line names the Preparer (staffShortName in src/contact-log.mjs).
const PREPARER_SHORT_NAME = "Taylor B.";

// Notes what a page writes to the clipboard, once the real write resolved:
// Playwright's Firefox has no clipboard permission to grant, so the contact
// log phase reads this back in both engines (and the real clipboard too in
// Chrome). Installed on the Site Coordinator's window before it loads.
const NOTE_COPIES = () => {
  const clipboard = navigator.clipboard;
  if (!clipboard?.writeText) return;
  const write = clipboard.writeText.bind(clipboard);
  clipboard.writeText = async (text) => {
    await write(text);
    (window.__copied ??= []).push(String(text));
  };
};

// ---------------------------------------------------------------------------
// Server-side reads — the receipts and rows a screen cannot show
// ---------------------------------------------------------------------------

const one = async (fixture, text, values) =>
  (await fixture.database.sql(text, values)).rows[0] ?? null;

const caseById = (fixture, id) =>
  one(
    fixture,
    "select id,reference,stage,revision,preparer_id,reviewer_id,owner_user_id,answers,intake_verified from public.cases where id=$1",
    [id],
  );

const caseByReference = (fixture, reference) =>
  one(
    fixture,
    "select id,reference,stage,revision,preparer_id,reviewer_id,owner_user_id,answers from public.cases where workspace_id=$1 and reference=$2",
    [fixture.database.workspaceId, reference],
  );

const workspaceCaseCount = async (fixture) =>
  Number(
    (
      await one(
        fixture,
        "select count(*)::int as count from public.cases where workspace_id=$1",
        [fixture.database.workspaceId],
      )
    ).count,
  );

// Receipts are the server's own record that an action landed exactly once.
const receiptCount = async (fixture, caseId, operation) =>
  Number(
    (
      await one(
        fixture,
        "select count(*)::int as count from public.action_receipts where target_id=$1 and operation=$2",
        [caseId, operation],
      )
    ).count,
  );

const eventCount = async (fixture, caseId, action) =>
  Number(
    (
      await one(
        fixture,
        "select count(*)::int as count from public.case_events where case_id=$1 and action=$2",
        [caseId, action],
      )
    ).count,
  );

const participantCount = async (fixture, caseId) =>
  Number(
    (
      await one(
        fixture,
        "select count(*)::int as count from public.preparation_participants where case_id=$1",
        [caseId],
      )
    ).count,
  );

const receiptsForActionId = async (fixture, actionId) =>
  Number(
    (
      await one(
        fixture,
        "select count(*)::int as count from public.action_receipts where action_id=$1",
        [actionId],
      )
    ).count,
  );

/** The domain code one raised SQLSTATE means to the application. */
const domainCode = (error) =>
  SQLSTATE_ERROR_CODES[error?.code] ?? error?.code ?? "none";

// ---------------------------------------------------------------------------
// Windows
// ---------------------------------------------------------------------------

/**
 * A page in its own context, with its own console and page-error record. A
 * visible toast never blocks one of its actions (`guardToast`).
 */
async function openWindow(engine, { viewport = DESKTOP, ...options } = {}) {
  const win = await engine.newPage({ viewport, ...options });
  await guardToast(win.page);
  return win;
}

/** A second page inside an existing context: the same storage, another window. */
async function openTab(context, appOrigin) {
  const page = await context.newPage();
  await guardToast(page);
  const errors = [];
  const pageErrors = [];
  page.on("pageerror", (error) => pageErrors.push(String(error?.message ?? error)));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await page.goto(`${appOrigin}/app/`);
  return { page, errors, pageErrors };
}

// What an account with no membership gets once it has signed in: one plain
// screen with Sign out, and nothing of a staff or client window.
const NO_ACCESS_HEADING = "This account has no access";
const NO_ACCESS_TEXT =
  "ViTally is open only to addresses the PCDC office has added. Ask the office to add yours, then sign in again.";

/**
 * The `unapproved` actor (signed up, no membership) signs in through the real
 * form with `loginTestUser`: the same intercepted send, the same real
 * verification, the same 30-second wait and the same proof of the SDK's
 * session. Only the window state differs: the controller loads nothing for
 * an account with no access, so the window stores nothing either, and that is
 * asserted.
 */
async function signInNoAccess({ page, actor, fixture }) {
  await loginTestUser({ page, actor, fixture, heading: NO_ACCESS_HEADING, windowState: false });
}

/** The no-access screen is on show, with no board, picker, reset, checkpoint or indicator. */
async function assertNoAccessScreen(page) {
  await waitForText(page, NO_ACCESS_HEADING, RENDER_MS);
  const screen = await page.evaluate(() => ({
    heading: document.querySelector("#main h1")?.textContent.trim() ?? null,
    text: document.querySelector("#main .panel p")?.textContent.trim() ?? null,
    // The screen itself offers Sign out and nothing else. The page around it
    // is the client frame (#169): its header and banner are not the screen.
    actions: [...document.querySelectorAll("#main [data-action]")].map((node) => node.dataset.action),
    // The whole page, in DOM order, so a new header button cannot slip in.
    pageActions: [...document.querySelectorAll("#app [data-action]")].map((node) => node.dataset.action),
    board: document.querySelectorAll(".staff-board, .board-row, #office-queue-title, #case-title").length,
    sidebar: document.querySelectorAll(".sidebar-account").length,
    personas: document.querySelectorAll('[data-action="select-person"], #persona-title').length,
    reset: document.querySelectorAll('[data-action="open-reset-fixtures"]').length,
    checkpoint: document.querySelectorAll('[data-action="open-checkpoint"]').length,
    indicator: document.querySelectorAll('[data-role="fixture-indicator"]').length,
  }));
  assert.deepEqual(
    screen,
    {
      heading: NO_ACCESS_HEADING,
      text: NO_ACCESS_TEXT,
      actions: ["sign-out"],
      pageActions: ["open-applications", "set-language", "set-language", "set-language", "open-help", "dismiss-error", "sign-out"],
      board: 0,
      sidebar: 0,
      personas: 0,
      reset: 0,
      checkpoint: 0,
      indicator: 0,
    },
    "the no-access window shows more than the no-access screen",
  );
}

/**
 * Dismiss on the banner and the logo in the header take nothing from the
 * screen: the heading and Sign out are still there, as before.
 */
async function assertNoAccessSticks(page) {
  await clickAction(page, "dismiss-error");
  await waitForText(page, NO_ACCESS_HEADING, RENDER_MS);
  await clickAction(page, "open-applications");
  await waitForText(page, NO_ACCESS_HEADING, RENDER_MS);
  assert.equal(await page.locator('#main [data-action="sign-out"]').count(), 1, "Sign out is gone after Dismiss and the logo");
  assert.equal(await page.locator("#main h1").innerText(), NO_ACCESS_HEADING);
}

/**
 * Choose one value of a Log contact form's select (direction, method,
 * purpose, outcomeVoice, outcomeWritten, withWhom).
 */
async function chooseContact(root, scope, name, key) {
  await root.locator(`[id="field-${scope}-${name}"]`).selectOption(key, { timeout: CLICK_MS });
}

// The questionnaires' inline forms in "Your next step" (design D7). Each field
// is found by the id the page gives it, and every fill is safe to repeat: a
// press that has to be repeated fills the same answers again.
const radioId = (scope, name, value) => `[id="field-${scope}-${name}-${value}"]`;
const fieldIdOf = (scope, name) => `[id="field-${scope}-${name}"]`;

/**
 * Fill one group of the Return to signing dialog's corrected Exit Form
 * values: open it, then choose the method (a rejected return only), the
 * result, the amount and how the refund is paid. Safe to repeat.
 */
async function fillReturnGroup(page, prefix, { method, result, amount, refundBy }) {
  const scope = "return-to-signing";
  const group = page.locator(`details[data-exit-group="${prefix}"]`);
  if (!(await group.evaluate((node) => node.open))) await group.locator("summary").click({ timeout: CLICK_MS });
  const choose = async (name, value) => {
    if (!(await page.locator(radioId(scope, `${prefix}.${name}`, value)).isChecked()))
      await page.locator(`label[for="field-${scope}-${prefix}.${name}-${value}"]`).click({ timeout: CLICK_MS });
  };
  if (method) await choose("method", method);
  await choose("result", result);
  await page.locator(fieldIdOf(scope, `${prefix}.amount`)).fill(amount, { timeout: CLICK_MS });
  if (refundBy) await choose("refundBy", refundBy);
}

/** Answer the preparer questionnaire. Leave a key out to leave the field as the page shows it. */
async function fillPreparer(page, answers) {
  await waitForQuiet(page);
  const { confirmedBy, confirmedByName, confirmedMethod, shaded, state, readyForReviewOn } = answers;
  if (confirmedBy) await page.locator(radioId("prep", "confirmedBy", confirmedBy)).check({ timeout: CLICK_MS });
  if (confirmedByName !== undefined)
    await page.locator(fieldIdOf("prep", "confirmedByName")).fill(confirmedByName, { timeout: CLICK_MS });
  if (confirmedMethod)
    await page.locator(radioId("prep", "confirmedMethod", confirmedMethod)).check({ timeout: CLICK_MS });
  if (shaded) await page.locator(fieldIdOf("prep", "shadedPartsCompleted")).check({ timeout: CLICK_MS });
  if (state) await page.locator(fieldIdOf("prep", "stateForgivenessSet")).check({ timeout: CLICK_MS });
  if (readyForReviewOn)
    await page.locator(fieldIdOf("prep", "readyForReviewOn")).fill(readyForReviewOn, { timeout: CLICK_MS });
}

/**
 * Answer the reviewer questionnaire. `exit` maps a group ("federal", "state",
 * "local.SIT", ...) to its answers; a group is opened to be typed in, as a
 * person does, and its method/result/refundBy/oweBy are radios.
 */
async function fillReviewer(page, answers) {
  await waitForQuiet(page);
  const { completedOn, paForgiveness, wentOver, wentOverOn, wentOverHow, signMethod, signAppointmentAt, exit, remarks } = answers;
  if (completedOn) await page.locator(fieldIdOf("rev", "completedOn")).fill(completedOn, { timeout: CLICK_MS });
  if (paForgiveness) await page.locator(radioId("rev", "paForgiveness", paForgiveness)).check({ timeout: CLICK_MS });
  if (wentOver) await page.locator(radioId("rev", "wentOver", wentOver)).check({ timeout: CLICK_MS });
  if (wentOverOn) await page.locator(fieldIdOf("rev", "wentOverOn")).fill(wentOverOn, { timeout: CLICK_MS });
  if (wentOverHow) await page.locator(radioId("rev", "wentOverHow", wentOverHow)).check({ timeout: CLICK_MS });
  if (signMethod) await page.locator(radioId("rev", "signMethod", signMethod)).check({ timeout: CLICK_MS });
  if (signAppointmentAt)
    await page.locator(fieldIdOf("rev", "signAppointmentAt")).fill(signAppointmentAt, { timeout: CLICK_MS });
  for (const [prefix, group] of Object.entries(exit ?? {})) {
    const details = page.locator("details.q-exit-group").filter({ has: page.locator(fieldIdOf("rev", `${prefix}.amount`)) });
    if (!(await details.evaluate((element) => element.open)))
      await details.locator("summary").click({ timeout: CLICK_MS });
    for (const [key, value] of Object.entries(group)) {
      if (["amount", "debitOn"].includes(key))
        await page.locator(fieldIdOf("rev", `${prefix}.${key}`)).fill(value, { timeout: CLICK_MS });
      else await page.locator(radioId("rev", `${prefix}.${key}`, value)).check({ timeout: CLICK_MS });
    }
  }
  if (remarks !== undefined) await page.locator(fieldIdOf("rev", "remarks")).fill(remarks, { timeout: CLICK_MS });
}

/** What the page's one Remarks preview shows: its lines (none while hidden) and its warning. */
const readRemarksPreview = async (page) => {
  const box = page.locator("[data-remarks-preview]");
  assert.equal(await box.count(), 1, "the page does not have exactly one Remarks preview");
  return await box.evaluate((node) => ({
    lines: node.querySelector("[data-remarks-print]").hidden
      ? []
      : [...node.querySelectorAll("[data-remarks-lines] span")].map((line) => line.textContent),
    warning: node.querySelector("[data-remarks-cut]").textContent,
  }));
};

/** A `datetime-local` value ("YYYY-MM-DDTHH:MM") moved back by whole hours. */
function hoursBefore(value, hours) {
  const moment = new Date(`${value}:00Z`);
  moment.setUTCHours(moment.getUTCHours() - hours);
  return moment.toISOString().slice(0, 16);
}

/** The intake form's own submit: save what is dirty and move a step on. */
async function clickContinue(page) {
  await waitForQuiet(page);
  await page
    .getByRole("button", { name: "Continue", exact: true })
    .first()
    .click({ timeout: CLICK_MS });
}

/** Wait until a client's history shows this exact line. */
const waitForHistoryLine = (page, line) =>
  waitFor(
    page,
    `the history line ${JSON.stringify(line)}`,
    (wanted) =>
      [...document.querySelectorAll(".timeline-item p")].some((entry) => entry.textContent.trim() === wanted),
    line,
    ARRIVAL_MS,
  );

/**
 * The office's "Screening checks" panel on an open case: asserts its title, its
 * button and, while a box is unticked, its disabled button and hint; then ticks
 * the checks the case's own service asks for. The service is read from the
 * panel (data-service on the button), so the story never hard-codes it. No
 * story case is an online one, so identity here is covered by the unit and
 * database tests, not the browser story.
 */
async function tickScreeningChecks(page) {
  const button = page.locator('[data-case-action="VERIFY_INTAKE"]');
  await button.waitFor({ state: "visible", timeout: RENDER_MS });
  assert.equal((await page.locator("#checks-title").innerText()).trim(), "Screening checks");
  assert.equal((await button.innerText()).trim(), "Record the screening checks");
  assert.equal(await button.isDisabled(), true, "the screening checks could be recorded before any box was ticked");
  const panel = page.locator("section.panel", { has: page.locator("#checks-title") });
  assert.equal(
    (await panel.locator(".field-note").first().innerText()).trim(),
    "Tick every check before recording them.",
  );
  const service = (await button.getAttribute("data-service")) || undefined;
  for (const check of screeningCheckKeys(service)) await tickBox(page, `field-intake-${check}`);
  assert.equal(await panel.locator(".field-note").count(), 0, "the hint stayed after every check was ticked");
}

/**
 * The page count of a flattened draft PDF, and the Latin text one page draws:
 * every `<hex> Tj` string in its content and in the flattened field
 * appearances it holds. A box filled in Helvetica is drawn that way; text in
 * a downloaded font (Chinese) is drawn as glyph ids and is not readable here.
 */
async function draftPageText(bytes, index) {
  const doc = await PDFDocument.load(bytes);
  const seen = new Set();
  const streams = [];
  const walk = (value) => {
    if (value instanceof PDFRef) {
      if (seen.has(value.toString())) return;
      seen.add(value.toString());
      walk(doc.context.lookup(value));
    } else if (value instanceof PDFRawStream) {
      try {
        streams.push(Buffer.from(decodePDFRawStream(value).decode()).toString("latin1"));
      } catch {
        // An image or a font file: no text to read.
      }
      walk(value.dict);
    } else if (value instanceof PDFDict) {
      for (const [, entry] of value.entries()) walk(entry);
    } else if (value instanceof PDFArray) {
      for (const entry of value.asArray()) walk(entry);
    }
  };
  const page = doc.getPage(index).node;
  walk(page.get(PDFName.of("Contents")));
  walk(page.get(PDFName.of("Resources")));
  return {
    pages: doc.getPageCount(),
    strings: streams.flatMap((text) =>
      [...text.matchAll(/<([0-9A-Fa-f]*)>\s*Tj/g)].map((match) => Buffer.from(match[1], "hex").toString("latin1")),
    ),
  };
}

/**
 * The version-2 walk the story's own application takes: Fill fictional
 * details, the Form 14446 consent and signature, then the rail. On the way it
 * becomes married (a show-if: the
 * spouse's part joins the rail, and a second Fill answers it) and the wording
 * flips to Senior and back. It reaches review.submit by Continue on 9.1 and
 * 9.2 (the gate), with the box ticked; the Submit is the caller's, and
 * `atCheck` runs on an empty review.check. The fill never consents or signs,
 * so 0.4 and 1.5 are done by hand, right after it.
 */
async function fillIntakeV2ToSubmit(page, { atCheck } = {}) {
  await clickAction(page, "continue-intake");
  await waitForSubstep(page, "before.ready");
  await clickAction(page, "fill-fictional");
  await waitFor(
    page,
    "the fill to be announced",
    () => document.querySelector("#toast")?.textContent.includes("Fictional details filled in"),
    undefined,
    RENDER_MS,
  );
  // The toast's Dismiss: an icon with a name and no words, 44 px square, and
  // a press hides the toast and leaves no focus inside it.
  assert.deepEqual(
    await page.evaluate(() => {
      const dismiss = document.querySelector("#toast.visible .toast-dismiss");
      const box = dismiss?.getBoundingClientRect();
      return dismiss
        ? {
            named: Boolean(dismiss.getAttribute("aria-label")?.trim()),
            words: dismiss.textContent.trim(),
            size: [Math.round(box.width), Math.round(box.height)],
          }
        : null;
    }),
    { named: true, words: "", size: [44, 44] },
    "the toast's Dismiss is not a named 44 px icon button",
  );
  await pressToastDismiss(page);
  await waitFor(page, "Dismiss to hide the toast", () => !document.querySelector("#toast.visible"), undefined, RENDER_MS);
  assert.equal(
    await page.evaluate(() => Boolean(document.querySelector("#toast")?.contains(document.activeElement))),
    false,
    "the focus stayed inside the hidden toast",
  );
  await consent14446(page);
  await sign14446(page);
  await railJump(page, "about.marital");
  assert.equal(
    await page.locator('.rail-sublink[data-substep="about.spouse"]').count(),
    0,
    "a never-married client's rail lists the spouse",
  );
  await chooseAnswer(page, "marital_status", "married");
  await waitFor(
    page,
    "the rail to list Your spouse",
    () =>
      document
        .querySelector('.rail-sublink[data-substep="about.spouse"] .rail-subtitle')
        ?.textContent.trim() === "Your spouse",
    undefined,
    RENDER_MS,
  );
  await clickAction(page, "fill-fictional");
  await waitFor(
    page,
    "the married questions to be filled",
    () => document.querySelector("#field-client-married_last_day-yes")?.checked === true,
    undefined,
    RENDER_MS,
  );
  // A wording change, there and back: the answers stay as they are.
  for (const pressed of ["true", "false"]) {
    await clickAction(page, "toggle-senior");
    await waitFor(
      page,
      `the senior switch to read ${pressed}`,
      (wanted) =>
        document.querySelector('[data-action="toggle-senior"]')?.getAttribute("aria-pressed") ===
        wanted,
      pressed,
      RENDER_MS,
    );
  }
  await railJump(page, "review.check");
  await waitForQuiet(page);
  assert.equal(
    await page.locator(".alerts-block .alert-item").count(),
    0,
    `the filled example still has alerts: ${await page.locator(".alerts-block").innerText().catch(() => "")}`,
  );
  if (atCheck) await atCheck();
  await continueToSubmit(page);
  await tickBox(page, "field-confirmed");
}

// The sample phones (`samplePhone` in src/sample-data.mjs), as a staff page
// prints them. D5 keeps them off every page of a volunteer who has not
// claimed the case.
const SAMPLE_PHONE = /\(215\) 555-01\d\d/;
// What All cases' stage menu calls a phase.
const poolPhaseName = (phase) => new Map(POOL_TABS).get(phase);

// ---------------------------------------------------------------------------
// The version-2 form (PR 4b2): the story's workspace is on version 2, so
// every client form here is version 2 except in the one phase that sets the
// workspace back to 1 for its length
// ---------------------------------------------------------------------------

// 4,600 characters of fictional text: 400 short of the long-answer limit, so
// its count is showing.
const LONG_NOTE = "A fictional note for the volunteer. ".repeat(128).slice(0, 4600);

/** One answer as the server holds it, as text. */
const caseAnswer = async (fixture, caseId, key) =>
  (
    await one(fixture, "select answers->>($2::text) as value from public.cases where id=$1", [
      caseId,
      key,
    ])
  )?.value ?? null;

/** One document card's stored row, or null while nobody has marked it. */
const cardRow = (fixture, caseId, slotId) =>
  one(
    fixture,
    "select slot_id, status, group_override from public.case_document_cards where case_id=$1 and slot_id=$2",
    [caseId, slotId],
  );

// Every sub-step the fictional example shows, in order: drop-off, never
// married, one child, wages and a direct deposit, with Form 14446's consent
// (0.4) and signature (1.5). The walk presses Continue once on each up to
// review.check and must arrive at the next (the gate holds the last two until
// the walk's gap is fixed); this is also the rail's list.
const V2_WALK = Object.freeze([
  "before.ready",
  "before.service",
  "before.language",
  "before.virtual",
  "about.you",
  "about.address",
  "about.marital",
  "about.sign",
  "about.situation",
  "about.irs",
  "household.members",
  "income.wages",
  "income.retirement",
  "income.investments",
  "income.rental",
  "income.business",
  "income.other",
  "expenses.deductible",
  "expenses.other",
  "expenses.events",
  "refund.payment",
  "refund.consent",
  "optional.questions",
  "documents.identity",
  "documents.income",
  "documents.events",
  "documents.other",
  "notes.anything",
  "review.check",
  "review.summary",
  "review.submit",
]);

// The Needed cards of the married example that are still open when it is
// submitted, in the order the progress page lists them.
const OPEN_DOCUMENTS = Object.freeze([
  "photo_id.tp",
  "photo_id.sp",
  "ssn.tp",
  "ssn.sp",
  "w2.household",
  "bank.household",
]);

const DRAFT_FAILED = "The draft could not be made. Close this tab and try again.";
const DRAFT_FONT_UNCHECKED = "The draft font could not be checked. Try again later.";
// The problem banner's words for a draft that could not be built.
const DRAFT_NOT_MADE = "The draft could not be made. Try again.";

// ---------------------------------------------------------------------------
// One permutation: client in one engine, staff in the other
// ---------------------------------------------------------------------------

async function runPermutation(t, roles) {
  // When this order began: the presses it had to send again are the ones
  // recorded from here on.
  const orderStarted = Date.now();
  // The story's workspace is version 2, the column default: its seeded cases,
  // its client forms and Add a case all follow.
  const fixture = await createBrowserFixture();
  const evidence = {
    roles,
    timings: {},
    story: {},
    regressions: {},
    windowIsolation: {},
    retries: [],
    screenshots: [],
    overflow: {},
    consoleErrors: {},
  };
  const timed = async (name, body) => {
    const started = Date.now();
    try {
      return await body();
    } finally {
      evidence.timings[name] = Date.now() - started;
    }
  };
  const phase = async (name, body) => {
    let failure = null;
    await t.test(name, async () => {
      try {
        await timed(name, body);
      } catch (error) {
        failure = error;
        evidence.failedPhase = name;
        throw error;
      }
    });
    // A linear story must stop where it broke: the steps after a failure would
    // report the wreckage rather than the defect.
    if (failure) throw failure;
  };
  // Hoisted so the evidence can still be gathered from them when a phase throws.
  let client = null;
  let staff = null;
  let roleWins = null;
  // The story's long-lived windows, by name, as each opens. The last phase
  // checks their console lines; an order that stops before it records them
  // from here instead (#183), so a failure says whether a page threw.
  const storyWindows = {};
  // Every press whose click reached nothing and was sent once more since this
  // order began (#183), by window, with how many seconds into the order it
  // happened. The last phase asserts there were none (#186); the evidence
  // records them either way.
  const redeliveredByWindow = () => {
    const windowName = (page) =>
      Object.entries(storyWindows).find(([, win]) => win?.page === page)?.[0] ?? "another window";
    const byWindow = {};
    for (const entry of redeliveredPresses(orderStarted))
      (byWindow[windowName(entry.page)] ??= []).push({
        what: entry.what,
        atSecond: Math.round((entry.at - orderStarted) / 1000),
        repeat: entry.repeat,
      });
    return byWindow;
  };
  let classCase = null;
  // The seed's run directory: both seed runs share it, so the second one
  // replaces exactly the set the first one recorded.
  let seedRunDir = null;
  // What a workflow interaction is waited for, as one of three rendered facts.
  const expectation = (expect) =>
    expect.badge
      ? { ready: HAS_BADGE, arg: expect.badge, what: `a badge reading ${JSON.stringify(expect.badge)}` }
      : expect.detail
        ? {
            ready: HAS_DETAIL,
            arg: expect.detail,
            what: `${expect.detail.label} reading ${JSON.stringify(expect.detail.value)}`,
          }
        : { ready: HAS_TEXT, arg: expect.text, what: `the text ${JSON.stringify(expect.text)}` };

  // The revision of the case an interaction acts on, read before it is sent:
  // if it has not moved, nothing was applied and a repeat cannot duplicate
  // anything. This is the only thing that ever authorises a second press.
  const unmovedSince = async (caseId) => {
    const id = caseId ?? classCase.id;
    const revision = async () => Number((await caseById(fixture, id)).revision);
    const before = await revision();
    return async () => (await revision()) === before;
  };
  // The contact log is not a case action: logging and editing leave the
  // case's revision alone, so whether a press reached the server is read from
  // the log itself — no new entry and no new version means nothing landed.
  const contactLogUnmoved = async (caseId) => {
    const count = async () =>
      (
        await one(
          fixture,
          "select (select count(*) from public.contact_log where case_id=$1)::int as entries, (select count(*) from public.contact_log_versions where case_id=$1)::int as versions",
          [caseId],
        )
      ) ?? null;
    const before = JSON.stringify(await count());
    return async () => JSON.stringify(await count()) === before;
  };
  const record = (type, outcome) => {
    if (outcome.attempts > 1 || outcome.conflicts || outcome.lost)
      evidence.retries.push({ type, ...outcome });
    return outcome;
  };
  const act = async (page, type, expect, { caseId, attributes = "" } = {}) =>
    record(
      type,
      await clickCaseActionUntil(page, type, {
        ...expectation(expect),
        attributes,
        safeToRepeat: await unmovedSince(caseId),
      }),
    );
  const actForm = async (page, type, fields, expect, { caseId, attributes = "" } = {}) =>
    record(
      type,
      await submitCaseFormUntil(page, type, fields, {
        ...expectation(expect),
        attributes,
        safeToRepeat: await unmovedSince(caseId),
      }),
    );

  // A press that first fills an inline questionnaire form (the fill is done
  // again on a repeat) and then presses the form's own submit button.
  const actQuestionnaire = async (page, type, fill, expect, { caseId } = {}) =>
    record(
      type,
      await pressUntilEffect(page, {
        press: async () => {
          const submit = `button[type="submit"][data-case-action="${type}"]`;
          await waitForQuiet(page);
          await revealCaseControl(page, submit);
          // The fill runs again before a press that reached nothing is resent.
          await pressControl(page, page.locator(submit).first(), {
            selector: submit,
            what: `the ${type} questionnaire's submit`,
            prepare: fill,
          });
        },
        ...expectation(expect),
        safeToRepeat: await unmovedSince(caseId),
      }),
    );
  // What the page told the person since `before` notices were recorded.
  const noticeSaid = (page, text, before = 0) =>
    waitFor(
      page,
      `a notice saying ${JSON.stringify(text)}`,
      ([wanted, from]) => (window.__vitallyAlerts ?? []).slice(from).some((line) => line.includes(wanted)),
      [text, before],
      ARRIVAL_MS,
    );

  const tag = `${roles.client}-client-${roles.staff}-staff`;
  const shoot = async (page, name) => {
    const shot = await capture(page, SHOTS, `${tag}--${name}`);
    evidence.screenshots.push(...shot.files);
    evidence.overflow[name] = shot.overflow;
    assert.equal(
      shot.overflow.scrollWidth,
      shot.overflow.clientWidth,
      `${name}: the page scrolls sideways at ${MOBILE_WIDTH}px`,
    );
  };

  // A picture that is not a page at the two evidence widths.
  const keepPicture = async (name, png) => {
    await mkdir(SHOTS, { recursive: true });
    const file = path.join(SHOTS, `${tag}--${name}.png`);
    await writeFile(file, png);
    evidence.screenshots.push(path.relative(ROOT, file));
  };

  // A staff page at the four widths the pages are drawn for: nothing scrolls
  // sideways, and the side menu starts closed at the two where it would cover
  // the page. The window goes back to its own size.
  const fitsEveryWidth = async (page, name) => {
    for (const width of [390, 720, 1280, 1920]) {
      await page.setViewportSize({ width, height: 900 });
      await waitFor(
        page,
        `${name}: the side menu to be ${width > 800 ? "open" : "closed"} at ${width}px`,
        (wanted) =>
          document.querySelector('[data-action="toggle-sidebar"]')?.getAttribute("aria-expanded") === wanted &&
          document.querySelector("#app-sidebar")?.hidden === (wanted === "false"),
        String(width > 800),
        RENDER_MS,
      );
      const { scrollWidth, clientWidth } = await measureOverflow(page);
      assert.ok(scrollWidth <= clientWidth, `${name} scrolls sideways at ${width}px (${scrollWidth} > ${clientWidth})`);
    }
    await page.setViewportSize(DESKTOP);
  };

  // The work board where its table doesn't fit, from a phone to a small laptop
  // window: one layout, its tabs on one line, every button a 44 px target, and
  // nothing past the edge of the list or the window.
  const boardIsCompact = async (page, tab) => {
    for (const width of [360, 390, 601, 720, 800, 1024]) {
      await page.setViewportSize({ width, height: 900 });
      await waitForQuiet(page);
      const seen = await page.evaluate(() => {
        const board = document.querySelector(".staff-board");
        const wrap = board.querySelector(".board-table-wrap");
        const height = (node) => Math.round(node.getBoundingClientRect().height);
        return {
          page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          list: wrap ? wrap.scrollWidth - wrap.clientWidth : 0,
          tabLines: new Set([...board.querySelectorAll(".board-tabs .btn")].map((node) => Math.round(node.getBoundingClientRect().top))).size,
          small: [...board.querySelectorAll(".board-tabs .btn, .board-row-actions .btn")].filter((node) => height(node) < 44).map((node) => node.textContent.trim()),
          stages: [...board.querySelectorAll(".board-stage")].filter((node) => node.getClientRects().length).length,
          rows: board.querySelectorAll(".board-row").length,
          table: getComputedStyle(board.querySelector(".board-table")).display === "table",
        };
      });
      assert.ok(seen.rows > 0, `${tab} has no case to measure`);
      assert.deepEqual(
        seen,
        { page: 0, list: 0, tabLines: 1, small: [], stages: tab === "available" ? 0 : seen.rows, rows: seen.rows, table: false },
        `the work board's ${tab} tab at ${width}px`,
      );
    }
    await page.setViewportSize(DESKTOP);
  };

  // A staff page for the design docs: at the narrow widths the sidebar is an
  // overlay that covers the page, so it is closed by its own toggle for the
  // shot (the page redraws, nothing else moves) and opened again after.
  const shootWithoutSidebar = async (page, name) => {
    const setSidebar = async (open) => {
      await waitForQuiet(page);
      await page.locator('[data-action="toggle-sidebar"]').click({ timeout: CLICK_MS });
      await waitFor(
        page,
        `the sidebar to be ${open ? "open" : "closed"}`,
        (wanted) =>
          document.querySelector('[data-action="toggle-sidebar"]')?.getAttribute("aria-expanded") === wanted,
        String(open),
        RENDER_MS,
      );
    };
    await setSidebar(false);
    await waitForQuiet(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await shoot(page, name);
    await setSidebar(true);
  };

  try {
    const clientEngine = await fixture.launch(roles.client);
    const staffEngine = await fixture.launch(roles.staff);
    evidence.engines = {
      client: `${roles.client} ${clientEngine.version}${clientEngine.revision ? ` (playwright build ${clientEngine.revision})` : ""}`,
      staff: `${roles.staff} ${staffEngine.version}${staffEngine.revision ? ` (playwright build ${staffEngine.revision})` : ""}`,
    };
    evidence.simulated =
      "the code send only; every verification and every workflow action is real";

    const applicantA = fixture.actor("applicantA");
    const applicantB = fixture.actor("applicantB");
    // The account that signed up but was never given a membership.
    const unapproved = fixture.actor("unapproved");
    // The role-named staff accounts the main story signs in as (#132): the
    // Preparer takes Alex's steps, the Reviewer Morgan's, and the Site
    // Coordinator Sam's office work and follow-ups.
    const { siteCoordinatorId, preparerId, reviewerId } = fixture.database;
    // A real person of the workspace, for the leftover-persona check: a
    // stored persona is ignored by every account, even a real person's.
    const stalePersonId = siteCoordinatorId;
    const ROLES = Object.freeze(["siteCoordinator", "preparer", "reviewer"]);
    const roleHeading = Object.freeze({
      siteCoordinator: OFFICE_BOARD_HEADING,
      preparer: WORK_BOARD_HEADING,
      reviewer: WORK_BOARD_HEADING,
    });

    const clientWin = await openWindow(clientEngine);
    // The no-access window: it shows the no-access screen, and nothing else.
    const noAccessWin = await openWindow(staffEngine);
    // One window per role account, each in its own context, signed in once.
    roleWins = {
      siteCoordinator: await openWindow(staffEngine, {
        permissions: roles.staff === "chrome" ? ["clipboard-read", "clipboard-write"] : [],
        initScript: NOTE_COPIES,
      }),
      preparer: await openWindow(staffEngine),
      reviewer: await openWindow(staffEngine),
    };
    Object.assign(storyWindows, { client: clientWin, noAccess: noAccessWin, ...roleWins });
    client = clientWin.page;
    const noAccessPage = noAccessWin.page;
    staff = roleWins.preparer.page;

    // Which window the story drives now. A window just chosen may be on
    // another screen, so a case is reached the way a person would: back to
    // that window's own board, then the case's link.
    const onCase = async (page, role, reference) => {
      const open = await page.evaluate(() => document.querySelector("#case-reference")?.textContent.trim() ?? null);
      if (open === reference) return;
      await openBoard(page, roleHeading[role]);
      await openCaseByReference(page, reference);
    };
    const use = async (role, reference = null) => {
      staff = roleWins[role].page;
      if (reference) await onCase(staff, role, reference);
      return staff;
    };

    // One run of the seed on the story's own workspace and run directory,
    // as the accounts the story's windows are signed in as.
    const runSeed = async () => {
      const db = await openDatabase();
      try {
        const targets = await resolveSeedTargets(db, {
          workspaceId: fixture.database.workspaceId,
          clientAEmail: applicantA.email,
        });
        assert.deepEqual(
          [targets.siteCoordinator.personId, targets.preparer.personId, targets.reviewer.personId, targets.clientA.userId],
          [siteCoordinatorId, preparerId, reviewerId, applicantA.userId],
          "the seed acts as other accounts than the story signs in as",
        );
        return await seedCases(db, targets, { runDir: seedRunDir });
      } finally {
        await db.end();
      }
    };
    // A seed run's cases, by scenario, as { id, reference, stage }: every
    // scenario, all in the story's workspace, and
    // the ones later phases start from at the stage they are named for.
    const seededCases = async (result) => {
      assert.deepEqual(Object.keys(result.caseIdsByScenario).sort(), [...SEED_SCENARIOS].sort());
      const rows = (
        await fixture.database.sql(
          "select id,reference,stage from public.cases where workspace_id=$1 and id = any($2::uuid[])",
          [fixture.database.workspaceId, Object.values(result.caseIdsByScenario)],
        )
      ).rows;
      assert.equal(rows.length, 11, "a seeded case is not in the story's workspace");
      const cases = Object.fromEntries(
        Object.entries(result.caseIdsByScenario).map(([scenario, id]) => {
          const { reference, stage } = rows.find((row) => row.id === id);
          return [scenario, { id, reference, stage }];
        }),
      );
      for (const scenario of ["preparation_ready", "review_ready", "review_approved", "rejected", "on_hold"])
        assert.equal(cases[scenario].stage, scenario, `the seeded ${scenario} case is at ${cases[scenario].stage}`);
      return cases;
    };

    // Named here so later phases can read what the story produced.
    let classReference = null;
    // The seeded case of each scenario, as { id, reference, stage }: the
    // first seed run's, and from the second run on, that run's.
    let seeded = null;
    // The help request the first seed run made, the only one on the queue.
    let seededHelpId = null;
    // How many cases a staff board counts once the seed has run.
    let boardTotal = null;

    await phase("both windows sign in with a generated code and real verification", async () => {
      await loginTestUser({ page: client, actor: applicantA, fixture });
      // The account with no membership signs in through the same real form and
      // gets the no-access screen: no board, no picker, no reset, no checkpoint
      // and no indicator.
      await signInNoAccess({ page: noAccessPage, actor: unapproved, fixture });
      await assertNoAccessScreen(noAccessPage);
      // Dismiss and the logo leave it where it is, with Sign out.
      await assertNoAccessSticks(noAccessPage);
      // Its Sign out works. The account signs in again in a fresh document (the
      // auth module's resend cooldown lives in the one it signed out of), to
      // the same no-access screen, which the last staff phase reads once more.
      await clickAction(noAccessPage, "sign-out");
      await waitForText(noAccessPage, "Sign in with your email", RENDER_MS);
      await noAccessPage.goto(`${fixture.appOrigin}/app/`);
      await signInNoAccess({ page: noAccessPage, actor: unapproved, fixture });
      await assertNoAccessScreen(noAccessPage);
      for (const role of ROLES) {
        const page = roleWins[role].page;
        await loginTestUser({ page, actor: fixture.actor(role), fixture, heading: roleHeading[role] });
        assert.equal(await readSignedInAs(page), ROLE_NAMES[role], `the ${role} window is signed in as someone else`);
      }
      // The PCDC logo loads at /app/ in the staff sidebar and the client bar
      // (design D11): the app reaches it at the site root, not beside its page.
      const logoLoaded = async (page, selector, where) => {
        await waitFor(
          page,
          `the logo in ${where} to finish loading`,
          (sel) => document.querySelector(sel)?.complete === true,
          selector,
          RENDER_MS,
        );
        assert.ok(
          await page.locator(selector).evaluate((img) => img.complete && img.naturalWidth > 0),
          `the logo in ${where} did not load`,
        );
        assert.equal(
          await page.locator(selector).evaluate((img) => new URL(img.currentSrc).pathname),
          "/src/pcdc-logo.png",
          `the logo in ${where} came from somewhere other than the site root`,
        );
      };
      await logoLoaded(roleWins[ROLES[0]].page, ".sidebar-brand img", `the ${ROLES[0]} window's sidebar`);
      await logoLoaded(client, ".client-brand img", "the client bar");
      // From here on, every notice either window shows is recorded — including
      // the ones the next re-read erases before anybody could read them.
      await watchAlerts(client);
      await watchAlerts(noAccessPage);
      for (const role of ROLES) await watchAlerts(roleWins[role].page);
      evidence.story.signIn =
        "applicant A in the client window, the Site Coordinator, Preparer and Reviewer each in a staff window of their own, and the account with no membership on the no-access screen, signed out and in again";
    });

    // The story's workspace starts with no cases: nothing in the app makes
    // sample cases any more (#134, #135).
    await phase("the board starts with no cases", async () => {
      const page = await use("preparer");
      await waitFor(
        page,
        "the Preparer's board to count no cases",
        () => /Showing 0 of 0 cases/.test(document.querySelector(".staff-board .board-head")?.textContent ?? ""),
        undefined,
        ARRIVAL_MS,
      );
      const totals = await readBoardTotals(page);
      assert.deepEqual(totals, { shown: 0, total: 0 }, "the Preparer's board starts with cases on it");
      assert.equal(await page.locator(".board-row").count(), totals.shown);
      assert.equal(
        Number(
          (await one(fixture, "select count(*)::int as count from public.cases where workspace_id=$1", [
            fixture.database.workspaceId,
          ])).count,
        ),
        0,
        "the story's workspace starts with cases in it",
      );
      evidence.story.startingBoard = totals;
    });

    // The main story's cases come from the seed (#132), run on the story's own
    // workspace with a run file of its own: the accounts it acts as are the
    // ones the story's windows are signed in as.
    await phase("the seed builds its eleven cases in the story's workspace", async () => {
      const page = await use("preparer");
      const boardCounts = (total) =>
        waitFor(
          page,
          `the Preparer's board to count ${total} cases`,
          (wanted) =>
            new RegExp(`of ${wanted} cases`).test(document.querySelector(".staff-board .board-head")?.textContent ?? ""),
          total,
          ARRIVAL_MS,
        );
      await boardCounts(0);
      const before = (await readBoardTotals(page)).total;
      assert.equal(before, 0, "the Preparer's board counts cases before the seed");
      seedRunDir = await mkdtemp(path.join(os.tmpdir(), "vitally-story-seed-"));
      const result = await runSeed();
      assert.equal(result.casesCreated, 11);
      assert.equal(result.casesRemoved, 0);
      seeded = await seededCases(result);
      seededHelpId = result.assistanceId;
      // The seeded cases follow the workspace's version (migration 019).
      assert.equal(
        Number(
          (
            await one(fixture, "select intake_version from public.cases where id=$1", [
              seeded.preparation_ready.id,
            ])
          ).intake_version,
        ),
        2,
        "a version-2 workspace's seeded case is not on version 2",
      );
      // The board shows them with no reload: the Preparer's window counts
      // every seeded case and finds one by its Application ID.
      boardTotal = before + result.casesCreated;
      await boardCounts(boardTotal);
      await shoot(page, "staff-board-eight-cases");
      await fitsEveryWidth(page, "the work board");
      await boardIsCompact(page, "available");
      // A waiting tab is the board at its widest: a Phone column, and the
      // Everyone / Mine menu in the filter row.
      await showBoardTab(page, "preparation");
      assert.ok((await page.locator(".board-row .board-phone-cell").count()) > 0, "no case is waiting for preparation");
      await fitsEveryWidth(page, "the work board's Waiting for preparation tab");
      await boardIsCompact(page, "preparation");
      await showBoardTab(page, "available");
      await findOnBoard(page, seeded.preparation_ready.reference);
      evidence.story.seed = {
        casesCreated: result.casesCreated,
        boardTotal,
        stages: Object.fromEntries(Object.entries(seeded).map(([scenario, row]) => [scenario, row.stage])),
      };
    });

    await phase("a new application is submitted and reaches the staff board", async () => {
      // The Preparer's work board is the staff board here.
      await use("preparer");
      classReference = await startApplication(client);
      assert.match(classReference, REFERENCE_PATTERN);
      classCase = await caseByReference(fixture, classReference);
      assert.ok(classCase, "the generated reference names no case");
      assert.equal(classCase.owner_user_id, applicantA.userId);
      // A client's own draft is theirs alone: the staff board cannot see it yet.
      assert.equal((await readBoardTotals(staff)).total, boardTotal);
      assert.equal(
        Number(
          (await one(fixture, "select intake_version from public.cases where id=$1", [classCase.id]))
            .intake_version,
        ),
        2,
      );
      await fillIntakeV2ToSubmit(client, {
        atCheck: () => shoot(client, "intake-v2-review-check"),
      });
      await act(client, "SUBMIT", { badge: "Sent to PCDC" });
      // The same reference, on the other engine, with nothing copied by hand.
      await waitFor(
        staff,
        "the board to count the new application",
        (wanted) =>
          new RegExp(`of ${wanted} cases`).test(document.querySelector(".staff-board .board-head")?.textContent ?? ""),
        boardTotal + 1,
        ARRIVAL_MS,
      );
      await findOnBoard(staff, classReference);
      // Submitting numbered the case: the client sees the number on their
      // progress page, the staff row carries the same one, and the board finds
      // the case by that number typed without its "#".
      await waitFor(
        client,
        "the client number on the progress page",
        () =>
          [...document.querySelectorAll(".id-pill > div")].some(
            (part) =>
              part.querySelector("small")?.textContent.trim() === "CLIENT NUMBER" &&
              part.querySelector("strong")?.textContent.trim(),
          ),
        undefined,
        ARRIVAL_MS,
      );
      const clientNumber = (
        await client
          .locator(".id-pill > div")
          .filter({ has: client.locator("small", { hasText: "CLIENT NUMBER" }) })
          .locator("strong")
          .innerText()
      ).trim();
      assert.match(clientNumber, /^#\d{3,}$/);
      const classRow = rowFor(staff, classReference);
      assert.equal((await classRow.locator(".client-number").innerText()).trim(), clientNumber);
      // The row names the client and leaves the Application ID to the case page.
      const classAnswers = (await caseById(fixture, classCase.id)).answers;
      assert.equal(
        (await classRow.locator("button.board-reference").innerText()).trim(),
        `${classAnswers.tp_first_name} ${classAnswers.tp_last_name}`.trim(),
      );
      assert.equal((await classRow.innerText()).includes(classReference), false, "the row prints the Application ID");
      // It was only just sent, so it isn't on the Unclaimed tab yet: the search
      // shows its phone as a locked mask, with no number in the markup.
      const classMask = classRow.locator(".board-phone-cell .phone-mask");
      assert.deepEqual(
        await classMask.evaluateAll((masks) =>
          masks.map((mask) => ({
            locked: mask.classList.contains("is-locked"),
            id: mask.id || null,
            focusable: mask.hasAttribute("tabindex"),
          })),
        ),
        [{ locked: true, id: null, focusable: false }],
        "the phone of a case still in intake is not a locked mask",
      );
      const classRowHtml = await classRow.evaluate((row) => row.outerHTML);
      assert.doesNotMatch(classRowHtml, SAMPLE_PHONE, "a locked row carries the number");
      assert.doesNotMatch(classRowHtml, /215\D{0,3}555\D?\d{4}/, "a locked row carries a full number");
      // The Fill names English (preferred) and Mandarin (allow-multiple-service-languages):
      // the cell shows letters, with the full names on hover and for screen readers.
      const languages = classRow.locator(".language-letters");
      assert.deepEqual(
        {
          letters: (await languages.locator('[aria-hidden="true"]').innerText()).trim(),
          title: await languages.getAttribute("title"),
          labels: await languages.getAttribute("data-languages"),
        },
        { letters: "E, M", title: "English (preferred), Mandarin", labels: "English|Mandarin" },
      );
      // Clear the reference search first: it already shows exactly this one
      // row, so a number search that did nothing would otherwise pass.
      await clickAction(staff, "set-board-filter", { attributes: '[data-filter="search"]' });
      await waitFor(
        staff,
        "the board to leave its search results",
        () => Boolean(document.querySelector(".staff-board .board-head")) && !document.querySelector(".staff-board h2"),
        undefined,
        ARRIVAL_MS,
      );
      const digits = clientNumber.slice(1);
      await waitForQuiet(staff);
      await staff.locator("#field-board-search").fill(digits, { timeout: CLICK_MS });
      await staff.locator('#board-search-form button[type="submit"]').click({ timeout: CLICK_MS });
      await waitFor(
        staff,
        `only ${classReference} to be found by ${digits}`,
        ([wanted, typed]) => {
          const found = [...document.querySelectorAll("button.board-reference")];
          return (
            document.querySelector(".staff-board h2")?.textContent.trim() === "Search results" &&
            document.querySelector("#field-board-search")?.value === typed &&
            found.length === 1 &&
            found[0].dataset.reference === wanted
          );
        },
        [classReference, digits],
        ARRIVAL_MS,
      );
      // Back to the Application ID search the rest of the phase expects.
      await findOnBoard(staff, classReference);
      await waitFor(
        staff,
        `the board search to hold ${classReference} again`,
        (wanted) => document.querySelector("#field-board-search")?.value === wanted,
        classReference,
        ARRIVAL_MS,
      );
      evidence.story.clientNumber = clientNumber;
      assert.equal((await readBoardTotals(staff)).total, boardTotal + 1);
      evidence.story.reference = "matched REFERENCE_PATTERN and arrived on the board";
    });

    await phase(
      "a staff reload leaves the client window where it was",
      async () => {
        const before = await readClientPlace(client, applicantA.userId);
        assert.equal(before.stored.screen, "progress");
        assert.equal(before.stored.selectedCaseId, classCase.id);
        // The window remembers the sub-step the Submit was pressed on.
        assert.equal(before.stored.formSubstep, "review.submit");
        assert.ok(
          before.stored.openPanels.includes("confirmed"),
          `the ticked confirmation was not remembered: ${JSON.stringify(before.stored.openPanels)}`,
        );
        evidence.windowIsolation.clientBefore = before.stored;

        // The Preparer's window goes to the new case's History tab and
        // reloads: it comes back to the same case and tab, and the client
        // window does not move.
        await use("preparer", classReference);
        await waitForCaseWorkspace(staff, classReference);
        await openCaseTab(staff, "history");
        await staff.reload();
        await waitForCaseWorkspace(staff, classReference, ARRIVAL_MS);
        await watchAlerts(staff);
        const kept = await staff.evaluate(() => ({
          reference: document.querySelector("#case-reference")?.textContent.trim() ?? null,
          historyShown: document.getElementById("case-panel-history")?.hidden === false,
        }));
        const keptState = await readWindowState(staff, fixture.actor("preparer").userId);
        assert.deepEqual(
          { ...kept, selectedCaseId: keptState?.selectedCaseId, caseTab: keptState?.caseTab },
          { reference: classReference, historyShown: true, selectedCaseId: classCase.id, caseTab: "history" },
          "the staff window did not keep its own case and tab",
        );
        evidence.windowIsolation.staffReload = "the Preparer's window kept its own case and tab";
        // Back to Overview and the board, as the next phases expect it.
        await openCaseTab(staff, "overview");
        await openBoard(staff, WORK_BOARD_HEADING);

        const after = await readClientPlace(client, applicantA.userId);
        assert.deepEqual(after, before, "the staff window moved the client window");

        // …and the client window is not frozen: the next office step arrives.
        // The office opens it from its own queue — an intake row, and a case
        // at `received` is claimable by nobody, so this row's way in is the
        // only control on any office screen that reaches it. Opening its page
        // as an admin is what starts screening: the Site Coordinator's window.
        await use("siteCoordinator");
        await waitForText(staff, OFFICE_BOARD_HEADING, RENDER_MS);
        const arrived = rowFor(staff, classReference, { kind: "intake" });
        await arrived.waitFor({ state: "visible", timeout: RENDER_MS });
        assert.equal(
          await arrived.locator("[data-case-action]").count(),
          0,
          "the way in to a new application offers a workflow action of its own",
        );
        assert.equal(
          (await arrived.locator(".queue-needed").innerText()).trim(),
          "New application: open it to start screening.",
        );
        // The queue lists it; listing it opens nothing.
        assert.equal(
          (await caseById(fixture, classCase.id)).stage,
          "received",
          "the Follow-ups queue started screening before anyone opened the case",
        );
        await openCaseByReference(staff, classReference);
        // The Site Coordinator's open starts screening, quietly: the badge moves in this window
        // and the client's, and the client's history says what happened.
        await waitForBadge(staff, "Screening in progress");
        await waitForBadge(client, "Being reviewed");
        const screening = await caseById(fixture, classCase.id);
        assert.equal(screening.stage, "screening");
        assert.equal(await eventCount(fixture, classCase.id, "START_SCREENING"), 1);
        await waitForHistoryLine(client, "PCDC started reviewing your application. We may call you.");

        // The same case in a second admin window: it is already at screening,
        // so this open sends nothing, and nothing in it reports a problem.
        const adminContext = await staffEngine.browser.newContext({ viewport: DESKTOP, locale: "en-US" });
        fixture.watchSite(adminContext);
        try {
          const second = await openTab(adminContext, fixture.appOrigin);
          await loginTestUser({
            page: second.page,
            actor: fixture.actor("siteCoordinator"),
            fixture,
            heading: OFFICE_BOARD_HEADING,
          });
          await watchAlerts(second.page);
          await waitForText(second.page, OFFICE_BOARD_HEADING, RENDER_MS);
          await openCaseByReference(second.page, classReference);
          await waitForBadge(second.page, "Screening in progress");
          await second.page
            .locator("#field-intake-phone")
            .waitFor({ state: "visible", timeout: RENDER_MS });
          await waitForQuiet(second.page);
          assert.equal(
            await second.page.locator(".problem-banner").count(),
            0,
            "the second admin window shows a problem banner",
          );
          assert.equal(
            await second.page.locator("#dialog-error").count(),
            0,
            "the second admin window shows a dialog error",
          );
          const secondSaid = (await readAlerts(second.page)) ?? [];
          assert.deepEqual(
            secondSaid.filter((line) => REFUSAL_NOTICE.test(line)),
            [],
            `the second admin window was refused: ${JSON.stringify(secondSaid)}`,
          );
          assert.equal(
            await eventCount(fixture, classCase.id, "START_SCREENING"),
            1,
            "the second admin window started screening again",
          );
          assert.equal((await caseById(fixture, classCase.id)).revision, screening.revision);
          assertConsoleQuiet(second, { name: "second admin window" });
          evidence.windowIsolation.secondAdminWindow =
            "opened the case at screening with no banner, no dialog error and no second start";
        } finally {
          await adminContext.close();
        }

        await waitForQuiet(staff);
        await tickScreeningChecks(staff);
        await actForm(staff, "VERIFY_INTAKE", {}, {
          detail: { label: "Intake checks", value: "Recorded" },
        });
        await waitForBadge(client, "Waiting for a volunteer");
        const settled = await readClientPlace(client, applicantA.userId);
        assert.deepEqual(
          settled.stored,
          before.stored,
          "a shared update moved the client window",
        );
        evidence.windowIsolation.sharedUpdate =
          "the intake stage arrived in the client window with its navigation untouched";
      },
    );

    await phase("the Preparer claims preparation and requests the sample mileage record", async () => {
      await use("preparer", classReference);
      // The milestones are the preparer's: they show once the case is claimed.
      await waitForHeading(staff, "Case details");
      assert.equal(
        await staff.locator("#case-panel-overview").getByText("Preparation milestones").count(),
        0,
        "an unclaimed case shows the preparation milestones",
      );

      // ---- The version-2 answers, before the claim (D5) ----------------
      // Every tab is in the page and the others are hidden, so the phone
      // check reads the whole of #app, hidden tabs included.
      const appText = () => staff.evaluate(() => document.querySelector("#app")?.textContent ?? "");
      await openCaseTab(staff, "intake");
      const answersRead = await staff.evaluate(() => {
        const panel = document.querySelector("#case-panel-intake .answers-v2");
        return {
          title: panel?.querySelector("#answers-title")?.textContent.trim() ?? null,
          steps: [...(panel?.querySelectorAll(".answers-step > h3 .answers-title") ?? [])].map((h) => h.textContent.trim()),
          open: panel?.querySelectorAll('[data-action="toggle-answers"][aria-expanded="true"]').length ?? null,
          parts: [...(panel?.querySelectorAll(".answers-sub > h4") ?? [])].map((h) => h.textContent.trim()),
          wording: panel?.querySelector(".wording-used")?.textContent.trim() ?? null,
          contact: document.querySelector("#case-panel-intake .contact-card")?.textContent ?? "",
        };
      });
      assert.equal(answersRead.title, "What the client told us");
      assert.ok(answersRead.steps.includes("About you"), `no step heading: ${JSON.stringify(answersRead.steps)}`);
      assert.ok(
        answersRead.parts.includes("Mailing address"),
        `no sub-step heading: ${JSON.stringify(answersRead.parts)}`,
      );
      assert.equal(answersRead.open, 0, "a section of the answers starts open");
      assert.equal(answersRead.wording, "Wording used: Standard");
      // An opened section stays open while another tab is read.
      await openAnswers(staff, "about");
      await staff.locator("#answers-about").getByRole("heading", { name: "Mailing address", exact: true }).waitFor({ timeout: RENDER_MS });
      await openCaseTab(staff, "history");
      await openCaseTab(staff, "intake");
      assert.equal(await staff.locator("#answers-about").isVisible(), true, "the open section folded across the tabs");
      assert.ok(answersRead.contact.includes(CONTACT_NOT_SHOWN), "the D5 sentence is missing");
      assert.doesNotMatch(await appText(), SAMPLE_PHONE, "a phone reached a volunteer who has not claimed the case");
      const locked = await staff.evaluate(() =>
        [...document.querySelectorAll("#case-panel-intake .phone-mask")].map((mask) => ({
          locked: mask.classList.contains("is-locked"),
          title: mask.getAttribute("title"),
          focusable: mask.hasAttribute("tabindex"),
          where: mask.closest(".contact-card") ? "card" : mask.closest(".answers-v2") ? "answers" : "other",
        })),
      );
      assert.ok(locked.some((mask) => mask.where === "card"), "no masked phone in the contact card");
      assert.ok(locked.some((mask) => mask.where === "answers"), "no masked phone in the answers");
      for (const mask of locked) {
        assert.ok(mask.locked, "an unlocked mask before the claim");
        assert.equal(mask.title, "Claim this case to see the full number");
        assert.equal(mask.focusable, false);
      }
      const markup = await staff.evaluate(() => document.querySelector("#app")?.innerHTML ?? "");
      assert.doesNotMatch(markup, SAMPLE_PHONE, "a phone reached the markup of a volunteer who has not claimed the case");
      assert.doesNotMatch(markup, /2155550\d\d\d/, "a stored phone reached the markup");
      assert.equal(
        await staff.locator('[data-action="view-draft"]').count(),
        0,
        "the draft 13614-C, which prints the phones, was offered before the claim",
      );
      await shootWithoutSidebar(staff, "staff-contact-hidden");

      await act(staff, "CLAIM_PREPARATION", {
        detail: { label: "Preparer", value: "You" },
      });
      await waitFor(
        staff,
        "the milestones on the claimed case",
        () => [...document.querySelectorAll("#case-panel-overview h3")].some((h) => h.textContent.trim() === "Preparation milestones"),
        undefined,
        RENDER_MS,
      );
      await waitForBadge(client, "Being prepared");
      await openCaseTab(staff, "overview");
      await fitsEveryWidth(staff, "the volunteer's case page");

      // ---- After the claim: the phone, the best time, the draft --------
      await openCaseTab(staff, "intake");
      const contactRow = (label) =>
        staff.evaluate(
          (wanted) =>
            [...document.querySelectorAll("#case-panel-intake .contact-card .detail-row")]
              .find((row) => row.querySelector("span")?.textContent.trim() === wanted)
              ?.querySelector("strong")
              ?.textContent.trim() ?? null,
          label,
        );
      await waitFor(
        staff,
        "the phone in the contact card",
        (pattern) => new RegExp(pattern).test(document.querySelector("#case-panel-intake .contact-card")?.textContent ?? ""),
        SAMPLE_PHONE.source,
        ARRIVAL_MS,
      );
      assert.match(await contactRow("Phone"), SAMPLE_PHONE);
      assert.equal(await contactRow("Best time to reach"), "Weekday evenings");
      // The masked phone (D5, DESIGN.md §8): hidden until hover or focus, kept
      // while focused after a click, hidden again when focus leaves.
      const mask = staff.locator("#contact-phone");
      const fullShown = () =>
        staff.evaluate(() => {
          const full = document.querySelector("#contact-phone .phone-full");
          const dots = document.querySelector("#contact-phone .phone-dots");
          return { full: (full?.getBoundingClientRect().width ?? 0) > 4, dots: (dots?.getBoundingClientRect().width ?? 0) > 4 };
        });
      const pointerAway = () => staff.mouse.move(1, 1);
      await pointerAway();
      assert.deepEqual(await fullShown(), { full: false, dots: true }, "the number shows before anyone asks");
      await mask.hover({ timeout: CLICK_MS });
      assert.deepEqual(await fullShown(), { full: true, dots: false }, "hover did not reveal the number");
      await pointerAway();
      assert.deepEqual(await fullShown(), { full: false, dots: true }, "the number stayed after the pointer left");
      await mask.focus();
      assert.deepEqual(await fullShown(), { full: true, dots: false }, "keyboard focus did not reveal the number");
      await staff.keyboard.press("Tab");
      assert.deepEqual(await fullShown(), { full: false, dots: true }, "the number stayed after focus left");
      await mask.click({ timeout: CLICK_MS });
      await pointerAway();
      assert.deepEqual(await fullShown(), { full: true, dots: false }, "a click did not keep the number shown");
      assert.notEqual(
        await staff.evaluate(() => getComputedStyle(document.querySelector("#contact-phone")).outlineStyle),
        "none",
        "a number held open by a click shows no focus outline",
      );
      await staff.keyboard.press("Tab");
      await pointerAway();
      assert.deepEqual(await fullShown(), { full: false, dots: true }, "the number stayed after the click's focus left");
      assert.deepEqual(
        await staff.evaluate(() =>
          [...document.querySelectorAll('#case-panel-intake [data-action="view-draft"]')].map(
            (button) => `${button.dataset.draft ?? "13614-C"} ${button.dataset.form}`,
          ),
        ),
        // The draft 13614-C in three languages, then the draft Form 14446 in
        // PCDC's two (add-form-14446-consent).
        ["13614-C en", "13614-C zh-s", "13614-C zh-t", "14446 en", "14446 zh-t"],
      );
      // The draft opens as a PDF in its own tab. Chrome only, as in the
      // version-2 phase: Firefox may download a blob PDF instead of opening
      // it, which leaves nothing to read. Here the page is the staff window.
      let staffDraft = `not run: the staff engine is ${roles.staff}, which may download the PDF instead of opening it`;
      if (roles.staff === "chrome") {
        const fonts = watchFonts(staff);
        await waitForQuiet(staff);
        const pressed = fonts.mark();
        const opened = staff.waitForEvent("popup", { timeout: CLICK_MS });
        await staff
          .locator('#case-panel-intake [data-action="view-draft"]:not([data-draft])[data-form="en"]')
          .click({ timeout: CLICK_MS });
        const popup = await opened;
        await popup.waitForURL(/^blob:/, { timeout: ARRIVAL_MS });
        staffDraft = await popup.evaluate(async () => {
          const bytes = new Uint8Array(await (await fetch(location.href)).arrayBuffer());
          return { head: String.fromCharCode(...bytes.slice(0, 5)), size: bytes.length };
        });
        await popup.close();
        assert.equal(staffDraft.head, "%PDF-");
        assert.ok(staffDraft.size > 100 * 1024, `the staff draft is only ${staffDraft.size} bytes`);
        // The sample's answers are in Latin letters: no font is fetched for the
        // draft, and none ahead of it either.
        assert.deepEqual(fonts.since(pressed), {}, "the staff draft fetched a font");
      }
      evidence.story.staffDraft = staffDraft;

      // ---- The 13614-C shaded section: download, fill elsewhere, upload --
      // (change add-preparer-13614c-fields, design D8). The copy is filled
      // here with npm pdf-lib, as another PDF program would, and uploaded
      // from a buffer: nothing reaches the server but the values.
      const shadedTools = staff.locator("#case-panel-intake .shaded-panel");
      await waitForQuiet(staff);
      const downloaded = staff.waitForEvent("download", { timeout: ARRIVAL_MS });
      await shadedTools.locator('[data-action="download-shaded-copy"]').click({ timeout: CLICK_MS });
      const download = await downloaded;
      const copy = await PDFDocument.load(await readFile(await download.path()));
      assert.ok(
        String(copy.getKeywords() ?? "").split(/\s+/).includes(`case:${classCase.reference}`),
        "the editing copy does not carry the case's reference",
      );
      const copyForm = copy.getForm();
      assert.equal(copyForm.getFields().length, 106, "the editing copy does not keep exactly the 106 shaded fields");
      copyForm.getCheckBox("form1[0].page2[0].incomeIncluded[0].formW2s[0]").check();
      copyForm.getTextField("form1[0].page2[0].incomeIncluded[0].formW2sNumber[0]").setText("2");
      const filledCopy = Buffer.from(await copy.save());
      // First, a file that is not a PDF: refused in place, nothing saved.
      await waitForQuiet(staff);
      await shadedTools
        .locator('input[type="file"][data-action="upload-shaded-copy"]')
        .setInputFiles({ name: "notes.pdf", mimeType: "application/pdf", buffer: Buffer.from("not a pdf") });
      await waitFor(
        staff,
        "the not-a-PDF refusal beside the upload control",
        () =>
          document.querySelector("#case-panel-intake .shaded-panel #shaded-upload-error")?.textContent.includes(
            "This file isn't a PDF the editor can read.",
          ) ?? false,
        undefined,
        ARRIVAL_MS,
      );
      assert.equal(
        await staff.evaluate(
          () =>
            document.querySelectorAll('[role="alert"]').length === 1 &&
            !document.querySelector(".problem-banner") &&
            !(document.querySelector("#toast")?.textContent ?? "").includes("PDF"),
        ),
        true,
        "the upload refusal was said somewhere else too",
      );
      assert.equal(
        (await fixture.database.sql("select 1 from public.preparer_shaded_fields where case_id=$1", [classCase.id])).rows.length,
        0,
        "a refused upload saved something",
      );
      await shadedTools.locator('[data-action="dismiss-error"]').click({ timeout: CLICK_MS });
      await waitForQuiet(staff);
      await shadedTools
        .locator('input[type="file"][data-action="upload-shaded-copy"]')
        .setInputFiles({ name: "13614-C-filled.pdf", mimeType: "application/pdf", buffer: filledCopy });
      await waitFor(
        staff,
        "the review of what was read from the copy",
        () =>
          document.querySelector("#case-panel-intake .shaded-review h3")?.textContent.trim() ===
          "Check what was read from this copy",
        undefined,
        ARRIVAL_MS,
      );
      const reviewText = await staff.evaluate(() => {
        const box = document.querySelector("#case-panel-intake .shaded-review");
        return {
          count: box?.querySelector("p")?.textContent.trim(),
          rows: [...(box?.querySelectorAll("li") ?? [])].map((li) => li.textContent.replace(/\s+/g, " ").trim()),
        };
      });
      assert.equal(reviewText.count, "2 filled fields:", "the review does not count the two filled fields");
      assert.deepEqual(reviewText.rows, ["W-2s: ticked", "W-2s #: 2"], "the review rows do not match what the copy holds");
      assert.equal(
        (await fixture.database.sql("select 1 from public.preparer_shaded_fields where case_id=$1", [classCase.id])).rows.length,
        0,
        "the upload saved before the preparer confirmed",
      );
      assert.ok(
        ((await shadedTools.locator(".shaded-download-note").textContent()) ?? "").includes("not macOS Preview"),
        "the Preview hint is not beside the Download button",
      );
      await staff.locator('#case-panel-intake [data-action="confirm-shaded-review"]').click({ timeout: CLICK_MS });
      await waitFor(
        staff,
        "Saved beside the upload control",
        () => document.querySelector("#case-panel-intake #shaded-status")?.textContent.trim() === "Saved",
        undefined,
        ARRIVAL_MS,
      );
      assert.equal(
        await staff.evaluate(() => document.activeElement?.id),
        "shaded-upload",
        "focus did not return to the upload control after Save these values",
      );
      const shadedRow = (
        await fixture.database.sql("select fields,version from public.preparer_shaded_fields where case_id=$1", [classCase.id])
      ).rows;
      assert.deepEqual(
        shadedRow.map((row) => ({ fields: row.fields, version: Number(row.version) })),
        [{ fields: { incomeW2s: true, incomeW2sCount: 2 }, version: 1 }],
      );
      await openCaseTab(staff, "history");
      await waitFor(
        staff,
        "the shaded save in the internal history",
        (wanted) =>
          document.querySelector('#case-panel-history [data-role="internal-history"]')?.textContent.includes(wanted) ??
          false,
        `${ROLE_NAMES.preparer} saved the shaded section · W-2s, W-2s #.`,
        ARRIVAL_MS,
      );
      assert.doesNotMatch(
        (await staff.locator('#case-panel-history [data-role="client-history"]').textContent()) ?? "",
        /shaded/i,
        "the client's history names the shaded section",
      );
      await openCaseTab(staff, "intake");
      // The English draft prints the saved count on page 2 and the new stamp.
      let shadedDraft = `not run: the staff engine is ${roles.staff}, which may download the PDF instead of opening it`;
      // Page 1's "Yes" strings before the editor's save, to count the new one.
      let shadedYesBefore = null;
      if (roles.staff === "chrome") {
        await waitForQuiet(staff);
        const opened = staff.waitForEvent("popup", { timeout: CLICK_MS });
        await staff
          .locator('#case-panel-intake [data-action="view-draft"]:not([data-draft])[data-form="en"]')
          .click({ timeout: CLICK_MS });
        const popup = await opened;
        const bytes = await draftBytes(popup);
        await popup.close();
        const page2 = await draftPageText(bytes, 1);
        const page1 = await draftPageText(bytes, 0);
        assert.ok(page2.strings.includes("2"), `page 2 of the English draft does not print 2: ${JSON.stringify(page2.strings)}`);
        assert.ok(
          page1.strings.some((text) => text.includes("online answers and preparer entries")),
          `the English draft's stamp does not name the preparer entries: ${JSON.stringify(page1.strings)}`,
        );
        shadedDraft = "page 2 prints 2; the stamp names the preparer entries";
        shadedYesBefore = page1.strings.filter((text) => text === "Yes").length;
      }
      evidence.story.shadedSection = { saved: "Saved", draft: shadedDraft };

      // ---- The 13614-C shaded section: the editor (design D7) ----------
      // The same copy in the pdf.js layer beside #app: only the shaded
      // fields are fields, Save keeps it open, and Escape with an unsaved
      // change asks first. Selectors are the spike's (tasks 1.3).
      const ROW1_CHILD = "form1[0].page1[0].namesOf[0].Row1[0].qualifyingChildDependent[0]";
      const W2S = "form1[0].page2[0].incomeIncluded[0].formW2s[0]";
      const W2S_COUNT = "form1[0].page2[0].incomeIncluded[0].formW2sNumber[0]";
      const INCOME_NOTES = "form1[0].page2[0].IncomeIncludedComment[0].IncomeIncludedComments[0]";
      const EDITOR_NOTE = "Fictional note: the second W-2 is from a summer job.";
      const editorField = (name) => staff.locator(`.shaded-editor [name="${name}"]`);
      const editorButton = (which) => staff.locator(`.shaded-editor [data-editor="${which}"]`);
      await waitForQuiet(staff);
      await shadedTools.locator('[data-action="open-shaded-editor"]').click({ timeout: CLICK_MS });
      // The pages are drawn one after another: wait for all of them.
      await staff.locator('.shaded-editor[data-ready="true"]').waitFor({ timeout: ARRIVAL_MS });
      assert.equal(
        await staff.evaluate(
          () =>
            document.querySelector("#app").inert &&
            document.querySelector('body > .shaded-editor[role="dialog"][aria-modal="true"]') !== null,
        ),
        true,
        "the editor is a modal layer beside an inert #app",
      );
      assert.equal(
        await staff.locator(".shaded-editor .annotationLayer :is(input, textarea, select)").count(),
        106,
        "the editor offers other fields than the 106 shaded ones",
      );
      assert.equal(await editorButton("save").isDisabled(), true, "Save is offered before any change");
      // The saved section is what the editor opens on.
      assert.equal(await editorField(W2S).isChecked(), true);
      assert.equal(await editorField(W2S_COUNT).inputValue(), "2");
      await editorField(ROW1_CHILD).fill("Yes");
      await editorField(W2S).check();
      await editorField(W2S_COUNT).fill("2");
      await editorField(INCOME_NOTES).fill(EDITOR_NOTE);
      await editorField(INCOME_NOTES).press("Escape");
      await waitFor(
        staff,
        "the editor asks before Escape discards a change",
        () => document.querySelector(".shaded-editor-confirm:not([hidden])")?.textContent.includes("Discard your changes?") ?? false,
        undefined,
        ARRIVAL_MS,
      );
      await editorButton("keep").click({ timeout: CLICK_MS });
      assert.equal(await editorField(ROW1_CHILD).inputValue(), "Yes", "keeping the edits lost one");
      await editorButton("save").click({ timeout: CLICK_MS });
      await waitFor(
        staff,
        "Saved in the editor",
        () => document.querySelector(".shaded-editor #shaded-editor-status")?.textContent.trim() === "Saved",
        undefined,
        ARRIVAL_MS,
      );
      assert.equal(await staff.locator(".shaded-editor").count(), 1, "the editor closed on Save");
      assert.equal(await editorButton("save").isDisabled(), true, "Save is offered again before a new change");
      assert.deepEqual(
        (
          await fixture.database.sql("select fields,version from public.preparer_shaded_fields where case_id=$1", [classCase.id])
        ).rows.map((row) => ({ fields: row.fields, version: Number(row.version) })),
        [
          {
            fields: { household1QualifyingChild: "yes", incomeW2s: true, incomeW2sCount: 2, incomeNotes: EDITOR_NOTE },
            version: 2,
          },
        ],
      );
      // Nothing unsaved: Close closes, and the keyboard is back on the button.
      await editorButton("close").click({ timeout: CLICK_MS });
      await waitFor(
        staff,
        "the editor closed, with the keyboard on Fill the shaded section",
        () =>
          !document.querySelector(".shaded-editor") &&
          !document.querySelector("#app").inert &&
          document.activeElement?.dataset?.action === "open-shaded-editor",
        undefined,
        ARRIVAL_MS,
      );
      await openCaseTab(staff, "history");
      await waitFor(
        staff,
        "the editor's save in the internal history",
        (wanted) =>
          document.querySelector('#case-panel-history [data-role="internal-history"]')?.textContent.includes(wanted) ??
          false,
        `${ROLE_NAMES.preparer} saved the shaded section · Row 1: Qualifying child or dependent, Income notes.`,
        ARRIVAL_MS,
      );
      await openCaseTab(staff, "intake");
      // The English draft prints the editor's values and the preparer-entries stamp.
      let editorDraft = `not run: the staff engine is ${roles.staff}, which may download the PDF instead of opening it`;
      if (roles.staff === "chrome") {
        await waitForQuiet(staff);
        const opened = staff.waitForEvent("popup", { timeout: CLICK_MS });
        await staff
          .locator('#case-panel-intake [data-action="view-draft"]:not([data-draft])[data-form="en"]')
          .click({ timeout: CLICK_MS });
        const popup = await opened;
        const bytes = await draftBytes(popup);
        await popup.close();
        const page1 = await draftPageText(bytes, 0);
        const page2 = await draftPageText(bytes, 1);
        assert.equal(
          page1.strings.filter((text) => text === "Yes").length,
          shadedYesBefore + 1,
          `page 1 of the English draft does not print row 1's Yes: ${JSON.stringify(page1.strings)}`,
        );
        assert.ok(page2.strings.includes("2"), `page 2 of the English draft does not print 2: ${JSON.stringify(page2.strings)}`);
        assert.ok(
          page2.strings.some((text) => text.includes("Fictional note:")),
          `page 2 of the English draft does not print the note: ${JSON.stringify(page2.strings)}`,
        );
        assert.ok(
          page1.strings.some((text) => text.includes("online answers and preparer entries")),
          `the English draft's stamp does not name the preparer entries: ${JSON.stringify(page1.strings)}`,
        );
        editorDraft = "page 1 prints Yes; page 2 prints 2 and the note; the stamp names the preparer entries";
      }
      evidence.story.shadedEditor = { saved: "Saved", escape: "Discard your changes?", draft: editorDraft };

      // Materials: two boxes, one save.
      const materials = staff.locator("#case-panel-intake #materials-form");
      await waitForQuiet(staff);
      await materials.getByLabel("Photo ID", { exact: true }).check({ timeout: CLICK_MS });
      await materials.getByLabel("W-2", { exact: true }).check({ timeout: CLICK_MS });
      await waitForQuiet(staff);
      await materials.locator('button[data-case-action="RECORD_MATERIALS"]').click({ timeout: CLICK_MS });
      await waitFor(
        staff,
        "both materials recorded by the Preparer",
        (name) =>
          [...document.querySelectorAll("#case-panel-intake #materials-form .material-recorded")].filter((note) =>
            note.textContent.includes(`Recorded by ${name}`),
          ).length === 2,
        ROLE_NAMES.preparer,
        ARRIVAL_MS,
      );
      assert.deepEqual(
        (
          await fixture.database.sql(
            "select item from public.case_materials where case_id=$1 order by item",
            [classCase.id],
          )
        ).rows.map((row) => row.item),
        ["photo_id", "w2"],
      );

      // The best time: Weekends added, saved, and shown.
      await clickAction(staff, "toggle-edit-contact");
      await staff.locator("#contact-form").waitFor({ state: "visible", timeout: RENDER_MS });
      await waitForQuiet(staff);
      await staff.locator("#field-contact-weekend").check({ timeout: CLICK_MS });
      // A tick not yet saved survives a redraw from elsewhere (a no-change
      // update on this case), as typed text does.
      await rebuiltBy(
        staff,
        () => fixture.database.sql("update public.cases set revision=revision where id=$1", [classCase.id]),
        "a no-change update on the class case",
      );
      assert.equal(
        await staff.locator("#field-contact-weekend").isChecked(),
        true,
        "a redraw from elsewhere took the unsaved Weekends tick",
      );
      await staff
        .locator('#contact-form button[data-case-action="UPDATE_CONTACT"]')
        .click({ timeout: CLICK_MS });
      await waitFor(
        staff,
        "the contact card to show Weekends",
        () =>
          [...document.querySelectorAll("#case-panel-intake .contact-card .detail-row")].some(
            (row) =>
              row.querySelector("span")?.textContent.trim() === "Best time to reach" &&
              /Weekends/.test(row.querySelector("strong")?.textContent ?? ""),
          ),
        undefined,
        ARRIVAL_MS,
      );
      assert.deepEqual(
        (await one(fixture, "select best_contact_time from public.case_contacts where case_id=$1", [classCase.id]))
          .best_contact_time,
        ["weekday_evening", "weekend"],
      );
      await shootWithoutSidebar(staff, "staff-answers-v2");

      // The best time's Note is drawn with what is saved, so an edit to it
      // (not yet saved) is kept over what a redraw from elsewhere draws.
      const savedNote = async () =>
        (await one(fixture, "select best_contact_note from public.case_contacts where case_id=$1", [classCase.id]))
          .best_contact_note;
      const firstNote = await savedNote();
      assert.ok(firstNote, "the class case has no saved Note to edit");
      const noteBox = staff.locator("#field-contact-bestContactNote");
      await clickAction(staff, "toggle-edit-contact");
      await staff.locator("#contact-form").waitFor({ state: "visible", timeout: RENDER_MS });
      assert.equal(await noteBox.inputValue(), firstNote);
      await noteBox.fill(EDITED_BEST_TIME_NOTE);
      await rebuiltBy(
        staff,
        () => fixture.database.sql("update public.cases set revision=revision where id=$1", [classCase.id]),
        "a no-change update on the class case",
      );
      assert.equal(
        await noteBox.inputValue(),
        EDITED_BEST_TIME_NOTE,
        "a redraw from elsewhere put the saved Note back over the unsaved edit",
      );
      await staff
        .locator('#contact-form button[data-case-action="UPDATE_CONTACT"]')
        .click({ timeout: CLICK_MS });
      await waitFor(
        staff,
        "the contact card to show the edited Note",
        (wanted) =>
          [...document.querySelectorAll("#case-panel-intake .contact-card .detail-row")].some(
            (row) =>
              row.querySelector("span")?.textContent.trim() === "Note" &&
              row.querySelector("strong")?.textContent.trim() === wanted,
          ),
        EDITED_BEST_TIME_NOTE,
        ARRIVAL_MS,
      );
      assert.equal(await savedNote(), EDITED_BEST_TIME_NOTE);
      // Cancel puts the whole form away, typed text included: opened again,
      // it shows what is saved.
      await clickAction(staff, "toggle-edit-contact");
      await staff.locator("#contact-form").waitFor({ state: "visible", timeout: RENDER_MS });
      await noteBox.fill("A fictional note nobody saves.");
      await waitForQuiet(staff);
      await staff.locator('#contact-form [data-action="toggle-edit-contact"]').click({ timeout: CLICK_MS });
      await staff.locator("#contact-form").waitFor({ state: "detached", timeout: RENDER_MS });
      await clickAction(staff, "toggle-edit-contact");
      await staff.locator("#contact-form").waitFor({ state: "visible", timeout: RENDER_MS });
      assert.equal(await noteBox.inputValue(), EDITED_BEST_TIME_NOTE, "Cancel kept the unsaved Note");
      await clickAction(staff, "toggle-edit-contact");
      await staff.locator("#contact-form").waitFor({ state: "detached", timeout: RENDER_MS });

      // A realtime update while the number is revealed by focus keeps it
      // revealed: the redraw puts focus back on the mask by its id.
      const REDRAW_NOTE = "Fictional note: written to check a redraw.";
      const setNote = (note) =>
        one(fixture, "update public.case_contacts set best_contact_note=$2 where case_id=$1 returning case_id", [
          classCase.id,
          note,
        ]);
      await pointerAway();
      await staff.locator("#contact-phone").focus();
      await setNote(REDRAW_NOTE);
      await waitForText(staff, REDRAW_NOTE);
      assert.equal(
        await staff.evaluate(() => document.activeElement?.id ?? null),
        "contact-phone",
        "the realtime redraw took focus off the mask",
      );
      assert.deepEqual(await fullShown(), { full: true, dots: false }, "the realtime redraw hid the revealed number");
      await setNote(EDITED_BEST_TIME_NOTE);
      await waitForText(staff, EDITED_BEST_TIME_NOTE);
      await staff.keyboard.press("Tab");

      await actForm(
        staff,
        "REQUEST_DOCUMENT",
        {
          "Short title": REQUEST_TITLE,
          "What the client should send": REQUEST_MESSAGE,
        },
        { badge: "Waiting for the client" },
      );
      await waitForText(client, "ACTION NEEDED");
      await waitForText(client, REQUEST_TITLE, RENDER_MS);
      await shoot(client, "progress-action-needed");
      await shoot(staff, "staff-case-preparing");

      // ---- The office works the client's document checklist ------------
      // The cards come from the answers the client sent, through the same
      // rules the page uses: the example's child is the household's one
      // member, whose SSN card is Maybe needed until somebody moves it.
      const sent = (await caseById(fixture, classCase.id)).answers;
      const childSsn = `ssn.hh.${sent.hh?.[0]?.member_id}`;
      const cards = cardsFor(sent);
      assert.equal(cards.find((card) => card.slotId === childSsn)?.group, "maybe", `${childSsn} is not Maybe needed`);
      assert.ok(cards.some((card) => card.slotId === "photo_id.tp"), "the photo ID card is missing");
      const rowOf = (slot) => `#case-panel-documents #doc-${slot.replace(/\./g, "-")}`;
      const groupOf = (slot) =>
        staff.evaluate((selector) => document.querySelector(`${selector} .doc-mark`)?.textContent.trim() ?? null, rowOf(slot));
      await use("siteCoordinator", classReference);
      await waitForCaseWorkspace(staff, classReference);
      await openCaseTab(staff, "documents");
      await staff
        .locator("#case-panel-documents section.doc-checklist")
        .waitFor({ state: "visible", timeout: RENDER_MS });
      assert.equal(await groupOf(childSsn), "Maybe needed");
      const moveCard = async (slot, group, word) => {
        await chooseStatusAction(staff, slot, `[data-action="move-card"][data-slot="${slot}"][data-group="${group}"]`);
        await waitFor(
          staff,
          `the ${slot} card to read ${word}`,
          ([selector, wanted]) => document.querySelector(`${selector} .doc-mark`)?.textContent.trim() === wanted,
          [rowOf(slot), word],
          ARRIVAL_MS,
        );
      };
      await moveCard(childSsn, "needed", "Moved up by the office");
      assert.equal((await cardRow(fixture, classCase.id, childSsn))?.group_override, "needed");
      // Every mark but the next step is in the row's status menu, whose button
      // says the status. Its keyboard comes back to it.
      await chooseStatusAction(staff, "photo_id.tp", '[data-action="mark-card"][data-slot="photo_id.tp"][data-status="none"]');
      await waitFor(
        staff,
        "the photo ID card to read Don't have, with the keyboard on it",
        (selector) =>
          document.querySelector(selector)?.textContent.trim() === "Don't have" &&
          document.activeElement === document.querySelector(selector),
        "#menu-doc-photo_id-tp",
        ARRIVAL_MS,
      );
      assert.equal((await cardRow(fixture, classCase.id, "photo_id.tp"))?.status, "none");
      await shootWithoutSidebar(staff, "staff-doc-checklist");
      // "Move to Maybe needed" undoes the office's move, and nothing else.
      await moveCard(childSsn, "maybe", "Maybe needed");
      assert.equal((await cardRow(fixture, classCase.id, childSsn))?.group_override, null);
      evidence.story.staffChecklist = { moved: childSsn, dontHave: "photo_id.tp" };
      await use("preparer", classReference);
      await waitForCaseWorkspace(staff, classReference);
    });

    await phase("the Preparer asks the office to contact the client", async () => {
      await actForm(
        staff,
        "ESCALATE_CONTACT",
        { "Why the office should call the client": ESCALATION_REASON },
        { text: "The office is already contacting the client about this request." },
      );
      assert.equal(
        await caseActionCount(staff, "ESCALATE_CONTACT"),
        0,
        "a second escalation is offered while one is open",
      );
    });

    await phase("the Site Coordinator logs a contact on the task and resolves it; the Preparer stays the preparer", async () => {
      await use("siteCoordinator");
      // The contact goes through the queue's Log contact drawer; the resolution
      // below goes through the case page's Follow-up tab, so both stay covered.
      await openBoard(staff, OFFICE_BOARD_HEADING);
      const callRow = rowFor(staff, classReference, { kind: "call" }).first();
      await callRow.waitFor({ state: "visible", timeout: RENDER_MS });
      await waitForQuiet(staff);
      assert.equal(
        (await callRow.locator('[data-action="open-log-call"]').innerText()).trim(),
        "Log contact",
        "the queue row's button is not named Log contact",
      );
      await callRow.locator('[data-action="open-log-call"]').click({ timeout: CLICK_MS });
      const drawer = staff.locator(".modal.office-drawer");
      await drawer.waitFor({ state: "visible", timeout: ARRIVAL_MS });
      // The task's own Log contact form: the one shared form, linked to the task.
      const contactForm = drawer.locator("form.contact-form[data-followup-id]").first();
      await contactForm.waitFor({ state: "visible", timeout: RENDER_MS });
      const taskId = await contactForm.getAttribute("data-followup-id");
      const taskScope = `contact-task-${taskId}`;

      // Half a note, and a change from elsewhere that rebuilds the page but not
      // the drawer: the keyboard, the text and the caret all have to survive.
      await waitForQuiet(staff);
      const noteField = await fieldByLabel(contactForm, "Note", "Log contact");
      await noteField.click({ timeout: CLICK_MS });
      await noteField.pressSequentially("Reached the client", { timeout: CLICK_MS });
      const typed = await noteField.evaluate((field) => {
        field.setSelectionRange(7, 7);
        window.__drawerBeforeChange = document.querySelector(".modal.office-drawer");
        return { id: field.id, value: field.value, caret: field.selectionStart };
      });
      // A no-op update on a seeded case: the staff window re-reads its list and
      // re-renders, exactly as it does for another window's work, and nothing
      // the drawer shows has moved.
      await fixture.database.sql("update public.cases set revision=revision where id=$1", [
        seeded.admin_followup.id,
      ]);
      await waitFor(
        staff,
        "a re-render from the other change to rebuild the drawer",
        () => {
          const now = document.querySelector(".modal.office-drawer");
          return Boolean(now) && now !== window.__drawerBeforeChange;
        },
        undefined,
        ARRIVAL_MS,
      );
      await waitForQuiet(staff);
      const kept = await staff.evaluate(() => {
        const field = document.activeElement;
        return {
          id: field?.id ?? null,
          value: field?.value ?? null,
          caret: field?.selectionStart ?? null,
          inDrawer: Boolean(field?.closest?.(".modal.office-drawer")),
        };
      });
      assert.deepEqual(
        kept,
        { ...typed, inDrawer: true },
        "a re-render took the half-typed note, its caret or the keyboard",
      );
      evidence.regressions.drawerCaret = { typed, kept };

      // Phone (already chosen), No answer, to request documents, with the
      // client, and the note.
      const attempt = record(
        "Log contact (office task)",
        await pressUntilEffect(staff, {
          press: async () => {
            await waitForQuiet(staff);
            await chooseContact(contactForm, taskScope, "outcomeVoice", "no_answer");
            await chooseContact(contactForm, taskScope, "purpose", "request_documents");
            await chooseContact(contactForm, taskScope, "withWhom", "client");
            await noteField.fill(CONTACT_NOTE, { timeout: CLICK_MS });
            await staff.locator(`[id="field-${taskScope}-submit"]`).click({ timeout: CLICK_MS });
          },
          ready: (note) =>
            [...document.querySelectorAll(".modal.office-drawer .contact-task-list li")].some(
              (entry) => entry.textContent.includes(note),
            ),
          arg: CONTACT_NOTE,
          what: "the logged contact under the drawer's Contacts so far",
          safeToRepeat: await contactLogUnmoved(classCase.id),
        }),
      );
      const taskLine = await staff
        .locator(".modal.office-drawer .contact-task-list li")
        .filter({ hasText: CONTACT_NOTE })
        .first()
        .innerText();
      assert.match(taskLine, CONTACT_LINE, "the task's contact line does not start with its time");
      assert.ok(
        taskLine.includes(", phone — Request documents — No answer. Note: "),
        `the task's contact line reads ${JSON.stringify(taskLine)}`,
      );
      assert.deepEqual(
        await one(
          fixture,
          "select direction,method,purpose,outcome,with_whom,note from public.contact_log where case_id=$1 and followup_id=$2",
          [classCase.id, taskId],
        ),
        {
          direction: "outgoing",
          method: "phone",
          purpose: "request_documents",
          outcome: "no_answer",
          with_whom: "client",
          note: CONTACT_NOTE,
        },
        "the drawer's contact was not stored as logged, linked to its task",
      );
      // Logging a contact keeps the drawer open, and the keyboard goes back to
      // the very button that was pressed — not merely somewhere in the drawer:
      // before the fix each re-render moved it to the first control.
      await waitForQuiet(staff);
      const afterAttempt = await staff.evaluate(() => {
        const active = document.activeElement;
        return {
          id: active?.id ?? null,
          inDrawer: Boolean(active?.closest?.(".modal.office-drawer")),
        };
      });
      assert.deepEqual(
        afterAttempt,
        { id: `field-${taskScope}-submit`, inDrawer: true },
        "the keyboard left the Log contact button when the contact landed",
      );
      // Escape closes the drawer and gives the keyboard back to this row's
      // Log contact button.
      await staff.keyboard.press("Escape");
      await waitFor(
        staff,
        "the Log contact drawer to close",
        () => document.querySelector(".modal") === null,
        undefined,
        RENDER_MS,
      );
      assert.equal(
        await staff.evaluate(
          (id) =>
            document.activeElement?.dataset?.action === "open-log-call" &&
            document.activeElement.dataset.caseId === id,
          classCase.id,
        ),
        true,
        "Escape did not give the keyboard back to the row's Log contact button",
      );
      evidence.regressions.logCallDrawer = { attempt, afterAttempt, escape: "back on the row" };

      // The Resolve a help request drawer: the Site Coordinator takes a help request
      // on the queue, resolves it there, and the row leaves the queue with the
      // keyboard on the queue's title rather than on the page.
      const helpClaim = staff
        .locator('tr.queue-row[data-kind="help"] [data-assistance-action="CLAIM"]')
        .first();
      await helpClaim.waitFor({ state: "visible", timeout: RENDER_MS });
      const helpItemId = await helpClaim.getAttribute("data-item-id");
      // The workspace has no sample help requests: the seed's is the only row.
      assert.equal(
        await staff.locator('tr.queue-row[data-kind="help"]').count(),
        1,
        "the queue lists another help request than the seed's",
      );
      assert.equal(helpItemId, seededHelpId, "the queue's help request is not the seed's");
      const helpRevision = async () =>
        Number(
          (
            await fixture.database.sql(
              "select revision from public.assistance_items where id=$1",
              [helpItemId],
            )
          ).rows[0].revision,
        );
      const helpUnmoved = async () => {
        const before = await helpRevision();
        return async () => (await helpRevision()) === before;
      };
      const helpResolve = `[data-action="open-resolve-help"][data-item-id="${helpItemId}"]`;
      const helpClaimed = record(
        "CLAIM (assistance)",
        await pressUntilEffect(staff, {
          press: async () => {
            await waitForQuiet(staff);
            await staff
              .locator(`[data-assistance-action="CLAIM"][data-item-id="${helpItemId}"]`)
              .click({ timeout: CLICK_MS });
          },
          ready: (selector) => Boolean(document.querySelector(selector)),
          arg: helpResolve,
          what: "the queue row's Record as resolved button",
          safeToRepeat: await helpUnmoved(),
        }),
      );
      await waitForQuiet(staff);
      await staff.locator(helpResolve).click({ timeout: CLICK_MS });
      const helpDrawer = staff.locator(".modal.office-drawer");
      await helpDrawer.waitFor({ state: "visible", timeout: RENDER_MS });
      await waitForText(staff, "Resolve a help request", RENDER_MS);
      const helpForm = helpDrawer
        .locator('form:has(button[type="submit"][data-assistance-action="RESOLVE"])')
        .first();
      await helpForm.waitFor({ state: "visible", timeout: RENDER_MS });
      await shoot(staff, "office-resolve-help");
      const helpResolved = record(
        "RESOLVE (assistance)",
        await pressUntilEffect(staff, {
          press: async () => {
            await waitForQuiet(staff);
            const note = await fieldByLabel(helpForm, "What you helped with", "RESOLVE");
            await note.fill(HELP_NOTE, { timeout: CLICK_MS });
            await waitForQuiet(staff);
            await helpForm
              .locator('button[type="submit"][data-assistance-action="RESOLVE"]')
              .click({ timeout: CLICK_MS });
          },
          ready: () => document.querySelector(".modal") === null,
          what: "the Resolve a help request drawer to close",
          safeToRepeat: await helpUnmoved(),
        }),
      );
      await waitFor(
        staff,
        "the resolved help request to leave the queue",
        (id) =>
          !document.querySelector(`tr.queue-row [data-item-id="${id}"]`) &&
          document.activeElement?.id === "office-queue-title",
        helpItemId,
        RENDER_MS,
      );
      const helpRow = await one(
        fixture,
        "select status, resolution_note from public.assistance_items where id=$1",
        [helpItemId],
      );
      assert.equal(helpRow.status, "resolved", "the help request was not resolved");
      evidence.regressions.resolveHelpDrawer = {
        claim: helpClaimed,
        resolve: helpResolved,
        focus: "#office-queue-title",
        rowGone: true,
      };

      // An empty queue's own buttons go with the empty state: "Show all
      // languages" and "Show every task" leave the keyboard on the menu that
      // now shows that choice. A kind with rows, in a language with none of
      // that kind, empties the queue. The cell shows letters, so a row's
      // languages come from its data-languages, and a row counts under every
      // language it lists, as the filter does.
      const languageMenu = (await staff.locator("#menu-filter-language").count()) > 0;
      if (languageMenu) await openMenu(staff, "filter-language");
      const emptyPair = await staff.evaluate(() => {
        const rows = [...document.querySelectorAll("tr.queue-row")].map((row) => ({
          kind: row.dataset.kind,
          languages: (row.cells[3]?.querySelector(".language-letters")?.dataset.languages ?? "").split("|").filter(Boolean),
        }));
        const languages = [
          ...document.querySelectorAll('#menu-filter-language-list [data-filter="language"]:not([data-value="all"])'),
        ].map((item) => item.dataset.value);
        for (const kind of new Set(rows.map((row) => row.kind)))
          for (const language of languages)
            if (!rows.some((row) => row.kind === kind && row.languages.includes(language)))
              return { kind, language };
        return null;
      });
      if (languageMenu) {
        await staff.keyboard.press("Escape");
        await staff.locator("#menu-filter-language-list").waitFor({ state: "detached", timeout: RENDER_MS });
      }
      const emptyButton = (filter) =>
        `.office-queue .empty-state [data-action="set-board-filter"][data-filter="${filter}"][data-value="all"]`;
      if (emptyPair) {
        const narrow = async () => {
          await chooseFilter(staff, "language", emptyPair.language);
          await chooseFilter(staff, "officeKind", emptyPair.kind);
          await staff
            .locator(emptyButton("language"))
            .waitFor({ state: "visible", timeout: RENDER_MS });
        };
        await narrow();
        await waitForQuiet(staff);
        await staff.locator(emptyButton("language")).click({ timeout: CLICK_MS });
        await waitFor(
          staff,
          'the keyboard on the "Any language" menu after "Show all languages"',
          (wanted) => document.activeElement?.id === "menu-filter-language" && document.activeElement.textContent.trim() === wanted,
          "Any language",
          RENDER_MS,
        );
        await narrow();
        await waitForQuiet(staff);
        await staff.locator(emptyButton("officeKind")).click({ timeout: CLICK_MS });
        await waitFor(
          staff,
          'the keyboard on the "All work" menu after "Show every task"',
          (wanted) => document.activeElement?.id === "menu-filter-officeKind" && document.activeElement.textContent.trim() === wanted,
          "All work",
          RENDER_MS,
        );
        await chooseFilter(staff, "language", "all");
        evidence.regressions.queueEmptyStateFocus = { ...emptyPair, focus: "on the filter's menu" };
      } else evidence.regressions.queueEmptyStateFocus = "no kind and language left the queue empty";

      // The resolution is on the office case page's Follow-up tab.
      await openCaseByReference(staff, classReference);
      await openCaseTab(staff, "followup");
      await waitForText(staff, "Follow-up with the client", RENDER_MS);
      // The same contact is under the task's Contacts so far here too, and the
      // open task holds the same Log contact form.
      await waitFor(
        staff,
        "the drawer's contact under the task's Contacts so far on the Follow-up tab",
        (note) =>
          [...document.querySelectorAll("#case-panel-followup .contact-task-list li")].some((entry) =>
            entry.textContent.includes(note),
          ),
        CONTACT_NOTE,
        RENDER_MS,
      );
      assert.equal(
        await staff.locator(`#case-panel-followup form.contact-form[data-followup-id="${taskId}"]`).count(),
        1,
        "the open task on the Follow-up tab has no Log contact form",
      );
      // Logging a contact never resolves the task.
      await waitForBadge(staff, "Open with the office");
      await shoot(staff, "office-case-followup");
      await actForm(
        staff,
        "RESOLVE_FOLLOWUP",
        { "How it ended": "reached", "What the office concluded": RESOLUTION_NOTE },
        { badge: "Resolved" },
      );
      await waitForDetail(staff, "Preparer", ROLE_NAMES.preparer);
      const row = await caseById(fixture, classCase.id);
      assert.equal(row.preparer_id, preparerId, "the office's work moved the preparer");
      assert.equal(row.stage, "preparing");
      // Resolving logs nothing, and a resolved task takes no more contacts.
      assert.equal(
        Number(
          (
            await one(fixture, "select count(*)::int as n from public.contact_log where case_id=$1", [
              classCase.id,
            ])
          ).n,
        ),
        1,
        "resolving the task logged a contact",
      );
      await waitFor(
        staff,
        "the resolved task's Log contact form to go",
        (id) => !document.querySelector(`form.contact-form[data-followup-id="${id}"]`),
        taskId,
        RENDER_MS,
      );
    });

    await phase("the contact log: two windows, a text and its edit, a correction, Copy and Copy all", async () => {
      // Two staff windows, each its own account: the Preparer in the first,
      // the Site Coordinator in the second. Chrome granted the Site
      // Coordinator's context the clipboard and the story reads it back.
      // Playwright's Firefox has no clipboard permission to grant, so in both
      // engines that window's own writeText notes what it wrote (NOTE_COPIES)
      // — only once the real write has resolved.
      const realClipboard = roles.staff === "chrome";
      {
        const alexWin = roleWins.preparer;
        const samWin = roleWins.siteCoordinator;
        const morganWin = roleWins.reviewer;
        // Only what this phase causes is checked against its own windows.
        const marks = new Map([alexWin, samWin, morganWin].map((win) => [win, win.errors.length]));
        const sinceMark = (win) => ({ errors: win.errors.slice(marks.get(win)), pageErrors: win.pageErrors });
        let win1 = alexWin.page;
        const win2 = samWin.page;
        await win2.evaluate(() => {
          window.__copied = [];
        });
        const NEW = "contact-new";
        const lineOf = (page, id) => page.locator(`[id="contact-${id}-line"]`).textContent();
        const entryId = async (note) =>
          (
            await one(fixture, "select id from public.contact_log where case_id=$1 and note=$2", [
              classCase.id,
              note,
            ])
          )?.id ?? null;
        const toastSeen = (page, text) =>
          waitFor(
            page,
            `the toast ${JSON.stringify(text)}`,
            (wanted) => (window.__vitallyAlerts ?? []).some((line) => line.startsWith("toast: ") && line.includes(wanted)),
            text,
            RENDER_MS,
          );
        const outcomeGroups = (page, scope) =>
          page.evaluate(
            (submitId) =>
              Object.fromEntries(
                [...(document.getElementById(submitId)?.form?.querySelectorAll("[data-outcome-group]") ?? [])].map(
                  (set) => [set.dataset.outcomeGroup, { hidden: set.hidden, disabled: set.disabled }],
                ),
              ),
            `field-${scope}-submit`,
          );
        // Log one contact from the Contacts tab's form: its choices, a contact
        // time some hours back (so every entry has its own time), and a note
        // the new line is then found by.
        const logContact = async (page, { choices, hoursAgo, note, what }) => {
          const timeField = page.locator(`[id="field-${NEW}-contactedAt"]`);
          await timeField.waitFor({ state: "visible", timeout: RENDER_MS });
          const contactedAt = hoursBefore(await timeField.inputValue(), hoursAgo);
          return record(
            what,
            await pressUntilEffect(page, {
              press: async () => {
                await waitForQuiet(page);
                for (const [name, key] of choices) await chooseContact(page, NEW, name, key);
                await timeField.fill(contactedAt, { timeout: CLICK_MS });
                await page.locator(`[id="field-${NEW}-note"]`).fill(note, { timeout: CLICK_MS });
                await page.locator(`[id="field-${NEW}-submit"]`).click({ timeout: CLICK_MS });
              },
              ready: (wanted) =>
                [...document.querySelectorAll("#case-panel-contacts .contact-entry .contact-line")].some((line) =>
                  line.textContent.includes(wanted),
                ),
              arg: note,
              what: `${what} in the Contacts tab`,
              safeToRepeat: await contactLogUnmoved(classCase.id),
            }),
          );
        };
        // Save an open edit form, after `change` has changed it; done when the
        // entry's line has `expected` and its form has closed.
        const saveEdit = async (page, id, change, expected, what) =>
          record(
            what,
            await pressUntilEffect(page, {
              press: async () => {
                await waitForQuiet(page);
                await change();
                await page.locator(`[id="field-contact-edit-${id}-submit"]`).click({ timeout: CLICK_MS });
              },
              ready: ([entry, wanted]) =>
                (document.getElementById(`contact-${entry}-line`)?.textContent ?? "").includes(wanted) &&
                !document.querySelector(`form.contact-form[data-contact-id="${entry}"]`),
              arg: [id, expected],
              what: `${what}: the entry reading ${JSON.stringify(expected)}`,
              safeToRepeat: await contactLogUnmoved(classCase.id),
            }),
          );
        const openEdit = async (page, id) => {
          await clickAction(page, "toggle-contact-edit", { attributes: `[data-contact-id="${id}"]` });
          await page
            .locator(`form.contact-form[data-contact-id="${id}"]`)
            .waitFor({ state: "visible", timeout: RENDER_MS });
        };

        // Both windows on the class case's Contacts tab, each reached from its
        // own board if it is somewhere else.
        await onCase(win1, "preparer", classReference);
        await openCaseTab(win1, "contacts");
        await onCase(win2, "siteCoordinator", classReference);
        await waitForCaseWorkspace(win2, classReference);
        await openCaseTab(win2, "contacts");
        // The office's drawer contact is here too, marked with its task.
        const taskEntry = win1.locator("#case-panel-contacts .contact-entry").filter({ hasText: CONTACT_NOTE });
        await taskEntry.first().waitFor({ state: "visible", timeout: RENDER_MS });
        assert.ok(
          (await taskEntry.first().innerText()).includes("For the follow-up: "),
          "the office task's contact is not marked with its task in the Contacts tab",
        );

        // Alex has half a note typed when Sam logs a contact on the same case
        // in the other window: Alex's window shows it without a reload and
        // keeps the half note.
        await waitForQuiet(win1);
        const alexNote = win1.locator(`[id="field-${NEW}-note"]`);
        await alexNote.click({ timeout: CLICK_MS });
        await alexNote.pressSequentially(HALF_CONTACT_NOTE, { timeout: CLICK_MS });
        await win1.evaluate(() => {
          window.__sameDocument = true;
        });
        const samLogged = await logContact(win2, {
          choices: [
            ["outcomeVoice", "reached"],
            ["purpose", "ask_question"],
            ["withWhom", "client"],
          ],
          hoursAgo: 3,
          note: SAM_CONTACT_NOTE,
          what: "Sam's phone call",
        });
        await waitFor(
          win1,
          "Sam's contact in Alex's Contacts tab",
          (wanted) =>
            [...document.querySelectorAll("#case-panel-contacts .contact-entry .contact-line")].some((line) =>
              line.textContent.includes(wanted),
            ),
          SAM_CONTACT_NOTE,
          ARRIVAL_MS,
        );
        await waitForQuiet(win1);
        const alexKept = await win1.evaluate(
          (id) => ({
            sameDocument: window.__sameDocument === true,
            value: document.getElementById(id)?.value ?? null,
            focused: document.activeElement?.id === id,
          }),
          `field-${NEW}-note`,
        );
        assert.equal(alexKept.sameDocument, true, "Alex's window reloaded to show Sam's contact");
        assert.equal(alexKept.value, HALF_CONTACT_NOTE, "Sam's contact took Alex's half-typed note");
        const samId = await entryId(SAM_CONTACT_NOTE);
        assert.ok(samId, "Sam's contact is not in the log");

        // Alex texts the client. Phone → No answer is chosen first, then Text:
        // the voice outcomes are hidden and disabled, so the entry is Sent.
        await waitForQuiet(win1);
        const revisionBefore = Number((await caseById(fixture, classCase.id)).revision);
        await chooseContact(win1, NEW, "outcomeVoice", "no_answer");
        await chooseContact(win1, NEW, "method", "text");
        assert.deepEqual(
          await outcomeGroups(win1, NEW),
          { voice: { hidden: true, disabled: true }, written: { hidden: false, disabled: false } },
          "Text did not swap the voice outcomes for the written ones",
        );
        const alexLogged = await logContact(win1, {
          choices: [
            ["method", "text"],
            ["outcomeWritten", "sent"],
            ["purpose", "request_documents"],
            ["withWhom", "client"],
          ],
          hoursAgo: 2,
          note: ALEX_TEXT_NOTE,
          what: "Alex's text",
        });
        const alexId = await entryId(ALEX_TEXT_NOTE);
        assert.ok(alexId, "Alex's text is not in the log");
        const sentLine = await lineOf(win1, alexId);
        assert.match(sentLine, CONTACT_LINE);
        assert.ok(
          sentLine.includes(`— ${PREPARER_SHORT_NAME} → client`) &&
            sentLine.endsWith(`, text — Request documents — Sent. Note: ${ALEX_TEXT_NOTE}`),
          `Alex's text reads ${JSON.stringify(sentLine)}`,
        );
        assert.deepEqual(
          await one(fixture, "select method,outcome,revision::int from public.contact_log where id=$1", [alexId]),
          { method: "text", outcome: "sent", revision: 1 },
          "the hidden No answer was sent with the text",
        );
        assert.equal(
          Number((await caseById(fixture, classCase.id)).revision),
          revisionBefore,
          "logging a contact moved the case's revision",
        );

        // The client replies: Alex edits his entry to Client replied.
        await openEdit(win1, alexId);
        const replied = await saveEdit(
          win1,
          alexId,
          () => chooseContact(win1, `contact-edit-${alexId}`, "outcomeWritten", "replied"),
          "— Client replied.",
          "Alex's edit",
        );
        const editedEntry = await win1.locator(`[id="contact-${alexId}"]`).innerText();
        assert.ok(/\bedited \d/.test(editedEntry), `the edited entry does not say edited: ${editedEntry}`);
        assert.equal(
          (await win1.locator(`[id="contact-${alexId}"] .contact-versions summary`).innerText()).trim(),
          "Earlier versions (1)",
        );
        assert.ok(
          (await win1.locator(`[id="contact-${alexId}"] .contact-versions li`).first().textContent()).includes(
            "— Sent.",
          ),
          "the earlier version does not keep Sent",
        );
        // Sam's window shows the edit without a reload.
        await waitFor(
          win2,
          "Alex's edit in Sam's window",
          (id) => (document.getElementById(`contact-${id}-line`)?.textContent ?? "").includes("— Client replied."),
          alexId,
          ARRIVAL_MS,
        );

        // The Preparer opens Edit again and the story moves to the Reviewer's
        // window: the Reviewer neither sees the Preparer's open form nor gets
        // an Edit on the Preparer's entry.
        await openEdit(win1, alexId);
        const preparerPage = win1;
        win1 = morganWin.page;
        await onCase(win1, "reviewer", classReference);
        await waitForCaseWorkspace(win1, classReference);
        await openCaseTab(win1, "contacts");
        await win1.locator(`[id="contact-${alexId}"]`).waitFor({ state: "visible", timeout: RENDER_MS });
        assert.equal(
          await win1.locator(`form.contact-form[data-contact-id="${alexId}"]`).count(),
          0,
          "Morgan sees the edit form Alex left open",
        );
        assert.equal(
          await win1.locator(`[id="contact-${alexId}"] [data-action="toggle-contact-edit"]`).count(),
          0,
          "Morgan is offered Edit on Alex's entry",
        );
        // The same check inside one window, where it can fail: the person
        // changes there. An admin — the only kind of account offered Edit on
        // the Preparer's entry — opens Edit in a window of its own and signs
        // out, and the Reviewer signs in in that window through the real
        // form: the open form went with the sign-out, and the Reviewer gets
        // no Edit (#134). Supabase's sign-out ends every session of the
        // account that signs out, so the admin is one of its own, Quinn Harper,
        // made for this check alone and signed in nowhere else; the Site
        // Coordinator's window keeps its session. The Reviewer signing in
        // ends nothing.
        const switchStarted = Date.now();
        const switchAdminAccount = await fixture.database.staff({
          key: "switch_admin",
          name: "Quinn Harper",
          capabilities: ["admin"],
        });
        const switchAdminActor = { key: "switch_admin", email: switchAdminAccount.email, userId: switchAdminAccount.userId };
        const switchWin = await openWindow(staffEngine);
        try {
          const shared = switchWin.page;
          await loginTestUser({ page: shared, actor: switchAdminActor, fixture, heading: OFFICE_BOARD_HEADING });
          assert.equal(await readSignedInAs(shared), "Quinn Harper", "the switch window is signed in as someone else");
          await watchAlerts(shared);
          // From All cases, which lists every open case.
          await openAllCases(shared);
          await openCaseByReference(shared, classReference);
          await openCaseTab(shared, "contacts");
          await openEdit(shared, alexId);
          await clickAction(shared, "sign-out");
          await waitForText(shared, "Sign in with your email", RENDER_MS);
          assert.equal(
            await shared.locator(`form.contact-form[data-contact-id="${alexId}"]`).count(),
            0,
            "the admin's open edit form outlived the sign-out",
          );
          // A fresh document, as after any sign-out: the auth module's resend
          // cooldown lives in the one it signed out of.
          await shared.goto(`${fixture.appOrigin}/app/`);
          await loginTestUser({ page: shared, actor: fixture.actor("reviewer"), fixture, heading: WORK_BOARD_HEADING });
          await watchAlerts(shared);
          assert.equal(await readSignedInAs(shared), ROLE_NAMES.reviewer, "the switched window is signed in as someone else");
          await openCaseByReference(shared, classReference);
          await waitForCaseWorkspace(shared, classReference);
          await openCaseTab(shared, "contacts");
          await shared.locator(`[id="contact-${alexId}"]`).waitFor({ state: "visible", timeout: RENDER_MS });
          assert.equal(
            await shared.locator(`form.contact-form[data-contact-id="${alexId}"]`).count(),
            0,
            "the Reviewer sees the edit form the admin left open in the same window",
          );
          assert.equal(
            await shared.locator(`[id="contact-${alexId}"] [data-action="toggle-contact-edit"]`).count(),
            0,
            "the Reviewer is offered Edit on the Preparer's entry in the same window",
          );
          assertConsoleQuiet(switchWin, { name: "contact log sign-out window" });
        } finally {
          await switchWin.context.close();
        }
        evidence.story.signOutEditSwitchMs = Date.now() - switchStarted;
        // The Preparer puts the open form away again, so its window carries no
        // edit of an entry somebody else is about to correct.
        await clickAction(preparerPage, "toggle-contact-edit", { attributes: `[data-contact-id="${alexId}"]` });
        await preparerPage
          .locator(`form.contact-form[data-contact-id="${alexId}"]`)
          .waitFor({ state: "detached", timeout: RENDER_MS });

        // Sam, an admin, corrects Alex's entry; it still says Alex logged it,
        // and Morgan's window shows the correction.
        await openEdit(win2, alexId);
        const corrected = await saveEdit(
          win2,
          alexId,
          () =>
            win2
              .locator(`[id="field-contact-edit-${alexId}-note"]`)
              .fill(SAM_CORRECTION_NOTE, { timeout: CLICK_MS }),
          SAM_CORRECTION_NOTE,
          "Sam's correction",
        );
        const correctedLine = await lineOf(win2, alexId);
        assert.ok(
          correctedLine.includes(`— ${PREPARER_SHORT_NAME} → client`),
          `the correction changed the logger: ${correctedLine}`,
        );
        assert.equal(
          (await win2.locator(`[id="contact-${alexId}"] .contact-versions summary`).innerText()).trim(),
          "Earlier versions (2)",
        );
        assert.deepEqual(
          await one(
            fixture,
            "select logged_by_person_id::text as logger,revision::int,outcome from public.contact_log where id=$1",
            [alexId],
          ),
          { logger: preparerId, revision: 3, outcome: "replied" },
          "Sam's correction did not keep Alex as the logger",
        );
        await waitFor(
          win1,
          "Sam's correction in Morgan's window",
          ([id, wanted]) => (document.getElementById(`contact-${id}-line`)?.textContent ?? "").includes(wanted),
          [alexId, SAM_CORRECTION_NOTE],
          ARRIVAL_MS,
        );

        // The client phones in: no outcome is offered, and the line starts
        // with its time and then the client.
        await waitForQuiet(win2);
        await chooseContact(win2, NEW, "direction", "incoming");
        assert.deepEqual(
          await outcomeGroups(win2, NEW),
          { voice: { hidden: true, disabled: true }, written: { hidden: true, disabled: true } },
          "an incoming contact offered an outcome",
        );
        const incoming = await logContact(win2, {
          choices: [
            ["direction", "incoming"],
            ["purpose", "schedule_appointment"],
            ["withWhom", "client"],
          ],
          hoursAgo: 1,
          note: INCOMING_NOTE,
          what: "the client's incoming call",
        });
        const incomingId = await entryId(INCOMING_NOTE);
        const incomingLine = await lineOf(win2, incomingId);
        assert.match(
          incomingLine,
          /^\d{1,2}\/\d{1,2}\/\d{4} \d{1,2}:\d{2} (AM|PM) — client\b/,
          "the incoming line does not start with its time and then the client",
        );
        assert.ok(
          incomingLine.endsWith(`, phone — Schedule an appointment. Note: ${INCOMING_NOTE}`),
          `the incoming line reads ${JSON.stringify(incomingLine)}`,
        );
        assert.equal(
          (await one(fixture, "select outcome from public.contact_log where id=$1", [incomingId])).outcome,
          "reached",
        );
        await shootWithoutSidebar(win2, "staff-case-contacts");

        // Copy: Sam's own entry's line, as the page shows it.
        await clickAction(win2, "copy-contact", { attributes: `[data-contact-id="${samId}"]` });
        await toastSeen(win2, "Copied.");
        const copied = await win2.evaluate(() => window.__copied ?? []);
        assert.deepEqual(copied, [await lineOf(win2, samId)], "Copy did not put the entry's line on the clipboard");
        if (realClipboard)
          assert.equal(await win2.evaluate(() => navigator.clipboard.readText()), copied[0]);

        // Copy all: every line, oldest contact time first, one per line.
        const ordered = (
          await fixture.database.sql(
            "select id from public.contact_log where case_id=$1 order by contacted_at, logged_at",
            [classCase.id],
          )
        ).rows.map((entry) => entry.id);
        assert.deepEqual(
          ordered.slice(0, 3),
          [samId, alexId, incomingId],
          "the contact times did not land as set",
        );
        await clickAction(win2, "copy-all-contacts");
        await toastSeen(win2, `Copied ${ordered.length} contacts.`);
        const all = (await win2.evaluate(() => window.__copied ?? []))[1] ?? "";
        const lines = all.split("\n");
        const expected = [];
        for (const id of ordered) expected.push(await lineOf(win2, id));
        assert.deepEqual(lines, expected, "Copy all is not every line, oldest first");
        for (const line of lines) assert.match(line, CONTACT_LINE);
        // The system clipboard keeps the platform's line breaks (Windows reads
        // back \r\n for the \n the page wrote), so only those are evened out.
        if (realClipboard)
          assert.equal(
            (await win2.evaluate(() => navigator.clipboard.readText())).replace(/\r\n/g, "\n"),
            all,
          );

        // The client sees none of it: no Contacts tab and none of the text.
        assert.equal(await client.locator("#case-tab-contacts").count(), 0, "the client window has a Contacts tab");
        const seen = await pageText(client);
        for (const secret of [CONTACT_NOTE, SAM_CONTACT_NOTE, ALEX_TEXT_NOTE, SAM_CORRECTION_NOTE, INCOMING_NOTE])
          assert.ok(!seen.includes(secret), `a contact note reached the client window: ${secret.slice(0, 24)}…`);

        assertConsoleQuiet(sinceMark(alexWin), { name: "contact log window 1" });
        assertConsoleQuiet(sinceMark(samWin), { name: "contact log window 2" });
        assertConsoleQuiet(sinceMark(morganWin), { name: "contact log window 1, the Reviewer's" });
        evidence.story.contactLog = {
          entries: ordered.length,
          liveWindow: alexKept,
          presses: { samLogged, alexLogged, replied, corrected, incoming },
          clipboard: realClipboard ? "read back from the real clipboard" : "the page's own writeText, resolved",
          copyAll: lines.length,
        };
      }
    });

    await phase("the client reports a OneDrive upload for their own case", async () => {
      // A fictional upload-only URL belongs only to this isolated test workspace.
      // The earlier intake screenshots still exercise the no-link fallback.
      await fixture.database.sql(
        "insert into public.season_settings(workspace_id,client_documents_url) values($1,$2) on conflict(workspace_id) do update set client_documents_url=excluded.client_documents_url",
        [fixture.database.workspaceId, "https://example.org/pcdc-client-file-request"],
      );
      await client.reload();
      await waitForText(client, "Upload to PCDC", RENDER_MS);
      // The office has just finished working on this case, so this click can
      // meet a revision that moved a moment ago. The application refuses it and
      // says to try again — which is what this does, and counts.
      const response = await act(client, "RESPOND_DOCUMENT", {
        text: "What you sent",
      });
      evidence.story.documentResponse = response;
      // Ruling R65: a refusal is the person's to act on. Each one recorded here
      // was read back from the screen after the ten-second wait that followed
      // it — several background changes later — and had to still be there.
      for (const refusal of response.refusals) {
        assert.match(refusal.recorded, /Someone else (changed|updated) this/);
        assert.match(
          refusal.onScreen ?? "",
          /Someone else changed this application/,
          `a refusal left the screen before the client acted on it: ${JSON.stringify(refusal)}`,
        );
      }
      await waitForText(client, "You reported this upload", RENDER_MS);
      await use("preparer", classReference);
      await waitForBadge(staff, "Received, not verified yet");
    });

    await phase("the Preparer verifies the document and records preparation complete", async () => {
      await act(staff, "VERIFY_DOCUMENT", { badge: "Verified" });
      const today = todayIso();
      await actQuestionnaire(
        staff,
        "SUBMIT_REVIEW",
        () =>
          fillPreparer(staff, {
            confirmedBy: "other",
            confirmedByName: "Pat Example",
            confirmedMethod: "phone",
            shaded: true,
            state: true,
            readyForReviewOn: today,
          }),
        { badge: "Pending review" },
      );
      await waitForBadge(client, "Waiting for review");
      const row = await caseById(fixture, classCase.id);
      assert.equal(row.stage, "review_ready");
      const firstQuestionnaire = await one(
        fixture,
        "select confirmed_by, confirmed_by_name, confirmed_method, ready_for_review_on::text as ready_on from public.preparer_questionnaires where case_id=$1 and preparation_version=1",
        [classCase.id],
      );
      assert.deepEqual(firstQuestionnaire, {
        confirmed_by: "other",
        confirmed_by_name: "Pat Example",
        confirmed_method: "phone",
        ready_on: today,
      });
      assert.equal(row.preparer_id, preparerId);
      assert.equal(row.reviewer_id, null);
    });

    await phase("the Reviewer reviews: a finding, the Preparer's resubmission, then approval", async () => {
      await use("reviewer", classReference);
      // The Reviewer's window was last on the Contacts tab; the claim is on Overview.
      await openCaseTab(staff, "overview");
      await act(staff, "CLAIM_REVIEW", { detail: { label: "Reviewer", value: "You" } });
      await waitForBadge(staff, "Review in progress");
      // Corrections are asked for in a dialog; its form is the payload.
      await clickAction(staff, "open-request-corrections");
      await actForm(
        staff,
        "REQUEST_CORRECTIONS",
        { "Corrections to send back to the preparer": FINDINGS },
        { badge: "Corrections requested" },
      );
      // The confirmation's toast reaches the live region, outside anything
      // inert, though the dialog closed only a moment ago (screen-states).
      await waitFor(
        staff,
        "the corrections toast, outside anything inert",
        () => {
          const toast = document.querySelector("#toast");
          return (
            (toast?.textContent ?? "").includes("The preparer was asked for corrections.") && !toast.closest("[inert]")
          );
        },
        undefined,
        RENDER_MS,
      );
      evidence.story.correctionsToast = "announced in #toast, outside anything inert";
      await waitForBadge(client, "Being corrected");
      const duringCorrections = await pageText(client);
      assert.ok(
        !duringCorrections.includes(FINDINGS),
        "the reviewer's findings reached the client window",
      );

      await use("preparer", classReference);
      await waitForText(staff, "Corrections the reviewer asked for", RENDER_MS);
      // The resubmit form starts from the earlier answers; only the TaxSlayer
      // date is reset to today.
      await staff.locator(radioId("prep", "confirmedBy", "other")).waitFor({ state: "visible", timeout: RENDER_MS });
      assert.equal(await staff.locator(radioId("prep", "confirmedBy", "other")).isChecked(), true);
      assert.equal(await staff.locator(fieldIdOf("prep", "confirmedByName")).inputValue(), "Pat Example");
      assert.equal(await staff.locator(radioId("prep", "confirmedMethod", "phone")).isChecked(), true);
      assert.equal(await staff.locator(fieldIdOf("prep", "shadedPartsCompleted")).isChecked(), true);
      assert.equal(await staff.locator(fieldIdOf("prep", "stateForgivenessSet")).isChecked(), true);
      assert.equal(await staff.locator(fieldIdOf("prep", "readyForReviewOn")).inputValue(), todayIso());
      await actQuestionnaire(
        staff,
        "RESUBMIT_REVIEW",
        async () => {
          await staff
            .locator('[id="field-resubmit-resolution"]')
            .fill(CORRECTION_NOTE, { timeout: CLICK_MS });
          await fillPreparer(staff, { confirmedMethod: "email" });
        },
        { badge: "Pending review" },
      );
      assert.equal(
        (
          await one(
            fixture,
            "select confirmed_method from public.preparer_questionnaires where case_id=$1 and preparation_version=2",
            [classCase.id],
          )
        )?.confirmed_method,
        "email",
        "the resubmission did not store its own questionnaire",
      );

      await use("reviewer", classReference);
      await act(staff, "CLAIM_REVIEW", { badge: "Review in progress" });
      // The reviewer form is in "Your next step", above Approve, never in a
      // dialog. Local SIT gets an amount and nothing else: the approval is
      // refused with a sentence naming it, and that group is open again.
      const approveButton = staff.locator('button[type="submit"][data-case-action="APPROVE_REVIEW"]');
      await approveButton.waitFor({ state: "visible", timeout: RENDER_MS });
      await waitForQuiet(staff);
      const placement = await staff.evaluate(() => {
        const button = document.querySelector('button[type="submit"][data-case-action="APPROVE_REVIEW"]');
        const last = document.querySelector('[id="field-rev-remarks"]');
        const first = document.querySelector('[id="field-rev-completedOn"]');
        return {
          sameForm: Boolean(button?.form) && button.form === last?.form && button.form === first?.form,
          above: last.getBoundingClientRect().bottom <= button.getBoundingClientRect().top,
          modals: document.querySelectorAll(".modal").length,
        };
      });
      assert.deepEqual(placement, { sameForm: true, above: true, modals: 0 }, "the reviewer form is not inline above Approve");
      const noticesBefore = ((await readAlerts(staff)) ?? []).length;
      await fillReviewer(staff, {
        paForgiveness: "eligible",
        wentOver: "no",
        signMethod: "portal",
        // The amount is shown only once a Result is chosen (#108), so the
        // half-filled entry has a Result and an amount but no method.
        exit: { "local.SIT": { result: "owe", amount: "45.00" } },
      });
      await waitForQuiet(staff);
      await approveButton.click({ timeout: CLICK_MS });
      await noticeSaid(staff, "choose E-file or Paper", noticesBefore);
      await waitForQuiet(staff);
      assert.equal(
        await staff.locator('details.q-exit-group:has([id="field-rev-local.SIT.amount"])').evaluate((element) => element.open),
        true,
        "the Local SIT group is closed again after the refusal that names it",
      );
      assert.equal((await caseById(fixture, classCase.id)).stage, "reviewing");
      assert.equal(await staff.locator(".modal").count(), 0, "a dialog opened for the refused approval");

      // Under Remarks, what the Exit Form will print (#122): a short one whole,
      // a long one on two lines ending in "…" with a warning.
      const remarks = staff.locator(fieldIdOf("rev", "remarks"));
      assert.deepEqual(await readRemarksPreview(staff), { lines: [], warning: "" }, "an empty Remarks box has a preview");
      await remarks.fill(SHORT_REMARKS, { timeout: CLICK_MS });
      assert.deepEqual(await readRemarksPreview(staff), { lines: [SHORT_REMARKS], warning: "" });
      await remarks.fill(LONG_REMARKS, { timeout: CLICK_MS });
      const cutPreview = { lines: layoutRemarks(LONG_REMARKS).lines, warning: REMARKS_CUT };
      assert.equal(cutPreview.lines.length, 2);
      assert.ok(cutPreview.lines[1].endsWith("…"), "the long Remarks are not too long for two lines");
      assert.deepEqual(await readRemarksPreview(staff), cutPreview);
      // A redraw from elsewhere while the reviewer is in the box takes neither
      // the text, the caret nor the preview.
      await remarks.focus({ timeout: CLICK_MS });
      await remarks.evaluate((box) => box.setSelectionRange(7, 7));
      await rebuiltBy(
        staff,
        () => fixture.database.sql("update public.cases set revision=revision where id=$1", [classCase.id]),
        "a no-change update on the class case",
      );
      assert.deepEqual(
        await staff.evaluate(() => {
          const box = document.activeElement;
          return { id: box?.id, value: box?.value, start: box?.selectionStart, end: box?.selectionEnd };
        }),
        { id: "field-rev-remarks", value: LONG_REMARKS, start: 7, end: 7 },
        "a redraw from elsewhere took the Remarks, or the caret in them",
      );
      assert.deepEqual(await readRemarksPreview(staff), cutPreview, "a redraw from elsewhere took the Remarks preview");
      await keepPicture(`staff-remarks-preview-${DESKTOP.width}`, await staff.screenshot({ fullPage: true }));
      await shootWithoutSidebar(staff, "staff-remarks-preview");
      assert.deepEqual(await readRemarksPreview(staff), cutPreview, "the Remarks preview went with the sidebar");
      // Shortened until they fit, the warning goes.
      await remarks.fill(SHORT_REMARKS, { timeout: CLICK_MS });
      assert.deepEqual(await readRemarksPreview(staff), { lines: [SHORT_REMARKS], warning: "" }, "the warning outlived the long Remarks");
      evidence.story.remarksPreview = "two lines and the warning, kept through a redraw from elsewhere, gone once shortened";

      // Now the half-filled entry is finished, a Federal one is added, and the
      // reviewer answers No to having gone over the return.
      await actQuestionnaire(
        staff,
        "APPROVE_REVIEW",
        () =>
          fillReviewer(staff, {
            completedOn: todayIso(),
            paForgiveness: "eligible",
            wentOver: "no",
            signMethod: "portal",
            exit: {
              federal: { method: "efile", result: "refund", amount: "120.00", refundBy: "direct_deposit" },
              "local.SIT": { method: "efile", result: "owe", amount: "45.00", oweBy: "mail_check" },
            },
            remarks: PRINTED_REMARKS,
          }),
        { badge: "Ready to exit" },
      );
      assert.equal(await staff.locator(".modal").count(), 0, "a dialog opened for the approval");
      const row = await caseById(fixture, classCase.id);
      assert.equal(row.stage, "review_approved");
      assert.equal(
        (await one(fixture, "select signing_plan from public.cases where id=$1", [classCase.id])).signing_plan,
        "go_over_first",
      );
      assert.equal(row.reviewer_id, reviewerId);
      const answered = await one(
        fixture,
        "select went_over, sign_method, exit_form from public.reviewer_questionnaires where case_id=$1",
        [classCase.id],
      );
      assert.equal(answered.went_over, false);
      assert.equal(answered.sign_method, "portal");
      assert.equal(answered.exit_form.federal.amount, "120.00");
      assert.equal(answered.exit_form.local.find((entry) => entry.type === "SIT")?.result, "owe");
      assert.equal(answered.exit_form.state, null);
      const goOver = await one(
        fixture,
        "select status, reason, assignee_person_id, request_id from public.admin_followups where case_id=$1 and purpose='go_over_return'",
        [classCase.id],
      );
      assert.equal(goOver.status, "open");
      assert.equal(goOver.reason, "Go over the return with the client: the reviewer did not.");
      // The workspace's default follow-up person: the Site Coordinator.
      assert.equal(goOver.assignee_person_id, siteCoordinatorId);
      assert.equal(goOver.request_id, null);
      // The reviewer's next step reads the go-over line and has no call to record.
      await waitForText(staff, "The office will go over the return with the client.", RENDER_MS);
      assert.equal(await caseActionCount(staff, "RECORD_REVIEW_CONTACT"), 0, "an approval left the review-contact step pending");
      assert.equal(row.preparer_id, preparerId);
      evidence.story.reviewVersions = await eventCount(
        fixture,
        classCase.id,
        "APPROVE_REVIEW",
      );
      assert.equal(evidence.story.reviewVersions, 1);
    });

    await phase("the client sees the next step: the office will go over the return first", async () => {
      await waitForBadge(client, "Ready to sign");
      await waitForText(
        client,
        "Your return has been checked. PCDC will contact you to go over your return together. After that, you will sign it. Your return can't be filed until you sign.",
        RENDER_MS,
      );
      const seen = await pageText(client);
      for (const secret of [
        FINDINGS,
        CORRECTION_NOTE,
        CONTACT_NOTE,
        SAM_CONTACT_NOTE,
        SAM_CORRECTION_NOTE,
        INCOMING_NOTE,
      ])
        assert.ok(
          !seen.includes(secret),
          `internal staff text reached the client window: ${secret.slice(0, 24)}…`,
        );
      // A version-2 client's open document cards name papers, not amounts:
      // the bank card asks for "a voided check or a bank letter with routing
      // and account numbers" because the client chose a refund by deposit.
      // Those cards are left out of the money check; everything else is in.
      const claims = await client.evaluate(() => {
        const cards = document.querySelector(".open-documents")?.innerText ?? "";
        return (document.querySelector("#app")?.innerText ?? "").replace(cards, "");
      });
      for (const word of MONEY_WORDS)
        assert.ok(
          !claims.toLowerCase().includes(word),
          `the client window claimed something about money: ${word}`,
        );
      assert.equal(
        await client.locator('[data-role="internal-history"]').count(),
        0,
        "the client window rendered an internal history",
      );
      await shoot(client, "progress-review-complete");
      await shoot(staff, "staff-case-review-approved");
    });

    await phase("a second case takes the short path: claim review, approve", async () => {
      const short = seeded.review_ready;
      await use("reviewer");
      await openBoard(staff, WORK_BOARD_HEADING);
      await showBoardTab(staff, "review");
      // Claimed from the board row itself, which names the case it belongs to.
      record(
        "CLAIM_REVIEW",
        await pressUntilEffect(staff, {
          press: async () => {
            await waitForQuiet(staff);
            await rowFor(staff, short.reference).locator('[data-case-action="CLAIM_REVIEW"]').click({ timeout: CLICK_MS });
          },
          ready: HAS_DETAIL,
          arg: { label: "Reviewer", value: "You" },
          what: "the claimed review, in its own case workspace",
          safeToRepeat: await unmovedSince(short.id),
        }),
      );
      await waitForCaseWorkspace(staff, short.reference);
      // This reviewer did go over the return, so the client signs in the portal
      // and the office has nothing to go over: no call is left to record.
      await actQuestionnaire(
        staff,
        "APPROVE_REVIEW",
        () =>
          fillReviewer(staff, {
            completedOn: todayIso(),
            paForgiveness: "not_eligible",
            wentOver: "yes",
            wentOverOn: todayIso(),
            wentOverHow: "phone",
            signMethod: "portal",
          }),
        { badge: "Ready to exit" },
        { caseId: short.id },
      );
      const row = await caseById(fixture, short.id);
      assert.equal(row.stage, "review_approved");
      assert.equal(
        (await one(fixture, "select signing_plan from public.cases where id=$1", [short.id])).signing_plan,
        "portal",
      );
      assert.equal(await eventCount(fixture, short.id, "RECORD_REVIEW_CONTACT"), 0);
      assert.equal(
        Number(
          (
            await one(
              fixture,
              "select count(*)::int as n from public.admin_followups where case_id=$1 and purpose='go_over_return'",
              [short.id],
            )
          ).n,
        ),
        0,
        "a Yes approval raised a go-over task",
      );
      assert.equal(await eventCount(fixture, short.id, "REQUEST_CORRECTIONS"), 0);
      evidence.story.shortPath = "claimed and approved with no correction round";
    });

    await phase("staff preview, download and regenerate the Exit Form without changing the case", async () => {
      const sample = { id: classCase.id, reference: classReference };
      const before = await caseById(fixture, sample.id);
      const expected = await one(
        fixture,
        `select c.season,c.client_number,c.answers->>'tp_first_name' first_name,c.answers->>'tp_last_name' last_name,
                c.answers->>'sp_first_name' sp_first_name,c.answers->>'sp_last_name' sp_last_name,q.exit_form,q.review_id,
                (select r.id from public.reviews r where r.case_id=c.id and r.status='corrections_requested') earlier_review_id
         from public.cases c join public.reviewer_questionnaires q on q.case_id=c.id where c.id=$1`,
        [sample.id],
      );
      const filename = `exit-form-${expected.client_number}.pdf`;
      const exitForm = { engine: roles.staff };
      const office = roleWins.siteCoordinator.page;
      // The class case is a married couple's, so the Exit Form names both, as
      // src/exit-form.mjs joins them.
      const printedName = expected.sp_first_name
        ? `${expected.first_name} ${expected.last_name} & ${expected.sp_first_name} ${expected.sp_last_name}`
        : `${expected.first_name} ${expected.last_name}`;
      const buttonSelector = '[data-action="view-exit-form"]';
      const linkSelector = "#exit-form-ready-link";
      const errorSelector = '.notice.error:has-text("The Exit Form could not be made")';

      const pressBlocked = async (page) => {
        await waitForQuiet(page);
        const button = page.locator(`#case-panel-overview ${buttonSelector}[data-review="${expected.review_id}"]`);
        await button.click({ timeout: CLICK_MS });
        const ready = button.locator("..").locator(`[data-exit-form-ready="${expected.review_id}"]`);
        const link = ready.locator(linkSelector);
        await link.waitFor({ state: "visible", timeout: ARRIVAL_MS });
        assert.match(await ready.innerText(), /Available for 60 seconds; press Download Exit Form again if it expires/);
        assert.equal(await page.locator('#case-tab-overview[aria-selected="true"]').count(), 1, "the fallback left Overview");
        assert.equal(await page.locator(errorSelector).count(), 0, "a blocked tab showed the Exit Form error");
        const url = await link.getAttribute("href");
        assert.match(url, /^blob:/);
        assert.equal(await link.getAttribute("download"), filename);
        return { link, url };
      };

      // Presses the same button with the new tab allowed, and returns the tab.
      const pressIntoTab = async (page) => {
        await waitForQuiet(page);
        const opened = page.waitForEvent("popup", { timeout: CLICK_MS });
        await page
          .locator(`#case-panel-overview ${buttonSelector}[data-review="${expected.review_id}"]`)
          .click({ timeout: CLICK_MS });
        return await opened;
      };

      const downloadExitForm = async (page, link) => {
        const [download] = await Promise.all([
          page.waitForEvent("download", { timeout: ARRIVAL_MS }),
          link.click({ timeout: CLICK_MS }),
        ]);
        assert.equal(download.suggestedFilename(), filename);
        const bytes = await readFile(await download.path());
        assert.equal(bytes.subarray(0, 5).toString("latin1"), "%PDF-");
        assert.equal((await PDFDocument.load(bytes)).getPageCount(), 1);
        await link.waitFor({ state: "detached", timeout: ARRIVAL_MS });
        const after = await caseById(fixture, sample.id);
        assert.equal(after.stage, before.stage, "downloading the Exit Form moved the case");
        assert.equal(after.revision, before.revision, "downloading the Exit Form changed the case");
      };

      const withBlockedPopup = async (page, check) => {
        await page.evaluate(() => {
          const open = window.open;
          const revoke = URL.revokeObjectURL;
          const observed = { opens: 0, revoked: [], restore: () => {
            window.open = open;
            URL.revokeObjectURL = revoke;
          } };
          window.__vitallyExitForm = observed;
          window.open = () => { observed.opens++; return null; };
          URL.revokeObjectURL = (url) => { revoke.call(URL, url); observed.revoked.push(url); };
        });
        try {
          await check();
        } finally {
          await page.evaluate(() => {
            window.__vitallyExitForm.restore();
            delete window.__vitallyExitForm;
          }).catch(() => {});
        }
      };

      // A real review ID with a button inserted into the current screen.
      const tryUnavailableReview = async (page, reviewId) => {
        await page.evaluate((id) => {
          const button = document.createElement("button");
          button.type = "button";
          button.dataset.action = "view-exit-form";
          button.dataset.review = id;
          document.querySelector("#main").append(button);
          try {
            button.click();
          } finally {
            button.remove();
          }
        }, reviewId);
        assert.equal(await page.evaluate(() => window.__vitallyExitForm.opens), 0, "an unavailable review tried to open a PDF");
        assert.equal(await page.locator(linkSelector).count(), 0);
      };

      const volunteerWin = await openWindow(staffEngine);
      try {
        // Firefox may download a blob PDF instead of showing it in the new tab.
        if (roles.staff === "chrome") {
          const press = async () => {
            await revealCaseControl(staff, '[data-action="view-exit-form"]');
            await waitForQuiet(staff);
            const opened = staff.waitForEvent("popup", { timeout: CLICK_MS });
            await staff.locator('[data-action="view-exit-form"]').first().click({ timeout: CLICK_MS });
            return await opened;
          };

          // The reviewer opens it: one page, the case's own header and amount.
          await use("reviewer");
          await openBoard(staff, WORK_BOARD_HEADING);
          await openCaseByReference(staff, sample.reference);
          const popup = await press();
          const bytes = await draftBytes(popup);
          const { pages, strings } = await draftPageText(bytes, 0);
          assert.equal(pages, 1, "the Exit Form is not one page");
          for (const wanted of [
            String(expected.season - 1),
            String(expected.client_number),
            printedName,
            `$${expected.exit_form.federal.amount}`,
          ])
            assert.ok(strings.includes(wanted), `the Exit Form does not print ${JSON.stringify(wanted)}: ${JSON.stringify(strings)}`);
          assert.ok(
            strings.some((text) => /^\d{2}\/\d{2}\/\d{4}$/.test(text)),
            `the Exit Form prints no date: ${JSON.stringify(strings)}`,
          );
          const doc = await PDFDocument.load(bytes, { updateMetadata: false });
          assert.equal(doc.getAuthor() ?? "", "", "the Exit Form names an author");
          assert.equal(doc.getTitle(), "Exit Form");
          await popup.close();

          // The office's form can't be made: the tab and the error notice say so,
          // and Try again makes it once the cause is gone.
          await use("siteCoordinator");
          await openBoard(staff, OFFICE_BOARD_HEADING);
          await openCaseByReference(staff, sample.reference);
          // A failed font leaves a blank (below); without the blank form there
          // is nothing to print on.
          const blankForm = "**/src/forms/exit-form-pcdc.pdf";
          await staff.route(blankForm, (route) =>
            route.fulfill({ status: 200, contentType: "application/pdf", body: "not the form" }),
          );
          const failed = await press();
          await waitFor(
            failed,
            "the Exit Form tab to say it could not be made",
            (wanted) => document.body?.textContent.trim() === wanted,
            "The Exit Form could not be made. Close this tab and try again.",
            ARRIVAL_MS,
          );
          await waitFor(
            staff,
            "the error notice to say the Exit Form could not be made",
            (wanted) => [...document.querySelectorAll(".notice.error")].some((notice) => notice.textContent.includes(wanted)),
            "The Exit Form could not be made. Try again.",
            ARRIVAL_MS,
          );
          assert.equal(await failed.title(), "Exit Form");
          await failed.close();
          await staff.unroute(blankForm);
          const retried = staff.waitForEvent("popup", { timeout: ARRIVAL_MS }).catch(() => null);
          await waitForQuiet(staff);
          await staff
            .locator('.notice.error:has-text("The Exit Form could not be made") [data-action="retry-action"]')
            .click({ timeout: CLICK_MS });
          const again = await retried;
          if (again) {
            assert.equal((await draftBytes(again)).subarray(0, 5).toString("latin1"), "%PDF-", "Try again did not make the Exit Form");
            await again.close();
          } else {
            const link = staff.locator(linkSelector);
            await link.waitFor({ state: "visible", timeout: ARRIVAL_MS });
            await downloadExitForm(staff, link);
          }
          await waitFor(
            staff,
            "the Exit Form error notice to clear",
            () => ![...document.querySelectorAll(".notice.error")].some((notice) => notice.textContent.includes("The Exit Form could not be made")),
            undefined,
            ARRIVAL_MS,
          );

          exitForm.preview = {
            opened: "one page with the season, client number, name, amount and a date",
            failure: "tab and error notice said so; Try again " + (again ? "opened a new tab" : "offered the link"),
          };
        }

        await use("siteCoordinator", sample.reference);
        await openCaseTab(office, "overview");

        // A font that can't be downloaded leaves its value blank (#122): the tab
        // says what to write in by hand and offers the form or another try. In
        // both browsers: Firefox downloads the PDF, and the tab stays.
        //
        // The page loads this form's fonts ahead once per page load. So that
        // nothing is under way when the check begins, the office's window starts
        // again with no fonts (they are thrown away while no page of the app is
        // open in it), and the check waits until it keeps both.
        const { latinBold, tc } = FORM_FONTS;
        const officeFonts = watchFonts(office);
        await waitForQuiet(office);
        await office.goto(`${fixture.appOrigin}/src/styles.css`);
        await forgetFonts(office);
        const restarted = officeFonts.mark();
        await office.goto(`${fixture.appOrigin}/app/`);
        await waitForCaseWorkspace(office, sample.reference, ARRIVAL_MS);
        await watchAlerts(office);
        await openCaseTab(office, "overview");
        await waitForKeptFonts(office, [latinBold, tc]);
        assert.deepEqual(
          officeFonts.since(restarted),
          { [fontName(latinBold)]: 1, [fontName(tc)]: 1 },
          "the office's window did not load this form's fonts ahead, once each",
        );
        await forgetFonts(office);
        const mendFont = await spoilFont(office, tc);
        const saysBlank = (tab) =>
          waitFor(
            tab,
            "the Exit Form tab to name the blank Remarks",
            (wanted) => document.body?.textContent.startsWith(wanted) && document.querySelectorAll("button").length === 2,
            "A font could not be downloaded, so this Exit Form has blanks. Write in by hand: Remarks.",
            ARRIVAL_MS,
          );
        const pressInTab = (tab, name) => tab.getByRole("button", { name, exact: true }).click({ timeout: CLICK_MS });
        const blankTab = await pressIntoTab(office);
        await saysBlank(blankTab);
        assert.deepEqual(await keptFonts(office), [fontName(latinBold)], "a font with the wrong bytes was kept");
        await shoot(blankTab, "exit-form-blanks");
        const withBlank = await exitFormText(await pdfFromTab(blankTab, () => pressInTab(blankTab, "Open the form")));
        assert.equal(withBlank.pages, 1, "the Exit Form with a blank is not one page");
        assert.ok(withBlank.text.includes(printedName.replaceAll(" ", "")), "the Exit Form with a blank does not print the name");
        assert.ok(!withBlank.text.includes(PRINTED_REMARKS), "the Exit Form printed Remarks without their font");
        assert.ok(!withBlank.text.includes("SIT:e-filed"), "the Exit Form printed part of the Remarks");
        await blankTab.close();

        // Try again, once the font can be had, makes the whole form in the same tab.
        const secondTab = await pressIntoTab(office);
        await saysBlank(secondTab);
        await mendFont();
        const openTabs = office.context().pages().length;
        const wholeForm = await pdfFromTab(secondTab, () => pressInTab(secondTab, "Try again"));
        assert.equal(office.context().pages().length, openTabs, "Try again opened another tab");
        const whole = await exitFormText(wholeForm);
        assert.equal(whole.pages, 1, "the Exit Form is not one page");
        for (const wanted of [printedName, `SIT: e-filed; ${PRINTED_REMARKS}`])
          assert.ok(whole.text.includes(wanted.replaceAll(" ", "")), `the Exit Form does not print ${JSON.stringify(wanted)}`);
        await secondTab.close();
        await keepPicture("exit-form-printed", await exitFormPicture(office.context(), fixture.appOrigin, wholeForm));
        exitForm.blanks = "the tab named Remarks; Open the form left them blank; Try again printed them, in the same tab";

        assert.ok(expected.earlier_review_id, "this case has no earlier review attempt");
        assert.equal(await office.locator(`${buttonSelector}[data-review="${expected.earlier_review_id}"]`).count(), 0);

        await withBlockedPopup(office, async () => {
          await tryUnavailableReview(office, expected.earlier_review_id);
          const offered = await pressBlocked(office);
          await downloadExitForm(office, offered.link);

          const expiring = await pressBlocked(office);
          const offeredAt = Date.now();
          const other = seeded.review_approved;
          await openAllCases(office);
          await openCaseByReference(office, other.reference);
          await openCaseTab(office, "overview");
          await office.locator(`#case-panel-overview ${buttonSelector}`).waitFor({ state: "visible", timeout: ARRIVAL_MS });
          assert.equal(await office.locator(linkSelector).count(), 0, "another case displayed the offer");
          await openBoard(office, OFFICE_BOARD_HEADING);
          await openCaseByReference(office, sample.reference);
          await openCaseTab(office, "overview");
          assert.equal(await expiring.link.getAttribute("href"), expiring.url, "the offer was lost when returning to its case");

          // Wait for the production timer and verify that it revokes the address
          // as well as withdrawing the unused offer.
          await waitFor(
            office,
            "the unused Exit Form address to be revoked",
            (url) => window.__vitallyExitForm.revoked.includes(url),
            expiring.url,
            65_000,
          );
          assert.ok(Date.now() - offeredAt >= 55_000, "the Exit Form address expired before its advertised lifetime");
          await expiring.link.waitFor({ state: "detached", timeout: ARRIVAL_MS });
          const regenerated = await pressBlocked(office);
          assert.notEqual(regenerated.url, expiring.url);
          await downloadExitForm(office, regenerated.link);
        });

        const volunteerAccount = await fixture.database.staff({
          key: "exit_form_volunteer",
          name: "Riley Cruz",
          capabilities: ["prepare"],
        });
        const volunteer = volunteerWin.page;
        const volunteerFonts = watchFonts(volunteer);
        await loginTestUser({
          page: volunteer,
          actor: { key: "exit_form_volunteer", email: volunteerAccount.email, userId: volunteerAccount.userId },
          fixture,
          heading: WORK_BOARD_HEADING,
        });
        // A new window keeps no fonts and loads this form's ahead. Pressed while
        // the Chinese one is on its way, the button waits for that same
        // download, and the tab says how large it is.
        const heldFont = await holdFont(volunteer, tc);
        await openCaseByReference(volunteer, sample.reference);
        await openCaseTab(volunteer, "overview");
        await heldFont.asked();
        const waitingTab = await pressIntoTab(volunteer);
        await waitFor(
          waitingTab,
          "the Exit Form tab to name the size of the download",
          (wanted) => document.body?.textContent.trim() === wanted,
          "Preparing the Exit Form… This device is downloading fonts for the first time (about 4 MB). On slow Wi-Fi this can take a few minutes.",
          ARRIVAL_MS,
        );
        const shared = await exitFormText(await pdfFromTab(waitingTab, heldFont.release));
        assert.ok(shared.text.includes(PRINTED_REMARKS), "the Exit Form pressed during the download does not print the Remarks");
        await waitingTab.close();
        assert.deepEqual(
          volunteerFonts.since(0),
          { [fontName(latinBold)]: 1, [fontName(tc)]: 1, "exit-form-labels.ttf": 1 },
          "a press while a font was loading ahead asked for it again",
        );
        exitForm.pressedWhileLoading = "one request for each font; the tab said about 4 MB";
        const contactCard = volunteer.locator("#case-panel-intake .contact-card");
        assert.ok((await contactCard.textContent()).includes(CONTACT_NOT_SHOWN), "the volunteer sees contact details");
        assert.equal(await contactCard.locator(".phone-full").count(), 0);
        assert.doesNotMatch(await volunteer.locator("#app").textContent(), SAMPLE_PHONE, "the unassigned volunteer saw a full phone number");
        await withBlockedPopup(volunteer, async () => {
          const offered = await pressBlocked(volunteer);
          await downloadExitForm(volunteer, offered.link);
          const abandoned = await pressBlocked(volunteer);
          await clickAction(volunteer, "sign-out");
          await waitForText(volunteer, "Sign in with your email", RENDER_MS);
          assert.equal(await volunteer.locator(linkSelector).count(), 0, "the offer outlived the originating user");
          assert.equal(await volunteer.evaluate((url) => window.__vitallyExitForm.revoked.includes(url), abandoned.url), true);
        });

        assert.equal(await client.locator(buttonSelector).count(), 0, "the client was offered an Exit Form");
        await withBlockedPopup(client, () => tryUnavailableReview(client, expected.review_id));

        const after = await caseById(fixture, sample.id);
        assert.equal(after.stage, before.stage, "making the Exit Form moved the case");
        assert.equal(after.revision, before.revision, "making the Exit Form changed the case");
        exitForm.downloaded = filename;
        exitForm.expiration = "expired address revoked and a fresh PDF downloaded";
        exitForm.unassignedVolunteer = "downloaded without contact details; sign-out revoked the outstanding offer";
        exitForm.isolation = "older review and client action opened nothing; another case had no offer";
        await openBoard(office, OFFICE_BOARD_HEADING);
        evidence.story.exitForm = exitForm;
      } finally {
        await volunteerWin.context.close();
      }
    });

    let loopKit = null;
    await phase("the office records signing and e-filing, and the client sees each step", async () => {
      // The class case's approval settled the reviewer's call itself, so the
      // office never records one; its go-over task holds the signature back
      // until it is resolved. The seeded review_approved case is a
      // questionnaire Yes approval, so its row offers the mark.
      const approved = await caseById(fixture, classCase.id);
      assert.equal(approved.stage, "review_approved");
      assert.equal(await eventCount(fixture, classCase.id, "RECORD_REVIEW_CONTACT"), 0);
      const callPending = seeded.review_approved;
      assert.ok(callPending, "the seeded review_approved case is missing");
      // The dialogs name the client as the case page does: first and last name.
      const clientName = [approved.answers?.tp_first_name, approved.answers?.tp_last_name]
        .map((part) => String(part ?? "").trim())
        .filter(Boolean)
        .join(" ");
      assert.ok(clientName, "the class case has no client name for the dialogs to show");
      const queueRow = (kind, reference) => rowFor(staff, reference, { kind }).first();
      const dialogTitled = (title) =>
        waitFor(
          staff,
          `the dialog ${JSON.stringify(title)}`,
          (wanted) => document.querySelector(".modal #modal-title")?.textContent.trim() === wanted,
          title,
          ARRIVAL_MS,
        );
      const dialogText = async () =>
        (await staff.locator(".modal").innerText()).replace(/\s+/g, " ").trim();
      // Tick the dialog's required box (again, if a rebuild emptied it) and
      // press its confirm, repeating only when nothing moved on the server.
      const confirmMark = async (type, box, ready, arg, what, fill) =>
        record(
          type,
          await pressUntilEffect(staff, {
            press: async () => {
              await waitForQuiet(staff);
              // The dialog's own choices, filled again if a rebuild emptied them.
              if (fill) await fill();
              await waitForQuiet(staff);
              if (!(await staff.locator(`#${box}`).isChecked())) await tickBox(staff, box);
              await waitForQuiet(staff);
              await staff
                .locator(`.modal button[type="submit"][data-case-action="${type}"]`)
                .click({ timeout: CLICK_MS });
            },
            ready,
            arg,
            what,
            safeToRepeat: await unmovedSince(classCase.id),
          }),
        );
      const toastSaid = (text) =>
        waitFor(
          staff,
          `the toast ${JSON.stringify(text)}`,
          (wanted) => (window.__vitallyAlerts ?? []).some((line) => line.startsWith("toast:") && line.includes(wanted)),
          text,
          ARRIVAL_MS,
        );

      await use("siteCoordinator");
      await openBoard(staff, OFFICE_BOARD_HEADING);

      // ---- The seeded review_approved case: its call is settled, nothing to go over
      const pendingRow = queueRow("signing", callPending.reference);
      await pendingRow.waitFor({ state: "visible", timeout: RENDER_MS });
      assert.equal(
        (await pendingRow.locator(".queue-needed").innerText()).trim(),
        "Waiting for the client to sign.",
      );
      assert.equal(
        await pendingRow.locator('[data-action="open-mark-ready-to-efile"]').count(),
        1,
        "the approved sample does not offer Mark ready to e-file",
      );

      // ---- A Yes approval is not held up: the short case may be marked now --
      const shortCase = seeded.review_ready;
      const shortRow = queueRow("signing", shortCase.reference);
      await shortRow.waitFor({ state: "visible", timeout: RENDER_MS });
      assert.equal(
        (await shortRow.locator(".queue-needed").innerText()).trim(),
        "Waiting for the client to sign.",
      );
      assert.equal(
        await shortRow.locator('[data-action="open-mark-ready-to-efile"]').count(),
        1,
        "a Yes approval's signing row does not offer Mark ready to e-file",
      );

      // ---- The class case waits for the office to go over the return: only its Call the client row shows
      // Its Call the client row opens the go-over task, whose contact form
      // starts with the purpose already chosen.
      const goOverRow = queueRow("call", classReference);
      await goOverRow.waitFor({ state: "visible", timeout: RENDER_MS });
      assert.equal(
        await queueRow("signing", classReference).count(),
        0,
        "Follow-ups listed a Signing row while the go-over was open",
      );
      assert.match(await goOverRow.locator(".kind-pill").innerText(), /Call the client/);
      await waitForQuiet(staff);
      await goOverRow.locator('[data-action="open-log-call"]').click({ timeout: CLICK_MS });
      const goOverDrawer = staff.locator(".modal.office-drawer");
      await goOverDrawer.waitFor({ state: "visible", timeout: ARRIVAL_MS });
      const goOverForm = goOverDrawer.locator("form.contact-form[data-followup-id]").first();
      await goOverForm.waitFor({ state: "visible", timeout: RENDER_MS });
      assert.ok(
        (await goOverDrawer.innerText()).includes("Go over the return with the client"),
        "the drawer does not show the go-over task",
      );
      const goOverTaskId = await goOverForm.getAttribute("data-followup-id");
      const goOverScope = `contact-task-${goOverTaskId}`;
      assert.equal(
        await staff.locator(`[id="field-${goOverScope}-purpose"]`).inputValue(),
        "go_over_return",
        "the go-over task's contact does not start with Go over tax return",
      );
      const GO_OVER_NOTE = "Went over the fictional return with the client.";
      record(
        "Log contact (go-over task)",
        await pressUntilEffect(staff, {
          press: async () => {
            await waitForQuiet(staff);
            await chooseContact(goOverForm, goOverScope, "outcomeVoice", "reached");
            await chooseContact(goOverForm, goOverScope, "withWhom", "client");
            await (await fieldByLabel(goOverForm, "Note", "Log contact")).fill(GO_OVER_NOTE, { timeout: CLICK_MS });
            await staff.locator(`[id="field-${goOverScope}-submit"]`).click({ timeout: CLICK_MS });
          },
          ready: (note) =>
            [...document.querySelectorAll(".modal.office-drawer .contact-task-list li")].some((entry) =>
              entry.textContent.includes(note),
            ),
          arg: GO_OVER_NOTE,
          what: "the go-over contact under the drawer's Contacts so far",
          safeToRepeat: await contactLogUnmoved(classCase.id),
        }),
      );
      assert.equal(
        (
          await one(fixture, "select purpose from public.contact_log where case_id=$1 and note=$2", [
            classCase.id,
            GO_OVER_NOTE,
          ])
        )?.purpose,
        "go_over_return",
      );
      // Logging a contact never resolves the task: the case still has no Signing row.
      assert.equal(
        await one(fixture, "select status from public.admin_followups where id=$1", [goOverTaskId]).then(
          (task) => task.status,
        ),
        "open",
      );
      record(
        "RESOLVE_FOLLOWUP (go-over task)",
        await submitCaseFormUntil(
          staff,
          "RESOLVE_FOLLOWUP",
          { "How it ended": "reached", "What the office concluded": "Went over the fictional return." },
          {
            ready: () => document.querySelector(".modal") === null,
            what: "the go-over drawer to close after the task is resolved",
            safeToRepeat: async () =>
              (await one(fixture, "select status from public.admin_followups where id=$1", [goOverTaskId])).status ===
              "open",
          },
        ),
      );
      assert.equal((await caseById(fixture, classCase.id)).stage, "review_approved");
      // Once the office has gone over the return, the client is told how to sign
      // (the reviewer chose the portal), not that the return will be gone over.
      assert.equal(
        (await one(fixture, "select signing_plan from public.cases where id=$1", [classCase.id])).signing_plan,
        "portal",
      );
      await waitForText(
        client,
        "Your return has been checked. Please e-sign Form 8879 in the TaxSlayer Customer Portal. Your return can't be filed until you sign.",
        ARRIVAL_MS,
      );

      // ---- 1–2. Mark ready to e-file, from the class case's signing row ---
      const signingRow = queueRow("signing", classReference);
      await waitFor(
        staff,
        "the class case's signing row to offer Mark ready to e-file",
        (wanted) =>
          [...document.querySelectorAll('tr.queue-row[data-kind="signing"]')].some(
            (row) =>
              row.querySelector("button.board-reference")?.dataset.reference === wanted &&
              Boolean(row.querySelector('[data-action="open-mark-ready-to-efile"]')),
          ),
        classReference,
        ARRIVAL_MS,
      );
      assert.equal(
        (await signingRow.locator(".queue-needed").innerText()).trim(),
        "Waiting for the client to sign.",
      );
      const markReady = signingRow.locator('[data-action="open-mark-ready-to-efile"]');
      assert.equal((await markReady.innerText()).trim(), "Mark ready to e-file…");
      await waitForQuiet(staff);
      await markReady.click({ timeout: CLICK_MS });
      await dialogTitled("Mark ready to e-file?");
      const readyDialog = await dialogText();
      assert.ok(
        readyDialog.includes(`Mark ${classReference} for ${clientName} as ready to e-file?`),
        `the dialog does not name the client and the reference: ${readyDialog.slice(0, 200)}`,
      );
      // The case was read in place: still on the queue, nothing sent yet.
      assert.equal(await staff.locator("#office-queue-title").count(), 1, "the mark left the queue");
      assert.equal((await caseById(fixture, classCase.id)).stage, "review_approved");
      await confirmMark(
        "MARK_READY_TO_EFILE",
        "field-ready-efile-confirmed",
        (wanted) =>
          !document.querySelector(".modal") &&
          [...document.querySelectorAll('tr.queue-row[data-kind="efiling"]')].some(
            (row) => row.querySelector("button.board-reference")?.dataset.reference === wanted,
          ),
        classReference,
        "the class case's row to move to E-filing",
      );
      assert.equal((await caseById(fixture, classCase.id)).stage, "ready_to_efile");
      assert.equal(await eventCount(fixture, classCase.id, "MARK_READY_TO_EFILE"), 1);
      await toastSaid("Marked ready to e-file. The client was told.");
      await waitFor(
        staff,
        "the keyboard on the queue's title after the confirm",
        () => document.activeElement?.id === "office-queue-title",
        undefined,
        RENDER_MS,
      );
      assert.equal(
        (await queueRow("efiling", classReference).locator(".queue-needed").innerText()).trim(),
        "Ready to e-file.",
      );
      await waitForBadge(client, "Ready");
      await waitForText(client, "Your return is ready. PCDC will take the next step.");
      await waitForHistoryLine(
        client,
        "PCDC recorded that your return is ready. PCDC will take the next step.",
      );

      // ---- 3. Mark e-filed, from the case page ---------------------------
      await openCaseByReference(staff, classReference);
      await waitForBadge(staff, "Ready to e-file");
      await revealCaseControl(staff, '[data-action="open-mark-efiled"]');
      await clickAction(staff, "open-mark-efiled");
      await dialogTitled("Mark e-filed?");
      const efiledDialog = await dialogText();
      assert.ok(
        efiledDialog.includes(`Mark ${classReference} for ${clientName} as e-filed?`),
        `the dialog does not name the client and the reference: ${efiledDialog.slice(0, 200)}`,
      );
      assert.equal((await caseById(fixture, classCase.id)).stage, "ready_to_efile");
      // A first filing offers the four combinations; PCDC e-filed both.
      assert.equal(await staff.locator('.modal input[name="filing-combination"]').count(), 4);
      await confirmMark(
        "MARK_EFILED",
        "field-efiled-confirmed",
        (wanted) =>
          !document.querySelector(".modal") &&
          document.querySelector(".lifecycle-stage")?.textContent.trim() === wanted,
        "Both e-filed",
        "the case page's stage to read Both e-filed",
        () => staff.locator("#field-efiled-filing-combination-both_efile").check({ timeout: CLICK_MS }),
      );
      const efiled = await caseById(fixture, classCase.id);
      assert.equal(efiled.stage, "efiled");
      assert.equal(efiled.preparer_id, preparerId);
      assert.equal(efiled.reviewer_id, reviewerId);
      assert.equal(await eventCount(fixture, classCase.id, "MARK_EFILED"), 1);
      await toastSaid("Marked e-filed. The client was told.");
      assert.equal(
        await staff.locator('[data-action="open-mark-efiled"], [data-action="open-mark-ready-to-efile"]').count(),
        0,
        "an e-filed case still offers a mark",
      );

      // ---- 4. The client's page: Filing current, E-filed, two lines ------
      const steps = () =>
        client.evaluate(() =>
          [...document.querySelectorAll(".progress-steps > div")].map((step) => ({
            status: step.className,
            label: step.querySelector("small")?.textContent.trim() ?? null,
          })),
        );
      await waitForBadge(client, "E-filed");
      await waitFor(
        client,
        "the e-filed message",
        (wanted) => document.querySelector(".status-explanation")?.textContent.trim() === wanted,
        "Your federal and Pennsylvania returns were e-filed. The IRS and Pennsylvania will each confirm whether they are accepted.",
        ARRIVAL_MS,
      );
      assert.deepEqual(await steps(), [
        { status: "done", label: "Intake" },
        { status: "done", label: "Preparation" },
        { status: "done", label: "Review" },
        { status: "done", label: "Signing" },
        { status: "current", label: "Filing" },
      ]);
      await waitForHistoryLine(
        client,
        "PCDC recorded that your return is ready. PCDC will take the next step.",
      );
      await waitForHistoryLine(client, "PCDC e-filed your return.");
      await shoot(client, "progress-efiled");

      // ---- 5. Once more in 简体, then back to English --------------------
      const clientLang = (wanted) =>
        waitFor(client, `<html lang> to be ${wanted}`, (code) => document.documentElement.lang === code, wanted, ARRIVAL_MS);
      await waitForQuiet(client);
      await client.locator('[data-action="set-language"][data-value="zh-Hans"]').click({ timeout: CLICK_MS });
      await clientLang("zh-Hans");
      await waitForBadge(client, "已电子递交");
      assert.equal(sentence("PCDC e-filed your return.", "zh-Hans"), "PCDC 已电子递交您的报税表。");
      await waitForHistoryLine(client, "PCDC 已电子递交您的报税表。");
      await waitForHistoryLine(client, "PCDC 已记录您的报税表已准备好。PCDC 会进行下一步。");
      assert.equal(
        await client.evaluate(() => document.querySelector(".status-explanation")?.textContent.trim() ?? null),
        "您的联邦和宾州报税表已电子递交。国税局和宾州税务局会分别确认是否接受。",
      );
      assert.equal(
        await client.evaluate(() => document.querySelector(".progress-steps > div.current small")?.textContent.trim() ?? null),
        "递交",
      );
      await waitForQuiet(client);
      await client.locator('[data-action="set-language"][data-value="en"]').click({ timeout: CLICK_MS });
      await clientLang("en");
      await waitForBadge(client, "E-filed");
      evidence.story.signingAndFiling =
        "marked ready to e-file from Follow-ups and e-filed (both returns e-filed) from the case page, each behind its confirmation; the client saw Ready, then E-filed, in English and 简体";
      loopKit = { queueRow, dialogTitled, dialogText, confirmMark, clientLang };
    });

    await phase("a rejection is fixed, signed again and filed again until the case is complete", async () => {
      const { queueRow, dialogTitled, dialogText, confirmMark, clientLang } = loopKit;
      // ---- 6. The rejection loop: result, fix, sign again, file again -----
      // Dates are PCDC's day (US Eastern), which is also the filing day.
      const filingDay = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
      const REJECT_CODE = "IND-031-04";
      const FIX_NOTE = "Site coordinator to correct the dependent's date of birth in TaxSlayer";
      const badgeIs = (wanted) =>
        !document.querySelector(".modal") && document.querySelector(".lifecycle-stage")?.textContent.trim() === wanted;
      const poolTabShows = async (tab, reference) => {
        await openAllCases(staff);
        await choosePoolStage(staff, { phase: tab });
        await waitFor(
          staff,
          `All cases to list ${reference} under its ${tab} stages`,
          ([wanted, label]) =>
            document.querySelector("#menu-filter-poolStage.is-on")?.textContent.trim() === label &&
            Boolean(document.querySelector(`tr.pool-row [data-reference="${wanted}"]`)),
          [reference, poolPhaseName(tab)],
          RENDER_MS,
        );
      };
      const clientSays = (text) =>
        waitFor(
          client,
          `the status panel reading ${JSON.stringify(text)}`,
          (wanted) => document.querySelector(".status-explanation")?.textContent.trim() === wanted,
          text,
          ARRIVAL_MS,
        );

      // Record filing result: federal accepted, state rejected. The staff
      // window is still on the case page.
      await revealCaseControl(staff, '[data-action="open-record-filing-result"]');
      await clickAction(staff, "open-record-filing-result");
      await dialogTitled("Record the filing result?");
      await confirmMark(
        "RECORD_FILING_RESULT",
        "field-filing-result-confirmed",
        badgeIs,
        "Rejected",
        "the case page's Rejected badge",
        async () => {
          await staff.locator("#field-filing-result-federal").selectOption("accepted", { timeout: CLICK_MS });
          await staff.locator("#field-filing-date-federal").fill(filingDay, { timeout: CLICK_MS });
          await staff.locator("#field-filing-result-state").selectOption("rejected", { timeout: CLICK_MS });
          await staff.locator("#field-filing-date-state").fill(filingDay, { timeout: CLICK_MS });
          await staff.locator("#field-filing-code-state").fill(REJECT_CODE, { timeout: CLICK_MS });
          await staff.locator("#field-filing-fix-note").fill(FIX_NOTE, { timeout: CLICK_MS });
        },
      );
      assert.equal((await caseById(fixture, classCase.id)).stage, "rejected");
      assert.equal(await eventCount(fixture, classCase.id, "RECORD_FILING_RESULT"), 1);
      // The Filing panel: the code, the note, who wrote it.
      const filingPanelText = async () =>
        (await staff.locator(".filing-panel").innerText()).replace(/\s+/g, " ").trim();
      const panel = await filingPanelText();
      assert.ok(panel.includes(REJECT_CODE), `the Filing panel does not show the code: ${panel}`);
      assert.ok(panel.includes(FIX_NOTE), `the Filing panel does not show the fix note: ${panel}`);

      // The pool's Needs attention tab, and Follow-ups' Rejected row with the note.
      await poolTabShows("attention", classReference);
      await openBoard(staff, OFFICE_BOARD_HEADING);
      const rejectedRow = queueRow("rejected", classReference);
      await rejectedRow.waitFor({ state: "visible", timeout: RENDER_MS });
      const rejectedText = (await rejectedRow.locator(".queue-needed").innerText()).replace(/\s+/g, " ").trim();
      assert.ok(
        rejectedText.includes("Rejected: contact the client to fix and sign again.") && rejectedText.includes(FIX_NOTE),
        `the Rejected row does not read right: ${rejectedText}`,
      );

      // The client, in 简体: the sentence, and no code.
      await waitForQuiet(client);
      await client.locator('[data-action="set-language"][data-value="zh-Hans"]').click({ timeout: CLICK_MS });
      await clientLang("zh-Hans");
      await clientSays(
        "国税局已接受您的联邦报税表。您的宾州报税表需要更正后才能被接受。PCDC 会就更正事宜联系您。",
      );
      assert.ok(
        !(await client.evaluate(() => document.body.innerText)).includes(REJECT_CODE),
        "the client page shows the reject code",
      );
      await waitForQuiet(client);
      await client.locator('[data-action="set-language"][data-value="en"]').click({ timeout: CLICK_MS });
      await clientLang("en");

      // Return to signing.
      await openCaseByReference(staff, classReference);
      await revealCaseControl(staff, '[data-action="open-return-to-signing"]');
      await clickAction(staff, "open-return-to-signing");
      await dialogTitled("Return to signing?");
      assert.ok((await dialogText()).includes("The fix is done."));
      await confirmMark(
        "RETURN_TO_SIGNING",
        "field-return-to-signing-confirmed",
        badgeIs,
        "Ready to exit",
        "the case page's Ready to exit badge",
        // The corrected Pennsylvania values, with the method planned for it.
        () => fillReturnGroup(staff, "state", { method: "paper", result: "refund", amount: "88.00", refundBy: "check" }),
      );
      assert.equal((await caseById(fixture, classCase.id)).stage, "review_approved");
      // The approval said No to going over the return, so the office's go-over
      // was passed to the first signing and "Your next step" says so. That panel
      // is on the volunteer case page, so read it in the Reviewer's window.
      await use("reviewer", classReference);
      await waitFor(
        staff,
        "the next step to place the go-over at the first signing",
        (wanted) => document.querySelector(".panel.next-step")?.innerText.includes(wanted),
        "At the first signing, going over the return with the client was passed to the office. It isn't gone over again.",
        ARRIVAL_MS,
      );
      assert.equal(
        await staff.evaluate(() =>
          document
            .querySelector(".panel.next-step")
            .innerText.includes("The office will go over the return with the client."),
        ),
        false,
        "the next step still says the office will go over the return",
      );
      assert.equal(
        Number(
          (
            await one(
              fixture,
              "select count(*)::int as n from public.admin_followups where case_id=$1 and purpose='go_over_return'",
              [classCase.id],
            )
          ).n,
        ),
        1,
      );
      // Back to the Site Coordinator's window, on the case page it was on.
      await use("siteCoordinator", classReference);
      await poolTabShows("signing", classReference);
      await openBoard(staff, OFFICE_BOARD_HEADING);
      await waitFor(
        staff,
        "the signing row to say the client signs again",
        (wanted) =>
          [...document.querySelectorAll('tr.queue-row[data-kind="signing"]')].some(
            (row) =>
              row.querySelector("button.board-reference")?.dataset.reference === wanted &&
              row.querySelector(".queue-needed")?.textContent.trim() === "Waiting for the client to sign again.",
          ),
        classReference,
        ARRIVAL_MS,
      );
      await clientSays(
        "PCDC corrected your return. Please sign it again so PCDC can file it. PCDC will contact you to arrange this.",
      );
      await waitForHistoryLine(client, "PCDC corrected your return. You need to sign it again.");

      // Mark ready to e-file: the second signing.
      await waitForQuiet(staff);
      await queueRow("signing", classReference)
        .locator('[data-action="open-mark-ready-to-efile"]')
        .click({ timeout: CLICK_MS });
      await dialogTitled("Mark ready to e-file?");
      assert.ok(
        (await dialogText()).includes("This is the client's second signing"),
        "the dialog does not say this is the second signing",
      );
      await confirmMark(
        "MARK_READY_TO_EFILE",
        "field-ready-efile-confirmed",
        (wanted) =>
          !document.querySelector(".modal") &&
          [...document.querySelectorAll('tr.queue-row[data-kind="efiling"]')].some(
            (row) => row.querySelector("button.board-reference")?.dataset.reference === wanted,
          ),
        classReference,
        "the class case's row to move to E-filing again",
      );
      assert.equal((await caseById(fixture, classCase.id)).stage, "ready_to_efile");

      // Mark e-filed again: only the PA-40 is offered; file it on paper.
      await openCaseByReference(staff, classReference);
      await revealCaseControl(staff, '[data-action="open-mark-efiled"]');
      await clickAction(staff, "open-mark-efiled");
      await dialogTitled("Mark e-filed?");
      assert.equal(await staff.locator('.modal input[name="filing-combination"]').count(), 0);
      assert.equal(await staff.locator('.modal input[name="method-federal"]').count(), 0);
      assert.equal(await staff.locator('.modal input[name="method-state"]').count(), 2);
      // The method planned at Return to signing starts chosen.
      assert.equal(
        await staff.locator("#field-efiled-method-state-paper").isChecked(),
        true,
        "Mark e-filed did not preselect the planned paper method",
      );
      assert.equal(await staff.locator("#field-efiled-method-state-efile").isChecked(), false);
      assert.ok(
        (await dialogText()).includes("Federal return: accepted. Nothing to file again."),
        "the dialog does not list the accepted federal return as done",
      );
      await confirmMark(
        "MARK_EFILED",
        "field-efiled-confirmed",
        badgeIs,
        "Accepted, PA on paper",
        "the case page's Accepted, PA on paper badge",
        () => staff.locator("#field-efiled-method-state-paper").check({ timeout: CLICK_MS }),
      );
      // Nothing e-filed waits, so the case goes straight to Accepted: no
      // second Record filing result.
      assert.equal((await caseById(fixture, classCase.id)).stage, "accepted");
      assert.equal(await eventCount(fixture, classCase.id, "RECORD_FILING_RESULT"), 1);
      await poolTabShows("done", classReference);

      // The client: Ready to mail, the PA handover sentence and both refund
      // sites as plain text.
      const PA_HANDOVER =
        "PCDC gave your Pennsylvania return on paper to you or the person you sent. If it isn't signed yet, sign it, then mail it yourself. A reply can take about 3 months after you mail it.";
      await waitForBadge(client, "Ready to mail");
      await waitFor(
        client,
        "the handover sentence and the refund sites in the status panel",
        (handover) => {
          const text = document.querySelector(".status-explanation")?.textContent ?? "";
          return text.includes(handover) && text.includes("irs.gov/refunds") && text.includes("mypath.pa.gov");
        },
        PA_HANDOVER,
        ARRIVAL_MS,
      );
      assert.equal(await client.locator(".status-explanation a").count(), 0, "a refund site is a link");
      await waitForHistoryLine(client, PA_HANDOVER);
      evidence.story.rejectionLoop =
        "both e-filed, federal accepted and state rejected, returned to signing, ready again, the state return given to the client on paper, Accepted, PA on paper; the client read each step";
    });

    // -----------------------------------------------------------------------
    // Regressions
    // -----------------------------------------------------------------------

    const staffB = await openWindow(staffEngine);
    const clientB = await openWindow(clientEngine);
    storyWindows.clientB = clientB;
    const draftWin = await openWindow(clientEngine);

    await phase("two simultaneous claims leave exactly one owner", async () => {
      const target = seeded.preparation_ready;
      // A second window of the Preparer's own account.
      await loginTestUser({
        page: staffB.page,
        actor: fixture.actor("preparer"),
        fixture,
        heading: WORK_BOARD_HEADING,
      });
      await watchAlerts(staffB.page);
      await use("preparer");
      await openBoard(staff, WORK_BOARD_HEADING);
      await openCaseByReference(staff, target.reference);
      await openCaseByReference(staffB.page, target.reference);
      const before = await caseById(fixture, target.id);
      assert.equal(before.stage, "preparation_ready");
      assert.equal(before.preparer_id, null);
      const windows = [staff, staffB.page];
      const names = ["the Preparer's window", "the Preparer's second window"];
      // What the winner's own reply draws, as the recorder writes it.
      const CLAIMED = "toast: This case is yours to prepare.";
      // One look at a window: whether it shows a refusal and the Preparer row
      // now, and what it recorded since its mark.
      const look = (page, from) =>
        page.evaluate(
          ({ from, refusal, preparer }) => {
            const refuses = new RegExp(refusal.source, refusal.flags);
            return {
              refusalOnScreen: [...document.querySelectorAll('[role="alert"]')].some((node) =>
                refuses.test(node.innerText.replace(/\s+/g, " ").trim()),
              ),
              preparerShown: [...document.querySelectorAll(".staff-header .case-person")].some(
                (row) =>
                  row.querySelector("span")?.textContent.trim() === "Preparer" &&
                  row.querySelector("b")?.textContent.trim() === preparer,
              ),
              since: (window.__vitallyAlerts ?? []).slice(from),
            };
          },
          {
            from,
            refusal: { source: REFUSAL_NOTICE.source, flags: REFUSAL_NOTICE.flags },
            // Both windows are the Preparer's own.
            preparer: "You",
          },
        );
      // The recorder writes words each time they appear, and words still on
      // screen at the mark are not written again: so no toast and no refusal
      // may be showing when the mark is taken.
      for (const page of windows) await clearToast(page);
      for (const [index, page] of windows.entries()) {
        await waitFor(
          page,
          `${names[index]}'s toast to be gone before the claims`,
          () => !document.querySelector("#toast")?.textContent.trim(),
          undefined,
          RENDER_MS,
        );
        assert.equal(
          (await look(page, 0)).refusalOnScreen,
          false,
          `${names[index]} already shows a refusal before the claims: ${await alertText(page)}`,
        );
      }
      const mark = await Promise.all(
        windows.map(async (page) => ((await readAlerts(page)) ?? []).length),
      );
      // Both presses are dispatched on the controls themselves, with no
      // actionability wait in between: the winner's own change removes the
      // loser's button within a few tens of milliseconds, and waiting for a
      // control to settle would make this a sequence rather than a race. Each
      // one is a real click event through the real handler, and each reports
      // whether it found a live button to press.
      for (const page of windows) await waitForQuiet(page);
      const fired = await Promise.all(
        windows.map((page) =>
          page.evaluate(() => {
            const button = document.querySelector('[data-case-action="CLAIM_PREPARATION"]');
            if (!button || button.disabled) return false;
            button.click();
            return true;
          }),
        ),
      );
      assert.deepEqual(
        fired,
        [true, true],
        "both windows must press their own claim for this to be a race",
      );
      // Each window's own reply is waited for, not only the Preparer row. The
      // winner's change reaches both windows as a background re-read, which
      // can draw the row before either reply is drawn. The loser's refusal
      // stays on screen through those re-reads (the controller leaves
      // `state.error` alone for another window's change), so it is read on
      // screen as well as in the recorder.
      //
      // Settled when both windows show the Preparer row, exactly one shows a
      // refusal, that one recorded it since the mark, and the other recorded
      // its own claim toast since the mark. A refusal that never comes, or
      // comes in both, never settles.
      const settledOn = (looks) => {
        const refusing = looks.flatMap((view, index) => (view.refusalOnScreen ? [index] : []));
        if (refusing.length !== 1 || !looks.every((view) => view.preparerShown)) return null;
        const [loser] = refusing;
        const winner = 1 - loser;
        if (!looks[loser].since.some((line) => REFUSAL_NOTICE.test(line))) return null;
        if (!looks[winner].since.includes(CLAIMED)) return null;
        return { loser, winner };
      };
      let looks = [];
      let outcome = null;
      const settleBy = Date.now() + ARRIVAL_MS;
      while (!outcome && Date.now() < settleBy) {
        looks = await Promise.all(windows.map((page, index) => look(page, mark[index])));
        outcome = settledOn(looks);
        if (!outcome) await new Promise((resolve) => setTimeout(resolve, 150));
      }
      const counts = {
        events: await eventCount(fixture, target.id, "CLAIM_PREPARATION"),
        receipts: await receiptCount(fixture, target.id, "CLAIM_PREPARATION"),
        participants: await participantCount(fixture, target.id),
      };
      // Both windows' whole records and what they show, for any failure below.
      const report = async () =>
        JSON.stringify(
          await Promise.all(
            windows.map(async (page, index) => ({
              window: names[index],
              mark: mark[index],
              notices: await readAlerts(page),
              alert: await alertText(page),
              preparerShown: looks[index]?.preparerShown ?? null,
            })),
          ),
        );
      if (!outcome)
        assert.fail(
          `after ${ARRIVAL_MS}ms, the two windows never settled as one refused and one told the case is theirs, ` +
            `both showing the Preparer row. The database counted ${JSON.stringify(counts)}. The windows: ${await report()}`,
        );
      assert.deepEqual(counts, { events: 1, receipts: 1, participants: 1 });
      const { loser, winner } = outcome;
      // The winner was not refused: nothing recorded since its mark, and
      // nothing on screen now.
      const winnerNow = await look(windows[winner], mark[winner]);
      if (winnerNow.refusalOnScreen || winnerNow.since.some((line) => REFUSAL_NOTICE.test(line)))
        assert.fail(`${names[winner]} won the claim and was refused as well. The windows: ${await report()}`);
      const stillShowing = await Promise.all(windows.map((page) => alertText(page)));
      evidence.regressions.simultaneousClaims = {
        ...counts,
        winner: names[winner],
        loserSaw: looks[loser].since.find((line) => REFUSAL_NOTICE.test(line)).slice(0, 140),
        refusalStillOnScreen:
          stillShowing.filter((text) => REFUSAL_NOTICE.test(text ?? "")).length === 1,
      };
      assertConsoleQuiet(staffB, {
        name: "second staff window",
        allow: REFUSAL_LINES,
      });
      await staffB.context.close();
    });

    await phase("applicant B sees nothing of applicant A's case", async () => {
      await loginTestUser({ page: clientB.page, actor: applicantB, fixture });
      await waitForText(clientB.page, "No applications yet", RENDER_MS);
      await clientB.page
        .getByLabel("Application ID", { exact: true })
        .fill(classReference);
      await waitForQuiet(clientB.page);
      await clientB.page
        .getByRole("button", { name: "Find", exact: true })
        .click({ timeout: CLICK_MS });
      await waitForText(clientB.page, "We could not find that Application ID");
      assert.equal(
        await clientB.page.locator(".application-row").count(),
        0,
        "a stranger's application was listed",
      );

      // R62: the two denials no screen can express, through applicant B's own
      // authenticated client.
      const byId = await fixture.database.applicantB
        .from("cases")
        .select("id")
        .eq("id", classCase.id);
      const byReference = await fixture.database.applicantB
        .from("cases")
        .select("id")
        .eq("reference", classReference);
      assert.equal(byId.error, null);
      assert.equal(byReference.error, null);
      assert.deepEqual(byId.data, []);
      assert.deepEqual(byReference.data, []);
      const forged = await fixture.database.applicantB.rpc(
        "vitally_apply_action",
        applyArgs({
          caseId: classCase.id,
          revision: 1,
          type: "CLAIM_PREPARATION",
        }),
      );
      assert.ok(forged.error, "another applicant acted on a case that is not theirs");
      const otherCode = domainCode(forged.error);
      assert.ok(
        ["FORBIDDEN", "NOT_FOUND"].includes(otherCode),
        `unexpected refusal for another applicant's case: ${otherCode}`,
      );
      evidence.regressions.otherIdentity = {
        lookup: "not found, and nothing about the case is revealed",
        byId: "0 rows",
        byReference: "0 rows",
        action: otherCode,
      };
    });

    await phase("an applicant cannot forge a staff action on their own case", async () => {
      const actionId = randomUUID();
      const current = await caseById(fixture, classCase.id);
      const forged = await fixture.database.applicantA.rpc(
        "vitally_apply_action",
        applyArgs({
          actionId,
          caseId: classCase.id,
          revision: Number(current.revision),
          type: "VERIFY_INTAKE",
          payload: {
            // The class case is not an online one, so the three checks.
            checks: { phone: true, documents: true, in_scope: true },
          },
        }),
      );
      assert.ok(forged.error, "an applicant performed a staff action");
      assert.equal(domainCode(forged.error), "FORBIDDEN");
      assert.equal(await receiptsForActionId(fixture, actionId), 0);
      const after = await caseById(fixture, classCase.id);
      assert.equal(after.revision, current.revision);
      evidence.regressions.roleForgery = "FORBIDDEN, with no receipt and no revision moved";
    });

    await phase(
      "an offline action reports no success and its retry is the same action",
      async () => {
        const reference = await startApplication(clientB.page);
        const own = await caseByReference(fixture, reference);
        await clickAction(clientB.page, "continue-intake");
        await waitForSubstep(clientB.page, "before.ready");
        await clickAction(clientB.page, "fill-fictional");
        // The recorded first save, then a visits save, both online. The
        // Form 14446 consent opens the steps after "Before you start".
        await clickContinue(clientB.page);
        await waitForSubstep(clientB.page, "before.service");
        await consent14446(clientB.page);
        await railJump(clientB.page, "about.address");
        await waitForQuiet(clientB.page);
        const savedOnce = await caseById(fixture, own.id);
        const receiptsBefore = await receiptCount(fixture, own.id, "SAVE_ANSWERS");
        const city = clientB.page.locator("#field-client-addr_city");

        // Offline, and refused at the door. `setOffline` alone is enough in
        // Chrome — the request fails at once — but Firefox leaves it pending
        // indefinitely instead, and a save that never answers is a different
        // test from a save that fails. Aborting the API origin makes the
        // disconnect mean the same thing in both engines; `setOffline` still
        // does the rest of the work (`navigator.onLine`, the dropped socket,
        // and the `online` event that drives the recovery below).
        const apiTraffic = `${fixture.authOrigin}/**`;
        const refuse = (route) => route.abort();
        await clientB.context.route(apiTraffic, refuse);
        await clientB.context.setOffline(true);
        await city.fill(OFFLINE_CITY);
        await clickContinue(clientB.page);
        await waitForText(clientB.page, "No connection to the server.");
        await waitForText(clientB.page, "Not saved.");
        const offlineRow = await caseById(fixture, own.id);
        assert.equal(
          Number(offlineRow.revision),
          Number(savedOnce.revision),
          "an offline action reached the server",
        );
        assert.notEqual(offlineRow.answers.addr_city, OFFLINE_CITY);
        assert.equal(
          await receiptCount(fixture, own.id, "SAVE_ANSWERS"),
          receiptsBefore,
        );

        await clientB.context.unroute(apiTraffic, refuse);
        await clientB.context.setOffline(false);
        await clickAction(clientB.page, "retry-action");
        await waitForText(clientB.page, "Saved");
        await waitForTextGone(clientB.page, "No connection to the server.");
        const retried = await caseById(fixture, own.id);
        assert.equal(retried.answers.addr_city, OFFLINE_CITY);
        assert.equal(
          Number(retried.revision),
          Number(savedOnce.revision) + 1,
          "the retry was a second action, not the same one",
        );
        assert.equal(
          await receiptCount(fixture, own.id, "SAVE_ANSWERS"),
          receiptsBefore + 1,
        );
        evidence.regressions.offlineRetry = {
          offline: "the connection notice appeared and nothing was saved",
          retry: "one further receipt and one further revision",
        };
      },
    );

    await phase("a draft edited in two windows offers a choice, and keeps it", async () => {
      await clickAction(client, "open-applications");
      const reference = await startApplication(client);
      const draftCase = await caseByReference(fixture, reference);
      await clickAction(client, "continue-intake");
      await waitForSubstep(client, "before.ready");
      await clickAction(client, "fill-fictional");
      await clickContinue(client);
      await waitForSubstep(client, "before.service");
      await consent14446(client);
      await railJump(client, "about.address");
      await waitForQuiet(client);
      await client.locator("#field-client-addr_city").fill(MINE_CITY);

      // Another window of the same account — the one thing that can change a
      // client's own draft, because the office is refused it by design.
      await loginTestUser({ page: draftWin.page, actor: applicantA, fixture });
      await waitForQuiet(draftWin.page);
      await draftWin.page
        .locator(`.application-row:has-text("${reference}")`)
        .first()
        .click({ timeout: CLICK_MS });
      await waitForIntakeV2(draftWin.page);
      await railJump(draftWin.page, "about.address");
      await waitForQuiet(draftWin.page);
      await draftWin.page.locator("#field-client-addr_city").fill(OTHER_CITY);
      await draftWin.page.locator('#intake-v2-form button[type="submit"]').click({ timeout: CLICK_MS });
      await waitForSubstep(draftWin.page, "about.marital");

      await waitForText(client, "Someone else changed this application");
      // The conflict lists the city by its own wording, with both values.
      const rows = await client.evaluate(() =>
        [...document.querySelectorAll(".conflict-panel tbody tr")].map((row) => [
          row.querySelector("th")?.textContent.trim() ?? null,
          ...[...row.querySelectorAll("td")].map((cell) => cell.textContent.trim()),
        ]),
      );
      assert.deepEqual(
        rows.find((row) => row[0] === "City"),
        ["City", MINE_CITY, OTHER_CITY],
        `the conflict did not offer both cities: ${JSON.stringify(rows)}`,
      );
      await clickAction(client, "reconcile-mine");
      await waitForTextGone(client, "Someone else changed this application");
      assert.equal(await client.locator("#field-client-addr_city").inputValue(), MINE_CITY);
      await clickContinue(client);
      await waitForSubstep(client, "about.marital");
      const saved = await caseById(fixture, draftCase.id);
      assert.equal(saved.answers.addr_city, MINE_CITY);
      evidence.regressions.conflict = "REMOTE_CHANGED offered both answers; the chosen one saved";
      assertConsoleQuiet(draftWin, {
        name: "second applicant-A window",
        allow: REFUSAL_LINES,
      });
      await draftWin.context.close();
    });

    await phase("a draft saved with Save & exit comes back after signing in again", async () => {
      await clickAction(client, "open-applications");
      const reference = await startApplication(client);
      const own = await caseByReference(fixture, reference);
      await clickAction(client, "continue-intake");
      await waitForSubstep(client, "before.ready");
      await clickAction(client, "fill-fictional");
      await clickContinue(client);
      await waitForSubstep(client, "before.service");
      await consent14446(client);
      await railJump(client, "about.address");

      // Save and exit, sign out, come back as the same applicant, and open
      // the same application again from the list.
      await waitForQuiet(client);
      await client.locator("#field-client-addr_city").fill(RETURN_CITY);
      await clickAction(client, "save-exit");
      await waitForText(client, "My applications", RENDER_MS);
      assert.equal(
        (await caseById(fixture, own.id)).answers.addr_city,
        RETURN_CITY,
        "save and exit saved nothing",
      );
      await clickAction(client, "sign-out");
      await waitForText(client, "Sign in with your email", RENDER_MS);
      // A fresh document, because the auth module's resend cooldown lives in
      // the one it signed out of (Task 5A, note 3).
      await client.goto(`${fixture.appOrigin}/app/`);
      await loginTestUser({ page: client, actor: applicantA, fixture });
      await watchAlerts(client);
      await waitForQuiet(client);
      await client
        .locator(`.application-row:has-text("${reference}")`)
        .first()
        .click({ timeout: CLICK_MS });
      await waitForIntakeV2(client);
      await railJump(client, "about.address");
      assert.equal(
        await client.locator("#field-client-addr_city").inputValue(),
        RETURN_CITY,
        "the answers saved before signing out did not come back",
      );
      evidence.regressions.saveAndReturn =
        "saved, signed out, signed back in, reopened from the list with the same answers";
      // Left on the sub-step the second seed run's phase reads a field from.
    });

    await phase("a dialog takes the keyboard and gives it back", async () => {
      // Run while the client window is quiet: a dialog is about the keyboard,
      // and a page that is rebuilding itself is a different question (see the
      // second seed run's phase below, which measures exactly that).
      const where = () =>
        client.evaluate(() => ({
          inModal: Boolean(document.activeElement?.closest(".modal")),
          element: document.activeElement?.tagName ?? null,
          action: document.activeElement?.dataset?.action ?? null,
        }));
      const openWithKeyboard = async (action) => {
        const control = client.locator(`[data-action="${action}"]`).first();
        // Wait for stillness first: a rebuild replaces the control, and the
        // keyboard does not follow it (see the finding on `describeFocus`).
        await waitForQuiet(client);
        await control.focus();
        await waitFor(
          client,
          `the ${action} control to hold the keyboard`,
          (wanted) => document.activeElement?.dataset?.action === wanted,
          action,
          RENDER_MS,
        );
        const presses = await pressUntil(
          client,
          control,
          "Enter",
          () => Boolean(document.querySelector(".modal")),
          `the ${action} dialog`,
        );
        // The dialog moves the keyboard on the next animation frame, so this
        // waits for it rather than sampling — and reports rather than throws,
        // because whether it ever arrives is the measurement.
        const landed = await client
          .waitForFunction(
            () => Boolean(document.activeElement?.closest(".modal")),
            undefined,
            { timeout: 2_000, polling: 100 },
          )
          .then(() => true)
          .catch(() => false);
        return { presses, landed, focus: await where() };
      };
      const closeWithEscape = async (action) => {
        // Quiet again before the key: the focus this hands back is dropped by
        // any rebuild that arrives with it, which is the same finding as above
        // and not what this check is about.
        await waitForQuiet(client);
        await client.keyboard.press("Escape");
        await waitFor(
          client,
          `the ${action} dialog to close`,
          () => document.querySelector(".modal") === null,
          undefined,
          RENDER_MS,
        );
        await waitFor(
          client,
          `the ${action} dialog to give the keyboard back`,
          (wanted) => document.activeElement?.dataset?.action === wanted,
          action,
          RENDER_MS,
        );
      };

      // A dialog whose body carries controls: it takes the keyboard, keeps it
      // while Tab moves around inside, and hands it back on Escape.
      const regenerate = await openWithKeyboard("regenerate-fictional");
      assert.equal(
        regenerate.landed,
        true,
        `the dialog opened without taking the keyboard: ${JSON.stringify(regenerate.focus)}`,
      );
      // The page behind is inert; the dialog and the live regions are not, and
      // the toast (outside #app) never is (screen-states).
      const inertWhileOpen = await client.evaluate(() => ({
        stray: [...document.querySelector("#app").children]
          .filter(
            (child) =>
              !child.inert &&
              !["modal-backdrop", "connection-notice", "problem-banner"].some((name) =>
                child.classList.contains(name),
              ),
          )
          .map((child) => child.className || child.tagName),
        modalInert: Boolean(document.querySelector(".modal")?.closest("[inert]")),
        toastInert: Boolean(document.querySelector("#toast")?.closest("[inert]")),
      }));
      assert.deepEqual(inertWhileOpen.stray, [], "something behind the dialog can still be reached");
      assert.equal(inertWhileOpen.modalInert, false, "the dialog itself is inert");
      assert.equal(inertWhileOpen.toastInert, false, "the toast is inside something inert");
      // From the dialog itself (a click on its text), Shift+Tab stays inside.
      await client.evaluate(() => document.querySelector(".modal").focus());
      await client.keyboard.press("Shift+Tab");
      const fromContainer = await where();
      assert.equal(fromContainer.inModal, true, "Shift+Tab from the dialog itself left the dialog");
      await client.keyboard.press("Tab");
      const firstTab = await where();
      await client.keyboard.press("Tab");
      const secondTab = await where();
      assert.equal(firstTab.inModal, true, "Tab left the dialog");
      assert.equal(secondTab.inModal, true, "Tab left the dialog on the way round");
      await closeWithEscape("regenerate-fictional");
      const inertAfterClose = await client.evaluate(
        () => [...document.querySelector("#app").children].filter((child) => child.inert).length,
      );
      assert.equal(inertAfterClose, 0, "something stayed inert after the dialog closed");

      // A dialog whose body is only prose — the help dialog's one focusable
      // control is its own close button. It still has to take the keyboard
      // (Ruling R65), and Tab still has to stay inside it.
      const helpDialog = await openWithKeyboard("open-help");
      assert.equal(
        helpDialog.landed,
        true,
        `the help dialog opened without taking the keyboard: ${JSON.stringify(helpDialog.focus)}`,
      );
      assert.ok(
        CONTROLS.includes(helpDialog.focus.element),
        `the help dialog put the keyboard on ${helpDialog.focus.element} rather than on a control`,
      );
      await client.keyboard.press("Tab");
      const helpAfterTab = await where();
      assert.equal(helpAfterTab.inModal, true, "Tab left the help dialog");
      await closeWithEscape("open-help");

      evidence.regressions.dialogFocus = {
        result: "Escape closed both dialogs and the focus returned to the control that opened each",
        regenerate: {
          ...regenerate.focus,
          landed: regenerate.landed,
          presses: regenerate.presses,
        },
        afterTabInside: [firstTab.inModal, secondTab.inModal],
        inert: { whileOpen: inertWhileOpen, afterClose: inertAfterClose, shiftTabFromContainer: fromContainer },
        help: { ...helpDialog.focus, landed: helpDialog.landed, presses: helpDialog.presses },
        helpAfterTab,
      };
    });

    await phase("the sidebar peeks under a resting mouse and pins on a click", async () => {
      // The staff window, while it is quiet (spec 2026-10-04 §8). Above 800px
      // a pinned sidebar pushes the page, which step 6 measures; a screenshot
      // phase leaves the window at DESKTOP, but say so rather than assume it.
      const size = staff.viewportSize();
      if (size?.width !== DESKTOP.width || size?.height !== DESKTOP.height)
        await staff.setViewportSize(DESKTOP);
      const toggle = staff.locator(".sidebar-toggle");
      const sidebar = staff.locator("#app-sidebar");
      const sidebarState = (page) =>
        page.evaluate(() => {
          const shell = document.querySelector(".app-shell");
          const button = document.querySelector(".sidebar-toggle");
          return {
            peek: shell?.classList.contains("sidebar-peek") ?? null,
            hidden: document.querySelector("#app-sidebar")?.hidden ?? null,
            expanded: button?.getAttribute("aria-expanded") ?? null,
            label: button?.getAttribute("aria-label") ?? null,
            mainLeft: document.querySelector(".app-main")?.getBoundingClientRect().left ?? null,
          };
        });
      // In the page: does the sidebar read as `wanted` (any of its keys)?
      const SIDEBAR_IS = (wanted) => {
        const shell = document.querySelector(".app-shell");
        const button = document.querySelector(".sidebar-toggle");
        const now = {
          peek: shell?.classList.contains("sidebar-peek") ?? null,
          hidden: document.querySelector("#app-sidebar")?.hidden ?? null,
          expanded: button?.getAttribute("aria-expanded") ?? null,
          label: button?.getAttribute("aria-label") ?? null,
          onToggle: Boolean(document.activeElement?.matches(".sidebar-toggle")),
        };
        return Object.entries(wanted).every(([key, value]) => now[key] === value);
      };
      const waitSidebar = async (page, what, predicate, arg) => {
        try {
          await waitFor(page, what, predicate, arg, RENDER_MS);
        } catch (error) {
          error.message += ` The sidebar read: ${JSON.stringify(await sidebarState(page))}`;
          throw error;
        }
      };
      const PINNED = { peek: false, hidden: false, expanded: "true", label: "Hide the sidebar" };
      const COLLAPSED = { peek: false, hidden: true, expanded: "false", label: "Show the sidebar" };
      const PEEKING = { peek: true, hidden: false, expanded: "true", label: "Pin the sidebar open" };
      const centreOf = async (locator, what) => {
        const box = await locator.boundingBox();
        assert.ok(box, `${what} has no box to point at`);
        return [box.x + box.width / 2, box.y + box.height / 2];
      };
      const mouseOnToggle = async () => staff.mouse.move(...(await centreOf(toggle, "the toggle")));
      const mouseToPageCentre = async () => {
        const { width, height } = staff.viewportSize();
        await staff.mouse.move(width / 2, height / 2);
      };
      const peekWithMouse = async (when) => {
        await mouseOnToggle();
        await waitSidebar(staff, `the sidebar to peek ${when}`, SIDEBAR_IS, PEEKING);
      };
      const keyboardOnToggle = (what) =>
        waitSidebar(staff, what, SIDEBAR_IS, { onToggle: true });

      await waitForQuiet(staff);
      await mouseToPageCentre();
      const found = await sidebarState(staff);
      assert.equal(
        await staff.evaluate(SIDEBAR_IS, PINNED),
        true,
        `the phase expects the sidebar pinned open, as the story leaves it: ${JSON.stringify(found)}`,
      );
      const pinnedLeft = found.mainLeft;

      // 1. Collapse with no re-peek: the mouse is still on the toggle.
      await toggle.click({ timeout: CLICK_MS });
      await waitSidebar(staff, "the click to collapse the sidebar", SIDEBAR_IS, COLLAPSED);
      const collapsedLeft = (await sidebarState(staff)).mainLeft;
      // Testing that nothing happens: two close delays with the mouse resting.
      await staff.waitForTimeout(600);
      const afterCollapse = await sidebarState(staff);
      assert.equal(afterCollapse.peek, false, "the sidebar peeked again under the click that collapsed it");
      assert.equal(afterCollapse.hidden, true, "the collapsed sidebar is showing");

      // 2. Peek: off the toggle and back on, over the page without pushing it.
      await mouseToPageCentre();
      await peekWithMouse("under the resting mouse");
      const peeking = await sidebarState(staff);
      assert.equal(peeking.mainLeft, collapsedLeft, "the peek pushed the page");

      // 3. Stay: the mouse in the sidebar keeps it open.
      await staff.mouse.move(...(await centreOf(sidebar, "the peeked sidebar")));
      // Testing that nothing happens: two close delays with the mouse in the sidebar.
      await staff.waitForTimeout(600);
      assert.equal((await sidebarState(staff)).peek, true, "the peek closed with the mouse in the sidebar");

      // 4. The peek survives a realtime redraw. A no-change bump on the case
      // this window has open (also on its board), from outside the window.
      // Delegated listeners on root never see events from the removed nodes,
      // so the peek's pointer zone stays "sidebar".
      const bumped = seeded.preparation_ready;
      assert.ok(bumped, "the seeded preparation_ready case is missing");
      await waitForQuiet(staff);
      await staff.evaluate(() => document.querySelector("#main")?.setAttribute("data-peek-marker", "1"));
      await fixture.database.sql("update public.cases set revision = revision + 1 where id=$1", [bumped.id]);
      await waitFor(
        staff,
        "the realtime change to rebuild the page",
        () => Boolean(document.querySelector("#main")) && !document.querySelector("#main[data-peek-marker]"),
      );
      // Testing that nothing happens: two close delays after the redraw, so a
      // peek that the redraw broke has had its chance to close.
      await staff.waitForTimeout(600);
      const redrawn = await sidebarState(staff);
      assert.equal(redrawn.peek, true, "the realtime redraw closed the peek");
      assert.equal(redrawn.hidden, false, "the realtime redraw hid the peeked sidebar");

      // 5. Close after leaving: 300 ms after the mouse leaves both.
      await mouseToPageCentre();
      await waitSidebar(staff, "the peek to close after the mouse left", SIDEBAR_IS, COLLAPSED);

      // 6. Pin: a click during a peek pins it, and the page is pushed.
      await peekWithMouse("again");
      await toggle.click({ timeout: CLICK_MS });
      await waitSidebar(staff, "the click during the peek to pin the sidebar", SIDEBAR_IS, PINNED);
      const pinned = await sidebarState(staff);
      assert.ok(
        pinned.mainLeft > collapsedLeft,
        `the pinned sidebar did not push the page (${pinned.mainLeft} against ${collapsedLeft})`,
      );

      // 7. Keyboard: focus doesn't peek, Enter pins, Tab keeps, Escape closes.
      await toggle.click({ timeout: CLICK_MS });
      await waitSidebar(staff, "the click to collapse the sidebar again", SIDEBAR_IS, COLLAPSED);
      await mouseToPageCentre();
      await toggle.focus();
      await keyboardOnToggle("the toggle to hold the keyboard");
      // Testing that nothing happens: two close delays with the keyboard on the toggle.
      await staff.waitForTimeout(600);
      assert.equal((await sidebarState(staff)).peek, false, "focusing the toggle opened a peek");
      await staff.keyboard.press("Enter");
      await waitSidebar(staff, "Enter on the toggle to pin the sidebar", SIDEBAR_IS, PINNED);
      await keyboardOnToggle("the keyboard to stay on the toggle after Enter");
      await staff.keyboard.press("Enter");
      await waitSidebar(staff, "Enter on the toggle to collapse the sidebar", SIDEBAR_IS, COLLAPSED);
      await keyboardOnToggle("the keyboard to stay on the toggle after the second Enter");
      await peekWithMouse("with the keyboard on the toggle");
      const inSidebar = () =>
        staff.evaluate(() => Boolean(document.activeElement?.closest("#app-sidebar")));
      let tabs = 0;
      while (tabs < 3 && !(await inSidebar())) {
        await staff.keyboard.press("Tab");
        tabs += 1;
      }
      assert.equal(await inSidebar(), true, `${tabs} presses of Tab did not reach the peeked sidebar`);
      await mouseToPageCentre();
      // Testing that nothing happens: two close delays with the keyboard in the sidebar.
      await staff.waitForTimeout(600);
      assert.equal((await sidebarState(staff)).peek, true, "the peek closed with the keyboard in the sidebar");
      await staff.keyboard.press("Escape");
      await waitSidebar(staff, "Escape to close the peek", SIDEBAR_IS, { ...COLLAPSED, onToggle: true });

      // 7a. A dialog opened from a peek holds it, and the keyboard never ends
      // on a hidden control.
      await peekWithMouse("before Need help?");
      await staff.locator('#app-sidebar [data-action="open-help"]').click({ timeout: CLICK_MS });
      await waitFor(
        staff,
        "the help dialog to open from the peek",
        () => Boolean(document.querySelector(".modal")),
        undefined,
        RENDER_MS,
      );
      await mouseToPageCentre();
      // Testing that nothing happens: two close delays with the dialog open.
      await staff.waitForTimeout(600);
      assert.equal((await sidebarState(staff)).peek, true, "the peek closed behind the dialog");
      await staff.keyboard.press("Escape");
      await waitFor(
        staff,
        "the dialog to close and give the keyboard back to Need help? in the visible sidebar",
        () =>
          document.querySelector(".modal") === null &&
          document.activeElement?.dataset?.action === "open-help" &&
          document.querySelector("#app-sidebar")?.hidden === false,
        undefined,
        RENDER_MS,
      );
      // The focus handed back after a key press may count as keyboard focus
      // and hold the peek, which this Escape then closes; if it doesn't, the
      // peek is already closing on its own. Either way it ends on the toggle.
      const beforeSecondEscape = await sidebarState(staff);
      await staff.keyboard.press("Escape");
      await waitSidebar(
        staff,
        "the peek to close after the dialog, with the keyboard on the toggle",
        SIDEBAR_IS,
        { ...COLLAPSED, onToggle: true },
      );

      // 8. Touch: no peek; a click after a touch hover pins.
      await toggle.dispatchEvent("pointerover", { pointerType: "touch", bubbles: true });
      // Testing that nothing happens: two close delays after a touch hover.
      await staff.waitForTimeout(600);
      assert.equal((await sidebarState(staff)).peek, false, "a touch hover opened a peek");
      await toggle.click({ timeout: CLICK_MS });
      await waitSidebar(staff, "the click after a touch hover to pin the sidebar", SIDEBAR_IS, PINNED);
      // Left pinned open, as the phase found it.
      await mouseToPageCentre();

      evidence.regressions.sidebarPeek = {
        result:
          "collapse with no re-peek, peek without pushing, stay, a realtime redraw kept it, close after leaving, pin, keyboard, a dialog held it, touch",
        mainLeft: { pinnedBefore: pinnedLeft, collapsed: collapsedLeft, peeking: peeking.mainLeft, pinned: pinned.mainLeft },
        tabsIntoSidebar: tabs,
        peekHeldByReturnedFocus: beforeSecondEscape.peek,
      };
    });

    await phase("the office takes in a walk-in client's application and its document", async () => {
      await use("siteCoordinator");
      await openBoard(staff, OFFICE_BOARD_HEADING);
      await clickAction(staff, "open-add-case");
      await staff.locator("#add-case-v2-form").waitFor({ state: "visible", timeout: RENDER_MS });
      const meta = () =>
        staff.evaluate(() => document.querySelector(".add-case-v2 .application-meta span")?.textContent.trim() ?? null);
      const box = (id) => staff.locator(`#field-office-${id}`);
      const text = (selector) =>
        staff.evaluate((wanted) => document.querySelector(wanted)?.textContent.trim() ?? null, selector);
      const toggle = (id) => staff.locator(`#add-sub-${id.replace(/\./g, "-")}-toggle`);
      const openPart = async (id) => {
        if ((await toggle(id).getAttribute("aria-expanded")) === "true") return;
        await waitForQuiet(staff);
        await toggle(id).click({ timeout: CLICK_MS });
        await waitFor(
          staff,
          `the ${id} part to open`,
          (selector) => document.querySelector(selector)?.getAttribute("aria-expanded") === "true",
          `#add-sub-${id.replace(/\./g, "-")}-toggle`,
          RENDER_MS,
        );
      };
      assert.equal(await meta(), "Application ID: assigned when you save");

      // Nothing to record or mark on before there is a case.
      assert.equal(await text(".add-case-side .materials-card .staff-reason"), "Save the draft first to record materials.");
      assert.equal(
        await staff.evaluate(() =>
          [...document.querySelectorAll('.add-case-side .materials-card input[type="checkbox"]')].every((input) => input.disabled),
        ),
        true,
        "a materials box was enabled before the first save",
      );
      await openPart("documents");
      const marksBefore = await staff.evaluate(() => ({
        note: document.querySelector("#add-sub-documents-body > .field-note")?.textContent.trim() ?? null,
        marks: [...document.querySelectorAll('#add-sub-documents-body [data-action="mark-card"]')].map((mark) => mark.disabled),
      }));
      assert.equal(marksBefore.note, "Save the draft first to mark documents.");
      assert.ok(marksBefore.marks.length > 0, "the Documents part shows no marks to hold");
      assert.ok(marksBefore.marks.every(Boolean), "a document mark was enabled before the first save");
      await waitForQuiet(staff);
      await toggle("documents").click({ timeout: CLICK_MS });
      await waitFor(
        staff,
        "the Documents part to close",
        () => document.querySelector("#add-sub-documents-toggle")?.getAttribute("aria-expanded") === "false",
        undefined,
        RENDER_MS,
      );

      await clickAction(staff, "fill-assisted-intake");
      // The fill never consents or signs Form 14446 (add-form-14446-consent):
      // 0.4 and 1.5 are the two parts it leaves, and Add a case is never
      // locked. The office ticks and signs them with the client.
      await waitFor(
        staff,
        "the fill to leave only the Form 14446 parts",
        () =>
          document.querySelector("#add-case-count")?.textContent.trim() === "2 parts still need answers" &&
          document.querySelector("#add-sub-before-virtual-status")?.textContent.trim() === "Needs answers" &&
          document.querySelector("#add-sub-about-sign-status")?.textContent.trim() === "Needs answers",
        undefined,
        RENDER_MS,
      );
      assert.equal(await staff.locator("#add-case-v2-form .is-locked").count(), 0, "Add a case shows a locked part");
      await openPart("about.you");
      const firstName = await box("tp_first_name").inputValue();
      assert.ok(firstName, "Fill fictional details left the first name blank");
      const officeSignature = `${firstName} ${await box("tp_last_name").inputValue()}`;
      await openPart("before.virtual");
      await tickBox(staff, "field-office-vc_agree-yes");
      await openPart("about.sign");
      await chooseAnswer(staff, "vc_review", "yes", "office");
      await waitForQuiet(staff);
      await box("vc_tp_signature").fill(officeSignature);
      await staff.keyboard.press("Tab");
      await waitFor(
        staff,
        "every part to be answered",
        () => document.querySelector("#add-case-count")?.textContent.trim() === "Every part is answered",
        undefined,
        RENDER_MS,
      );
      await waitForQuiet(staff);
      await shootWithoutSidebar(staff, "add-case-v2");

      // The leave check: every way off the page asks first, and Keep
      // editing keeps every answer. No case exists yet.
      const casesBefore = await workspaceCaseCount(fixture);
      const leaveThenKeep = async (selector, what) => {
        await waitForQuiet(staff);
        await staff.locator(selector).click({ timeout: CLICK_MS });
        await waitFor(
          staff,
          `the leave check after ${what}`,
          () => (document.querySelector(".modal")?.textContent ?? "").includes("Leave without saving?"),
          undefined,
          RENDER_MS,
        );
        await waitForQuiet(staff);
        await staff.locator(".modal").getByRole("button", { name: "Keep editing", exact: true }).click({ timeout: CLICK_MS });
        await waitFor(staff, "the leave check to close", () => document.querySelector(".modal") === null, undefined, RENDER_MS);
        assert.equal(await staff.locator("#add-case-v2-form").count(), 1, `${what} left Add a case`);
        assert.equal(await box("tp_first_name").inputValue(), firstName, `Keep editing after ${what} lost an answer`);
      };
      await leaveThenKeep("#add-case-cancel", "Cancel");
      await leaveThenKeep('#app-sidebar [data-action="open-cases"]', "All cases");
      assert.equal(await workspaceCaseCount(fixture), casesBefore, "the leave check created a case");

      // Save draft: the first save creates the case. A repeat is safe as
      // long as at most one case appeared, because the draft adopts it.
      record(
        "SAVE_OFFICE_DRAFT",
        await pressUntilEffect(staff, {
          press: async () => {
            await waitForQuiet(staff);
            await staff.locator('[data-action="save-office-draft"]').click({ timeout: CLICK_MS });
          },
          ready: () => {
            const said = document.querySelector(".add-case-v2 .application-meta span")?.textContent.trim() ?? "";
            return said.startsWith("Application ID: ") && !said.endsWith("assigned when you save");
          },
          what: "the saved draft's Application ID",
          safeToRepeat: async () => (await workspaceCaseCount(fixture)) <= casesBefore + 1,
        }),
      );
      const assistedReference = (await meta()).replace("Application ID: ", "");
      assert.match(assistedReference, REFERENCE_PATTERN);
      assert.equal(await workspaceCaseCount(fixture), casesBefore + 1, "Save draft made more than one case");
      // The landed save's toast sits above Add a case's bar while that bar is
      // sticky and on screen, never over it. The toast is raised only when the
      // save lands and lasts 5 s, and nothing here presses anything between
      // the save and this wait (the guard runs only before an action), so it
      // is still showing. A toast that never shows fails the wait (it throws).
      const savedToast = await waitFor(
        staff,
        "the saved draft's toast",
        () => document.querySelector("#toast.visible")?.textContent.trim() === "The draft is saved. Nobody was emailed.",
        undefined,
        RENDER_MS,
      ).then(() => true);
      assert.equal(await staff.locator(".add-case-bar").count(), 1, "Add a case has no bar to keep clear");
      assert.ok(
        await staff.evaluate(() => {
          const r = document.querySelector(".add-case-bar").getBoundingClientRect();
          return r.top < window.innerHeight && r.bottom > 0;
        }),
        "Add a case's sticky bar is off screen when the toast shows",
      );
      const clear = await staff.evaluate(() => {
        const toast = document.querySelector("#toast.visible").getBoundingClientRect();
        const bar = document.querySelector(".add-case-bar").getBoundingClientRect();
        // Above the bar, or (a bar not stuck to the bottom) nowhere over it.
        return (
          toast.bottom <= bar.top + 1 ||
          toast.top >= bar.bottom - 1 ||
          toast.right <= bar.left + 1 ||
          toast.left >= bar.right - 1
        );
      });
      assert.ok(clear, "the toast covers Add a case's bar");
      evidence.story.addCaseToast = savedToast ? "shown above the bar" : "not seen after the save";
      const assisted = await one(
        fixture,
        "select id,owner_user_id,intake_version,stage,answers,intake_visited from public.cases where workspace_id=$1 and reference=$2",
        [fixture.database.workspaceId, assistedReference],
      );
      assert.ok(assisted, "the saved draft's reference names no case");
      assert.equal(assisted.owner_user_id, null, "an assisted case has a client account");
      assert.equal(Number(assisted.intake_version), 2);
      assert.equal(assisted.stage, "draft");
      assert.equal(assisted.answers.tp_first_name, firstName, "the draft's answers were not saved");
      assert.deepEqual(
        [assisted.answers.vc_agree, assisted.answers.vc_review, assisted.answers.vc_tp_signature],
        [["yes"], "yes", officeSignature],
        "the office's Form 14446 consent and signature were not saved",
      );
      assert.deepEqual(assisted.intake_visited, [], "the office sent visits");
      const onAssisted = { caseId: assisted.id };

      // With a case, the materials card and the marks work.
      await waitFor(
        staff,
        "the materials card to be enabled",
        () =>
          Boolean(document.querySelector('.add-case-side button[data-case-action="RECORD_MATERIALS"]')) &&
          document.querySelector("#field-materials-photo_id")?.disabled === false,
        undefined,
        RENDER_MS,
      );
      await waitForQuiet(staff);
      await staff.locator(".add-case-side #materials-form").getByLabel("Photo ID", { exact: true }).check({ timeout: CLICK_MS });
      // The tick survives a redraw from elsewhere before Save (a no-change
      // update on the new case): a redraw used to untick it, and Save then
      // recorded nothing.
      await rebuiltBy(
        staff,
        () => fixture.database.sql("update public.cases set revision=revision where id=$1", [assisted.id]),
        "a no-change update on the walk-in case",
      );
      assert.equal(
        await staff.locator("#field-materials-photo_id").isChecked(),
        true,
        "a redraw from elsewhere took the unsaved Photo ID tick",
      );
      await staff.locator('.add-case-side button[data-case-action="RECORD_MATERIALS"]').click({ timeout: CLICK_MS });
      await waitFor(
        staff,
        "the photo ID recorded by the Site Coordinator",
        (name) => (document.querySelector('label[for="field-materials-photo_id"]')?.textContent ?? "").includes(`Recorded by ${name}`),
        ROLE_NAMES.siteCoordinator,
        ARRIVAL_MS,
      );
      assert.deepEqual(
        (await fixture.database.sql("select item from public.case_materials where case_id=$1", [assisted.id])).rows.map(
          (row) => row.item,
        ),
        ["photo_id"],
      );
      await openPart("documents");
      await waitForQuiet(staff);
      await staff
        .locator('#add-sub-documents-body [data-action="mark-card"][data-slot="photo_id.tp"][data-status="later"]')
        .click({ timeout: CLICK_MS });
      await waitFor(
        staff,
        "the photo ID card to read Later",
        () => /Later/.test(document.querySelector("#doc-photo_id-tp-status")?.textContent ?? ""),
        undefined,
        ARRIVAL_MS,
      );
      assert.equal((await cardRow(fixture, assisted.id, "photo_id.tp"))?.status, "later");
      await shootWithoutSidebar(staff, "add-case-v2-saved");

      // Send waits only for the box.
      const send = staff.locator("#add-case-send");
      assert.equal(await send.isDisabled(), true, "Send was on before the box was ticked");
      await tickBox(staff, "field-confirmed");
      assert.equal(await send.isDisabled(), false, "Send stayed off with the box ticked");

      // A bad email and a cleared last name: Send stays on, and its press is
      // refused with the reasons shown and the keyboard on the count.
      await openPart("about.you");
      await waitForQuiet(staff);
      await box("email").fill("not-an-email");
      await box("tp_last_name").fill("");
      assert.equal(await send.isDisabled(), false, "Send went off with answers missing");
      assert.equal(await text("#field-office-tp_last_name-note"), "", "the last name's note spoke before Send");
      await send.click({ timeout: CLICK_MS });
      await waitFor(
        staff,
        "the keyboard on the count after a refused Send",
        () => document.activeElement?.id === "add-case-count",
        undefined,
        ARRIVAL_MS,
      );
      await waitForQuiet(staff);
      const refusedRow = await caseById(fixture, assisted.id);
      assert.equal(refusedRow.stage, "draft", "a draft with missing answers was sent");
      assert.equal(refusedRow.answers.tp_last_name ?? null, null, "the cleared last name was not saved");
      assert.notEqual(refusedRow.answers.email, "not-an-email", "an invalid email reached the server");
      assert.match(await text("#add-case-count"), /\bpart\b/);
      assert.equal(await text("#add-sub-about-you-status"), "Needs answers");
      assert.equal(await text("#field-office-tp_last_name-note"), "Needs an answer");
      assert.equal(await text("#field-office-email-note"), "Enter a valid email address.");

      // Both fixed: one press sends it, and the page is the case.
      await waitForQuiet(staff);
      await box("email").fill("walkin@example.com");
      await box("tp_last_name").fill("Rivera");
      await send.click({ timeout: CLICK_MS });
      await waitForCaseWorkspace(staff, assistedReference);
      // An office case is sent straight into screening.
      assert.equal((await caseById(fixture, assisted.id)).stage, "screening");

      // Follow-ups and All cases fit every width, as the work board does.
      await openBoard(staff, OFFICE_BOARD_HEADING);
      await fitsEveryWidth(staff, "Follow-ups");
      // All cases, while the new case is still in intake with nobody
      // preparing it: its stages, a narrowing filter, and clearing them.
      await openAllCases(staff);
      await fitsEveryWidth(staff, "All cases");
      await choosePoolStage(staff, { phase: "intake" });
      await waitFor(
        staff,
        "All cases to show the assisted case under Intake",
        (wanted) =>
          document.querySelector("#menu-filter-poolStage.is-on")?.textContent.trim() === "Intake" &&
          Boolean(document.querySelector(`tr.pool-row [data-reference="${wanted}"]`)),
        assistedReference,
        RENDER_MS,
      );
      await chooseFilter(staff, "poolPreparer", "unassigned");
      await waitFor(
        staff,
        "the Unassigned filter to still show the assisted case",
        (wanted) =>
          document.querySelector("#menu-filter-poolPreparer")?.textContent.trim() === "Unassigned" &&
          /Showing [1-9]\d* of \d+ cases/.test(
            document.querySelector('.case-pool [role="status"]')?.textContent ?? "",
          ) &&
          Boolean(document.querySelector(`tr.pool-row [data-reference="${wanted}"]`)),
        assistedReference,
        RENDER_MS,
      );
      await clickAction(staff, "clear-filters");
      await waitFor(
        staff,
        "All cases' filters to be cleared",
        () =>
          document.querySelector("#menu-filter-poolPreparer")?.textContent.trim() === "Any preparer" &&
          !document.querySelector("#menu-filter-poolStage.is-on") &&
          document.querySelector("#clear-filters") === null,
        undefined,
        RENDER_MS,
      );
      // Clear went with the filters; the keyboard went to the first filter,
      // not out to the page.
      await waitFor(
        staff,
        "the keyboard on the stage menu after Clear",
        () => document.activeElement?.id === "menu-filter-poolStage",
        undefined,
        RENDER_MS,
      );
      await shoot(staff, "office-case-pool");
      // Back to the case from the list's own row. The case remembers the list
      // it was opened from, through a reload too.
      await openCaseByReference(staff, assistedReference);
      await staff.reload();
      await waitForCaseWorkspace(staff, assistedReference, ARRIVAL_MS);
      await watchAlerts(staff);
      assert.equal((await staff.locator("#case-back").innerText()).trim(), "All cases", "the back link after a reload");
      await pressControl(staff, staff.locator("#case-back"), { selector: "#case-back", what: "the back link to All cases" });
      await waitForHeading(staff, ALL_CASES_HEADING);
      await openCaseByReference(staff, assistedReference);
      for (const tab of await staff.locator(".case-tab").evaluateAll((tabs) => tabs.map((node) => node.dataset.value))) {
        await openCaseTab(staff, tab);
        await fitsEveryWidth(staff, `the case page's ${tab} tab`);
      }
      await openCaseTab(staff, "overview");

      await tickScreeningChecks(staff);
      await actForm(
        staff,
        "VERIFY_INTAKE",
        {},
        { detail: { label: "Intake checks", value: "Recorded" } },
        onAssisted,
      );

      await use("preparer", assistedReference);
      await act(
        staff,
        "CLAIM_PREPARATION",
        { detail: { label: "Preparer", value: "You" } },
        onAssisted,
      );
      await actForm(
        staff,
        "REQUEST_DOCUMENT",
        {
          "Short title": REQUEST_TITLE,
          "What the client should send": REQUEST_MESSAGE,
        },
        { badge: "Waiting for the client" },
        onAssisted,
      );

      await use("siteCoordinator", assistedReference);
      await waitForText(staff, "Documents the office took in", RENDER_MS);
      await act(
        staff,
        "RECORD_DOCUMENT_RESPONSE",
        { badge: "Received, not verified yet" },
        onAssisted,
      );
      const recorded = await one(
        fixture,
        "select source,filename from public.documents where case_id=$1",
        [assisted.id],
      );
      assert.deepEqual(recorded, {
        source: "staff_recorded",
        filename: "Received by PCDC office",
      });

      await use("preparer", assistedReference);
      await act(staff, "VERIFY_DOCUMENT", { badge: "Verified" }, onAssisted);
      await shoot(staff, "office-board-assisted");
      evidence.regressions.assistedReceipt =
        "created, submitted, verified intake, claimed, requested, staff-recorded, verified";
    });

    await phase("two windows of one staff account in one browser keep their own place", async () => {
      // English, as every context but the Chinese phase's (spec 2026-10-05 §6).
      const context = await staffEngine.browser.newContext({ viewport: DESKTOP, locale: "en-US" });
      fixture.watchSite(context);
      try {
        const preparerActor = fixture.actor("preparer");
        const tabOne = await openTab(context, fixture.appOrigin);
        await loginTestUser({
          page: tabOne.page,
          actor: preparerActor,
          fixture,
          heading: WORK_BOARD_HEADING,
        });
        // The same account, the same origin, the same storage: a second window.
        const tabTwo = await openTab(context, fixture.appOrigin);
        await waitForText(tabTwo.page, WORK_BOARD_HEADING, ARRIVAL_MS);
        // Each window on a case of its own: the class case on Overview in the
        // first, the seeded review_ready case on History in the second.
        const other = seeded.review_ready.reference;
        await openCaseByReference(tabOne.page, classReference);
        await openCaseByReference(tabTwo.page, other);
        await openCaseTab(tabTwo.page, "history");
        await tabOne.page.reload();
        await tabTwo.page.reload();
        await waitForCaseWorkspace(tabOne.page, classReference, ARRIVAL_MS);
        await waitForCaseWorkspace(tabTwo.page, other, ARRIVAL_MS);
        const place = async (page) => {
          const shown = await page.evaluate(() => ({
            reference: document.querySelector("#case-reference")?.textContent.trim() ?? null,
            tab: document.querySelector('.case-tab[aria-selected="true"]')?.dataset.value ?? null,
          }));
          const stored = await readWindowState(page, preparerActor.userId);
          return { ...shown, selectedCaseId: stored?.selectedCaseId ?? null, caseTab: stored?.caseTab ?? null };
        };
        assert.deepEqual(
          await place(tabOne.page),
          { reference: classReference, tab: "overview", selectedCaseId: classCase.id, caseTab: "overview" },
          "the first window followed the second one into its case",
        );
        assert.deepEqual(
          await place(tabTwo.page),
          { reference: other, tab: "history", selectedCaseId: seeded.review_ready.id, caseTab: "history" },
          "the second window followed the first one into its case",
        );
        assertConsoleQuiet(tabOne, { name: "Preparer tab 1" });
        assertConsoleQuiet(tabTwo, { name: "Preparer tab 2" });
        evidence.windowIsolation.staffTabs =
          "one BrowserContext, one staff account, two cases and two tabs, each surviving its own reload";
      } finally {
        await context.close();
      }
    });

    await phase("a fixed code is refused and an unknown address says nothing", async () => {
      const codeWin = await openWindow(clientEngine);
      try {
        const { release } = await requestCode({
          page: codeWin.page,
          fixture,
          address: applicantB.email,
        });
        let pending = null;
        try {
          // The deleted prototype's fixed code is just a wrong number now.
          await submitVerificationCode({ page: codeWin.page, code: "246810" });
          await waitForText(
            codeWin.page,
            "That code is invalid or has expired. Request a new code.",
          );
          await codeWin.page.getByLabel("Verification code", { exact: true }).waitFor();
        } catch (error) {
          pending = error;
          throw error;
        } finally {
          await release({ pending });
        }
        evidence.regressions.fixedCode = "refused, and the form stays on the code step";
        assertConsoleQuiet(codeWin, {
          name: "wrong-code window",
          allow: REFUSAL_LINES,
        });
      } finally {
        await codeWin.context.close();
      }

      const unknownWin = await openWindow(clientEngine);
      try {
        const { release } = await requestCode({
          page: unknownWin.page,
          fixture,
          // Syntactically valid, and nobody's.
          address: `unknown-${randomUUID()}@vitally.invalid`,
        });
        let pending = null;
        try {
          await waitForText(unknownWin.page, fixture.neutralSendMessage, RENDER_MS);
          const resend = unknownWin.page.locator("[data-action='resend-code']");
          assert.match((await resend.innerText()).trim(), /^Resend code in \d+s$/);
          assert.equal(await resend.isDisabled(), true);
        } catch (error) {
          pending = error;
          throw error;
        } finally {
          await release({ pending });
        }
        evidence.regressions.unknownAddress =
          "the same neutral message and the same disabled countdown";
        assertConsoleQuiet(unknownWin, {
          name: "unknown-address window",
          allow: REFUSAL_LINES,
        });
      } finally {
        await unknownWin.context.close();
      }
    });

    await phase("a second seed run replaces its set and leaves the class's own work alone", async () => {
      // Everything in the workspace no seed run made: the class's own cases
      // and help requests, which the second run must leave as they are.
      const firstRun = Object.values(seeded).map((row) => row.id);
      const notSeeded = async (caseIds, helpIds) => ({
        cases: (
          await fixture.database.sql(
            "select id,reference,stage,owner_user_id from public.cases where workspace_id=$1 and not (id = any($2::uuid[])) order by id",
            [fixture.database.workspaceId, caseIds],
          )
        ).rows,
        help: (
          await fixture.database.sql(
            "select id,status from public.assistance_items where workspace_id=$1 and not (id = any($2::uuid[])) order by id",
            [fixture.database.workspaceId, helpIds],
          )
        ).rows,
      });
      const othersBefore = await notSeeded(firstRun, [seededHelpId]);
      // Two things this phase asserts about the client window while somebody
      // else replaces the seeded cases underneath it. Both were defects this
      // story found; both are fixed, and this is what pins them (Ruling R65).
      //
      // (1) A refusal the person has not dismissed. The save below is refused
      //     because the API is unreachable, and the notice names why.
      const apiTraffic = `${fixture.authOrigin}/**`;
      const refuse = (route) => route.abort();
      await clientWin.context.route(apiTraffic, refuse);
      await client.getByLabel("ZIP code", { exact: true }).fill("19104");
      await clickContinue(client);
      await waitForText(client, "Not saved.");
      const refusalBefore = await alertText(client);
      assert.ok(refusalBefore, "the refused save said nothing at all");
      await clientWin.context.unroute(apiTraffic, refuse);
      // (2) Where the keyboard is when the replacement arrives.
      await client.locator('[data-action="open-help"]').first().focus();
      // The seed again, on the same workspace and run directory as the first
      // run: it removes exactly the eleven cases that run recorded and builds
      // a fresh set.
      const result = await runSeed();
      assert.equal(result.casesRemoved, 11, "the second seed run removed another set than the first run's");
      assert.equal(result.casesCreated, 11);
      const fresh = await seededCases(result);
      assert.equal(
        Object.values(fresh).filter((row) => firstRun.includes(row.id)).length,
        0,
        "the second seed run kept a case id of the first",
      );
      assert.equal(
        Number(
          (
            await one(fixture, "select count(*)::int as count from public.cases where id = any($1::uuid[])", [firstRun])
          ).count,
        ),
        0,
        "a case of the first seed run is still there",
      );
      assert.deepEqual(
        await notSeeded(Object.values(fresh).map((row) => row.id), [result.assistanceId]),
        othersBefore,
        "the second seed run changed something its run file does not list",
      );
      // From here on the story works with the second run's cases.
      seeded = fresh;
      seededHelpId = result.assistanceId;
      const kept = await caseById(fixture, classCase.id);
      assert.equal(kept.reference, classReference);
      assert.equal(kept.owner_user_id, applicantA.userId);
      // Taken through filing by the office earlier in the story; a seed run leaves it there.
      assert.equal(kept.stage, "accepted");
      // Both measurements are about what the *client* window does when the
      // change reaches it, so they wait for the sign that it has: the refused
      // save left the connection notice on screen, and the re-read that
      // handles the replacement is what takes it away again.
      const reconnected = await client
        .waitForFunction(
          () =>
            !(document.querySelector("#app")?.innerText ?? "").includes(
              "No connection to the server.",
            ),
          undefined,
          { timeout: ARRIVAL_MS, polling: 150 },
        )
        .then(() => true)
        .catch(() => false);
      const rerun = {
        casesRemoved: result.casesRemoved,
        casesCreated: result.casesCreated,
        keptClassCase: "same reference, same owner, same stage",
        keptOthers: `${othersBefore.cases.length} cases and ${othersBefore.help.length} help requests not in the run file, unchanged`,
        clientRecovered: reconnected,
        keyboardBeforeSharedUpdate: "open-help",
        keyboardAfterSharedUpdate: await client.evaluate(
          () =>
            document.activeElement?.dataset?.action ??
            document.activeElement?.tagName ??
            null,
        ),
        refusalBefore,
        refusalAfter: await alertText(client),
      };
      rerun.refusalKept = rerun.refusalAfter === refusalBefore;
      evidence.regressions.secondSeed = rerun;
      // Both checks below are about what the seed run did to the client
      // window, so they mean nothing until it has reached it. This is the sign
      // that it did: the connection notice the refused save left behind is
      // gone, which only the re-read that handles the change can do.
      assert.equal(
        rerun.clientRecovered,
        true,
        "the client window never re-read after the second seed run, so the checks below prove nothing",
      );
      assert.equal(
        rerun.keyboardAfterSharedUpdate,
        rerun.keyboardBeforeSharedUpdate,
        "a shared update took the keyboard away from the control it was on",
      );
      assert.equal(
        rerun.refusalKept,
        true,
        `a refusal nobody had dismissed was changed by a background update: ${JSON.stringify(rerun.refusalAfter)}`,
      );
      // The client's own window still lists their own application, unchanged.
      await clickAction(client, "open-applications");
      await waitForText(client, classReference, ARRIVAL_MS);
    });

    // D5 on the board: a claim unlocks the row's phone where the claimer is
    // looking, with no reload. A board claim moves the claiming window to the
    // case, so a second window of the same account watches the row; it finds
    // the case by search, which spans every stage, so the row stays listed
    // when the claim moves it off the Unclaimed tab.
    await phase("a claim unlocks the phone on the board in another window", async () => {
      // The first run's preparation_ready case was claimed in the race above,
      // so the unclaimed one is the second seed run's.
      const target = seeded.preparation_ready;
      assert.ok(target, "the second seed run's preparation_ready case is missing");
      assert.equal((await caseById(fixture, target.id)).stage, "preparation_ready");
      const maskId = `board-phone-${target.id}`;
      const watcher = await openWindow(staffEngine);
      await loginTestUser({ page: watcher.page, actor: fixture.actor("preparer"), fixture, heading: WORK_BOARD_HEADING });
      await watchAlerts(watcher.page);
      await openBoard(watcher.page);
      await findOnBoard(watcher.page, target.reference);
      const rowMask = (page) =>
        page.evaluate((wanted) => {
          const row = [...document.querySelectorAll("tr.board-row")].find((tr) =>
            tr.querySelector("button.board-reference")?.dataset.reference === wanted,
          );
          const mask = row?.querySelector(".phone-mask");
          return row
            ? {
                locked: mask?.classList.contains("is-locked") ?? null,
                id: mask?.id || null,
                focusable: mask?.hasAttribute("tabindex") ?? null,
                cell: row.querySelector(".board-phone-cell")?.textContent.trim() ?? null,
                html: row.outerHTML,
              }
            : null;
        }, target.reference);

      // 1. Before the claim: no phone in the row, not even a masked one.
      const before = await rowMask(watcher.page);
      assert.ok(before, "the case is not on the watching window's board");
      assert.deepEqual(
        { cell: before.cell, locked: before.locked, id: before.id, focusable: before.focusable },
        { cell: "—", locked: null, id: null, focusable: null },
      );
      assert.doesNotMatch(before.html, SAMPLE_PHONE, "an unclaimed row carries the number");
      assert.doesNotMatch(before.html, /2155550\d\d\d/, "an unclaimed row carries the stored number");

      // A filter menu by the keyboard alone: Enter opens it on the choice that
      // is on, the arrows move, Escape closes it and the keyboard is back on
      // its button. Opened again, it is still open when the claim below
      // redraws this window.
      const menuNow = () =>
        watcher.page.evaluate(() => ({
          open: document.querySelector("#menu-filter-language")?.getAttribute("aria-expanded") ?? null,
          focus: document.activeElement?.id ?? null,
        }));
      const keyboardOn = (id) =>
        waitFor(watcher.page, `the keyboard on #${id}`, (wanted) => document.activeElement?.id === wanted, id, RENDER_MS);
      await waitForQuiet(watcher.page);
      await watcher.page.locator("#menu-filter-language").focus();
      await watcher.page.keyboard.press("Enter");
      await keyboardOn("menu-filter-language-0");
      await watcher.page.keyboard.press("ArrowDown");
      await keyboardOn("menu-filter-language-1");
      await watcher.page.keyboard.press("Escape");
      await keyboardOn("menu-filter-language");
      assert.deepEqual(await menuNow(), { open: "false", focus: "menu-filter-language" }, "Escape left the menu open");
      await watcher.page.keyboard.press("Enter");
      await keyboardOn("menu-filter-language-0");
      await watcher.page.keyboard.press("ArrowDown");
      await keyboardOn("menu-filter-language-1");
      const inMenu = await menuNow();

      // 2. The Preparer claims from the board in their other window.
      await use("preparer");
      await openBoard(staff);
      await findOnBoard(staff, target.reference);
      await waitForQuiet(staff);
      await staff
        .locator(`[data-case-action="CLAIM_PREPARATION"][data-case-id="${target.id}"]`)
        .click({ timeout: CLICK_MS });
      await waitForCaseWorkspace(staff, target.reference);

      // 3. The watching window: the same row shows the phone in place.
      await waitFor(
        watcher.page,
        "the row's phone to unlock without a reload",
        (id) => {
          const mask = document.getElementById(id);
          return Boolean(mask) && mask.getAttribute("tabindex") === "0" && Boolean(mask.querySelector(".phone-full"));
        },
        maskId,
        ARRIVAL_MS,
      );
      assert.equal(
        await watcher.page.locator("#field-board-search").inputValue(),
        target.reference,
        "the watching window's search did not survive the redraw",
      );
      // The menu that was open stayed open, with the keyboard where it was.
      assert.deepEqual(await menuNow(), inMenu, "another window's claim closed the open menu or moved the keyboard");
      await watcher.page.keyboard.press("Escape");
      await keyboardOn("menu-filter-language");

      // 4. The claiming window, back on the board: revealable there too.
      await openBoard(staff);
      await findOnBoard(staff, target.reference);
      await waitFor(
        staff,
        "the claiming window's row to show the revealable phone",
        (id) => {
          const mask = document.getElementById(id);
          return Boolean(mask) && mask.getAttribute("tabindex") === "0";
        },
        maskId,
        ARRIVAL_MS,
      );
      const after = await rowMask(staff);
      assert.deepEqual(
        { locked: after?.locked, id: after?.id, focusable: after?.focusable },
        { locked: false, id: maskId, focusable: true },
      );

      // 5. Tab from the case link lands on the phone and reveals it.
      await waitForQuiet(watcher.page);
      await watcher.page.mouse.move(1, 1);
      await watcher.page.evaluate(
        (wanted) =>
          [...document.querySelectorAll("button.board-reference")]
            .find((button) => button.dataset.reference === wanted)
            ?.focus(),
        target.reference,
      );
      await watcher.page.keyboard.press("Tab");
      const landed = await watcher.page.evaluate(() => ({
        id: document.activeElement?.id ?? null,
        full: (document.activeElement?.querySelector(".phone-full")?.getBoundingClientRect().width ?? 0) > 4,
      }));
      assert.deepEqual(landed, { id: maskId, full: true }, "Tab from the case link did not reveal the phone");

      // 6. A realtime redraw keeps the revealed number revealed (spec:
      // "A realtime update keeps a revealed listed number revealed"). A
      // no-change bump on the case, from outside the window, rebuilds the
      // board; the per-row id puts focus back on the mask.
      await watcher.page.evaluate(() => document.querySelector("#main")?.setAttribute("data-phone-marker", "1"));
      await fixture.database.sql("update public.cases set revision = revision + 1 where id=$1", [target.id]);
      await waitFor(
        watcher.page,
        "the realtime change to rebuild the board",
        () => Boolean(document.querySelector("#main")) && !document.querySelector("#main[data-phone-marker]"),
        undefined,
        ARRIVAL_MS,
      );
      const kept = await watcher.page.evaluate(() => ({
        id: document.activeElement?.id ?? null,
        full: (document.activeElement?.querySelector(".phone-full")?.getBoundingClientRect().width ?? 0) > 4,
      }));
      assert.deepEqual(kept, { id: maskId, full: true }, "a realtime redraw lost the revealed phone");

      assertConsoleQuiet(watcher, { name: "board phone window" });
      await watcher.context.close();
    });

    // After the second seed run, which compares case sets. The case it makes is never
    // opened on a staff screen.
    //
    // Typing rule: text goes in with `fill`, or `focus` then the keyboard.
    // Nothing clicks into a field, because that click is itself a press, and it
    // fires the `change` of the field left behind: the only press after typing
    // is the one a check is about, and it is sent once, with no retry helper.
    //
    // Moving: Continue walks every visible sub-step exactly once, from
    // before.ready to review.check (the gate holds 9.2 and 9.3 until the city
    // is fixed). Everywhere else the phase moves the way a person jumps
    // around: a rail link (`go-substep`), an alert, a Change.
    await phase("a client walks the version-2 intake, sub-step by sub-step", async () => {
      let v2Win = null;
      let againWin = null;
      // The console lines this phase causes on purpose, by their place in the
      // window's record: each is caught as it happens, beside the check that
      // causes it, so nothing else can pass under its pattern.
      const excused = new Set();
      try {
        v2Win = await openWindow(clientEngine);
        const page = v2Win.page;
        const box = (id) => page.locator(`#field-client-${id}`);
        const continueButton = page.locator('#intake-v2-form button[type="submit"]');
        const submitButton = page.locator('#intake-v2-form [data-case-action="SUBMIT"]');
        const confirmBox = page.locator("#field-confirmed");
        const railLink = (id) => page.locator(`.rail-sublink[data-substep="${id}"]`);
        const railToggle = (stepId) => page.locator(`.rail-toggle[data-step-id="${stepId}"]`);
        const stepOf = (id) => id.split(".")[0];
        const here = () =>
          page.evaluate(() => document.querySelector("#intake-v2-form")?.dataset.substep ?? null);
        const rail = (id) => railSub(page, id);
        // A move no check is about: wait for stillness, press, arrive.
        const goTo = async (control, id) => {
          await waitForQuiet(page);
          await control.click({ timeout: CLICK_MS });
          await waitForSubstep(page, id);
        };
        const railOpen = (stepId) =>
          page.evaluate((wanted) => {
            const toggle = document.querySelector(`.rail-toggle[data-step-id="${wanted}"]`);
            return {
              expanded: toggle?.getAttribute("aria-expanded") ?? null,
              hidden: document.getElementById(`rail-subs-${wanted}`)?.hidden ?? null,
            };
          }, stepId);
        // A rail step's toggle, and the keyboard staying on it (spec §3.2).
        const toggleRailStep = async (stepId, expanded) => {
          await waitForQuiet(page);
          await railToggle(stepId).click({ timeout: CLICK_MS });
          await waitFor(
            page,
            `the rail step ${stepId} to be ${expanded ? "expanded" : "collapsed"}`,
            ([wanted, open]) =>
              document
                .querySelector(`.rail-toggle[data-step-id="${wanted}"]`)
                ?.getAttribute("aria-expanded") === String(open) &&
              document.getElementById(`rail-subs-${wanted}`)?.hidden === !open,
            [stepId, expanded],
            RENDER_MS,
          );
          assert.equal(
            await page.evaluate(
              (wanted) =>
                document.activeElement?.matches(`.rail-toggle[data-step-id="${wanted}"]`) ?? false,
              stepId,
            ),
            true,
            `the ${stepId} toggle lost the keyboard`,
          );
        };
        // A rail jump. A collapsed step's links are hidden, so its toggle
        // opens it first; it then stays open (`rail-open:<step>`).
        const jump = async (id) => {
          await waitForQuiet(page);
          if ((await railOpen(stepOf(id))).expanded !== "true") await toggleRailStep(stepOf(id), true);
          await goTo(railLink(id), id);
        };
        // A radio redraws the page around itself, so it is read back, not
        // `check()`ed: the element Playwright pressed is gone by then.
        const choose = async (id, value) => {
          await waitForQuiet(page);
          await page.locator(`label[for="field-client-${id}-${value}"]`).click({ timeout: CLICK_MS });
          await waitFor(
            page,
            `${id} to come back as ${value}`,
            (selector) => document.querySelector(selector)?.checked === true,
            `#field-client-${id}-${value}`,
            RENDER_MS,
          );
        };
        const confirmTicked = (wanted) =>
          waitFor(
            page,
            `the confirmation to come back ${wanted ? "ticked" : "unticked"}`,
            (ticked) => document.querySelector("#field-confirmed")?.checked === ticked,
            wanted,
            RENDER_MS,
          );
        const keyboardNow = () =>
          page.evaluate(() => ({
            id: document.activeElement?.id ?? null,
            value: document.activeElement?.value ?? null,
            caret: document.activeElement?.selectionStart ?? null,
            scrollY: window.scrollY,
          }));
        const focused = () => page.evaluate(() => document.activeElement?.id ?? null);
        const readNode = (id) =>
          page.evaluate((wanted) => {
            const node = document.getElementById(wanted);
            return { className: node?.className ?? null, text: node?.textContent.trim() ?? null };
          }, id);
        const note = (id) => readNode(`field-client-${id}-note`);
        const railStep = (stepId) => readNode(`rail-step-${stepId}-status`);
        const chip = async () =>
          (await page.locator(".application-meta .save-chip").innerText()).trim();
        const header = () =>
          page.evaluate(() => {
            const intro = document.querySelector(".form-workspace .page-intro");
            return {
              overline: intro?.querySelector(".overline")?.textContent.trim() ?? null,
              title: intro?.querySelector("h1")?.textContent.trim() ?? null,
              count: intro?.querySelector(".substep-count")?.textContent.trim() ?? null,
            };
          });
        // Where the rail says the form is, read off the tree itself.
        const railHere = () =>
          page.evaluate(() => {
            const link = document.querySelector('.rail-sublink[aria-current="step"]');
            const step = document.querySelector(".rail-step.is-current");
            return {
              substep: document.querySelector("#intake-v2-form")?.dataset.substep ?? null,
              current: link?.dataset.substep ?? null,
              here: link?.querySelector(".rail-here")?.textContent.trim() ?? null,
              step: step?.dataset.stepId ?? null,
              expanded: step?.querySelector(".rail-toggle")?.getAttribute("aria-expanded") ?? null,
              shown: step ? step.querySelector(".rail-subs")?.hidden === false : null,
            };
          });
        // The review step's rail entries, in order: the gate decides 9.2 and 9.3.
        const reviewRail = () =>
          page.evaluate(() => [...document.querySelectorAll("#rail-subs-review .rail-sublink")].map((link) => link.dataset.substep));
        // Every mark on the rail, collapsed steps included.
        const railMarks = () =>
          page.evaluate(() =>
            Object.fromEntries(
              [...document.querySelectorAll('.rail-tree [id^="rail-"][id$="-status"]')].map(
                (span) => [span.id, `${span.className} | ${span.textContent.trim()}`],
              ),
            ),
          );
        // A marker is a property on a node: it survives an in-place update and
        // dies with a redraw. Set only once the page is still, because a late
        // realtime refresh from an earlier save is a legitimate redraw.
        const mark = (selector, name) =>
          page.evaluate(([wanted, key]) => {
            document.querySelector(wanted)[key] = true;
          }, [selector, name]);
        const marked = (selector, name) =>
          page.evaluate(
            ([wanted, key]) => document.querySelector(wanted)?.[key] === true,
            [selector, name],
          );
        // review.check's two blocks, as a person reads them.
        const alertsList = () =>
          page.evaluate(() =>
            [...document.querySelectorAll(".alerts-block .alerts-step")].map((group) => ({
              step: group.querySelector("h4")?.textContent.trim() ?? null,
              items: [...group.querySelectorAll(".alert-item")].map((item) => ({
                question: item.querySelector(".alert-q")?.textContent.trim() ?? null,
                flag: item.querySelector(".alert-flag")?.textContent.trim() ?? null,
                substep: item.dataset.substep ?? null,
                kind: item.className,
              })),
            })),
          );
        const warningsList = () =>
          page.evaluate(() => ({
            heading: document.querySelector(".warnings-block h3")?.textContent.trim() ?? null,
            items: [...document.querySelectorAll(".warnings-block .warning-item")].map((item) => ({
              label: item.querySelector("strong")?.textContent.trim() ?? null,
              detail: item.querySelector("small")?.textContent.trim() ?? null,
              focus: item.querySelector("button")?.dataset.focus ?? null,
            })),
          }));
        const cardStatus = (slot) => readNode(`doc-${slot.replace(/\./g, "-")}-status`);
        const markCard = async (slot, status, word) => {
          await waitForQuiet(page);
          await page
            .locator(`[data-action="mark-card"][data-slot="${slot}"][data-status="${status}"]`)
            .click({ timeout: CLICK_MS });
          await waitFor(
            page,
            `the ${slot} card to read ${word}`,
            ([id, wanted]) =>
              document.getElementById(id)?.textContent.trim() === `Status: ${wanted}`,
            [`doc-${slot.replace(/\./g, "-")}-status`, word],
            ARRIVAL_MS,
          );
        };
        // The mark the rail shows for a sub-step once the server has answered.
        const railReads = (id, text) =>
          waitFor(
            page,
            `the rail to mark ${id} ${JSON.stringify(text)}`,
            ([span, wanted]) => document.getElementById(span)?.textContent.trim() === wanted,
            [`rail-sub-${id.replace(/\./g, "-")}-status`, text],
            ARRIVAL_MS,
          );

        // Applicant B already has a case from an earlier phase (the offline
        // draft), so this is a new one, and every query below uses its id.
        await loginTestUser({ page, actor: applicantB, fixture });
        const reference = await startApplication(page);
        const own = await caseByReference(fixture, reference);
        assert.ok(own, "the generated reference names no case");
        const answer = (key) => caseAnswer(fixture, own.id, key);
        const redrawFromElsewhere = async () => {
          await mark("#intake-v2-form", "__beforeRedraw");
          await fixture.database.sql("update public.cases set revision=revision where id=$1", [
            own.id,
          ]);
          await waitFor(
            page,
            "a realtime change to rebuild the form",
            () => {
              const form = document.querySelector("#intake-v2-form");
              return Boolean(form) && form.__beforeRedraw !== true;
            },
            undefined,
            ARRIVAL_MS,
          );
          await waitForQuiet(page);
        };
        assert.equal(
          Number(
            (await one(fixture, "select intake_version from public.cases where id=$1", [own.id]))
              .intake_version,
          ),
          2,
        );
        await clickAction(page, "continue-intake");
        await waitForSubstep(page, "before.ready");

        // ---- The walk: Continue on every visible sub-step, once ----------
        // The gate: 9.2 and 9.3 need every alert fixed, and the walk keeps a gap
        // (the city) for review.check, so Continue walks up to 9.1.
        const WALKED = V2_WALK.slice(0, V2_WALK.indexOf("review.check") + 1);
        // The Form 14446 signature typed at 1.5, for the checks after it.
        let walkSignature = null;
        for (let at = 0; at < WALKED.length; at += 1) {
          const id = WALKED[at];
          const next = WALKED[at + 1] ?? null;
          if (at > 0) await waitForSubstep(page, id);
          // The rail marks where the form is, and the current step is open.
          assert.deepEqual(
            await railHere(),
            {
              substep: id,
              current: id,
              here: "You are here",
              step: stepOf(id),
              expanded: "true",
              shown: true,
            },
            `the rail on arriving at ${id}`,
          );
          let pressed = false;

          if (id === "before.ready") {
            assert.deepEqual(await header(), {
              overline: "BEFORE YOU START",
              title: "Before you start",
              count: "1 of 4",
            });
            assert.deepEqual(await railOpen("about"), { expanded: "false", hidden: true });
            // Another step's toggle opens it where it is: no move, no save.
            await toggleRailStep("about", true);
            assert.equal(await here(), "before.ready", "a rail toggle moved the form");
            assert.deepEqual(await railOpen("household"), { expanded: "false", hidden: true });
            // Every blank filled once, here, so the walk has its answers.
            await clickAction(page, "fill-fictional");
            await waitFor(
              page,
              "the fill to be announced",
              () => document.querySelector("#toast")?.textContent.includes("Fictional details filled in"),
              undefined,
              RENDER_MS,
            );
          }

          if (id === "before.service") {
            assert.deepEqual(await rail("before.ready"), {
              className: "rail-status is-done",
              text: "Done",
            });
            assert.equal(await box("service-drop_off").isChecked(), true);
            // The fill is saved: the rail now lists exactly the walk (the
            // locked sub-steps too), less 9.2 and 9.3: the fill never
            // consents to or signs Form 14446, so the review gate is shut.
            assert.deepEqual(
              await page.evaluate(() =>
                [...document.querySelectorAll(".rail-sublink")].map((link) => link.dataset.substep),
              ),
              V2_WALK.filter((id) => id !== "review.summary" && id !== "review.submit"),
              "the rail does not list the sub-steps this example shows",
            );
          }

          if (id === "before.virtual") {
            // The Form 14446 gate (add-form-14446-consent): until 0.4 is
            // ticked, every step after "Before you start" is locked on the
            // rail (no link), and Continue waits, with a line saying why.
            const shut = await page.evaluate(() => ({
              aboutHead: document.querySelectorAll('.rail-step[data-step-id="about"] .rail-link.is-locked').length,
              aboutLinks: document.querySelectorAll('.rail-step[data-step-id="about"] [data-action="go-substep"]').length,
              lockedSteps: [...document.querySelectorAll(".rail-step")]
                .filter((step) => step.querySelector(".rail-link.is-locked"))
                .map((step) => step.dataset.stepId),
              links: [...document.querySelectorAll('.rail-tree [data-action="go-substep"]')].map(
                (link) => link.dataset.substep,
              ),
            }));
            assert.equal(shut.aboutHead, 1, "About you is not locked before the consent");
            assert.equal(shut.aboutLinks, 0, "About you has a link before the consent");
            assert.deepEqual(
              shut.lockedSteps,
              [...new Set(V2_WALK.map(stepOf))].filter((stepId) => stepId !== "before"),
              "the steps after Before you start are not all locked",
            );
            assert.ok(
              shut.links.every((substep) => stepOf(substep) === "before"),
              `a link past Before you start before the consent: ${JSON.stringify(shut.links)}`,
            );
            assert.equal(await continueButton.isDisabled(), true, "Continue was on before the consent");
            assert.equal(await continueButton.getAttribute("aria-describedby"), "consent-blocked");
            assert.equal(
              await page.locator("#consent-blocked").innerText(),
              "We need this consent to prepare your return. If you'd rather not give it, please call PCDC at 215-922-6156.",
            );
            assert.equal(await box("vc_agree-yes").isChecked(), false, "Fill fictional details gave the consent");
            await tickBox(page, "field-client-vc_agree-yes");
            await waitFor(
              page,
              "the rail to unlock after the consent",
              () =>
                !document.querySelector(".rail-tree .is-locked") &&
                Boolean(document.querySelector('.rail-step[data-step-id="about"] .rail-link[data-action="go-substep"]')),
              undefined,
              RENDER_MS,
            );
            assert.equal(await continueButton.isDisabled(), false, "Continue stayed off after the consent");
            assert.equal(await page.locator("#consent-blocked").count(), 0, "the consent line outlived the consent");
          }

          if (id === "about.you") {
            // A realtime redraw keeps the keyboard, the caret and the scroll.
            await waitForQuiet(page);
            await page.evaluate(() => window.scrollBy(0, 160));
            await box("tp_middle_name").focus();
            await page.keyboard.type("Xia");
            await waitForQuiet(page);
            const typed = await page.evaluate(() => {
              document.activeElement.setSelectionRange(2, 2);
              return {
                id: document.activeElement.id,
                value: document.activeElement.value,
                caret: document.activeElement.selectionStart,
                scrollY: window.scrollY,
              };
            });
            assert.equal(typed.id, "field-client-tp_middle_name");
            assert.ok(typed.scrollY > 0, "the page never scrolled, so keeping the scroll proves nothing");
            await redrawFromElsewhere();
            assert.deepEqual(
              await keyboardNow(),
              typed,
              "a realtime redraw moved the keyboard, the caret or the scroll",
            );

            // Leaving a text field doesn't redraw.
            await waitForQuiet(page);
            await mark("#intake-v2-form", "__beforeTab");
            await page.keyboard.press("Tab");
            await waitForQuiet(page);
            assert.equal(
              await marked("#intake-v2-form", "__beforeTab"),
              true,
              "leaving a text field redrew the page",
            );
            assert.equal(await focused(), "field-client-tp_last_name");

            // Continue after typing, with a real mouse and one press: the
            // `change` of the field left behind fires on that press and must
            // not swallow it.
            await waitForQuiet(page);
            await box("email").fill("mei.lin@example.com");
            await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
            await continueButton.click({ timeout: CLICK_MS });
            pressed = true;
          }

          if (id === "about.address") {
            assert.equal(await answer("email"), "mei.lin@example.com");
            assert.equal(await answer("tp_middle_name"), "Xia");
            await waitForQuiet(page);
            const opened = await keyboardNow();
            assert.equal(opened.scrollY, 0, "the new sub-step did not open at the top");
            assert.equal(opened.id, "main", "the new sub-step did not put the keyboard on main");
            // A never-married client: the spouse's sub-step is hidden, so this
            // is the second of five.
            assert.deepEqual(await header(), {
              overline: "STEP 1 OF 9 · ABOUT YOU",
              title: "Mailing address",
              count: "2 of 6",
            });
            assert.equal(await rail("about.spouse"), null, "a never-married client's rail lists the spouse");
            // A gap left on purpose: review.check lists it later.
            await box("addr_city").fill("");
          }

          if (id === "about.marital") {
            assert.deepEqual(await rail("about.address"), {
              className: "rail-status is-needs",
              text: "Needs answers",
            });
            assert.deepEqual(await railStep("about"), {
              className: "rail-status is-needs",
              text: "Needs answers",
            });
            assert.deepEqual(await rail("about.you"), { className: "rail-status is-done", text: "Done" });
            assert.equal(await answer("addr_city"), null, "the cleared city is still on the server");
            // The phone's "All steps" opens the tree at narrow widths, and the
            // keyboard stays on it; the screenshot shows the open tree.
            await page.setViewportSize({ width: MOBILE_WIDTH, height: 900 });
            const allSteps = page.locator('[data-action="toggle-panel"][data-panel="rail-all"]');
            await waitForQuiet(page);
            await allSteps.click({ timeout: CLICK_MS });
            await waitFor(
              page,
              "the phone's step list to open",
              () =>
                document.querySelector("#rail-tree")?.classList.contains("is-open") &&
                document
                  .querySelector('[data-action="toggle-panel"][data-panel="rail-all"]')
                  ?.getAttribute("aria-expanded") === "true",
              undefined,
              RENDER_MS,
            );
            assert.equal(
              await page.evaluate(
                () => document.activeElement?.dataset.panel ?? null,
              ),
              "rail-all",
              "All steps lost the keyboard",
            );
            await shoot(page, "intake-v2-rail-tree");
            await page.setViewportSize({ width: MOBILE_WIDTH, height: 900 });
            await waitForQuiet(page);
            await allSteps.click({ timeout: CLICK_MS });
            await waitFor(
              page,
              "the phone's step list to close",
              () => !document.querySelector("#rail-tree")?.classList.contains("is-open"),
              undefined,
              RENDER_MS,
            );
            await page.setViewportSize(DESKTOP);
          }

          if (id === "about.sign") {
            // Form 14446's signatures (add-form-14446-consent): the details it
            // will print come first, read-only, and the date is asked only
            // once there is a signature, which fills it with today.
            assert.equal(await page.locator("#intake-v2-form .sign-details").count(), 1, "1.5 shows no details");
            assert.equal(await box("vc_tp_date-year").count(), 0, "1.5 asked the date before the signature");
            walkSignature = await sign14446(page);
          }

          if (id === "income.wages") {
            // A sub-step with a lead line shows it, and no section intro.
            assert.deepEqual(
              await page.evaluate(() => ({
                lead: document.querySelector("#intake-v2-form .q-lead")?.textContent.trim() ?? null,
                intros: document.querySelectorAll("#intake-v2-form .q-intro").length,
              })),
              { lead: "Did you receive any of these in 2025?", intros: 0 },
            );
            // The label can carry a range note after the wording, so compare its start.
            assert.ok(
              (await page.evaluate(() => document.querySelector('[data-q="inc_wages_job_count"] .q-label')?.textContent.trim() ?? "")).startsWith(
                "How many jobs did you have in 2025?",
              ),
              "Q9.1a reads the not-married wording",
            );
            assert.deepEqual(await header(), {
              overline: "STEP 3 OF 9 · INCOME",
              title: "Wages and tips",
              count: "1 of 6",
            });
          }

          if (id === "about.situation") {
            // Never married: Q5.3 asks the client directly, with Yes/No radio buttons.
            const citizen = await page.evaluate(() => ({
              legend: document.querySelector('[data-q="us_citizen"] .q-label')?.textContent.trim() ?? "",
              radios: document.querySelectorAll('[data-q="us_citizen"] input[type="radio"]').length,
              boxes: document.querySelectorAll('[data-q="us_citizen"] input[type="checkbox"]').length,
            }));
            assert.ok(citizen.legend.startsWith("Are you a U.S. citizen?"), citizen.legend);
            assert.deepEqual([citizen.radios, citizen.boxes], [2, 0]);
          }

          if (id === "review.check") {
            // Arriving by Continue puts the keyboard on the alerts heading.
            await waitForQuiet(page);
            assert.equal(await focused(), "alerts-title");
            // The gate: the city is missing, so Continue waits, a line says
            // why, and the review step lists 9.1 alone.
            assert.equal(await continueButton.isDisabled(), true, "Continue was on with an alert");
            assert.equal(await continueButton.getAttribute("aria-describedby"), "continue-blocked");
            assert.equal(await page.locator("#continue-blocked").innerText(), "Fix the items above to continue.");
            assert.deepEqual(await reviewRail(), ["review.check"]);
            assert.equal(
              await page.locator(".rail-progress p").innerText(),
              `Part ${WALKED.length} of ${WALKED.length}`,
            );
            // The alert is the way on: it opens its sub-step, and leaving
            // review.check saves its visit.
            await goTo(page.locator('.alert-item[data-substep="about.address"]'), "about.address");
            pressed = true;
          }

          if (next && !pressed) {
            await waitForQuiet(page);
            await continueButton.click({ timeout: CLICK_MS });
          }
        }
        assert.deepEqual(
          (
            await one(fixture, "select intake_visited from public.cases where id=$1", [own.id])
          ).intake_visited,
          // review.check too: its alert left it.
          [...WALKED].sort(),
          "the server's visits are not the walk",
        );

        // ---- 4b's checks, moving by rail ---------------------------------

        // A trailing space survives a redraw that rebuilds the draft (spec
        // 2026-09-30 §2.5). The draft must not be dirty: a dirty draft is
        // never rebuilt when the revision is unchanged, and would pass
        // without the rule.
        await jump("about.you");
        assert.equal(await answer("tp_middle_name"), "Xia");
        await waitForQuiet(page);
        await box("tp_middle_name").focus();
        // The caret to the end by hand: macOS's End key doesn't move it in a
        // text box, in either engine.
        await page.evaluate(() => {
          const field = document.activeElement;
          field.setSelectionRange(field.value.length, field.value.length);
        });
        await page.keyboard.type(" ");
        assert.doesNotMatch(await chip(), /Unsaved changes/, "a trailing space made the draft dirty");
        await redrawFromElsewhere();
        const spaced = await keyboardNow();
        assert.deepEqual(
          { id: spaced.id, value: spaced.value, caret: spaced.caret },
          { id: "field-client-tp_middle_name", value: "Xia ", caret: 4 },
          "a redraw that rebuilt the draft lost the trailing space or the caret",
        );
        await page.keyboard.type("o");
        assert.equal(await box("tp_middle_name").inputValue(), "Xia o");

        // A rail link after typing: one press, and what was typed is saved.
        await waitForQuiet(page);
        await box("tp_job_title").fill("Teacher");
        await railLink("about.address").click({ timeout: CLICK_MS });
        await waitForSubstep(page, "about.address");
        assert.equal(await answer("tp_job_title"), "Teacher");
        assert.equal(await answer("tp_middle_name"), "Xia o");

        // An office change that lands during a press on a rail link. The
        // redraw waits for the press, so the boxes still say "Teacher" while
        // the draft already says "Librarian": the move must not sweep the
        // stale boxes back over the office's edit.
        await jump("about.you");
        await waitForQuiet(page);
        // Warm the realtime path first: a no-change bump from the office whose
        // re-read is waited for, so the change under the press is not the
        // first one this window has seen in a while (the hold lasts 2 seconds,
        // and a cold delivery in Firefox could outlast it).
        const warmed = page.waitForResponse(
          (response) => response.url().includes("/rest/v1/case_document_cards"),
          { timeout: ARRIVAL_MS },
        );
        await fixture.database.sql("update public.cases set revision = revision + 1 where id=$1", [own.id]);
        await warmed;
        await waitForQuiet(page);
        assert.doesNotMatch(await chip(), /Unsaved changes/, "the draft must be clean for this check");
        await mark("#intake-v2-form", "__beforeOffice");
        const heldLink = railLink("about.address");
        await heldLink.scrollIntoViewIfNeeded();
        const pressAt = await heldLink.boundingBox();
        await page.mouse.move(pressAt.x + pressAt.width / 2, pressAt.y + pressAt.height / 2);
        await page.mouse.down();
        // The re-read a realtime change causes ends with the document cards.
        // The wait is the suite's usual arrival time, not a tight window: a
        // slow realtime delivery is not a failure here. What the check below
        // pins is that the page has not redrawn by the time the re-read is in,
        // which fails by itself if the hold's 2-second safety timer ran out.
        const reread = page.waitForResponse(
          (response) => response.url().includes("/rest/v1/case_document_cards"),
          { timeout: ARRIVAL_MS },
        );
        const pressedAt = Date.now();
        await fixture.database.sql(
          `update public.cases set answers = answers || '{"tp_job_title":"Librarian"}'::jsonb,
             revision = revision + 1 where id=$1`,
          [own.id],
        );
        await reread;
        const rereadMs = Date.now() - pressedAt;
        await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 100)));
        assert.equal(
          await marked("#intake-v2-form", "__beforeOffice"),
          true,
          `the page redrew during the press, so the stale-box case was not reached (the re-read came ${rereadMs} ms into the press; the hold lasts 2000 ms)`,
        );
        assert.equal(await box("tp_job_title").inputValue(), "Teacher");
        await page.mouse.up();
        await waitForSubstep(page, "about.address");
        await waitForQuiet(page);
        assert.equal(
          await answer("tp_job_title"),
          "Librarian",
          "the move wrote the stale box back over the office's edit",
        );
        await jump("about.you");
        assert.equal(await box("tp_job_title").inputValue(), "Librarian");

        // In place on about.you: its note and its rail mark follow the
        // typing, and the note is the same node throughout.
        assert.deepEqual(await rail("about.you"), { className: "rail-status is-done", text: "Done" });
        await waitForQuiet(page);
        await box("tp_first_name").fill("");
        assert.equal((await note("tp_first_name")).text, "Needs an answer");
        assert.match((await rail("about.you")).className, /\bis-needs\b/);
        await waitForQuiet(page);
        await mark("#field-client-tp_first_name-note", "__kept");
        await page.keyboard.type("Mei");
        assert.equal(await box("tp_first_name").inputValue(), "Mei");
        assert.deepEqual(await note("tp_first_name"), { className: "q-note", text: "" });
        assert.deepEqual(await rail("about.you"), { className: "rail-status is-done", text: "Done" });
        assert.equal(
          await marked("#field-client-tp_first_name-note", "__kept"),
          true,
          "typing replaced the note instead of updating it",
        );

        // A long answer's count, with no redraw.
        await jump("notes.anything");
        await waitForQuiet(page);
        await mark("#intake-v2-form", "__beforeLong");
        const notes = box("additional_notes");
        await notes.fill(LONG_NOTE);
        await notes.press("s");
        assert.equal(
          (await page.locator("#field-client-additional_notes-count").textContent()).trim(),
          "4,601 of 5,000 characters",
        );
        assert.equal(await marked("#intake-v2-form", "__beforeLong"), true, "a long answer redrew the page");
        await notes.fill("");

        // Invalid values (spec 2026-09-30 §2.5): leaving with a bad email
        // keeps it out of the save, reveals it and marks the rail.
        await jump("about.you");
        await waitForQuiet(page);
        await box("tp_job_title").fill("Baker");
        await box("email").fill("not-an-email");
        await railLink("about.address").click({ timeout: CLICK_MS });
        await waitForSubstep(page, "about.address");
        await waitForQuiet(page);
        assert.deepEqual(await rail("about.you"), {
          className: "rail-status is-needs",
          text: "Needs answers",
        });
        assert.equal(await chip(), "1 answer needs checking");
        assert.equal(await answer("tp_job_title"), "Baker", "the rest of about.you was not saved");
        assert.equal(await answer("email"), "mei.lin@example.com", "an invalid email reached the server");

        // The gate (design D1, D4): with an invalid email and no city, neither
        // the summary nor Submit is on the rail, and 9.1's Continue waits.
        // (9.3 can't be drawn with an alert. The SUBMIT guard's redirect, for
        // a press on a page drawn before an alert came back, is the
        // controller's guardSubmit and is unit-tested there; its unticked-box
        // refusal is checked at Submit below.)
        await jump("review.check");
        assert.deepEqual(await reviewRail(), ["review.check"]);
        assert.equal(await continueButton.isDisabled(), true, "Continue was on with two alerts");
        assert.equal(await chip(), "1 answer needs checking");

        // review.check lists both, in sub-step order, under the step.
        await jump("review.check");
        await waitForQuiet(page);
        assert.equal(await focused(), "alerts-title", "a rail jump to review.check left the heading");
        assert.deepEqual(await alertsList(), [
          {
            step: "Step 1: About you",
            items: [
              {
                question: "Email (optional)",
                flag: "Needs a change",
                substep: "about.you",
                kind: "alert-item is-invalid",
              },
              {
                question: "City",
                flag: "Needs an answer",
                substep: "about.address",
                kind: "alert-item is-missing",
              },
            ],
          },
        ]);

        // An alert goes to its sub-step, where the note says what to fix.
        await goTo(page.locator('.alert-item.is-invalid[data-substep="about.you"]'), "about.you");
        assert.deepEqual(await note("email"), {
          className: "q-note is-invalid",
          text: "Enter a valid email address.",
        });
        assert.equal(await box("email").inputValue(), "not-an-email");
        const emailNoteHeight = await page
          .locator("#field-client-email-note")
          .evaluate((node) => node.offsetHeight);
        await waitForQuiet(page);
        await mark("#field-client-email-note", "__kept");
        await mark("#intake-v2-form", "__beforeFix");
        await box("email").fill("mei.lin@example.org");
        assert.deepEqual(await note("email"), { className: "q-note", text: "" });
        assert.equal(await marked("#field-client-email-note", "__kept"), true, "fixing the email replaced its note");
        assert.equal(await marked("#intake-v2-form", "__beforeFix"), true, "fixing the email redrew the page");
        assert.match((await rail("about.you")).className, /\bis-done\b/);
        await railLink("about.address").click({ timeout: CLICK_MS });
        await waitForSubstep(page, "about.address");
        assert.equal(await answer("email"), "mei.lin@example.org");
        await waitForQuiet(page);
        assert.doesNotMatch(await chip(), /checking/);

        // ---- Documents (spec 2026-10-04 §6) ------------------------------
        await jump("documents.identity");
        const photo = page.locator("#doc-photo_id-tp");
        const photoText = await photo.textContent();
        assert.match(photoText, /Upload to PCDC/);
        assert.match(photoText, /I've uploaded it/);
        assert.match(photoText, /The file goes to PCDC's OneDrive, not ViTally/);
        assert.match(photoText, /Only PCDC staff can confirm receipt/);
        assert.equal(await photo.locator(".doc-upload a").count(), 1);
        assert.equal(await photo.locator(".doc-upload button").count(), 1);
        assert.deepEqual(await cardStatus("photo_id.tp"), {
          className: "doc-status is-not_done",
          text: "Status: Not done",
        });
        assert.deepEqual(await rail("documents.identity"), {
          className: "rail-status is-docs",
          text: "Needs documents",
        });
        assert.equal(await cardRow(fixture, own.id, "photo_id.tp"), null);
        // "Later" for one Needed card: the other still owes, so the mark stays.
        await markCard("photo_id.tp", "later", "Later");
        await waitForQuiet(page);
        assert.equal(await focused(), "doc-photo_id-tp-status", "a mark left the keyboard off its status");
        assert.deepEqual(await cardRow(fixture, own.id, "photo_id.tp"), {
          slot_id: "photo_id.tp",
          status: "later",
          group_override: null,
        });
        assert.deepEqual(await rail("documents.identity"), {
          className: "rail-status is-docs",
          text: "Needs documents",
        });
        // Every Needed card marked: Done.
        await markCard("ssn.tp", "none", "Don't have");
        await railReads("documents.identity", "Done");
        assert.deepEqual(await rail("documents.identity"), { className: "rail-status is-done", text: "Done" });
        // "Mark as not done" puts it back: the row stays, with no status.
        await markCard("ssn.tp", "not_done", "Not done");
        await railReads("documents.identity", "Needs documents");
        assert.deepEqual(await cardRow(fixture, own.id, "ssn.tp"), {
          slot_id: "ssn.tp",
          status: null,
          group_override: null,
        });
        // The Maybe needed group opens in place, and keeps the keyboard.
        const maybeToggle = page.locator('[data-action="toggle-panel"][data-panel="maybe:documents.identity"]');
        assert.equal(await maybeToggle.getAttribute("aria-expanded"), "false");
        await waitForQuiet(page);
        await maybeToggle.click({ timeout: CLICK_MS });
        await waitFor(
          page,
          "the Maybe needed cards",
          () =>
            document
              .querySelector('[data-panel="maybe:documents.identity"]')
              ?.getAttribute("aria-expanded") === "true" &&
            Boolean(document.querySelector('.doc-maybe .doc-card[data-slot^="ssn.hh."]')),
          undefined,
          RENDER_MS,
        );
        assert.equal(
          await page.evaluate(() => document.activeElement?.dataset.panel ?? null),
          "maybe:documents.identity",
        );
        await shoot(page, "intake-v2-documents");

        // ---- Review & submit (spec 2026-10-04 §5) ------------------------
        await jump("review.check");
        assert.deepEqual(await alertsList(), [
          {
            step: "Step 1: About you",
            items: [
              {
                question: "City",
                flag: "Needs an answer",
                substep: "about.address",
                kind: "alert-item is-missing",
              },
            ],
          },
        ]);
        const warnings = await warningsList();
        assert.equal(warnings.heading, "You can still submit");
        assert.deepEqual(
          warnings.items.find((item) => item.focus === "doc-photo_id-tp"),
          {
            label: "Photo ID (driver's license, state ID, passport)",
            detail: `${await answer("tp_first_name")} ${await answer("tp_last_name")} · Later`,
            focus: "doc-photo_id-tp",
          },
          "the Later card is not under You can still submit",
        );
        await shoot(page, "intake-v2-review-check");
        // "Upload now" lands on the card itself.
        await goTo(
          page.locator('.warning-item [data-focus="doc-photo_id-tp"]'),
          "documents.identity",
        );
        await waitForQuiet(page);
        assert.equal(await focused(), "doc-photo_id-tp", "Upload now did not land on its card");
        await jump("review.check");
        await goTo(page.locator('.alert-item[data-substep="about.address"]'), "about.address");
        assert.deepEqual(await note("addr_city"), {
          className: "q-note is-missing",
          text: "Needs an answer",
        });
        await waitForQuiet(page);
        await box("addr_city").fill("Philadelphia");
        assert.deepEqual(await rail("about.address"), { className: "rail-status is-done", text: "Done" });
        await jump("review.check");
        assert.deepEqual(await alertsList(), [], "an alert outlived its fix");

        // With nothing wrong, Continue on 9.1 opens the summary, and the rail
        // lists it; Continue on 9.2 earns 9.3.
        assert.deepEqual(await reviewRail(), ["review.check", "review.summary"]);
        await goTo(continueButton, "review.summary");
        assert.deepEqual(await reviewRail(), ["review.check", "review.summary"], "9.3 before Continue on 9.2");
        await goTo(continueButton, "review.submit");
        assert.deepEqual(await reviewRail(), ["review.check", "review.summary", "review.submit"]);
        assert.ok(
          (await one(fixture, "select intake_visited from public.cases where id=$1", [own.id])).intake_visited.includes("review.submit"),
          "the earned 9.3 was not saved",
        );

        // Submit: on only with the box ticked. Its guard re-checks the draft
        // itself: an unticked box is refused even when Submit is turned on by
        // hand, the one way to reach that state on purpose.
        const forceSubmit = async () => {
          await waitForQuiet(page);
          await submitButton.evaluate((button) => {
            button.disabled = false;
          });
          await submitButton.click({ timeout: CLICK_MS });
        };
        assert.equal(await confirmBox.isChecked(), false);
        assert.equal(await submitButton.isDisabled(), true, "Submit was on before the box was ticked");
        await forceSubmit();
        await waitFor(
          page,
          "the unconfirmed Submit to be refused",
          () =>
            document.querySelector("#toast")?.textContent.trim() ===
            "Confirm that you have checked your answers first.",
          undefined,
          RENDER_MS,
        );
        assert.equal(
          await page.evaluate(() => document.querySelector("#toast")?.dataset.kind),
          "warning",
          "the unconfirmed Submit's toast is not a warning",
        );
        assert.equal(await here(), "review.submit", "an unconfirmed Submit moved the form");
        assert.equal((await caseById(fixture, own.id)).stage, "draft", "an unconfirmed Submit was sent");
        await tickBox(page, "field-confirmed");
        assert.equal(await submitButton.isDisabled(), false, "Submit stayed off with nothing wrong");
        await waitForQuiet(page);
        await confirmBox.click({ timeout: CLICK_MS });
        await confirmTicked(false);
        assert.equal(await submitButton.isDisabled(), true, "Submit was on with the box unticked");
        await tickBox(page, "field-confirmed");
        assert.equal(await submitButton.isDisabled(), false);

        // ---- The summary page (design D6-D8) ------------------------------
        await jump("review.summary");
        const order = await page.evaluate(() =>
          [...document.querySelectorAll("#intake-v2-form > div, #intake-v2-form > p")].map((node) => node.className || node.id),
        );
        assert.deepEqual(
          order.filter((name) => ["summary-intro", "summary-tools", "summary-fold", "summary-print"].includes(name)),
          ["summary-intro", "summary-tools", "summary-fold", "summary-print"],
          "the summary page's order",
        );
        assert.equal(
          await page.locator(".summary-intro p").first().innerText(),
          "Here is a summary of everything you told us in your application.",
        );
        // One section folds from its heading, and the keyboard stays on it.
        const aboutToggle = page.locator('.summary-toggle[data-panel="summary-shut:about"]');
        await waitForQuiet(page);
        await aboutToggle.click({ timeout: CLICK_MS });
        await waitFor(
          page,
          "About you to collapse",
          () => document.getElementById("summary-body-about")?.hidden === true,
          undefined,
          RENDER_MS,
        );
        assert.equal(await aboutToggle.getAttribute("aria-expanded"), "false");
        assert.equal(
          await page.evaluate(() => document.activeElement?.dataset.panel ?? null),
          "summary-shut:about",
        );
        // The Print button's printout shows it anyway. The press sets
        // body.print-summary and opens the print dialog, which a story can't
        // close, so the class is set by hand under print media instead.
        await page.evaluate(() => document.body.classList.add("print-summary"));
        await page.emulateMedia({ media: "print" });
        assert.deepEqual(
          await page.evaluate(() => {
            const body = document.getElementById("summary-body-about");
            return { display: getComputedStyle(body).display, shown: body.offsetHeight > 0 };
          }),
          { display: "block", shown: true },
          "a collapsed section does not print",
        );
        await page.emulateMedia({ media: "screen" });
        await page.evaluate(() => document.body.classList.remove("print-summary"));
        // Collapse all and Expand all, each keeping the keyboard.
        for (const [button, hidden] of [["summary-collapse-all", true], ["summary-expand-all", false]]) {
          await waitForQuiet(page);
          await page.locator(`#${button}`).click({ timeout: CLICK_MS });
          await waitFor(
            page,
            `every section to be ${hidden ? "collapsed" : "expanded"}`,
            (wanted) => [...document.querySelectorAll(".summary-body")].every((body) => body.hidden === wanted),
            hidden,
            RENDER_MS,
          );
          assert.equal(await focused(), button, `${button} lost the keyboard`);
        }
        // The fold is kept while moving: collapse About you, Change, come back.
        await waitForQuiet(page);
        await aboutToggle.click({ timeout: CLICK_MS });
        await waitFor(page, "About you to collapse again", () => document.getElementById("summary-body-about")?.hidden === true, undefined, RENDER_MS);
        await goTo(page.locator('.summary-print [data-action="change-substep"][data-substep="income.wages"]'), "income.wages");
        await goTo(page.locator('[data-action="back-to-summary"]'), "review.summary");
        assert.equal(await page.evaluate(() => document.getElementById("summary-body-about")?.hidden), true, "the fold was lost");
        await waitForQuiet(page);
        await aboutToggle.click({ timeout: CLICK_MS });
        await waitFor(page, "About you to expand", () => document.getElementById("summary-body-about")?.hidden === false, undefined, RENDER_MS);

        // An alert brought back from a Change: "Back to summary" lands on 9.1,
        // and 9.2 and 9.3 hide until it is fixed (brainstorm Q2-A).
        await goTo(page.locator('.summary-print [data-action="change-substep"][data-substep="about.address"]'), "about.address");
        await waitForQuiet(page);
        await box("addr_city").fill("");
        await goTo(page.locator('[data-action="back-to-summary"]'), "review.check");
        assert.deepEqual(await reviewRail(), ["review.check"]);
        await goTo(page.locator('.alert-item[data-substep="about.address"]'), "about.address");
        await waitForQuiet(page);
        await box("addr_city").fill("Philadelphia");
        await jump("review.check");
        assert.deepEqual(await reviewRail(), ["review.check", "review.summary", "review.submit"], "the fix did not bring 9.2 and 9.3 back");
        await jump("review.summary");
        await goTo(
          page.locator('.summary-print [data-action="change-substep"][data-substep="about.address"]'),
          "about.address",
        );
        assert.equal(await continueButton.count(), 0, "Continue is still offered during a Change");
        await goTo(page.locator('[data-action="back-to-summary"]'), "review.summary");
        // Enter in the one text box of a sub-step submits the form: during a
        // Change it goes back to the summary too, not on to the next part.
        await goTo(
          page.locator('.summary-print [data-action="change-substep"][data-substep="income.wages"]'),
          "income.wages",
        );
        await waitForQuiet(page);
        await box("inc_wages_job_count").focus();
        await page.keyboard.press("Enter");
        await waitForSubstep(page, "review.summary");
        await shoot(page, "intake-v2-summary");

        // ---- Show-if, a fill that follows the draft, and the senior switch
        await jump("about.marital");
        // A recently widowed client (add-widowed-spouse-rules): a 2025 death
        // brings "Your late spouse" with the job title and no phone; 2015 takes
        // the sub-step away again. The year redraws on change, as a signature does.
        await choose("marital_status", "widowed");
        await waitFor(page, "the death year", () => Boolean(document.querySelector("#field-client-spouse_death_year")), undefined, RENDER_MS);
        await box("spouse_death_year").fill("2025");
        await page.keyboard.press("Tab");
        await waitFor(
          page,
          "the rail to list Your late spouse",
          () => document.querySelector('.rail-sublink[data-substep="about.spouse"] .rail-subtitle')?.textContent.trim() === "Your late spouse",
          undefined,
          RENDER_MS,
        );
        await jump("about.spouse");
        await waitForQuiet(page);
        assert.equal(
          await page.evaluate(() => document.querySelector(".page-intro h1")?.textContent.trim()),
          "Your late spouse",
        );
        assert.equal(await box("sp_job_title").count(), 1, "a 2025 death asks the job title");
        assert.equal(await box("sp_phone").count(), 0, "a late spouse has no phone");
        await jump("about.marital");
        await waitForQuiet(page);
        await box("spouse_death_year").fill("2015");
        await page.keyboard.press("Tab");
        await waitFor(page, "the late spouse to leave the rail", () => !document.querySelector('.rail-sublink[data-substep="about.spouse"]'), undefined, RENDER_MS);
        await choose("marital_status", "married");
        await waitFor(
          page,
          "the married questions",
          () => Boolean(document.querySelector("#field-client-married_last_day-yes")),
          undefined,
          RENDER_MS,
        );
        await clickAction(page, "fill-fictional");
        await waitFor(
          page,
          "the married questions to be filled",
          () => document.querySelector("#field-client-married_last_day-yes")?.checked === true,
          undefined,
          RENDER_MS,
        );
        assert.notEqual(await rail("about.spouse"), null, "a married client's rail has no spouse");

        // Married now: the wages lead and Q9.1a name the spouse again.
        await jump("income.wages");
        // The move saved the second Fill: it kept the client's own Form
        // 14446 consent and signature.
        assert.deepEqual(
          [JSON.parse((await answer("vc_agree")) ?? "null"), await answer("vc_review"), await answer("vc_tp_signature")],
          [["yes"], "yes", walkSignature],
          "Fill fictional details changed the client's Form 14446 answers",
        );
        await waitFor(
          page,
          "the married wages lead",
          () => document.querySelector("#intake-v2-form .q-lead")?.textContent.trim() === "Did you or your spouse receive any of these in 2025?",
          undefined,
          RENDER_MS,
        );
        assert.ok(
          (await page.evaluate(() => document.querySelector('[data-q="inc_wages_job_count"] .q-label')?.textContent.trim() ?? "")).startsWith(
            "How many jobs did you and your spouse have in 2025?",
          ),
          "a married client's Q9.1a names the spouse",
        );

        // Married: Q5.3 is the "who" question again, with three check boxes.
        await jump("about.situation");
        await waitFor(
          page,
          "the married Q5.3 check boxes",
          () => document.querySelectorAll('[data-q="us_citizen"] input[type="checkbox"]').length === 3,
          undefined,
          RENDER_MS,
        );
        assert.ok(
          (await page.evaluate(() => document.querySelector('[data-q="us_citizen"] .q-label')?.textContent.trim() ?? "")).startsWith(
            "Who is a U.S. citizen?",
          ),
        );

        // A household member's middle name sits between first and last name
        // (change require-15080-signatures-and-household-middle-name).
        await jump("household.members");
        await waitFor(
          page,
          "the first member's middle-name box",
          () => Boolean(document.querySelector('[data-q="hh"][data-member="0"][data-sub="middle_name"]')),
          undefined,
          RENDER_MS,
        );
        assert.deepEqual(
          await page.evaluate(() =>
            [...document.querySelectorAll('[data-q="hh"][data-member="0"][data-sub]')]
              .map((el) => el.dataset.sub)
              .filter((sub) => sub !== "member_id")
              .slice(0, 3),
          ),
          ["first_name", "middle_name", "last_name"],
        );
        await page.locator('[data-q="hh"][data-member="0"][data-sub="middle_name"]').fill("Q");
        await page.keyboard.press("Tab");
        // A version-2 draft is saved by the move to another sub-step, not by
        // leaving a box, so the server is read after the move.
        await jump("notes.anything");
        assert.equal(JSON.parse(await answer("hh"))[0].middle_name, "Q");

        await jump("refund.consent");
        const consentWording = (wanted) =>
          waitFor(
            page,
            `the consent question to read ${JSON.stringify(wanted)}`,
            (text) =>
              document.querySelector('[data-q="gcf_consent"] legend')?.textContent.trim() === text,
            wanted,
            RENDER_MS,
          );
        const senior = page.locator('[data-action="toggle-senior"]');
        await consentWording("Do you consent to this disclosure?");
        await clickAction(page, "toggle-senior");
        await consentWording("Do you agree to let your tax information be shared this way?");
        assert.equal(await senior.getAttribute("aria-pressed"), "true");
        await shoot(page, "intake-v2-senior");
        await clickAction(page, "toggle-senior");
        await consentWording("Do you consent to this disclosure?");
        assert.equal(await senior.getAttribute("aria-pressed"), "false");

        // The spouse's signature is the one text answer that shows another
        // question: leaving it is the change that redraws.
        await choose("gcf_consent", "yes");
        await waitFor(
          page,
          "both signature boxes",
          () =>
            Boolean(document.querySelector("#field-client-gcf_tp_signature")) &&
            Boolean(document.querySelector("#field-client-gcf_sp_signature")),
          undefined,
          RENDER_MS,
        );
        await waitForQuiet(page);
        // Consenting with only the primary signature leaves the sub-step
        // Needs answers: a married client's spouse signs too.
        await box("gcf_tp_signature").fill("Mei Lin");
        await page.keyboard.press("Tab");
        await jump("notes.anything");
        assert.deepEqual(await rail("refund.consent"), { className: "rail-status is-needs", text: "Needs answers" });
        await jump("refund.consent");
        await box("gcf_sp_signature").fill("Wei Lin");
        assert.equal(
          await page.locator('[data-q="gcf_sp_date"]').count(),
          0,
          "the spouse's date was on the page before any redraw",
        );
        await page.keyboard.press("Tab");
        await waitFor(
          page,
          "the spouse's date",
          () => Boolean(document.querySelector('[data-q="gcf_sp_date"]')),
          undefined,
          RENDER_MS,
        );
        await jump("notes.anything");
        assert.equal(await answer("gcf_consent"), "yes");
        assert.equal(await answer("gcf_sp_signature"), "Wei Lin");
        assert.deepEqual(await rail("refund.consent"), { className: "rail-status is-done", text: "Done" });

        // ---- Visits follow the client (spec 2026-10-04 §3.7) -------------
        // A fresh sign-in in its own context has no window record: the rail
        // comes from the server's visits, and the case opens at the first
        // sub-step that isn't Done: the spouse's new document cards, because
        // the widowed walk above already opened the spouse part.
        await waitForQuiet(page);
        assert.doesNotMatch(await chip(), /Unsaved|checking/, "the draft must be saved for this check");
        const marksHere = await railMarks();
        againWin = await openWindow(clientEngine);
        await loginTestUser({ page: againWin.page, actor: applicantB, fixture });
        await waitForQuiet(againWin.page);
        await againWin.page
          .locator(`.application-row:has-text("${reference}")`)
          .first()
          .click({ timeout: CLICK_MS });
        await waitForSubstep(againWin.page, "documents.identity");
        await waitForQuiet(againWin.page);
        assert.deepEqual(
          await againWin.page.evaluate(() =>
            Object.fromEntries(
              [...document.querySelectorAll('.rail-tree [id^="rail-"][id$="-status"]')].map(
                (span) => [span.id, `${span.className} | ${span.textContent.trim()}`],
              ),
            ),
          ),
          marksHere,
          "a fresh window's rail is not the one this window shows",
        );
        const againConsole = assertConsoleQuiet(againWin, {
          name: "second version-2 window",
          allow: [],
        });
        await againWin.context.close();
        againWin = null;

        // ---- The client's drafts: the Form 14446 only (hide-draft-13614c-from-clients)
        // Chrome only: Firefox may download a blob PDF instead of opening it
        // in the tab, which leaves nothing for a check to read.
        let draft = "not run: the client engine is Firefox, which may download the PDF instead of opening it";
        if (roles.client === "chrome") {
          draft = {};
          // The fonts come from the local server, as on the real site. A
          // client's window loads none ahead.
          const { sc, tc, latin } = FORM_FONTS;
          const fonts = watchFonts(page);
          // Presses a Form 14446 button and returns its tab, still open, for
          // the check to read.
          const press14446 = async (form) => {
            await waitForQuiet(page);
            const opened = page.waitForEvent("popup", { timeout: CLICK_MS });
            await page
              .locator(`[data-action="view-draft"][data-draft="14446"][data-form="${form}"]`)
              .click({ timeout: CLICK_MS });
            return await opened;
          };
          const readDraft = async (popup) => {
            await popup.waitForURL(/^blob:/, { timeout: ARRIVAL_MS });
            return await popup.evaluate(async () => {
              const bytes = new Uint8Array(await (await fetch(location.href)).arrayBuffer());
              return { head: String.fromCharCode(...bytes.slice(0, 5)), size: bytes.length };
            });
          };
          const tabSays = (popup, text) =>
            waitFor(
              popup,
              `the draft tab to say ${JSON.stringify(text)}`,
              (wanted) => document.body?.textContent.trim() === wanted,
              text,
              ARRIVAL_MS,
            );
          // A draft that couldn't be built is an error: the problem banner
          // says so, never the toast.
          const bannerSays = (text) =>
            waitFor(
              page,
              `the problem banner to say ${JSON.stringify(text)}`,
              (wanted) => document.querySelector(".problem-banner")?.textContent.includes(wanted),
              text,
              ARRIVAL_MS,
            );
          const toastShows = (text) =>
            page.evaluate((wanted) => document.querySelector("#toast")?.textContent.includes(wanted) ?? false, text);
          const pressBanner = async (action) => {
            await waitForQuiet(page);
            await page.locator(`.problem-banner [data-action="${action}"]`).click({ timeout: CLICK_MS });
          };

          await jump("review.summary");
          // A client is offered no draft 13614-C: every draft button on 9.2
          // is the Form 14446's, and a 13614-C button forged into the page
          // opens no tab, offers no link and raises no banner.
          await waitForQuiet(page);
          assert.equal(await page.locator('[data-action="view-draft"]:not([data-draft="14446"])').count(), 0, "9.2 offers a draft 13614-C");
          await page.evaluate(() => {
            const forged = document.createElement("button");
            forged.type = "button"; forged.id = "forged-13614c";
            forged.dataset.action = "view-draft"; forged.dataset.form = "en";
            document.querySelector(".summary-tools").append(forged);
          });
          const forgedPopup = page.waitForEvent("popup", { timeout: 1500 }).catch(() => null);
          await page.locator("#forged-13614c").click({ timeout: CLICK_MS });
          assert.equal(await forgedPopup, null, "a forged 13614-C button opened a tab on a client page");
          assert.equal(await page.locator("#draft-ready a, .problem-banner").count(), 0);
          draft.forged = "a forged 13614-C button opened nothing";

          let before;
          let popup;

          // The draft Form 14446 (add-form-14446-consent): PCDC's three-page
          // form, its page 3 filled from the answers. The flattened page is
          // read back here: in Latin letters, the printed name and the typed
          // signature are drawn in Helvetica, so their text can be found.
          const signedName = await answer("vc_tp_signature");
          assert.equal(signedName, walkSignature);
          const printedName = (
            await Promise.all(["tp_first_name", "tp_middle_name", "tp_last_name"].map((key) => answer(key)))
          )
            .map((value) => String(value ?? "").replace(/\s+/g, " ").trim())
            .filter(Boolean)
            .join(" ");
          const open14446 = async (form, whilePreparing = async () => {}) => {
            const tab = await press14446(form);
            await whilePreparing(tab);
            const bytes = await draftBytes(tab);
            await tab.close();
            return { head: bytes.subarray(0, 5).toString("latin1"), size: bytes.length, ...(await draftPageText(bytes, 2)) };
          };
          before = fonts.mark();
          const en14446 = await open14446("en");
          assert.equal(en14446.head, "%PDF-");
          assert.equal(en14446.pages, 3, "the English draft 14446 is not PCDC's three pages");
          assert.ok(en14446.strings.includes(printedName), `page 3 of the English 14446 does not print ${JSON.stringify(printedName)}: ${JSON.stringify(en14446.strings)}`);
          assert.ok(en14446.strings.includes(signedName), `page 3 of the English 14446 does not print the signature: ${JSON.stringify(en14446.strings)}`);
          assert.deepEqual(fonts.since(before), {}, "an English draft 14446 fetched a font");
          draft.form14446 = { en: { size: en14446.size, pages: en14446.pages, page3: "printed name and signature found" } };

          // A Chinese first name (fictional), so the Chinese font path runs.
          await jump("about.you");
          await waitForQuiet(page);
          await box("tp_first_name").fill("美");
          await jump("review.summary");
          assert.equal(await answer("tp_first_name"), "美");

          // The 繁體 draft 14446 with the Chinese first name: the name is
          // drawn in the downloaded 繁體 font (so that font is fetched, which
          // only a name needing it does), and the Latin signature is still
          // readable on page 3. While the font is on its way, the tab says how
          // much is being downloaded.
          before = fonts.mark();
          const held = await holdFont(page, tc);
          const zh14446 = await open14446("zh-t", async (tab) => {
            await held.asked();
            await tabSays(tab, say("draft.preparing_fonts", { mb: 5 }));
            await held.release();
          });
          assert.equal(zh14446.head, "%PDF-");
          assert.equal(zh14446.pages, 3, "the 繁體 draft 14446 is not PCDC's three pages");
          assert.ok(zh14446.strings.includes(signedName), `page 3 of the 繁體 14446 does not print the signature: ${JSON.stringify(zh14446.strings)}`);
          assert.deepEqual(
            fonts.since(before),
            { [fontName(tc)]: 1, [fontName(latin)]: 1 },
            "the 繁體 draft 14446 fetched the wrong fonts",
          );
          draft.form14446["zh-t"] = { size: zh14446.size, pages: zh14446.pages, page3: "signature found; the Chinese name drawn in the 繁體 font" };

          // A simplified first name the 繁體 font lacks (陈, fictional; issue
          // #81): the 繁體 14446 still builds, printed as typed, and only now
          // is the Simplified font fetched: TC and Latin are kept. Then back to 美.
          await jump("about.you");
          await waitForQuiet(page);
          await box("tp_first_name").fill("陈");
          await jump("review.summary");
          assert.equal(await answer("tp_first_name"), "陈");
          before = fonts.mark();
          const simplified14446 = await open14446("zh-t");
          assert.equal(simplified14446.head, "%PDF-");
          assert.equal(simplified14446.pages, 3, "the 繁體 draft 14446 with 陈 is not PCDC's three pages");
          assert.ok(simplified14446.strings.includes(signedName), `page 3 of the 繁體 14446 with 陈 does not print the signature: ${JSON.stringify(simplified14446.strings)}`);
          assert.deepEqual(
            fonts.since(before),
            { [fontName(sc)]: 1 },
            "the 繁體 draft 14446 with 陈 fetched the wrong fonts",
          );
          draft.form14446["zh-t simplified"] = { size: simplified14446.size, pages: simplified14446.pages, fonts: "SC once; TC and Latin were kept" };
          await jump("about.you");
          await waitForQuiet(page);
          await box("tp_first_name").fill("美");
          await jump("review.summary");
          assert.equal(await answer("tp_first_name"), "美");

          // The browser keeps the fonts: after a reload, the same draft asks
          // for none.
          await waitForQuiet(page);
          await page.reload();
          await waitForSubstep(page, "review.summary");
          before = fonts.mark();
          const again14446 = await open14446("zh-t");
          assert.equal(again14446.head, "%PDF-");
          assert.equal(again14446.pages, 3, "the 繁體 draft 14446 after a reload is not PCDC's three pages");
          assert.deepEqual(fonts.since(before), {}, "the second 繁體 draft 14446 fetched a font again");
          draft.fontsKept = "no font request after a reload";

          // A font whose bytes are not the pinned ones is refused, and not
          // kept: the 繁體 14446, built with the Chinese name, fetches the
          // Latin font too.
          await forgetFonts(page);
          const mendFont = await spoilFont(page, latin);
          popup = await press14446("zh-t");
          await tabSays(popup, DRAFT_FAILED);
          await bannerSays(DRAFT_FONT_UNCHECKED);
          assert.equal(await toastShows(DRAFT_FONT_UNCHECKED), false, "the font failure was toasted");
          await popup.close();
          await pressBanner("dismiss-error");
          await waitFor(page, "Dismiss to clear the font failure", () => !document.querySelector(".problem-banner"), undefined, RENDER_MS);
          assert.ok(!(await keptFonts(page)).includes(fontName(latin)), "a font with the wrong bytes was kept");
          await mendFont();
          draft.fontMismatch = DRAFT_FONT_UNCHECKED;

          // The 14446's form itself refused: the tab and the problem banner
          // say so, and the banner's Try again builds the same 14446 again.
          // The English 14446 fetches no font (asserted above), so only the
          // form can fail it. Chrome logs the refused request as one console
          // error; that one line is caught here and excused by its place, and
          // nothing else this check logs is (the retry logs nothing).
          const formUrl = `${fixture.appOrigin}/src/forms/f14446-pcdc-en.pdf`;
          const refusedForm = /^Failed to load resource: the server responded with a status of 500\b/;
          // The site-response guard excuses this one refusal, and nothing else.
          fixture.expectSiteFailure(formUrl);
          await page.route(formUrl, (route) => route.fulfill({ status: 500, body: "refused" }));
          const from = v2Win.errors.length;
          const logged = page.waitForEvent("console", {
            predicate: (message) => message.type() === "error" && refusedForm.test(message.text()),
            timeout: ARRIVAL_MS,
          });
          popup = await press14446("en");
          await tabSays(popup, DRAFT_FAILED);
          // Read on the failed tab, not while it is prepared (that would race
          // the build).
          assert.equal(await popup.title(), "Draft Form 14446");
          await bannerSays(DRAFT_NOT_MADE);
          assert.equal(await toastShows(DRAFT_NOT_MADE), false, "the draft failure was toasted");
          await logged;
          await popup.close();
          await page.unroute(formUrl);
          // Try again rebuilds it inside the press: a new tab, or (blocked)
          // the link; either way the banner goes.
          const retried = page.waitForEvent("popup", { timeout: ARRIVAL_MS }).catch(() => null);
          await pressBanner("retry-action");
          const again = await retried;
          if (again) {
            assert.equal((await readDraft(again)).head, "%PDF-", "Try again did not rebuild the 14446");
            await again.close();
          } else {
            await page.locator("#draft-ready-link").waitFor({ state: "visible", timeout: ARRIVAL_MS });
          }
          await waitFor(page, "the draft error to clear", () => !document.querySelector(".problem-banner"), undefined, ARRIVAL_MS);
          draft.retried = again ? "Try again opened the rebuilt draft in a new tab" : "Try again offered the rebuilt draft as a link";
          const caused = v2Win.errors.slice(from);
          assert.equal(caused.length, 1, `the refused form logged ${caused.length} console errors`);
          assert.match(caused[0], refusedForm);
          excused.add(from);
          draft.failure = DRAFT_FAILED;

          // A blocked tab: the page offers the finished 14446 as a link.
          await page.evaluate(() => {
            window.__vitallyOpen = window.open;
            window.open = () => null;
          });
          await waitForQuiet(page);
          await page.locator('[data-action="view-draft"][data-draft="14446"][data-form="zh-t"]').click({ timeout: CLICK_MS });
          await waitFor(
            page,
            "the draft link",
            () => Boolean(document.querySelector("#draft-ready a")),
            undefined,
            ARRIVAL_MS,
          );
          draft.blocked = await page.evaluate(() => {
            const link = document.querySelector("#draft-ready a");
            return { text: link.textContent.trim(), download: link.download, blob: link.href.startsWith("blob:") };
          });
          await page.evaluate(() => {
            window.open = window.__vitallyOpen;
          });
          assert.deepEqual(draft.blocked, {
            text: "Your draft is ready: open it",
            download: `14446-draft-${reference}-zh-t.pdf`,
            blob: true,
          });
          // The link outlives a redraw from elsewhere, and so does the
          // keyboard on it: it is drawn again after every render, with the
          // id the render's focus restore looks for. Nothing opens the PDF.
          await waitForQuiet(page);
          await page.locator("#draft-ready-link").focus({ timeout: CLICK_MS });
          assert.equal(
            await page.evaluate(() => document.activeElement?.id ?? null),
            "draft-ready-link",
            "the draft link did not take the keyboard",
          );
          await redrawFromElsewhere();
          draft.blockedAfterRedraw = await page.evaluate(() => ({
            link: document.querySelector("#draft-ready #draft-ready-link")?.textContent.trim() ?? null,
            focused: document.activeElement?.id ?? null,
          }));
          assert.deepEqual(
            draft.blockedAfterRedraw,
            { link: "Your draft is ready: open it", focused: "draft-ready-link" },
            "a redraw from elsewhere took the draft link or the keyboard on it",
          );
        }

        // ---- Same-day (spec 2026-10-04 §6.7) -----------------------------
        await jump("before.service");
        await choose("service", "same_day");
        // The radio is ticked before the redraw it asks for: wait for the rail.
        await waitFor(
          page,
          "the rail to list the same-day documents step",
          () => Boolean(document.querySelector('#rail-subs-documents [data-substep="documents.bring"]')),
          undefined,
          RENDER_MS,
        );
        await waitForQuiet(page);
        assert.deepEqual(
          await page.evaluate(() =>
            [...document.querySelectorAll("#rail-subs-documents .rail-sublink")].map((link) => ({
              substep: link.dataset.substep,
              title: link.querySelector(".rail-subtitle")?.textContent.trim() ?? null,
            })),
          ),
          [{ substep: "documents.bring", title: "Bring these to your visit" }],
          "a same-day client's step 7 is not the one list",
        );
        await jump("documents.bring");
        assert.deepEqual(
          await page.evaluate(() => ({
            items: document.querySelectorAll("#intake-v2-form .bring-list li").length,
            buttons: document.querySelectorAll("#intake-v2-form .bring-list button").length,
            marks: document.querySelectorAll('[data-action="mark-card"]').length,
            statuses: document.querySelectorAll(".doc-status").length,
          })),
          { items: 7, buttons: 0, marks: 0, statuses: 0 },
        );
        await jump("review.check");
        assert.equal(
          await page.locator(".warnings-block").count(),
          0,
          "a same-day client is warned about documents",
        );
        await jump("before.service");
        await choose("service", "drop_off");

        // ---- Submit, and the open documents on the progress page ---------
        await jump("review.submit");
        if (!(await confirmBox.isChecked())) await tickBox(page, "field-confirmed");
        assert.equal(await submitButton.isDisabled(), false, "Submit stayed off with nothing wrong");
        await waitForQuiet(page);
        await submitButton.click({ timeout: CLICK_MS });
        await waitFor(
          page,
          "the client number on the progress page",
          () =>
            [...document.querySelectorAll(".id-pill > div")].some(
              (part) =>
                part.querySelector("small")?.textContent.trim() === "CLIENT NUMBER" &&
                part.querySelector("strong")?.textContent.trim(),
            ),
          undefined,
          ARRIVAL_MS,
        );
        const submitted = await caseById(fixture, own.id);
        assert.equal(submitted.stage, "received");
        assert.equal(submitted.answers.gcf_consent, "yes");
        assert.equal(submitted.answers.gcf_tp_signature, "Mei Lin");
        assert.equal(submitted.answers.gcf_sp_signature, "Wei Lin");
        assert.deepEqual(submitted.answers.vc_agree, ["yes"]);
        assert.equal(submitted.answers.vc_review, "yes");
        assert.equal(submitted.answers.vc_tp_signature, walkSignature);
        assert.match(submitted.answers.vc_tp_date ?? "", /^\d{4}-\d{2}-\d{2}$/, "the Form 14446 date was not saved");
        const clientNumber = (
          await page
            .locator(".id-pill > div")
            .filter({ has: page.locator("small", { hasText: "CLIENT NUMBER" }) })
            .locator("strong")
            .innerText()
        ).trim();
        assert.match(clientNumber, /^#\d{3,}$/);
        const openSlots = () =>
          page.evaluate(() =>
            [...document.querySelectorAll(".open-documents .doc-card")].map((card) => card.dataset.slot),
          );
        assert.deepEqual(await openSlots(), [...OPEN_DOCUMENTS]);
        // Marked here too: "Later" stays listed and keeps the keyboard on
        // its status; "Don't have" leaves the list, and the keyboard goes to main.
        await markCard("w2.household", "later", "Later");
        await waitForQuiet(page);
        assert.equal(await focused(), "doc-w2-household-status");
        await waitForQuiet(page);
        await page
          .locator('[data-action="mark-card"][data-slot="bank.household"][data-status="none"]')
          .click({ timeout: CLICK_MS });
        await waitFor(
          page,
          "the bank card to leave the open documents",
          () => !document.querySelector('.open-documents [data-slot="bank.household"]'),
          undefined,
          ARRIVAL_MS,
        );
        await waitForQuiet(page);
        assert.equal(await focused(), "main");
        assert.deepEqual(await cardRow(fixture, own.id, "bank.household"), {
          slot_id: "bank.household",
          status: "none",
          group_override: null,
        });
        await shoot(page, "intake-v2-progress");
        evidence.story.versionTwo = {
          intakeVersion: 2,
          walked: V2_WALK.length,
          emailNoteHeight,
          clientNumber,
          submitted: "consent and both signatures saved before the submit, with the Form 14446 consent and signature",
          openDocuments: await openSlots(),
          draft,
          secondWindowConsoleLines: againConsole,
          // Every console error but the excused one, with no pattern allowed.
          consoleLines: assertConsoleQuiet(
            { ...v2Win, errors: v2Win.errors.filter((_, at) => !excused.has(at)) },
            { name: "version-2 client window", allow: [] },
          ),
          excusedConsoleLines: excused.size,
          // The draft tabs are pages of their own: their console and page
          // errors are not collected by the fixture, so none is checked.
          popups: "the draft tabs' own console and page errors are not collected",
        };
        assert.equal(
          excused.size,
          roles.client === "chrome" ? 1 : 0,
          "the console lines this phase excuses are not the one refused form request",
        );
      } finally {
        await againWin?.context.close();
        await v2Win?.context.close();
      }
    });

    // Part 4d (spec 2026-10-05 §6): one client works in Chinese from the
    // browser's own language, and the Traditional map is fetched only when
    // 繁體 is chosen. It runs after the 4b2 phase, which also signs applicant B
    // in and reads their applications list. Controls are found by id and
    // data-action only; Chinese text is read only where the wording is the
    // check, and it comes from the app's own tables so a wording review that
    // changes a line does not break the story.
    await phase("a client works in Chinese, and 繁體 loads only when chosen", async () => {
      let zhWin = null;
      try {
        zhWin = await clientEngine.newPage({ locale: "zh-CN" });
        const page = zhWin.page;
        await guardToast(page);
        const hantRequests = [];
        page.on("request", (request) => {
          if (new URL(request.url()).pathname.endsWith("/src/zh-hant.mjs")) hantRequests.push(request.url());
        });
        const lang = () => page.evaluate(() => document.documentElement.lang);
        const langIs = (wanted) =>
          waitFor(page, `<html lang> to be ${wanted}`, (code) => document.documentElement.lang === code, wanted, ARRIVAL_MS);
        const textOf = (selector) =>
          page.evaluate((wanted) => document.querySelector(wanted)?.textContent.trim() ?? null, selector);
        // A toast would cover part of a screenshot: dismiss it (it holds
        // itself while the pointer is over it), and wait for it to go.
        const shootQuiet = async (name) => {
          if (await page.locator("#toast.visible").count()) await clearToast(page);
          await waitFor(page, "the toast to close", () => !document.querySelector("#toast.visible"), undefined, ARRIVAL_MS);
          await waitForQuiet(page);
          await page.evaluate(() => window.scrollTo(0, 0));
          await shoot(page, name);
        };

        // ---- Before sign-in: 简体 from navigator.languages ----------------
        await langIs("zh-Hans");
        assert.equal(
          await page.evaluate(() => document.querySelector('label[for="field-email"] > span')?.textContent.trim() ?? null),
          say("signin.email", {}, "zh-Hans"),
        );
        assert.equal(say("signin.email", {}, "zh-Hans"), "电子邮箱");
        await loginTestUserById({ page, actor: applicantB, fixture });
        assert.equal(await lang(), "zh-Hans", "signing in changed the language");

        // ---- A new application, filled, then the rail ----------------------
        await clickAction(page, "start-application");
        await page.locator(".reference-card strong").waitFor({ state: "visible", timeout: ARRIVAL_MS });
        const reference = (await page.locator(".reference-card strong").innerText()).trim();
        const own = await caseByReference(fixture, reference);
        assert.ok(own, "the generated reference names no case");
        await clickAction(page, "continue-intake");
        await waitForSubstep(page, "before.ready");
        await clickAction(page, "fill-fictional");
        await waitFor(
          page,
          "the fill to be announced in Chinese",
          (wanted) => document.querySelector("#toast")?.textContent.includes(wanted),
          say("toast.fictional_filled", {}, "zh-Hans"),
          RENDER_MS,
        );
        // The fill never consents or signs Form 14446: 0.4 and 1.5 by hand.
        await consent14446(page);
        await sign14446(page);

        await railJump(page, "about.you");
        assert.equal(await textOf(".form-workspace .page-intro h1"), findSubstep("about.you").title.general.zh);
        // 年 / 月 / 日, in that order in the page; the ids are unchanged.
        assert.deepEqual(
          await page.evaluate(() =>
            [...document.querySelectorAll('input[id^="field-client-tp_dob-"]')].map((input) => [
              input.id,
              input.closest("label")?.querySelector("span")?.textContent.trim() ?? null,
            ]),
          ),
          [
            ["field-client-tp_dob-year", "年"],
            ["field-client-tp_dob-month", "月"],
            ["field-client-tp_dob-day", "日"],
          ],
        );
        await waitForQuiet(page);
        await page.locator("#field-client-tp_dob-year").fill("1961");
        await page.locator("#field-client-tp_dob-month").fill("04");
        await page.locator("#field-client-tp_dob-day").fill("12");
        await shootQuiet("zh-intake");

        // The move saves the date the boxes hold.
        await railJump(page, "review.check");
        assert.equal(await caseAnswer(fixture, own.id, "tp_dob"), "1961-04-12");
        assert.equal(await textOf("#alerts-title"), say("review.alerts_title", {}, "zh-Hans"));
        await shootQuiet("zh-review");

        // The summary holds the Change links and the draft buttons, which are
        // the Form 14446's only: the screen's Chinese form (繁體; there is no
        // 简体 14446) comes first.
        await railJump(page, "review.summary");
        assert.equal(
          await textOf('#intake-v2-form [data-action="change-substep"]'),
          say("summary.change", {}, "zh-Hans"),
        );
        const firstDraft = page.locator('[data-action="view-draft"]').first();
        assert.deepEqual(
          { draft: await firstDraft.getAttribute("data-draft"), form: await firstDraft.getAttribute("data-form") },
          { draft: "14446", form: "zh-t" },
          "the 简体 summary's first draft button is not the 繁體 Form 14446",
        );
        assert.equal(
          await page.locator('[data-action="view-draft"]:not([data-draft="14446"])').count(),
          0,
          "the 简体 summary offers a draft 13614-C",
        );
        // Building the 繁體 14446 never loads the 繁體 map: only a 13614-C
        // in 繁體 would. Chrome only, as every draft build in the story is.
        let hantRequestsAfter14446 = "not run: the client engine is Firefox, which may download the PDF instead of opening it";
        if (roles.client === "chrome") {
          await waitForQuiet(page);
          const opened = page.waitForEvent("popup", { timeout: CLICK_MS });
          await firstDraft.click({ timeout: CLICK_MS });
          const tab = await opened;
          await tab.waitForURL(/^blob:/, { timeout: ARRIVAL_MS });
          const head = await tab.evaluate(async () => {
            const bytes = new Uint8Array(await (await fetch(location.href)).arrayBuffer());
            return String.fromCharCode(...bytes.slice(0, 5));
          });
          await tab.close();
          assert.equal(head, "%PDF-", "the 繁體 Form 14446 from the 简体 summary is not a PDF");
          assert.deepEqual(hantRequests, [], "building the 繁體 Form 14446 fetched the Traditional map");
          hantRequestsAfter14446 = hantRequests.length;
        }

        await continueToSubmit(page);
        await tickBox(page, "field-confirmed");
        await waitForQuiet(page);
        await page.locator('#intake-v2-form [data-case-action="SUBMIT"]').click({ timeout: CLICK_MS });

        // ---- The progress page, in 简体 ------------------------------------
        const statusHans = describeStage("received", "zh-Hans").clientMessage;
        await waitFor(
          page,
          "the status in Chinese",
          (wanted) => document.querySelector(".status-explanation")?.textContent.trim() === wanted,
          statusHans,
          ARRIVAL_MS,
        );
        assert.equal((await caseById(fixture, own.id)).stage, "received");
        // The submit's history sentence, translated (spec §3.3).
        const received = sentence(
          "Application received. A volunteer will check your information and documents.",
          "zh-Hans",
        );
        assert.match(received, /^已收到申请/);
        await waitFor(
          page,
          "the translated history line",
          (wanted) => [...document.querySelectorAll(".timeline-item p")].some((line) => line.textContent.trim() === wanted),
          received,
          ARRIVAL_MS,
        );
        await shootQuiet("zh-progress");

        // ---- 繁體, with one click: the map is fetched now and only now ----
        assert.deepEqual(hantRequests, [], "the Traditional map was fetched before 繁體 was chosen");
        const hantButton = '[data-action="set-language"][data-value="zh-Hant"]';
        await waitForQuiet(page);
        await page.locator(hantButton).click({ timeout: CLICK_MS });
        await langIs("zh-Hant");
        assert.equal(
          await page.evaluate((selector) => document.activeElement?.matches(selector) ?? false, hantButton),
          true,
          "the keyboard left the 繁體 button",
        );
        assert.notEqual(HANT[statusHans], undefined, "the map has no Traditional for the status");
        assert.equal(await textOf(".status-explanation"), HANT[statusHans]);
        assert.equal(hantRequests.length, 1, "the Traditional map was not fetched exactly once");

        // ---- A reload keeps 繁體 ------------------------------------------
        await page.reload();
        await langIs("zh-Hant");
        await waitFor(
          page,
          "the status in Traditional after the reload",
          (wanted) => document.querySelector(".status-explanation")?.textContent.trim() === wanted,
          HANT[statusHans],
          ARRIVAL_MS,
        );

        // ---- Back to English, and the window is left that way -------------
        await waitForQuiet(page);
        await page.locator('[data-action="set-language"][data-value="en"]').click({ timeout: CLICK_MS });
        await langIs("en");
        await waitFor(
          page,
          "the status in English",
          (wanted) => document.querySelector(".status-explanation")?.textContent.trim() === wanted,
          describeStage("received").clientMessage,
          ARRIVAL_MS,
        );
        evidence.story.chinese = {
          reference,
          hantRequestsAfter14446,
          hantRequestsAtSwitch: 1,
          hantRequestsAfterReload: hantRequests.length,
          consoleLines: assertConsoleQuiet(zhWin, { name: "Chinese client window", allow: [] }),
        };
      } finally {
        await zhWin?.context.close();
      }
    });

    // ---- Hold and closing (change add-hold-and-closing) ---------------------
    // The Chinese phase's applicant keeps going: the office asks for a
    // document, puts the case on hold and takes it off again, the client sends
    // the document, and the case is claimed and then withdrawn by the client,
    // all in 简体. The sample Hold and Withdrawn cases cover the rest.
    let holdCase = null;
    let hansWin = null;
    const HOLD_NOTE = "Simulated: two fictional calls went unanswered.";
    const CLOSE_NOTE = "Simulated: the fictional client never replied.";
    const ASK_TITLE = "Photo ID";
    const ASK_MESSAGE = "Please send a fictional photo ID.";
    const hansLang = "zh-Hans";
    const hansStatus = (page, wanted, what) =>
      waitFor(
        page,
        what,
        (text) => document.querySelector(".status-explanation")?.textContent.trim() === text,
        wanted,
        ARRIVAL_MS,
      );
    const officeRow = (kind, reference) => rowFor(staff, reference, { kind }).first();
    const rowLeft = (kind, reference, what) =>
      waitFor(
        staff,
        what,
        ([rowKind, wanted]) =>
          Boolean(document.querySelector("#office-queue-title")) &&
          !document.querySelector(`tr.queue-row[data-kind="${rowKind}"] [data-reference="${wanted}"]`),
        [kind, reference],
        RENDER_MS,
      );
    // Press a row's opener until its dialog is on screen. Opening one reads the
    // case and changes nothing, so pressing again is always safe.
    const openFromRow = async (kind, reference, action, ready) => {
      for (let attempt = 1; ; attempt += 1) {
        await officeRow(kind, reference).waitFor({ state: "visible", timeout: RENDER_MS });
        await waitForQuiet(staff);
        await officeRow(kind, reference).locator(`[data-action="${action}"]`).click({ timeout: CLICK_MS });
        try {
          await staff.locator(`.modal ${ready}`).waitFor({ state: "visible", timeout: 5_000 });
          return;
        } catch (error) {
          if (attempt >= 3) throw error;
        }
      }
    };
    const chooseRadio = async (page, id) => {
      await waitForQuiet(page);
      if (await page.locator(`#${id}`).isChecked()) return;
      await page.locator(`label[for="${id}"]`).click({ timeout: CLICK_MS });
      await waitFor(
        page,
        `#${id} to come back chosen`,
        (selector) => document.querySelector(selector)?.checked === true,
        `#${id}`,
        RENDER_MS,
      );
    };
    // The office dialog's confirm: fill its fields (again, if a rebuild emptied
    // them), tick its box, press the submit, and repeat only when nothing moved.
    const confirmDialog = (type, caseId, { fill, box, ready, arg, what }) =>
      unmovedSince(caseId).then((safeToRepeat) =>
        pressUntilEffect(staff, {
          press: async () => {
            await waitForQuiet(staff);
            if (fill) await fill();
            if (box) {
              await waitForQuiet(staff);
              if (!(await staff.locator(`#${box}`).isChecked())) await tickBox(staff, box);
            }
            await waitForQuiet(staff);
            await staff.locator(`.modal button[type="submit"][data-case-action="${type}"]`).click({ timeout: CLICK_MS });
          },
          ready,
          arg,
          what,
          safeToRepeat,
        }).then((outcome) => record(type, outcome)),
      );
    const modalGone = () => document.querySelector(".modal") === null;
    const showPoolPhase = async (phase) => {
      await openAllCases(staff);
      await choosePoolStage(staff, { phase });
      await waitFor(
        staff,
        `the stage menu to read ${poolPhaseName(phase)}`,
        (label) => document.querySelector("#menu-filter-poolStage.is-on")?.textContent.trim() === label,
        poolPhaseName(phase),
        RENDER_MS,
      );
    };
    const poolShows = (reference, shown, what) =>
      waitFor(
        staff,
        what,
        ([wanted, expected]) =>
          Boolean(document.querySelector(".case-pool")) &&
          Boolean(document.querySelector(`tr.pool-row [data-reference="${wanted}"]`)) === expected,
        [reference, shown],
        RENDER_MS,
      );
    const stageOf = async (id) => (await caseById(fixture, id)).stage;

    await phase("the office asks for documents at Screening, and the client reads the request in 简体", async () => {
      const reference = evidence.story.chinese.reference;
      holdCase = await caseByReference(fixture, reference);
      assert.equal(holdCase.stage, "received");
      await use("siteCoordinator");
      await openBoard(staff, OFFICE_BOARD_HEADING);
      await openCaseByReference(staff, reference);
      await waitForBadge(staff, "Screening in progress");
      assert.equal(await stageOf(holdCase.id), "screening");

      // The screening checks panel offers it while the documents box is unticked.
      const opener = 'section.panel:has(#checks-title) [data-action="open-request-documents"]';
      await revealCaseControl(staff, opener);
      await waitForQuiet(staff);
      await staff.locator(opener).click({ timeout: CLICK_MS });
      await staff.locator("#field-ask-request-title-1").waitFor({ state: "visible", timeout: RENDER_MS });
      const asked = await staff.locator(".modal").innerText();
      assert.ok(asked.replace(/\s+/g, " ").includes("The case waits at Waiting for documents until you verify every one."));
      await confirmDialog("REQUEST_DOCUMENTS_AT_INTAKE", holdCase.id, {
        fill: async () => {
          await staff.locator("#field-ask-request-title-1").fill(ASK_TITLE, { timeout: CLICK_MS });
          await staff.locator("#field-ask-request-message-1").fill(ASK_MESSAGE, { timeout: CLICK_MS });
        },
        ready: modalGone,
        what: "the Ask for documents dialog to close",
      });
      await waitForBadge(staff, "Waiting for documents");
      assert.equal(await stageOf(holdCase.id), "awaiting_documents");

      // The pool: Waiting on client, and the Follow-ups row.
      await showPoolPhase("signing");
      await poolShows(reference, true, "the pool's Waiting on client tab to list the case");
      await openBoard(staff, OFFICE_BOARD_HEADING);
      await officeRow("documents", reference).waitFor({ state: "visible", timeout: RENDER_MS });
      assert.equal(
        (await officeRow("documents", reference).locator(".queue-needed").innerText()).trim(),
        "Waiting for the client's documents.",
      );

      // The client, in 简体.
      hansWin = await clientEngine.newPage({ locale: "zh-CN" });
      const page = hansWin.page;
      await guardToast(page);
      await loginTestUserById({ page, actor: applicantB, fixture });
      await watchAlerts(page);
      const applicationRow = page.locator(`.application-row:has-text("${reference}")`).first();
      await applicationRow.waitFor({ state: "visible", timeout: ARRIVAL_MS });
      await waitForQuiet(page);
      await applicationRow.click({ timeout: CLICK_MS });
      await hansStatus(
        page,
        describeStage("awaiting_documents", hansLang).clientMessage,
        "the status to ask for documents in 简体",
      );
      assert.equal(
        describeStage("awaiting_documents", hansLang).clientMessage,
        say("stage.awaiting_documents.client", {}, hansLang),
      );
      assert.equal(await page.locator(".action-card h2").first().innerText(), ASK_TITLE);
      assert.ok((await page.locator(".action-card p").first().innerText()).includes(ASK_MESSAGE));
      evidence.story.documentsRequest = "asked at Screening, listed under Waiting on client, read in 简体";
    });

    await phase("a hold and a call back, from the Follow-ups rows", async () => {
      const reference = evidence.story.chinese.reference;
      const page = hansWin.page;
      await openBoard(staff, OFFICE_BOARD_HEADING);

      // Put on hold… from the Waiting for documents row.
      await openFromRow("documents", reference, "open-put-on-hold", "#field-hold-hold-note");
      await confirmDialog("PUT_ON_HOLD", holdCase.id, {
        fill: () => staff.locator("#field-hold-hold-note").fill(HOLD_NOTE, { timeout: CLICK_MS }),
        box: "field-hold-confirmed",
        ready: modalGone,
        what: "the Put on hold dialog to close",
      });
      assert.equal(await stageOf(holdCase.id), "on_hold");
      await officeRow("hold", reference).waitFor({ state: "visible", timeout: RENDER_MS });
      assert.equal(
        (await officeRow("hold", reference).locator(".queue-needed").innerText()).trim(),
        "Can't reach the client about documents.",
      );
      // A Hold needs attention.
      await showPoolPhase("attention");
      await poolShows(reference, true, "the pool's Needs attention tab to list the Hold");
      // The client is told, and never sees the note.
      const holdMessage = describeStage("on_hold", hansLang, { stage: "on_hold", holdOrigin: "awaiting_documents" }).clientMessage;
      await hansStatus(page, holdMessage, "the status to tell the client about the Hold in 简体");
      assert.ok(!(await pageText(page)).includes("unanswered"), "the hold note reached the client");

      // Got in touch… from the Hold row.
      await openBoard(staff, OFFICE_BOARD_HEADING);
      await openFromRow("hold", reference, "open-resume-from-hold", "#field-resume-confirmed");
      await confirmDialog("RESUME_FROM_HOLD", holdCase.id, {
        box: "field-resume-confirmed",
        ready: modalGone,
        what: "the Got in touch dialog to close",
      });
      assert.equal(await stageOf(holdCase.id), "awaiting_documents");
      await officeRow("documents", reference).waitFor({ state: "visible", timeout: RENDER_MS });
      await hansStatus(
        page,
        describeStage("awaiting_documents", hansLang).clientMessage,
        "the status to ask for documents again in 简体",
      );
    });

    await phase("the client sends the document, the admin verifies it, and Screening goes on", async () => {
      const reference = evidence.story.chinese.reference;
      const page = hansWin.page;
      await act(page, "RESPOND_DOCUMENT", { text: say("progress.sent", {}, hansLang) }, { caseId: holdCase.id });
      await openBoard(staff, OFFICE_BOARD_HEADING);
      await openCaseByReference(staff, reference);
      await waitForBadge(staff, "Received, not verified yet");
      await act(staff, "VERIFY_DOCUMENT", { badge: "Verified" }, { caseId: holdCase.id });
      // The last request is verified: the case is back where the request came from.
      await waitForBadge(staff, "Screening in progress");
      assert.equal(await stageOf(holdCase.id), "screening");
      await hansStatus(page, describeStage("screening", hansLang).clientMessage, "the status to read Screening in 简体");
      // The Verify left the window on the Documents tab; the checks are elsewhere.
      await revealCaseControl(staff, '[data-case-action="VERIFY_INTAKE"]');
      await tickScreeningChecks(staff);
      await actForm(
        staff,
        "VERIFY_INTAKE",
        {},
        { detail: { label: "Intake checks", value: "Recorded" } },
        { caseId: holdCase.id },
      );
      assert.equal(await stageOf(holdCase.id), "preparation_ready");
      evidence.story.documentsFlow = "asked, held, called back, sent, verified, back at Screening, checks recorded";
    });

    await phase("the office closes a Hold from a Follow-ups row and filters the Closed tab by reason", async () => {
      const onHold = seeded.on_hold;
      const withdrawnSample = seeded.withdrawn;
      assert.ok(onHold && withdrawnSample, "the seeded on_hold or withdrawn case is missing");
      await openBoard(staff, OFFICE_BOARD_HEADING);
      await openFromRow("hold", onHold.reference, "open-close-case", "#field-close-close-note");
      // Other needs a note: the dialog refuses without one.
      await chooseRadio(staff, "field-close-close-reason-other");
      await tickBox(staff, "field-close-confirmed");
      await waitForQuiet(staff);
      await staff.locator('.modal button[type="submit"][data-case-action="CLOSE_CASE"]').click({ timeout: CLICK_MS });
      await waitFor(
        staff,
        "the refusal for Other with no note",
        () => /Add a note for Other/.test(document.querySelector(".modal")?.textContent ?? "") || /Add a note for Other/.test(document.querySelector("#toast")?.textContent ?? "") || (window.__vitallyAlerts ?? []).some((line) => line.includes("Add a note for Other")),
        undefined,
        RENDER_MS,
      );
      assert.equal(await stageOf(onHold.id), "on_hold", "Other with no note closed the case");
      await confirmDialog("CLOSE_CASE", onHold.id, {
        fill: async () => {
          await chooseRadio(staff, "field-close-close-reason-other");
          await staff.locator("#field-close-close-note").fill(CLOSE_NOTE, { timeout: CLICK_MS });
        },
        box: "field-close-confirmed",
        ready: modalGone,
        what: "the Close dialog to close",
      });
      assert.equal(await stageOf(onHold.id), "closed");
      assert.equal((await one(fixture, "select closing_reason from public.cases where id=$1", [onHold.id])).closing_reason, "other");
      await rowLeft("hold", onHold.reference, "the Hold row to leave the queue");

      // All cases under Closed, and its reason filter.
      await showPoolPhase("closed");
      const chooseReason = (reason) => chooseFilter(staff, "poolReason", reason);
      await chooseReason("other");
      await poolShows(onHold.reference, true, "the Other filter to list the closed Hold");
      await poolShows(withdrawnSample.reference, false, "the Other filter to leave out the withdrawn sample");
      await chooseReason("withdrawn");
      await poolShows(withdrawnSample.reference, true, "the Withdrawn filter to list the withdrawn sample");
      await poolShows(onHold.reference, false, "the Withdrawn filter to leave out the closed Hold");
      await chooseReason("all");
      await poolShows(onHold.reference, true, "Any reason to list the closed Hold");
      evidence.story.closeFromRow = "Other with a note, closed from a Hold row; All cases under Closed filtered by reason";
    });

    await phase("a claimed case is withdrawn by the client, and the office is told", async () => {
      const reference = evidence.story.chinese.reference;
      const page = hansWin.page;
      await use("preparer");
      await openBoard(staff, WORK_BOARD_HEADING);
      await openCaseByReference(staff, reference);
      await act(
        staff,
        "CLAIM_PREPARATION",
        { detail: { label: "Preparer", value: "You" } },
        { caseId: holdCase.id },
      );
      assert.equal(await stageOf(holdCase.id), "preparing");
      await hansStatus(page, describeStage("preparing", hansLang).clientMessage, "the status to read Preparing in 简体");

      // The button and the dialog, in 简体.
      const button = page.locator('[data-action="open-withdraw"]');
      await button.waitFor({ state: "visible", timeout: ARRIVAL_MS });
      assert.equal((await button.innerText()).trim(), say("withdraw.button", {}, hansLang));
      await clickAction(page, "open-withdraw");
      await page.locator("#field-withdraw-withdraw-confirmed").waitFor({ state: "visible", timeout: RENDER_MS });
      assert.ok((await page.locator(".modal").innerText()).includes(say("withdraw.box", {}, hansLang)));
      const closedMessage = describeStage("closed", hansLang, { stage: "closed", closingReason: "withdrawn" }).clientMessage;
      assert.equal(closedMessage, say("stage.closed.client.withdrawn", {}, hansLang));
      record(
        "WITHDRAW",
        await pressUntilEffect(page, {
          press: async () => {
            await waitForQuiet(page);
            if (!(await page.locator("#field-withdraw-withdraw-confirmed").isChecked())) await tickBox(page, "field-withdraw-withdraw-confirmed");
            await waitForQuiet(page);
            await page.locator('.modal button[type="submit"][data-case-action="WITHDRAW"]').click({ timeout: CLICK_MS });
          },
          ready: (wanted) =>
            document.querySelector(".modal") === null &&
            document.querySelector(".status-explanation")?.textContent.trim() === wanted,
          arg: closedMessage,
          what: "the page to read the withdrawn message in 简体",
          safeToRepeat: await unmovedSince(holdCase.id),
        }),
      );
      const closed = await one(fixture, "select stage,closing_reason from public.cases where id=$1", [holdCase.id]);
      assert.deepEqual(closed, { stage: "closed", closing_reason: "withdrawn" });
      assert.equal(await page.locator('[data-action="open-withdraw"]').count(), 0, "a closed case still offers Withdraw");
      assert.equal(
        Number(
          (
            await one(
              fixture,
              "select count(*)::int as count from public.admin_followups where case_id=$1 and purpose='withdrawal_notice' and status='open'",
              [holdCase.id],
            )
          ).count,
        ),
        1,
      );

      // The office: Closed · Withdrawn in the pool, and the notice in Follow-ups.
      await use("siteCoordinator");
      await openBoard(staff, OFFICE_BOARD_HEADING);
      const notice = officeRow("withdrawn", reference);
      await notice.waitFor({ state: "visible", timeout: RENDER_MS });
      const told = (await notice.locator(".queue-needed").innerText()).trim();
      assert.equal(told, `The client withdrew; tell ${ROLE_NAMES.preparer} to stop work.`);
      await showPoolPhase("closed");
      await chooseFilter(staff, "poolReason", "withdrawn");
      await poolShows(reference, true, "the Withdrawn filter to list the withdrawn case");
      assert.ok(
        (await rowFor(staff, reference).innerText()).includes("Closed · Withdrawn"),
        "the pool row does not read Closed · Withdrawn",
      );

      // Resolve it, from the row.
      await openBoard(staff, OFFICE_BOARD_HEADING);
      await officeRow("withdrawn", reference).waitFor({ state: "visible", timeout: RENDER_MS });
      await waitForQuiet(staff);
      await officeRow("withdrawn", reference).locator('[data-action="open-log-call"]').click({ timeout: CLICK_MS });
      await staff.locator(".modal.office-drawer").waitFor({ state: "visible", timeout: ARRIVAL_MS });
      const noticeId = (
        await one(
          fixture,
          "select id from public.admin_followups where case_id=$1 and purpose='withdrawal_notice' and status='open'",
          [holdCase.id],
        )
      ).id;
      record(
        "RESOLVE_FOLLOWUP (withdrawal notice)",
        await submitCaseFormUntil(
          staff,
          "RESOLVE_FOLLOWUP",
          { "How it ended": "reached", "What the office concluded": "Told the fictional volunteer to stop work." },
          {
            ready: modalGone,
            what: "the drawer to close after the withdrawal notice is resolved",
            safeToRepeat: async () =>
              (await one(fixture, "select status from public.admin_followups where id=$1", [noticeId])).status === "open",
          },
        ),
      );
      assert.notEqual(
        (await one(fixture, "select status from public.admin_followups where id=$1", [noticeId])).status,
        "open",
      );
      await rowLeft("withdrawn", reference, "the Withdrawn row to leave the queue");
      // The client's page, in 简体, still reads the withdrawn message.
      await hansStatus(page, closedMessage, "the client's page to keep the withdrawn message in 简体");
      assert.ok(!(await pageText(page)).includes("unanswered"), "a hold note reached the client");
      evidence.story.withdrawal = {
        consoleLines: assertConsoleQuiet(hansWin, { name: "简体 client window", allow: REFUSAL_LINES }),
      };
      await hansWin.context.close();
      hansWin = null;
    });

    await phase("season-end close: the unsigned cases are closed as Dismissed, and the rest are left alone", async () => {
      await use("siteCoordinator");
      await openBoard(staff, OFFICE_BOARD_HEADING);
      // The seeded review_approved and rejected cases, as they are now: no
      // earlier phase moved either.
      const held = await caseById(fixture, seeded.review_approved.id);
      const returned = await caseById(fixture, seeded.rejected.id);
      assert.ok(held && returned, "the seeded review_approved or rejected case is missing");
      assert.equal(held.stage, "review_approved");
      assert.equal(returned.stage, "rejected");

      // The review_approved sample goes on a signing Hold, from its case page.
      await openCaseByReference(staff, held.reference);
      await revealCaseControl(staff, '[data-action="open-put-on-hold"]');
      await clickAction(staff, "open-put-on-hold");
      await staff.locator("#field-hold-hold-note").waitFor({ state: "visible", timeout: RENDER_MS });
      await confirmDialog("PUT_ON_HOLD", held.id, {
        fill: () => staff.locator("#field-hold-hold-note").fill(HOLD_NOTE, { timeout: CLICK_MS }),
        box: "field-hold-confirmed",
        ready: modalGone,
        what: "the Put on hold dialog to close",
      });
      assert.equal(await stageOf(held.id), "on_hold");

      // The rejected sample is returned to signing from its Follow-ups row.
      await openBoard(staff, OFFICE_BOARD_HEADING);
      await openFromRow("rejected", returned.reference, "open-return-to-signing", "#field-return-to-signing-confirmed");
      assert.ok((await staff.locator(".modal").innerText()).includes("The fix is done."));
      // Long Remarks get the same preview and warning here, once (#122).
      const returnRemarks = staff.locator(fieldIdOf("return-to-signing", "remarks"));
      await returnRemarks.fill(LONG_REMARKS, { timeout: CLICK_MS });
      assert.deepEqual(await readRemarksPreview(staff), { lines: layoutRemarks(LONG_REMARKS).lines, warning: REMARKS_CUT });
      assert.equal(
        (await staff.locator(".modal").innerText()).split(REMARKS_CUT).length - 1,
        1,
        "the dialog does not show the Remarks warning exactly once",
      );
      await returnRemarks.fill("", { timeout: CLICK_MS });
      assert.deepEqual(await readRemarksPreview(staff), { lines: [], warning: "" }, "the emptied Remarks still have a preview");
      // An amount with three decimals is refused in the browser: the dialog
      // stays open, the case stays rejected and the typed group stays open.
      await fillReturnGroup(staff, "state", { method: "efile", result: "refund", amount: "12.345", refundBy: "check" });
      await tickBox(staff, "field-return-to-signing-confirmed");
      await waitForQuiet(staff);
      await staff
        .locator('.modal button[type="submit"][data-case-action="RETURN_TO_SIGNING"]')
        .click({ timeout: CLICK_MS });
      await waitFor(
        staff,
        "the dialog to refuse the amount",
        () => (document.querySelector(".modal")?.textContent ?? "").includes("enter the amount from 0 to 999999.99"),
        undefined,
        RENDER_MS,
      );
      assert.equal(await stageOf(returned.id), "rejected", "a refused amount moved the case");
      assert.equal(
        await staff.locator('details[data-exit-group="state"]').evaluate((node) => node.open),
        true,
        "the typed group closed",
      );
      assert.equal(await staff.locator(fieldIdOf("return-to-signing", "state.amount")).inputValue(), "12.345");
      // Correct it: 120.00, refund by check.
      await confirmDialog("RETURN_TO_SIGNING", returned.id, {
        fill: () =>
          fillReturnGroup(staff, "state", { method: "efile", result: "refund", amount: "120.00", refundBy: "check" }),
        box: "field-return-to-signing-confirmed",
        ready: modalGone,
        what: "the Return to signing dialog to close",
      });
      assert.equal(await stageOf(returned.id), "review_approved");
      // The office's Exit Form panel says it was filled from the corrected values.
      await openCaseByReference(staff, returned.reference);
      await revealCaseControl(staff, '[data-action="view-exit-form"]');
      const exitNote = (await staff.locator('[data-role="exit-form-corrected"]').first().innerText()).replace(/\s+/g, " ");
      assert.ok(
        exitNote.includes("This form was filled from the corrected values recorded on"),
        `the Exit Form note does not say it was filled from the corrected values: ${exitNote}`,
      );

      // Close unsigned cases…: both samples are listed, ticked, with their stage and days.
      // It belongs to the signing work, so it is offered only with Signing chosen.
      await openBoard(staff, OFFICE_BOARD_HEADING);
      assert.equal(await staff.locator('[data-action="open-close-unsigned"]').count(), 0, "Close unsigned cases shows beside all work");
      await chooseFilter(staff, "officeKind", "signing");
      await clickAction(staff, "open-close-unsigned");
      await staff.locator("#close-unsigned-form").waitFor({ state: "visible", timeout: RENDER_MS });
      const dialogRow = (id) => staff.locator(`#close-unsigned-form tr:has(#close-unsigned-${id})`);
      const heading = async () => (await staff.locator("#close-unsigned-heading").innerText()).trim();
      const total = await staff.locator('#close-unsigned-form input[name="caseId"]').count();
      assert.ok(total >= 2, `the dialog lists ${total} cases, fewer than the two samples`);
      for (const [row, stage] of [
        [held, "Hold"],
        [returned, "Ready to exit"],
      ]) {
        const text = (await dialogRow(row.id).innerText()).replace(/\s+/g, " ");
        assert.ok(text.includes(row.reference), `the row for ${row.reference} is missing its reference: ${text}`);
        assert.ok(text.includes(stage), `the row for ${row.reference} does not say ${stage}: ${text}`);
        assert.ok(text.includes("0 days"), `the row for ${row.reference} does not say 0 days: ${text}`);
        assert.equal(await staff.locator(`#close-unsigned-${row.id}`).isChecked(), true, "a listed case starts ticked");
      }
      const headingFor = (ticked) =>
        `Close ${ticked === total ? total : `${ticked} of ${total}`} cases that are waiting for a signature, as Dismissed?`;
      assert.equal(await heading(), headingFor(total));

      // Leave out every case but the held sample: the heading follows the ticks.
      const untick = async (id) => {
        await waitForQuiet(staff);
        if (await staff.locator(`#close-unsigned-${id}`).isChecked()) {
          await staff.locator(`#close-unsigned-${id}`).click({ timeout: CLICK_MS });
        }
        await waitFor(
          staff,
          `#close-unsigned-${id} to come back unticked`,
          (selector) => document.querySelector(selector)?.checked === false,
          `#close-unsigned-${id}`,
          RENDER_MS,
        );
      };
      const otherIds = (
        await staff
          .locator('#close-unsigned-form input[name="caseId"]')
          .evaluateAll((boxes) => boxes.map((box) => box.value))
      ).filter((id) => id !== held.id);
      await untick(returned.id);
      assert.equal(await heading(), headingFor(total - 1));
      for (const id of otherIds.filter((id) => id !== returned.id)) await untick(id);
      assert.equal(await heading(), headingFor(1));
      assert.equal(await staff.locator(`#close-unsigned-${held.id}`).isChecked(), true);
      await tickBox(staff, "field-close-unsigned-confirmed");
      await waitFor(
        staff,
        "the confirm button to open",
        () => document.querySelector("#close-unsigned-submit")?.disabled === false,
        undefined,
        RENDER_MS,
      );
      await waitForQuiet(staff);
      await staff.locator("#close-unsigned-submit").click({ timeout: CLICK_MS });
      await waitFor(
        staff,
        "the season-end toast",
        () =>
          (window.__vitallyAlerts ?? []).some(
            (line) => line.startsWith("toast:") && line.includes("The unsigned cases were closed as Dismissed."),
          ),
        undefined,
        ARRIVAL_MS,
      );
      await waitFor(staff, "the dialog to close", modalGone, undefined, RENDER_MS);

      // The held sample is Closed · Dismissed; the other is untouched.
      const closed = await one(fixture, "select stage,closing_reason from public.cases where id=$1", [held.id]);
      assert.deepEqual(closed, { stage: "closed", closing_reason: "dismissed" });
      assert.equal(await stageOf(returned.id), "review_approved", "the case that was left out moved");
      assert.equal(
        (
          await one(
            fixture,
            "select message from public.client_events where case_id=$1 order by created_at desc, id desc limit 1",
            [held.id],
          )
        ).message,
        "PCDC could not reach you, so this application was closed. Your return was not filed.",
      );
      await showPoolPhase("closed");
      await chooseFilter(staff, "poolReason", "dismissed");
      await poolShows(held.reference, true, "the Dismissed filter to list the closed sample");
      assert.ok(
        (await rowFor(staff, held.reference).innerText()).includes("Closed · Dismissed"),
        "the pool row does not read Closed · Dismissed",
      );

      // No TaxSlayer notice for the season-end close, in all of the queue.
      await openBoard(staff, OFFICE_BOARD_HEADING);
      await chooseFilter(staff, "officeKind", "all");
      assert.equal(
        await staff
          .locator("tr.queue-row", {
            hasText: "The case was closed before filing; make sure the return is not transmitted in TaxSlayer.",
          })
          .count(),
        0,
        "Follow-ups shows a TaxSlayer notice for the season-end close",
      );
      assert.equal(
        Number(
          (
            await one(
              fixture,
              "select count(*)::int as count from public.admin_followups where case_id=$1 and purpose='withdrawal_notice'",
              [held.id],
            )
          ).count,
        ),
        0,
      );
      evidence.story.seasonEndClose =
        "a held signer closed as Dismissed from Close unsigned cases…; the case left out stayed at Ready to exit; the client was told; no TaxSlayer notice";
    });

    // OpenSpec change add-staff-identity: two real staff accounts, each its own
    // person, work one case in two engines. Neither chooses a persona; the
    // server names whoever is signed in, and the independence rule holds
    // between the accounts. Last before the console check, so the two new
    // people in the roster reach no earlier phase (the contact log's own
    // admin, Quinn Harper, is the only other person added to it).
    await phase("two staff accounts work one case, each signed in as themselves", async () => {
      // A call made from this test process (not a page wait, which has its
      // own timeout) has no timeout of its own; a stuck one fails here by
      // name rather than running the permutation out of time.
      const within = async (what, promise, ms = ARRIVAL_MS * 3) => {
        let timer = null;
        try {
          return await Promise.race([
            promise,
            new Promise((_, reject) => {
              timer = setTimeout(() => reject(new Error(`${what} did not answer within ${ms} ms`)), ms);
            }),
          ]);
        } finally {
          clearTimeout(timer);
        }
      };
      // Riley prepares and could review; Jordan reviews. Fictional people,
      // fresh accounts of this run, removed with the rest by fixture.close().
      const rileyAccount = await within(
        "adding Riley Park",
        fixture.database.staff({ key: "riley", name: "Riley Park", capabilities: ["prepare", "review"] }),
      );
      const jordanAccount = await within(
        "adding Jordan Lee",
        fixture.database.staff({ key: "jordan", name: "Jordan Lee", capabilities: ["review"] }),
      );
      const rileyActor = { key: "riley", email: rileyAccount.email, userId: rileyAccount.userId };
      const jordanActor = { key: "jordan", email: jordanAccount.email, userId: jordanAccount.userId };
      // A case waiting for a preparer, built through the public actions.
      const caseId = await within("building a case ready for preparation", fixture.database.readyCase());
      const { reference } = await caseById(fixture, caseId);

      // The no-access window still shows the no-access screen, and reads as no
      // staff account.
      await assertNoAccessScreen(noAccessPage);
      assert.equal(await readSignedInAs(noAccessPage), null, "the no-access window reads as a staff account");

      const rileyWin = await openWindow(staffEngine);
      const jordanWin = await openWindow(clientEngine);
      const riley = rileyWin.page;
      const jordan = jordanWin.page;
      try {
        // A leftover persona: this window's storage names another person before Riley
        // signs in, as a window that acted as a persona used to leave it.
        await riley.evaluate(
          ([key, personId]) => sessionStorage.setItem(key, JSON.stringify({ selectedPersonId: personId })),
          [fixture.sessionStateKey(rileyAccount.userId), stalePersonId],
        );
        // Really there before the sign-in, so what follows proves it ignored.
        assert.equal((await readWindowState(riley, rileyAccount.userId))?.selectedPersonId, stalePersonId);
        await loginTestUser({ page: riley, actor: rileyActor, fixture, heading: WORK_BOARD_HEADING });
        await loginTestUser({ page: jordan, actor: jordanActor, fixture, heading: WORK_BOARD_HEADING });
        await watchAlerts(riley);
        await watchAlerts(jordan);

        // A staff member signs in: "Signed in as", no persona buttons, no
        // reset and no checkpoint.
        for (const [page, name] of [
          [riley, "Riley Park"],
          [jordan, "Jordan Lee"],
        ]) {
          assert.equal(await readSignedInAs(page), name);
          const controls = await page.evaluate(() => ({
            personas: document.querySelectorAll('[data-action="select-person"]').length,
            actingAs: document.querySelectorAll("#persona-title").length,
            reset: document.querySelectorAll('[data-action="open-reset-fixtures"]').length,
            checkpoint: document.querySelectorAll('[data-action="open-checkpoint"]').length,
          }));
          assert.deepEqual(
            controls,
            { personas: 0, actingAs: 0, reset: 0, checkpoint: 0 },
            `${name}'s window shows a demonstration control`,
          );
        }
        // No persona button is pressed in Riley's window.
        assert.equal(
          await riley.locator('[data-action="select-person"][aria-pressed="true"]').count(),
          0,
          "Riley's window acts as a persona",
        );
        // The stored persona was never restored, and is not written back.
        assert.equal(
          (await readWindowState(riley, rileyAccount.userId))?.selectedPersonId,
          undefined,
          "Riley's window kept the leftover persona",
        );
        // How the staff row reads beside the board, for the design check.
        const sidebarShot = path.join(SHOTS, `${tag}--staff-signed-in-as.png`);
        await riley.screenshot({ path: sidebarShot });
        evidence.screenshots.push(path.relative(ROOT, sidebarShot));

        // Jordan watches the case from the board; nothing here reloads it.
        await findOnBoard(jordan, reference);
        await jordan.evaluate(() => {
          window.__staffPhaseNoReload = true;
        });
        const jordanRow = (wanted) =>
          waitFor(
            jordan,
            `Jordan's board row for ${reference} to show ${wanted}`,
            ([ref, what]) => {
              const row = [...document.querySelectorAll("tr.board-row")].find((tr) =>
                tr.querySelector("button.board-reference")?.dataset.reference === ref,
              );
              if (!row) return false;
              return what === "claim-review"
                ? Boolean(row.querySelector('[data-case-action="CLAIM_REVIEW"]'))
                : row.textContent.includes(what);
            },
            [reference, wanted],
            ARRIVAL_MS,
          );

        // Riley claims and hands the case to review, as Riley.
        await openCaseByReference(riley, reference);
        // The side menu says who is signed in; the case header doesn't repeat it.
        assert.equal(await readSignedInAs(riley), "Riley Park");
        assert.equal(await riley.locator(".staff-header").getByText("Signed in as").count(), 0);
        await act(riley, "CLAIM_PREPARATION", { detail: { label: "Preparer", value: "You" } }, { caseId });
        assert.equal((await caseById(fixture, caseId)).preparer_id, rileyAccount.personId);
        // Live updates: the claim reaches Jordan's board without a reload.
        await jordanRow("Riley Park");

        // The shaded section, as a staff account (#103): its tools once did
        // nothing for one in the old demonstration runs. A field is as tall
        // as its cell: the page's field rule once made one 44px, and the text
        // typed in it landed on the row below.
        const rowOneChild = riley.locator(
          '.shaded-editor [name="form1[0].page1[0].namesOf[0].Row1[0].qualifyingChildDependent[0]"]',
        );
        const rileyEditorButton = (which) => riley.locator(`.shaded-editor [data-editor="${which}"]`);
        await openCaseTab(riley, "intake");
        await waitForQuiet(riley);
        await riley.locator('#case-panel-intake [data-action="open-shaded-editor"]').click({ timeout: CLICK_MS });
        await riley.locator('.shaded-editor[data-ready="true"]').waitFor({ timeout: ARRIVAL_MS });
        await rowOneChild.fill("Yes");
        const rowOneHeights = await rowOneChild.evaluate((input) => ({
          input: input.getBoundingClientRect().height,
          cell: input.closest("section").getBoundingClientRect().height,
        }));
        assert.ok(
          Math.abs(rowOneHeights.input - rowOneHeights.cell) <= 1,
          `a shaded field is not as tall as its cell: ${JSON.stringify(rowOneHeights)}`,
        );
        await rileyEditorButton("save").click({ timeout: CLICK_MS });
        await waitFor(
          riley,
          "Saved in Riley's editor",
          () => document.querySelector(".shaded-editor #shaded-editor-status")?.textContent.trim() === "Saved",
          undefined,
          ARRIVAL_MS,
        );
        assert.deepEqual(
          (
            await fixture.database.sql("select fields,version from public.preparer_shaded_fields where case_id=$1", [caseId])
          ).rows.map((row) => ({ fields: row.fields, version: Number(row.version) })),
          [{ fields: { household1QualifyingChild: "yes" }, version: 1 }],
        );
        await rileyEditorButton("close").click({ timeout: CLICK_MS });
        await waitFor(
          riley,
          "Riley's editor to close",
          () => !document.querySelector(".shaded-editor") && !document.querySelector("#app").inert,
          undefined,
          ARRIVAL_MS,
        );

        await actQuestionnaire(
          riley,
          "SUBMIT_REVIEW",
          () =>
            fillPreparer(riley, {
              confirmedBy: "other",
              confirmedByName: "Pat Example",
              confirmedMethod: "phone",
              shaded: true,
              state: true,
              readyForReviewOn: todayIso(),
            }),
          { badge: "Pending review" },
          { caseId },
        );
        await jordanRow("claim-review");
        assert.equal(
          await jordan.evaluate(() => window.__staffPhaseNoReload === true),
          true,
          "Jordan's window reloaded to see the case",
        );

        // A preparer who can also review: the page offers Riley no claim and
        // says why, and the server refuses the claim sent anyway.
        await waitForText(riley, "You prepared this case, so you cannot review it.", RENDER_MS);
        assert.equal(await caseActionCount(riley, "CLAIM_REVIEW"), 0, "Riley is offered a review of their own case");
        const before = await caseById(fixture, caseId);
        const selfReviewId = randomUUID();
        const selfReview = await within(
          "Riley's own claim of the review",
          rileyAccount.client.rpc(
            "vitally_apply_action",
            applyArgs({
              actionId: selfReviewId,
              caseId,
              revision: Number(before.revision),
              type: "CLAIM_REVIEW",
            }),
          ),
        );
        assert.ok(selfReview.error, "Riley claimed the review of a case Riley prepared");
        assert.equal(domainCode(selfReview.error), "SELF_REVIEW");
        assert.equal(await receiptsForActionId(fixture, selfReviewId), 0);
        const after = await caseById(fixture, caseId);
        assert.deepEqual(
          { stage: after.stage, revision: after.revision, reviewer: after.reviewer_id },
          { stage: "review_ready", revision: before.revision, reviewer: null },
        );

        // Another reviewer can claim it: Jordan, from the board row.
        record(
          "CLAIM_REVIEW",
          await pressUntilEffect(jordan, {
            press: async () => {
              await waitForQuiet(jordan);
              await rowFor(jordan, reference).locator('[data-case-action="CLAIM_REVIEW"]').click({ timeout: CLICK_MS });
            },
            ready: HAS_DETAIL,
            arg: { label: "Reviewer", value: "You" },
            what: "Jordan's claimed review, in its own case workspace",
            safeToRepeat: await unmovedSince(caseId),
          }),
        );
        await waitForCaseWorkspace(jordan, reference);
        await actQuestionnaire(
          jordan,
          "APPROVE_REVIEW",
          () =>
            fillReviewer(jordan, {
              completedOn: todayIso(),
              paForgiveness: "not_eligible",
              wentOver: "yes",
              wentOverOn: todayIso(),
              wentOverHow: "phone",
              signMethod: "portal",
            }),
          { badge: "Ready to exit" },
          { caseId },
        );
        // Both staff windows are on this case's page now: each side menu names
        // its own account, and neither page says "Acting as" anywhere,
        // hidden tabs included.
        for (const [page, name] of [
          [riley, "Riley Park"],
          [jordan, "Jordan Lee"],
        ]) {
          assert.equal(await readSignedInAs(page), name);
          assert.equal(
            await page.evaluate(() => /acting as/i.test(document.querySelector("#app")?.textContent ?? "")),
            false,
            `${name}'s page says "acting as"`,
          );
        }
        const approved = await caseById(fixture, caseId);
        assert.equal(approved.stage, "review_approved");
        assert.equal(approved.preparer_id, rileyAccount.personId);
        assert.equal(approved.reviewer_id, jordanAccount.personId);

        // Two staff members share a case: the History tab names each for
        // their own steps, and each step's receipt and event name the same
        // person and account.
        const steps = {
          CLAIM_PREPARATION: ["Riley Park claimed preparation.", rileyAccount],
          SUBMIT_REVIEW: ["Riley Park recorded that preparation is complete.", rileyAccount],
          CLAIM_REVIEW: ["Jordan Lee claimed the review.", jordanAccount],
          APPROVE_REVIEW: ["Jordan Lee approved the review.", jordanAccount],
        };
        await openCaseTab(jordan, "history");
        await waitFor(
          jordan,
          "the internal history to name Riley Park and Jordan Lee for their steps",
          (wanted) => {
            const seen = [...document.querySelectorAll('[data-role="internal-history"] .timeline-item p')].map(
              (entry) => entry.textContent.trim(),
            );
            return wanted.every((line) => seen.includes(line));
          },
          Object.values(steps).map(([line]) => line),
          ARRIVAL_MS,
        );
        for (const [operation, [, account]] of Object.entries(steps)) {
          const expected = [{ actor_user_id: account.userId, actor_person_id: account.personId }];
          const receipts = (
            await fixture.database.sql(
              "select actor_user_id, actor_person_id from public.action_receipts where target_id=$1 and operation=$2",
              [caseId, operation],
            )
          ).rows;
          assert.deepEqual(receipts, expected, `the ${operation} receipt names someone else`);
          const events = (
            await fixture.database.sql(
              "select actor_user_id, actor_person_id from public.case_events where case_id=$1 and action=$2",
              [caseId, operation],
            )
          ).rows;
          assert.deepEqual(events, expected, `the ${operation} event names someone else`);
        }
        assert.equal(
          (await readWindowState(riley, rileyAccount.userId))?.selectedPersonId,
          undefined,
          "Riley's window saved a persona while working",
        );
        assertConsoleQuiet(rileyWin, { name: "Riley's staff window", allow: REFUSAL_LINES });
        assertConsoleQuiet(jordanWin, { name: "Jordan's staff window", allow: REFUSAL_LINES });
        evidence.story.staffAccounts =
          "Riley Park (prepare, review) and Jordan Lee (review) signed in through the real form in two engines; each named in its side menu, no demonstration controls; a leftover stored persona ignored; the no-access window on the no-access screen before and after a reload; Riley prepared and filled the shaded section in the editor, a field as tall as its cell; Jordan's board followed live, Riley's own review refused (SELF_REVIEW), Jordan claimed and approved; history, receipts and events name each";
      } finally {
        await rileyWin.context.close();
        await jordanWin.context.close();
      }
      // Read again on a reload, the no-access window is still the plain
      // screen: nothing there offers the two accounts' people, or anyone.
      await noAccessPage.reload();
      await assertNoAccessScreen(noAccessPage);
      await watchAlerts(noAccessPage);
      for (const name of ["Riley Park", "Jordan Lee"])
        assert.ok(
          !(await noAccessPage.locator("#app").innerText()).includes(name),
          `the no-access window names ${name}`,
        );
    });

    // Case labels (OpenSpec change add-case-labels): the case's preparer adds
    // and removes a label while the office's board shows it live; an admin
    // creates and renames one; a volunteer who works on the case does not; the
    // pool's Label filter narrows and clears.
    await phase("case labels: a preparer labels a case, the office creates and renames one, a bystander reads, the pool filters", async () => {
      const within = async (what, promise, ms = ARRIVAL_MS * 3) => {
        let timer = null;
        try {
          return await Promise.race([
            promise,
            new Promise((_, reject) => {
              timer = setTimeout(() => reject(new Error(`${what} did not answer within ${ms} ms`)), ms);
            }),
          ]);
        } finally {
          clearTimeout(timer);
        }
      };
      const prepAccount = await within(
        "adding Kai Moreno",
        fixture.database.staff({ key: "kai", name: "Kai Moreno", capabilities: ["prepare"] }),
      );
      const officeAccount = await within(
        "adding Lena Ortiz",
        fixture.database.staff({ key: "lena", name: "Lena Ortiz", capabilities: ["admin", "followup"] }),
      );
      const byAccount = await within(
        "adding Noel Baker",
        fixture.database.staff({ key: "noel", name: "Noel Baker", capabilities: ["prepare"] }),
      );
      const actorOf = (key, account) => ({ key, email: account.email, userId: account.userId });
      const caseId = await within("building a case ready for preparation", fixture.database.readyCase());
      const { reference } = await caseById(fixture, caseId);
      await within("Kai's claim", fixture.database.act(prepAccount.client, caseId, "CLAIM_PREPARATION", {}));
      const labelId = async (name) =>
        (
          await one(fixture, "select id from public.case_labels where workspace_id=$1 and name=$2", [
            fixture.database.workspaceId,
            name,
          ])
        )?.id ?? null;
      const activeLabels = async () =>
        (
          await fixture.database.sql(
            "select l.name from public.case_label_links k join public.case_labels l on l.id=k.label_id where k.case_id=$1 and k.active order by l.name",
            [caseId],
          )
        ).rows.map((row) => row.name);

      const prepWin = await openWindow(staffEngine);
      const officeWin = await openWindow(staffEngine);
      const byWin = await openWindow(clientEngine);
      const prep = prepWin.page;
      const office = officeWin.page;
      const by = byWin.page;
      // The chips the case header shows, by chip name (the remove button's
      // "×" is not part of it).
      const waitHeader = (page, who, wanted) =>
        waitFor(
          page,
          `${who}'s case header to show the labels ${JSON.stringify(wanted)}`,
          (names) => {
            const seen = [...document.querySelectorAll(".case-label-row .case-label")].map((n) =>
              n.firstChild.textContent.trim(),
            );
            return JSON.stringify(seen.sort()) === JSON.stringify([...names].sort());
          },
          wanted,
          ARRIVAL_MS,
        );
      const waitBoard = (page, ref, wanted) =>
        waitFor(
          page,
          `the board row for ${ref} to show the labels ${JSON.stringify(wanted)}`,
          ([wantedRef, names]) => {
            const row = [...document.querySelectorAll("tr.board-row")].find((tr) =>
              tr.querySelector("button.board-reference")?.dataset.reference === wantedRef,
            );
            if (!row) return false;
            const seen = [...row.querySelectorAll(".board-labels .case-label")].map((n) => n.textContent.trim());
            return JSON.stringify(seen.sort()) === JSON.stringify([...names].sort());
          },
          [ref, wanted],
          ARRIVAL_MS,
        );
      const openMenu = async (page) => {
        await clickAction(page, "open-label-menu");
        await page.locator(".label-menu").waitFor({ state: "visible", timeout: RENDER_MS });
      };
      const toggleRow = async (page, name) =>
        pressControl(
          page,
          page.locator(".label-menu-row").filter({ hasText: name }).locator('[data-action="toggle-case-label"]'),
          {
            selector: '.label-menu-row [data-action="toggle-case-label"]',
            text: name,
            what: `the ${name} row in the label menu`,
          },
        );
      try {
        await loginTestUser({ page: prep, actor: actorOf("kai", prepAccount), fixture, heading: WORK_BOARD_HEADING });
        await loginTestUser({ page: office, actor: actorOf("lena", officeAccount), fixture, heading: OFFICE_BOARD_HEADING });
        await loginTestUser({ page: by, actor: actorOf("noel", byAccount), fixture, heading: WORK_BOARD_HEADING });
        await watchAlerts(prep);
        await watchAlerts(office);
        await watchAlerts(by);

        // Noel watches the case from the volunteer work board; nothing here
        // reloads it.
        await findOnBoard(by, reference);
        await by.evaluate(() => {
          window.__labelPhaseNoReload = true;
        });
        await waitBoard(by, reference, []);

        // 1. The preparer opens the case and adds Multi-state from the menu.
        await openCaseByReference(prep, reference);
        await openMenu(prep);
        await toggleRow(prep, "Multi-state");
        await waitHeader(prep, "Kai", ["Multi-state"]);
        assert.deepEqual(await activeLabels(), ["Multi-state"]);
        await waitBoard(by, reference, ["Multi-state"]);
        assert.equal(
          await by.evaluate(() => window.__labelPhaseNoReload === true),
          true,
          "the second staff window reloaded to see the label",
        );

        // 2. The preparer removes it from its chip, and the office loses it.
        await pressControl(prep, prep.locator('button[aria-label="Remove label Multi-state"]'), {
          selector: ".case-label-remove",
          what: "the remove button on the Multi-state chip",
        });
        await waitHeader(prep, "Kai", []);
        assert.deepEqual(await activeLabels(), []);
        await waitBoard(by, reference, []);

        // 3. The site coordinator types a new name and creates it in green;
        // it lands on the case.
        await openAllCases(office);
        await openCaseByReference(office, reference);
        await openMenu(office);
        await office.locator("#label-search").fill("Amended", { timeout: CLICK_MS });
        await office.locator('[data-action="create-label"]').waitFor({ state: "visible", timeout: RENDER_MS });
        assert.equal(
          (await office.locator('[data-action="create-label"]').innerText()).trim(),
          'Create "Amended"',
        );
        await clickAction(office, "create-label");
        await office.locator("#label-name").waitFor({ state: "visible", timeout: RENDER_MS });
        assert.equal(await office.locator("#label-name").inputValue(), "Amended");
        await office.locator('.label-color-choice:has(input[value="green"])').click({ timeout: CLICK_MS });
        await clickAction(office, "save-label");
        await waitHeader(office, "Lena", ["Amended"]);
        assert.deepEqual(
          (
            await fixture.database.sql(
              "select color from public.case_labels where workspace_id=$1 and name='Amended'",
              [fixture.database.workspaceId],
            )
          ).rows,
          [{ color: "green" }],
        );
        assert.deepEqual(await activeLabels(), ["Amended"]);
        await waitFor(
          office,
          "the label form to close and the list to show Amended",
          () => !document.querySelector("#label-name") && Boolean(document.querySelector(".label-menu-row")),
          undefined,
          RENDER_MS,
        );
        await office.mouse.move(office.viewportSize().width - 10, 10);
        await shootWithoutSidebar(office, "case-labels-created-green");

        // 4. The site coordinator renames it; the chip updates, and so does
        // the preparer's window.
        await pressControl(office, office.locator('button[aria-label="Edit label Amended"]'), {
          selector: '[data-action="edit-label"]',
          what: "Edit on the Amended row",
        });
        await office.locator("#label-name").waitFor({ state: "visible", timeout: RENDER_MS });
        await office.locator("#label-name").fill("Amended return", { timeout: CLICK_MS });
        await clickAction(office, "save-label");
        await waitHeader(office, "Lena", ["Amended return"]);
        await waitHeader(prep, "Kai", ["Amended return"]);
        assert.deepEqual(await activeLabels(), ["Amended return"]);
        // The volunteer work board in the other staff window follows the rename.
        await waitBoard(by, reference, ["Amended return"]);
        await clickAction(office, "close-label-menu");

        // Escape closes the menu and returns the keyboard to + Add a label.
        await openMenu(office);
        await office.keyboard.press("Escape");
        await office.locator(".label-menu").waitFor({ state: "detached", timeout: RENDER_MS });
        assert.equal(
          await office.evaluate(() => document.activeElement?.matches('[data-action="open-label-menu"]') ?? false),
          true,
          "Escape did not return focus to + Add a label",
        );

        // 5. A volunteer who is neither the preparer nor the reviewer reads
        // the case's chips and has no way to change them.
        await openCaseByReference(by, reference);
        await waitHeader(by, "Noel", ["Amended return"]);
        assert.equal(await by.locator('[data-action="open-label-menu"]').count(), 0, "a bystander is offered + Add a label");
        assert.equal(await by.locator(".case-label-remove").count(), 0, "a bystander is offered a remove button");
        assert.ok(!(await by.locator("#app").innerText()).includes("+ Add a label"));

        // 6. All cases: City Tax narrows the list; Clear restores it.
        const cityTaxId = await labelId("City Tax");
        assert.ok(cityTaxId, "the story's workspace has no City Tax label");
        const added = await within(
          "Lena adding City Tax",
          fixture.database.setCaseLabel(officeAccount.client, caseId, cityTaxId, true),
        );
        assert.equal(added.error, null);
        await openAllCases(office);
        const poolStatus = (page) =>
          page.evaluate(() => {
            const match = /Showing (\d+) of (\d+) cases/.exec(
              document.querySelector('.case-pool [role="status"]')?.textContent ?? "",
            );
            return match ? { shown: Number(match[1]), total: Number(match[2]) } : null;
          });
        await waitFor(
          office,
          "the pool to show the case",
          (wanted) => Boolean(document.querySelector(`tr.pool-row [data-reference="${wanted}"]`)),
          reference,
          RENDER_MS,
        );
        const before = await poolStatus(office);
        assert.ok(
          before && before.shown === before.total && before.total > 1,
          `the pool starts unfiltered: ${JSON.stringify(before)}`,
        );
        await clickAction(office, "toggle-menu", { attributes: '[data-menu="filter-poolLabel"]' });
        const labelItems = office.locator("#menu-filter-poolLabel-list .menu-label");
        await labelItems.first().waitFor({ timeout: RENDER_MS });
        const filterOptions = (await labelItems.allInnerTexts()).map((text) => text.trim());
        assert.equal(filterOptions[0], "Any label");
        assert.equal(filterOptions[filterOptions.length - 1], "No label");
        assert.ok(filterOptions.includes("City Tax") && filterOptions.includes("Amended return"));
        await chooseFilter(office, "poolLabel", cityTaxId);
        await waitFor(
          office,
          "the pool narrowed to City Tax",
          ([wanted, total]) => {
            const match = /Showing (\d+) of (\d+) cases/.exec(
              document.querySelector('.case-pool [role="status"]')?.textContent ?? "",
            );
            const rows = [...document.querySelectorAll("tr.pool-row")];
            return Boolean(
              match &&
                Number(match[1]) < total &&
                Number(match[1]) === rows.length &&
                rows.some((row) => row.querySelector(`[data-reference="${wanted}"]`)) &&
                rows.every((row) => row.querySelector(".board-labels")?.textContent.includes("City Tax")),
            );
          },
          [reference, before.total],
          RENDER_MS,
        );
        await office.mouse.move(office.viewportSize().width - 10, 10);
        await shootWithoutSidebar(office, "case-labels-pool-city-tax");
        await clickAction(office, "clear-filters");
        await waitFor(
          office,
          "the pool's filters to be cleared",
          (total) => {
            const match = /Showing (\d+) of (\d+) cases/.exec(
              document.querySelector('.case-pool [role="status"]')?.textContent ?? "",
            );
            return Boolean(
              match &&
                Number(match[1]) === total &&
                document.querySelector("#menu-filter-poolLabel")?.textContent.trim() === "Any label" &&
                document.querySelector("#clear-filters") === null,
            );
          },
          before.total,
          RENDER_MS,
        );
        assertConsoleQuiet(prepWin, { name: "Kai's staff window", allow: REFUSAL_LINES });
        assertConsoleQuiet(officeWin, { name: "Lena's staff window", allow: REFUSAL_LINES });
        assertConsoleQuiet(byWin, { name: "Noel's staff window", allow: REFUSAL_LINES });
        evidence.story.caseLabels =
          "Kai (preparer) added and removed Multi-state and Noel's work board followed live with no reload; Lena (admin) created Amended in green from the menu's search and renamed it Amended return (Kai's window followed); Noel (a volunteer on neither side) saw the chip and no Add or remove control; All cases' Label filter narrowed to City Tax and Clear restored it";
      } finally {
        await prepWin.context.close();
        await officeWin.context.close();
        await byWin.context.close();
      }
    });

    await phase("nothing threw, and every console line was one we asked for", async () => {
      evidence.consoleErrors = {
        // The client window's own refusals are the stale-revision conflicts
        // counted above; Chrome logs one resource line per refused request and
        // Firefox logs none. Nothing else may appear on any of these pages.
        client: assertConsoleQuiet(clientWin, {
          name: "client window",
          allow: REFUSAL_LINES,
        }),
        staff: assertConsoleQuiet(noAccessWin, {
          name: "no-access window",
          allow: REFUSAL_LINES,
        }),
        ...Object.fromEntries(
          ROLES.map((role) => [
            role,
            assertConsoleQuiet(roleWins[role], { name: `${role} staff window`, allow: REFUSAL_LINES }),
          ]),
        ),
        clientB: assertConsoleQuiet(clientB, {
          name: "second applicant window",
          allow: REFUSAL_LINES,
        }),
      };
      // Ruling R65. A workflow press the application *received* that produced
      // nothing at all and had to be sent again is a real defect.
      assert.deepEqual(
        evidence.retries.filter((entry) => entry.lost > 0),
        [],
        "a press reached nothing at all and had to be sent again",
      );
      // And so, now, is a press whose click never reached its control. The
      // press helpers still catch one, send it once more and record it
      // (`evidence.redeliveredPresses`, #183), so the order can finish and say
      // where it happened; but the app holds every redraw while a press is in
      // progress (#186), so a redraw under the pointer can no longer swallow a
      // click, and one that never arrived is an app defect again.
      const redeliveredNow = redeliveredByWindow();
      assert.deepEqual(
        redeliveredNow,
        {},
        `a press never reached its control and had to be sent again: ${redactAddresses(JSON.stringify(redeliveredNow))}`,
      );
      // Recorded, not asserted: the measurement that matters is the one each
      // screenshot took at 390px, and every one of those is asserted there.
      evidence.overflow.desktop = {
        client: await measureOverflow(client),
        staff: await measureOverflow(staff),
      };
    });
  } finally {
    // Gathered even when a phase throws: every notice the two windows showed
    // (including the ones already erased) and the class case as the server
    // holds it are what say how far the story got and what stopped it.
    try {
      // Every press whose click reached nothing and was sent once more (#183),
      // by window. Recorded here even when a phase threw, and asserted empty
      // by the last phase (#186); an empty record means there were none.
      evidence.redeliveredPresses = redeliveredByWindow();
      evidence.alerts = {
        client: client ? await readAlerts(client) : null,
        staff: staff ? await readAlerts(staff) : null,
        ...(roleWins
          ? Object.fromEntries(
              await Promise.all(
                Object.entries(roleWins).map(async ([role, win]) => [role, await readAlerts(win.page).catch(() => null)]),
              ),
            )
          : {}),
      };
      if (classCase) evidence.classCase = await caseById(fixture, classCase.id);
      // A stopped order never reached the phase that checks console lines, so
      // each window's own record goes in as collected: console error lines and
      // the page's uncaught exceptions. Recorded, never asserted.
      if (evidence.failedPhase)
        evidence.windowErrors = Object.fromEntries(
          Object.entries(storyWindows).map(([name, win]) => [
            name,
            { errors: [...win.errors], pageErrors: [...win.pageErrors] },
          ]),
        );
    } catch (error) {
      evidence.evidenceGathering = String(error?.message ?? error);
    }
    // The one place the whole record is printed, and so the one place worth
    // masking as a whole: anything read off a page reaches this line.
    t.diagnostic(redactAddresses(`evidence ${JSON.stringify(evidence)}`));
    if (seedRunDir) await rm(seedRunDir, { recursive: true, force: true }).catch(() => {});
    await fixture.close();
  }
}

// The guard for this file's own invariant, and the only test here that needs
// no browser: a test account's address is the one secret a screen can echo
// back ("Signing in as …" on the code step), and everything this file reads off
// a page ends up in a failure message or in the evidence diagnostic.
test("no address survives the redaction every message goes through", () => {
  const address = "applicant-7f3a2e1c@vitally.invalid";
  // The sentence the code step renders. The trailing full stop goes with the
  // address, which is the safe direction to err in.
  assert.equal(
    redactAddresses(`Signing in as ${address}. This confirms you can read that inbox.`),
    "Signing in as <address> This confirms you can read that inbox.",
  );
  // Whatever quoting a screen read, a JSON dump or an alert puts around one.
  assert.equal(
    redactAddresses(JSON.stringify({ tail: `to "${address}" and <${address}>` })),
    '{"tail":"to \\"<address>\\" and <<address>>"}',
  );
  assert.equal(
    redactAddresses(`unknown-1@vitally.invalid and unknown-2@vitally.invalid`),
    "<address> and <address>",
  );
  // And nothing else is touched: the reference, the stages and the copy this
  // file asserts on have to survive a message unchanged.
  const ordinary =
    "VT-4UPB-2AKH Pending intake / filing · Someone else changed this case.";
  assert.equal(redactAddresses(ordinary), ordinary);
  assert.equal(redactAddresses(null), null);
  assert.equal(redactAddresses(undefined), undefined);
});

// ---------------------------------------------------------------------------
// A press held while a live redraw arrives (#186)
// ---------------------------------------------------------------------------

// Every redraw replaces the whole page (`root.innerHTML`), so a redraw between
// the pointer going down and coming up replaces the pressed button, and the
// browser sends the click to the common ancestor instead: the press does
// nothing. The app holds a redraw while a press is in progress, on every page,
// and draws it once the press ends. This presses and holds a staff button
// while a realtime redraw is asked for, in each engine, and checks that the
// page is not replaced under the pointer, that the click is handled on
// release, and that a press dragged off its button still lets the held redraw
// run, and does nothing.

const PRESS_HOLD_TIMEOUT_MS = 180_000;
// The app lets go of a press it never heard end after 2 s (`holdTimer` in
// src/app.mjs). A check made later than this could see that safety release
// rather than the hold, so it counts only when it came sooner; a press whose
// redraw arrived too late for that is let go off its button and made again.
const PRESS_SAFETY_MS = 2_000;
const PRESS_CHECK_MS = 1_900;
const PRESS_HOLD_ATTEMPTS = 3;
// How long the window's realtime channel may take to join, and how often the
// warm-up's update is made again meanwhile.
const PRESS_CHANNEL_MS = 60_000;
const PRESS_REDRAW_RETRY_MS = 3_000;
// What a press may land on when it is meant to land on nothing.
const PRESSABLE =
  "button,a,input,select,textarea,label,summary,[data-action],[data-case-action],[data-assistance-action]";

const mainHeading = (page) => page.evaluate(() => document.querySelector("#main h1")?.textContent.trim() ?? null);

// An unchanged-value update of the workspace: every staff window re-reads
// everything it holds and redraws.
const touchWorkspace = (fixture) =>
  fixture.database.sql(
    "update public.workspaces set default_followup_person_id=default_followup_person_id where id=$1",
    [fixture.database.workspaceId],
  );

// First with nothing pressed or composed, until it has rebuilt the page: the
// window's realtime channel is joined and a workspace change redraws it. A
// change made before the channel is joined is never delivered, and on a fresh
// stack the first join can take a while, so the update is made again every
// PRESS_REDRAW_RETRY_MS until one redraws the page, within a bound.
async function warmUpLiveRedraw(t, page, fixture, label) {
  const warmedUp = Date.now();
  let warmUpdates = 0;
  await page.evaluate(() => document.querySelector("#main")?.setAttribute("data-rebuild-marker", "1"));
  for (;;) {
    await touchWorkspace(fixture);
    warmUpdates += 1;
    const rebuilt = await page
      .waitForFunction(
        () => Boolean(document.querySelector("#main")) && !document.querySelector("#main[data-rebuild-marker]"),
        undefined,
        { timeout: PRESS_REDRAW_RETRY_MS, polling: 100 },
      )
      .then(() => true, (error) => {
        if (error?.name === "TimeoutError") return false;
        throw error;
      });
    if (rebuilt) break;
    if (Date.now() - warmedUp >= PRESS_CHANNEL_MS)
      throw new Error(
        `${warmUpdates} no-change updates of the workspace in ${PRESS_CHANNEL_MS}ms never redrew the page ` +
          `(is the window's realtime channel joined?). The screen read: ${await mainHeading(page)}`,
      );
  }
  t.diagnostic(`${label} warm-up: ${warmUpdates} update(s), ${Date.now() - warmedUp}ms`);
}

async function runPressHold(t, engineName) {
  const fixture = await createBrowserFixture();
  let win = null;
  const attempts = [];
  try {
    const engine = await fixture.launch(engineName);
    win = await openWindow(engine);
    const { page } = win;
    await loginTestUser({
      page,
      actor: fixture.actor("siteCoordinator"),
      fixture,
      heading: OFFICE_BOARD_HEADING,
    });
    await waitForText(page, OFFICE_BOARD_HEADING, RENDER_MS);
    await waitForQuiet(page);
    await warmUpLiveRedraw(t, page, fixture, `press-hold ${engineName}`);

    // Mark `#main`, press and hold the control, and cause a redraw. Returns
    // once the redraw has been asked for (the re-read is answered and the
    // page's traffic has stopped), with the marker's state at that moment and
    // how long the pointer had been down. A check the safety release could
    // have overtaken is not made: that press is let go on empty space (a press
    // that ends off its control is no click), the page settles, and the press
    // is made again, at most PRESS_HOLD_ATTEMPTS times.
    const pressAndHold = async (selector, what) => {
      for (let attempt = 1; attempt <= PRESS_HOLD_ATTEMPTS; attempt += 1) {
        await waitForQuiet(page);
        const control = page.locator(selector).first();
        await control.waitFor({ state: "visible", timeout: RENDER_MS });
        const box = await control.boundingBox();
        assert.ok(box, `${what} has no box to press`);
        await page.evaluate(() => {
          document.querySelector("#main")?.setAttribute("data-press-marker", "1");
          // Window, capture phase: this hears the pointer go down no later
          // than the app's own listener on #app does.
          window.__pressHeldSince = null;
          window.addEventListener("pointerdown", () => { window.__pressHeldSince = performance.now(); }, {
            capture: true,
            once: true,
          });
        });
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
        await page.mouse.down();
        const reread = page.waitForResponse(
          (response) => new URL(response.url()).pathname === "/rest/v1/workspaces",
          { timeout: ARRIVAL_MS },
        );
        await touchWorkspace(fixture);
        // The proof that the redraw was asked for: this window read the
        // workspace again after the update, and everything it read with it
        // has been answered (the redraw is requested at the end of that chain).
        const response = await reread;
        assert.equal(response.ok(), true, `the workspace re-read failed with ${response.status()}`);
        await waitForQuiet(page, { quiet: 200 });
        const look = await page.evaluate(() => ({
          downSeen: window.__pressHeldSince !== null,
          heldFor: window.__pressHeldSince === null ? null : performance.now() - window.__pressHeldSince,
          marker: Boolean(document.querySelector("#main[data-press-marker]")),
        }));
        assert.ok(look.downSeen, `the page never heard the pointer go down on ${what}`);
        attempts.push({ what, attempt, heldForMs: Math.round(look.heldFor), marker: look.marker });
        if (look.heldFor < PRESS_CHECK_MS) return look;
        // Too late to tell the hold from its safety release: let go off the
        // control, wait for the page, and press again.
        await releaseOnEmptySpace();
        await waitForQuiet(page);
      }
      throw new Error(
        `The redraw never arrived within ${PRESS_CHECK_MS}ms of the press on ${what} ` +
          `(the app lets go of a press after ${PRESS_SAFETY_MS}ms), in ${PRESS_HOLD_ATTEMPTS} attempts: ` +
          JSON.stringify(attempts),
      );
    };
    // Empty space: the centre of `#main`'s heading, which is no control.
    const releaseOnEmptySpace = async () => {
      const spot = await page.evaluate((pressable) => {
        const heading = document.querySelector("#main h1");
        if (!heading) return null;
        const rect = heading.getBoundingClientRect();
        const x = rect.left + Math.min(rect.width, 40) / 2;
        const y = rect.top + rect.height / 2;
        const hit = document.elementFromPoint(x, y);
        return hit && !hit.closest(pressable) ? { x, y } : null;
      }, PRESSABLE);
      assert.ok(spot, "there was no empty space to let go on (#main's heading is missing or covered)");
      await page.mouse.move(spot.x, spot.y, { steps: 4 });
      await page.mouse.up();
    };

    // 1. A press held while the redraw arrives: the page is not replaced
    //    under the pointer, and the click is handled on release.
    assert.equal(await mainHeading(page), "Follow-ups");
    const held = await pressAndHold('#app-sidebar [data-action="open-cases"]', "the sidebar's All cases");
    assert.equal(
      held.marker,
      true,
      `a live redraw replaced the page ${Math.round(held.heldFor)}ms into a press on All cases, ` +
        "while the pointer was still down (#186)",
    );
    await page.mouse.up();
    // The click came in the same task as the pointer going up, before the
    // held redraw: it reached All cases, and the page is drawn.
    await waitFor(
      page,
      "the released press on All cases to show the page",
      (heading) => document.querySelector("#main h1")?.textContent.trim() === heading,
      ALL_CASES_HEADING,
      RENDER_MS,
    );
    await waitFor(
      page,
      "the page to be drawn again after the press",
      () => Boolean(document.querySelector("#main")) && !document.querySelector("#main[data-press-marker]"),
      undefined,
      RENDER_MS,
    );

    // 2. A press dragged off its control: no click, but the held redraw
    //    still runs once the pointer comes up.
    await waitForQuiet(page);
    const dragged = await pressAndHold('#app-sidebar [data-action="open-board"]', "the sidebar's Follow-ups");
    assert.equal(
      dragged.marker,
      true,
      `a live redraw replaced the page ${Math.round(dragged.heldFor)}ms into a press on Follow-ups, ` +
        "while the pointer was still down (#186)",
    );
    await releaseOnEmptySpace();
    await waitFor(
      page,
      "the redraw held during a press dragged off its control to run when the pointer came up",
      () => Boolean(document.querySelector("#main")) && !document.querySelector("#main[data-press-marker]"),
      undefined,
      RENDER_MS,
    );
    await waitForQuiet(page);
    assert.equal(await mainHeading(page), ALL_CASES_HEADING, "a press let go off its control still did something");

    assertConsoleQuiet(win, { name: `${engineName} staff window` });
  } finally {
    // Every press made, with how long the pointer had been down at its check.
    t.diagnostic(`press-hold ${engineName} ${JSON.stringify(attempts)}`);
    await fixture.close();
  }
}

for (const [engineName, label] of [
  ["chrome", "Chrome"],
  ["firefox", "Firefox"],
])
  test(
    `${label}: a staff press held while a live redraw arrives is not dropped, and the redraw runs after (#186)`,
    { timeout: PRESS_HOLD_TIMEOUT_MS },
    (t) => runPressHold(t, engineName),
  );

// ---------------------------------------------------------------------------
// An IME composition while a redraw arrives (review of #187)
// ---------------------------------------------------------------------------

// A redraw replaces every field, so one that lands mid-composition loses the
// half-typed text of a pinyin or Cantonese input method. The app holds a
// redraw during a composition on every page, and draws it once at
// compositionend. This composes on the Roster, as an admin typing a Chinese
// name: in the drawer's name field while a realtime redraw arrives, and in the
// search box, whose own input redraws the list.
//
// Chrome only. Its DevTools protocol drives a real composition
// (`Input.imeSetComposition`, then `Input.insertText` to commit), with the
// browser's own compositionstart, input and compositionend. Playwright has no
// way to drive an IME in Firefox, and dispatching composition events from
// the page would test only the listeners, not the browser's composition, so
// there is no Firefox variant.
async function runImeHold(t) {
  const fixture = await createBrowserFixture();
  let win = null;
  try {
    const engine = await fixture.launch("chrome");
    win = await openWindow(engine);
    const { page } = win;
    await loginTestUser({ page, actor: fixture.actor("siteCoordinator"), fixture, heading: OFFICE_BOARD_HEADING });
    await clickAction(page, "open-volunteers");
    await page.locator("tr.volunteer-row").first().waitFor({ timeout: ARRIVAL_MS });
    const listed = await page.locator("tr.volunteer-row").count();
    await waitForQuiet(page);
    await warmUpLiveRedraw(t, page, fixture, "ime-hold chrome");
    const cdp = await page.context().newCDPSession(page);
    const fieldNow = (selector) =>
      page.evaluate((wanted) => {
        const field = document.querySelector(wanted);
        return {
          marked: field?.dataset.imeMarker === "1",
          value: field?.value ?? null,
          focused: Boolean(field) && document.activeElement === field,
        };
      }, selector);
    const mark = (selector) =>
      page.evaluate((wanted) => { document.querySelector(wanted).dataset.imeMarker = "1"; }, selector);

    // 1. The drawer's name field. "Lin " is typed, then "chen" is composing
    //    when a live redraw is asked for: the field is not replaced, and the
    //    composition is still there. Committing 陈 ends it, and the held
    //    redraw then draws once, with the name and the keyboard kept.
    await clickAction(page, "open-add-volunteer");
    const name = page.locator("#volunteer-name");
    await name.waitFor({ timeout: RENDER_MS });
    await waitForQuiet(page);
    await name.click({ timeout: CLICK_MS });
    await page.keyboard.type("Lin ");
    await mark("#volunteer-name");
    await cdp.send("Input.imeSetComposition", { text: "chen", selectionStart: 4, selectionEnd: 4 });
    const reread = page.waitForResponse(
      (response) => new URL(response.url()).pathname === "/rest/v1/workspaces",
      { timeout: ARRIVAL_MS },
    );
    await touchWorkspace(fixture);
    // The proof that the redraw was asked for: the window read the workspace
    // again, and everything read with it has been answered.
    assert.equal((await reread).ok(), true, "the workspace re-read failed");
    await waitForQuiet(page, { quiet: 200 });
    assert.deepEqual(
      await fieldNow("#volunteer-name"),
      { marked: true, value: "Lin chen", focused: true },
      "a live redraw replaced the name field mid-composition",
    );
    await cdp.send("Input.insertText", { text: "陈" });
    await waitFor(
      page,
      "the redraw held during the composition to run after compositionend",
      () => Boolean(document.querySelector("#volunteer-name")) && document.querySelector("#volunteer-name").dataset.imeMarker !== "1",
      undefined,
      RENDER_MS,
    );
    assert.deepEqual(
      await fieldNow("#volunteer-name"),
      { marked: false, value: "Lin 陈", focused: true },
      "the composed name or the keyboard was lost when the held redraw ran",
    );
    await clickAction(page, "close-dialog");
    await waitFor(page, "the volunteer drawer to close", () => !document.querySelector("#volunteer-form"), undefined, RENDER_MS);

    // 2. The search box: each input filters and redraws the list. While
    //    "wang" is composing, that redraw is held and the box is the same
    //    one; committing 王 draws the filtered list once, with 王 in the box
    //    and the keyboard in it.
    const search = page.locator("#volunteer-search");
    await waitForQuiet(page);
    await search.click({ timeout: CLICK_MS });
    await mark("#volunteer-search");
    await cdp.send("Input.imeSetComposition", { text: "wang", selectionStart: 4, selectionEnd: 4 });
    await waitForQuiet(page, { quiet: 200 });
    assert.deepEqual(
      await fieldNow("#volunteer-search"),
      { marked: true, value: "wang", focused: true },
      "the search's own redraw replaced the box mid-composition",
    );
    assert.equal(await page.locator("tr.volunteer-row").count(), listed, "the list was filtered mid-composition");
    await cdp.send("Input.insertText", { text: "王" });
    await waitFor(
      page,
      "the search for 王 to redraw the list once the composition ended",
      () =>
        document.querySelector("#volunteer-search")?.dataset.imeMarker !== "1" &&
        document.querySelectorAll("tr.volunteer-row").length === 0,
      undefined,
      RENDER_MS,
    );
    assert.deepEqual(
      await fieldNow("#volunteer-search"),
      { marked: false, value: "王", focused: true },
      "the composed search or the keyboard was lost when the held redraw ran",
    );

    assertConsoleQuiet(win, { name: "chrome admin window" });
  } finally {
    await fixture.close();
  }
}

test(
  "Chrome: an IME composition on a staff page keeps its text when a redraw arrives, and the redraw runs after (review of #187)",
  { timeout: PRESS_HOLD_TIMEOUT_MS },
  (t) => runImeHold(t),
);

test(
  "Chrome client and Firefox staff run the whole demonstration story",
  { timeout: PERMUTATION_TIMEOUT_MS },
  (t) => runPermutation(t, { client: "chrome", staff: "firefox" }),
);

test(
  "Firefox client and Chrome staff run the whole demonstration story",
  { timeout: PERMUTATION_TIMEOUT_MS },
  (t) => runPermutation(t, { client: "firefox", staff: "chrome" }),
);

// The Roster (change add-volunteer-roster-records) has its own test, outside
// the story and its time limit: it adds no phase to either order. Chrome
// only, on a fixture of its own, as the Site Coordinator (the admin) and,
// for the check that nobody else is offered it, the Preparer. Fictional
// people and example.org addresses only. It runs after both orders, so a
// story leg starts the same way it does on main. Its last step, an uncleared
// admin clearing themselves (change add-volunteer-clearance), is a subtest of
// its own, so its time is reported on its own line.
test(
  "An admin adds, finds and edits a volunteer on the Roster",
  { timeout: 300_000 },
  async (t) => {
    const fixture = await createBrowserFixture();
    const NAME = "Rowan Ellery";
    const EDITED_NAME = "Rowan Ellery-Park";
    const EMAIL = "rowan.ellery@example.org";
    const PHONE = "(215) 555-0177";
    const OTHER_LANGUAGE = "Tagalog";
    const rowOf = (page, name) =>
      page.locator("tr.volunteer-row").filter({
        has: page.locator(".volunteer-name", { hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&")}$`) }),
      });
    const rowNames = (page) =>
      page.evaluate(() => [...document.querySelectorAll("tr.volunteer-row .volunteer-name")].map((n) => n.textContent.trim()));
    const drawerOpen = (page, title) =>
      waitFor(
        page,
        `the volunteer drawer titled ${JSON.stringify(title)}`,
        (wanted) =>
          Boolean(document.querySelector("#volunteer-form")) &&
          (document.querySelector(".modal")?.innerText ?? "").includes(wanted),
        title,
        RENDER_MS,
      );
    const drawerClosed = (page) =>
      waitFor(page, "the volunteer drawer to close", () => !document.querySelector("#volunteer-form"), undefined, ARRIVAL_MS);
    // What the drawer holds now: its text, which boxes are ticked, and whether
    // the Other language field is really shown (Playwright's visibility, so a
    // stylesheet that beat `hidden` would be caught).
    const drawerValues = async (page) => ({
      ...(await page.evaluate(() => {
        const form = document.querySelector("#volunteer-form");
        return {
          name: form.querySelector("#volunteer-name").value,
          phone: form.querySelector("#volunteer-phone").value,
          otherLanguage: form.querySelector("#volunteer-other-language-input").value,
          ticked: [...form.querySelectorAll('input[type="checkbox"]:checked')].map((box) => box.id),
        };
      })),
      otherShown: await page.locator("#volunteer-other-language").isVisible(),
    });
    try {
      const engine = await fixture.launch("chrome");
      const admin = await engine.newPage({ viewport: DESKTOP });
      const page = admin.page;
      await guardToast(page);

      // 1. The admin opens the Roster: the workspace's staff are on it, each
      //    with the role the fixture records for their capabilities (rolesFor
      //    in tests/support/database-fixture.mjs, add-volunteer-clearance).
      await loginTestUser({ page, actor: fixture.actor("siteCoordinator"), fixture, heading: OFFICE_BOARD_HEADING });
      assert.equal(await readSignedInAs(page), ROLE_NAMES.siteCoordinator);
      await clickAction(page, "open-volunteers");
      await waitFor(
        page,
        "the Roster to list the staff",
        (name) =>
          [...document.querySelectorAll("tr.volunteer-row .volunteer-name")].some((n) => n.textContent.trim() === name),
        ROLE_NAMES.siteCoordinator,
        ARRIVAL_MS,
      );
      assert.equal((await page.locator("#main h1").innerText()).trim(), "Volunteers");
      for (const [name, role] of [
        [ROLE_NAMES.siteCoordinator, "Admin"],
        [ROLE_NAMES.preparer, "Preparer"],
        [ROLE_NAMES.reviewer, "Reviewer"],
        ["Rowan Price", "Intaker"],
      ]) {
        const row = rowOf(page, name);
        assert.equal(await row.count(), 1, `${name} is not on the Roster once`);
        const text = await row.innerText();
        assert.ok(text.includes(role), `${name} does not show the ${role} role the fixture records: ${text}`);
        assert.doesNotMatch(text, /No roles recorded/, `${name} shows no roles`);
        // The fixture clears every role account (clearStaff: not new, with
        // the certificates its roles need).
        assert.ok(text.includes("Cleared") && !text.includes("Not cleared"), `${name} is not shown cleared: ${text}`);
      }
      const staffCount = (await rowNames(page)).length;

      // 2. Add a volunteer. The Other language field shows only while Other
      //    is ticked. Then a live change redraws the page under the open
      //    drawer, and what was typed and ticked is still there.
      await clickAction(page, "open-add-volunteer");
      await drawerOpen(page, "Add a volunteer");
      assert.equal(await page.locator("#volunteer-other-language").isVisible(), false, "Other language shows before Other is ticked");
      await page.locator("#volunteer-language-other").check();
      await page.locator("#volunteer-other-language").waitFor({ state: "visible", timeout: RENDER_MS });
      await page.locator("#volunteer-language-other").uncheck();
      await page.locator("#volunteer-other-language").waitFor({ state: "hidden", timeout: RENDER_MS });
      await page.locator("#volunteer-name").fill(NAME);
      await page.locator("#volunteer-language-english").check();
      await page.locator("#volunteer-language-other").check();
      await page.locator("#volunteer-other-language-input").fill(OTHER_LANGUAGE);
      await page.locator("#volunteer-role-preparer").check();
      const typed = await drawerValues(page);
      // A `people` change is not one the window redraws for (handleChange
      // re-reads only for cases, workspaces and assistance items), so the
      // change is a no-op update of the workspace row, which every staff
      // window re-reads and redraws for. The redraw is proved, not assumed:
      // the name field is marked, and the wait is for that mark to be gone
      // (a new field). The update is repeated, inside one ARRIVAL_MS bound,
      // in case the realtime channel was not yet joined when it was sent.
      await page.evaluate(() => {
        document.querySelector("#volunteer-name").dataset.beforeRedraw = "1";
      });
      const redrawBy = Date.now() + ARRIVAL_MS;
      let redrawn = false;
      while (!redrawn && Date.now() < redrawBy) {
        await fixture.database.sql(
          "update public.workspaces set default_followup_person_id=default_followup_person_id where id=$1",
          [fixture.database.workspaceId],
        );
        redrawn = await page
          .waitForFunction(() => !document.querySelector("#volunteer-name")?.dataset.beforeRedraw, undefined, {
            timeout: 2_000,
            polling: 100,
          })
          .then(() => true, () => false);
      }
      assert.ok(redrawn, `no live redraw reached the open drawer within ${ARRIVAL_MS}ms`);
      await waitForQuiet(page);
      assert.deepEqual(await drawerValues(page), typed, "the redraw lost what was typed or ticked in the drawer");
      assert.equal(typed.otherShown, true);

      // 3. Finish the form and save: the drawer closes and the row appears.
      await page.locator("#volunteer-email").fill(EMAIL);
      await page.locator("#volunteer-phone").fill(PHONE);
      // Preparer needs VSC, IT&QR and Basic or Advanced (migration 045).
      await page.locator("#volunteer-certificate-vsc").check();
      await page.locator("#volunteer-certificate-itqr").check();
      await page.locator("#volunteer-certificate-basic").check();
      await page.locator('#volunteer-form button[type="submit"]').click({ timeout: CLICK_MS });
      await drawerClosed(page);
      await rowOf(page, NAME).waitFor({ timeout: ARRIVAL_MS });
      const added = await rowOf(page, NAME).innerText();
      for (const fact of [EMAIL, PHONE, "Preparer", "VSC", `English, ${OTHER_LANGUAGE}`])
        assert.ok(added.includes(fact), `the new row does not show ${fact}: ${added}`);
      // Added as a new volunteer (Add ticks New volunteer) with no photo ID
      // check: not cleared, and the row says what it waits for.
      assert.equal(
        (await rowOf(page, NAME).locator("td").nth(4).innerText()).trim(),
        "Not cleared Photo ID check missing, No account yet",
        "the new volunteer's Cleared column",
      );
      assert.equal((await rowNames(page)).length, staffCount + 1);
      const volunteerId = await rowOf(page, NAME).locator('[data-action="open-edit-volunteer"]').getAttribute("data-volunteer-id");
      assert.ok(volunteerId);

      // Text typed for one volunteer and closed without saving goes with the
      // drawer: Add, and that volunteer's Edit again, open clean.
      const avery = rowOf(page, ROLE_NAMES.siteCoordinator).locator('[data-action="open-edit-volunteer"]');
      await waitForQuiet(page);
      await avery.click({ timeout: CLICK_MS });
      await drawerOpen(page, ROLE_NAMES.siteCoordinator);
      await page.locator("#volunteer-name").fill("Leftover Name");
      await page.locator("#volunteer-phone").fill("(215) 555-0199");
      await page.locator("#volunteer-role-greeter").check();
      await page.locator("#volunteer-language-other").check();
      await page.locator("#volunteer-other-language-input").fill("Leftover language");
      await clickAction(page, "close-dialog");
      await drawerClosed(page);
      await clickAction(page, "open-add-volunteer");
      await drawerOpen(page, "Add a volunteer");
      assert.deepEqual(
        await drawerValues(page),
        // New volunteer is ticked on every Add (change add-volunteer-clearance).
        { name: "", phone: "", otherLanguage: "", ticked: ["volunteer-isNew"], otherShown: false },
        "Add opened with text or ticks left from another volunteer's closed drawer",
      );
      await clickAction(page, "close-dialog");
      await drawerClosed(page);
      await waitForQuiet(page);
      await avery.click({ timeout: CLICK_MS });
      await drawerOpen(page, ROLE_NAMES.siteCoordinator);
      assert.deepEqual(
        await drawerValues(page),
        {
          name: ROLE_NAMES.siteCoordinator,
          phone: "",
          otherLanguage: "",
          // The fixture's Admin role and the certificates it needs, and SC as
          // a site coordinator (change add-season-settings, D6); not new, so
          // neither New volunteer nor Photo ID checked (clearStaff).
          ticked: ["volunteer-role-admin", "volunteer-certificate-vsc", "volunteer-certificate-itqr", "volunteer-certificate-sc"],
          otherShown: false,
        },
        "Edit opened again with the text or ticks typed before Cancel",
      );
      await clickAction(page, "close-dialog");
      await drawerClosed(page);

      // 4. Search by part of the phone: only that row, and every keystroke's
      //    redraw keeps the keyboard in the box, with the caret where it was
      //    (a key typed at the start leaves the caret after it, not at the end).
      const search = page.locator("#volunteer-search");
      await waitForQuiet(page);
      await search.click({ timeout: CLICK_MS });
      await page.keyboard.type("55-0177");
      await page.keyboard.press("Home");
      await page.keyboard.type("5");
      await waitFor(
        page,
        "the search to show only the new volunteer",
        (name) => {
          const names = [...document.querySelectorAll("tr.volunteer-row .volunteer-name")].map((n) => n.textContent.trim());
          return names.length === 1 && names[0] === name;
        },
        NAME,
        RENDER_MS,
      );
      assert.deepEqual(
        await page.evaluate(() => {
          const box = document.activeElement;
          return { id: box?.id, value: box?.value, start: box?.selectionStart, end: box?.selectionEnd };
        }),
        { id: "volunteer-search", value: "555-0177", start: 1, end: 1 },
        "the search box lost the keyboard or its caret",
      );
      await waitForText(page, `1 of ${staffCount + 1} volunteers`, RENDER_MS);
      await search.fill("");
      await waitFor(
        page,
        "the cleared search to show everyone",
        (count) => document.querySelectorAll("tr.volunteer-row").length === count,
        staffCount + 1,
        RENDER_MS,
      );
      await page.locator("#volunteer-role-filter").selectOption("reviewer");
      await waitForTextGone(page, NAME, RENDER_MS);
      assert.equal(await rowOf(page, NAME).count(), 0);
      await page.locator("#volunteer-role-filter").selectOption("all");
      await rowOf(page, NAME).waitFor({ timeout: RENDER_MS });

      // 5. Edit the new volunteer's name and save: the table shows it, and
      //    the keyboard is back on that row's Edit button.
      const editButton = `[data-action="open-edit-volunteer"][data-volunteer-id="${volunteerId}"]`;
      await waitForQuiet(page);
      await page.locator(editButton).click({ timeout: CLICK_MS });
      await drawerOpen(page, NAME);
      await page.locator("#volunteer-name").fill(EDITED_NAME);
      await page.locator('#volunteer-form button[type="submit"]').click({ timeout: CLICK_MS });
      await drawerClosed(page);
      await rowOf(page, EDITED_NAME).waitFor({ timeout: ARRIVAL_MS });
      assert.equal(await rowOf(page, NAME).count(), 0, "the old name is still on the Roster");
      await waitFor(
        page,
        "the keyboard to be back on the edited row's Edit button",
        (selector) => document.activeElement?.matches?.(selector) === true,
        editButton,
        RENDER_MS,
      );
      assert.equal(await page.locator(editButton).getAttribute("aria-label"), `Edit ${EDITED_NAME}`);

      // 6. A save whose answer is lost (review of #187): the database runs
      //    the save, but its reply never reaches the window. Save pressed
      //    again sends the same request, the stored receipt answers, and the
      //    drawer closes on one volunteer and one receipt, not a refusal of
      //    the volunteer's own email.
      const LOST_NAME = "Quinn Marlowe";
      const LOST_EMAIL = "quinn.marlowe@example.org";
      const saveReceipts = async () =>
        (
          await fixture.database.sql(
            "select action_id::text as id from public.action_receipts where workspace_id=$1 and operation='SAVE_VOLUNTEER'",
            [fixture.database.workspaceId],
          )
        ).rows.map((row) => row.id);
      const receiptsBefore = new Set(await saveReceipts());
      await waitForQuiet(page);
      await clickAction(page, "open-add-volunteer");
      await drawerOpen(page, "Add a volunteer");
      await page.locator("#volunteer-name").fill(LOST_NAME);
      await page.locator("#volunteer-email").fill(LOST_EMAIL);
      await page.locator("#volunteer-role-greeter").check();
      await page.locator("#volunteer-certificate-vsc").check(); // Greeter needs VSC (045)
      const sentSaves = [];
      let landedStatus = null;
      await page.route("**/rest/v1/rpc/vitally_save_volunteer", async (route) => {
        sentSaves.push(route.request().postDataJSON());
        if (sentSaves.length > 1) return route.continue();
        const landed = await route.fetch(); // the database runs the save…
        landedStatus = landed.status();
        await route.abort("failed"); // …and its answer never arrives
      });
      const consoleBefore = admin.errors.length;
      const submit = page.locator('#volunteer-form button[type="submit"]');
      await submit.click({ timeout: CLICK_MS });
      await waitFor(
        page,
        "the drawer to say the lost save did not go through",
        () => Boolean(document.querySelector("#volunteer-form #drawer-error")),
        undefined,
        ARRIVAL_MS,
      );
      assert.equal(landedStatus, 200, "the first save did not land in the database");
      // The list behind the drawer was read again, and shows what the save did.
      await rowOf(page, LOST_NAME).waitFor({ state: "attached", timeout: ARRIVAL_MS });
      await waitForQuiet(page);
      await submit.click({ timeout: CLICK_MS });
      await drawerClosed(page);
      await page.unroute("**/rest/v1/rpc/vitally_save_volunteer");
      assert.equal(sentSaves.length, 2);
      assert.equal(sentSaves[1].p_action_id, sentSaves[0].p_action_id, "Save again sent a new action");
      assert.equal(await rowOf(page, LOST_NAME).count(), 1, "the volunteer is not on the Roster once");
      assert.equal(
        (
          await fixture.database.sql(
            "select 1 from public.volunteer_profiles where workspace_id=$1 and email=$2",
            [fixture.database.workspaceId, LOST_EMAIL],
          )
        ).rows.length,
        1,
        "one volunteer",
      );
      assert.deepEqual(
        (await saveReceipts()).filter((id) => !receiptsBefore.has(id)),
        [sentSaves[0].p_action_id],
        "one receipt, for that save",
      );
      // The aborted reply is logged by the engine; nothing else may be.
      const lostLines = admin.errors.splice(consoleBefore);
      assert.ok(
        lostLines.every((line) => /Failed to load resource|net::ERR_FAILED|Failed to fetch/i.test(line)),
        `unexplained console errors around the lost save: ${JSON.stringify(lostLines.map(redactAddresses))}`,
      );
      assertConsoleQuiet(admin, { name: "the admin's Roster window" });

      // 7. Somebody without admin is not offered the Roster.
      const preparer = await engine.newPage({ viewport: DESKTOP });
      await guardToast(preparer.page);
      await loginTestUser({ page: preparer.page, actor: fixture.actor("preparer"), fixture, heading: WORK_BOARD_HEADING });
      assert.equal(await readSignedInAs(preparer.page), ROLE_NAMES.preparer);
      assert.equal(await preparer.page.locator('[data-action="open-volunteers"]').count(), 0, "the Preparer is offered the Roster");
      assertConsoleQuiet(preparer, { name: "the Preparer's window" });

      // 8. An uncleared admin (change add-volunteer-clearance): no roles yet,
      //    so they sign in to Finish your setup, with the Volunteers link and
      //    no work. On the Roster they record their own certificates and the
      //    Admin role; Check again then opens the work board.
      await t.test("an uncleared admin records their own Admin role, and Check again opens the work board", async () => {
        const SETUP_HEADING = "Finish your setup for this season";
        const SELF_NAME = "Morgan Hale";
        const self = await fixture.database.staff({
          key: "uncleared_admin",
          name: SELF_NAME,
          capabilities: ["admin", "followup"],
          cleared: false,
          // A workspace admin (a site coordinator or the Admin role) reaches the
          // Roster, but only a site coordinator changes the Admin role
          // (change add-season-settings).
          siteCoordinator: true,
        });
        // Where the keyboard is, by what the element is (never its text).
        const focusNow = (p) =>
          p.evaluate(() => {
            const active = document.activeElement;
            if (!active || active === document.body) return "body";
            return [
              active.tagName.toLowerCase(),
              active.id && `#${active.id}`,
              active.dataset?.action && `[data-action=${active.dataset.action}]`,
            ]
              .filter(Boolean)
              .join("");
          });
        const focus = {};
        const cleared = (p) => p.locator("td").nth(4);
        const win = await engine.newPage({ viewport: DESKTOP });
        const p = win.page;
        await guardToast(p);
        await loginTestUser({
          page: p,
          actor: { key: "uncleared_admin", email: self.email, userId: self.userId },
          fixture,
          heading: SETUP_HEADING,
        });
        focus.signedInToSetup = await focusNow(p);
        await waitForText(p, "Upload your signed Form 13615.");
        // A site coordinator also needs the SC certificate (change add-season-settings, D6).
        await waitForText(p, "Site coordinators need the SC certificate.");
        await waitForText(p, `Ask ${ROLE_NAMES.siteCoordinator}, your site coordinator.`);
        assert.equal(await p.getByRole("heading", { name: OFFICE_BOARD_HEADING, exact: true }).count(), 0, "an uncleared admin sees the board");
        assert.equal(await p.locator('[data-action="open-cases"]').count(), 0, "an uncleared admin is offered All cases");
        assert.equal((await p.locator('.sidebar-nav [data-action="open-board"]').innerText()).trim(), "Finish your setup");
        // Check again while nothing has changed: still the setup screen.
        await clickAction(p, "check-clearance");
        await waitForQuiet(p);
        await p.getByRole("heading", { name: SETUP_HEADING, exact: true }).waitFor({ timeout: RENDER_MS });
        assert.equal(await p.getByRole("heading", { name: OFFICE_BOARD_HEADING, exact: true }).count(), 0);

        // Their own row: not cleared, waiting for the Form 13615 (no roles)
        // and, as a site coordinator, the SC certificate.
        await clickAction(p, "open-volunteers");
        await rowOf(p, SELF_NAME).waitFor({ timeout: ARRIVAL_MS });
        assert.equal((await cleared(rowOf(p, SELF_NAME)).innerText()).trim(), "Not cleared Form 13615 missing, SC certificate missing");
        await pressControl(p, rowOf(p, SELF_NAME).locator('[data-action="open-edit-volunteer"]'), {
          selector: '[data-action="open-edit-volunteer"]',
          what: "their own Edit button",
        });
        await drawerOpen(p, SELF_NAME);
        await p.locator("#volunteer-certificate-vsc").check();
        await p.locator("#volunteer-certificate-itqr").check();
        await p.locator("#volunteer-role-admin").check();
        // Unticking a certificate a ticked role needs unticks the role.
        await p.locator("#volunteer-certificate-itqr").uncheck();
        await waitFor(
          p,
          "Admin to be unticked with IT&QR",
          () => document.querySelector("#volunteer-role-admin")?.checked === false,
          undefined,
          RENDER_MS,
        );
        // ...and says so in the drawer's polite status line (#192).
        await waitFor(
          p,
          "the unticked Admin to be announced",
          (text) => document.querySelector('#volunteer-role-notice[role="status"]')?.textContent === text,
          "Admin was unticked: it needs IT&QR.",
          RENDER_MS,
        );
        await p.locator("#volunteer-certificate-itqr").check();
        // Ticking it back unticks nothing: the sentence no longer holds, so it goes.
        await waitFor(
          p,
          "the role notice to be emptied",
          () => document.querySelector("#volunteer-role-notice")?.textContent === "",
          undefined,
          RENDER_MS,
        );
        await p.locator("#volunteer-role-admin").check();
        await p.locator("#volunteer-certificate-sc").check();
        await p.locator('#volunteer-form button[type="submit"]').click({ timeout: CLICK_MS });
        await drawerClosed(p);
        await waitFor(
          p,
          "their own row to show Cleared",
          (name) =>
            [...document.querySelectorAll("tr.volunteer-row")].some(
              (row) =>
                row.querySelector(".volunteer-name")?.textContent.trim() === name &&
                row.querySelectorAll("td")[4]?.textContent.trim() === "Cleared",
            ),
          SELF_NAME,
          ARRIVAL_MS,
        );

        // Saving their own row asked for the clearance again (#191): the setup
        // hold is gone without Check again, and the sidebar leads to the board.
        await waitFor(
          p,
          "the sidebar to stop offering Finish your setup",
          () => {
            const link = document.querySelector('.sidebar-nav [data-action="open-board"]');
            return Boolean(link) && link.textContent.trim() !== "Finish your setup";
          },
          undefined,
          ARRIVAL_MS,
        );
        await clickAction(p, "open-board");
        await p.getByRole("heading", { name: OFFICE_BOARD_HEADING, exact: true }).waitFor({ timeout: ARRIVAL_MS });
        focus.selfClearedToBoard = await focusNow(p);
        assert.equal(await p.getByRole("heading", { name: SETUP_HEADING, exact: true }).count(), 0);

        // Add opens with New volunteer ticked, and Photo ID checked not.
        await clickAction(p, "open-volunteers");
        await rowOf(p, SELF_NAME).waitFor({ timeout: ARRIVAL_MS });
        await clickAction(p, "open-add-volunteer");
        await drawerOpen(p, "Add a volunteer");
        assert.equal(await p.getByLabel("New volunteer", { exact: true }).isChecked(), true, "Add does not tick New volunteer");
        assert.equal(await p.getByLabel("Photo ID checked", { exact: true }).isChecked(), false);
        await clickAction(p, "close-dialog");
        await drawerClosed(p);
        t.diagnostic(`clearance-focus ${JSON.stringify(focus)}`);
        assertConsoleQuiet(win, { name: "the uncleared admin's window" });
      });
    } finally {
      await fixture.close();
    }
  },
);

// Returning volunteers and the Roster's CSV (change
// add-returning-volunteers-and-roster-csv) have their own test, outside the
// story and its time limit, like the Roster's: it adds no phase to either
// order. Chrome only, on a fixture of its own. A past-only volunteer is
// written with SQL into this fixture's workspace before the Roster is read;
// the Site Coordinator is refused her email typed by hand, picks her from
// the search instead and saves, then exports the Preparers shown. Fictional
// people and example.org addresses only.
test(
  "An admin re-adds a returning volunteer and exports the Roster",
  { timeout: 300_000 },
  async () => {
    const fixture = await createBrowserFixture();
    const NAME = "Nadia Kerr";
    const EMAIL = "nadia.kerr@example.org";
    const PHONE = "(215) 555-0142";
    const HEADER = "Name,Email,Phone,Roles,Certificates,Languages,Account,Cleared";
    const rowOf = (page, name) =>
      page.locator("tr.volunteer-row").filter({
        has: page.locator(".volunteer-name", { hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&")}$`) }),
      });
    const rowNames = (page) =>
      page.evaluate(() => [...document.querySelectorAll("tr.volunteer-row .volunteer-name")].map((n) => n.textContent.trim()));
    const drawerOpen = (page) =>
      waitFor(
        page,
        "the Add a volunteer drawer",
        () =>
          Boolean(document.querySelector("#volunteer-form")) &&
          (document.querySelector(".modal")?.innerText ?? "").includes("Add a volunteer"),
        undefined,
        RENDER_MS,
      );
    const drawerClosed = (page) =>
      waitFor(page, "the volunteer drawer to close", () => !document.querySelector("#volunteer-form"), undefined, ARRIVAL_MS);
    // One CSV line's cells (toCsv quotes a cell holding a quote, comma or
    // line break, and doubles its quotes).
    const csvCells = (line) => {
      const cells = [];
      let cell = "";
      let quoted = false;
      for (let i = 0; i < line.length; i += 1) {
        const ch = line[i];
        if (quoted) {
          if (ch === '"' && line[i + 1] === '"') {
            cell += '"';
            i += 1;
          } else if (ch === '"') quoted = false;
          else cell += ch;
        } else if (ch === '"') quoted = true;
        else if (ch === ",") {
          cells.push(cell);
          cell = "";
        } else cell += ch;
      }
      cells.push(cell);
      return cells;
    };
    try {
      // 0. Nadia volunteered last season only: a person, her profile, last
      //    season's entry as Preparer and the certificates that role needs
      //    (migration 045). One statement, so the entry exists when its
      //    certificates' keys are checked, and the deferred role check runs
      //    once all three certificates are in.
      const { rows: seeded } = await fixture.database.sql(
        `with w as (select current_season - 1 as season from public.workspaces where id=$1),
              p as (insert into public.people (workspace_id, person_key, name, capabilities)
                    values ($1, 'returning_nadia', $2, '{}') returning id),
              v as (insert into public.volunteer_profiles (workspace_id, person_id, email, phone, works, languages, usual_days)
                    select $1, p.id, $3, $4, 'on_site', '{english}', '{tue,thu}' from p),
              r as (insert into public.roster_entries (workspace_id, person_id, season, roles, is_new)
                    select $1, p.id, w.season, '{preparer}', false from p, w returning person_id, season)
         insert into public.certificates (workspace_id, person_id, season, certificate, status, confirmed_at)
         select $1, r.person_id, r.season, c.certificate, 'confirmed', now()
           from r, unnest(array['vsc','itqr','basic']) as c(certificate)
         returning person_id::text as id`,
        [fixture.database.workspaceId, NAME, EMAIL, PHONE],
      );
      assert.equal(seeded.length, 3, "Nadia's past season was not written");
      const nadiaId = seeded[0].id;

      const engine = await fixture.launch("chrome");
      const adminWin = await engine.newPage({ viewport: DESKTOP });
      const page = adminWin.page;
      await guardToast(page);
      await loginTestUser({ page, actor: fixture.actor("siteCoordinator"), fixture, heading: OFFICE_BOARD_HEADING });
      assert.equal(await readSignedInAs(page), ROLE_NAMES.siteCoordinator);
      await clickAction(page, "open-volunteers");
      await waitFor(
        page,
        "the Roster to list the staff",
        (name) =>
          [...document.querySelectorAll("tr.volunteer-row .volunteer-name")].some((n) => n.textContent.trim() === name),
        ROLE_NAMES.siteCoordinator,
        ARRIVAL_MS,
      );
      assert.equal(await rowOf(page, NAME).count(), 0, "a past-only volunteer is on this season's Roster");
      // At the evidence widths the sidebar is an overlay over the page: it is
      // closed now, by its own toggle, so the picker's screenshot shows the
      // drawer (as the story's shootWithoutSidebar does).
      await waitForQuiet(page);
      await page.locator('[data-action="toggle-sidebar"]').click({ timeout: CLICK_MS });
      await waitFor(
        page,
        "the sidebar to be closed",
        () => document.querySelector('[data-action="toggle-sidebar"]')?.getAttribute("aria-expanded") === "false",
        undefined,
        RENDER_MS,
      );

      // 1. Her email typed straight into Add is refused: she is picked, not
      //    added again.
      await clickAction(page, "open-add-volunteer");
      await drawerOpen(page);
      await page.locator("#returning-search").waitFor({ timeout: RENDER_MS });
      await page.locator("#volunteer-name").fill(NAME);
      await page.locator("#volunteer-email").fill(EMAIL);
      await page.locator('#volunteer-form button[type="submit"]').click({ timeout: CLICK_MS });
      await waitFor(
        page,
        "the earlier-volunteer refusal",
        (text) => (document.querySelector("#volunteer-form-error")?.textContent ?? "").includes(text),
        "That email belongs to an earlier volunteer. Pick them above.",
        RENDER_MS,
      );
      assert.equal(await rowOf(page, NAME).count(), 0, "the refused save added her");

      // 2. Search "ker": she is offered, from last season (no Earlier
      //    volunteer tag). The picker is shot at both evidence widths here,
      //    while she is still an earlier volunteer (once saved she is not
      //    offered), with no sideways scroll at the narrow one.
      await waitForQuiet(page);
      await page.locator("#returning-search").click({ timeout: CLICK_MS });
      await page.keyboard.type("ker");
      const pick = page.locator(`[data-action="pick-returning-volunteer"][data-id="${nadiaId}"]`);
      await pick.waitFor({ timeout: RENDER_MS });
      assert.equal(await page.locator('[data-action="pick-returning-volunteer"]').count(), 1, "the search offers more than Nadia");
      const offered = await pick.innerText();
      assert.ok(offered.includes(NAME) && offered.includes(EMAIL), `the candidate does not show her name and email: ${offered}`);
      assert.equal(await pick.locator(".remote-badge").count(), 0, "last season's volunteer is tagged Earlier volunteer");
      await waitForQuiet(page);
      await page.evaluate(() => window.scrollTo(0, 0));
      const shot = await capture(page, SHOTS, "roster-returning-picker");
      assert.equal(
        shot.overflow.scrollWidth,
        shot.overflow.clientWidth,
        `roster-returning-picker: the page scrolls sideways at ${MOBILE_WIDTH}px`,
      );

      // 3. Pick her: the form is hers, her email can't be changed, her usual
      //    days are ticked and New volunteer is not.
      await clickAction(page, "pick-returning-volunteer", { attributes: `[data-id="${nadiaId}"]` });
      await page.locator('[data-action="unpick-returning-volunteer"]').waitFor({ timeout: RENDER_MS });
      const filled = await page.evaluate(() => {
        const form = document.querySelector("#volunteer-form");
        return {
          name: form.querySelector("#volunteer-name").value,
          email: form.querySelector("#volunteer-email").value,
          readOnly: form.querySelector("#volunteer-email").readOnly,
          tue: form.querySelector("#volunteer-usualDays-tue").checked,
          thu: form.querySelector("#volunteer-usualDays-thu").checked,
          isNew: form.querySelector("#volunteer-isNew").checked,
          formError: Boolean(document.querySelector("#volunteer-form-error")),
        };
      });
      assert.deepEqual(
        filled,
        { name: NAME, email: EMAIL, readOnly: true, tue: true, thu: true, isNew: false, formError: false },
        "the picked volunteer's drawer",
      );

      // 4. Save: she is on this season's Roster with no roles yet, and the
      //    database has her current entry, not new, with her usual days.
      await waitForQuiet(page);
      await page.locator('#volunteer-form button[type="submit"]').click({ timeout: CLICK_MS });
      await drawerClosed(page);
      await rowOf(page, NAME).waitFor({ timeout: ARRIVAL_MS });
      const added = await rowOf(page, NAME).innerText();
      assert.ok(added.includes("No roles recorded"), `her row does not show No roles recorded: ${added}`);
      const { rows: current } = await fixture.database.sql(
        `select r.is_new, v.usual_days
           from public.roster_entries r
           join public.workspaces w on w.id=r.workspace_id and r.season=w.current_season
           join public.volunteer_profiles v on v.workspace_id=r.workspace_id and v.person_id=r.person_id
          where r.workspace_id=$1 and r.person_id=$2`,
        [fixture.database.workspaceId, nadiaId],
      );
      assert.deepEqual(current, [{ is_new: false, usual_days: ["tue", "thu"] }], "her current entry");

      // 5. Role Preparer, then Export CSV: the file is the Preparers shown.
      await page.locator("#volunteer-role-filter").selectOption("preparer");
      await waitFor(
        page,
        "the Roster to show only Preparers",
        (name) =>
          ![...document.querySelectorAll("tr.volunteer-row .volunteer-name")].some((n) => n.textContent.trim() === name),
        NAME,
        RENDER_MS,
      );
      await waitForQuiet(page);
      const shown = await rowNames(page);
      assert.ok(shown.includes(ROLE_NAMES.preparer), `the Preparer is not shown: ${JSON.stringify(shown)}`);
      const downloaded = page.waitForEvent("download", { timeout: ARRIVAL_MS });
      await clickAction(page, "export-roster-csv");
      const download = await downloaded;
      assert.match(download.suggestedFilename(), /^roster-\d{4}-\d{4}-\d{2}-\d{2}\.csv$/);
      const bytes = await readFile(await download.path());
      assert.deepEqual([...bytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], "the file does not start with the UTF-8 BOM");
      const lines = bytes.subarray(3).toString("utf8").split("\r\n");
      assert.equal(lines.pop(), "", "the file does not end its last line with CR LF");
      assert.equal(lines[0], HEADER);
      const rows = lines.slice(1).map(csvCells);
      assert.ok(rows.every((cells) => cells.length === 8), "a row does not have the eight columns");
      assert.deepEqual(
        rows.map((cells) => cells[0]),
        shown,
        "the file's rows are not exactly the Preparers shown",
      );
      assert.ok(rows.every((cells) => cells[3].split("; ").includes("Preparer")), "a row in the file is not a Preparer");
      assertConsoleQuiet(adminWin, { name: "the Site Coordinator's Roster window" });
    } finally {
      await fixture.close();
    }
  },
);

// Season settings (change add-season-settings) have their own test, outside
// the story and its time limit, like the Roster's: it adds no phase to either
// order. Chrome only, on a fixture of its own (its SIDN is its own, so nothing
// is restored). The Site Coordinator saves a fictional certificate link and
// changes the SIDN; the Preparer, who is not an admin, is not offered the
// screen. Fictional values only.
test(
  "A site coordinator changes Season settings",
  { timeout: 300_000 },
  async () => {
    const fixture = await createBrowserFixture();
    const CERTIFICATE_LINK = "https://example.org/certificates";
    const SIDN = "S00000001";
    const alertMark = (page) => page.evaluate(() => (window.__vitallyAlerts ?? []).length);
    const toastSince = (page, text, mark) =>
      waitFor(
        page,
        `the toast ${JSON.stringify(text)}`,
        ([wanted, from]) =>
          (window.__vitallyAlerts ?? []).slice(from).some((line) => line.startsWith("toast: ") && line.includes(wanted)),
        [text, mark],
        ARRIVAL_MS,
      );
    try {
      const engine = await fixture.launch("chrome");
      const adminWin = await engine.newPage({ viewport: DESKTOP });
      const admin = adminWin.page;
      await guardToast(admin);
      await loginTestUser({ page: admin, actor: fixture.actor("siteCoordinator"), fixture, heading: OFFICE_BOARD_HEADING });
      assert.equal(await readSignedInAs(admin), ROLE_NAMES.siteCoordinator);
      await watchAlerts(admin);

      // 1. Open Season settings: a site coordinator gets the inputs.
      await clickAction(admin, "open-season-settings");
      await admin.getByRole("heading", { name: "Season settings", exact: true }).waitFor({ timeout: ARRIVAL_MS });
      const link = admin.getByLabel("Certificate and photo ID upload link", { exact: true });
      await link.waitFor({ timeout: ARRIVAL_MS });
      await waitForQuiet(admin);

      // 2. Save the certificate link.
      await link.fill(CERTIFICATE_LINK);
      let mark = await alertMark(admin);
      await pressControl(admin, admin.locator('#season-settings-form button[type="submit"]'), {
        selector: "button",
        what: "Save",
      });
      await toastSince(admin, "Season settings saved", mark);
      await waitForQuiet(admin);
      assert.equal(await admin.getByLabel("Certificate and photo ID upload link", { exact: true }).inputValue(), CERTIFICATE_LINK);
      const { rows: stored } = await fixture.database.sql(
        "select certificate_upload_url from public.season_settings where workspace_id=$1",
        [fixture.database.workspaceId],
      );
      assert.deepEqual(stored.map((row) => row.certificate_upload_url), [CERTIFICATE_LINK], "the stored certificate link");

      // 3. Change the SIDN: the row says it is set, never the number.
      await clickAction(admin, "open-change-sidn");
      await waitFor(
        admin,
        "the Change the SIDN dialog",
        () => Boolean(document.querySelector("#sidn-form")) && (document.querySelector(".modal")?.innerText ?? "").includes("Change the SIDN"),
        undefined,
        RENDER_MS,
      );
      await admin.getByLabel("SIDN", { exact: true }).fill(SIDN);
      mark = await alertMark(admin);
      await pressControl(admin, admin.locator('#sidn-form button[type="submit"]'), { selector: "button", what: "Save" });
      await toastSince(admin, "SIDN updated", mark);
      await waitFor(admin, "the dialog to close", () => !document.querySelector("#sidn-form"), undefined, ARRIVAL_MS);
      await waitFor(
        admin,
        "the SIDN row to say Set · updated",
        () => (document.querySelector("#sidn-status")?.textContent ?? "").startsWith("Set · updated "),
        undefined,
        ARRIVAL_MS,
      );
      assert.equal(
        (await admin.locator("#app").innerText()).includes(SIDN),
        false,
        "the screen shows the SIDN",
      );

      // 4. A screenshot at both evidence widths, with no sideways scroll.
      if (await admin.locator("#toast.visible").count()) await clearToast(admin);
      await waitFor(admin, "the toast to close", () => !document.querySelector("#toast.visible"), undefined, ARRIVAL_MS);
      // At the evidence widths the sidebar is an overlay over the page: it is
      // closed by its own toggle for the shot, as the story's
      // shootWithoutSidebar does.
      await waitForQuiet(admin);
      await admin.locator('[data-action="toggle-sidebar"]').click({ timeout: CLICK_MS });
      await waitFor(
        admin,
        "the sidebar to be closed",
        () => document.querySelector('[data-action="toggle-sidebar"]')?.getAttribute("aria-expanded") === "false",
        undefined,
        RENDER_MS,
      );
      await waitForQuiet(admin);
      await admin.evaluate(() => window.scrollTo(0, 0));
      const shot = await capture(admin, SHOTS, "season-settings");
      assert.equal(
        shot.overflow.scrollWidth,
        shot.overflow.clientWidth,
        `season-settings: the page scrolls sideways at ${DESKTOP.width}px`,
      );
      assertConsoleQuiet(adminWin, { name: "the Site Coordinator's Season settings window" });

      // 5. Somebody without admin is not offered Season settings.
      const preparer = await engine.newPage({ viewport: DESKTOP });
      await guardToast(preparer.page);
      await loginTestUser({ page: preparer.page, actor: fixture.actor("preparer"), fixture, heading: WORK_BOARD_HEADING });
      assert.equal(await readSignedInAs(preparer.page), ROLE_NAMES.preparer);
      assert.equal(
        await preparer.page.locator('[data-action="open-season-settings"]').count(),
        0,
        "the Preparer is offered Season settings",
      );
      assertConsoleQuiet(preparer, { name: "the Preparer's window" });
    } finally {
      await fixture.close();
    }
  },
);

// Season export (change add-season-export): its own test, like Season
// settings, Chrome only, on a fixture of its own with one submitted fictional
// case. The Site Coordinator cancels, then exports; the ZIP is read back; a
// second admin who is not a site coordinator sees the Last export line but is
// not offered the export. Fictional values only.
test(
  "A site coordinator exports the season",
  { timeout: 300_000 },
  async () => {
    const fixture = await createBrowserFixture();
    const NO_EXPORT = "No export yet this season.";
    const alertMark = (page) => page.evaluate(() => (window.__vitallyAlerts ?? []).length);
    const toastSince = (page, text, mark) =>
      waitFor(
        page,
        `the toast ${JSON.stringify(text)}`,
        ([wanted, from]) =>
          (window.__vitallyAlerts ?? []).slice(from).some((line) => line.startsWith("toast: ") && line.includes(wanted)),
        [text, mark],
        ARRIVAL_MS,
      );
    try {
      const { caseId } = await fixture.database.submittedClientCase();
      const { rows: numbered } = await fixture.database.sql("select client_number from public.cases where id=$1", [caseId]);
      const clientNumber = String(numbered[0].client_number);
      const { rows: seasonRows } = await fixture.database.sql("select current_season from public.workspaces where id=$1", [
        fixture.database.workspaceId,
      ]);
      const season = seasonRows[0].current_season;

      const engine = await fixture.launch("chrome");
      const adminWin = await engine.newPage({ viewport: DESKTOP });
      const admin = adminWin.page;
      await guardToast(admin);
      await loginTestUser({ page: admin, actor: fixture.actor("siteCoordinator"), fixture, heading: OFFICE_BOARD_HEADING });
      await watchAlerts(admin);

      // 1. Season settings shows the Season export card with no export yet.
      await clickAction(admin, "open-season-settings");
      await admin.locator("#season-export-title").waitFor({ timeout: ARRIVAL_MS });
      await waitForQuiet(admin);
      assert.equal((await admin.locator("#season-export-last").innerText()).trim(), NO_EXPORT);

      // 2. Cancel: the dialog opens, Cancel closes it, nothing downloads.
      let downloads = 0;
      admin.on("download", () => {
        downloads += 1;
      });
      await clickAction(admin, "open-export-season");
      await admin.locator("#export-season-submit").waitFor({ timeout: ARRIVAL_MS });
      await admin.locator('#export-season-body [data-action="close-dialog"]').click({ timeout: CLICK_MS });
      await waitFor(admin, "the dialog to close", () => !document.querySelector("#export-season-body"), undefined, ARRIVAL_MS);
      await waitForQuiet(admin);
      assert.equal(downloads, 0, "Cancel downloaded a file");
      assert.equal((await admin.locator("#season-export-last").innerText()).trim(), NO_EXPORT);

      // 3. Export: the dialog names the season; Download ZIP downloads it.
      await clickAction(admin, "open-export-season");
      await admin.locator("#export-season-submit").waitFor({ timeout: ARRIVAL_MS });
      assert.match(await admin.locator(".modal").innerText(), new RegExp(`Export the ${season} season`));
      const mark = await alertMark(admin);
      const downloaded = admin.waitForEvent("download", { timeout: ARRIVAL_MS });
      await admin.locator("#export-season-submit").click({ timeout: CLICK_MS });
      const download = await downloaded;
      assert.match(download.suggestedFilename(), /^vitally-\d{4}-export-\d{4}-\d{2}-\d{2}\.zip$/);
      const files = readZip(await readFile(await download.path()));
      assert.deepEqual(
        files.map((file) => file.name),
        ["README.txt", ...EXPORT_FILES],
      );
      const casesBytes = files.find((file) => file.name === "cases.csv").data;
      assert.deepEqual([...casesBytes.subarray(0, 3)], [0xef, 0xbb, 0xbf], "cases.csv does not start with the UTF-8 BOM");
      const caseLines = Buffer.from(casesBytes).subarray(3).toString("utf8").split("\r\n").filter(Boolean);
      assert.equal(caseLines.length, 2, `cases.csv has a header and one case: ${JSON.stringify(caseLines)}`);
      assert.equal(caseLines[1].split(",")[0].replaceAll('"', ""), clientNumber, "the case's client number");

      // 4. The toast and the Last export line.
      await toastSince(admin, "Season exported", mark);
      await waitFor(
        admin,
        "the Last export line",
        () => (document.querySelector("#season-export-last")?.textContent ?? "").startsWith("Last export: Avery Lin · "),
        undefined,
        ARRIVAL_MS,
      );
      const lastLine = (await admin.locator("#season-export-last").innerText()).trim();
      assert.match(lastLine, /^Last export: Avery Lin · \S.*\d:\d{2}\s?[ap]m$/i);
      assertConsoleQuiet(adminWin, { name: "the Site Coordinator's Season export window" });

      // 5. An admin who is not a site coordinator sees the line, not the button.
      const other = await fixture.database.staff({
        key: "export_admin",
        name: "Nadia Brennan",
        capabilities: ["admin", "assist", "followup", "receive_documents"],
      });
      const otherWin = await engine.newPage({ viewport: DESKTOP });
      const otherPage = otherWin.page;
      await guardToast(otherPage);
      await loginTestUser({
        page: otherPage,
        actor: { key: "export_admin", email: other.email, userId: other.userId },
        fixture,
        heading: OFFICE_BOARD_HEADING,
      });
      await clickAction(otherPage, "open-season-settings");
      await otherPage.locator("#season-export-title").waitFor({ timeout: ARRIVAL_MS });
      await waitForQuiet(otherPage);
      assert.equal((await otherPage.locator("#season-export-last").innerText()).trim(), lastLine);
      assert.equal(await otherPage.locator('[data-action="open-export-season"]').count(), 0, "the admin is offered the export");
      assertConsoleQuiet(otherWin, { name: "the second admin's Season export window" });
    } finally {
      await fixture.close();
    }
  },
);

// The volunteer schedule (change add-volunteer-schedule) has its own walk,
// outside the story and its time limit, like Season settings': it adds no
// phase to either order. Chrome only, on a fixture of its own, so the shift it
// adds goes with the fixture and a re-run starts clean. The Site Coordinator
// saves Saturday 10 am to 4 pm in Season settings and opens the Schedule on the
// next Saturday; the Preparer, whose window is open on the same day, sees the
// shift the Site Coordinator adds with "+ Add shift" arrive without a reload
// (no tags, no coverage row). The Site Coordinator drags its end one cell to
// the right with the pointer: the coverage row changes, the drag does not open
// the drawer, and the next press on the shift does. The Preparer opens My profile
// and sees the shift under "Your shifts this week". Fictional people only.
test(
  "A site coordinator schedules a volunteer, and the volunteer sees it",
  { timeout: 300_000 },
  async (t) => {
    const fixture = await createBrowserFixture();
    const alertMark = (page) => page.evaluate(() => (window.__vitallyAlerts ?? []).length);
    const toastSince = (page, text, mark) =>
      waitFor(
        page,
        `the toast ${JSON.stringify(text)}`,
        ([wanted, from]) =>
          (window.__vitallyAlerts ?? []).slice(from).some((line) => line.startsWith("toast: ") && line.includes(wanted)),
        [text, mark],
        ARRIVAL_MS,
      );
    // Days from today (New York) to the next Saturday, 0 when it is one.
    const newYork = new Intl.DateTimeFormat("en-US", { timeZone: "America/New_York", weekday: "short" });
    const WEEKDAY_INDEX = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };
    const daysToSaturday = (6 - WEEKDAY_INDEX[newYork.format(new Date())] + 7) % 7;
    // The walk's day lies in the current New York Monday-to-Sunday week, which
    // is what My profile lists: this week's Saturday, or today on a Sunday (the
    // next Saturday would belong to next week).
    const stepsToDay = daysToSaturday < 6 ? daysToSaturday : 0;
    const ymd = Object.fromEntries(
      new Intl.DateTimeFormat("en-CA", { timeZone: "America/New_York", year: "numeric", month: "2-digit", day: "2-digit" })
        .formatToParts(new Date())
        .map((part) => [part.type, part.value]),
    );
    const dayDate = new Date(Date.UTC(Number(ymd.year), Number(ymd.month) - 1, Number(ymd.day) + stepsToDay, 12));
    const dayName = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "long" }).format(dayDate);
    const dayLine = (hours) =>
      `${new Intl.DateTimeFormat("en-US", { timeZone: "UTC", weekday: "short", month: "short", day: "numeric" })
        .format(dayDate)} · ${hours} · Preparer`;
    const openSaturday = async (page) => {
      await clickAction(page, "open-schedule");
      await page.getByRole("heading", { name: "Schedule", exact: true }).waitFor({ timeout: ARRIVAL_MS });
      await waitFor(page, "the Schedule's day", () => Boolean(document.querySelector("#schedule-day")?.textContent), undefined, ARRIVAL_MS);
      for (let i = 0; i < stepsToDay; i += 1) {
        const before = await page.locator("#schedule-day").innerText();
        await clickAction(page, "schedule-next");
        await waitFor(
          page,
          "the next day",
          (was) => (document.querySelector("#schedule-day")?.textContent ?? "") !== was,
          before,
          ARRIVAL_MS,
        );
      }
      await waitFor(
        page,
        `the day to be a ${dayName}`,
        (name) => (document.querySelector("#schedule-day")?.textContent ?? "").startsWith(name),
        dayName,
        ARRIVAL_MS,
      );
    };
    // The sidebar is an overlay at the evidence widths: closed for the shot.
    const shootDay = async (page, name) => {
      await waitForQuiet(page);
      await page.locator('[data-action="toggle-sidebar"]').click({ timeout: CLICK_MS });
      await waitFor(
        page,
        "the sidebar to be closed",
        () => document.querySelector('[data-action="toggle-sidebar"]')?.getAttribute("aria-expanded") === "false",
        undefined,
        RENDER_MS,
      );
      await waitForQuiet(page);
      await page.evaluate(() => window.scrollTo(0, 0));
      const shot = await capture(page, SHOTS, name);
      assert.equal(shot.overflow.scrollWidth, shot.overflow.clientWidth, `${name}: the page scrolls sideways at ${DESKTOP.width}px`);
      // Open again, for the next step.
      await page.locator('[data-action="toggle-sidebar"]').click({ timeout: CLICK_MS });
      await waitFor(
        page,
        "the sidebar to be open",
        () => document.querySelector('[data-action="toggle-sidebar"]')?.getAttribute("aria-expanded") === "true",
        undefined,
        RENDER_MS,
      );
    };
    const coverageText = (page, hour) => page.locator(`.coverage-cell[data-hour="${hour}"]`).innerText();
    const started = Date.now();
    try {
      const engine = await fixture.launch("chrome");
      const adminWin = await engine.newPage({ viewport: DESKTOP });
      const admin = adminWin.page;
      await guardToast(admin);
      await loginTestUser({ page: admin, actor: fixture.actor("siteCoordinator"), fixture, heading: OFFICE_BOARD_HEADING });
      await watchAlerts(admin);
      const preparerWin = await engine.newPage({ viewport: DESKTOP });
      const preparer = preparerWin.page;
      await guardToast(preparer);
      await loginTestUser({ page: preparer, actor: fixture.actor("preparer"), fixture, heading: WORK_BOARD_HEADING });
      assert.equal(await readSignedInAs(preparer), ROLE_NAMES.preparer);
      await watchAlerts(preparer);

      // 1. This week's Saturday and Sunday, 10 am to 4 pm, in Season settings
      // (the walk's day is one of them, so no save is refused as outside the
      // site hours); the other days as the card has them (the save sends the
      // whole week).
      await clickAction(admin, "open-season-settings");
      await admin.getByRole("heading", { name: "Season settings", exact: true }).waitFor({ timeout: ARRIVAL_MS });
      await admin.locator("#site-day-6-open").waitFor({ timeout: ARRIVAL_MS });
      await waitForQuiet(admin);
      for (const day of [6, 7]) {
        await admin.locator(`#site-day-${day}-open`).check();
        await admin.locator(`#site-day-${day}-from`).selectOption("10");
        await admin.locator(`#site-day-${day}-to`).selectOption("16");
      }
      let mark = await alertMark(admin);
      await pressControl(admin, admin.locator('#site-hours-form button[type="submit"]'), { selector: "button", what: "Save" });
      await toastSince(admin, "Site hours saved", mark);
      await waitForQuiet(admin);
      const { rows: saved } = await fixture.database.sql(
        "select site_hours->'6' as saturday, site_hours->'7' as sunday from public.schedule_settings where workspace_id=$1",
        [fixture.database.workspaceId],
      );
      assert.deepEqual(
        saved.map((row) => [row.saturday, row.sunday]),
        [[{ open: 10, close: 16 }, { open: 10, close: 16 }]],
        "the stored Saturday and Sunday hours",
      );

      // 2. Both windows on the same day's Schedule.
      await openSaturday(admin);
      await openSaturday(preparer);
      assert.equal(await preparer.locator(".schedule-closed").count(), 0, "the Preparer sees Saturday closed");
      assert.equal(await admin.locator(".schedule-grid.can-drag").count(), 1, "the Site Coordinator's grid cannot be dragged");
      assert.equal(await preparer.locator(".schedule-grid.can-drag").count(), 0, "the Preparer's grid can be dragged");

      // 3. Add a Preparer shift for the Preparer, 10 am to 1 pm.
      await pressControl(admin, admin.locator('[data-action="open-add-shift"]'), { selector: "button", what: "+ Add shift" });
      await admin.locator("#shift-form").waitFor({ timeout: ARRIVAL_MS });
      await admin.getByText(ROLE_NAMES.preparer, { exact: true }).click({ timeout: CLICK_MS });
      await admin.locator("#shift-role").selectOption("preparer");
      await admin.locator("#shift-start").selectOption("10");
      await admin.locator("#shift-end").selectOption("13");
      await pressControl(admin, admin.locator('#shift-form [data-action="save-shift"]'), { selector: "button", what: "Save" });
      await waitFor(admin, "the shift drawer to close", () => !document.querySelector("#shift-form"), undefined, ARRIVAL_MS);
      const shiftLabel = (end) => `${ROLE_NAMES.preparer}, Preparer, 10 am to ${end}`;
      const shiftButton = admin.locator(`button.schedule-shift[aria-label="${shiftLabel("1 pm")}"]`);
      await shiftButton.waitFor({ timeout: ARRIVAL_MS });
      await waitForQuiet(admin);
      const hour13Before = await coverageText(admin, 13);
      const hour12Before = await coverageText(admin, 12);
      assert.notEqual(hour12Before, hour13Before, "the shift changes hour 12 but not hour 13");

      // 4. The Preparer's window shows it without a reload: no tags, no
      // coverage row, no gap line.
      await waitFor(
        preparer,
        "the shift to arrive in the Preparer's window",
        () => [...document.querySelectorAll(".schedule-shift")].some((s) => s.textContent.includes("10 am – 1 pm")),
        undefined,
        ARRIVAL_MS,
      );
      assert.equal(
        await preparer.locator(".schedule-coverage, .schedule-gaps, .schedule-tags, button.schedule-shift").count(),
        0,
        "the Preparer sees admin parts",
      );
      await shootDay(preparer, "schedule-day-preparer");

      // 5. Drag the shift's end one cell to the right. The coverage row moves,
      // the drag opens no drawer, and the next press on the shift does.
      // The six Saturday hours fit the desktop window, so the grid is not
      // scrolled: the shift's end and the next cell are both on screen.
      assert.equal(await admin.locator(".schedule-scroll").evaluate((el) => el.scrollLeft), 0, "the Schedule grid is scrolled");
      assert.ok(
        await admin.locator(".schedule-scroll").evaluate((el) => el.scrollWidth <= el.clientWidth),
        "six Saturday hours do not fit the desktop window",
      );
      const edgeBox = await shiftButton.locator('[data-edge="end"]').boundingBox();
      const cellBox = await admin.locator('.schedule-row[data-volunteer-id] .schedule-cell[data-hour="12"]').first().boundingBox();
      const y = edgeBox.y + edgeBox.height / 2;
      const x = edgeBox.x + edgeBox.width / 2;
      await admin.mouse.move(x, y);
      await admin.mouse.down();
      await admin.mouse.move(x + cellBox.width / 2, y, { steps: 4 });
      await admin.mouse.move(x + cellBox.width, y, { steps: 4 });
      await admin.mouse.up();
      const longer = admin.locator(`button.schedule-shift[aria-label="${shiftLabel("2 pm")}"]`);
      await longer.waitFor({ timeout: ARRIVAL_MS });
      await waitForQuiet(admin);
      assert.notEqual(await coverageText(admin, 13), hour13Before, "the coverage row did not change for the 1 pm hour");
      assert.equal(await admin.locator("#shift-form").count(), 0, "the drag opened the drawer");
      // The next press works, so the finished drag left nothing held.
      await longer.click({ position: { x: 30, y: 10 }, timeout: CLICK_MS });
      await admin.locator("#shift-form").waitFor({ timeout: ARRIVAL_MS });
      await clickAction(admin, "close-dialog");
      await waitFor(admin, "the shift drawer to close", () => !document.querySelector("#shift-form"), undefined, ARRIVAL_MS);
      await waitFor(
        preparer,
        "the longer shift in the Preparer's window",
        () => [...document.querySelectorAll(".schedule-shift")].some((s) => s.textContent.includes("10 am – 2 pm")),
        undefined,
        ARRIVAL_MS,
      );
      await shootDay(admin, "schedule-day-admin");

      // 6. The cleared Preparer opens main's My profile from the account row
      // and sees the shift, exactly as written, under "Your shifts this week":
      // the walk's day is inside the current New York week every day.
      await clickAction(preparer, "open-my-profile");
      await preparer.getByRole("heading", { name: "Your shifts this week", exact: true }).waitFor({ timeout: ARRIVAL_MS });
      await waitFor(
        preparer,
        "the shift under Your shifts this week",
        (line) => [...document.querySelectorAll("#my-profile-shifts li")].some((li) => li.textContent.trim() === line),
        dayLine("10 am – 2 pm"),
        ARRIVAL_MS,
      );
      assert.equal(await preparer.locator("#my-profile-shifts li").count(), 1, "the Preparer's shifts this week");

      // 7. Check-ins (change add-volunteer-check-in, design D11). The Preparer
      // checks in from the page header on a 390 px phone, where the sidebar
      // (an overlay at that width) closes by itself.
      await preparer.setViewportSize({ width: MOBILE_WIDTH, height: 844 });
      await waitFor(
        preparer,
        "the sidebar to be closed",
        () => document.querySelector('[data-action="toggle-sidebar"]')?.getAttribute("aria-expanded") === "false",
        undefined,
        RENDER_MS,
      );
      await clickAction(preparer, "check-in");
      await waitFor(
        preparer,
        "Checked in since in the page header",
        () => (document.querySelector(".check-in-control .check-in-since")?.textContent ?? "").startsWith("Checked in since"),
        undefined,
        ARRIVAL_MS,
      );
      await waitForQuiet(preparer);
      const checkOutBox = await preparer.locator("#check-in-button").boundingBox();
      assert.ok(checkOutBox && checkOutBox.height >= 44, `Check out is ${checkOutBox?.height}px high on a phone`);
      assert.ok(
        await preparer.evaluate(() => document.documentElement.scrollWidth <= innerWidth),
        `the check-in control makes the page scroll sideways at ${MOBILE_WIDTH}px`,
      );
      await mkdir(SHOTS, { recursive: true });
      await preparer.evaluate(() => window.scrollTo(0, 0));
      await preparer.screenshot({ path: path.join(SHOTS, `check-in-control-${MOBILE_WIDTH}.png`) });

      // 8. Today's Schedule in the Site Coordinator's window: the Preparer's
      // check-in is a bar. The walk's day is today only on a weekend, and then
      // the Preparer has a shift today, so "Not scheduled" is tagged only on
      // other days.
      const scheduledToday = stepsToDay === 0;
      await clickAction(admin, "open-schedule");
      await admin.getByRole("heading", { name: "Schedule", exact: true }).waitFor({ timeout: ARRIVAL_MS });
      const checkInBar = admin.locator(`button.check-in-bar[aria-label^="${ROLE_NAMES.preparer}, checked in "]`);
      await checkInBar.waitFor({ timeout: ARRIVAL_MS });
      await waitForQuiet(admin);
      const barTags = async () => (await checkInBar.getAttribute("aria-label")) ?? "";
      assert.equal(
        (await barTags()).includes("Not scheduled"),
        !scheduledToday,
        `the check-in bar is ${scheduledToday ? "" : "not "}tagged Not scheduled: ${await barTags()}`,
      );
      assert.ok(!(await barTags()).includes("Corrected"), "a fresh check-in is tagged Corrected");
      // Checked in one 5-minute step earlier, then Save.
      await pressControl(admin, checkInBar, { selector: ".check-in-bar", what: "the Preparer's check-in bar" });
      await admin.locator("#check-in-form").waitFor({ timeout: ARRIVAL_MS });
      const earlier = await admin.locator("#check-in-in").evaluate((select) => select.options[select.selectedIndex - 1]?.value ?? null);
      assert.ok(earlier, "no 5-minute step before the check-in time");
      await admin.locator("#check-in-in").selectOption(earlier);
      await pressControl(admin, admin.locator('#check-in-form [data-action="save-check-in"]'), { selector: "button", what: "Save" });
      await waitFor(admin, "the check-in drawer to close", () => !document.querySelector("#check-in-form"), undefined, ARRIVAL_MS);
      await waitFor(
        admin,
        "the bar to be tagged Corrected",
        (name) =>
          [...document.querySelectorAll("button.check-in-bar")].some((bar) => {
            const label = bar.getAttribute("aria-label") ?? "";
            return label.startsWith(`${name}, checked in `) && label.includes("Corrected");
          }),
        ROLE_NAMES.preparer,
        ARRIVAL_MS,
      );
      await shootDay(admin, "check-in-bars");

      // 9. The Preparer checks out, and the header offers Check in again.
      await clickAction(preparer, "check-out");
      await waitFor(
        preparer,
        "Check in in the page header again",
        () => document.querySelector('.check-in-control [data-action="check-in"]')?.textContent.trim() === "Check in",
        undefined,
        ARRIVAL_MS,
      );
      await preparer.setViewportSize(DESKTOP);

      // 10. The Workload's Hours this week for the Preparer: checked-in time,
      // to one decimal or none.
      await clickAction(admin, "open-volunteers");
      await clickAction(admin, "volunteer-tab", { attributes: '[data-tab="workload"]' });
      await waitFor(
        admin,
        "the Preparer's Hours this week",
        (name) =>
          [...document.querySelectorAll("tr.workload-row")].some(
            (row) =>
              row.querySelector(".workload-name")?.textContent.trim() === name &&
              /^\d+(\.\d)?$/.test(row.querySelector('td[data-col="hours"]')?.textContent.trim() ?? ""),
          ),
        ROLE_NAMES.preparer,
        ARRIVAL_MS,
      );
      assertConsoleQuiet(adminWin, { name: "the Site Coordinator's Schedule window" });
      assertConsoleQuiet(preparerWin, { name: "the Preparer's Schedule window" });
      t.diagnostic(`schedule walk ${((Date.now() - started) / 1000).toFixed(1)} s`);
    } finally {
      await fixture.close();
    }
  },
);

// My profile (change add-my-profile) has its own test, outside the story and
// its time limit, like Season settings': it adds no phase to either order.
// Chrome only, on a fixture of its own (the Preparer is renamed, so nothing
// else may share the workspace). The cleared Preparer edits their details from
// the account row and says a new Form 13615 was sent; the Site Coordinator
// sends it back with the quick pick "Wrong form", and the Preparer's window
// shows why when it regains focus. The Preparer sends it again, and the Site
// Coordinator sends it back once more with a typed note and Enter, which is
// Send back and never the drawer's Save. Fictional people and values only.
test(
  "A volunteer edits My profile and re-sends a Form 13615",
  { timeout: 300_000 },
  async (t) => {
    const fixture = await createBrowserFixture();
    const db = fixture.database;
    const NEW_NAME = "Jordan Vale";
    const NEW_PHONE = "555-0142";
    const TYPED_PHONE = "555-0199";
    const NOTE = "Sign page 2 as well";
    const today = SENT_DAY.format(new Date());
    const returnedLine = (reason) => `Your site coordinator looked at this: ${reason}. Please send it again or ask them.`;
    const marks = [];
    const started = Date.now();
    const step = (name) => marks.push(`${name} ${Date.now() - started}ms`);
    const alertMark = (page) => page.evaluate(() => (window.__vitallyAlerts ?? []).length);
    const toastSince = (page, text, mark) =>
      waitFor(
        page,
        `the toast ${JSON.stringify(text)}`,
        ([wanted, from]) =>
          (window.__vitallyAlerts ?? []).slice(from).some((line) => line.startsWith("toast: ") && line.includes(wanted)),
        [text, mark],
        ARRIVAL_MS,
      );
    const toastsSince = (page, mark) =>
      page.evaluate(
        (from) => (window.__vitallyAlerts ?? []).slice(from).filter((line) => line.startsWith("toast: ")),
        mark,
      );
    const myProfileOpen = (page) =>
      page.getByRole("heading", { name: "My profile", exact: true }).first().waitFor({ timeout: ARRIVAL_MS });
    const sendSection = (page) =>
      page.evaluate(() => {
        const section = document.querySelector("#my-profile-send");
        return {
          reason: section?.querySelector(".setup-reason")?.textContent.trim() ?? null,
          upload: section?.querySelector(".setup-upload")?.textContent.replace(/\s+/g, " ").trim() ?? null,
        };
      });
    const drawerOpen = (page, title) =>
      waitFor(
        page,
        `the volunteer drawer titled ${JSON.stringify(title)}`,
        (wanted) =>
          Boolean(document.querySelector("#volunteer-form")) &&
          (document.querySelector(".modal")?.innerText ?? "").includes(wanted),
        title,
        RENDER_MS,
      );
    // The Form 13615's place in the drawer: its sent line's words (without
    // Mark reviewed), or Last returned.
    const formLine = (page) =>
      page.evaluate(
        () => document.querySelector('.volunteer-sent[data-document="form13615"] > span')?.textContent.replace(/\s+/g, " ").trim() ?? null,
      );
    const waitForFormLine = (page, wanted) =>
      waitFor(
        page,
        `the drawer's Form 13615 line to read ${JSON.stringify(wanted)}`,
        (text) =>
          (document.querySelector('.volunteer-sent[data-document="form13615"] > span')?.textContent.replace(/\s+/g, " ").trim() ?? null) === text,
        wanted,
        ARRIVAL_MS,
      );
    const editButton = `[data-action="open-edit-volunteer"][data-volunteer-id="${db.preparerId}"]`;
    const openDrawer = async (page) => {
      await clickAction(page, "open-volunteers");
      await page.locator(editButton).waitFor({ timeout: ARRIVAL_MS });
      await waitForQuiet(page);
      await page.locator(editButton).click({ timeout: CLICK_MS });
      await drawerOpen(page, NEW_NAME);
      // The drawer takes the keyboard on the next animation frame (render's
      // requestAnimationFrame, onto its first field). Typing before that frame
      // is a race: fill focuses and selects the phone, the frame moves the
      // keyboard to the name, and the typed text lands there instead.
      await waitFor(
        page,
        "the volunteer drawer to take the keyboard",
        () => Boolean(document.activeElement?.closest(".modal")),
        undefined,
        RENDER_MS,
      );
    };
    const storedPhone = async () =>
      (
        await db.sql("select phone from public.volunteer_profiles where workspace_id=$1 and person_id=$2", [
          db.workspaceId,
          db.preparerId,
        ])
      ).rows[0]?.phone ?? null;
    // A window with no realtime for its own profile re-reads on focus: bring
    // it forward and fire focus until the page says what is wanted, as the
    // uploads test does.
    const regainFocusUntil = async (page, what, predicate, arg) => {
      const until = Date.now() + ARRIVAL_MS;
      let seen = false;
      while (!seen && Date.now() < until) {
        await page.bringToFront();
        await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        seen = await page
          .waitForFunction(predicate, arg, { timeout: 3_000, polling: 100 })
          .then(() => true, () => false);
      }
      assert.ok(seen, `${what} did not appear on focus within ${ARRIVAL_MS}ms`);
    };
    try {
      const engine = await fixture.launch("chrome");

      // 1. A cleared Preparer opens My profile from the account row.
      const preparerWin = await engine.newPage({ viewport: DESKTOP });
      const preparer = preparerWin.page;
      await guardToast(preparer);
      await loginTestUser({ page: preparer, actor: fixture.actor("preparer"), fixture, heading: WORK_BOARD_HEADING });
      assert.equal(await readSignedInAs(preparer), ROLE_NAMES.preparer);
      await watchAlerts(preparer);
      assert.equal(
        (await preparer.locator('[data-action="open-my-profile"] > span').first().textContent()).trim(),
        "My profile",
        "the account row's first line",
      );
      await clickAction(preparer, "open-my-profile");
      await myProfileOpen(preparer);
      await preparer.locator("#my-profile-form").waitFor({ timeout: ARRIVAL_MS });
      await waitForQuiet(preparer);
      step("1 opened");

      // 2. The phone, Monday and Saturday, and a new name, saved: the toast,
      //    the account row's name, and the days after a reload.
      await preparer.locator("#my-profile-phone").fill(NEW_PHONE);
      await preparer.locator("#my-profile-usualDays-mon").check();
      await preparer.locator("#my-profile-usualDays-sat").check();
      await preparer.locator("#my-profile-name").fill(NEW_NAME);
      let mark = await alertMark(preparer);
      await pressControl(preparer, preparer.locator('#my-profile-form button[type="submit"]'), {
        selector: "button",
        what: "Save",
      });
      await toastSince(preparer, "Profile saved", mark);
      await waitFor(
        preparer,
        "the account row to name Jordan Vale",
        (name) => document.querySelector('[data-action="open-my-profile"] .account-name')?.textContent.trim() === name,
        NEW_NAME,
        ARRIVAL_MS,
      );
      assert.equal(await readSignedInAs(preparer), NEW_NAME);
      await preparer.reload();
      await myProfileOpen(preparer);
      await preparer.locator("#my-profile-form").waitFor({ timeout: ARRIVAL_MS });
      await watchAlerts(preparer);
      await waitForQuiet(preparer);
      const kept = await preparer.evaluate(() => ({
        days: [...document.querySelectorAll('#my-profile-form [name="usualDays"]:checked')].map((box) => box.value),
        phone: document.querySelector("#my-profile-phone")?.value ?? null,
        name: document.querySelector("#my-profile-name")?.value ?? null,
      }));
      assert.deepEqual(kept, { days: ["mon", "sat"], phone: NEW_PHONE, name: NEW_NAME }, "My profile after a reload");
      step("2 saved");

      // 3. I've uploaded it: the section waits for review, sent today.
      await clickAction(preparer, "mark-upload-sent", { attributes: '[data-document="form13615"]' });
      await waitForText(preparer, `Waiting for review · sent ${today}`);
      assert.deepEqual(
        await sendSection(preparer),
        { reason: null, upload: `Waiting for review · sent ${today}` },
        "the send section after I've uploaded it",
      );
      step("3 sent");

      // 4. The Site Coordinator sends it back with the quick pick Wrong form:
      //    the sent line goes and Last returned takes its place.
      const adminWin = await engine.newPage({ viewport: DESKTOP });
      const admin = adminWin.page;
      await guardToast(admin);
      await loginTestUser({ page: admin, actor: fixture.actor("siteCoordinator"), fixture, heading: OFFICE_BOARD_HEADING });
      await watchAlerts(admin);
      await openDrawer(admin);
      await waitForFormLine(admin, `Form 13615 sent ${today}`);
      await clickAction(admin, "mark-upload-reviewed", { attributes: '[data-document="form13615"]' });
      const row = admin.locator('.volunteer-review[data-document="form13615"]');
      await row.waitFor({ timeout: RENDER_MS });
      assert.equal(
        await row.locator('[data-action="send-back"]').isDisabled(),
        true,
        "Send back is on with nothing picked",
      );
      await row.locator('input[name="review-reason"][value="Wrong form"]').check();
      mark = await alertMark(admin);
      await pressControl(admin, row.locator('[data-action="send-back"]'), {
        selector: '[data-action="send-back"]',
        what: "Send back",
      });
      await toastSince(admin, "Marked reviewed", mark);
      await waitForFormLine(admin, `Last returned: Wrong form · ${today}`);
      assert.equal(await admin.locator(".volunteer-review").count(), 0, "the reason row stayed open");
      step("4 sent back");

      // 5. The Preparer's window regains focus and shows why it came back.
      await regainFocusUntil(
        preparer,
        "the reason line",
        (wanted) => document.querySelector("#my-profile-send .setup-reason")?.textContent.trim() === wanted,
        returnedLine("Wrong form"),
      );
      assert.equal(
        await preparer.locator('[data-action="mark-upload-sent"][data-document="form13615"]').count(),
        1,
        "I've uploaded it is not offered",
      );
      step("5 reason shown");

      // 6. I've uploaded it again: the reason line goes.
      await clickAction(preparer, "mark-upload-sent", { attributes: '[data-document="form13615"]' });
      await waitFor(
        preparer,
        "the reason line to go",
        () => !document.querySelector("#my-profile-send .setup-reason"),
        undefined,
        ARRIVAL_MS,
      );
      await waitForText(preparer, `Waiting for review · sent ${today}`);
      assertConsoleQuiet(preparerWin, { name: "the Preparer's My profile window" });
      step("6 sent again");

      // 7. The Site Coordinator reopens the drawer, types a phone (unsaved),
      //    and sends it back with a typed note and Enter: Send back happens,
      //    the drawer stays open with the typed phone, and nothing is saved.
      await admin.locator(".modal .close-btn").click({ timeout: CLICK_MS });
      await waitFor(admin, "the drawer to close", () => !document.querySelector("#volunteer-form"), undefined, ARRIVAL_MS);
      await clickAction(admin, "open-board");
      await admin.getByRole("heading", { name: OFFICE_BOARD_HEADING, exact: true }).first().waitFor({ timeout: ARRIVAL_MS });
      await openDrawer(admin);
      await waitForFormLine(admin, `Form 13615 sent ${today}`);
      await admin.locator("#volunteer-phone").fill(TYPED_PHONE);
      // The typed phone is in the field before anything else happens, so a
      // later loss is the app's and not a fill that went elsewhere.
      assert.deepEqual(
        await admin.evaluate(() => ({
          phone: document.querySelector("#volunteer-phone")?.value ?? null,
          name: document.querySelector("#volunteer-name")?.value ?? null,
        })),
        { phone: TYPED_PHONE, name: NEW_NAME },
        "the typed phone did not reach the phone field",
      );
      await clickAction(admin, "mark-upload-reviewed", { attributes: '[data-document="form13615"]' });
      await row.waitFor({ timeout: RENDER_MS });
      const note = row.locator('input[name="review-note"]');
      await note.fill(NOTE);
      await waitFor(
        admin,
        "Send back to be on",
        () => document.querySelector('.volunteer-review [data-action="send-back"]')?.disabled === false,
        undefined,
        RENDER_MS,
      );
      await waitForQuiet(admin);
      mark = await alertMark(admin);
      await note.press("Enter");
      await toastSince(admin, "Marked reviewed", mark);
      await waitForFormLine(admin, `Last returned: ${NOTE} · ${today}`);
      await waitForQuiet(admin);
      assert.equal(await admin.locator("#volunteer-form").count(), 1, "Enter in the note closed the drawer");
      assert.equal(await admin.locator("#volunteer-phone").inputValue(), TYPED_PHONE, "Enter in the note dropped the typed phone");
      const toasts = await toastsSince(admin, mark);
      assert.ok(
        toasts.length > 0 && toasts.every((line) => line.includes("Marked reviewed")),
        `the toasts after Enter in the note: ${JSON.stringify(toasts)}`,
      );
      assert.equal(await storedPhone(), NEW_PHONE, "Enter in the note saved the drawer");
      assert.equal(await formLine(admin), `Last returned: ${NOTE} · ${today}`);
      assertConsoleQuiet(adminWin, { name: "the Site Coordinator's Roster window" });
      step("7 sent back by Enter");
    } finally {
      t.diagnostic(`my-profile steps ${JSON.stringify(marks)}`);
      await fixture.close();
    }
  },
);

// Start next season (change add-start-next-season) has its own test, outside
// the story and its time limit, like Season settings': it adds no phase to
// either order. Chrome only, on a fixture of its own (a start is one-way, so
// nothing else may share the workspace). The Preparer has the work board open
// before the start. The Site Coordinator opens Start next season…: the
// confirm waits for the next year typed, and is refused with "1 open case"
// while the fixture's one case is open. The case is closed (a duplicate) and
// the start lands: the starter gets Finish your setup, and the Preparer's
// open window gets "This account has no access" when it regains focus. The starter then records
// their own new-season roster entry (the fixture's setup helper, Ruling R7)
// and their All cases is empty. Fictional people only.
test(
  "A site coordinator starts the next season",
  { timeout: 300_000 },
  async () => {
    const fixture = await createBrowserFixture();
    const db = fixture.database;
    const SETUP_HEADING = "Finish your setup for this season";
    const shoot = async (page, name) => {
      await mkdir(SHOTS, { recursive: true });
      await page.screenshot({ path: path.join(SHOTS, `start-next-season-${name}.png`), fullPage: true });
    };
    const alertMark = (page) => page.evaluate(() => (window.__vitallyAlerts ?? []).length);
    const toastSince = (page, text, mark) =>
      waitFor(
        page,
        `the toast ${JSON.stringify(text)}`,
        ([wanted, from]) =>
          (window.__vitallyAlerts ?? []).slice(from).some((line) => line.startsWith("toast: ") && line.includes(wanted)),
        [text, mark],
        ARRIVAL_MS,
      );
    const seasonNow = async () =>
      Number(
        (await db.sql("select current_season from public.workspaces where id=$1", [db.workspaceId])).rows[0]
          .current_season,
      );
    const submitDisabled = (page) => page.evaluate(() => document.querySelector("#start-season-submit")?.disabled ?? null);
    // A window whose roles changed re-reads its clearance on focus (roles never
    // come through realtime): bring it forward and fire focus until the page
    // says what is wanted, as the uploads test does.
    const regainFocusUntil = async (page, what, predicate, arg) => {
      const until = Date.now() + ARRIVAL_MS;
      let seen = false;
      while (!seen && Date.now() < until) {
        await page.bringToFront();
        await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        seen = await page
          .waitForFunction(predicate, arg, { timeout: 3_000, polling: 100 })
          .then(() => true, () => false);
      }
      assert.ok(seen, `${what} did not appear on focus within ${ARRIVAL_MS}ms`);
    };
    try {
      const season = await seasonNow();
      const next = season + 1;
      // The one open case: a client's, just submitted.
      const { caseId } = await db.submittedClientCase();

      const engine = await fixture.launch("chrome");

      // The Preparer's window is open on the work board before the start.
      const preparerWin = await engine.newPage({ viewport: DESKTOP });
      const preparer = preparerWin.page;
      await guardToast(preparer);
      await loginTestUser({ page: preparer, actor: fixture.actor("preparer"), fixture, heading: WORK_BOARD_HEADING });
      assert.equal(await readSignedInAs(preparer), ROLE_NAMES.preparer);

      const adminWin = await engine.newPage({ viewport: DESKTOP });
      const admin = adminWin.page;
      await guardToast(admin);
      await loginTestUser({ page: admin, actor: fixture.actor("siteCoordinator"), fixture, heading: OFFICE_BOARD_HEADING });
      assert.equal(await readSignedInAs(admin), ROLE_NAMES.siteCoordinator);
      await watchAlerts(admin);

      // 1. Season settings, Start next season…: the confirm stays disabled
      //    until the next year is typed.
      await clickAction(admin, "open-season-settings");
      await admin.getByRole("heading", { name: "Next season", exact: true }).waitFor({ timeout: ARRIVAL_MS });
      await waitForQuiet(admin);
      await clickAction(admin, "open-start-season");
      await waitFor(
        admin,
        `the Start the ${next} season dialog`,
        (title) => Boolean(document.querySelector("#start-season-form")) && (document.querySelector(".modal")?.innerText ?? "").includes(title),
        `Start the ${next} season`,
        RENDER_MS,
      );
      const year = admin.getByLabel(`Type ${next} to confirm`, { exact: true });
      await year.waitFor({ timeout: RENDER_MS });
      assert.equal(await submitDisabled(admin), true, "the confirm is enabled with nothing typed");
      await year.fill(String(season));
      assert.equal(await submitDisabled(admin), true, "the confirm is enabled for this season's year");
      await year.fill(String(next));
      await waitFor(admin, "the confirm to be enabled", () => document.querySelector("#start-season-submit")?.disabled === false, undefined, RENDER_MS);
      await shoot(admin, "1-dialog");

      // 2. With the case open, the start is refused: "1 open case" under
      //    "Finish these first:", the dialog stays open and the season stays.
      await pressControl(admin, admin.locator("#start-season-submit"), {
        selector: "#start-season-submit",
        what: "Start the season",
      });
      await waitFor(
        admin,
        "the refusal's lines",
        () => Boolean(document.querySelector("#start-season-refusal li")),
        undefined,
        ARRIVAL_MS,
      );
      const refusal = await admin.evaluate(() => {
        const box = document.querySelector("#start-season-refusal");
        return {
          lead: box?.querySelector("p")?.textContent.trim() ?? null,
          lines: [...(box?.querySelectorAll("li") ?? [])].map((li) => li.textContent.trim()),
        };
      });
      assert.deepEqual(refusal, { lead: "Finish these first:", lines: ["1 open case"] }, "the refusal");
      assert.equal(await admin.locator("#start-season-form").count(), 1, "the refusal closed the dialog");
      assert.equal(await seasonNow(), season, "a refused start moved the season");
      await shoot(admin, "2-refused");

      // 3. The case is closed (a duplicate), and the start is confirmed again.
      await db.act(db.siteCoordinator, caseId, "CLOSE_CASE", { reason: "duplicate", confirmed: true });
      await waitForQuiet(admin);
      if ((await year.inputValue()) !== String(next)) await year.fill(String(next));
      await waitFor(admin, "the confirm to be enabled", () => document.querySelector("#start-season-submit")?.disabled === false, undefined, RENDER_MS);
      const mark = await alertMark(admin);
      await pressControl(admin, admin.locator("#start-season-submit"), {
        selector: "#start-season-submit",
        what: "Start the season",
      });
      await toastSince(admin, `The ${next} season has started`, mark);

      // 4. The starter has no roles in the new season: Finish your setup, with
      //    the Roster and Season settings still in the sidebar.
      await admin.getByRole("heading", { name: SETUP_HEADING, exact: true }).first().waitFor({ timeout: ARRIVAL_MS });
      assert.equal(await seasonNow(), next, "the season did not move");
      assert.equal(await admin.locator("#start-season-form").count(), 0, "the dialog stayed open");
      assert.ok(await admin.locator('[data-action="open-season-settings"]').count(), "Season settings left the sidebar");
      assert.ok(await admin.locator('[data-action="open-volunteers"]').count(), "the Roster left the sidebar");
      await waitForQuiet(admin);
      await shoot(admin, "3-setup");

      // 5. The Preparer's window, opened before the start, shows "This account
      //    has no access" the next time it wakes, without a reload (Ruling R9:
      //    a deactivated member gets no realtime, so a wake event re-reads).
      //    Recorded here and asserted at the end, so the steps after it still
      //    run if it does not.
      const noAccess = await regainFocusUntil(
        preparer,
        `the text ${JSON.stringify(NO_ACCESS_HEADING)}`,
        (needle) => (document.querySelector("#app")?.innerText ?? "").includes(needle),
        NO_ACCESS_HEADING,
      ).then(
        () => null,
        (error) => error,
      );
      await shoot(preparer, "4-preparer");

      // 6. The starter records their own new-season roster entry (Admin, with
      //    VSC, IT&QR and SC, not new: the fixture's setup helper, Ruling R7),
      //    regains focus, and All cases has nothing this season: the
      //    closed case is last season's.
      await db.clearStaff(db.siteCoordinatorId, ["admin", "followup"], db.workspaceId, { siteCoordinator: true });
      await regainFocusUntil(
        admin,
        "All cases in the sidebar",
        () => Boolean(document.querySelector('[data-action="open-cases"]')),
        undefined,
      );
      assert.equal(await admin.getByRole("heading", { name: SETUP_HEADING, exact: true }).count(), 0);
      await clickAction(admin, "open-cases");
      await waitForText(admin, "No cases yet this season.");
      await waitForQuiet(admin);
      await shoot(admin, "5-case-pool");
      assertConsoleQuiet(adminWin, { name: "the Site Coordinator's window", allow: REFUSAL_LINES });

      if (noAccess) throw noAccess;
      // Its released channel's close is not a lost connection.
      assert.equal(await preparer.locator(".connection-notice").count(), 0, "the no-access window says the connection is lost");
      assert.deepEqual(preparerWin.pageErrors, [], "the Preparer's window threw in the page");
    } finally {
      await fixture.close();
    }
  },
);

// Clearance uploads (change add-clearance-uploads) have their own test, outside
// the story and its time limit, like the Roster's: it adds no phase to either
// order. Chrome only, on a fixture of its own. Two uncleared volunteers say
// they sent their Form 13615 and their photo ID; the Site Coordinator sees the
// count on Volunteers, filters the Roster, reviews them (by saving the
// certificates and role, and by Mark reviewed with a reason), a window with no
// realtime channel re-reads on focus, and Sasha's Check again shows why the
// photo ID came back (change add-my-profile). Fictional people and example.org
// only.
test(
  "A volunteer says their uploads were sent, and an admin reviews them",
  { timeout: 300_000 },
  async () => {
    const fixture = await createBrowserFixture();
    const SETUP_HEADING = "Finish your setup for this season";
    const LINK = "https://example.org/certificates";
    const ROBIN = "Robin Vale";
    const SASHA = "Sasha Kerr";
    const NEW_PHONE = "(215) 555-0142";
    const alertMark = (page) => page.evaluate(() => (window.__vitallyAlerts ?? []).length);
    const toastSince = (page, text, mark) =>
      waitFor(
        page,
        `the toast ${JSON.stringify(text)}`,
        ([wanted, from]) =>
          (window.__vitallyAlerts ?? []).slice(from).some((line) => line.startsWith("toast: ") && line.includes(wanted)),
        [text, mark],
        ARRIVAL_MS,
      );
    const rowOf = (page, name) =>
      page.locator("tr.volunteer-row").filter({
        has: page.locator(".volunteer-name", { hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&")}$`) }),
      });
    const rowNames = (page) =>
      page.evaluate(() => [...document.querySelectorAll("tr.volunteer-row .volunteer-name")].map((n) => n.textContent.trim()));
    // The drawer takes the keyboard on the next animation frame (render's
    // requestAnimationFrame, onto its first field, the name). Typing into the
    // phone before that frame is a race: fill focuses and selects the phone,
    // the frame moves the keyboard to the name, and the typed text never
    // reaches the phone (#254). So this waits for the keyboard too, as the
    // My profile test's openDrawer does.
    const drawerOpen = async (page, title) => {
      await waitFor(
        page,
        `the volunteer drawer titled ${JSON.stringify(title)}`,
        (wanted) =>
          Boolean(document.querySelector("#volunteer-form")) &&
          (document.querySelector(".modal")?.innerText ?? "").includes(wanted),
        title,
        RENDER_MS,
      );
      await waitFor(
        page,
        "the volunteer drawer to take the keyboard",
        () => Boolean(document.activeElement?.closest(".modal")),
        undefined,
        RENDER_MS,
      );
    };
    const drawerClosed = (page) =>
      waitFor(page, "the volunteer drawer to close", () => !document.querySelector("#volunteer-form"), undefined, ARRIVAL_MS);
    const volunteersLabel = (page) =>
      page.locator('.sidebar-nav [data-action="open-volunteers"]').first().getAttribute("aria-label");
    // A window with no realtime channel re-reads on focus: bring it forward,
    // fire focus until the page says what is wanted, as the posted-updates test does.
    const regainFocusUntil = async (page, what, predicate, arg) => {
      const until = Date.now() + ARRIVAL_MS;
      let seen = false;
      while (!seen && Date.now() < until) {
        await page.bringToFront();
        await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        seen = await page
          .waitForFunction(predicate, arg, { timeout: 3_000, polling: 100 })
          .then(() => true, () => false);
      }
      assert.ok(seen, `${what} did not appear on focus within ${ARRIVAL_MS}ms`);
    };
    const setLink = (url) =>
      fixture.database.sql(
        "insert into public.season_settings(workspace_id,certificate_upload_url) values($1,$2) on conflict(workspace_id) do update set certificate_upload_url=excluded.certificate_upload_url",
        [fixture.database.workspaceId, url],
      );
    try {
      await setLink(LINK);
      const robin = await fixture.database.staff({ key: "uploads_volunteer", name: ROBIN, capabilities: [], cleared: false });
      const sasha = await fixture.database.staff({ key: "uploads_new_volunteer", name: SASHA, capabilities: [], cleared: false });
      // Sasha is new, with no photo ID check; Robin is not new.
      await fixture.database.sql(
        `update public.roster_entries r set is_new=(r.person_id=$2)
          from public.workspaces w
          where w.id=r.workspace_id and r.season=w.current_season and r.workspace_id=$1 and r.person_id in ($2,$3)`,
        [fixture.database.workspaceId, sasha.personId, robin.personId],
      );
      await fixture.database.sql(
        `update public.roster_entries r set photo_id_checked_at=null
          from public.workspaces w
          where w.id=r.workspace_id and r.season=w.current_season and r.workspace_id=$1 and r.person_id=$2`,
        [fixture.database.workspaceId, sasha.personId],
      );

      const engine = await fixture.launch("chrome");

      // 1. Robin signs in to Finish your setup: the Form 13615 item links to the
      //    certificate page, and I've uploaded it turns into the waiting line.
      const robinWin = await engine.newPage({ viewport: DESKTOP });
      const robinPage = robinWin.page;
      await guardToast(robinPage);
      await loginTestUser({
        page: robinPage,
        actor: { key: "uploads_volunteer", email: robin.email, userId: robin.userId },
        fixture,
        heading: SETUP_HEADING,
      });
      await waitForText(robinPage, "Upload your signed Form 13615.");
      const upload = robinPage.locator("#main .setup-upload a");
      await upload.first().waitFor({ timeout: RENDER_MS });
      assert.equal(await upload.first().getAttribute("href"), LINK, "the Upload link");
      assert.equal(await upload.first().getAttribute("target"), "_blank", "the Upload link's target");
      await clickAction(robinPage, "mark-upload-sent", { attributes: '[data-document="form13615"]' });
      await waitForText(robinPage, "Waiting for review · sent");
      assert.equal(await robinPage.locator('[data-action="mark-upload-sent"]').count(), 0, "I've uploaded it stays after it was sent");

      // 2. The Site Coordinator sees one upload to review, and Show filters to Robin.
      const adminWin = await engine.newPage({ viewport: DESKTOP });
      const admin = adminWin.page;
      await guardToast(admin);
      await loginTestUser({ page: admin, actor: fixture.actor("siteCoordinator"), fixture, heading: OFFICE_BOARD_HEADING });
      await watchAlerts(admin);
      await waitFor(
        admin,
        "Volunteers to name the one upload",
        () =>
          document.querySelector('.sidebar-nav [data-action="open-volunteers"]')?.getAttribute("aria-label") ===
          "Volunteers, 1 upload to review",
        undefined,
        ARRIVAL_MS,
      );
      await clickAction(admin, "open-volunteers");
      await rowOf(admin, ROBIN).waitFor({ timeout: ARRIVAL_MS });
      await admin.locator("#volunteer-show-filter").selectOption("uploads");
      await waitFor(
        admin,
        "the Roster to list only Robin",
        (name) => {
          const names = [...document.querySelectorAll("tr.volunteer-row .volunteer-name")].map((n) => n.textContent.trim());
          return names.length === 1 && names[0] === name;
        },
        ROBIN,
        RENDER_MS,
      );
      assert.ok((await rowOf(admin, ROBIN).innerText()).includes("Form 13615 to review"), "Robin's row names the form");

      // 3. Edit Robin: the drawer says the form was sent. Ticking the
      //    certificates and the role and saving clears the sent date, so the row
      //    leaves the filter and Volunteers loses its count.
      const editButton = (id) => `[data-action="open-edit-volunteer"][data-volunteer-id="${id}"]`;
      await waitForQuiet(admin);
      await admin.locator(editButton(robin.personId)).click({ timeout: CLICK_MS });
      await drawerOpen(admin, ROBIN);
      await waitForText(admin, "Form 13615 sent");
      await admin.locator("#volunteer-certificate-vsc").check();
      await admin.locator("#volunteer-certificate-itqr").check();
      await admin.locator("#volunteer-role-intaker").check();
      await admin.locator('#volunteer-form button[type="submit"]').click({ timeout: CLICK_MS });
      await drawerClosed(admin);
      await waitFor(
        admin,
        "Robin to leave Uploads to review",
        () => document.querySelectorAll("tr.volunteer-row").length === 0,
        undefined,
        ARRIVAL_MS,
      );
      await waitFor(
        admin,
        "Volunteers to lose its count",
        () => {
          const link = document.querySelector('.sidebar-nav [data-action="open-volunteers"]');
          return Boolean(link) && !link.hasAttribute("aria-label") && link.textContent.trim() === "Volunteers";
        },
        undefined,
        ARRIVAL_MS,
      );

      // 4. Robin's window regains focus, and the office opens (an Intaker works
      //    in the office, #104).
      await regainFocusUntil(
        robinPage,
        "the office queue",
        (heading) => [...document.querySelectorAll("h1, h2")].some((h) => h.textContent.trim() === heading),
        OFFICE_BOARD_HEADING,
      );
      await robinPage.getByRole("heading", { name: OFFICE_BOARD_HEADING, exact: true }).first().waitFor({ timeout: RENDER_MS });
      assert.equal(await robinPage.getByRole("heading", { name: SETUP_HEADING, exact: true }).count(), 0);
      assertConsoleQuiet(robinWin, { name: "Robin's window" });

      // 5. Sasha, who is new, says the photo ID was sent. The Site Coordinator's
      //    window re-reads on focus and counts it. In Sasha's drawer a typed phone
      //    survives Send back, and Save then lands with no conflict.
      const sashaWin = await engine.newPage({ viewport: DESKTOP });
      const sashaPage = sashaWin.page;
      await guardToast(sashaPage);
      await loginTestUser({
        page: sashaPage,
        actor: { key: "uploads_new_volunteer", email: sasha.email, userId: sasha.userId },
        fixture,
        heading: SETUP_HEADING,
      });
      await waitForText(sashaPage, "Upload your signed Form 13615.");
      await clickAction(sashaPage, "mark-upload-sent", { attributes: '[data-document="photoId"]' });
      await waitFor(
        sashaPage,
        "the photo ID item to wait for review",
        () => !document.querySelector('[data-action="mark-upload-sent"][data-document="photoId"]'),
        undefined,
        ARRIVAL_MS,
      );
      await waitForText(sashaPage, "Waiting for review · sent");
      assertConsoleQuiet(sashaWin, { name: "Sasha's window" });

      await regainFocusUntil(
        admin,
        "Volunteers naming one upload",
        () =>
          document.querySelector('.sidebar-nav [data-action="open-volunteers"]')?.getAttribute("aria-label") ===
          "Volunteers, 1 upload to review",
        undefined,
      );
      // Focus re-reads the count but not the Roster list, which only
      // open-volunteers reads (app.mjs): so the Roster is reopened, on Everyone.
      await admin.locator("#volunteer-show-filter").selectOption("all");
      await clickAction(admin, "open-board");
      await admin.getByRole("heading", { name: OFFICE_BOARD_HEADING, exact: true }).first().waitFor({ timeout: ARRIVAL_MS });
      await clickAction(admin, "open-volunteers");
      await rowOf(admin, SASHA).waitFor({ timeout: ARRIVAL_MS });
      await waitForQuiet(admin);
      await admin.locator(editButton(sasha.personId)).click({ timeout: CLICK_MS });
      await drawerOpen(admin, SASHA);
      const photoLine = admin.locator('.volunteer-sent[data-document="photoId"]');
      await photoLine.waitFor({ timeout: RENDER_MS });
      assert.ok((await photoLine.innerText()).includes("Photo ID sent"), "the drawer's photo ID line");
      assert.equal(await admin.locator('.volunteer-sent[data-document="form13615"]').count(), 0, "a Form 13615 line for Sasha");
      await admin.locator("#volunteer-phone").fill(NEW_PHONE);
      // Mark reviewed opens the reason row (change add-my-profile): the quick
      // pick "Can't read it", then Send back.
      await pressControl(admin, photoLine.locator('[data-action="mark-upload-reviewed"]'), {
        selector: '[data-action="mark-upload-reviewed"]',
        what: "Mark reviewed",
      });
      const reasonRow = admin.locator('.volunteer-review[data-document="photoId"]');
      await reasonRow.waitFor({ timeout: RENDER_MS });
      await reasonRow.locator(`input[name="review-reason"][value="Can't read it"]`).check();
      const mark = await alertMark(admin);
      await pressControl(admin, reasonRow.locator('[data-action="send-back"]'), {
        selector: '[data-action="send-back"]',
        what: "Send back",
      });
      await toastSince(admin, "Marked reviewed", mark);
      // The sent line goes, and Last returned takes the photo ID's place.
      await waitFor(
        admin,
        "the Photo ID sent line to become Last returned",
        (wanted) =>
          !document.querySelector('.volunteer-sent[data-document="photoId"] [data-action="mark-upload-reviewed"]') &&
          (document.querySelector('.volunteer-sent[data-document="photoId"] > span')?.textContent.trim() ?? null) === wanted,
        `Last returned: Can't read it · ${SENT_DAY.format(new Date())}`,
        ARRIVAL_MS,
      );
      assert.equal(await admin.locator("#volunteer-phone").inputValue(), NEW_PHONE, "Send back dropped the typed phone");
      await admin.locator('#volunteer-form button[type="submit"]').click({ timeout: CLICK_MS });
      await drawerClosed(admin);
      // A CONFLICT keeps the drawer open (app.mjs), so the drawer closing and the
      // row showing the new phone prove the save landed with no conflict.
      await waitFor(
        admin,
        "Sasha's row to show the new phone",
        ([name, phone]) =>
          [...document.querySelectorAll("tr.volunteer-row")].some(
            (row) =>
              row.querySelector(".volunteer-name")?.textContent.trim() === name &&
              (row.querySelector(".volunteer-contact")?.textContent ?? "").includes(phone),
          ),
        [SASHA, NEW_PHONE],
        ARRIVAL_MS,
      );
      // Nothing is left to review.
      await admin.locator("#volunteer-show-filter").selectOption("uploads");
      await waitFor(
        admin,
        "nobody to match Uploads to review",
        () => document.querySelectorAll("tr.volunteer-row").length === 0,
        undefined,
        RENDER_MS,
      );
      assert.deepEqual(await rowNames(admin), [], "somebody still matches Uploads to review");
      assert.ok((await admin.locator("#app").innerText()).includes("Nobody matches."), "Nobody matches is not shown");
      await waitFor(
        admin,
        "Volunteers to lose its count",
        () => !document.querySelector('.sidebar-nav [data-action="open-volunteers"]')?.hasAttribute("aria-label"),
        undefined,
        ARRIVAL_MS,
      );
      assert.equal(await volunteersLabel(admin), null);
      assertConsoleQuiet(adminWin, { name: "the Site Coordinator's uploads window" });

      // 6. Sasha presses Check again: the photo ID item says why it came back.
      await sashaPage.bringToFront();
      await clickAction(sashaPage, "check-clearance");
      await waitFor(
        sashaPage,
        "the photo ID's reason line",
        (wanted) => [...document.querySelectorAll("#main .setup-reason")].some((line) => line.textContent.trim() === wanted),
        "Your site coordinator looked at this: Can't read it. Please send it again or ask them.",
        ARRIVAL_MS,
      );
      assert.equal(
        await sashaPage.locator('[data-action="mark-upload-sent"][data-document="photoId"]').count(),
        1,
        "I've uploaded it is not offered for the returned photo ID",
      );
      assertConsoleQuiet(sashaWin, { name: "Sasha's window after Check again" });
    } finally {
      await setLink(null).catch(() => {});
      await fixture.close();
    }
  },
);

// Posted updates (change add-posted-updates) have their own test, outside the
// story and its time limit, like the Roster's: it adds no phase to either
// order. Chrome only, on a fixture of its own. Three windows: the Site
// Coordinator (the admin) posts; the Preparer (cleared) reads and confirms in
// the Notifications panel, which follows the admin's posts live; a volunteer
// with a current-season roster entry and no roles yet (not cleared) reads on
// Finish your setup, which has no realtime channel and re-reads on focus.
// Fictional people and content only.
test(
  "An admin posts an update and volunteers read and confirm it",
  { timeout: 300_000 },
  async (t) => {
    const fixture = await createBrowserFixture();
    const SETUP_HEADING = "Finish your setup for this season";
    const IRS_TITLE = "Sign this year's Volunteer Standards of Conduct";
    const IRS_MESSAGE =
      "Before your first shift this season, finish certification and sign this year's Volunteer Standards of Conduct " +
      "(Form 13615). The office has summarized what changed. Bring questions to Saturday's preseason training.";
    const IRS_LINK = "https://www.irs.gov/individuals/irs-tax-volunteers";
    const REVIEWER_TITLE = "Reviewer huddle moves to 9:30 on Saturday";
    const REVIEWER_MESSAGE = "Reviewers meet in the back room at 9:30, before the first clients arrive.";
    const ALL_TITLE = "Bring your signed Form 13615 to Saturday's training";
    const ALL_MESSAGE = "The front desk collects signed forms before training starts at 10 AM.";
    const NEW_NAME = "Jordan Vale";
    // Keep at the top until a week from today, in New York.
    const today = nowInput().slice(0, 10);
    const keepUntil = new Date(Date.parse(`${today}T12:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);
    const shortDay = /^[A-Z][a-z]{2} \d{1,2}$/;
    const marks = [];
    const started = Date.now();
    const step = (name) => marks.push(`${name} ${Date.now() - started}ms`);

    // The bell's state: its accessible name when it has a badge, "none" when
    // it has neither the name nor the badge.
    const bell = (page) =>
      page.evaluate(() => {
        const button = document.querySelector('[data-action="open-notifications"]');
        if (!button) return "missing";
        const label = button.getAttribute("aria-label");
        const badge = button.querySelector(".nav-badge");
        if (!label && !badge) return "none";
        return label && badge ? label : `inconsistent: ${label} / ${badge?.textContent}`;
      });
    const waitForBell = (page, wanted, what) =>
      waitFor(
        page,
        `${what}: the bell to read ${JSON.stringify(wanted)}`,
        (want) => {
          const button = document.querySelector('[data-action="open-notifications"]');
          if (!button) return false;
          const label = button.getAttribute("aria-label");
          const badge = button.querySelector(".nav-badge");
          return want === "none" ? !label && !badge : label === want && Boolean(badge);
        },
        wanted,
        ARRIVAL_MS,
      );
    const alertMark = (page) => page.evaluate(() => (window.__vitallyAlerts ?? []).length);
    const toastSince = (page, text, mark) =>
      waitFor(
        page,
        `the toast ${JSON.stringify(text)}`,
        ([wanted, from]) =>
          (window.__vitallyAlerts ?? []).slice(from).some((line) => line.startsWith("toast: ") && line.includes(wanted)),
        [text, mark],
        ARRIVAL_MS,
      );
    const feedTitles = (page) =>
      page.evaluate(() =>
        [...document.querySelectorAll(".modal article.feed-item h3.feed-title")].map((node) => node.textContent.trim()),
      );
    const panelOpen = (page) =>
      waitFor(
        page,
        "the Notifications panel to open",
        () => (document.querySelector("section.modal.office-drawer #modal-title")?.textContent ?? "").trim() === "Notifications",
        undefined,
        RENDER_MS,
      );
    const closePanel = async (page) => {
      await clickAction(page, "close-dialog");
      await waitFor(
        page,
        "the Notifications panel to close",
        () => !document.querySelector("section.modal.office-drawer"),
        undefined,
        RENDER_MS,
      );
    };
    const rowOf = (page, title) => page.locator("tr.update-row").filter({ hasText: title });
    const press = (page, locator, what) => pressControl(page, locator, { selector: "button", what });
    // The read the panel's open sent has landed for this person.
    const readLanded = async (personId, title) => {
      const by = Date.now() + ARRIVAL_MS;
      for (;;) {
        const { rows } = await fixture.database.sql(
          `select r.read_at from public.update_reads r join public.posted_updates u on u.id=r.update_id
            where u.workspace_id=$1 and u.title=$2 and r.person_id=$3`,
          [fixture.database.workspaceId, title, personId],
        );
        if (rows[0]?.read_at) return;
        if (Date.now() > by) throw new Error(`the panel's read of ${JSON.stringify(title)} never landed`);
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
    };
    // A screenshot at both evidence widths, with no sideways scroll at the
    // narrow one (the story's shoot, without its order tag).
    const shots = [];
    const shoot = async (page, name) => {
      if (await page.locator("#toast.visible").count()) await clearToast(page);
      await waitFor(page, "the toast to close", () => !document.querySelector("#toast.visible"), undefined, ARRIVAL_MS);
      await waitForQuiet(page);
      const shot = await capture(page, SHOTS, name);
      shots.push(...shot.files);
      assert.equal(
        shot.overflow.scrollWidth,
        shot.overflow.clientWidth,
        `${name}: the page scrolls sideways at ${MOBILE_WIDTH}px`,
      );
    };
    // Fill and post the form, then wait for the toast and the new row.
    const postUpdate = async (page, { kind, title, message, link = "", roles = null, keep = "", confirm = false }) => {
      await page.locator(`#update-kind-${kind}`).check();
      await page.locator("#update-title").fill(title);
      await page.locator("#update-message").fill(message);
      if (kind === "irs_policy") await page.locator("#update-irs-link").fill(link);
      if (roles) {
        await page.locator("#update-audience-roles").check();
        await page.locator("#update-roles").waitFor({ state: "visible", timeout: RENDER_MS });
        for (const role of roles) await page.locator(`#update-role-${role}`).check();
      } else await page.locator("#update-audience-everyone").check();
      if (keep) await page.locator("#update-keep").fill(keep);
      if (confirm) await page.locator("#update-ask-confirm").check();
      await waitFor(
        page,
        "the preview to show the title",
        (wanted) => (document.querySelector("#update-preview .feed-title")?.textContent ?? "").trim() === wanted,
        title,
        RENDER_MS,
      );
      const mark = await alertMark(page);
      await press(page, page.locator('#update-form button[name="intent"][value="post"]'), "Post update");
      await toastSince(page, "Update posted.", mark);
      await rowOf(page, title).waitFor({ timeout: ARRIVAL_MS });
    };

    try {
      // The volunteer not yet cleared: added to this season's roster by the
      // fixture with no roles (cleared: false skips clearStaff).
      const fresh = await fixture.database.staff({
        key: "uncleared_volunteer",
        name: NEW_NAME,
        capabilities: ["prepare"],
        cleared: false,
      });
      const { rows: entry } = await fixture.database.sql(
        `select r.roles from public.roster_entries r join public.workspaces w on w.id=r.workspace_id and r.season=w.current_season
          where r.workspace_id=$1 and r.person_id=$2`,
        [fixture.database.workspaceId, fresh.personId],
      );
      assert.deepEqual(entry.map((row) => row.roles), [[]], "the new volunteer has no current-season entry without roles");

      const engine = await fixture.launch("chrome");
      const adminWin = await engine.newPage({ viewport: DESKTOP });
      const admin = adminWin.page;
      await guardToast(admin);
      await loginTestUser({ page: admin, actor: fixture.actor("siteCoordinator"), fixture, heading: OFFICE_BOARD_HEADING });
      await watchAlerts(admin);
      const preparerWin = await engine.newPage({ viewport: DESKTOP });
      const preparer = preparerWin.page;
      await guardToast(preparer);
      await loginTestUser({ page: preparer, actor: fixture.actor("preparer"), fixture, heading: WORK_BOARD_HEADING });
      assert.equal(await bell(preparer), "none", "the Preparer has notifications before anything was posted");
      // The Preparer's realtime channel is joined before anything is posted.
      await warmUpLiveRedraw(t, preparer, fixture, "posted-updates preparer");
      step("signed in");

      // 1. The admin posts the IRS update to all volunteers, kept at the top
      //    for a week and asking them to confirm.
      await clickAction(admin, "open-post-update");
      await admin.getByRole("heading", { name: "Post an update", exact: true }).waitFor({ timeout: RENDER_MS });
      await waitForText(admin, "No updates yet. Posted updates and drafts appear here.");
      assert.equal((await admin.locator("#update-form-title").innerText()).trim(), "New update");
      await postUpdate(admin, {
        kind: "irs_policy",
        title: IRS_TITLE,
        message: IRS_MESSAGE,
        link: IRS_LINK,
        keep: keepUntil,
        confirm: true,
      });
      const irsRow = await rowOf(admin, IRS_TITLE).textContent();
      for (const fact of ["IRS policy", "All volunteers"])
        assert.ok(irsRow.includes(fact), `the posted row does not show ${fact}: ${irsRow}`);
      const { rows: stored } = await fixture.database.sql(
        "select keep_top_until::text as keep, ask_confirm, irs_link from public.posted_updates where workspace_id=$1 and title=$2",
        [fixture.database.workspaceId, IRS_TITLE],
      );
      assert.deepEqual(stored, [{ keep: keepUntil, ask_confirm: true, irs_link: IRS_LINK }]);
      step("1 posted");

      // 2. The Preparer's bell lights without a reload.
      await waitForBell(preparer, "Notifications, 1 unread", "the IRS update arriving live");
      step("2 badge live");

      // 3. The panel shows it with I've read this. Opening it reads it, but
      //    it asks for confirmation, so the bell stays lit after closing.
      await clickAction(preparer, "open-notifications");
      await panelOpen(preparer);
      await waitFor(
        preparer,
        "the IRS update in the panel",
        (wanted) =>
          [...document.querySelectorAll(".modal article.feed-item h3.feed-title")].some((n) => n.textContent.trim() === wanted),
        IRS_TITLE,
        ARRIVAL_MS,
      );
      const confirmButton = preparer.locator('.modal button[data-action="confirm-update"]');
      assert.equal((await confirmButton.textContent()).trim(), "I've read this");
      assert.equal(await confirmButton.getAttribute("aria-label"), `I've read “${IRS_TITLE}”`);
      assert.equal(await preparer.locator(".modal a.feed-link").getAttribute("href"), IRS_LINK);
      assert.equal(await preparer.locator(".modal .feed-pinned").count(), 1, "the update kept at the top is not shown pinned");
      await readLanded(fixture.database.preparerId, IRS_TITLE);
      await waitForQuiet(preparer);
      await closePanel(preparer);
      assert.equal(await bell(preparer), "Notifications, 1 unread", "the bell went out before the update was confirmed");
      step("3 read, still waiting");

      // 4. I've read this: Confirmed <date>, and the bell goes out.
      await clickAction(preparer, "open-notifications");
      await panelOpen(preparer);
      await press(preparer, preparer.locator('.modal button[data-action="confirm-update"]'), "I've read this");
      await waitFor(
        preparer,
        "Confirmed with today's date",
        () =>
          /^Confirmed [A-Z][a-z]{2} \d{1,2}$/.test((document.querySelector(".modal p.feed-confirmed")?.textContent ?? "").trim()),
        undefined,
        ARRIVAL_MS,
      );
      await waitForBell(preparer, "none", "the confirmed update");
      await closePanel(preparer);
      step("4 confirmed");

      // 5. The admin's table, read again by opening the screen, counts the
      //    read and the confirmation; the confirmed count lists who.
      await clickAction(admin, "open-post-update");
      await waitFor(
        admin,
        "the table to count one read and one confirmation",
        (wanted) => {
          const row = [...document.querySelectorAll("tr.update-row")].find((r) => r.textContent.includes(wanted));
          const names = [...(row?.querySelectorAll('[data-action="open-update-people"]') ?? [])].map((b) =>
            b.getAttribute("aria-label"),
          );
          return names.length === 2 && /^1 of \d+ read$/.test(names[0]) && /^1 of \d+ confirmed$/.test(names[1]);
        },
        IRS_TITLE,
        ARRIVAL_MS,
      );
      const counts = rowOf(admin, IRS_TITLE).locator('[data-action="open-update-people"]');
      const audience = Number((await counts.nth(1).getAttribute("aria-label")).match(/^1 of (\d+) confirmed$/)[1]);
      assert.ok(audience >= 4, `the audience of all volunteers is only ${audience}`);
      assert.equal(await counts.nth(0).getAttribute("aria-label"), `1 of ${audience} read`);
      assert.equal((await counts.nth(0).textContent()).trim(), `1/${audience}`);
      assert.equal((await counts.nth(1).textContent()).trim(), `1/${audience}`);
      // At the evidence widths the sidebar is an overlay over the page: it is
      // closed by its own toggle for the shot and opened again after, as the
      // story's shootWithoutSidebar does.
      const setSidebar = async (open) => {
        await waitForQuiet(admin);
        await admin.locator('[data-action="toggle-sidebar"]').click({ timeout: CLICK_MS });
        await waitFor(
          admin,
          `the sidebar to be ${open ? "open" : "closed"}`,
          (wanted) => document.querySelector('[data-action="toggle-sidebar"]')?.getAttribute("aria-expanded") === wanted,
          String(open),
          RENDER_MS,
        );
      };
      await setSidebar(false);
      await admin.evaluate(() => window.scrollTo(0, 0));
      await shoot(admin, "posted-updates-admin");
      await setSidebar(true);
      await press(admin, counts.nth(1), "the confirmed count");
      await waitFor(
        admin,
        "the who-has-read dialog",
        (wanted) => (document.querySelector("#modal-title")?.textContent ?? "").trim() === `Who has read “${wanted}”`,
        IRS_TITLE,
        RENDER_MS,
      );
      const people = await admin.evaluate(() =>
        [...document.querySelectorAll(".modal table.update-people tbody tr")].map((tr) =>
          [...tr.children].map((cell) => cell.textContent.trim()),
        ),
      );
      assert.equal(people.length, audience, `the dialog lists ${people.length} people, not the audience of ${audience}`);
      const taylor = people.find(([name]) => name === ROLE_NAMES.preparer);
      assert.ok(taylor, `the Preparer is not listed: ${JSON.stringify(people)}`);
      assert.match(taylor[1], shortDay, "the Preparer's read date");
      assert.match(taylor[2], shortDay, "the Preparer's confirmed date");
      for (const [name, read, confirmed] of people.filter(([name]) => name !== ROLE_NAMES.preparer))
        assert.deepEqual([read, confirmed], ["Not yet", "Not yet"], `${name} is counted as having read`);
      await clickAction(admin, "close-dialog");
      await waitFor(admin, "the who dialog to close", () => !document.querySelector("table.update-people"), undefined, RENDER_MS);
      step("5 counted");

      // 6. Edited with Ask everyone to read it again: the Preparer's bell
      //    lights again, live.
      await press(admin, rowOf(admin, IRS_TITLE).locator('[data-action="edit-update"]'), "Edit");
      await waitFor(
        admin,
        "the form to edit the update",
        () => (document.querySelector("#update-form-title")?.textContent ?? "").trim() === "Edit update",
        undefined,
        RENDER_MS,
      );
      assert.equal(await admin.locator("#update-title").inputValue(), IRS_TITLE);
      await admin.locator("#update-ask-again").check();
      const editMark = await alertMark(admin);
      await press(admin, admin.locator('#update-form button[name="intent"][value="post"]'), "Save changes");
      await toastSince(admin, "Changes saved.", editMark);
      await waitForBell(preparer, "Notifications, 1 unread", "the update asked to be read again");
      step("6 read again");

      // 7. An office notice to Reviewers only: the Preparer's freshly read
      //    feed has the IRS update and not the notice.
      await postUpdate(admin, { kind: "office_notice", title: REVIEWER_TITLE, message: REVIEWER_MESSAGE, roles: ["reviewer"] });
      const reviewerRow = await rowOf(admin, REVIEWER_TITLE).textContent();
      for (const fact of ["Office", "Reviewers", "Not asked"])
        assert.ok(reviewerRow.includes(fact), `the Reviewers notice's row does not show ${fact}: ${reviewerRow}`);
      await clickAction(preparer, "open-notifications");
      await panelOpen(preparer);
      // Opening marks the IRS update read again and reads the feed after.
      await readLanded(fixture.database.preparerId, IRS_TITLE);
      await waitForQuiet(preparer);
      assert.deepEqual(await feedTitles(preparer), [IRS_TITLE], "the Preparer's feed");
      assert.equal(await preparer.locator(".modal .feed-edited").count(), 1, "the edited update does not say Edited");
      await shoot(preparer, "posted-updates-panel");
      step("7 roles");

      // 8. The admin unpublishes the IRS update. With the Preparer's panel
      //    still open, it goes from it without a reload. The confirmation
      //    says that people may have read it, and points to Edit.
      await press(admin, rowOf(admin, IRS_TITLE).locator('[data-action="open-unpublish-update"]'), "Unpublish");
      await waitForText(admin, `Unpublish “${IRS_TITLE}”?`, RENDER_MS);
      await waitForText(
        admin,
        "Some may already have read it: to fix a mistake, such as a client's name, use Edit, before or after you unpublish.",
        RENDER_MS,
      );
      const unpublishMark = await alertMark(admin);
      await clickAction(admin, "confirm-unpublish-update");
      await toastSince(admin, "Update unpublished.", unpublishMark);
      await waitFor(
        admin,
        "the row to say Unpublished",
        (wanted) =>
          [...document.querySelectorAll("tr.update-row")].some(
            (row) => row.textContent.includes(wanted) && row.querySelector(".update-status.unpublished"),
          ),
        IRS_TITLE,
        ARRIVAL_MS,
      );
      await waitFor(
        preparer,
        "the unpublished update to leave the open panel",
        () =>
          document.querySelectorAll(".modal article.feed-item").length === 0 && Boolean(document.querySelector(".modal .feed-empty")),
        undefined,
        ARRIVAL_MS,
      );
      assert.equal((await preparer.locator(".modal .feed-empty").textContent()).trim(), "No updates yet.");
      await waitForBell(preparer, "none", "the unpublished update");
      step("8 unpublished");

      // 8b. The admin edits the unpublished update (a mistake fixed after
      //     Unpublish): it stays unpublished, and the Preparer's open panel,
      //     which hears of the edit inside the read window, stays empty.
      const FIXED_TITLE = `${IRS_TITLE} (corrected)`;
      await press(admin, rowOf(admin, IRS_TITLE).locator('[data-action="edit-update"]'), "Edit the unpublished update");
      await waitFor(
        admin,
        "the form to edit the unpublished update",
        () => Boolean(document.querySelector("#update-unpublished-note")),
        undefined,
        RENDER_MS,
      );
      assert.equal(await admin.locator("#update-ask-again").count(), 0, "an unpublished update offers Ask everyone to read it again");
      await admin.locator("#update-title").fill(FIXED_TITLE);
      const fixMark = await alertMark(admin);
      await press(admin, admin.locator('#update-form button[name="intent"][value="post"]'), "Save changes");
      await toastSince(admin, "Changes saved.", fixMark);
      await waitFor(
        admin,
        "the corrected row to stay Unpublished",
        (wanted) =>
          [...document.querySelectorAll("tr.update-row")].some(
            (row) => row.textContent.includes(wanted) && row.querySelector(".update-status.unpublished"),
          ),
        FIXED_TITLE,
        ARRIVAL_MS,
      );
      const { rows: fixedRows } = await fixture.database.sql(
        "select status from public.posted_updates where workspace_id=$1 and title=$2",
        [fixture.database.workspaceId, FIXED_TITLE],
      );
      assert.deepEqual(fixedRows, [{ status: "unpublished" }]);
      await waitForQuiet(preparer);
      assert.equal(await preparer.locator(".modal article.feed-item").count(), 0, "the edited unpublished update came back");
      assert.equal(await bell(preparer), "none", "the edited unpublished update lit the bell");
      await closePanel(preparer);
      step("8b edited while unpublished");

      // 9. The volunteer not yet cleared signs in to Finish your setup, with
      //    nothing to read. The admin posts a notice to all volunteers; the
      //    setup window, on focus, shows it, and only it, and no case.
      const freshWin = await engine.newPage({ viewport: DESKTOP });
      const setup = freshWin.page;
      await guardToast(setup);
      await loginTestUser({
        page: setup,
        actor: { key: "uncleared_volunteer", email: fresh.email, userId: fresh.userId },
        fixture,
        heading: SETUP_HEADING,
      });
      await waitForQuiet(setup);
      assert.equal(await bell(setup), "none", "the setup window has notifications before the notice");
      await postUpdate(admin, { kind: "office_notice", title: ALL_TITLE, message: ALL_MESSAGE });
      // The setup window has no realtime channel: a focus re-reads it.
      const focusBy = Date.now() + ARRIVAL_MS;
      let lit = false;
      while (!lit && Date.now() < focusBy) {
        await setup.evaluate(() => window.dispatchEvent(new Event("focus")));
        lit = await setup
          .waitForFunction(
            () =>
              document.querySelector('[data-action="open-notifications"]')?.getAttribute("aria-label") ===
              "Notifications, 1 unread",
            undefined,
            { timeout: 3_000, polling: 100 },
          )
          .then(() => true, () => false);
      }
      assert.ok(lit, `the setup window's bell did not light on focus within ${ARRIVAL_MS}ms: ${await bell(setup)}`);
      await waitForBell(setup, "Notifications, 1 unread", "the notice to all volunteers");
      await setup.getByRole("heading", { name: SETUP_HEADING, exact: true }).waitFor({ timeout: RENDER_MS });
      await clickAction(setup, "open-notifications");
      await panelOpen(setup);
      await waitForQuiet(setup);
      assert.deepEqual(await feedTitles(setup), [ALL_TITLE], "the setup window's feed");
      assert.equal((await setup.locator(".modal .feed-kind").first().textContent()).trim(), "Office notice");
      const work = await setup.evaluate(() => ({
        caseLinks: document.querySelectorAll("[data-case-id]").length,
        references: /VT-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}/.test(document.querySelector("#app")?.innerText ?? ""),
        allCases: document.querySelectorAll('[data-action="open-cases"]').length,
      }));
      assert.deepEqual(work, { caseLinks: 0, references: false, allCases: 0 }, "the setup window shows a case");
      await shoot(setup, "posted-updates-setup");
      step("9 setup");

      assertConsoleQuiet(adminWin, { name: "the admin's window" });
      assertConsoleQuiet(preparerWin, { name: "the Preparer's window" });
      assertConsoleQuiet(freshWin, { name: "the setup window" });
    } finally {
      t.diagnostic(`posted-updates steps ${JSON.stringify(marks)}`);
      t.diagnostic(`posted-updates screenshots ${JSON.stringify(shots)}`);
      await fixture.close();
    }
  },
);

// Removing a volunteer from this season's roster (change
// add-remove-from-roster) has its own test, outside the story and its time
// limit, like the Roster's: it adds no phase to either order. Chrome only, on
// a fixture of its own. Nadia, a cleared Greeter, has the work board open; the
// Site Coordinator removes her, her window wakes to "This account has no
// access", and the Site Coordinator adds her back from Add a volunteer by her
// full email: the drawer stays on her Edit and points to Reactivate (#269).
// Fictional people only; her address is the synthetic one the fixture makes.
test(
  "removing a volunteer from this season's roster",
  { timeout: 300_000 },
  async (t) => {
    const fixture = await createBrowserFixture();
    const db = fixture.database;
    const NAME = "Nadia Kerr";
    const NOTICE = `${NAME} is back on this season's roster. Their account is deactivated. Reactivate it so they can sign in.`;
    const marks = [];
    const started = Date.now();
    const step = (name) => marks.push(`${name} ${Date.now() - started}ms`);
    const rowOf = (page, name) =>
      page.locator("tr.volunteer-row").filter({
        has: page.locator(".volunteer-name", { hasText: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\-]/g, "\\$&")}$`) }),
      });
    const drawerOpen = (page, title) =>
      waitFor(
        page,
        `the volunteer drawer titled ${JSON.stringify(title)}`,
        (wanted) =>
          Boolean(document.querySelector("#volunteer-form")) &&
          (document.querySelector(".modal")?.innerText ?? "").includes(wanted),
        title,
        RENDER_MS,
      );
    const drawerClosed = (page) =>
      waitFor(page, "the volunteer drawer to close", () => !document.querySelector(".modal"), undefined, ARRIVAL_MS);
    const editButton = (id) => `[data-action="open-edit-volunteer"][data-volunteer-id="${id}"]`;
    const accountOf = async (userId) =>
      (
        await db.sql("select status from public.accounts where workspace_id=$1 and user_id=$2", [db.workspaceId, userId])
      ).rows.map((row) => row.status);
    // A window that is told nothing re-reads its clearance on focus: bring it
    // forward and fire focus until the page says what is wanted, as the
    // start-next-season test does.
    const regainFocusUntil = async (page, what, predicate, arg) => {
      const until = Date.now() + ARRIVAL_MS;
      let seen = false;
      while (!seen && Date.now() < until) {
        await page.bringToFront();
        await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        seen = await page
          .waitForFunction(predicate, arg, { timeout: 3_000, polling: 100 })
          .then(() => true, () => false);
      }
      assert.ok(seen, `${what} did not appear on focus within ${ARRIVAL_MS}ms`);
    };
    try {
      // 1. Nadia, a Greeter (no capabilities), cleared on this season's roster,
      //    with an active account (add_staff_member gives one, migration 047).
      const nadia = await db.staff({ key: "remove_volunteer", name: NAME, capabilities: [] });
      const { rows: entry } = await db.sql(
        `select r.roles from public.roster_entries r join public.workspaces w on w.id=r.workspace_id and r.season=w.current_season
          where r.workspace_id=$1 and r.person_id=$2`,
        [db.workspaceId, nadia.personId],
      );
      assert.deepEqual(entry.map((row) => row.roles), [["greeter"]], "Nadia's current-season entry");
      assert.deepEqual(await accountOf(nadia.userId), ["active"], "Nadia's account");

      const engine = await fixture.launch("chrome");
      const nadiaWin = await engine.newPage({ viewport: DESKTOP });
      const nadiaPage = nadiaWin.page;
      await guardToast(nadiaPage);
      await loginTestUser({
        page: nadiaPage,
        actor: { key: "remove_volunteer", email: nadia.email, userId: nadia.userId },
        fixture,
        heading: WORK_BOARD_HEADING,
      });
      const adminWin = await engine.newPage({ viewport: DESKTOP });
      const admin = adminWin.page;
      await guardToast(admin);
      await loginTestUser({ page: admin, actor: fixture.actor("siteCoordinator"), fixture, heading: OFFICE_BOARD_HEADING });
      await watchAlerts(admin);
      step("1 signed in");

      // 2. The admin opens her drawer and presses Remove: the confirmation
      //    names her email and says her account is deactivated.
      await clickAction(admin, "open-volunteers");
      await rowOf(admin, NAME).waitFor({ timeout: ARRIVAL_MS });
      await waitForQuiet(admin);
      await admin.locator(editButton(nadia.personId)).click({ timeout: CLICK_MS });
      await drawerOpen(admin, NAME);
      await clickAction(admin, "volunteer-remove", { attributes: `[data-volunteer-id="${nadia.personId}"]` });
      await waitFor(
        admin,
        "the remove-from-roster confirmation",
        () => Boolean(document.querySelector('.modal [data-action="confirm-remove-from-roster"]')),
        undefined,
        RENDER_MS,
      );
      assert.equal(
        (await admin.locator("#modal-title").textContent()).trim(),
        `Remove ${NAME} from this season's roster?`,
        "the confirmation's title",
      );
      const asked = await admin.locator(".modal").innerText();
      assert.ok(asked.includes(`${NAME} (${nadia.email})`), "the confirmation does not name her email");
      assert.ok(
        asked.includes("Their account is deactivated, so they can no longer sign in."),
        `the confirmation does not say her account is deactivated: ${asked}`,
      );
      assert.equal(await admin.locator("#volunteer-form").count(), 0, "the drawer's form is still shown under the confirmation");
      assert.deepEqual(await accountOf(nadia.userId), ["active"], "asking changed her account");
      step("2 asked");

      // 3. Remove from roster: the dialog and drawer close, and the Roster,
      //    read again, no longer lists her.
      await clickAction(admin, "confirm-remove-from-roster");
      await drawerClosed(admin);
      await waitFor(
        admin,
        "the Roster to stop listing Nadia",
        (name) =>
          ![...document.querySelectorAll("tr.volunteer-row .volunteer-name")].some((n) => n.textContent.trim() === name) &&
          document.querySelectorAll("tr.volunteer-row").length > 0,
        NAME,
        ARRIVAL_MS,
      );
      assert.deepEqual(await accountOf(nadia.userId), ["deactivated"], "her account after the removal");
      const { rows: left } = await db.sql(
        `select 1 from public.roster_entries r join public.workspaces w on w.id=r.workspace_id and r.season=w.current_season
          where r.workspace_id=$1 and r.person_id=$2`,
        [db.workspaceId, nadia.personId],
      );
      assert.equal(left.length, 0, "her current-season entry is still there");
      step("3 removed");

      // 4. Her window wakes (focus) and shows "This account has no access",
      //    without a reload, and nothing of the work board.
      await regainFocusUntil(
        nadiaPage,
        `the heading ${JSON.stringify(NO_ACCESS_HEADING)}`,
        (heading) => (document.querySelector("#main h1")?.textContent ?? "").trim() === heading,
        NO_ACCESS_HEADING,
      );
      const wake = await nadiaPage.evaluate(() => ({
        actions: [...document.querySelectorAll("#main [data-action]")].map((node) => node.dataset.action),
        board: document.querySelectorAll(".staff-board, .board-row").length,
        sidebar: document.querySelectorAll(".sidebar-account").length,
      }));
      assert.deepEqual(wake, { actions: ["sign-out"], board: 0, sidebar: 0 }, "her woken window shows more than no access");
      assert.equal(await nadiaPage.locator(".connection-notice").count(), 0, "the no-access window says the connection is lost");
      assert.deepEqual(nadiaWin.pageErrors, [], "Nadia's window threw in the page");
      step("4 woke");

      // 5. Add a volunteer: her full email finds her, as an Earlier volunteer.
      //    Picked and saved, she is back and the drawer stays on her Edit with
      //    the notice beside Reactivate.
      await admin.bringToFront();
      await clickAction(admin, "open-add-volunteer");
      await drawerOpen(admin, "Add a volunteer");
      await admin.locator("#returning-search").waitFor({ timeout: RENDER_MS });
      await waitForQuiet(admin);
      await admin.locator("#returning-search").fill(nadia.email);
      const pick = admin.locator(`[data-action="pick-returning-volunteer"][data-id="${nadia.personId}"]`);
      await pick.waitFor({ timeout: RENDER_MS });
      assert.equal(
        (await pick.locator(".remote-badge").textContent()).trim(),
        "Earlier volunteer",
        "her candidate is not tagged Earlier volunteer",
      );
      await clickAction(admin, "pick-returning-volunteer", { attributes: `[data-id="${nadia.personId}"]` });
      await admin.locator('[data-action="unpick-returning-volunteer"]').waitFor({ timeout: RENDER_MS });
      assert.equal(await admin.locator("#volunteer-email").inputValue(), nadia.email, "the picked drawer's email");
      await waitForQuiet(admin);
      await admin.locator('#volunteer-form button[type="submit"]').click({ timeout: CLICK_MS });
      await waitFor(
        admin,
        "the back-on-the-roster notice",
        (wanted) => (document.querySelector("#volunteer-account-notice")?.textContent ?? "").trim() === wanted,
        NOTICE,
        ARRIVAL_MS,
      );
      await drawerOpen(admin, NAME);
      assert.equal(await admin.locator('[data-action="unpick-returning-volunteer"]').count(), 0, "the drawer is still the pick");
      assert.equal(await admin.locator('[data-action="account-reactivate"]').count(), 1, "the drawer offers no Reactivate");
      assert.equal(await admin.locator("#volunteer-reactivate-note").count(), 0, "the note shows beside the notice");
      assert.deepEqual(await accountOf(nadia.userId), ["deactivated"], "the re-add reactivated her account");
      step("5 re-added");

      // 6. Closed and opened again, the drawer has the short note, not the notice.
      await waitForQuiet(admin);
      await admin.locator(".modal .close-btn").click({ timeout: CLICK_MS });
      await drawerClosed(admin);
      await rowOf(admin, NAME).waitFor({ timeout: ARRIVAL_MS });
      await waitForQuiet(admin);
      await admin.locator(editButton(nadia.personId)).click({ timeout: CLICK_MS });
      await drawerOpen(admin, NAME);
      await admin.locator("#volunteer-reactivate-note").waitFor({ timeout: RENDER_MS });
      assert.equal((await admin.locator("#volunteer-reactivate-note").textContent()).trim(), "Reactivate so they can sign in.");
      assert.equal(await admin.locator("#volunteer-account-notice").count(), 0, "the notice came back on a later opening");
      step("6 reopened");
      assertConsoleQuiet(adminWin, { name: "the Site Coordinator's Roster window" });
    } finally {
      t.diagnostic(`remove-from-roster steps ${JSON.stringify(marks)}`);
      await fixture.close();
    }
  },
);

// One person switches between Office and Cases (change add-workspace-switch,
// #104) has its own test, outside the story and its time limit: it adds no
// phase to either order. Chrome only, on a fixture of its own. Rowan, an Admin
// and a Reviewer, opens a Pending review case that the fixture's Preparer
// handed over, in Office; the case page offers "You can review this case —
// switch to Cases". Switching shows Claim review, the claim makes Rowan the
// reviewer, Office brings back Follow-ups and All cases, and Cases kept
// through a reload shows the Work board. Ines, an Intaker, has only the
// office: Follow-ups and no switch. Fictional people only; the addresses are
// the synthetic ones the fixture makes.
test(
  "one person switches between Office and Cases",
  { timeout: 300_000 },
  async (t) => {
    const fixture = await createBrowserFixture();
    const db = fixture.database;
    const HINT = "You can review this case — switch to Cases";
    const marks = [];
    const started = Date.now();
    const step = (name) => marks.push(`${name} ${Date.now() - started}ms`);
    // The switch's group: the sidebar <aside> is also labelled "Workspace",
    // so the group is named by its role as well.
    const SWITCH = '[role="group"][aria-label="Workspace"]';
    const sideButton = (page, side) =>
      page.locator(`${SWITCH} [data-action="set-workspace-side"][data-side="${side}"]`);
    const pressedSides = (page) =>
      page.evaluate(
        (group) =>
          Object.fromEntries(
            [...document.querySelectorAll(`${group} [data-action="set-workspace-side"]`)].map((node) => [
              node.dataset.side,
              node.getAttribute("aria-pressed"),
            ]),
          ),
        SWITCH,
      );
    const sidebarText = (page, action) =>
      page.locator(`#app-sidebar [data-action="${action}"]`).first().innerText();
    try {
      // 1. Rowan (Admin and Reviewer), Ines (Intaker), and a case the
      //    fixture's Preparer handed to review: Pending review, no reviewer.
      const rowan = await db.staff({
        key: "workspace_switch",
        name: "Rowan Pike",
        capabilities: ["admin", "followup", "prepare", "review"],
      });
      const ines = await db.staff({
        key: "workspace_switch_intaker",
        name: "Ines Ford",
        capabilities: ["receive_documents", "assist"],
      });
      const caseId = await db.preparedCase();
      const { reference, stage, preparer_id: preparerId } = await caseById(fixture, caseId);
      assert.equal(stage, "review_ready", "the case Rowan opens");
      assert.notEqual(preparerId, rowan.personId, "Rowan prepared the case");

      const engine = await fixture.launch("chrome");
      const rowanWin = await engine.newPage({ viewport: DESKTOP });
      const page = rowanWin.page;
      await guardToast(page);
      await loginTestUser({
        page,
        actor: { key: "workspace_switch", email: rowan.email, userId: rowan.userId },
        fixture,
        heading: OFFICE_BOARD_HEADING,
      });
      await watchAlerts(page);

      // 2. Office is pressed, and the sidebar offers Follow-ups and All cases.
      await sideButton(page, "office").waitFor({ timeout: RENDER_MS });
      assert.deepEqual(await pressedSides(page), { office: "true", cases: "false" }, "the sides on sign-in");
      assert.equal((await sidebarText(page, "open-board")).trim(), "Follow-ups");
      assert.equal(await page.locator('#app-sidebar [data-action="open-cases"]').count(), 1, "All cases in Office");
      step("2 office");

      // 3. Rowan opens the case from All cases: it says Rowan can review it,
      //    and offers no Claim review yet.
      await clickAction(page, "open-cases");
      await rowFor(page, reference).waitFor({ timeout: ARRIVAL_MS });
      await openCaseByReference(page, reference);
      await waitForText(page, HINT, RENDER_MS);
      assert.equal(await caseActionCount(page, "CLAIM_REVIEW"), 0, "Office offers Claim review");
      step("3 hint");

      // 4. Switch to Cases: the same case page now shows Claim review, the
      //    hint is gone, and Cases is pressed and remembered for this user.
      await waitForQuiet(page);
      await page
        .locator('#switch-to-cases')
        .click({ timeout: CLICK_MS });
      await waitFor(
        page,
        "Claim review on the case page in Cases",
        () => Boolean(document.querySelector('[data-case-action="CLAIM_REVIEW"]')),
        undefined,
        RENDER_MS,
      );
      assert.deepEqual(await pressedSides(page), { office: "false", cases: "true" }, "the sides after Switch to Cases");
      assert.equal(await page.locator("#main").getByText(HINT).count(), 0, "the hint is still shown in Cases");
      assert.equal(
        await page.evaluate((id) => localStorage.getItem(`vitally.workspace-side:${id}`), rowan.userId),
        "cases",
        "the remembered side",
      );
      step("4 switched");

      // 5. Claim the review: Rowan is the reviewer and the stage is Reviewing.
      await clickCaseAction(page, "CLAIM_REVIEW");
      await waitFor(page, "Rowan as the reviewer", HAS_DETAIL, { label: "Reviewer", value: "You" }, ARRIVAL_MS);
      const claimed = await caseById(fixture, caseId);
      assert.deepEqual(
        { stage: claimed.stage, reviewer: claimed.reviewer_id },
        { stage: "reviewing", reviewer: rowan.personId },
        "the case after the claim",
      );
      step("5 claimed");

      // 6. Office again: Follow-ups and All cases are back, Office is pressed.
      await waitForQuiet(page);
      await sideButton(page, "office").click({ timeout: CLICK_MS });
      await waitFor(
        page,
        "the sidebar to show Follow-ups and All cases",
        () =>
          document.querySelector('#app-sidebar [data-action="open-board"]')?.textContent.trim() === "Follow-ups" &&
          Boolean(document.querySelector('#app-sidebar [data-action="open-cases"]')),
        undefined,
        RENDER_MS,
      );
      assert.deepEqual(await pressedSides(page), { office: "true", cases: "false" }, "the sides after Office");
      step("6 office again");

      // 7. Cases, then the Work board, then a reload: the side is kept.
      await waitForQuiet(page);
      await sideButton(page, "cases").click({ timeout: CLICK_MS });
      await waitFor(
        page,
        "the sidebar to show the Work board link and no All cases",
        () =>
          document.querySelector('#app-sidebar [data-action="open-board"]')?.textContent.trim() === "Work board" &&
          !document.querySelector('#app-sidebar [data-action="open-cases"]'),
        undefined,
        RENDER_MS,
      );
      await openBoard(page, WORK_BOARD_HEADING);
      await page.reload();
      await sideButton(page, "cases").waitFor({ timeout: ARRIVAL_MS });
      await waitForText(page, WORK_BOARD_HEADING, ARRIVAL_MS);
      assert.deepEqual(await pressedSides(page), { office: "false", cases: "true" }, "the sides after a reload");
      assert.equal((await sidebarText(page, "open-board")).trim(), "Work board");
      assert.deepEqual(rowanWin.pageErrors, [], "Rowan's window threw in the page");
      step("7 reloaded");

      // 8. Ines, in her own window, has only the office: Follow-ups, and no
      //    Workspace switch at all.
      const inesWin = await engine.newPage({ viewport: DESKTOP });
      const inesPage = inesWin.page;
      await guardToast(inesPage);
      await loginTestUser({
        page: inesPage,
        actor: { key: "workspace_switch_intaker", email: ines.email, userId: ines.userId },
        fixture,
        heading: OFFICE_BOARD_HEADING,
      });
      assert.equal((await sidebarText(inesPage, "open-board")).trim(), "Follow-ups");
      assert.equal(await inesPage.locator(SWITCH).count(), 0, "the Intaker is offered a switch");
      assert.equal(await inesPage.locator('[data-action="set-workspace-side"]').count(), 0, "the Intaker is offered a side");
      assert.deepEqual(inesWin.pageErrors, [], "Ines's window threw in the page");
      step("8 intaker");
    } finally {
      t.diagnostic(`workspace-switch steps ${JSON.stringify(marks)}`);
      await fixture.close();
    }
  },
);

// Ask before leaving a case page (change ask-before-leaving-a-case-page, #283)
// has its own test, outside the story and its time limit. Chrome only, on a
// fixture of its own. Mara, an Admin and a Reviewer, opens a Pending review
// case from All cases and types half a contact note. The Office / Cases
// switch, a sidebar link and Switch to Cases each ask "Leave without saving?";
// Keep editing keeps the note and puts the keyboard back on the pressed
// control; Leave and discard switches and drops the note. With nothing typed,
// My profile opens without asking. Fictional people only.
test(
  "a case page asks before dropping a half-typed note",
  { timeout: 300_000 },
  async (t) => {
    const fixture = await createBrowserFixture();
    const db = fixture.database;
    const LEAVE_TITLE = "Leave without saving?";
    const NOTE = '[id="field-contact-new-note"]';
    const KEEP = '.modal [data-action="close-dialog"]';
    const marks = [];
    const started = Date.now();
    const step = (name) => marks.push(`${name} ${Date.now() - started}ms`);
    // The switch's group: the sidebar <aside> is also labelled "Workspace",
    // so the group is named by its role as well.
    const SWITCH = '[role="group"][aria-label="Workspace"]';
    const sideButton = (page, side) =>
      page.locator(`${SWITCH} [data-action="set-workspace-side"][data-side="${side}"]`);
    const pressedSides = (page) =>
      page.evaluate(
        (group) =>
          Object.fromEntries(
            [...document.querySelectorAll(`${group} [data-action="set-workspace-side"]`)].map((node) => [
              node.dataset.side,
              node.getAttribute("aria-pressed"),
            ]),
          ),
        SWITCH,
      );
    // The dialog is open with its title.
    const leaveAsked = (page) =>
      waitFor(
        page,
        "the Leave without saving dialog",
        (title) => document.querySelector(".modal #modal-title")?.textContent.trim() === title,
        LEAVE_TITLE,
        RENDER_MS,
      );
    // Keep editing (the dialog's text button, not its close cross, which
    // shares the action), then the dialog is gone.
    const keepEditing = async (page) => {
      await page.locator(KEEP).filter({ hasText: "Keep editing" }).first().click({ timeout: CLICK_MS });
      await page.locator(".modal").waitFor({ state: "detached", timeout: RENDER_MS });
    };
    // What holds the keyboard: its action, side and id, and where it sits.
    const focused = (page) =>
      page.evaluate((group) => {
        const node = document.activeElement;
        return {
          action: node?.getAttribute("data-action") ?? null,
          side: node?.getAttribute("data-side") ?? null,
          id: node?.id || null,
          inSwitch: Boolean(node?.closest(group)),
          inSidebar: Boolean(node?.closest("#app-sidebar")),
        };
      }, SWITCH);
    try {
      // Setup: Mara (Admin and Reviewer) and a case the fixture's Preparer
      // handed to review: Pending review, no reviewer.
      const mara = await db.staff({
        key: "leave_case_page",
        name: "Mara Quill",
        capabilities: ["admin", "followup", "prepare", "review"],
      });
      const caseId = await db.preparedCase();
      const { reference, stage, preparer_id: preparerId } = await caseById(fixture, caseId);
      assert.equal(stage, "review_ready", "the case Mara opens");
      assert.notEqual(preparerId, mara.personId, "Mara prepared the case");

      const engine = await fixture.launch("chrome");
      const win = await engine.newPage({ viewport: DESKTOP });
      const page = win.page;
      await guardToast(page);
      await loginTestUser({
        page,
        actor: { key: "leave_case_page", email: mara.email, userId: mara.userId },
        fixture,
        heading: OFFICE_BOARD_HEADING,
      });
      await watchAlerts(page);
      await sideButton(page, "office").waitFor({ timeout: RENDER_MS });

      await clickAction(page, "open-cases");
      await rowFor(page, reference).waitFor({ timeout: ARRIVAL_MS });
      await openCaseByReference(page, reference);
      step("0 case open");

      // 1. Half a note on the Contacts tab, then Cases: the dialog asks.
      await openCaseTab(page, "contacts");
      await waitForQuiet(page);
      const note = page.locator(NOTE);
      await note.click({ timeout: CLICK_MS });
      await note.pressSequentially(HALF_CONTACT_NOTE, { timeout: CLICK_MS });
      await waitForQuiet(page);
      await sideButton(page, "cases").click({ timeout: CLICK_MS });
      await leaveAsked(page);
      step("1 asked on the switch");

      // 2. Keep editing: no dialog, still Office, the note kept, and the
      //    keyboard on the Cases button.
      await keepEditing(page);
      assert.equal(await page.locator(".modal").count(), 0, "the dialog after Keep editing");
      assert.deepEqual(await pressedSides(page), { office: "true", cases: "false" }, "the sides after Keep editing");
      assert.equal(await page.locator(NOTE).inputValue(), HALF_CONTACT_NOTE, "the note after Keep editing");
      assert.deepEqual(
        await focused(page),
        { action: "set-workspace-side", side: "cases", id: null, inSwitch: true, inSidebar: true },
        "the keyboard after Keep editing on the switch",
      );
      step("2 kept on the switch");

      // 3. The sidebar's Follow-ups asks too; Keep editing goes back to it.
      await waitForQuiet(page);
      await page.locator('#app-sidebar [data-action="open-board"]').first().click({ timeout: CLICK_MS });
      await leaveAsked(page);
      await keepEditing(page);
      assert.deepEqual(
        await focused(page),
        { action: "open-board", side: null, id: null, inSwitch: false, inSidebar: true },
        "the keyboard after Keep editing on Follow-ups",
      );
      assert.equal(await page.locator(NOTE).inputValue(), HALF_CONTACT_NOTE, "the note after Follow-ups");
      step("3 kept on Follow-ups");

      // 4. Switch to Cases on the Overview tab asks; Keep editing goes back
      //    to it; pressed again, Leave and discard switches to Cases.
      await openCaseTab(page, "overview");
      await waitForQuiet(page);
      await page.locator("#switch-to-cases").click({ timeout: CLICK_MS });
      await leaveAsked(page);
      await keepEditing(page);
      assert.equal(
        await page.evaluate(() => document.activeElement?.id ?? null),
        "switch-to-cases",
        "the keyboard after Keep editing on Switch to Cases",
      );
      await waitForQuiet(page);
      await page.locator("#switch-to-cases").click({ timeout: CLICK_MS });
      await leaveAsked(page);
      await page.locator('.modal [data-action="confirm-leave-case"]').click({ timeout: CLICK_MS });
      await waitFor(
        page,
        "Claim review on the case page in Cases",
        () => Boolean(document.querySelector('[data-case-action="CLAIM_REVIEW"]')),
        undefined,
        RENDER_MS,
      );
      assert.deepEqual(await pressedSides(page), { office: "false", cases: "true" }, "the sides after Leave and discard");
      assert.equal(await page.locator(".modal").count(), 0, "the dialog after Leave and discard");
      step("4 left and discarded");

      // 4a. Office again, with nothing typed: no dialog, the office case page,
      //     and an empty note box, since Leave and discard dropped the half
      //     note (design D6a). Then Cases again, also without asking.
      await waitForQuiet(page);
      await sideButton(page, "office").click({ timeout: CLICK_MS });
      await page.locator("#origin-title").waitFor({ timeout: RENDER_MS });
      assert.deepEqual(await pressedSides(page), { office: "true", cases: "false" }, "the sides after Office");
      assert.equal(await page.locator(".modal").count(), 0, "a dialog on Office with nothing typed");
      await openCaseTab(page, "contacts");
      assert.equal(await page.locator(NOTE).inputValue(), "", "the note after Leave and discard");
      await waitForQuiet(page);
      await sideButton(page, "cases").click({ timeout: CLICK_MS });
      await waitFor(
        page,
        "Claim review on the case page in Cases again",
        () => Boolean(document.querySelector('[data-case-action="CLAIM_REVIEW"]')),
        undefined,
        RENDER_MS,
      );
      assert.deepEqual(await pressedSides(page), { office: "false", cases: "true" }, "the sides after Cases again");
      assert.equal(await page.locator(".modal").count(), 0, "a dialog on Cases with nothing typed");
      step("4a empty note");

      // 5. My profile from the volunteer case page, nothing typed: it opens
      //    and no dialog appeared.
      await clickAction(page, "open-my-profile");
      await page.getByRole("heading", { name: "My profile", exact: true }).first().waitFor({ timeout: ARRIVAL_MS });
      assert.equal(await page.locator(".modal").count(), 0, "a dialog on My profile with nothing typed");
      step("5 my profile");

      assert.deepEqual(win.pageErrors, [], "Mara's window threw in the page");
    } finally {
      t.diagnostic(`leave-case-page steps ${JSON.stringify(marks)}`);
      await fixture.close();
    }
  },
);

// Pause service (change add-pause-service) has its own test, outside the
// story and its time limit, like Season settings': it adds no phase to either
// order. Chrome only, on a fixture of its own (a pause stops the whole
// workspace, so nothing else may share it). Four windows: the Site
// Coordinator on Season settings; the Preparer with a claimed case open; the
// client on their applications; and a volunteer on Finish your setup, which
// has no realtime channel. The Site Coordinator asks, keeps it running, then
// pauses: the Preparer's and the client's windows switch with no action, the
// setup window switches when it regains focus. Resume loads every window
// again. The landings after the resume are recorded and asserted at the end,
// so every window is read even when one lands elsewhere. Fictional people only.
test(
  "A site coordinator pauses ViTally, and every window switches until the resume",
  { timeout: 300_000 },
  async (t) => {
    const fixture = await createBrowserFixture();
    const db = fixture.database;
    const PAUSED_HEADING = "ViTally is paused";
    const SETUP_HEADING = "Finish your setup for this season";
    const DIALOG_LEAD =
      "Everyone signed in to this workspace will see a paused screen at once, and clients will see that ViTally is temporarily unavailable.";
    const DIALOG_NOTE = "Anything not yet saved is lost. Only a site coordinator can turn ViTally back on.";
    const CLIENT_TITLE = say("paused.title");
    const CLIENT_BODY = say("paused.body");
    const PAUSED_BY = new RegExp(`^Paused by ${ROLE_NAMES.siteCoordinator} on .+\\.$`);
    const marks = [];
    const started = Date.now();
    const step = (name) => marks.push(`${name} ${Date.now() - started}ms`);
    const heading = (page) => page.evaluate(() => document.querySelector("#main h1")?.textContent.trim() ?? null);
    const pausedNow = async () =>
      (await db.sql("select paused_at from public.workspaces where id=$1", [db.workspaceId])).rows[0].paused_at;
    // What a paused window holds: its heading, its texts, the controls it
    // offers, and nothing of a page behind it.
    const pausedScreen = (page) =>
      page.evaluate(() => ({
        heading: document.querySelector("#main h1")?.textContent.trim() ?? null,
        lines: [...document.querySelectorAll("#main .page-intro p")].map((node) => node.textContent.trim()),
        actions: [...document.querySelectorAll("#main [data-action]")].map((node) => node.dataset.action),
        sidebar: document.querySelectorAll("#app-sidebar, .sidebar-account").length,
        page: document.querySelectorAll(".staff-board, .board-row, #case-title, .case-tabs, .start-row, #lookup-form").length,
        dialog: document.querySelectorAll(".modal").length,
      }));
    const waitForHeading = (page, wanted, what) =>
      waitFor(
        page,
        `${what}: the heading ${JSON.stringify(wanted)}`,
        (text) => (document.querySelector("#main h1")?.textContent ?? "").trim() === text,
        wanted,
        ARRIVAL_MS,
      );
    // A window told nothing re-reads the service state on focus: bring it
    // forward and fire focus until the page says what is wanted. A reload
    // under the focus is a page that is changing, not a failure.
    const regainFocusUntil = async (page, what, wanted) => {
      const until = Date.now() + ARRIVAL_MS;
      let seen = false;
      while (!seen && Date.now() < until) {
        await page.bringToFront();
        await page.evaluate(() => window.dispatchEvent(new Event("focus"))).catch(() => {});
        seen = await page
          .waitForFunction((text) => (document.querySelector("#main h1")?.textContent ?? "").trim() === text, wanted, {
            timeout: 3_000,
            polling: 100,
          })
          .then(() => true, () => false);
      }
      assert.ok(seen, `${what}: the heading ${JSON.stringify(wanted)} did not appear on focus within ${ARRIVAL_MS}ms`);
    };
    // Holds one RPC's POST until released, so the pressed control is read
    // while the call is out. Counts the POSTs it saw.
    const holdRpc = async (page, name) => {
      let release;
      const gate = new Promise((resolve) => {
        release = resolve;
      });
      const held = { posts: 0, release: () => release() };
      const pattern = `**/rest/v1/rpc/${name}*`;
      await page.route(pattern, async (route) => {
        if (route.request().method() === "POST") {
          held.posts += 1;
          await gate;
        }
        await route.continue();
      });
      held.unroute = () => page.unroute(pattern);
      return held;
    };
    const shoot = async (page, name) => {
      await waitForQuiet(page);
      await page.evaluate(() => window.scrollTo(0, 0));
      const shot = await capture(page, SHOTS, name);
      assert.equal(shot.overflow.scrollWidth, shot.overflow.clientWidth, `${name}: the page scrolls sideways at ${MOBILE_WIDTH}px`);
    };
    try {
      // 1. A claimed case for the Preparer, the client's own (applicant A's),
      //    and a volunteer with no roles yet.
      const caseId = await db.readyCase();
      await db.act(db.preparer, caseId, "CLAIM_PREPARATION", {});
      const { reference } = await caseById(fixture, caseId);
      const setupVolunteer = await db.staff({ key: "pause_setup", name: "Jules Marsh", capabilities: [], cleared: false });

      const engine = await fixture.launch("chrome");
      const adminWin = await engine.newPage({ viewport: DESKTOP });
      const admin = adminWin.page;
      await guardToast(admin);
      await loginTestUser({ page: admin, actor: fixture.actor("siteCoordinator"), fixture, heading: OFFICE_BOARD_HEADING });
      await watchAlerts(admin);
      // Each staff window's home screen, as its page heading reads at sign-in
      // (the Site Coordinator's office board is headed "Follow-ups").
      const adminHome = await heading(admin);
      const preparerWin = await engine.newPage({ viewport: DESKTOP });
      const preparer = preparerWin.page;
      await guardToast(preparer);
      await loginTestUser({ page: preparer, actor: fixture.actor("preparer"), fixture, heading: WORK_BOARD_HEADING });
      const preparerHome = await heading(preparer);
      await openCaseByReference(preparer, reference);
      const clientWin = await engine.newPage({ viewport: DESKTOP });
      const client = clientWin.page;
      await guardToast(client);
      await loginTestUser({ page: client, actor: fixture.actor("applicantA"), fixture });
      const setupWin = await engine.newPage({ viewport: DESKTOP });
      const setup = setupWin.page;
      await guardToast(setup);
      await loginTestUser({
        page: setup,
        actor: { key: "pause_setup", email: setupVolunteer.email, userId: setupVolunteer.userId },
        fixture,
        heading: SETUP_HEADING,
      });
      // The two windows that should switch with no action have their
      // realtime channels joined first.
      await warmUpLiveRedraw(t, preparer, fixture, "pause-service Preparer");
      await warmUpLiveRedraw(t, client, fixture, "pause-service client");
      step("1 signed in");

      // 2. Season settings ends with the Service card. Pause service asks
      //    once: the sentence, the note, the two buttons and nothing to type.
      await admin.bringToFront();
      await clickAction(admin, "open-season-settings");
      await admin.getByRole("heading", { name: "Season settings", exact: true }).waitFor({ timeout: ARRIVAL_MS });
      await admin.locator('[data-action="pause-service"]').waitFor({ timeout: ARRIVAL_MS });
      assert.equal(
        await admin.evaluate(() => [...document.querySelectorAll(".season-settings > section h2")].at(-1)?.textContent.trim()),
        "Service",
        "the Service card is not the last card",
      );
      const pauseCall = await holdRpc(admin, "vitally_pause_service");
      await clickAction(admin, "pause-service");
      await waitFor(
        admin,
        "the Pause service dialog",
        () => Boolean(document.querySelector('.modal [data-action="confirm-pause-service"]')),
        undefined,
        RENDER_MS,
      );
      const asked = await admin.locator(".modal").innerText();
      assert.ok(asked.includes(DIALOG_LEAD), `the dialog does not say who sees the pause: ${asked}`);
      assert.ok(asked.includes(DIALOG_NOTE), `the dialog does not say what is lost: ${asked}`);
      assert.equal(await admin.locator(".modal input, .modal textarea, .modal select").count(), 0, "the dialog asks for input");
      assert.equal((await admin.locator('.modal [data-action="confirm-pause-service"]').innerText()).trim(), "Pause service");
      step("2 asked");

      // 3. Keep it running: the dialog closes, nothing is sent, and the
      //    keyboard is back on Pause service.
      await waitForQuiet(admin);
      await admin.locator(".modal").getByRole("button", { name: "Keep it running", exact: true }).click({ timeout: CLICK_MS });
      await waitFor(admin, "the dialog to close", () => !document.querySelector(".modal"), undefined, RENDER_MS);
      await waitFor(
        admin,
        "the keyboard back on Pause service",
        () => document.activeElement?.dataset?.action === "pause-service",
        undefined,
        RENDER_MS,
      );
      assert.equal(pauseCall.posts, 0, "Keep it running sent a pause");
      assert.equal(await pausedNow(), null, "Keep it running paused the workspace");
      step("3 kept");

      // 4. Pause service, confirmed: the confirm shows it is working while
      //    the call is out, then the Site Coordinator's window is the paused
      //    screen with Resume service.
      await clickAction(admin, "pause-service");
      await waitFor(
        admin,
        "the Pause service dialog again",
        () => Boolean(document.querySelector('.modal [data-action="confirm-pause-service"]')),
        undefined,
        RENDER_MS,
      );
      await clickAction(admin, "confirm-pause-service");
      await waitFor(
        admin,
        "the confirm to show it is working",
        () => {
          const button = document.querySelector('.modal [data-action="confirm-pause-service"]');
          return button?.getAttribute("aria-busy") === "true" && button.disabled;
        },
        undefined,
        RENDER_MS,
      );
      assert.equal(pauseCall.posts, 1, "the confirm sent no single pause");
      pauseCall.release();
      await waitForHeading(admin, PAUSED_HEADING, "the Site Coordinator's window");
      await pauseCall.unroute();
      assert.ok(await pausedNow(), "the workspace is not paused");
      const coordinatorScreen = await pausedScreen(admin);
      assert.equal(coordinatorScreen.lines.length, 3, `the Site Coordinator's paused lines: ${JSON.stringify(coordinatorScreen.lines)}`);
      assert.match(coordinatorScreen.lines[0], PAUSED_BY, "the paused screen does not say who paused it and when");
      assert.deepEqual(
        { ...coordinatorScreen, lines: coordinatorScreen.lines.slice(1) },
        {
          heading: PAUSED_HEADING,
          lines: [
            "Use the paper forms until a site coordinator turns ViTally back on.",
            "Anything that wasn't saved before the pause wasn't kept.",
          ],
          actions: ["resume-service", "sign-out"],
          sidebar: 0,
          page: 0,
          dialog: 0,
        },
        "the Site Coordinator's paused screen",
      );
      await shoot(admin, "pause-service-site-coordinator");
      step("4 paused");

      // 5. The Preparer's window, with the case open, switches by itself: the
      //    pauser and the time, no Resume, and the case page is gone.
      await waitForHeading(preparer, PAUSED_HEADING, "the Preparer's window, with no action");
      const preparerScreen = await pausedScreen(preparer);
      assert.match(preparerScreen.lines[0] ?? "", PAUSED_BY, "the Preparer's screen does not say who paused it and when");
      assert.deepEqual(
        { actions: preparerScreen.actions, sidebar: preparerScreen.sidebar, page: preparerScreen.page },
        { actions: ["sign-out"], sidebar: 0, page: 0 },
        "the Preparer's paused screen",
      );
      await shoot(preparer, "pause-service-staff");
      step("5 preparer");

      // 6. The client's window switches by itself, to the client's own
      //    words: nobody's name, no paper forms, and the language switch and
      //    sign-out stay.
      await waitForHeading(client, CLIENT_TITLE, "the client's window, with no action");
      const clientScreen = await pausedScreen(client);
      assert.deepEqual(clientScreen.lines, [CLIENT_BODY], "the client's paused text");
      assert.ok(clientScreen.actions.includes("sign-out"), "the client's paused screen has no sign-out");
      assert.equal(clientScreen.page, 0, "the client's applications are still shown");
      assert.equal(await client.locator('#main [data-action="resume-service"]').count(), 0, "the client is offered Resume");
      const clientText = await client.locator("#main").innerText();
      for (const word of [ROLE_NAMES.siteCoordinator, "paper", "Airtable"])
        assert.equal(clientText.includes(word), false, `the client's paused screen says ${JSON.stringify(word)}`);
      await shoot(client, "pause-service-client");
      step("6 client");

      // 7. The setup window has no channel: it switches when it regains focus.
      await regainFocusUntil(setup, "the setup window", PAUSED_HEADING);
      assert.deepEqual((await pausedScreen(setup)).actions, ["sign-out"], "the setup window's paused screen");
      step("7 setup");

      // 8. Resume service: the button shows it is working while the call is
      //    out, then every window loads again. Each window carries a mark that
      //    a reload drops.
      for (const page of [admin, preparer, client, setup]) await page.evaluate(() => (window.__beforeResume = true));
      await admin.bringToFront();
      const resumeCall = await holdRpc(admin, "vitally_resume_service");
      await clickAction(admin, "resume-service");
      await waitFor(
        admin,
        "Resume service to show it is working",
        () => {
          const button = document.querySelector('[data-action="resume-service"]');
          return button?.getAttribute("aria-busy") === "true" && button.disabled;
        },
        undefined,
        RENDER_MS,
      );
      assert.equal(resumeCall.posts, 1, "Resume sent no single resume");
      resumeCall.release();
      const reloaded = (page) =>
        page.waitForFunction(
          (paused) =>
            !window.__beforeResume &&
            Boolean(document.querySelector("#main h1")) &&
            document.querySelector("#main h1").textContent.trim() !== paused,
          PAUSED_HEADING,
          { timeout: ARRIVAL_MS, polling: 150 },
        );
      const landings = {};
      const land = async (name, page, wake) => {
        try {
          if (wake) await regainFocusUntil(page, `the ${name} window after the resume`, SETUP_HEADING);
          else await reloaded(page);
          await waitForQuiet(page);
          landings[name] = await heading(page);
        } catch (error) {
          landings[name] = `not loaded again: ${String(error?.message ?? error).split("\n")[0]}`;
        }
      };
      await land("siteCoordinator", admin);
      await resumeCall.unroute();
      assert.equal(await pausedNow(), null, "the workspace is still paused");
      await land("preparer", preparer);
      await land("client", client);
      await land("setup", setup, true);
      step("8 resumed");
      t.diagnostic(`pause-service landings ${JSON.stringify(landings)}`);
      // Each window loads again on its home screen (spec: service-pause,
      // "A site coordinator resumes" and "Resume reloads other windows").
      assert.deepEqual(
        landings,
        {
          siteCoordinator: adminHome,
          preparer: preparerHome,
          client: "My applications",
          setup: SETUP_HEADING,
        },
        "where each window landed after the resume",
      );
      assertConsoleQuiet(adminWin, { name: "the Site Coordinator's window", allow: REFUSAL_LINES });
      assertConsoleQuiet(preparerWin, { name: "the Preparer's window", allow: REFUSAL_LINES });
      assertConsoleQuiet(clientWin, { name: "the client's window", allow: REFUSAL_LINES });
      assertConsoleQuiet(setupWin, { name: "the setup window", allow: REFUSAL_LINES });
    } finally {
      t.diagnostic(`pause-service steps ${JSON.stringify(marks)}`);
      // Never leave the workspace paused, whatever happened above. The
      // builder is a thenable with no catch.
      await db.siteCoordinator.rpc("vitally_resume_service").then(
        () => {},
        () => {},
      );
      await fixture.close();
    }
  },
);

// The site-response guard (design D11), last in this file so it runs after
// every other test, in both CI story legs (its name matches neither leg's
// skip pattern). Every fixture records into the same file-wide list, so a
// 404 or 500 the site answered in any test fails here, unless that test
// declared it with `expectSiteFailure`.
test("no response from the site failed", () => {
  assert.deepEqual(siteFailures, [], `the site answered:\n${describeSiteFailures()}`);
});
