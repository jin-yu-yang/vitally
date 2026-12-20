## 1. Form files for tax year 2026

- [x] 1.1 Download the three Rev. 10-2026 forms from irs.gov, check their SHA-256 against design D5 / brainstorm Part B §1 (stop and ask on a mismatch), and commit them as `src/forms/f13614c-2026.pdf`, `f13614cn-2026.pdf`, `f13614ct-2026.pdf`, as downloaded
- [x] 1.2 Add `FORM_FILES[2026]` and `FORM_SHA256[2026]`; set `FORM_TAX_YEARS = [2025, 2026]`; the pin test covers both years
- [x] 1.3 Widen `server.mjs`'s form allowlist to the 2026 files, with its test

## 2. Tax-year ranges in the catalogue builder

- [x] 2.1 Parse the range tags (question `**Tax years**` line, option, tip, page-text line, alternative wording) in `tools/build-intake-catalogue.mjs`; refuse a range with no bound, `from > to`, and overlapping wordings, naming the line
- [x] 2.2 Build a question range into a `{ op: "taxYear", from, to }` show-if condition; options, tips and page-text lines keep `taxYears`; wordings go to `wordingByYear`
- [x] 2.3 Add `FIXED_YEAR_EXCEPTIONS` with the one `inc_tips` / 2025 entry; tests: the exception is in use, and a fixed year elsewhere (another tip, Q9.2's wording) still fails
- [x] 2.4 Set `LOADER_VERSION = 4`

## 3. The browser resolves ranges

- [x] 3.1 `resolveCatalogue(raw, year)` drops out-of-range options, tips and page-text lines and picks the in-range wording; the show-if evaluator holds `taxYear` with the active year
- [x] 3.2 `checkValue` refuses an option not offered; `visibleAnswers` drops it (D2), so missing-before-Submit, the draft, cards and the export follow
- [x] 3.3 Unit tests: a 2026-only question, an option to 2025, an alternative wording, a stale `check` answer on a 2026 draft (not sent, counts as missing, other answers save), and the 2025 whole-catalogue fixture still equal

## 4. Catalogue content

- [x] 4.1 Edit `docs/intake-questions/intake-questions.md` and `intake-questions-senior-v2.md` per design D3: `multi_state` and its tip, `refund_method`, `payment_method` and new `payment_method_other`, Q9.14's tip, new `inc_gig`, Q9.2's tip with 2025, `evt_energy`, `evt_other`, the Section 14 consent date; English and 简体, both versions
- [x] 4.2 Update Appendix A and B of both documents for both revisions
- [x] 4.3 Run `npm run build:intake` (writes `src/intake-catalogue-data.mjs` and `071_intake_catalogue_<hash8>.sql`) and `npm run build:hant`; commit `src/zh-hant.mjs`

## 5. Database (070)

- [x] 5.1 Search `supabase/migrations/` for every caller of the functions 070 replaces; write `070_tax_year_ranges.sql` per design D8, changed lines marked `-- 070`
- [x] 5.2 Database tests: a 2026-only question visible and required only in tax year 2026; an option out of range refused on save and counted missing at Submit; a show-if `taxYear` malformed at load refused
- [x] 5.3 Database tests: `check_preparer_fields` accepts both years' keys; a 2026 case refuses a 2025-only key and a 2025 case refuses a 2026-only key; stored rows stay valid
- [x] 5.4 Run the touched database test files on `database-quick.yml` (no local Docker)

## 6. Draft field maps for 2026

- [x] 6.1 Restructure `FIELD_MAPS[year]` per form (`en`, `zh-s`, `zh-t`) with `comments` and `consent`; the 2025 map keeps identical output (existing draft tests unchanged)
- [x] 6.2 Write `FIELD_MAPS[2026]` per design D5, each name checked against the printed label beside its widget, never the tooltip
- [x] 6.3 `draft-pdf.mjs`: take each field's page from its widget; gate Form 15080 by the map's `consent` list; use the form's `comments` field
- [x] 6.4 Tests: every `draftFieldNames(form, 2026)` exists with its type; rectangle pins for the two-states rows, the EN gig No, the balance-due Other boxes, the zh-s W-2 vs overtime count, and 1098-VLI; a 2026 draft per language with consent, without consent, and with long notes

## 7. Shaded keys per tax year

- [x] 7.1 `shadedFieldsFor(taxYear)` in `shaded-fields.mjs` per design D6 (106 for 2025, 103 for 2026, names per form, labels per year)
- [x] 7.2 Pass the case's tax year to every user: the draft fill, the editing copy, `readShaded`, `checkShaded`, `reviewRows`, the editor and the case page's counts
- [x] 7.3 Tests: every 2026 key names one field in each 2026 form and no shaded field is left without a key; the 2026 editing copy has exactly 103 fields; an upload of a 2026 copy reads overtime and 1098-VLI

## 8. Document cards

- [x] 8.1 From tax year 2026 the app tax summary card is asked by `inc_gig` (yes or not sure), and still shows when `inc_self_employed` is not sure (`inc_gig` hidden), with a test for that case; the `other_event` card's reason reads "you bought a new vehicle" (简体 too); tests for both years

## 9. Newest form year 2026

- [x] 9.1 Update `app/index.html`'s static title; make unit tests that mean tax year 2025 say so with `withTaxYear(2025, …)` rather than changing what they assert
- [x] 9.2 Update the sign-in and story checks that read the footnote ("tax year 2026")

## 10. Tax-year-2026 browser acceptance

- [x] 10.1 Add `tests/browser-tax-year-2026.mjs` and script `test:browser:ty2026`: its own workspace at season 2027, a client fills a fictional tax-year-2026 intake, staff download the draft in EN, zh-s and zh-t, each built on its Rev. 10-2026 file with the 2026 boxes ticked
- [x] 10.2 Run it in CI's `sign-in` job as its own step "Tax year 2026 intake and drafts", after the sign-in suite
- [x] 10.3 List `test:browser:ty2026` in CLAUDE.md's Verification section and in `docs/developer/`, saying it runs in the `sign-in` job

## 11. Documentation

- [x] 11.1 Update the developer guide where it describes the forms, the field map and the shaded keys (found by search in `docs/developer/`), including how to add the next revision

## 12. Verification

- [ ] 12.1 `npm test`, `npm run build:hant -- --check`, and `npm run build:intake` leaves nothing to commit
- [ ] 12.2 Full CI on the pushed branch: `checks`, `database`, `sign-in` (with the tax-year-2026 browser test), both `story` legs; review the story screenshots
- [ ] 12.3 Fill a fictional tax-year-2026 case and inspect its draft in all three languages and its editing copy, box by box against the printed labels
