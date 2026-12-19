import test from "node:test";
import assert from "node:assert/strict";
import { createDatabaseFixture, rejected } from "./support/database-fixture.mjs";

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
  } finally {
    await f.close();
  }
});
