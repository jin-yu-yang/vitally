// Tax year 2026 in the browser (change add-13614c-rev-10-2026, #42, design
// D9): a workspace in its 2027 season files tax year 2026. A client fills the
// 2026 intake through the real form, and the Site Coordinator downloads the
// draft 13614-C (Rev. 10-2026) in English, 简体 and 繁體.
//
// Run with `npm run test:browser:ty2026` against the local test stack; CI runs
// it in the `sign-in` job, as the step "Tax year 2026 intake and drafts".
// Chrome only: Firefox may download a blob PDF instead of opening it, which
// leaves nothing to read (the story says the same of its drafts).
//
// The run's own workspace and fictional people only, made by the browser
// fixture; nothing here reads or writes another workspace.
import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import {
  createBrowserFixture,
  describeSiteFailures,
  loginTestUser,
  siteFailures,
} from "./support/browser-fixture.mjs";
import { readFlattenedDraft } from "./support/flattened-draft.mjs";
import {
  ARRIVAL_MS,
  CLICK_MS,
  HAS_BADGE,
  OFFICE_BOARD_HEADING,
  RENDER_MS,
  chooseAnswer,
  clickAction,
  clickCaseActionUntil,
  continueToSubmit,
  openCaseByReference,
  openCaseTab,
  pressToastDismiss,
  railJump,
  redactAddresses,
  tickBox,
  waitFor,
  waitForBadge,
  waitForQuiet,
  waitForSubstep,
} from "./support/story-pages.mjs";
import { consent14446, draftBytes, sign14446, startApplication } from "./browser-helpers.mjs";
import { FIELD_MAPS, FORM_FILES, FORM_SHA256, consentFields, draftFieldNames } from "../src/draft-form.mjs";

const SEASON = 2027;
const TAX_YEAR = 2026;
const CLIENT = Object.freeze({ first: "Avery", last: "Testcase" });
const PAY_OTHER = "Pay at the site";
const TWO_STATES = `Did you live in two or more states in ${TAX_YEAR}?`;
const FORMS = Object.freeze(["en", "zh-s", "zh-t"]);
const PREFIX = "form1[0].";

// Enough for the fixture, the whole intake, and three drafts.
const TEST_TIMEOUT_MS = 600_000;

/** The text of the intake form as drawn. */
const formText = (page) => page.locator("#intake-v2-form").innerText();

/**
 * Moves this run's workspace into its 2027 season, which files tax year 2026,
 * and gives its staff their roles and certificates for that season again (a
 * clearance is per season; the Site Coordinator's includes SC).
 */
async function startSeason2027(db) {
  const moved = await db.sql(
    "update public.workspaces set current_season=$2 where id=$1 returning current_season",
    [db.workspaceId, SEASON],
  );
  assert.equal(moved.rowCount, 1, "the run's workspace was not moved to the 2027 season");
  for (const member of db.setup.staff) {
    const { rows } = await db.sql("select id from public.people where workspace_id=$1 and person_key=$2", [
      db.workspaceId,
      member.personKey,
    ]);
    assert.equal(rows.length, 1, `no ${member.personKey} in the run's workspace`);
    await db.clearStaff(rows[0].id, member.capabilities, db.workspaceId, {
      siteCoordinator: member.siteCoordinator === true,
    });
  }
}

