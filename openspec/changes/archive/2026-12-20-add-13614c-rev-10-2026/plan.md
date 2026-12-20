# Form 13614-C Rev. 10-2026 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Tax-year-2026 cases are asked what Rev. 10-2026 asks and get their draft, editing copy and shaded section on the Rev. 10-2026 forms in EN / zh-s / zh-t, while tax year 2025 stays byte-for-byte as it is.

**Architecture:** Builds on #250's per-tax-year mechanism (`caseTaxYear`, `catalogueFor(year)`, `case_tax_year(p_case)`, `FORM_FILES[year]`). Catalogue items gain inclusive tax-year ranges evaluated identically in the browser (`resolveCatalogue`) and the database (070); form files, field maps and shaded keys gain a 2026 entry per language.

**Tech Stack:** Node ESM (`node --test`), pdf-lib in the browser, Supabase Postgres (plpgsql migrations), the catalogue builder `tools/build-intake-catalogue.mjs`, opencc-js through `npm run build:hant`.

**Spec:** `openspec/changes/add-13614c-rev-10-2026/` — `design.md` (D1–D8), `specs/{case-tax-year,client-intake,draft-13614c,shaded-section}/spec.md`, `brainstorm.md` Part B (the IRS comparison, field names and rectangles).

## Global Constraints

- Tax year 2025: every catalogue text equals `tests/fixtures/intake-catalogue-ty2025.json`; every existing 2025 draft, shaded and editing-copy test passes unchanged in what it asserts.
- Map every 2026 field from the **printed label beside its widget**, never the tooltip (brainstorm Part B §2.6).
- SHA-256 pins for 2026: EN `0cc9ebf282b7bc9e13ad21b7e9ea169d9a85b5e72e859d697720d7a7547b7fd4`, zh-s `59c241587192122ee9219e52ea101aaa46f4cbf9ac0a0a273134016db2beaf3d`, zh-t `7f9ec52f56899a9d8dd64ff5558a24449289fc1a6668f48a03991b6a9d2f6fa7`. A mismatch on download: stop, report BLOCKED.
- Migrations: `070_tax_year_ranges.sql` hand-written (replaced functions copied from their latest migration, changed lines marked `-- 070`); `071_intake_catalogue_<hash8>.sql` only ever written by `npm run build:intake`. Never edit 001–069.
- Fictional data only in tests and fixtures. 繁體 only via `npm run build:hant`; staff text English.
- No local Docker or Supabase stack. Database tests run on CI: `gh workflow run database-quick.yml --ref add-13614c-rev-10-2026 -f files="tests/database-x.mjs"`, bounded wait (`gh run watch --exit-status` with a 20-minute timeout).
- Every command gets a timeout; never run a server in the foreground; if an approval is needed, report BLOCKED.
- Commit on branch `add-13614c-rev-10-2026` only; never push to `main`; never merge.

## Review Focus

1. **A leftover draft carrying a 2025-only option into tax year 2026** must still save other answers: covered in Task 3 (`savePayload` omits a stale `check`) and Task 5 (`check_related` accepts a payload without it).
2. **The zh-s W-2 count vs overtime count swap** (`formW2sNumber[1]` is W-2): a preparer's W-2 count must print beside "W-2s": rectangle pin in Task 7.
3. **EN gig No inside the loss subform** (`lossLastReturn[0].reportLossNo[1]`): answering the loss question No and gig Yes must not tick gig No: test in Task 6.
4. **An upload of a 2025 editing copy onto a case now in tax year 2026** (or the reverse) must be refused naming a field, not silently drop or save foreign keys: test in Task 7.
5. **Form 15080 left blank without consent on the EN 2026 form** whose fields sit under `page1[1].`: test in Task 6.

---

### Task 1: Form files for tax year 2026

