import test from "node:test";
import assert from "node:assert/strict";
import {
  createDatabaseFixture,
  applyArgs,
  rejected,
  PREPARER,
} from "./support/database-fixture.mjs";
import { INTAKE_VALUE_CASES, VALUE_CASES_TAX_YEAR } from "./support/intake-value-cases.mjs";
import { completeAnswers, member } from "./support/complete-answers.mjs";
import CATALOGUE_SOURCE from "../src/intake-catalogue-data.mjs";
import {
  catalogueFor,
  checkValue,
  isAnswered,
  isVisible,
  missingToSubmit,
  substepsFor,
  withTaxYear,
} from "../src/intake-catalogue.mjs";

// Part 4a, Task 3 (docs/superpowers/specs/2026-09-29-intake-catalogue-design.md §3):
// versions, the field table, version-2 SAVE_ANSWERS / SUBMIT, and case_contacts.

// The catalogue at the fresh workspaces' tax year, 2025 (season 2026, 068 D8),
// for the browser-side helpers; the field table holds the raw catalogue, with
// {taxYear: n} offsets (make-tax-year-follow-season).
const CATALOGUE = catalogueFor(VALUE_CASES_TAX_YEAR);
const topOf = (catalogue) =>
  catalogue.steps.flatMap((step) =>
    step.sections.flatMap((section) =>
      section.questions.map((question) => ({ ...question, step: step.n })),
    ),
  );
const TOP = topOf(CATALOGUE);
const byId = new Map(TOP.map((question) => [question.id, question]));

// sampleValue, member and completeAnswers: tests/support/complete-answers.mjs.

const caseRow = async (f, caseId) =>
  (await f.sql("select * from public.cases where id=$1", [caseId])).rows[0];
const contactRow = async (f, caseId) =>
  (await f.sql("select * from public.case_contacts where case_id=$1", [caseId]))
    .rows[0];
// A case created empty, as every version-2 case is; the fixture's workspaces
// keep the column default, 2.
const v2Case = (f, actor = f.applicantA, options = {}) =>
  f.createCase(actor, crypto.randomUUID(), { answers: {}, ...options });
const save = (f, caseId, answers, actor = f.applicantA) =>
  f.act(actor, caseId, "SAVE_ANSWERS", { answers });