/** The client's whole 2026 intake, up to and including Submit. Returns what it saw. */
async function fillIntake2026(page) {
  const seen = {};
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
  await pressToastDismiss(page);
  await waitFor(page, "Dismiss to hide the toast", () => !document.querySelector("#toast.visible"), undefined, RENDER_MS);
  await consent14446(page);

  // The fictional client's own name, then Form 14446 signed with it.
  await railJump(page, "about.you");
  await page.locator("#field-client-tp_first_name").fill(CLIENT.first);
  await page.locator("#field-client-tp_last_name").fill(CLIENT.last);
  const signature = await sign14446(page);
  assert.equal(signature, `${CLIENT.first} ${CLIENT.last}`, "Form 14446 does not print the client's name");

  // 1.6: the 2026 wording of the two-states question.
  await railJump(page, "about.situation");
  const situation = await formText(page);
  assert.ok(situation.includes(TWO_STATES), `the 2026 form does not ask "${TWO_STATES}"`);
  assert.doesNotMatch(situation, /live or work in two or more states/i, "the 2025 wording is still asked");
  seen.twoStates = TWO_STATES;
  await chooseAnswer(page, "multi_state", "yes");

  // Self-employment, with the 2026 gig follow-up.
  await railJump(page, "income.business");
  assert.equal(await page.locator("#field-client-inc_gig-yes").count(), 0, "inc_gig shown before self-employment is yes");
  await chooseAnswer(page, "inc_self_employed", "yes");
  await chooseAnswer(page, "inc_self_employed_prior_loss", "no");
  await chooseAnswer(page, "inc_gig", "yes");

  // No energy-efficient improvements in 2026.
  await railJump(page, "expenses.events");
  assert.equal(await page.locator('[id^="field-client-evt_energy"]').count(), 0, "the 2026 form asks evt_energy");
  assert.doesNotMatch(await formText(page), /energy/i, "the 2026 form asks about energy improvements");
  seen.energyAsked = false;

  // Refund and balance due: no Check by mail; Other with its specify text.
  await railJump(page, "refund.payment");
  assert.equal(await page.locator('[id^="field-client-refund_method-check"]').count(), 0, "Check by mail is offered");
  assert.doesNotMatch(await formText(page), /Check by mail/, "Check by mail is offered");
  seen.paymentOptions = await page.evaluate(() =>
    [...document.querySelectorAll('input[type="radio"][name="field-client-payment_method"]')].map((radio) => radio.value),
  );
  await chooseAnswer(page, "payment_method", "other");
  await page.locator("#field-client-payment_method_other").waitFor({ state: "visible", timeout: RENDER_MS });
  await page.locator("#field-client-payment_method_other").fill(PAY_OTHER);

  // Form 15080: consent, signed with the client's name.
  await railJump(page, "refund.consent");
  await chooseAnswer(page, "gcf_consent", "yes");
  await page.locator("#field-client-gcf_tp_signature").waitFor({ state: "visible", timeout: RENDER_MS });
  await waitForQuiet(page);
  await page.locator("#field-client-gcf_tp_signature").fill(signature);
  await page.keyboard.press("Tab");

  // No alerts, the gate, the box, Submit.
  await railJump(page, "review.check");
  await waitForQuiet(page);
  assert.equal(
    await page.locator(".alerts-block .alert-item").count(),
    0,
    `the 2026 intake still has alerts: ${await page.locator(".alerts-block").innerText().catch(() => "")}`,
  );
  await continueToSubmit(page);
  await tickBox(page, "field-confirmed");
  await clickCaseActionUntil(page, "SUBMIT", {
    ready: HAS_BADGE,
    arg: "Sent to PCDC",
    what: 'a badge reading "Sent to PCDC"',
    tries: 1,
  });
  return { signature, seen };
}

/**
 * One draft from the case page's buttons: the form file it fetched, and the
 * PDF read in its own tab.
 */
async function downloadDraft(staff, form) {
  const fetched = [];
  const onResponse = (response) => {
    const { pathname } = new URL(response.url());
    if (pathname.startsWith("/src/forms/")) fetched.push(response);
  };
  staff.on("response", onResponse);
  try {
    await waitForQuiet(staff);
    const opened = staff.waitForEvent("popup", { timeout: CLICK_MS });
    await staff
      .locator(`#case-panel-intake [data-action="view-draft"]:not([data-draft])[data-form="${form}"]`)
      .click({ timeout: CLICK_MS });
    const popup = await opened;
    const bytes = await draftBytes(popup);
    await popup.close();
    return { bytes, fetched };
  } finally {
    staff.off("response", onResponse);
  }
}