**Files:**
- Create: `src/forms/f13614c-2026.pdf`, `src/forms/f13614cn-2026.pdf`, `src/forms/f13614ct-2026.pdf`
- Modify: `src/draft-form.mjs` (`FORM_FILES`, `FORM_SHA256`), `src/tax-year.mjs` (`FORM_TAX_YEARS`), `server.mjs:40` (allowlist)
- Test: `tests/draft-form.test.mjs`, `tests/server.test.mjs`, `tests/tax-year.test.mjs`

**Interfaces:**
- Produces: `FORM_FILES[2026] = { en: "src/forms/f13614c-2026.pdf", "zh-s": "src/forms/f13614cn-2026.pdf", "zh-t": "src/forms/f13614ct-2026.pdf" }`; `FORM_TAX_YEARS = [2025, 2026]`; `defaultTaxYear === 2026`.

- [ ] **Step 1:** Download `https://www.irs.gov/pub/irs-pdf/f13614c.pdf`, `f13614cn.pdf`, `f13614ct.pdf` into a fresh empty temp directory (30 s timeout each); `sha256sum` each and compare with Global Constraints. Copy them as downloaded (no XFA stripping) to the three `src/forms/*-2026.pdf` paths.
- [ ] **Step 2: Failing tests.** In `draft-form.test.mjs` extend the pin test: `FORM_SHA256[2026]` deep-equals the three hashes, and the sha256 of each committed file equals its pin; `Object.keys(FORM_FILES).map(Number)` deep-equals `[2025, 2026]`. In `server.test.mjs`: `/src/forms/f13614c-2026.pdf`, `f13614cn-2026.pdf`, `f13614ct-2026.pdf` are served; `/src/forms/f13614c-2027.pdf` is 404. In `tax-year.test.mjs`: `defaultTaxYear === 2026`.
- [ ] **Step 3:** Run `npm test -- --test-name-pattern="SHA|form files|forms|defaultTaxYear"` (timeout 5 min). Expected: those fail.
- [ ] **Step 4:** Add the entries; widen the allowlist regex to `f13614c[nt]?-(?:2025|2026)`. Leave `FIELD_MAPS[2026]` absent for now and make `hasForm(year)` require both `FORM_FILES[year]` and `FIELD_MAPS[year]` so 2026 stays refused until Task 6.
- [ ] **Step 5:** Run the same tests. Expected: PASS. Note which other unit tests now fail because `defaultTaxYear` moved; they are fixed in Task 9, not here (list them in the report).
- [ ] **Step 6: Commit** `Add the Rev. 10-2026 13614-C files, pinned (#42)`.

### Task 2: Tax-year ranges and the fixed-year exception in the builder

**Files:**
- Modify: `tools/build-intake-catalogue.mjs`
- Test: `tests/intake-build.test.mjs`

