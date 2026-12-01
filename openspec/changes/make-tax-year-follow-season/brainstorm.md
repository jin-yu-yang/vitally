# Brainstorm: the tax year follows the season (#250)

Raw capture. The design was agreed by Hailey on Dec 1, 2026 (claude.ai project doc
"tax-year-and-13614c-2026-decisions.md"), and handed over in the request that
started this change. Issue #250 (read Dec 1) agrees with it: its Nov 21
decisions say years in questions, rules and client text follow the season, and
it leaves open "which season a leftover draft's questions belong to", which
the Dec 1 design answers (a case without a season uses the current one).
Everything marked **(my call)** below is an implementation choice made while
writing the change, not something Hailey decided; it is listed for review.

## Background

- The pilot season (Jan–Apr 2027) files TY 2026. Start next season (#240,
  migration 055) moves `workspaces.current_season` from 2026 to 2027. Every
  year a client reads or answers is still fixed to 2025:
  - the two intake drafts in `docs/intake-questions/` (35 and 36 mentions),
    the step titles and leads written in `tools/build-intake-catalogue.mjs`,
    its `TAX_YEAR = 2025` and the spouse rules built from it (2023 and 2025);
  - `spouse_death_year`'s range 1900–2025, loaded into
    `vitally_private.intake_fields.max_value`, and the rules' `gte`/`lte`
    numbers loaded into `show_if`;
  - client text (`frame.title`, `footer.note`, `print.return`,
    `signin.footnote`, `ref.tax_year`), the progress page's hard-coded
    "2025" beside `progress.tax_year` (client-views.mjs:430), and two
    document-card lines (visa, 1099-DA);
  - the 13614-C files (`f13614c*-2025.pdf`, Rev. 10-2025) in
    `src/draft-form.mjs`.
- What a case's season means today: migration 010 numbers a case into the
  workspace's current season on submit, so a draft has `season` null. 055
  makes past-season cases read-only (lock_case) and lets a leftover draft
  submit into the new season. The Exit Form (`exitFormTaxYear`) and the
  preparer shaded section (`shadedCaseRules`, `act_save_preparer_fields`)
  already use "the case's season, else the workspace's current season".
- At season 2027 (TY 2026), the server would refuse a 2026 death year
  (`max_value` 2025), and the spouse rules would never switch on for a 2026
  death. That is the bug the acceptance criteria name.

## Decisions (agreed Dec 1)