test("tax year 2026: a client's intake and the staff drafts in English, 简体 and 繁體", { timeout: TEST_TIMEOUT_MS }, async (t) => {
  const fixture = await createBrowserFixture();
  const evidence = {};
  try {
    const db = fixture.database;
    await startSeason2027(db);
    const engine = await fixture.launch("chrome");
    evidence.chrome = engine.version;
    try {
      const applicant = fixture.actor("applicantA");
      const client = await engine.newPage();
      let reference = null;
      let caseId = null;

      await t.test("the client fills the 2026 intake and submits it", async () => {
        await loginTestUser({ page: client.page, actor: applicant, fixture });
        reference = await startApplication(client.page);
        const { seen } = await fillIntake2026(client.page);
        evidence.client = seen;
        assert.deepEqual(seen.paymentOptions, ["bank_account", "other"], "the 2026 balance-due options");
        const { rows } = await db.sql(
          `select c.id, c.stage, c.answers, vitally_private.case_tax_year(c) as tax_year
             from public.cases c where c.workspace_id=$1 and c.reference=$2`,
          [db.workspaceId, reference],
        );
        assert.equal(rows.length, 1, "the submitted case is not in the run's workspace");
        const [row] = rows;
        caseId = row.id;
        assert.equal(Number(row.tax_year), TAX_YEAR, "the case does not file tax year 2026");
        assert.equal(row.stage, "received");
        const picked = Object.fromEntries(
          ["tp_first_name", "tp_last_name", "multi_state", "inc_self_employed", "inc_gig", "payment_method",
            "payment_method_other", "gcf_consent", "gcf_tp_signature"].map((key) => [key, row.answers[key]]),
        );
        assert.deepEqual(picked, {
          tp_first_name: CLIENT.first,
          tp_last_name: CLIENT.last,
          multi_state: "yes",
          inc_self_employed: "yes",
          inc_gig: "yes",
          payment_method: "other",
          payment_method_other: PAY_OTHER,
          gcf_consent: "yes",
          gcf_tp_signature: `${CLIENT.first} ${CLIENT.last}`,
        });
        assert.equal(row.answers.evt_energy, undefined, "a 2026 case holds evt_energy");
        assert.deepEqual(client.pageErrors, []);
      });

      await t.test("the Site Coordinator downloads the 2026 draft in English, 简体 and 繁體", async () => {
        assert.ok(caseId, "no submitted case to open");
        const office = await engine.newPage();
        try {
          await loginTestUser({
            page: office.page,
            actor: fixture.actor("siteCoordinator"),
            fixture,
            heading: OFFICE_BOARD_HEADING,
          });
          const staff = office.page;
          await staff
            .locator('tr.queue-row[data-kind="intake"]')
            .filter({ hasText: reference })
            .first()
            .waitFor({ state: "visible", timeout: ARRIVAL_MS });
          await openCaseByReference(staff, reference);
          await waitForBadge(staff, "Screening in progress");
          await openCaseTab(staff, "intake");
          await waitFor(
            staff,
            "the three draft 13614-C buttons",
            () => document.querySelectorAll('#case-panel-intake [data-action="view-draft"]:not([data-draft])').length === 3,
            undefined,
            RENDER_MS,
          );

          evidence.drafts = {};
          for (const form of FORMS) {
            const { bytes, fetched } = await downloadDraft(staff, form);
            const file = FORM_FILES[TAX_YEAR][form];
            assert.deepEqual(
              fetched.map((response) => new URL(response.url()).pathname),
              [`/${file}`],
              `the ${form} draft was not built from ${file}`,
            );
            const template = await fetched[0].body();
            assert.equal(
              createHash("sha256").update(template).digest("hex"),
              FORM_SHA256[TAX_YEAR][form],
              `the served ${file} is not the pinned Rev. 10-2026 form`,
            );
            assert.equal(bytes.subarray(0, 5).toString("latin1"), "%PDF-");

            const map = FIELD_MAPS[TAX_YEAR].forms[form];
            const names = {
              gigYes: PREFIX + map.yesNo.inc_gig[0],
              gigNo: PREFIX + map.yesNo.inc_gig[1],
              balanceOther: PREFIX + map.choice.payment_method.other,
              balanceBank: PREFIX + map.choice.payment_method.bank_account,
              twoStatesYes: PREFIX + map.yesNo.multi_state[0],
              twoStatesNo: PREFIX + map.yesNo.multi_state[1],
              specify: PREFIX + map.text.payment_method_other[0],
              signature: PREFIX + map.consent.gcf_tp_signature[0],
            };
            const known = new Set(draftFieldNames(form, TAX_YEAR));
            for (const name of Object.values(names)) assert.ok(known.has(name), `${name} is not a ${form} draft field`);
            assert.ok(consentFields(form, TAX_YEAR).includes(names.signature), "the signature is not a Form 15080 box");

            const draft = await readFlattenedDraft(bytes, template);
            assert.equal(draft.hasFields, false, `the ${form} draft is not flattened`);
            const read = {
              gigYes: draft.checked(names.gigYes),
              gigNo: draft.checked(names.gigNo),
              balanceOther: draft.checked(names.balanceOther),
              balanceBank: draft.checked(names.balanceBank),
              twoStatesYes: draft.checked(names.twoStatesYes),
              twoStatesNo: draft.checked(names.twoStatesNo),
              specify: draft.texts(names.specify),
              signature: draft.texts(names.signature),
            };
            assert.deepEqual(
              read,
              {
                gigYes: true,
                gigNo: false,
                balanceOther: true,
                balanceBank: false,
                twoStatesYes: true,
                twoStatesNo: false,
                specify: [PAY_OTHER],
                signature: [`${CLIENT.first} ${CLIENT.last}`],
              },
              `the ${form} draft`,
            );
            evidence.drafts[form] = { file, pages: draft.pages, size: bytes.length };
          }
          assert.deepEqual(office.pageErrors, []);
          assert.deepEqual(office.errors.map(redactAddresses), []);
        } finally {
          await office.context.close();
        }
      });

      await client.context.close();
    } finally {
      await engine.close();
    }
  } finally {
    t.diagnostic(`evidence ${JSON.stringify(evidence)}`);
    await fixture.close();
  }
});

// The site-response guard (design D11): a 404 or 500 the site answered fails here.
test("no response from the site failed", () => {
  assert.deepEqual(siteFailures, [], `the site answered:\n${describeSiteFailures()}`);
});