**Interfaces:**
- Produces, in the built catalogue (`src/intake-catalogue-data.mjs`):
  - question range → extra show-if condition `{ op: "taxYear", from?: int, to?: int }` appended to `showIf` (AND);
  - option `{ value, label, taxYears?: { from?, to? } }`; tip `{ …, taxYears? }`; section page-text line `{ …, taxYears? }` (page text that holds a ranged line becomes a list of `{ text, taxYears? }`; unranged page text keeps today's shape so 2025 output is identical);
  - question `wordingByYear?: [{ from?, to?, wording: { general, senior } }]`;
  - `export const FIXED_YEAR_EXCEPTIONS = [{ id: "inc_tips", year: "2025", why: "the year the tips deduction started, not the return's year (#42)" }]`;
  - `LOADER_VERSION = 4`.
- Draft syntax (both documents): `**Tax years** from 2026` (or `to 2025`, or `2025 to 2026`) on its own line under the question's ID line; `[tax years from 2026]` / `[tax years to 2025]` right after `- ` on an option line, after `> ` on a tip or page-text line; `> [tax years from 2026] Wording: English / 中文` for an alternative wording.

- [ ] **Step 1: Failing tests** (`intake-build.test.mjs`, building from small inline documents as the file's other tests do):
  - `"a question range becomes a taxYear show-if"`: `**Tax years** from 2026` → `showIf` ends with `{ op: "taxYear", from: 2026 }`.
  - `"an option range is kept"`: `` - [tax years to 2025] `check` Check by mail / 邮寄支票 `` → option `{ value: "check", …, taxYears: { to: 2025 } }`.
  - `"a range with no bound fails"`, `"a range from 2027 to 2026 fails"`, `"overlapping wordings fail"`: each throws with the line number in the message.
  - `"the inc_tips exception allows 2025 in its tip only"`: 2025 in `inc_tips`'s tip builds; 2025 in another question's tip throws `fixed year 2025`; 2025 in `inc_tips`'s wording throws; 2024 in `inc_tips`'s tip throws.
  - `"every fixed-year exception is in use"`: building the real documents, each `FIXED_YEAR_EXCEPTIONS` entry matches at least one tip (fails until Task 4 writes the 2025 tip; mark it `todo` until then and un-`todo` it in Task 4).
  - `"LOADER_VERSION is 4"`.
- [ ] **Step 2:** `node --test tests/intake-build.test.mjs` (timeout 3 min). Expected: the new tests fail.
- [ ] **Step 3:** Implement parsing and the guard in `tools/build-intake-catalogue.mjs` (the `FIXED_YEAR` check at line ~369 consults `FIXED_YEAR_EXCEPTIONS` by question id, text kind `tip` and year).
- [ ] **Step 4:** Run the file again, then `npm run build:intake` (timeout 2 min). Expected: tests pass. Because `LOADER_VERSION` changed, the build writes a `071_intake_catalogue_<hash8>.sql`; delete that file (and revert `src/intake-catalogue-data.mjs` if only its loader version changed) before committing. Task 4 writes the real one.
- [ ] **Step 5: Commit** `Catalogue builder: tax-year ranges and the Q9.2 fixed-year exception (#42)`.

### Task 3: The browser resolves ranges; options not offered count as unanswered

**Files:**
- Modify: `src/intake-catalogue.mjs` (`resolveCatalogue`, the show-if evaluator, `visibleAnswers`), `src/intake-form.mjs` (`checkValue`, only if option checks live there — find by search)
- Test: `tests/intake-catalogue.test.mjs`, `tests/intake-form.test.mjs` (or wherever `checkValue` / `savePayload` are tested; find by search)

**Interfaces:**
- Consumes: Task 2's built shapes.
- Produces: `catalogueFor(2026)` has no out-of-range option, tip or page-text line, and each question's `wording` is the in-range alternative; `holds({ op: "taxYear", from, to })` uses `activeTaxYear()`; `visibleAnswers(version, answers)` omits a choice value (or a multi-choice element) not among the resolved options.

- [ ] **Step 1: Failing tests** with a hand-built raw catalogue passed to `resolveCatalogue`:
  - `"an option to 2025 is gone in 2026"`: options of `refund_method` for 2026 exclude `check`, for 2025 include it.
  - `"a taxYear show-if holds by the active year"`: a question with `{ op: "taxYear", from: 2026 }` is visible under `withTaxYear(2026, …)` and hidden under `withTaxYear(2025, …)`.
  - `"an in-range wording replaces the question's"`.
  - `"a stale option is unanswered"`: under `withTaxYear(2026, …)`, `visibleAnswers(2, { refund_method: "check" })` has no `refund_method`, and `missingToSubmit` lists it; the save payload built from `{ refund_method: "check", tp_phone: "2125550100" }` holds `tp_phone` and not `refund_method`.
  - `"tax year 2025 equals the fixture"`: the existing whole-catalogue comparison with `tests/fixtures/intake-catalogue-ty2025.json` keeps passing (no new test; run it).
- [ ] **Step 2:** Run the two test files (timeout 3 min). Expected: new tests fail.
- [ ] **Step 3:** Implement in `resolveCatalogue` and the evaluator; make the option check refuse an option missing from the resolved options.
- [ ] **Step 4:** Run the files. Expected: PASS.
- [ ] **Step 5: Commit** `Resolve tax-year ranges in the browser; options not offered count as unanswered (#42)`.

### Task 4: Catalogue content for Rev. 10-2026

**Files:**
- Modify: `docs/intake-questions/intake-questions.md`, `docs/intake-questions/intake-questions-senior-v2.md`
- Generated: `src/intake-catalogue-data.mjs`, `supabase/migrations/071_intake_catalogue_<hash8>.sql`, `src/zh-hant.mjs`
- Test: `tests/intake-catalogue.test.mjs`, `tests/intake-build.test.mjs`

**Interfaces:**
- Produces: IDs `inc_gig` (Q9.14b, yes/no/not_sure, required, show if `inc_self_employed = yes` AND tax years from 2026) and `payment_method_other` (Q7.2a, text, optional, show if `payment_method = other` AND from 2026); option `payment_method.other` from 2026; options `refund_method.check`, `payment_method.direct_pay|installment|mail` to 2025; `evt_energy` to 2025.

- [ ] **Step 1: Failing tests** in `intake-catalogue.test.mjs` (under `withTaxYear`):
  - 2026: `multi_state` wording `"Did you live in two or more states in 2026?"`; its tip text doesn't match `/work/i`; `payment_method` option values deep-equal `["bank_account", "other"]`; `refund_method` values `["direct_deposit", "split", "other"]`; `evt_other` wording `"Purchased a new vehicle"`; `evt_energy` hidden for any answers; `inc_gig` visible after `inc_self_employed: "yes"`; Section 14 page text contains `"October 30, 2028"`; `inc_tips` tip contains `"starting in 2025"`; `inc_self_employed`'s tip doesn't contain `"yearly tax summary"`.
  - 2025: Section 14 contains `"November 30, 2027"`; `inc_gig` not visible after `inc_self_employed: "yes"`; the fixture comparison passes.
- [ ] **Step 2:** Run (timeout 3 min). Expected: FAIL.
- [ ] **Step 3:** Edit both documents per design D3 (exact English and 简体 from D3's table; senior wording in the senior document's own register, same IDs). Gig tip: "Also upload the app's yearly tax summary. You will upload it in the Documents step." / "也请上传平台的年度报税摘要。您将在「上传文件」步骤上传。" Multi-state 2026 tip: "For example, you moved from one state to another during the year." / "例如：年内从一个州搬到另一个州。" Update Appendix A and B for both revisions. Un-`todo` Task 2's "every fixed-year exception is in use".
- [ ] **Step 4:** `npm run build:intake` then `npm run build:hant` (timeout 3 min each). Expected: one new `071_intake_catalogue_<hash8>.sql`; `zh-hant.mjs` updated.
- [ ] **Step 5:** `npm test` (timeout 10 min) and `npm run build:hant -- --check`. Expected: the new tests pass; failures only in tests Task 9 owns (default year).
- [ ] **Step 6: Commit** `Catalogue: the Rev. 10-2026 questions, options and wording for tax year 2026 (#42)`.

### Task 5: Database migration 070

**Files:**
- Create: `supabase/migrations/070_tax_year_ranges.sql`
- Test: `tests/database-tax-year.mjs`, `tests/database-intake.mjs`, `tests/database-shaded.mjs`

**Interfaces:**
- Consumes: 068's `case_tax_year`, `intake_holds(jsonb,jsonb,int)`, `check_intake_value(intake_fields,jsonb,int)`, `intake_missing(smallint,jsonb,jsonb,int)`; 039's `check_preparer_fields(jsonb)`.
- Produces: column `vitally_private.intake_fields.option_tax_years jsonb` (value → `{"from":int,"to":int}`, either optional); show-if op `taxYear`; `vitally_private.shaded_keys(p_tax_year int) returns text[]` (2025: today's 106; 2026: the 103 of Task 7, same names); `act_save_preparer_fields` refuses keys outside `shaded_keys(case_tax_year(p_case))` with `VT007 VALIDATION`.

- [ ] **Step 1:** Search `supabase/migrations/` for `intake_show_if_ok`, `intake_holds`, `put_intake_field`, `check_intake_value`, `intake_missing`, `check_preparer_fields`, `act_save_preparer_fields`; copy each latest definition into 070 and list the callers in a header comment.
- [ ] **Step 2: Failing database tests** (each in its own workspace, defaults only, per the "tests stay in their own workspace" rule):
  - `database-intake.mjs`: on a draft in a season-2027 workspace, `SAVE_ANSWERS {refund_method:"check"}` → `VALIDATION`; in season 2026 → accepted. On season 2027, submitting with `inc_self_employed:"yes"` and no `inc_gig` names `inc_gig` missing; in 2026 it doesn't. A draft holding `refund_method:"check"` (stored under season 2026, then the workspace moved to 2027) has `refund_method` missing at submit, and a save of `{tp_phone}` alone is accepted.
  - `database-intake.mjs`: loading a field whose show-if has `{op:"taxYear"}` with no bound, or a non-integer bound, raises.
  - `database-shaded.mjs`: a season-2027 case refuses `{income1099MiscCount: 2}` and accepts `{incomeQualifiedOvertime: true, incomeQualifiedOvertimeCount: 3, info1098Vli: true}`; a season-2026 case refuses `{incomeQualifiedOvertimeCount: 3}` and accepts `{income1099MiscCount: 2}`.
- [ ] **Step 3:** Write 070 per design D8. In `intake_holds`, `taxYear` holds when `p_tax_year` is not null and within the bounds. In `intake_missing`, a single-choice value whose option is out of range, or a multi value with no in-range element, counts as missing (one helper `vitally_private.intake_offered(p_field intake_fields, p_value jsonb, p_tax_year int) returns boolean`, used by `check_intake_value` too). End with the standard `revoke`.
- [ ] **Step 4:** Push the branch and run `gh workflow run database-quick.yml --ref add-13614c-rev-10-2026 -f files="tests/database-intake.mjs tests/database-shaded.mjs tests/database-tax-year.mjs"`; wait with a 20-minute bound. Expected: green. On red: read the job log first, fix, rerun.
- [ ] **Step 5: Commit** `070: tax-year ranges in the loader and checks; shaded keys by tax year (#42)`.

### Task 6: Draft field maps for 2026 and pages from the PDF

**Files:**
- Modify: `src/draft-form.mjs` (`FIELD_MAPS`, `draftFields`, `draftFieldNames`, remove `familyOf` and the exported `COMMENTS_FIELD` constant), `src/draft-pdf.mjs` (`page6`, `pageOf`, comments)
- Test: `tests/draft-form.test.mjs`, `tests/draft-pdf.test.mjs`

**Interfaces:**
- Produces: `FIELD_MAPS[year].forms[form]` = `{ marital: {married_last_day, lived_apart_last_6mo}, inc_rental_home, yesNo, choice, yesBox, text, consent, comments }` for `form ∈ "en"|"zh-s"|"zh-t"`, holding only what differs plus the shared tables by reference; `commentsField(form, taxYear) -> string` and `consentFields(form, taxYear) -> string[]` (full names with `form1[0].`) exported from `draft-form.mjs`; `draftFields(...)` returns `consentFields` in its result for the builder; `draft-pdf.mjs` gains `fieldPage(pdfDoc, field) -> PDFPage` (widget `P()` reference, else the page whose `Annots` contains the widget's ref).
- 2026 names: design D5 (exact strings). `refund_method` has no `check`; `payment_method` = `{ bank_account, other }`; `TEXT.payment_method_other` per form; `YES_NO.inc_gig` per form; no `evt_energy`.

- [ ] **Step 1: Failing tests** in `draft-form.test.mjs`:
  - `"every 2026 name exists with its type"`: for each form, every name of `draftFieldNames(form, 2026)` is a field of the committed 2026 PDF, `getCheckBox` for boxes and `getTextField` for texts.
  - `"2025 output is unchanged"`: the existing 2025 tests pass untouched.
  - `"EN 2026 gig No is reportLossNo[1]"`: answers `{inc_self_employed:"yes", inc_self_employed_prior_loss:"no", inc_gig:"yes"}` under tax year 2026 tick `…lossLastReturn[0].reportLossNo[0]` and `…lossLastReturn[0].gigIncomeYes[0]`, and not `…reportLossNo[1]`.
  - `"zh-t 2026 balance due Other"`: `{payment_method:"other", payment_method_other:"現場付款"}` ticks `form1[0].page1[0].haveBlanceDue[0].otherOption[0]` and puts `現場付款` in `…haveBlanceDue[0].otherSpecify[0]`.
  - `"zh-s 2026 two states"`: `{multi_state:"yes"}` ticks `form1[0].page1[0].anyoneElseClaim[0].didYouLive[0].liveYes[0]` and not `…otherClaimYes[0]`.
- [ ] **Step 2: Failing tests** in `draft-pdf.test.mjs`:
  - rectangle pins against the committed PDFs: EN `liveTwoStates[0].twoStatesYes[0]` and zh-s `didYouLive[0].liveYes[0]` and zh-t `liveWorkStates[0].liveWorkYes[0]` share y = 366.8 (±0.5); the balance-due Other box on each form has x = 586.8 (±0.5); EN gig Yes/No x = 237.6 / 284.4 (±0.5).
  - `"EN 2026 consent stays blank without consent"`: a built EN 2026 draft with `gcf_consent:"no"` has no text drawn from `page1[1].…`, and with consent the signature is drawn on the Form 15080 page (page 6), not page 1.
  - `"zh-s 2026 long notes continue"`: notes of 3,000 characters start in `page5[0].AdditionalNotesComments[0]` and add a continued page.
- [ ] **Step 3:** Run both files (timeout 5 min). Expected: FAIL.
- [ ] **Step 4:** Restructure the 2025 map per form; write the 2026 map, opening each 2026 PDF and checking the printed label beside every widget you map (pdfjs text near the rectangle); implement `fieldPage`, consent gating by `consentFields`, and `commentsField`.
- [ ] **Step 5:** Run both files, then `npm test` (timeout 10 min). Expected: PASS except Task 9's default-year tests.
- [ ] **Step 6: Commit** `Draft 13614-C for tax year 2026: per-form maps by printed label; pages from the PDF (#42)`.

### Task 7: Shaded keys per tax year

**Files:**
- Modify: `src/shaded-fields.mjs`, `src/draft-form.mjs` (shaded fill), `src/draft-pdf.mjs` (editing copy), `src/shaded-editor.mjs`, `src/staff-views.mjs`, `src/app.mjs` (callers found by search for `SHADED_FIELDS|shadedNames|shadedName|readShaded|checkShaded|reviewRows|visibleShaded|shadedLabel`)
- Test: `tests/shaded-fields.test.mjs`, `tests/draft-pdf.test.mjs`, `tests/shaded-editor.test.mjs`

**Interfaces:**
- Produces: `shadedFieldsFor(taxYear) -> readonly Field[]` (each `{ key, kind, label, en, "zh-s", "zh-t" }` full names); `shadedName(key, form, taxYear)`, `shadedNames(form, taxYear)`, `readShaded(raw, { form, taxYear, householdSize, season })`, `checkShaded(values, { taxYear, householdSize, season })`, `reviewRows(values, taxYear)`; `SHADED_FIELDS` kept as `shadedFieldsFor(2025)` only if callers remain after the search, otherwise removed.
- 2026 keys and names: design D6. Labels: `"Income under $5,300"`, `"Other income (e.g. 1099-MISC)"`, `"Qualified overtime"`, `"Qualified overtime #"`, `"1098-VLI"`.

- [ ] **Step 1: Failing tests** in `shaded-fields.test.mjs`:
  - `"2025 has 106 keys, 2026 has 103"`.
  - `"every 2026 key names one field in each 2026 form, and every shaded field has a key"` (the 2025 test, parameterised by year).
  - `"zh-s 2026 W-2 count is formW2sNumber[1]"`: `shadedName("incomeW2sCount","zh-s",2026)` ends with `incomeIncluded[0].formW2sNumber[1]`; overtime count ends with `formW2sNumber[0]`; and in the PDF the printed label nearest each widget contains "W-2" / "加班" respectively.
  - `"a key of the other year is refused"`: `checkShaded({ income1099MiscCount: 2 }, { taxYear: 2026, … })` names `income1099MiscCount`; `checkShaded({ incomeQualifiedOvertimeCount: 3 }, { taxYear: 2025, … })` names it too.
- [ ] **Step 2: Failing tests** in `draft-pdf.test.mjs` / `shaded-editor.test.mjs`: the 2026 editing copy has exactly 103 form fields; uploading a filled 2026 copy reads `incomeQualifiedOvertime`, `incomeQualifiedOvertimeCount` and `info1098Vli`; uploading a 2025 copy onto a tax-year-2026 case is refused with a message naming a field (Review Focus 4).
- [ ] **Step 3:** Run (timeout 5 min). Expected: FAIL.
- [ ] **Step 4:** Implement; thread the case's tax year (`caseTaxYear(record, workspace)`) through every caller from the search.
- [ ] **Step 5:** Run, then `npm test` (timeout 10 min). Expected: PASS except Task 9's.
- [ ] **Step 6: Commit** `Shaded section by tax year: 103 keys for 2026 (#42)`.

### Task 8: Document cards

**Files:**
- Modify: `src/document-cards.mjs` (cards `app_tax_summary`, `other_event`; `CARD_WHY`)
- Test: `tests/document-cards.test.mjs`

- [ ] **Step 1: Failing tests:** under tax year 2026, `{inc_self_employed:"yes", inc_gig:"no"}` has no `app_tax_summary` card and `{…, inc_gig:"not_sure"}` has it, asked by `inc_gig`; `"app summary card when contract work is not sure"`: `{inc_self_employed:"not_sure"}` (gig hidden) has the `app_tax_summary` card (Hailey's ruling 5); `{evt_other:"yes", evt_other_desc:"Bought a car"}` gives `other_event` the reason "you bought a new vehicle" / "购买了新车"; `{evt_energy:"yes"}` gives no `energy` card. Under 2025 every existing card test is unchanged.
- [ ] **Step 2:** Run (timeout 3 min). Expected: FAIL.
- [ ] **Step 3:** Choose `ask`, `match` and `why` by `activeTaxYear()`; run `npm run build:hant`.
- [ ] **Step 4:** Run, then `npm run build:hant -- --check`. Expected: PASS.
- [ ] **Step 5: Commit** `Document cards follow the 2026 questions (#42)`.

### Task 9: Newest form year 2026

**Files:**
- Modify: `app/index.html` (`<title>`), the unit tests listed by Tasks 1–7 as failing on the default year, `tests/auth-browser.mjs` / `tests/browser.mjs` only where they read the sign-in footnote (find by search for `tax year 2025`)
- Test: `tests/shell.test.mjs`

- [ ] **Step 1:** `npm test` (timeout 10 min); list every failure caused by `defaultTaxYear` 2026.
- [ ] **Step 2:** In each, wrap the code under test in `withTaxYear(2025, …)` or pass `taxYear: 2025` where the test means tax year 2025; change an assertion only where it is about the before-sign-in text, which now reads 2026 (`shell.test.mjs` title, the sign-in footnote).
- [ ] **Step 3:** Update `app/index.html`'s title to `t("frame.title", { taxYear: 2026 })`'s text.
- [ ] **Step 4:** `npm test`. Expected: PASS, with the same test count as before plus the new tests (report before/after counts).
- [ ] **Step 5: Commit** `Newest form year is 2026: title and sign-in footnote (#42)`.

### Task 10: Tax-year-2026 browser acceptance (design D9)

**Files:**
- Create: `tests/browser-tax-year-2026.mjs`
- Modify: `package.json` (script `"test:browser:ty2026": "node --env-file=.env.test --test tests/browser-tax-year-2026.mjs"`), `.github/workflows/ci.yml` (`sign-in` job: its own step named "Tax year 2026 intake and drafts" running `npm run test:browser:ty2026`, after the sign-in suite)

**Interfaces:**
- Consumes: the helpers `tests/auth-browser.mjs` and `tests/browser.mjs` use to sign in through the local stack and create a workspace (reuse by import; if they aren't exported, move the minimum into a shared `tests/browser-helpers.mjs` without changing their behaviour).

- [ ] **Step 1:** Write the test: create its own workspace with `current_season = 2027` (never touch other workspaces); a fictional client (e.g. "Avery Testcase") fills the intake with `inc_self_employed` Yes, `inc_gig` Yes, `payment_method` Other with "Pay at the site", `multi_state` Yes, `gcf_consent` Yes, and submits; asserts the form showed "Did you live in two or more states in 2026?", offered no "Check by mail", and didn't ask about energy improvements.
- [ ] **Step 2:** As staff on that case, download the draft in English, Simplified and Traditional Chinese. For each file: it was fetched from `/src/forms/f13614c{,n,t}-2026.pdf`; with pdf-lib, the form's gig Yes, balance-due Other and two-states Yes are ticked, the specify box holds "Pay at the site", and the Form 15080 signature field holds the signature.
- [ ] **Step 3:** It cannot run locally (no Docker). Push and run `gh workflow run ci.yml --ref add-13614c-rev-10-2026`; wait with a 60-minute bound. Expected: the `sign-in` job's new step passes. On red: read the job log and any Playwright trace first.
- [ ] **Step 4:** Add `npm run test:browser:ty2026` to CLAUDE.md's Verification list (under "Anything a browser shows or does", and in the CI bullet: it runs in the `sign-in` job as the step "Tax year 2026 intake and drafts"), and to the developer guide's test list in `docs/developer/` (found by search for `test:auth-browser`), saying the same.
- [ ] **Step 5: Commit** `Browser acceptance for a tax-year-2026 workspace in EN, zh-s and zh-t (#42)`.

### Task 11: Developer documentation

**Files:**
- Modify: the files in `docs/developer/` that a search for `13614-C|f13614c|shaded|FORM_FILES|FIELD_MAPS` names

- [ ] **Step 1:** Describe the per-year forms, maps, shaded keys and tax-year ranges, and add "Adding the next 13614-C revision": download and pin, map from printed labels (not tooltips), shaded keys (new key when a meaning changes), ranges in `docs/intake-questions/`, migrations.
- [ ] **Step 2: Commit** `Developer guide: 13614-C revisions by tax year (#42)`.

### Task 12: Verification

- [ ] **Step 1:** `npm test`; `npm run build:hant -- --check`; `npm run build:intake` then `git status --porcelain` is empty; `npx openspec validate --all`. Expected: all clean.
- [ ] **Step 2:** Push; `gh workflow run ci.yml --ref add-13614c-rev-10-2026`; wait (bounded, 60 min). Expected: `checks`, `database`, `sign-in` (with its tax-year-2026 step), both `story` legs green on the pushed commit; download and review the story screenshots.
- [ ] **Step 3:** With a fictional tax-year-2026 case (unit-built, no live stack), write the EN, zh-s and zh-t drafts and the EN editing copy to the scratchpad and inspect them box by box against the printed labels: two states, refund, balance due Other and specify, gig, vehicle, Form 15080 page, overtime, 1098-VLI, W-2 count. Record what was checked for `verify.md`.