- **Q1. Where the tax year comes from.** Tax year = the case's season − 1.
  A past-season case keeps its own year; a new case (no season yet) uses the
  workspace's current season. So a leftover draft follows the current season
  once the season starts (answers the open point in #250).
- **Q2. The catalogue.** Every hard-coded year in both drafts becomes a
  placeholder: text `{taxYear}`, with offsets such as `{taxYear-1}` where
  needed. Number rules become offsets from the tax year: `spouse_death_year`
  max = tax year; the widowed rules' `gte` = tax year − 2 and `lte` = tax
  year. `npm run build:intake` writes a new catalogue migration; the loaded
  catalogue keeps the placeholders.
- **Q3. Both sides resolve.** The browser and the database resolve
  placeholders from the case's season. In the database,
  `check_intake_value` (through `check_related` and `act_update_contact`)
  and `intake_holds` (through `intake_visible` and `intake_missing`) get the
  case's tax year; the case row is in hand in each caller. Client intake
  drafts are included.
- **Q4. UI text.** `client-text.mjs` (`frame.title`, `footer.note`,
  `print.return`, `signin.footnote`, `ref.tax_year`) and
  `document-cards.mjs` (visa line, 1099-DA line) use the same placeholder.
  Text not tied to a case uses the workspace's current season. `zh-hant.mjs`
  keys stay the source strings with the placeholder; `npm run build:hant`
  regenerates it, and the year is filled in after the lookup.
- **Q5. Form files.** `FORM_FILES`, `FORM_SHA256` and the field map are keyed
  by tax year, with only 2025 (the current Rev. 10-2025 files). #42 adds
  2026. A case whose tax year has no form gets a clear refusal in English,
  简体 and 繁體: "This year's Form 13614-C isn't in ViTally yet. Ask the
  person who maintains ViTally."
- **Q6. Out of scope.** The Rev. 10-2026 content (#42), the
  `SAMPLE_DOCUMENT_FILENAME` (`demo-mileage-record-2025.pdf`), and 010's
  `current_season` column default.
- **Q7. Acceptance.**
  - On season 2026 (TY 2025), every screen, draft PDF and validation is
    byte-for-byte or text-for-text unchanged. Unit tests compare the resolved
    catalogue text with today's.
  - A season-2027 case reads 2026, accepts a 2026 death year, and its draft
    is refused, because there is no 2026 form yet.
  - A past-season case keeps its year after Start next season (database
    test).
- **Q8. Process.** Don't start Docker; use `database-quick.yml` while
  iterating and full CI on the PR. This step writes the plan, runs
  `openspec validate`, pushes the branch (no PR), and stops for review.

## Implementation calls (my call, for review)

### C1. How an offset is written in the catalogue JSON
- **Choice:** an object `{ "taxYear": <offset> }` wherever a number used to
  be: a question's `min`/`max`, and a show-if `gte`/`lte` `value`. In the
  draft markdown, the ID line reads `Year 1900–{taxYear}`. In the builder,
  the rules use `{ taxYear: -2 }` and `{ taxYear: 0 }`.
- **Alternatives:** a string `"{taxYear-2}"` (re-parsed in SQL and JS, and
  mixable with real strings); a separate `maxOffset` key (two ways to say a
  max). The object is typed: JSON number = fixed, object = relative.

### C2. How the database stores and resolves it
- **Choice:** a new migration, `066_tax_year_follows_season.sql`, before the
  generated catalogue migration (067):
  - adds `min_tax_year_offset` and `max_tax_year_offset` (int, null) to
    `intake_fields`;
  - `put_intake_field` accepts a number or `{taxYear: int}` for min/max;
  - `intake_show_if_ok` accepts `{taxYear: int}` as a `gte`/`lte` value;
  - adds `vitally_private.case_tax_year(p_case)` =
    `coalesce(p_case.season, workspace.current_season) − 1`, the same
    fallback 039/050 already use;
  - adds `p_tax_year int` to `intake_holds`, `check_intake_value`,
    `intake_visible`, `intake_missing` and `household_rows`, and drops the
    old signatures;
  - redefines the callers to pass `case_tax_year(p_case)`: `check_related`
    (023), `act_update_contact` (023), `act_submit` (032) and
    `act_save_preparer_fields` (050).
  - A relative bound or value with a null tax year never holds and never
    accepts. `case_tax_year` is never null, because `current_season` is
    `not null`.
- `LOADER_VERSION` becomes 3, so the build writes the catalogue migration.
- `vitally_create_case` stores only `'{}'` answers, so it needs nothing.
- Past seasons are read-only (055), so the only writes that reach these
  checks are current-season cases and drafts. The past-season database test
  therefore reads through the helpers: `case_tax_year` and `intake_visible`
  / `intake_missing` on a 2026 case after the workspace moves to 2027.

### C3. How the browser threads the tax year
- **Choice:** one active tax year in `intake-catalogue.mjs`.
  - `CATALOGUE` becomes a live `export let`, resolved for the active year
    (memoised per year).
  - `useTaxYear(year)` switches it, and `withTaxYear(year, fn)` runs `fn`
    under a year and restores the previous one.
  - The controller sets the year from
    `caseTaxYear(state.savedCase, state.workspace)` whenever either of
    them changes. Before anything is loaded, the year is the newest tax year
    that has a form (2025), so every existing unit test keeps today's text.
  - The season export wraps its walk in `withTaxYear(answer.season − 1)`.
- **Alternative rejected:** pass the tax year to every function. The survey
  found more than 100 call sites across 15 modules (intake-form,
  intake-views, office-views, staff-views, document-cards, draft-form,
  sample-data, controller…), most with answers but no case in scope. A
  window shows one case at a time, so one active year per window is exact.
- **Resolution:**
  - English strings are filled.
  - A Chinese string holding a placeholder becomes the existing
    `{ template, params }` form, which `sourceText` already converts to 繁體
    first and fills after. So the 繁體 map is looked up with the source
    string, as Q4 requires.
  - `{taxYear: n}` objects become numbers.
  - `fill` (language.mjs) learns `{name+n}` / `{name-n}` for a numeric
    param, so `{taxYear-1}` and `{taxYear+2}` work in templates and in
    `t()`.
- `src/tax-year.mjs` (new) holds:
  - `caseTaxYear(record, workspace)`: `season − 1`, else
    `currentSeason − 1`, else null;
  - `FORM_TAX_YEARS` and the newest of them.
  - `exitFormTaxYear` becomes a re-export of `caseTaxYear`.

### C4. Where the workspace's season comes from on client screens
- Client windows don't load `state.workspace` today (`loadWorkspace` is
  staff-only). A client's draft has no season, so it needs the current one.
- **Choice:** `loadWorkspace` also runs for applicant windows. It reads the
  same row, which RLS `member_workspace` (001) already lets any active
  member select. There is no new RPC or policy.

### C5. Text before sign-in (a gap in the agreed design, flagged)
- The sign-in page and the first `document.title` have no workspace, so
  "the workspace's current season" doesn't exist there.
- **Choice:** before sign-in, use the newest tax year that has a 13614-C
  in ViTally (2025 today; 2026 once #42 lands, which is before the pilot).
  This keeps season 2026 unchanged.
- `app/index.html`'s static `<title>` stays as is. `shell.test.mjs`
  compares it with `frame.title` filled with that year.
- **Alternatives:**
  - drop the year from the sign-in footnote (changes today's text);
  - a public RPC that returns a season (a new anonymous read).

### C6. Where the 13614-C refusal shows
- The 13614-C draft buttons are staff-only, and the shaded editing copy
  (`editingCopy`) uses the English form too.
- **Choice:** the refusal is a new client-text key `draft.no_form` (en and
  简; 繁 generated). It is written into the draft tab in place of
  "preparing", and it is the editing copy's upload failure. Staff windows
  read it in English, as every staff screen does.
- `server.mjs`'s allowlist stays `-2025` (#42 widens it).

### C7. Specs
- **New capability `case-tax-year`:**
  - the tax year's rule;
  - year text;
  - year rules in the browser and on the server;
  - text with no case.
- **MODIFIED:** the requirements whose normative text names 2025 or 2023:
  - client-intake (5);
  - draft-13614c (2);
  - draft-14446 (1).

  Each keeps its scenarios, now stated for a case whose tax year is 2025.
  The death-year requirement gains a season-2027 scenario.
- **ADDED** to draft-13614c: the draft uses its tax year's form, or refuses.

### C8. The Form 15080 consent date
- Both drafts say the consent is valid through "November 30, 2027" (2027
  年 11 月 30 日). That is tax year + 2 on Rev. 10-2025, so it becomes
  `{taxYear+2}`. At TY 2025 it reads exactly as today.

## Not changing

- Section titles and footers are in the catalogue but never rendered. They
  still get the placeholder, so nothing in the drafts names a fixed year.
  The source line "Rev. 10-2025" and "Tax year: **2025**" at the top of each
  draft are notes, not loaded text. The draft header becomes "Tax year:
  `{taxYear}` (the case's season − 1)", and the Rev. line stays, because the
  form revision is a yearly update (#42).
- The landing page (`landing/text.mjs`, "Tax year 2026") is separate and
  already right for the pilot.
