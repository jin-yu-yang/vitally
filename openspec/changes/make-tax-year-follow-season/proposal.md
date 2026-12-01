## Why

The pilot season (2027) files tax year 2026, but every year a client reads or answers is fixed to 2025: the intake questions, the spouse rules and the death-year range, client text, two document cards, and the 13614-C files. Once Start next season moves a workspace to 2027, the server would refuse a 2026 death year and the questions would ask about 2025. The tax year has to follow the case's season before the pilot.

## What Changes

**Where a case's tax year comes from**
- From: 2025 everywhere (`TAX_YEAR` in the catalogue builder, literal text).
- To: the case's season − 1. A case without a season (a draft) uses the workspace's current season − 1. A past-season case keeps its own year.
- Reason: the season is the filing year, as the season label "2027 for TY 2026" already says.
- Impact: non-breaking on season 2026, where every screen, draft and validation stays exactly as it is.

**Intake catalogue**
- From: literal years in both drafts and in the builder's step titles and leads; `spouse_death_year` 1900–2025; widowed rules 2023–2025.
- To: the text placeholder `{taxYear}` (and offsets such as `{taxYear+2}` for the Form 15080 consent date). Number bounds and rule values become offsets from the tax year: `{ "taxYear": 0 }` and `{ "taxYear": -2 }`. A new catalogue migration is written by `npm run build:intake`.
- Impact: the loaded catalogue keeps the placeholders. The browser and the database resolve them per case.

**Database checks**
- From: `check_intake_value` and `intake_holds` read fixed numbers.
- To: a new helper `case_tax_year(case)`. `intake_holds`, `check_intake_value`, `intake_visible`, `intake_missing` and `household_rows` take the case's tax year. Their callers pass it: saving answers, updating contact details, submitting, and saving the preparer's shaded section.
- Impact: a season-2027 case accepts a 2026 death year.

**Screen text**
- `frame.title`, `footer.note`, `print.return`, `signin.footnote`, `ref.tax_year`, the progress page's tax-year value, and the visa and 1099-DA card lines name the case's tax year.
- Text with no case uses the workspace's current season. Before sign-in, it uses the newest tax year ViTally has a 13614-C for.
- 繁體 stays generated from the source strings, which keep the placeholder.

**Draft Form 13614-C**
- From: one set of Rev. 10-2025 files.
- To: files, hashes and the field map keyed by tax year, holding 2025 only.
- A case whose tax year has no form is refused with "This year's Form 13614-C isn't in ViTally yet. Ask the person who maintains ViTally." (en / 简 / 繁).

Out of scope:
- the Rev. 10-2026 forms and wording (#42);
- `SAMPLE_DOCUMENT_FILENAME`;
- migration 010's `current_season` default;
- the landing page.

## Capabilities

### New Capabilities
- `case-tax-year`: which tax year a case belongs to, and how intake text, year rules and screen text follow it, in the browser and on the server.

### Modified Capabilities
- `client-intake`: the spouse rules, the death-year range, the wording without a spouse, the "who" questions and the 14446 spouse signature are stated against the case's tax year instead of 2025.
- `draft-13614c`: the not-sure lines and the spouse lines are stated against the tax year. The draft uses the form for its tax year, or refuses.
- `draft-14446`: the spouse block's rule is stated against the tax year.

## Impact

- **Catalogue:**
  - `docs/intake-questions/*.md`
  - `tools/build-intake-catalogue.mjs` (`LOADER_VERSION` 3)
  - `src/intake-catalogue-data.mjs`
  - new migrations `066_tax_year_follows_season.sql` and `067_intake_catalogue_<hash>.sql`
- **Front end:**
  - `src/tax-year.mjs` (new)
  - `src/intake-catalogue.mjs` (active tax year)
  - `src/language.mjs` (`fill` offsets)
  - `src/client-text.mjs`, `src/zh-hant.mjs`
  - `src/document-cards.mjs`
  - `src/draft-form.mjs`, `src/exit-form.mjs`
  - `src/controller.mjs` (sets the year; loads the workspace for client windows too)
  - `src/app.mjs`, `src/views.mjs`, `src/client-views.mjs`
  - `src/season-export.mjs`
- **No new RPC, policy or realtime message.** Client windows read their own workspace row, which RLS already allows.
- **Hosted:** deploy 066 and 067 on merge day. Season 2026 behaves exactly as today.
- **Tests:**
  - intake-build, intake-catalogue, intake-form, client-text/shell, draft-form, document-cards, exit-form and season-export unit tests;
  - `tests/database-intake.mjs` (TY 2026 and past-season cases);
  - the story run unchanged.
