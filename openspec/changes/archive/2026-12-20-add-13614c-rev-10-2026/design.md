## Context

- **The mechanism this builds on (#250, `make-tax-year-follow-season`, PR #322, not merged):**
  - a case's tax year is `coalesce(season, workspace.current_season) − 1`: `caseTaxYear` in `src/tax-year.mjs`, `vitally_private.case_tax_year(p_case)` in 068;
  - the browser keeps one active tax year (`useTaxYear`, `withTaxYear`, `catalogueFor(year)` memoised, `CATALOGUE` a live binding);
  - the database passes `p_tax_year` through `intake_holds`, `check_intake_value`, `intake_visible`, `intake_missing` and `household_rows`, from `check_related`, `act_update_contact`, `act_submit` and `act_save_preparer_fields`;
  - `FORM_FILES`, `FORM_SHA256` and `FIELD_MAPS` in `src/draft-form.mjs` are keyed by tax year and hold only 2025; `FORM_TAX_YEARS = [2025]`; `defaultTaxYear` is its newest year;
  - the builder refuses a fixed year 2000–2099 in loaded text (`FIXED_YEAR` in `tools/build-intake-catalogue.mjs`).
- **Today's form code:**
  - `draft-form.mjs` has one name table with an `en` / `zh` family split (four marital boxes, rental-income nesting), one `COMMENTS_FIELD`, and Form 15080 fields under `page6[0]`.
  - `draft-pdf.mjs` decides the consent page with `name.includes(".page6[0].")` and a field's page with `/\.page(\d+)\[0\]\./`.
  - `shaded-fields.mjs` lists 106 keys with one name per family; `check_preparer_fields` (039, a table CHECK on `preparer_shaded_fields`) repeats the key lists.
  - `server.mjs` serves only `f13614c[nt]?-2025.pdf` among the 13614-C files.
- **The IRS change:** brainstorm.md Part B, the full comparison of Rev. 10-2025 and Rev. 10-2026. Re-downloaded Dec 19: the three SHA-256s match Part B §1; 5 of the 106 shaded names are gone in each language and two overtime fields are new.
- **Constraints:**
  - season 2026 (tax year 2025) stays byte-for-byte and text-for-text (Hailey, Dec 1);
  - map from printed labels only; several 2026 tooltips are wrong (Part B §2.6);
  - fictional data only; migrations hand-written and final once applied; 繁體 generated;
  - no local Docker: database runs on CI (`database-quick.yml` while iterating, the full CI run in verify).
- **Timing:** the 2027 season (tax year 2026) opens Feb 1. Until this lands, season-2027 drafts are refused by #250's design.
- **Stakeholders:** Hailey (design, merge), PCDC (questions 1 and 3 below), the group's wording review (new Chinese text).

## Goals / Non-Goals

**Goals:**
- Tax-year-2026 cases are asked what Rev. 10-2026 asks, and their draft and editing copy are built on Rev. 10-2026 in the chosen language, every box beside the label it means.
- Tax-year-2025 cases are unchanged: questions, text, drafts, shaded keys.
- The browser and the database agree on what a tax year asks and accepts.
- The Q9.2 tip names 2025 for every tax year, as a documented exception.

**Non-Goals:**
- A client question about qualified overtime (a follow-up for PCDC).
- Changing new workspaces' default season (2026, from #250 D8).
- Form 14446, the Exit Form, the landing page.
- Stripping XFA from the forms.
- A second catalogue or a new intake version.

## Decisions

### D1: Catalogue items can be limited to tax years
- **Choice:** a question, an option, a tip, a page-text line, or an alternative wording may carry a tax-year range `{ from?, to? }` (inclusive, fixed years).
  - **Draft syntax** in `docs/intake-questions/` (both documents): a tag at the start of the line, `[tax years to 2025]` or `[tax years from 2026]`:
    - after a question heading, `**Tax years** from 2026` limits the question;
    - on an option line, right after `- `: `` - [tax years to 2025] `check` Check by mail / 邮寄支票 ``;
    - on a tip or a page-text line: `> [tax years from 2026] Tip: …`;
    - an alternative wording: `> [tax years from 2026] Wording: English / 中文` (and the senior document's own).
  - **Built catalogue:** a question range becomes a show-if condition `{ op: "taxYear", from, to }` added to its show-if (so every rule that follows visibility follows it); an option, tip or page-text line keeps `taxYears: { from, to }`; alternative wordings sit in `wordingByYear: [{ from, to, wording }]`. The builder refuses overlapping wordings, a range with neither bound, and `from > to`.
  - **Browser:** `resolveCatalogue(raw, year)` drops out-of-range options, tips and page-text lines and picks the wording in range; the show-if evaluator holds `taxYear` against the active tax year. A null year resolves with `defaultTaxYear`, as in #250.
  - **Database (070):** `intake_show_if_ok` accepts `taxYear` (integers, at least one bound); `intake_holds` evaluates it with `p_tax_year` (never holds when `p_tax_year` is null and a bound is set); `put_intake_field` stores option ranges in a new `option_tax_years jsonb` column (value → `{from, to}`), refusing a malformed one.
  - The fixed years in tags are attribute syntax, not loaded text, so the `FIXED_YEAR` guard doesn't see them.
- **Why:** one catalogue and one set of IDs; every year's text side by side, so a wording fix is made once; the mechanism already resolves per year on both sides.
- **Alternatives considered:**
  - one catalogue for every year: breaks the Dec 1 constraint and prints answers with no box on the 2025 forms;
  - a copy of the catalogue per tax year: every later fix made twice, and the loader and `intake_fields` assume one catalogue per version;
  - offset ranges (`{taxYear}`-relative): a form revision is a fixed year, not an offset.

### D2: An answer whose option isn't offered counts as unanswered
- **Choice:** a stored single-choice value, or an element of a multi-choice value, whose option is out of range for the case's tax year is ignored for that case:
  - browser: `visibleAnswers` drops it, so the form shows no choice, the review step lists the question as missing, the draft ticks nothing, cards and the season export don't see it. `checkValue` refuses it against the resolved catalogue, so `savePayload` (which sends no value that fails its check) never sends it, and a save of other answers still goes through;
  - the database's `document_card_rules()` lists card ids and types only, not what asks them, so the card changes in D3 need no database change;
  - database: `check_intake_value` refuses saving it (`VALIDATION`); `intake_missing` counts a required question with only such a value as missing; `intake_answered` stays as it is.
  - Nothing stored is rewritten.
- **Why:** only a leftover draft carried over Start next season can meet this (past seasons are read-only). The client chooses again; nothing is answered for them.
- **Alternatives considered:** map to "Other" with the old wording (answers for the client); clear old values in a migration (rewrites rows; a wrong rule loses answers).

### D3: The tax-year-2026 catalogue
All from tax year 2026 unless said; tax year 2025 keeps its current items.

| ID | Change |
|---|---|
| `multi_state` (Q5.1) | wording "Did you live in two or more states in {taxYear}?" / "{taxYear} 年，您是否在两个或以上的州居住过？"; tip "For example, you moved from one state to another during the year." (PCDC question 1) |
| `refund_method` (Q7.1) | option `check` to 2025 |
| `payment_method` (Q7.2) | options `direct_pay`, `installment`, `mail` to 2025; new option `other` "Other / 其他" from 2026 |
| `payment_method_other` (Q7.2a, new) | "Please specify / 请说明", text, optional, show if `payment_method = other` |
| `inc_self_employed` (Q9.14) | tip without its last sentence (the app summary moves to `inc_gig`) |
| `inc_gig` (Q9.14b, new) | "Did you have gig income (rideshare, food or grocery delivery, etc.)?" / "您是否有零工收入（网约车、外卖或生鲜配送等）？", Yes / No / Not sure, required, show if `inc_self_employed = yes`; tip: upload the app's yearly tax summary |
| `inc_tips` (Q9.2) | tip names the fixed year 2025 (D4), every year |
| `evt_energy` (Q11.5) | asked to 2025 only |
| `evt_other` (Q11.6) | wording "Purchased a new vehicle / 购买了新车"; `evt_other_desc` unchanged (PCDC question 3) |
| Section 14 page text | "valid through **October 30, {taxYear+2}**" / "{taxYear+2} 年 10 月 30 日"; 2025 keeps November 30 |

- Senior wording is written for each new or changed item in `intake-questions-senior-v2.md` with the same IDs. 简体 is written with the English; 繁體 is generated.
- Appendix A and B of both documents describe both revisions (not loaded).
- **Document cards (`document-cards.mjs`):** from tax year 2026 the "app's yearly tax summary" card is asked by `inc_gig` (yes or not sure) instead of `inc_self_employed`, and also shows when `inc_self_employed` is not sure, because `inc_gig` is hidden then (Hailey's ruling 5); the `other_event` card's reason reads "you bought a new vehicle" / "购买了新车". The `energy` card disappears with `evt_energy`, because cards read visible answers. Cards gain the active tax year for these two choices.

### D4: The Q9.2 tip's fixed year
- **Choice:** the builder keeps a list `FIXED_YEAR_EXCEPTIONS` of `{ id, year, why }`, today one entry: `inc_tips`, `2025`, "the year the tips deduction started, not the return's year (#42)". A fixed year is allowed only in that question's tips, in both documents and both languages, and only that year. A test proves the exception is in use (each listed exception matches a tip) and that a fixed year anywhere else still fails the build.
- **Why:** Hailey's comment on #42. For tax year 2025 the text is identical to today's.
- **Alternatives considered:** `{taxYear-1}` for 2026 (wrong again in 2027); a general escape syntax (would weaken the guard everywhere).

### D5: Form files and maps per tax year and language
- **Files:** `src/forms/f13614c-2026.pdf`, `f13614cn-2026.pdf`, `f13614ct-2026.pdf`, committed as downloaded (XFA kept, like the 2025 files), under `FORM_FILES[2026]`, with `FORM_SHA256[2026]` from brainstorm Part B §1. `FORM_TAX_YEARS = [2025, 2026]`. `server.mjs` serves `f13614c[nt]?-(2025|2026).pdf`.
- **Maps:** `FIELD_MAPS[year]` holds, per form (`en`, `zh-s`, `zh-t`), everything that differs: the marital boxes, rental nesting, the two-states pair, the payment boxes and "specify" box, the GIG pair, `comments` (the Additional Comments field) and `consent` (the four Form 15080 fields). The 2025 map expresses today's `en` / `zh` split per form, with identical output. `familyOf` goes.
- **2026 entries** (prefix `form1[0].` omitted), all checked against the printed label beside the widget:
  - `multi_state`: EN `page1[0].liveTwoStates[0].twoStatesYes/No[0]`; zh-s `page1[0].anyoneElseClaim[0].didYouLive[0].liveYes/No[0]`; zh-t `page1[0].liveWorkStates[0].liveWorkYes/No[0]`;
  - `payment_method`: `bank_account` `blanceBankAccount[0]` in all; `other` EN `blanceMailPayment[0]`, zh-s `blanceDirectPay[0]`, zh-t `otherOption[0]`; `payment_method_other` EN and zh-s `haveBlanceDue[0].TextField1[0]`, zh-t `haveBlanceDue[0].otherSpecify[0]`;
  - `refund_method`: no `check` box;
  - `inc_gig`: EN `receivedMoneyFrom[0].lossLastReturn[0].gigIncomeYes[0]` / `…lossLastReturn[0].reportLossNo[1]`; zh `receivedMoneyFrom[0].gigIncome[0].gigIncomeYes[0]` / `gigIncomeNo[0]`;
  - `evt_other`: `otherPurchase[0]` (now "Purchased a new vehicle"); no `evt_energy` box;
  - Form 15080: EN `page1[1].…`, zh-s `page7[0].…`, zh-t `page6[0].…`;
  - Additional Comments: zh-s `page5[0].AdditionalNotesComments[0]`, EN and zh-t unchanged.
  - Comment lines: each form's map also lists `commentLines`, the baselines of the ruled lines of its Additional Comments box (read from page 5), and the draft writes one comment line on each rule. The 2026 Chinese boxes' rules are unevenly spaced, so a fixed pitch from the top would drift off them.
- **Pages from the PDF:** `draft-pdf.mjs` takes a field's page from its widget (the widget's page reference, else the page whose annotations hold it), not from its name. The consent page stays blank unless `consentPage`, by the map's `consent` list, not `page6`. Shaded notes take their page the same way.
- **Tests pin the traps** by widget rectangle against the committed PDFs: the two-states row on each form, the GIG row's No box on EN, the zh-s W-2 count vs overtime count, the balance-due Other box on each form, and the 1098-VLI box. Every name `draftFieldNames(form, 2026)` gives exists in its PDF, with the right type.
- **Why per form:** zh-s and zh-t no longer share names (Part B §3). **Why pages from the PDF:** `page1[1].` and `page7[0].` break both name rules, and the next revision may rename again.
- **Alternatives considered:** a page number written into the map per field (works, but must be kept in step by hand).

### D6: Shaded keys per tax year
- **Choice:** `shaded-fields.mjs` gains `shadedFieldsFor(taxYear)`:
  - 2025: today's 106 keys, names and labels.
  - 2026: 103 keys. Retired: `income1099Misc`, `income1099MiscCount`, `incomeReportedElsewhere`, `infoEnergyImprovement`, `infoVehicleCredit`, `infoVin`. New: `incomeQualifiedOvertime` (box), `incomeQualifiedOvertimeCount` (count), `info1098Vli` (box). Labels: household "Income under $5,300", `incomeOther` "Other income (e.g. 1099-MISC)", "Qualified overtime", "Qualified overtime #", "1098-VLI".
  - 2026 names per form: overtime EN `incomeIncluded[0].qualifiedOT[0]` / `qualifiedOTNumber[0]`, zh-s `formW2s[1]` / `formW2sNumber[0]`, zh-t `formW2s[1]` / `formW2sNumber[1]`; W-2 count zh-s `formW2sNumber[1]`; 1098-VLI EN and zh-t `vinNumber[0].numberVIN[0]`, zh-s `vinNumber[0].vinNumber[0]`.
- Every user of the shaded table takes the case's tax year: the draft fill, the editing copy (keeps exactly that year's count fillable), `readShaded` (upload), the editor, the case page's counts, `checkShaded`, `reviewRows`.
- **Database (070):** `check_preparer_fields` (the table's shape check) accepts the union of both years' keys, with the new count among the counts, so every stored row stays valid. New `vitally_private.shaded_keys(p_tax_year int) returns text[]`. `act_save_preparer_fields` (copied from 068) refuses any key not in `shaded_keys(case_tax_year(p_case))` with `VALIDATION`.
- **Why retire `infoVehicleCredit`:** the 1098-VLI box means a vehicle-loan interest statement, not a vehicle credit; a stored value must never change meaning.
- **Alternatives considered:** relabel `infoVehicleCredit` (silently changes what stored values mean); one key set for all years (2025 copies would gain boxes their PDF doesn't have).

### D7: Newest form year 2026
- `defaultTaxYear` becomes 2026. The sign-in footnote and the static title in `app/index.html` read "tax year 2026". Unit tests that rely on the default year and expect 2025 text pass the year explicitly (`withTaxYear(2025, …)`) rather than changing what they assert.
- `draftFields`' `defaultQuestion` helpers read only year-free parts (types, field lists), so the default year doesn't change them.

### D8: Migrations
- `070_tax_year_ranges.sql`, hand-written; replaced functions copied from their latest migration with changed lines marked `-- 070`:
  1. `intake_fields.option_tax_years jsonb`;
  2. `intake_show_if_ok` and `intake_holds` with the `taxYear` op;
  3. `put_intake_field` storing option ranges;
  4. `check_intake_value` refusing an option out of range for `p_tax_year`;
  5. `intake_missing` counting a value with no offered option as missing (single choice; a multi-choice with no offered element);
  6. `check_preparer_fields` with the union of keys; `shaded_keys(int)`;
  7. `act_save_preparer_fields` refusing keys outside the case's year.
  - A search of `supabase/migrations/` at apply time names every caller of each replaced function.
- `071_intake_catalogue_<hash8>.sql`, generated by `npm run build:intake` with `LOADER_VERSION = 4`.
- If `main` has taken 070/071 when this merges, renumber.

## Risks / Trade-offs

- [Risk] A 2026 name sits beside a different label than mapped (tooltips are wrong, names are reused). → Mitigation: map from printed labels; rectangle tests for every known trap; a test that every mapped name exists with the right type; staff check a filled 2026 draft in each language in verify (screenshots from the story or a fixture).
- [Risk] Tax year 2025 changes by accident. → Mitigation: #250's whole-catalogue comparison for 2025 against the committed fixture stays; the 2025 draft field tests stay unchanged; the 2025 shaded key test stays at 106.
- [Risk] Browser and database disagree on a range. → Mitigation: the same catalogue drives both; database tests for an out-of-range option (save refused, submit missing), a 2026-only question (visible and required only in 2026), and a shaded key outside the year.
- [Risk] Moving `defaultTaxYear` to 2026 changes many unit tests' text. → Mitigation: tests that mean tax year 2025 say so; the story runs on season 2026 workspaces (tax year 2025) and changes only where it reads the sign-in footnote.
- [Risk] irs.gov reissues a form before apply. → Mitigation: the SHA-256 pin fails; apply stops and asks.
- [Trade-off] A leftover draft carried into tax year 2026 must re-answer a refund or payment question. → Accepted (D2).
- [Trade-off] The 2026 Additional Comments box is 25–30 % shorter, so long notes continue on more pages. → Accepted; the builder already continues. The comment lines follow each form's ruled lines (`commentLines`), not a fixed pitch.
- [Trade-off] This branch stacks on PR #322; it can't merge first. → Accepted; it merges right after.

## Migration Plan

- **Order on hosted:** 068 and 069 (#322) first; then, after this PR is approved and before it is merged, hand-apply 070 then 071. Tax year 2025 behaves the same before and after.
- **Check before applying:** `select id, current_season from public.workspaces` (any workspace already in season 2027 gets the 2026 questions immediately).
- **Rollback:** a later migration restoring 069's functions and the previous catalogue, plus reverting the code; stored 2026 answers and shaded values stay in their rows.
- **CI:** `checks`, `database`, `sign-in` (with the tax-year-2026 browser test, D9) and both `story` legs on the PR; `database-quick.yml` with the touched database test files while iterating. No local Docker.

### D9: Acceptance in a tax-year-2026 workspace (Hailey's ruling 8)
- **Choice:** new workspaces keep season 2026 as their default. A separate browser test, `tests/browser-tax-year-2026.mjs` (script `test:browser:ty2026`), creates its own workspace at season 2027, fills a fictional tax-year-2026 intake as a client (including gig income and balance due Other), and as staff downloads the draft in English, Simplified and Traditional Chinese. Each download must be built on that language's Rev. 10-2026 file and tick the 2026 boxes the answers reach.
- **Where it runs (approved Dec 19):** its own step, "Tax year 2026 intake and drafts", in CI's `sign-in` job after the sign-in suite, which already has a fresh stack and Playwright Firefox. The story legs stay as they are. CLAUDE.md's Verification list and the developer guide name the script and say it runs in the `sign-in` job.
- **Why:** the story runs on season-2026 workspaces, so without this nothing exercises a 2026 case end to end in a browser.
- **Alternatives considered:** a third story leg (doubles the story's 20–25 minutes for one path); moving the default season to 2027 (out of scope, ruling 8).

## Open Questions

All decided by Hailey on Dec 19 (brainstorm.md, Rulings):

1. **D1 tax-year ranges:** approved.
2. **D2 unanswered rule:** approved: unanswered, stored, never sent.
3. **D3 `multi_state`:** follow the 2026 form (lived-in states only). On the PCDC question list; a later change may add work back.
4. **D3 no general "other event":** follow the 2026 form. On the PCDC question list; a later change may add it back.
5. **D3 app summary card:** follows `inc_gig` in 2026, and still shows when `inc_self_employed` is not sure (tested).
6. **D6 1098-VLI:** new key; `infoVehicleCredit` retired.
7. **D5 XFA:** PDFs committed as downloaded.
8. **Default season** stays 2026; acceptance added as D9.
9. **Out of scope** as listed. The Chinese wording review (new `inc_gig`, `payment_method_other`, `multi_state`, `evt_other` and tip wording) happens before the January training; owner Hailey.