test("version-2 intake: versions, answers, submit and contacts", async (t) => {
  const f = await createDatabaseFixture();
  try {
    await t.test("a case takes its workspace's default version", async () => {
      const v2 = await v2Case(f);
      assert.equal((await caseRow(f, v2.caseId)).intake_version, 2);
      assert.equal(
        (
          await f.sql(
            "select default_intake_version from public.workspaces where id=$1",
            [f.workspaceId],
          )
        ).rows[0].default_intake_version,
        2,
      );
    });

    await t.test("a version-2 case starts empty", async () => {
      await assert.rejects(
        f.createCase(f.applicantA, crypto.randomUUID(), {
          answers: { tp_first_name: "Mei" },
        }),
        rejected("VALIDATION"),
      );
      const empty = await f.createCase(f.applicantA, crypto.randomUUID(), {
        answers: {},
      });
      assert.deepEqual((await caseRow(f, empty.caseId)).answers, {});
    });

    await t.test("a case's version never changes", async () => {
      const v2 = await v2Case(f);
      await assert.rejects(
        f.sql("update public.cases set intake_version=1 where id=$1", [v2.caseId]),
        rejected("VALIDATION"),
      );
    });

    await t.test("a bad payload answers VALIDATION before any stage check", async () => {
      // A received case refuses a bad key or value as VALIDATION and a good one
      // as INVALID_TRANSITION, so the answer check still runs first.
      const v2 = await v2Case(f);
      await save(f, v2.caseId, completeAnswers());
      await f.act(f.applicantA, v2.caseId, "SUBMIT", { confirmed: true });
      await assert.rejects(
        save(f, v2.caseId, { notAnAnswer: "x" }),
        rejected("VALIDATION"),
      );
      await assert.rejects(
        save(f, v2.caseId, { tp_dob: "1980-02-30" }),
        rejected("VALIDATION"),
      );
      await assert.rejects(
        save(f, v2.caseId, { tp_dob: "1980-02-03" }),
        rejected("INVALID_TRANSITION"),
      );
    });

    await t.test("version-2 SAVE_ANSWERS refuses unknown keys and bad values", async () => {
      const { caseId } = await v2Case(f);
      const bad = [
        { firstName: "Mei" },
        { "hh.dob": "1980-01-02" },
        { tp_first_name: "x".repeat(201) },
        { additional_notes: "x".repeat(5001) },
        { marital_status: "complicated" },
        { tp_dob: "1980-13-01" },
        { tp_dob: "02/03/1980" },
        { us_citizen: ["none", "me"] },
        { us_citizen: ["me", "me"] },
        { multi_state: "not_sure_at_all" },
        { hh: [member({ months_lived: "13" })] },
        { hh: [{ ...member(), nickname: "Bo" }] },
        { hh: Array.from({ length: 11 }, () => member()) },
        { hh: ["Bo"] },
        { hh: { first_name: "Bo" } },
        // Every member needs a well-formed id, and no two share one.
        { hh: [{ first_name: "A" }] },
        { hh: [member({ member_id: "" })] },
        { hh: [member({ member_id: null })] },
        { hh: [member({ member_id: "XYZ" })] },
        { hh: [member({ member_id: "0123456789abcdef0123456789abcde" })] },
        { hh: [member({ member_id: "0123456789ABCDEF0123456789ABCDEF" })] },
        { hh: [member({ member_id: "0123456789abcdef0123456789abcdef" }), member({ member_id: "0123456789abcdef0123456789abcdef" })] },
        { tp_phone: "555-0100" },
        { email: "a@b@c" },
        { addr_zip: "1910" },
        { tp_first_name: 42 },
        { best_contact_time: ["whenever"] },
      ];
      const before = await caseRow(f, caseId);
      for (const answers of bad)
        await assert.rejects(
          save(f, caseId, answers),
          rejected("VALIDATION"),
          JSON.stringify(answers).slice(0, 80),
        );
      const after = await caseRow(f, caseId);
      assert.equal(after.revision, before.revision);
      assert.deepEqual(after.answers, {});
      assert.equal(await contactRow(f, caseId), undefined);
    });

    await t.test("a household with distinct member ids is accepted", async () => {
      const { caseId } = await v2Case(f);
      const people = [
        { member_id: "0123456789abcdef0123456789abcdef", first_name: "A" },
        { member_id: "fedcba9876543210fedcba9876543210", first_name: "B" },
      ];
      await save(f, caseId, { hh: people });
      assert.deepEqual((await caseRow(f, caseId)).answers, { hh: people });
    });

    await t.test("a valid structured set is stored exactly, and null clears a key", async () => {
      const { caseId } = await v2Case(f);
      const answers = {
        tp_first_name: "Mei",
        tp_dob: "1980-02-29",
        marital_status: "married",
        us_citizen: ["me", "spouse"],
        multi_state: "not_sure",
        has_household_members: "yes",
        hh: [member({ first_name: "Bo", months_lived: "12" }), member({ dob: "" })],
        inc_wages_job_count: "2",
      };
      await save(f, caseId, answers);
      assert.deepEqual((await caseRow(f, caseId)).answers, answers);
      await save(f, caseId, {
        tp_first_name: null,
        inc_wages_job_count: "  ",
        us_citizen: [],
        // No-break spaces are blank to JavaScript's trim, so this clears too.
        tp_dob: "\u00A0\u00A0",
        tp_last_name: "Lin",
      });
      const {
        tp_first_name: _first,
        inc_wages_job_count: _count,
        us_citizen: _citizen,
        tp_dob: _dob,
        ...rest
      } = answers;
      assert.deepEqual((await caseRow(f, caseId)).answers, {
        ...rest,
        tp_last_name: "Lin",
      });
      const [event] = (
        await f.sql(
          "select detail from public.case_events where case_id=$1 and action='SAVE_ANSWERS' order by created_at desc,id limit 1",
          [caseId],
        )
      ).rows;
      assert.deepEqual(event.detail, {
        fields: ["inc_wages_job_count", "tp_dob", "tp_first_name", "tp_last_name", "us_citizen"],
      });
    });

    await t.test("the answers size cap is 64 KB of stored text", async () => {
      const full = completeAnswers({
        has_household_members: "yes",
        hh: Array.from({ length: 10 }, () => member()),
        additional_notes: "x".repeat(5000),
      });
      const within = async (value) =>
        (
          await f.sql("select vitally_private.answers_within_limit($1::jsonb) as ok", [
            JSON.stringify(value),
          ])
        ).rows[0].ok;
      assert.equal(await within(full), true);
      assert.equal(await within({ x: "x".repeat(70000) }), false);
    });

    await t.test("contact fields land in case_contacts, never in answers", async () => {
      const { caseId } = await v2Case(f);
      await save(f, caseId, {
        tp_first_name: "Mei",
        tp_phone: "(215) 555-0100",
        best_contact_time: ["weekday_morning", "weekend"],
        best_contact_note: "After 5pm",
      });
      assert.deepEqual((await caseRow(f, caseId)).answers, { tp_first_name: "Mei" });
      let contact = await contactRow(f, caseId);
      assert.equal(contact.workspace_id, f.workspaceId);
      assert.equal(contact.phone, "2155550100");
      assert.equal(contact.spouse_phone, null);
      assert.deepEqual(contact.best_contact_time, ["weekday_morning", "weekend"]);
      assert.equal(contact.best_contact_note, "After 5pm");
      // A later save changes only the contact keys it names; null clears.
      await save(f, caseId, { sp_phone: "215.555.0199", best_contact_note: null });
      contact = await contactRow(f, caseId);
      assert.equal(contact.phone, "2155550100");
      assert.equal(contact.spouse_phone, "2155550199");
      assert.deepEqual(contact.best_contact_time, ["weekday_morning", "weekend"]);
      assert.equal(contact.best_contact_note, null);
      assert.deepEqual((await caseRow(f, caseId)).answers, { tp_first_name: "Mei" });
      await assert.rejects(save(f, caseId, { tp_phone: "555-0100" }), rejected("VALIDATION"));
      assert.equal((await contactRow(f, caseId)).phone, "2155550100");
    });

    await t.test("version-2 SUBMIT checks required, visible fields only", async () => {
      const empty = await v2Case(f);
      await assert.rejects(
        f.act(f.applicantA, empty.caseId, "SUBMIT", { confirmed: true }),
        rejected("VALIDATION"),
      );

      const complete = completeAnswers();
      // Married-only required fields are hidden for a single filer and absent.
      const hidden = TOP.filter(
        (q) =>
          q.required &&
          (q.showIf ?? []).some((c) => c.field === "marital_status" && c.value === "married"),
      );
      assert.ok(hidden.length > 0);
      for (const question of hidden) assert.ok(!(question.id in complete), question.id);
      assert.equal(complete.inc_self_employed, "yes");

      const { caseId } = await v2Case(f);
      // Without the phone (a contact field) the case is incomplete.
      const { tp_phone: phone, ...withoutPhone } = complete;
      await save(f, caseId, withoutPhone);
      await assert.rejects(
        f.act(f.applicantA, caseId, "SUBMIT", { confirmed: true }),
        rejected("VALIDATION"),
      );
      await save(f, caseId, { tp_phone: phone });
      await f.act(f.applicantA, caseId, "SUBMIT", { confirmed: true });
      const row = await caseRow(f, caseId);
      assert.equal(row.stage, "received");
      assert.ok(row.client_number > 0);
      const [event] = (
        await f.sql(
          "select detail from public.case_events where case_id=$1 and action='SUBMIT'",
          [caseId],
        )
      ).rows;
      assert.equal(event.detail.clientNumber, row.client_number);
    });

    await t.test("a household member missing a required field blocks SUBMIT", async () => {
      const { dob: _dob, ...noDob } = member();
      const answers = completeAnswers(
        { has_household_members: "yes", hh: [noDob] },
        { complete: false },
      );
      assert.deepEqual(missingToSubmit(2, answers, {}).includes("hh[0].dob"), true);
      const { caseId } = await v2Case(f);
      await save(f, caseId, answers);
      await assert.rejects(
        f.act(f.applicantA, caseId, "SUBMIT", { confirmed: true }),
        rejected("VALIDATION"),
      );
      await save(f, caseId, { hh: [member()] });
      await f.act(f.applicantA, caseId, "SUBMIT", { confirmed: true });
      assert.equal((await caseRow(f, caseId)).stage, "received");
    });

    await t.test("Form 15080: consent needs the signatures, whoever fills the application", async () => {
      const signedSingle = completeAnswers({ gcf_consent: "yes" });
      assert.equal(signedSingle.gcf_tp_signature, "Sample");
      const { gcf_tp_signature: _tp, ...noPrimary } = signedSingle;
      const signedMarried = completeAnswers({ marital_status: "married", gcf_consent: "yes" });
      assert.equal(signedMarried.gcf_sp_signature, "Sample");
      const { gcf_sp_signature: _sp, ...noSpouse } = signedMarried;
      const declined = completeAnswers({ gcf_consent: "no" });
      assert.equal("gcf_tp_signature" in declined, false);

      const submitted = async (answers, actor = f.applicantA, options = {}) => {
        const { caseId } = await v2Case(f, actor, options);
        await save(f, caseId, answers, actor);
        await f.act(actor, caseId, "SUBMIT", { confirmed: true });
        return caseId;
      };
      await assert.rejects(submitted(noPrimary), rejected("VALIDATION"));
      await assert.rejects(submitted(noSpouse), rejected("VALIDATION"));
      for (const answers of [signedSingle, signedMarried, declined])
        assert.equal((await caseRow(f, await submitted(answers))).stage, "received");

      // An office-filled application meets the same rule (act_submit runs intake_missing for both).
      const byOffice = (answers) => submitted(answers, f.siteCoordinator, { mode: "assisted" });
      await assert.rejects(byOffice(noPrimary), rejected("VALIDATION"));
      assert.equal((await caseRow(f, await byOffice(signedSingle))).stage, "screening");
    });

    await t.test("a household member's middle name is saved", async () => {
      const { caseId } = await v2Case(f);
      await save(f, caseId, { has_household_members: "yes", hh: [member({ middle_name: "Mei" })] });
      assert.equal((await caseRow(f, caseId)).answers.hh[0].middle_name, "Mei");
    });

    await t.test("contacts are visible to the owner, and to staff past a private draft", async () => {
      const readContacts = async (client, caseId) => {
        const { data, error } = await client
          .from("case_contacts")
          .select("*")
          .eq("case_id", caseId);
        assert.equal(error, null);
        return data;
      };
      const { caseId } = await v2Case(f);
      await save(f, caseId, { tp_phone: "2155550100" });
      assert.equal((await readContacts(f.applicantA, caseId)).length, 1);
      assert.deepEqual(await readContacts(f.applicantB, caseId), []);
      assert.deepEqual(await readContacts(f.siteCoordinator, caseId), []);
      await save(f, caseId, completeAnswers());
      await f.act(f.applicantA, caseId, "SUBMIT", { confirmed: true });
      const [seen] = await readContacts(f.siteCoordinator, caseId);
      assert.equal(seen.phone, "2155550100");
      assert.deepEqual(await readContacts(f.applicantB, caseId), []);

      const assisted = await v2Case(f, f.siteCoordinator, {
        mode: "assisted",
      });
      await save(f, assisted.caseId, { tp_phone: "2155550111" }, f.siteCoordinator);
      const [assistedRow] = await readContacts(f.siteCoordinator, assisted.caseId);
      assert.equal(assistedRow.phone, "2155550111");
      assert.deepEqual(await readContacts(f.applicantA, assisted.caseId), []);
    });

    await t.test("a replayed version-2 save does not write twice", async () => {
      const { caseId } = await v2Case(f);
      const args = applyArgs({
        caseId,
        revision: 1,
        type: "SAVE_ANSWERS",
        payload: { answers: { tp_phone: "2155550100", tp_first_name: "Mei" } },
      });
      const first = await f.applicantA.rpc("vitally_apply_action", args);
      assert.equal(first.error, null);
      const again = await f.applicantA.rpc("vitally_apply_action", args);
      assert.deepEqual(again.data, first.data);
      assert.equal(Number((await caseRow(f, caseId)).revision), 2);
    });

    await t.test("hh.member_id is an optional id field, and the sub-step table matches the catalogue", async () => {
      const [idField] = (
        await f.sql(
          "select type, required_to_submit from vitally_private.intake_fields where version=2 and field_id='hh.member_id'",
        )
      ).rows;
      assert.deepEqual(idField, { type: "id", required_to_submit: false });
      const rows = (
        await f.sql(
          "select id, step from vitally_private.intake_substeps where version=2 order by position",
        )
      ).rows;
      assert.deepEqual(
        rows,
        substepsFor(2).map((sub) => ({ id: sub.id, step: sub.step.n })),
      );
      // A member with every required field never has a missing member_id.
      const missing = (
        await f.sql(
          "select vitally_private.intake_missing(2::smallint, $1::jsonb, '{}'::jsonb, 2025) as missing",
          [JSON.stringify(completeAnswers({ has_household_members: "yes", hh: [member(), member()] }))],
        )
      ).rows[0].missing;
      assert.equal(missing.some((id) => id.includes("member_id")), false);
    });

    await t.test("the field table matches the catalogue", async () => {
      const expected = [];
      // A bound is a number, or {taxYear: n} stored as its offset.
      const fixed = (bound) => (typeof bound === "number" ? bound : null);
      const offset = (bound) => bound?.taxYear ?? null;
      // Option ranges (070): value → {from, to}, null when no option has one.
      const ranges = (options) => {
        const limited = (options ?? []).filter((o) => o.taxYears);
        return limited.length ? Object.fromEntries(limited.map((o) => [o.value, o.taxYears])) : null;
      };
      for (const question of topOf(CATALOGUE_SOURCE)) {
        expected.push({
          field_id: question.id,
          type: question.type,
          options: question.options ? question.options.map((o) => o.value) : null,
          required_to_submit: question.required,
          show_if: question.showIf ?? [],
          step: question.step,
          group_id: null,
          min_value: fixed(question.min),
          max_value: fixed(question.max),
          min_tax_year_offset: offset(question.min),
          max_tax_year_offset: offset(question.max),
          option_tax_years: ranges(question.options),
          sensitive: question.type === "phone",
        });
        for (const field of question.fields ?? [])
          expected.push({
            field_id: `${question.id}.${field.id}`,
            type: field.type,
            options: field.options ? field.options.map((o) => o.value) : null,
            required_to_submit: field.required,
            show_if: field.showIf ?? [],
            step: question.step,
            group_id: question.id,
            min_value: fixed(field.min),
            max_value: fixed(field.max),
            min_tax_year_offset: offset(field.min),
            max_tax_year_offset: offset(field.max),
            option_tax_years: ranges(field.options),
            sensitive: field.type === "phone",
          });
      }
      const actual = (
        await f.sql(
          `select field_id,type,options,required_to_submit,show_if,step,group_id,min_value,max_value,min_tax_year_offset,max_tax_year_offset,option_tax_years,sensitive
             from vitally_private.intake_fields where version=2 order by field_id`,
        )
      ).rows;
      const sort = (list) => list.toSorted((a, b) => (a.field_id < b.field_id ? -1 : 1));
      assert.deepEqual(sort(actual), sort(expected));
      // The catalogue limits some options and questions to tax years (#42).
      assert.deepEqual(actual.find((row) => row.field_id === "refund_method").option_tax_years, { check: { to: 2025 } });
      assert.ok(actual.find((row) => row.field_id === "inc_gig").show_if.some((c) => c.op === "taxYear" && c.from === 2026));
      const sensitive = actual.filter((row) => row.sensitive).map((row) => row.field_id);
      assert.deepEqual(sensitive.toSorted(), ["sp_phone", "tp_phone"]);
      // The loader stores each question's own options; the browser checks
      // `who` against fixedOptions. They must be the same list.
      const who = CATALOGUE.fixedOptions.who.options.map((o) => o.value);
      const whoRows = actual.filter((row) => row.type === "who");
      assert.ok(whoRows.length > 0);
      for (const row of whoRows) assert.deepEqual(row.options, who, row.field_id);
      assert.deepEqual(
        (
          await f.sql(
            "select distinct version from vitally_private.intake_fields order by version",
          )
        ).rows.map((row) => row.version),
        [2],
      );
    });

    await t.test("the server's value check and missing list mirror the browser's", async () => {
      // The contract table (spec §6) is the one list: its `sql` column is the
      // server's result, and tests/intake-catalogue.test.mjs checks `js`.
      for (const row of INTAKE_VALUE_CASES) {
        const found = (
          await f.sql(
            "select vitally_private.check_intake_value(f, $2::jsonb, $3::int) as ok from vitally_private.intake_fields f where version=2 and group_id is null and field_id=$1",
            [row.field, JSON.stringify(row.value), VALUE_CASES_TAX_YEAR],
          )
        ).rows;
        assert.equal(found.length, 1, `one top-level field ${row.field}`);
        assert.equal(found[0].ok, row.sql, `${row.field} ${JSON.stringify(row.value).slice(0, 60)}`);
      }
      // Impossible dates are rejected on both sides, not merely alike.
      for (const value of ["2025-13-01", "2025-00-10", "2025-01-00", "2025-02-29"]) {
        const server = (
          await f.sql(
            "select vitally_private.check_intake_value(i, $1::jsonb, 2025) as ok from vitally_private.intake_fields i where version=2 and field_id='tp_dob'",
            [JSON.stringify(value)],
          )
        ).rows[0].ok;
        assert.equal(server, false, value);
        assert.notEqual(checkValue(byId.get("tp_dob"), value), null, value);
      }
      // "Answered" is JavaScript's trim on both sides, every whitespace included.
      const blanks = [
        "  ",
        "\uFEFF",
        " \u3000 ",
        "\u00A0\u00A0",
        "\t\n\v\f\r",
        "\u1680\u2000\u200A\u2028\u2029\u202F\u205F",
        "\u200B",
        "x",
        "",
      ];
      for (const value of blanks) {
        const server = (
          await f.sql("select vitally_private.intake_answered($1::jsonb) as answered", [
            JSON.stringify(value),
          ])
        ).rows[0].answered;
        assert.equal(server, isAnswered(value), JSON.stringify(value));
      }
      const sets = [
        [{ ...completeAnswers(), tp_first_name: "\u00A0\u00A0" }, {}],
        [{ ...completeAnswers(), tp_last_name: " \u3000 " }, {}],
        [{}, {}],
        [completeAnswers(), {}],
        [completeAnswers({ marital_status: "married" }), {}],
        [completeAnswers({ irs_language_pref: ["me"] }), {}],
        [completeAnswers({ has_household_members: "yes", hh: [{}, member()] }, { complete: false }), {}],
        [completeAnswers({ has_household_members: "yes", hh: [] }, { complete: false }), {}],
        [(({ tp_phone: _p, ...rest }) => rest)(completeAnswers()), { tp_phone: "2155550100" }],
        [(({ tp_phone: _p, ...rest }) => rest)(completeAnswers()), {}],
        [{ gcf_consent: "yes", marital_status: "married", gcf_sp_signature: "Mei" }, {}],
        [{ gcf_consent: "yes" }, {}],
        [{ gcf_consent: "yes", marital_status: "married", gcf_tp_signature: "Mei Lin" }, {}],
        [completeAnswers({ gcf_consent: "no" }), {}],
        [completeAnswers({ has_household_members: "yes", hh: [(({ middle_name: _m, ...rest }) => rest)(member())] }), {}],
        [completeAnswers({ marital_status: "widowed", spouse_death_year: "2025", sp_first_name: "Wei", sp_dob: "1960-02-03", sp_job_title: "Retired" }), {}],
        [completeAnswers({ marital_status: "widowed", spouse_death_year: "2024" }), {}],
        [completeAnswers({ marital_status: "widowed", spouse_death_year: "2015" }), {}],
        [completeAnswers({ marital_status: "widowed", spouse_death_year: "2025", gcf_consent: "yes", gcf_tp_signature: "Mei Lin" }), {}],
      ];
      for (const [answers, contact] of sets) {
        const server = (
          await f.sql(
            "select vitally_private.intake_missing(2::smallint, $1::jsonb, $2::jsonb, 2025) as missing",
            [JSON.stringify(answers), JSON.stringify(contact)],
          )
        ).rows[0].missing;
        assert.deepEqual(
          server.toSorted(),
          withTaxYear(VALUE_CASES_TAX_YEAR, () => missingToSubmit(2, answers, contact)).toSorted(),
          JSON.stringify(answers).slice(0, 80),
        );
      }
    });

    await t.test("intake_visible reads show-if against answers and contacts", async () => {
      const visible = async (id, answers, contact = {}) =>
        (
          await f.sql(
            "select vitally_private.intake_visible(2::smallint, $1, $2::jsonb, $3::jsonb, 2025) as shown",
            [id, JSON.stringify(answers), JSON.stringify(contact)],
          )
        ).rows[0].shown;
      assert.equal(await visible("sp_first_name", { marital_status: "never_married" }), false);
      assert.equal(await visible("sp_first_name", { marital_status: "married" }), true);
      assert.equal(await visible("sp_first_name", {}), false);
      assert.equal(await visible("tp_first_name", {}), true);
      assert.equal(await visible("irs_language", { irs_language_pref: ["none"] }), false);
      assert.equal(await visible("irs_language", { irs_language_pref: ["me"] }), true);
      assert.equal(await visible("irs_language", {}), false);
      const signed = { gcf_consent: "yes", marital_status: "married" };
      assert.equal(await visible("gcf_sp_date", { ...signed, gcf_sp_signature: "\u00A0" }), false);
      assert.equal(await visible("gcf_sp_date", { ...signed, gcf_sp_signature: "Mei" }), true);
      assert.equal(await visible("gcf_sp_date", { gcf_sp_signature: "Mei" }), false);
      assert.equal(await visible("gcf_sp_date", { ...signed, gcf_consent: "no", gcf_sp_signature: "Mei" }), false);
      for (const [id, answers] of [
        ["sp_first_name", { marital_status: "married" }],
        ["irs_language", { irs_language_pref: ["none"] }],
        ["gcf_sp_date", { ...signed, gcf_sp_signature: "\u00A0" }],
        ["gcf_sp_date", { ...signed, gcf_sp_signature: "Mei" }],
        ["gcf_sp_date", { gcf_sp_signature: "Mei" }],
      ])
        assert.equal(await visible(id, answers), isVisible(byId.get(id), answers), id);
    });

    await t.test("intake_holds reads gte, lte and any as the browser does (add-widowed-spouse-rules)", async () => {
      const holds = async (showIf, answers) =>
        (
          await f.sql("select vitally_private.intake_holds($1::jsonb, $2::jsonb, 2025) as held", [
            JSON.stringify(showIf),
            JSON.stringify(answers),
          ])
        ).rows[0].held;
      const year = (op, value) => ({ field: "y", op, value });
      const pick = { op: "any", groups: [[{ field: "m", op: "eq", value: "a" }], [{ field: "m", op: "eq", value: "b" }, year("gte", 2025)]] };
      const cases = [
        [[year("gte", 2023)], {}, false],
        [[year("gte", 2023)], { y: "" }, false],
        [[year("gte", 2023)], { y: "abcd" }, false],
        [[year("gte", 2023)], { y: 2024 }, false],
        [[year("gte", 2023)], { y: ["2024"] }, false],
        [[year("gte", 2023)], { y: "2022" }, false],
        [[year("gte", 2023)], { y: "2023" }, true],
        [[year("lte", 2025)], { y: "2025" }, true],
        [[year("lte", 2025)], { y: "2205" }, false],
        [[year("gte", 2023)], { y: "02025" }, false],
        // No padded year row: the server never stores a padded value (the save
        // trims it, check_intake_value refuses it); the browser's reading of
        // one is pinned by the unit test in tests/intake-catalogue.test.mjs.
        [[pick], { m: "a" }, true],
        [[pick], { m: "b", y: "2025" }, true],
        [[pick], { m: "b", y: "2024" }, false],
        [[pick], { m: "b" }, false],
        [[pick], { m: "c", y: "2025" }, false],
        [[pick, { field: "z", op: "filled" }], { m: "a" }, false],
      ];
      for (const [showIf, answers, expected] of cases) {
        const label = `${JSON.stringify(showIf)} ${JSON.stringify(answers)}`;
        assert.equal(isVisible({ showIf }, answers), expected, `js ${label}`);
        assert.equal(await holds(showIf, answers), expected, `sql ${label}`);
      }
    });

    await t.test("the spouse questions' visibility follows the two rules on both sides (add-widowed-spouse-rules)", async () => {
      const visible = async (id, answers) =>
        (
          await f.sql("select vitally_private.intake_visible(2::smallint, $1, $2::jsonb, '{}'::jsonb, 2025) as shown", [
            id,
            JSON.stringify(answers),
          ])
        ).rows[0].shown;
      const widowed = (year) => ({ marital_status: "widowed", ...(year === undefined ? {} : { spouse_death_year: year }) });
      const answerSets = [
        widowed(), widowed("abcd"), widowed("2022"), widowed("2023"), widowed("2024"), widowed("2025"), widowed("2205"),
        { marital_status: "married" }, { marital_status: "divorced", spouse_death_year: "2025" },
        { ...widowed("2025"), gcf_consent: "yes" },
      ];
      for (const id of ["sp_first_name", "sp_dob", "sp_job_title", "opt_race_sp", "sp_phone", "gcf_sp_signature"])
        for (const answers of answerSets)
          assert.equal(await visible(id, answers), isVisible(byId.get(id), answers), `${id} ${JSON.stringify(answers)}`);
      assert.equal(await visible("sp_last_name", widowed("2024")), true);
      assert.equal(await visible("sp_job_title", widowed("2024")), false);
      const missing = (
        await f.sql("select vitally_private.intake_missing(2::smallint, $1::jsonb, '{}'::jsonb, 2025) as missing", [
          // completeAnswers fills every visible required question, so drop the last name it filled.
          JSON.stringify((({ sp_last_name: _l, ...rest }) => rest)(completeAnswers({ marital_status: "widowed", spouse_death_year: "2025", sp_first_name: "Wei", sp_dob: "1960-02-03", sp_job_title: "Retired" }))),
        ])
      ).rows[0].missing;
      assert.ok(missing.includes("sp_last_name"), "the server names the late spouse's last name");
    });

    await t.test("the loader refuses a malformed show-if (add-widowed-spouse-rules)", async () => {
      const put = (showIf) =>
        f.sql("select vitally_private.put_intake_field(9::smallint, $1::jsonb, 1::smallint, null)", [
          JSON.stringify({ id: "x", type: "text", showIf }),
        ]);
      for (const showIf of [
        [{ field: "m", op: "gt", value: 1 }],
        [{ op: "any" }],
        [{ op: "any", groups: [] }],
        [{ op: "any", groups: [[]] }],
        [{ op: "any", groups: [{ field: "m", op: "eq", value: "a" }] }],
        [{ op: "any", groups: [[{ field: "m", op: "bogus" }]] }],
        [{ field: "y", op: "gte", value: "2023" }],
        [{ field: "y", op: "lte" }],
        [{ op: "gte", value: 2023 }],
        ["eq"],
      ])
        await assert.rejects(put(showIf), rejected("VALIDATION"), JSON.stringify(showIf));
      const stray = await f.sql("select count(*)::int as n from vitally_private.intake_fields where version = 9");
      assert.equal(stray.rows[0].n, 0);
    });

    // Change add-13614c-rev-10-2026 (#42, design D1, D2), migration 070: the
    // tax-year ranges of the catalogue. Each test moves this file's own
    // workspace and puts its season back.
    const setSeason = (season) =>
      f.sql("update public.workspaces set current_season=$2 where id=$1", [f.workspaceId, season]);
    const startSeason = Number(
      (await f.sql("select current_season from public.workspaces where id=$1", [f.workspaceId])).rows[0].current_season,
    );
    const missingOf = async (caseId) =>
      (
        await f.sql(
          `select vitally_private.intake_missing(c.intake_version, c.answers, coalesce((select jsonb_strip_nulls(jsonb_build_object(
              'tp_phone', k.phone, 'sp_phone', k.spouse_phone, 'best_contact_time', to_jsonb(k.best_contact_time),
              'best_contact_note', k.best_contact_note)) from public.case_contacts k where k.case_id=c.id), '{}'::jsonb),
              vitally_private.case_tax_year(c)) as missing
             from public.cases c where c.id=$1 and c.workspace_id=$2`,
          [caseId, f.workspaceId],
        )
      ).rows[0].missing;

    await t.test("an option until tax year 2025: a season-2027 draft refuses Check by mail, season 2026 accepts it (#42)", async () => {
      try {
        await setSeason(2027);
        const { caseId } = await v2Case(f);
        await assert.rejects(save(f, caseId, { refund_method: "check" }), rejected("VALIDATION"));
        assert.equal((await caseRow(f, caseId)).answers.refund_method, undefined, "the refused save stored nothing");
        await save(f, caseId, { refund_method: "direct_deposit" });
        // An option offered from tax year 2026 only.
        await save(f, caseId, { payment_method: "other" });
        await assert.rejects(save(f, caseId, { payment_method: "mail" }), rejected("VALIDATION"));
        await setSeason(2026);
        const { caseId: older } = await v2Case(f);
        await save(f, older, { refund_method: "check", payment_method: "mail" });
        assert.equal((await caseRow(f, older)).answers.refund_method, "check");
        await assert.rejects(save(f, older, { payment_method: "other" }), rejected("VALIDATION"));
      } finally {
        await setSeason(startSeason);
      }
    });

    await t.test("a question from tax year 2026: gig income is required in season 2027, not in 2026 (#42)", async () => {
      try {
        await setSeason(2027);
        const { inc_gig: _gig, ...noGig } = completeAnswers({ inc_self_employed: "yes" }, { taxYear: 2026 });
        assert.equal(_gig, "no", "the browser asks gig income in tax year 2026");
        const { caseId } = await v2Case(f);
        await save(f, caseId, noGig);
        assert.deepEqual(await missingOf(caseId), ["inc_gig"]);
        await assert.rejects(f.act(f.applicantA, caseId, "SUBMIT", { confirmed: true }), rejected("VALIDATION"));
        await save(f, caseId, { inc_gig: "no" });
        assert.deepEqual(await missingOf(caseId), []);
        await f.act(f.applicantA, caseId, "SUBMIT", { confirmed: true });
        await setSeason(2026);
        const answers = completeAnswers({ inc_self_employed: "yes" });
        assert.equal("inc_gig" in answers, false, "the browser doesn't ask it in tax year 2025");
        const { caseId: older } = await v2Case(f);
        await save(f, older, answers);
        assert.deepEqual(await missingOf(older), []);
        await f.act(f.applicantA, older, "SUBMIT", { confirmed: true });
      } finally {
        await setSeason(startSeason);
      }
    });

    await t.test("a draft holding Check by mail, carried into season 2027: missing at submit, other saves accepted (#42)", async () => {
      try {
        await setSeason(2026);
        const answers = completeAnswers({ inc_self_employed: "no", refund_method: "check" });
        assert.equal(answers.evt_energy, "no", "tax year 2025 asks the energy question");
        const { caseId } = await v2Case(f);
        await save(f, caseId, answers);
        assert.deepEqual(await missingOf(caseId), []);
        await setSeason(2027);
        assert.deepEqual(await missingOf(caseId), ["refund_method"]);
        assert.deepEqual(
          withTaxYear(2026, () => missingToSubmit(2, answers, {})),
          ["refund_method"],
          "the browser names the same question",
        );
        await assert.rejects(f.act(f.applicantA, caseId, "SUBMIT", { confirmed: true }), rejected("VALIDATION"));
        // The browser still sends answers the year doesn't ask (evt_energy), and
        // the phone alone: both are accepted, and nothing stored is rewritten.
        await save(f, caseId, { tp_phone: "2155550101" });
        await save(f, caseId, { evt_energy: "no" });
        assert.equal((await caseRow(f, caseId)).answers.refund_method, "check");
        await save(f, caseId, { refund_method: "direct_deposit" });
        const next = completeAnswers({ ...(await caseRow(f, caseId)).answers }, { taxYear: 2026 });
        await save(f, caseId, next);
        assert.deepEqual(await missingOf(caseId), []);
        await f.act(f.applicantA, caseId, "SUBMIT", { confirmed: true });
      } finally {
        await setSeason(startSeason);
      }
    });

    await t.test("the server's missing list mirrors the browser's in tax year 2026 (#42)", async () => {
      const sets = [
        completeAnswers({}, { taxYear: 2026 }),
        (({ inc_gig: _g, ...rest }) => rest)(completeAnswers({ inc_self_employed: "yes" }, { taxYear: 2026 })),
        { ...completeAnswers({}, { taxYear: 2026 }), refund_method: "check" },
        { ...completeAnswers({}, { taxYear: 2026 }), payment_method: "mail" },
        { ...completeAnswers({}, { taxYear: 2026 }), payment_method: "other" },
        { ...completeAnswers({}, { taxYear: 2026 }), evt_energy: "yes" },
        completeAnswers({ inc_self_employed: "no", refund_method: "check", payment_method: "mail" }),
      ];
      for (const answers of sets)
        for (const year of [2025, 2026]) {
          const server = (
            await f.sql("select vitally_private.intake_missing(2::smallint, $1::jsonb, '{}'::jsonb, $2::int) as missing", [
              JSON.stringify(answers),
              year,
            ])
          ).rows[0].missing;
          assert.deepEqual(
            server.toSorted(),
            withTaxYear(year, () => missingToSubmit(2, answers, {})).toSorted(),
            `${year} ${JSON.stringify(answers).slice(0, 80)}`,
          );
        }
    });

    await t.test("intake_holds and check_intake_value read tax-year ranges (#42)", async () => {
      const holds = async (showIf, taxYear) =>
        (
          await f.sql("select vitally_private.intake_holds($1::jsonb, '{}'::jsonb, $2::int) as held", [
            JSON.stringify(showIf),
            taxYear,
          ])
        ).rows[0].held;
      const from2026 = [{ op: "taxYear", from: 2026 }];
      const to2025 = [{ op: "taxYear", to: 2025 }];
      const only2026 = [{ op: "taxYear", from: 2026, to: 2026 }];
      assert.equal(await holds(from2026, 2026), true);
      assert.equal(await holds(from2026, 2027), true);
      assert.equal(await holds(from2026, 2025), false);
      assert.equal(await holds(to2025, 2025), true);
      assert.equal(await holds(to2025, 2026), false);
      assert.equal(await holds(only2026, 2026), true);
      assert.equal(await holds(only2026, 2027), false);
      assert.equal(await holds(from2026, null), false, "no tax year never holds a range");
      assert.equal(await holds([{ op: "any", groups: [to2025, [{ field: "m", op: "filled" }]] }], 2025), true);
      // A multi value with one option out of range is refused; in range accepted.
      const check = async (field, value, taxYear) =>
        (
          await f.sql(
            "select vitally_private.check_intake_value(jsonb_populate_record(null::vitally_private.intake_fields, $1::jsonb), $2::jsonb, $3::int) as ok",
            [JSON.stringify(field), JSON.stringify(value), taxYear],
          )
        ).rows[0].ok;
      const multi = { version: 2, field_id: "m", type: "multi", step: 1, options: ["a", "b"], option_tax_years: { b: { from: 2026 } } };
      assert.equal(await check(multi, ["a", "b"], 2026), true);
      assert.equal(await check(multi, ["a", "b"], 2025), false);
      assert.equal(await check(multi, ["a"], 2025), true);
      assert.equal(await check(multi, ["b"], null), false);
      const choice = { ...multi, type: "choice" };
      assert.equal(await check(choice, "b", 2026), true);
      assert.equal(await check(choice, "b", 2025), false);
      assert.equal(await check(choice, "c", 2026), false, "a value no option has");
    });

    await t.test("the loader refuses a malformed tax-year range, and stores a good one (#42)", async () => {
      const put = (question) =>
        f.sql("select vitally_private.put_intake_field(9::smallint, $1::jsonb, 1::smallint, null)", [
          JSON.stringify({ id: "x", type: "choice", options: [{ value: "a" }], ...question }),
        ]);
      for (const bad of [{}, { from: "2026" }, { from: 2026.5 }, { to: 25 }, { from: 2027, to: 2026 }, { from: 2026, extra: 1 }, { from: null }]) {
        await assert.rejects(put({ showIf: [{ op: "taxYear", ...bad }] }), rejected("VALIDATION"), `showIf ${JSON.stringify(bad)}`);
        await assert.rejects(put({ options: [{ value: "a", taxYears: bad }] }), rejected("VALIDATION"), `option ${JSON.stringify(bad)}`);
      }
      await assert.rejects(put({ showIf: [{ op: "taxYear", from: 2026, field: "y" }] }), rejected("VALIDATION"), "a field");
      for (const bad of [null, 2026, [2026], "2026"])
        await assert.rejects(put({ options: [{ value: "a", taxYears: bad }] }), rejected("VALIDATION"), `option ${JSON.stringify(bad)}`);
      const stray = await f.sql("select count(*)::int as n from vitally_private.intake_fields where version = 9");
      assert.equal(stray.rows[0].n, 0);
      // A good range is stored in version 2 (the table holds only version 2),
      // inside a transaction that is rolled back.
      const put2 = (question) =>
        f.sql("select vitally_private.put_intake_field(2::smallint, $1::jsonb, 1::smallint, null)", [
          JSON.stringify({ type: "choice", options: [{ value: "a" }], ...question }),
        ]);
      await f.sql("begin");
      try {
        await put2({
          id: "range_probe",
          options: [{ value: "a", taxYears: { to: 2025 } }, { value: "b" }, { value: "c", taxYears: { from: 2026, to: 2027 } }],
          showIf: [{ op: "taxYear", from: 2024 }],
        });
        await put2({ id: "plain_probe" });
        const { rows } = await f.sql(
          "select field_id, option_tax_years, show_if from vitally_private.intake_fields where version=2 and field_id in ('plain_probe','range_probe') order by field_id",
        );
        assert.deepEqual(rows, [
          { field_id: "plain_probe", option_tax_years: null, show_if: [] },
          {
            field_id: "range_probe",
            option_tax_years: { a: { to: 2025 }, c: { from: 2026, to: 2027 } },
            show_if: [{ op: "taxYear", from: 2024 }],
          },
        ]);
      } finally {
        await f.sql("rollback");
      }
    });

    await t.test("the loader refuses a catalogue without steps", async () => {
      await assert.rejects(
        f.sql("select vitally_private.load_intake_catalogue(3::smallint, '{}'::jsonb)"),
        rejected("VALIDATION"),
      );
    });
  } finally {
    await f.close();
  }
});

