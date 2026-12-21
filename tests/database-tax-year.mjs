import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createDatabaseFixture, rejected } from "./support/database-fixture.mjs";
import { completeAnswers } from "./support/complete-answers.mjs";

// OpenSpec change make-tax-year-follow-season (design D3), migration 068: the
// database resolves the intake's year rules with the case's tax year,
// coalesce(case.season, workspace.current_season) − 1. A show-if gte/lte value
// and a field's min/max may be a number or {"taxYear": n}, an offset from it.
// Every case here is in this file's own workspace.

test("the database resolves year rules with the case's tax year", async (t) => {
  const f = await createDatabaseFixture();
  const setSeason = (season) =>
    f.sql("update public.workspaces set current_season=$2 where id=$1", [f.workspaceId, season]);
  const taxYearOf = async (caseId) =>
    (
      await f.sql(
        "select vitally_private.case_tax_year(c) as tax_year from public.cases c where c.id=$1 and c.workspace_id=$2",
        [caseId, f.workspaceId],
      )
    ).rows[0].tax_year;
  const startSeason = Number(
    (await f.sql("select current_season from public.workspaces where id=$1", [f.workspaceId])).rows[0]
      .current_season,
  );
  try {
    await t.test("a new workspace starts in season 2026, so a draft's tax year is 2025 (design D8)", async () => {
      // The fixture creates its workspace without naming a season, so it takes the column default.
      assert.equal(startSeason, 2026);
      const { caseId } = await f.draftCase(f.applicantA);
      assert.equal(await taxYearOf(caseId), 2025);
    });

    await t.test("case_tax_year gives season − 1, or the workspace's current season − 1 for a draft", async () => {
      try {
        await setSeason(2026);
        const { caseId: submitted } = await f.submittedClientCase();
        const { caseId: draft } = await f.draftCase(f.applicantA);
        assert.equal(
          Number(
            (await f.sql("select season from public.cases where id=$1 and workspace_id=$2", [submitted, f.workspaceId]))
              .rows[0].season,
          ),
          2026,
        );
        assert.equal(await taxYearOf(submitted), 2025);
        assert.equal(await taxYearOf(draft), 2025);
        await setSeason(2027);
        // The submitted case keeps its own season; the draft follows the workspace.
        assert.equal(await taxYearOf(submitted), 2025);
        assert.equal(await taxYearOf(draft), 2026);
      } finally {
        await setSeason(startSeason);
      }
    });

    await t.test("intake_holds resolves {taxYear: n} with the tax year", async () => {
      const holds = async (showIf, answers, taxYear) =>
        (
          await f.sql("select vitally_private.intake_holds($1::jsonb, $2::jsonb, $3::int) as held", [
            JSON.stringify(showIf),
            JSON.stringify(answers),
            taxYear,
          ])
        ).rows[0].held;
      const lte0 = [{ field: "y", op: "lte", value: { taxYear: 0 } }];
      assert.equal(await holds(lte0, { y: "2026" }, 2026), true);
      assert.equal(await holds(lte0, { y: "2026" }, 2025), false);
      const gteMinus2 = [{ field: "y", op: "gte", value: { taxYear: -2 } }];
      assert.equal(await holds(gteMinus2, { y: "2024" }, 2026), true);
      assert.equal(await holds(gteMinus2, { y: "2023" }, 2026), false);
      // A null tax year never holds a relative rule, alone or with another condition.
      assert.equal(await holds(lte0, { y: "2026" }, null), false);
      assert.equal(await holds(gteMinus2, { y: "2024" }, null), false);
      assert.equal(await holds([{ field: "m", op: "eq", value: "a" }, ...lte0], { m: "a", y: "2026" }, null), false);
      // Inside `any` the same year applies.
      const anyRule = [{ op: "any", groups: [[{ field: "m", op: "eq", value: "a" }], lte0] }];
      assert.equal(await holds(anyRule, { y: "2026" }, 2026), true);
      assert.equal(await holds(anyRule, { y: "2026" }, 2025), false);
      // A plain number still means that number, whatever the tax year.
      assert.equal(await holds([{ field: "y", op: "lte", value: 2025 }], { y: "2025" }, 2030), true);
      assert.equal(await holds([{ field: "y", op: "lte", value: 2025 }], { y: "2025" }, null), true);
    });

    await t.test("check_intake_value resolves a relative max", async () => {
      // A year field held to 1900–taxYear, built in memory: nothing is inserted.
      const check = async (field, value, taxYear) =>
        (
          await f.sql(
            "select vitally_private.check_intake_value(jsonb_populate_record(null::vitally_private.intake_fields, $1::jsonb), $2::jsonb, $3::int) as ok",
            [JSON.stringify(field), JSON.stringify(value), taxYear],
          )
        ).rows[0].ok;
      const year = { version: 2, field_id: "y", type: "year", step: 1, min_value: 1900, max_value: null, max_tax_year_offset: 0 };
      assert.equal(await check(year, "2026", 2026), true);
      assert.equal(await check(year, "2026", 2025), false);
      assert.equal(await check(year, "2025", 2025), true);
      assert.equal(await check(year, "1899", 2026), false);
      assert.equal(await check(year, "2025", null), false, "a relative bound with no tax year refuses");
      assert.equal(await check(year, "", null), true, "an empty value is still unanswered");
      // A relative min, and a number field.
      const after = { ...year, min_value: null, min_tax_year_offset: -2, max_tax_year_offset: null };
      assert.equal(await check(after, "2024", 2026), true);
      assert.equal(await check(after, "2023", 2026), false);
      const count = { version: 2, field_id: "n", type: "number", step: 1, max_tax_year_offset: 0 };
      assert.equal(await check(count, "2026", 2026), true);
      assert.equal(await check(count, "2027", 2026), false);
      assert.equal(await check(count, "1", null), false);
      // A fixed bound needs no tax year.
      assert.equal(await check({ ...year, max_value: 2025, max_tax_year_offset: null }, "2025", null), true);
    });

    await t.test("put_intake_field stores {taxYear: n} in the offset columns", async () => {
      await f.sql("begin");
      try {
        await f.sql("select vitally_private.put_intake_field(2::smallint, $1::jsonb, 1::smallint, null)", [
          JSON.stringify({
            id: "tax_year_probe",
            type: "year",
            min: 1900,
            max: { taxYear: 0 },
            showIf: [{ field: "y", op: "gte", value: { taxYear: -2 } }],
          }),
        ]);
        const { rows } = await f.sql(
          `select min_value, max_value, min_tax_year_offset, max_tax_year_offset, show_if
             from vitally_private.intake_fields where version=2 and field_id='tax_year_probe'`,
        );
        assert.deepEqual(rows, [
          {
            min_value: 1900,
            max_value: null,
            min_tax_year_offset: null,
            max_tax_year_offset: 0,
            show_if: [{ field: "y", op: "gte", value: { taxYear: -2 } }],
          },
        ]);
      } finally {
        await f.sql("rollback");
      }
    });

    await t.test("put_intake_field refuses a malformed offset", async () => {
      // Version 9 holds no rows: each refusal comes before any insert, as in
      // the loader's show-if test in tests/database-intake.mjs.
      const put = (question) =>
        f.sql("select vitally_private.put_intake_field(9::smallint, $1::jsonb, 1::smallint, null)", [
          JSON.stringify({ id: "x", type: "year", ...question }),
        ]);
      for (const bad of [{ taxYear: "x" }, { taxYear: 1.5 }, {}, { taxyear: 0 }, { foo: 1 }, { taxYear: 0, extra: 1 }, "2025", [0]]) {
        await assert.rejects(put({ max: bad }), rejected("VALIDATION"), `max ${JSON.stringify(bad)}`);
        await assert.rejects(put({ min: bad }), rejected("VALIDATION"), `min ${JSON.stringify(bad)}`);
        await assert.rejects(
          put({ showIf: [{ field: "y", op: "gte", value: bad }] }),
          rejected("VALIDATION"),
          `gte ${JSON.stringify(bad)}`,
        );
      }
      const stray = await f.sql("select count(*)::int as n from vitally_private.intake_fields where version = 9");
      assert.equal(stray.rows[0].n, 0);
    });

    await t.test("the callers pass the case's tax year", async () => {
      // A smoke test: the year-dependent behaviour is tested with the 2026
      // catalogue (Task 4). act_update_contact reaches check_intake_value.
      const { caseId } = await f.draftCase(f.applicantA);
      await f.act(f.applicantA, caseId, "UPDATE_CONTACT", { bestContactTime: ["weekend"] });
      const contact = (
        await f.sql("select best_contact_time from public.case_contacts where case_id=$1 and workspace_id=$2", [
          caseId,
          f.workspaceId,
        ])
      ).rows[0];
      assert.deepEqual(contact.best_contact_time, ["weekend"]);
      await assert.rejects(
        f.act(f.applicantA, caseId, "UPDATE_CONTACT", { bestContactTime: ["midnight"] }),
        rejected("VALIDATION"),
      );
    });

    // The catalogue holds {taxYear} offsets (069): the drafts below follow
    // their workspace's season. Each test puts the season back.
    const emptyDraft = async () => (await f.createCase(f.applicantA, randomUUID(), { answers: {} })).caseId;
    const save = (caseId, answers) => f.act(f.applicantA, caseId, "SAVE_ANSWERS", { answers });
    const storedAnswers = async (caseId) =>
      (await f.sql("select answers from public.cases where id=$1 and workspace_id=$2", [caseId, f.workspaceId])).rows[0].answers;

    await t.test("a 2027 draft accepts a 2026 death year and refuses 2027", async () => {
      try {
        await setSeason(2027);
        const caseId = await emptyDraft();
        assert.equal(await taxYearOf(caseId), 2026);
        await save(caseId, { marital_status: "widowed", spouse_death_year: "2026" });
        assert.equal((await storedAnswers(caseId)).spouse_death_year, "2026");
        await assert.rejects(save(caseId, { spouse_death_year: "2027" }), rejected("VALIDATION"));
        assert.equal((await storedAnswers(caseId)).spouse_death_year, "2026", "the refused save stored nothing");
      } finally {
        await setSeason(startSeason);
      }
    });

    await t.test("a 2026 draft refuses a 2026 death year", async () => {
      try {
        await setSeason(2026);
        const caseId = await emptyDraft();
        assert.equal(await taxYearOf(caseId), 2025);
        await assert.rejects(
          save(caseId, { marital_status: "widowed", spouse_death_year: "2026" }),
          rejected("VALIDATION"),
        );
        await save(caseId, { marital_status: "widowed", spouse_death_year: "2025" });
        assert.equal((await storedAnswers(caseId)).spouse_death_year, "2025");
      } finally {
        await setSeason(startSeason);
      }
    });

    await t.test("the 2027 spouse rules on submit", async () => {
      try {
        await setSeason(2027);
        const missingOf = async (caseId) =>
          (
            await f.sql(
              "select vitally_private.intake_missing(2::smallint, c.answers, '{}'::jsonb, vitally_private.case_tax_year(c)) as missing from public.cases c where c.id=$1 and c.workspace_id=$2",
              [caseId, f.workspaceId],
            )
          ).rows[0].missing;
        // Widowed in 2024: the spouse is on a tax year 2026 return, so the last name is required.
        const { sp_last_name: _last, ...died2024 } = completeAnswers(
          { marital_status: "widowed", spouse_death_year: "2024" },
          { taxYear: 2026 },
        );
        assert.ok(died2024.sp_first_name && !("sp_job_title" in died2024), "name and birth date, no job title");
        const caseId = await emptyDraft();
        await save(caseId, died2024);
        await assert.rejects(f.act(f.applicantA, caseId, "SUBMIT", { confirmed: true }), rejected("VALIDATION"));
        assert.ok((await missingOf(caseId)).includes("sp_last_name"), "at the case's own tax year");
        const missing = (
          await f.sql("select vitally_private.intake_missing(2::smallint, $1::jsonb, '{}'::jsonb, 2026) as missing", [
            JSON.stringify(died2024),
          ])
        ).rows[0].missing;
        assert.ok(missing.includes("sp_last_name"));
        // Widowed in 2023: two years too early for tax year 2026, so no spouse answer is required.
        const died2023 = completeAnswers({ marital_status: "widowed", spouse_death_year: "2023" }, { taxYear: 2026 });
        assert.equal(Object.keys(died2023).some((key) => key.startsWith("sp_")), false);
        const early = await emptyDraft();
        await save(early, died2023);
        assert.equal((await missingOf(early)).includes("sp_last_name"), false);
        await f.act(f.applicantA, early, "SUBMIT", { confirmed: true });
      } finally {
        await setSeason(startSeason);
      }
    });
  } finally {
    await f.close();
  }
});

