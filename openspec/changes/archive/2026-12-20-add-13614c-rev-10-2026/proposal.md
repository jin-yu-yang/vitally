## Why

PCDC clients use ViTally in the 2027 filing season, for tax year 2026, and the season opens Feb 1. The IRS now publishes Form 13614-C Rev. 10-2026 in English, Simplified and Traditional Chinese, and it changes questions, options, shaded fields and field names. #250 made a case's tax year pick its form and its years, but ViTally holds only the Rev. 10-2025 forms, so every tax-year-2026 draft is refused. This change adds the 2026 forms and the questions they ask, while tax year 2025 stays exactly as it is.

## What Changes

**Forms and field maps**
- From: one set of forms (Rev. 10-2025); a season-2027 draft is refused.
- To: `f13614c-2026.pdf`, `f13614cn-2026.pdf`, `f13614ct-2026.pdf` committed and pinned by SHA-256 beside the 2025 set; a per-language field map for 2026, written from the printed labels (not the IRS tooltips), including the renamed Form 15080 fields and Additional Comments. The draft builder finds each field's page from the PDF, not from its name.
- Impact: non-breaking; tax-year-2025 drafts are byte-for-byte as before.

**Questions that follow the tax year**
- From: every question and option is asked in every tax year.
- To: a question, option, tip, page-text line or wording can be limited to a range of tax years, in the browser and the database alike. From tax year 2026:
  - new `inc_gig` (gig income, after self-employment) and `payment_method_other` (balance due "Other: specify");
  - `refund_method` no longer offers "Check by mail"; `payment_method` offers Bank account and Other only;
  - `evt_energy` is not asked; `evt_other` reads "Purchased a new vehicle";
  - `multi_state` reads "live in two or more states"; Q9.14's tip and the consent date (October 30) change.
- A stored answer whose option the case's tax year doesn't offer counts as unanswered.
- Impact: tax-year-2025 questions and text unchanged.

**Q9.2 tip**
- From: "Some tips may be deductible starting in {taxYear}".
- To: "starting in 2025", a fixed year the build allows as one documented exception.

**Shaded section**
- From: 106 keys for every form.
- To: keys by tax year: 106 for 2025; 103 for 2026 (overtime box and count, 1098-VLI added; 1099-MISC, reported elsewhere, energy, vehicle credit and VIN retired). The database refuses a key outside the case's tax year.

**Default form year**
- The newest form year becomes 2026, so the sign-in footnote and the page title read "tax year 2026".

## Capabilities

### New Capabilities
None.

### Modified Capabilities
- `case-tax-year`: catalogue items limited to tax years; the Q9.2 fixed-year exception; the consent date per year; the newest form year is 2026.
- `client-intake`: the tax-year-2026 questions, options and wording; answers with an option not offered count as unanswered.
- `draft-13614c`: forms for tax years 2025 and 2026, mapped by printed label; Form 15080 and Additional Comments per form.
- `shaded-section`: the shaded keys and their count per tax year, in the browser and the database.

## Impact

- Code: `src/draft-form.mjs`, `src/draft-pdf.mjs`, `src/shaded-fields.mjs`, `src/tax-year.mjs`, `src/intake-catalogue.mjs`, `src/document-cards.mjs`, the shaded editor and upload, `server.mjs` (form allowlist), `app/index.html` (title), `tools/build-intake-catalogue.mjs`.
- Content: `docs/intake-questions/` (both versions), `src/intake-catalogue-data.mjs`, `src/zh-hant.mjs`, three new PDFs under `src/forms/`.
- Database: `070_tax_year_ranges.sql` (hand-written) and `071_intake_catalogue_<hash8>.sql` (generated). Hand-applied on hosted after #322's 068/069, before merge.
- Depends on #250 (PR #322): this branch stacks on `make-tax-year-follow-season` and merges after it.
- Checks: unit, database, sign-in (footnote text), browser story, `build:hant -- --check`.