// Part 4a, Task 4 (spec §3.4–§3.5): UPDATE_CONTACT, RECORD_MATERIALS and
// case_materials, from migration 013.
test("contact and materials actions", async (t) => {
  const f = await createDatabaseFixture();
  const materialRows = async (caseId) =>
    (
      await f.sql(
        "select item, recorded_by_person_id, received_at, workspace_id from public.case_materials where case_id=$1 order by item",
        [caseId],
      )
    ).rows;
  const eventsOf = async (caseId, action) =>
    (
      await f.sql(
        "select detail, actor_person_id from public.case_events where case_id=$1 and action=$2 order by created_at",
        [caseId, action],
      )
    ).rows;
  const clientEventsOf = async (caseId, action) =>
    (
      await f.sql(
        "select message from public.client_events where case_id=$1 and action=$2",
        [caseId, action],
      )
    ).rows;
  const update = (caseId, payload, actor = f.applicantA) =>
    f.act(actor, caseId, "UPDATE_CONTACT", payload);
  const record = (caseId, received, actor = f.siteCoordinator) =>
    f.act(actor, caseId, "RECORD_MATERIALS", { received });
  // A version-2 case the applicant has submitted; staff can now see it.
  const submittedV2 = async () => {
    const { caseId } = await v2Case(f);
    await save(f, caseId, completeAnswers());
    await f.act(f.applicantA, caseId, "SUBMIT", { confirmed: true });
    return caseId;
  };
  // The same, verified by the office and waiting for a preparer.
  const readyV2 = async () => {
    const caseId = await submittedV2();
    await f.act(f.siteCoordinator, caseId, "START_SCREENING", {});
    await f.act(f.siteCoordinator, caseId, "VERIFY_INTAKE", {
      checks: f.intakeChecks,
    });
    return caseId;
  };
  try {
    await t.test("materials_items is D9's list", async () => {
      assert.deepEqual(
        (await f.sql("select vitally_private.materials_items() as items")).rows[0]
          .items,
        [
          "photo_id",
          "ssn_itin",
          "green_card",
          "birth_certificate",
          "w2",
          "1099nec",
          "1099misc",
          "1099int",
          "1098t",
          "1095a",
          "prior_year_1040",
        ],
      );
      assert.deepEqual(
        (await f.sql("select vitally_private.materials_items() as items")).rows[0]
          .items,
        CATALOGUE.materials.map((item) => item.id),
      );
    });

    await t.test("the owner updates the best time and note on their own draft", async () => {
      const { caseId } = await v2Case(f);
      await save(f, caseId, { tp_phone: "2155550100" });
      await update(caseId, {
        bestContactTime: ["weekday_morning", "weekend"],
        bestContactNote: "After 5pm",
      });
      let contact = await contactRow(f, caseId);
      assert.deepEqual(contact.best_contact_time, ["weekday_morning", "weekend"]);
      assert.equal(contact.best_contact_note, "After 5pm");
      assert.equal(contact.phone, "2155550100");
      // One key leaves the other alone; a blank note and an empty list clear.
      await update(caseId, { bestContactNote: "   " });
      contact = await contactRow(f, caseId);
      assert.equal(contact.best_contact_note, null);
      assert.deepEqual(contact.best_contact_time, ["weekday_morning", "weekend"]);
      await update(caseId, { bestContactTime: [] });
      assert.equal((await contactRow(f, caseId)).best_contact_time, null);
      await update(caseId, { bestContactTime: ["weekend"], bestContactNote: null });
      contact = await contactRow(f, caseId);
      assert.deepEqual(contact.best_contact_time, ["weekend"]);
      assert.equal(contact.best_contact_note, null);
      assert.equal(contact.phone, "2155550100");
      // Nothing moved into answers.
      assert.deepEqual((await caseRow(f, caseId)).answers, {});
      // History names the fields, never the values; the client is told nothing.
      const events = await eventsOf(caseId, "UPDATE_CONTACT");
      assert.equal(events.length, 4);
      assert.deepEqual(events[0].detail, {
        fields: ["bestContactNote", "bestContactTime"],
      });
      assert.deepEqual(events[1].detail, { fields: ["bestContactNote"] });
      assert.equal(events[0].actor_person_id, null);
      assert.deepEqual(await clientEventsOf(caseId, "UPDATE_CONTACT"), []);
    });

    await t.test("a first UPDATE_CONTACT creates the contacts row", async () => {
      const { caseId } = await v2Case(f);
      assert.equal(await contactRow(f, caseId), undefined);
      await update(caseId, { bestContactNote: "Text first" });
      const contact = await contactRow(f, caseId);
      assert.equal(contact.workspace_id, f.workspaceId);
      assert.equal(contact.best_contact_note, "Text first");
      assert.equal(contact.phone, null);
    });

    await t.test("the owner may not update after submitting", async () => {
      const caseId = await submittedV2();
      await assert.rejects(
        update(caseId, { bestContactNote: "Too late" }),
        rejected("FORBIDDEN"),
      );
      assert.equal((await contactRow(f, caseId)).best_contact_note, null);
    });

    await t.test("another applicant is refused", async () => {
      const { caseId } = await v2Case(f);
      await assert.rejects(
        update(caseId, { bestContactNote: "Not mine" }, f.applicantB),
        rejected("NOT_FOUND"),
      );
    });

    await t.test("office staff may update any case they can see", async () => {
      const caseId = await submittedV2();
      await update(caseId, { bestContactNote: "Office called" }, f.siteCoordinator);
      assert.equal((await contactRow(f, caseId)).best_contact_note, "Office called");
      const [event] = await eventsOf(caseId, "UPDATE_CONTACT");
      assert.equal(event.actor_person_id, f.siteCoordinatorId);
    });

    await t.test("a volunteer only on a case they prepare or review", async () => {
      const caseId = await readyV2();
      // Unclaimed: neither volunteer may touch the contact row.
      for (const volunteer of [f.preparer, f.reviewer])
        await assert.rejects(
          update(caseId, { bestContactNote: "Unclaimed" }, volunteer),
          rejected("FORBIDDEN"),
        );
      await f.act(f.preparer, caseId, "CLAIM_PREPARATION", {});
      await update(caseId, { bestContactNote: "Preparer" }, f.preparer);
      assert.equal((await contactRow(f, caseId)).best_contact_note, "Preparer");
      await assert.rejects(
        update(caseId, { bestContactNote: "Not yet" }, f.reviewer),
        rejected("FORBIDDEN"),
      );
      await f.act(f.preparer, caseId, "SUBMIT_REVIEW", { questionnaire: PREPARER });
      await f.act(f.reviewer, caseId, "CLAIM_REVIEW", {});
      await update(caseId, { bestContactTime: ["weekend"] }, f.reviewer);
      assert.deepEqual((await contactRow(f, caseId)).best_contact_time, ["weekend"]);
    });

    await t.test("UPDATE_CONTACT never takes a phone, and checks each value's type", async () => {
      const { caseId } = await v2Case(f);
      await save(f, caseId, { tp_phone: "2155550100", sp_phone: "2155550199" });
      const before = await contactRow(f, caseId);
      for (const payload of [
        {},
        { phone: "2155550111" },
        { spousePhone: "2155550111" },
        { tp_phone: "2155550111" },
        { bestContactNote: "Fine", phone: "2155550111" },
        { best_contact_note: "Wrong spelling" },
        { bestContactTime: "weekend" },
        { bestContactTime: ["bogus"] },
        { bestContactTime: ["weekend", "weekend"] },
        { bestContactTime: [1] },
        { bestContactTime: { weekend: true } },
        { bestContactNote: "x".repeat(201) },
        { bestContactNote: 5 },
        { bestContactNote: ["After 5pm"] },
        { bestContactNote: true },
      ])
        await assert.rejects(
          update(caseId, payload),
          rejected("VALIDATION"),
          JSON.stringify(payload),
        );
      assert.deepEqual(await contactRow(f, caseId), before);
      // The limit itself is fine.
      await update(caseId, { bestContactNote: "x".repeat(200) });
      assert.equal((await contactRow(f, caseId)).best_contact_note.length, 200);
    });

    await t.test("staff record the materials received, and a second call replaces them", async () => {
      const caseId = await submittedV2();
      await record(caseId, ["w2", "photo_id"]);
      let rows = await materialRows(caseId);
      assert.deepEqual(rows.map((row) => row.item), ["photo_id", "w2"]);
      for (const row of rows) {
        assert.equal(row.recorded_by_person_id, f.siteCoordinatorId);
        assert.equal(row.workspace_id, f.workspaceId);
        assert.ok(row.received_at instanceof Date);
      }
      await record(caseId, ["ssn_itin"]);
      rows = await materialRows(caseId);
      assert.deepEqual(rows.map((row) => row.item), ["ssn_itin"]);
      await record(caseId, []);
      assert.deepEqual(await materialRows(caseId), []);
      const events = await eventsOf(caseId, "RECORD_MATERIALS");
      assert.deepEqual(
        events.map((event) => event.detail),
        [{ items: ["w2", "photo_id"] }, { items: ["ssn_itin"] }, { items: [] }],
      );
      assert.deepEqual(await clientEventsOf(caseId, "RECORD_MATERIALS"), []);
    });

    await t.test("recording again keeps the items already recorded as they were", async () => {
      const caseId = await readyV2();
      await record(caseId, ["photo_id", "w2"]);
      const [photoBefore] = await materialRows(caseId);
      assert.equal(photoBefore.item, "photo_id");
      assert.equal(photoBefore.recorded_by_person_id, f.siteCoordinatorId);
      await f.act(f.preparer, caseId, "CLAIM_PREPARATION", {});
      await record(caseId, ["photo_id", "1099int"], f.preparer);
      const rows = await materialRows(caseId);
      assert.deepEqual(rows.map((row) => row.item), ["1099int", "photo_id"]);
      const photo = rows.find((row) => row.item === "photo_id");
      assert.equal(photo.recorded_by_person_id, f.siteCoordinatorId);
      assert.equal(photo.received_at.getTime(), photoBefore.received_at.getTime());
      const added = rows.find((row) => row.item === "1099int");
      assert.equal(added.recorded_by_person_id, f.preparerId);
      assert.ok(added.received_at > photoBefore.received_at);
    });

    await t.test("only staff who may act record materials", async () => {
      const caseId = await readyV2();
      await assert.rejects(record(caseId, ["w2"], f.applicantA), rejected("FORBIDDEN"));
      await assert.rejects(record(caseId, ["w2"], f.preparer), rejected("FORBIDDEN"));
      await f.act(f.preparer, caseId, "CLAIM_PREPARATION", {});
      await record(caseId, ["w2"], f.preparer);
      assert.deepEqual((await materialRows(caseId)).map((row) => row.item), ["w2"]);
      // A draft only its owner can see is not the office's to record on.
      const { caseId: draft } = await v2Case(f);
      await assert.rejects(record(draft, ["w2"]), rejected("NOT_FOUND"));
    });

    await t.test("the item list is enforced", async () => {
      const caseId = await submittedV2();
      for (const payload of [
        { received: ["passport"] },
        { received: ["w2", "w2"] },
        { received: "w2" },
        { received: [1] },
        { received: ["W2"] },
        { received: ["w2"], extra: true },
        {},
      ])
        await assert.rejects(
          f.act(f.siteCoordinator, caseId, "RECORD_MATERIALS", payload),
          rejected("VALIDATION"),
          JSON.stringify(payload),
        );
      assert.deepEqual(await materialRows(caseId), []);
    });

    await t.test("an applicant never reads materials; staff do", async () => {
      const caseId = await submittedV2();
      await record(caseId, ["w2"]);
      for (const actor of [f.applicantA, f.applicantB]) {
        const { data, error } = await actor.from("case_materials").select("*");
        assert.equal(error, null);
        assert.deepEqual(data, []);
      }
      const { data, error } = await f.siteCoordinator
        .from("case_materials")
        .select("*")
        .eq("case_id", caseId);
      assert.equal(error, null);
      assert.deepEqual(data.map((row) => row.item), ["w2"]);
    });
  } finally {
    await f.close();
  }
});