// A past-season case keeps its tax year after Start next season (spec
// case-tax-year). A rollover is one-way, so it has its own fixture.
test("a past-season case keeps its tax year after Start next season", async () => {
  const f = await createDatabaseFixture();
  try {
    const seasonOf = async () =>
      Number((await f.sql("select current_season from public.workspaces where id=$1", [f.workspaceId])).rows[0].current_season);
    assert.equal(await seasonOf(), 2026);
    // A case finished in season 2026 (Accepted, both returns on paper), as
    // tests/database-start-next-season.mjs finishes one before a start.
    const caseId = await f.approvedCase();
    await f.act(f.siteCoordinator, caseId, "MARK_READY_TO_EFILE", { confirmed: true });
    await f.act(f.siteCoordinator, caseId, "MARK_EFILED", { confirmed: true, methods: { federal: "paper", state: "paper" } });
    const { error } = await f.siteCoordinator.rpc("vitally_start_next_season", {
      p_action_id: randomUUID(),
      p_expected_season: 2026,
      p_typed_year: 2027,
    });
    assert.equal(error, null, `${error?.code} ${error?.message}`);
    assert.equal(await seasonOf(), 2027);
    const row = (
      await f.sql(
        "select c.season, vitally_private.case_tax_year(c) as tax_year from public.cases c where c.id=$1 and c.workspace_id=$2",
        [caseId, f.workspaceId],
      )
    ).rows[0];
    assert.deepEqual({ season: Number(row.season), taxYear: row.tax_year }, { season: 2026, taxYear: 2025 });
    // The spouse rules at the case's own tax year: a 2025 death is on the
    // return and makes a joint return possible; a 2026 one does neither.
    const visible = async (fieldId, deathYear) =>
      (
        await f.sql(
          "select vitally_private.intake_visible(2::smallint, $1, $2::jsonb, '{}'::jsonb, vitally_private.case_tax_year(c)) as shown from public.cases c where c.id=$3 and c.workspace_id=$4",
          [fieldId, JSON.stringify({ marital_status: "widowed", spouse_death_year: deathYear }), caseId, f.workspaceId],
        )
      ).rows[0].shown;
    assert.equal(await visible("sp_last_name", "2025"), true);
    assert.equal(await visible("sp_job_title", "2025"), true);
    assert.equal(await visible("sp_last_name", "2026"), false);
    assert.equal(await visible("sp_job_title", "2026"), false);
  } finally {
    await f.close();
  }
});
