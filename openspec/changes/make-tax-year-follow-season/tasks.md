## 1. The tax-year helper and templates (plan Task 1)

- [x] 1.1 Add `src/tax-year.mjs` with `caseTaxYear(record, workspace)`, `screenTaxYear(state)`, `FORM_TAX_YEARS = [2025]` and `defaultTaxYear`; make `exitFormTaxYear` a re-export of `caseTaxYear` (D1, D6)
- [x] 1.2 Teach `fill` in `src/language.mjs` `{name+n}` / `{name-n}` for numeric params, with a test that no current template uses `+`/`-` in braces (D5)

## 2. The database resolves the case's tax year (plan Task 2)

- [x] 2.1 Write `supabase/migrations/068_tax_year_follows_season.sql`:
  - the offset columns;
  - `put_intake_field` and `intake_show_if_ok`;
  - `case_tax_year`;
  - `p_tax_year` on `intake_holds`, `check_intake_value`, `intake_visible`, `intake_missing` and `household_rows`;
  - redefinitions of `check_related`, `act_update_contact`, `act_submit` and `act_save_preparer_fields`;
  - drop the old signatures after a search shows no other caller (D3);
  - set `workspaces.current_season`'s default to 2026 (D8)
- [x] 2.2 Add `tests/database-tax-year.mjs` (helpers, offsets, malformed offsets), and move the existing database tests to the new signatures; run them on `database-quick.yml`

## 3. The browser keeps one active tax year (plan Task 3)

- [x] 3.1 `src/intake-catalogue.mjs`:
  - `resolveCatalogue`;
  - `catalogueFor(year)` (memoised; English filled, Chinese as templates, offsets as numbers);
  - the live `CATALOGUE`;
  - `useTaxYear`, `withTaxYear` and `activeTaxYear`;
  - `CATALOGUE_SOURCE` (D4)
- [x] 3.2 Make every module-level read of `CATALOGUE` either explicitly year-free (`catalogueFor(defaultTaxYear)`) or a function of the active catalogue (listed in plan Task 3)
- [x] 3.3 Controller: `syncTaxYear` before every render and after each `savedCase`/`workspace` assignment; load the workspace for client windows too (D4, D6)
- [x] 3.4 Season export: run inside `withTaxYear(answer.season - 1, …)`

## 4. The catalogue holds placeholders (plan Task 4)

- [x] 4.1 Save the catalogue as it is on `main` as `tests/fixtures/intake-catalogue-ty2025.json`; add tests that `catalogueFor(2025)` equals it text-for-text, and that `catalogueFor(2026)` names 2026 (Q7)
- [x] 4.2 Builder:
  - replace `TAX_YEAR` with `{ taxYear: n }` offsets in `RULES`;
  - parse `Year 1900–{taxYear}`;
  - accept only `{taxYear}` / `{taxYear±n}` placeholders, and refuse a fixed year 2000–2099 in loaded text;
  - compare the death-year guard as offsets;
  - `LOADER_VERSION` 3 (D2)
- [x] 4.3 Replace every loaded year in both drafts, and in the builder's titles and leads, with the placeholder (the 15080 date as `{taxYear+2}`); update each draft's header note (D2, C8)
- [x] 4.4 Run `npm run build:intake` (writes `069_intake_catalogue_<hash8>.sql` and the data module); update the existing build tests and the shared database value cases
- [x] 4.5 Season-2027 unit tests (wording, `checkValue`, the spouse rules, `missingToSubmit`, the 15080 date, the range text) and database tests (2026 death year at season 2027, refused at 2026, submit rules, past-season case after Start next season); run them on `database-quick.yml`
- [x] 4.6 Regenerate `src/zh-hant.mjs` with `npm run build:hant` if needed

## 5. Screen text and cards (plan Task 5)

- [x] 5.1 `client-text.mjs`:
  - `{taxYear}` in `frame.title`, `footer.note`, `print.return`, `signin.footnote` and `ref.tax_year`;
  - add `draft.no_form`;
  - pass `{ taxYear }` from `app.mjs`, `views.mjs` and `client-views.mjs`;
  - replace the progress page's hard-coded 2025 (D5, D6)
- [x] 5.2 `document-cards.mjs`: `{taxYear}` in the visa line and the 1099-DA label, resolved in `cardsFor` (D5)
- [x] 5.3 Run `npm run build:hant`; `shell.test.mjs` compares the static title with `frame.title` filled with `defaultTaxYear`

## 6. The draft 13614-C by tax year (plan Task 6)

- [x] 6.1 `draft-form.mjs`:
  - `FORM_FILES`, `FORM_SHA256` and `FIELD_MAPS` keyed by tax year (2025 only);
  - `hasForm`;
  - `draftFields` takes `taxYear` and throws `NO_FORM` for a year without a form;
  - the keys equal `FORM_TAX_YEARS` (D7)
- [x] 6.2 `app.mjs`: `viewDraft` and `editingCopy` refuse with `draft.no_form` when the case's tax year has no form, fetching nothing

## 7. Docs and verification (plan Task 7)

- [x] 7.1 Update the developer docs that describe the catalogue's years, the rules, the database functions or the form files, including how #42 adds a tax year
- [ ] 7.2 Run:
  - `npm test`;
  - `npm run build:hant -- --check`;
  - the `build:intake` clean check;
  - `npx openspec validate --all`.

  Then sync with `main`, push, and run full CI (`ci.yml`) on the branch; record the run for `verify.md`.
