## Context

- A case's season is the filing year:
  - migration 010 sets `cases.season` from `workspaces.current_season` when a case is submitted;
  - drafts have `season` null;
  - Start next season (055) moves `current_season` forward, makes past-season cases read-only, and lets a leftover draft submit into the new season.
- Two things already compute a year from "the case's season, else the workspace's current season":
  - the Exit Form (`exitFormTaxYear`, review-and-corrections);
  - the preparer shaded section (`shadedCaseRules`, `act_save_preparer_fields` in 039/050).
- The intake catalogue is built from `docs/intake-questions/` by `tools/build-intake-catalogue.mjs`:
  - it writes `src/intake-catalogue-data.mjs` and, when the catalogue's hash changes, the next `NNN_intake_catalogue_<hash8>.sql`, which calls `load_intake_catalogue`;
  - the loader replaces `vitally_private.intake_fields` for version 2;
  - `min`/`max` become `min_value`/`max_value` (int), and `showIf` is stored as JSON.
- Rules are copied into every question's `showIf` by the builder, not referenced:
  - `spouse_on_return` and `joint_possible`, from `RULES` with `TAX_YEAR = 2025`;
  - the same rule objects also sit in `CATALOGUE.rules`, `fixedOptions.who.spouseShowIf`, and the `showIf` of some tips.
- The database evaluates them in:
  - `intake_holds` (027), called by `intake_visible` and `intake_missing` (011);
  - `check_intake_value` (027), called by `check_related` (023, `SAVE_ANSWERS`) and `act_update_contact` (023).
- The callers that have the case row:
  - `check_related(p_case, …)`;
  - `act_update_contact(…, p_case, …)`;
  - `act_submit(…, p_case, …)` (032, through `intake_missing`);
  - `act_save_preparer_fields(…, p_case, …)` (050, through `household_rows` → `intake_visible`).
  - `vitally_create_case` stores only empty answers.
- The browser reads `CATALOGUE` through `src/intake-catalogue.mjs`. The survey found 100+ call sites in 15 modules, most with answers but no case in scope.
- `state.workspace` is loaded only for staff windows. Client windows and the sign-in page have none.
- Text in Chinese:
  - `sourceText` converts a `{ template, params }` zh template to 繁體 first, then fills it;
  - `t()` fills `{name}` after `toHant`;
  - `fill` only knows `{\w+}`.
- `tools/hant-sources.mjs` collects source strings from the raw catalogue data, `client-text.mjs` and `document-cards.mjs`.
- Constraint from Hailey (Dec 1): season 2026 (TY 2025) must stay byte-for-byte and text-for-text as today.

## Goals / Non-Goals

**Goals:**
- One rule everywhere: a case's tax year is its season − 1, or the workspace's current season − 1 when it has no season.
- Every year in intake text, intake rules, client text and the two card lines follows that rule, in the browser and the database alike.
- A season-2027 case asks about 2026, accepts a 2026 death year on both sides, and turns the spouse rules on for it.
- The draft 13614-C picks its files by tax year, and refuses clearly when there are none.
- Season 2026 is unchanged.

**Non-Goals:**
- The Rev. 10-2026 forms and any wording change they bring (#42).
- `SAMPLE_DOCUMENT_FILENAME`.
- The landing page.
- `server.mjs`'s form allowlist (#42 widens it with the files).
- Form 14446 files (not yearly).

## Decisions

### D1: A case's tax year
- **Choice:** `tax year = coalesce(case.season, workspace.current_season) − 1`.
  - In SQL: `vitally_private.case_tax_year(p_case public.cases) returns int`, stable.
  - In JS: `caseTaxYear(record, workspace)` in a new `src/tax-year.mjs`: `season − 1`, else `currentSeason − 1`, else null.
  - `exitFormTaxYear` becomes this function (re-exported under its old name).
- **Why:** it is the fallback 039, 050 and the Exit Form already use. A leftover draft follows the current season, the open point in #250 that the Dec 1 design settles.
- **Alternatives considered:** store a tax year on the case at creation. Rejected: it duplicates the season, and a draft would keep a stale year across Start next season.

### D2: Placeholders in the catalogue
- **Text:**
  - Text: `{taxYear}`, `{taxYear-1}` or `{taxYear+2}`, in both drafts and in the builder's step titles and leads (`RECEIVED`, `PAID`, `HAPPENED`, "Your 2025 situation", "Things that happened in 2025").
  - The Form 15080 date "November 30, 2027" is `{taxYear+2}`.
- **Numbers:**
  - An object `{ "taxYear": <offset> }` where a number was: a question's `min`/`max` and a show-if `gte`/`lte` `value`.
  - Draft syntax: `Year 1900–{taxYear}`.
  - The builder's rules: `diedFrom({ taxYear: -2 })` and `diedFrom({ taxYear: 0 })`, with `lte: { taxYear: 0 }`.
  - The guard "the death year's range ends where the rules stop" compares the objects.
  - `TAX_YEAR` is removed.
- **The parser:**
  - It accepts `{taxYear}` / `{taxYear±n}` in text.
  - It refuses any other `{…}`, and any four-digit year from 2000 to 2099 in loaded text.
  - That second check is the "no hard-coded year" guard. It covers wording, tips, intros, leads and titles; draft notes and the `Rev. 10-2025` source line are not loaded.
- **Why an object:** JSON number = fixed and object = relative is unambiguous in SQL and JS. A string `"{taxYear-2}"` would need parsing on both sides; a parallel `maxOffset` key gives two ways to say a bound.
- `LOADER_VERSION` becomes 3, so a catalogue migration is written even if only the loader changed.

### D3: The database resolves with the case's tax year
- **New migration `068_tax_year_follows_season.sql`.** Replaced functions are copied from their latest migration, with changed lines marked `-- 068`. It:
  1. Adds `min_tax_year_offset int` and `max_tax_year_offset int` to `vitally_private.intake_fields`.
  2. Redefines `put_intake_field`. A `min`/`max` is a number (stored in `min_value`/`max_value`) or `{taxYear: int}` (stored in the offset column). Anything else is `VALIDATION`.
  3. Redefines `intake_show_if_ok`: a `gte`/`lte` value is a number or `{taxYear: int}`.
  4. Adds `case_tax_year(p_case)`.
  5. Adds `p_tax_year int` to `intake_holds(p_show_if, p_merged, p_tax_year)`. The comparison value is `value` if it is a number, `p_tax_year + value->taxYear` if it is an object, and never holds when that is null.
  6. Adds `p_tax_year` to `check_intake_value(p_field, p_value, p_tax_year)`:
     - a year or number bound is `coalesce(min_value, p_tax_year + min_tax_year_offset)`;
     - a relative bound with a null tax year refuses;
     - group members recurse with the same year.
  7. Adds `p_tax_year` to `intake_visible`, `intake_missing` and `household_rows`.
  8. Redefines the callers to pass `vitally_private.case_tax_year(p_case)`:
     - `check_related` (from 023);
     - `act_update_contact` (023);
     - `act_submit` (032);
     - `act_save_preparer_fields` (050).
  9. Drops the old signatures:
     - `intake_holds(jsonb,jsonb)`;
     - `check_intake_value(intake_fields,jsonb)`;
     - `intake_visible(smallint,text,jsonb,jsonb)`;
     - `intake_missing(smallint,jsonb,jsonb)`;
     - `household_rows(smallint,jsonb)`.

     A search of `supabase/migrations/` for each name, at apply time, must show no other caller.
  10. Revokes as the other migrations do.
- **Then the generated `069_intake_catalogue_<hash8>.sql`** loads the catalogue with the offsets.
- **Why:** each caller already holds `p_case`, so nothing new is read from the client.
- **Past seasons:** they are read-only (055), so writes only ever check current-season cases and drafts. The past-season guarantee is tested through the helpers.

### D4: The browser keeps one active tax year
- **`src/intake-catalogue.mjs`:**
  - holds the raw data;
  - `catalogueFor(year)` returns a resolved copy, memoised per year;
  - `export let CATALOGUE` is the copy for the active year (a live binding, so every `CATALOGUE.…` reader follows it);
  - `useTaxYear(year)` switches it;
  - `withTaxYear(year, fn)` switches, runs and restores;
  - `activeTaxYear()` reads it.
  - The exports built from `CATALOGUE` at load time (`MATERIALS_ITEMS`, `labelTable`'s service and language labels) carry no years. They stay as they are.
- **Resolving one year:**
  - English strings are filled.
  - A zh string holding a placeholder becomes `{ template: <source>, params: { taxYear } }`, so `sourceText` converts the source string to 繁體 and fills after.
  - `{ taxYear: n }` becomes `year + n`.
  - A null year resolves with the default year (D6).
- **Module-level constants** built from `CATALOGUE`, which would freeze one year:
  - in controller.mjs: `V2_QUESTIONS`, `SUBSTEP_IDS`;
  - in intake-form.mjs: `DRIVERS`, `everySubstepQuestions`;
  - in intake-views.mjs, office-views.mjs, draft-form.mjs and staff-views.mjs: the module-level `stepsFor`/`substepsFor`/`findQuestion` results.

  Each is either year-free (ids and types only, which is fine) or becomes a function. The plan lists each one, found by search.
- **The controller:** calls `useTaxYear(caseTaxYear(state.savedCase, state.workspace) ?? defaultTaxYear)` in the one place its state changes, before any render or action reads the catalogue.
- **Season export:** runs inside `withTaxYear(answer.season − 1, …)`.
- **Why:** a window shows one case at a time. Threading a year through 100+ call sites is a large, error-prone diff, for the same result.
- **Alternatives considered:** an explicit `taxYear` parameter on every function (rejected as above); resolving in `sourceText` (misses the `.en` reads in staff and office views, and the number rules).

### D5: Text and cards
- **`fill`** (language.mjs) accepts `{name+n}` / `{name-n}` when `params[name]` is a number; otherwise it leaves the text as it is. No current template uses `+`/`-` inside braces (a test pins that).
- **`client-text.mjs`:**
  - `frame.title`, `footer.note`, `print.return`, `signin.footnote` and `ref.tax_year` hold `{taxYear}`.
  - Their callers pass `{ taxYear }`:
    - `app.mjs` (`document.title`);
    - `views.mjs` (`footer`, which now gets the year from `page(state)`; the print dialog);
    - `client-views.mjs` (`accessScreen`, `referenceScreen`).
  - The progress page's hard-coded `"2025"` becomes the case's tax year.
- **`document-cards.mjs`:**
  - The visa "why" line and the 1099-DA label hold `{taxYear}`.
  - `cardsFor` fills English and turns zh into a template with the active year, as D4 does.
- **繁體:** `npm run build:hant` regenerates `zh-hant.mjs` from the source strings, placeholders included. `build:hant -- --check` stays green.

### D6: Text with no case
- **Choice:**
  - A signed-in window with no open case uses `state.workspace.currentSeason − 1`.
  - Client windows load their workspace too: `loadWorkspace` stops returning early for applicants. RLS `member_workspace` already allows that read.
  - Before sign-in, and in unit tests with no state, the default year is the newest tax year in `FORM_TAX_YEARS` (2025).
  - `app/index.html`'s static title stays. `shell.test.mjs` compares it with `t("frame.title", { taxYear: defaultTaxYear })`.
- **Why:** before sign-in there is no workspace, so the agreed design has no year to give (flagged for review). The newest form year keeps season 2026 unchanged, and moves to 2026 when #42 adds the forms, which is before the pilot.
- **Alternatives considered:** drop the year before sign-in (changes today's text); an anonymous RPC returning a season (a new public read).

### D7: Form files by tax year
- **`draft-form.mjs`:**
  - `FORM_FILES = { 2025: { en, "zh-s", "zh-t" } }` and `FORM_SHA256 = { 2025: {…} }`;
  - the field map (`FORM_NAMES`, `TEXT`, boxes) moves under `FORM_MAPS[2025]`, or the same per-year shape, so #42 can add 2026 beside it;
  - `draftFields(answers, { form, taxYear, … })` throws `NoFormForTaxYear` for a missing year.
- **`src/tax-year.mjs`:** `FORM_TAX_YEARS = [2025]`. A unit test checks that it equals `Object.keys(FORM_FILES)`.
- **`app.mjs`:**
  - `viewDraft` reads `caseTaxYear(record, workspace)`. With no form for it, it writes `t("draft.no_form")` into the tab and stops, fetching nothing.
  - `editingCopy` refuses the same way, through `shadedFailure`.
- **The text** of `draft.no_form`: "This year's Form 13614-C isn't in ViTally yet. Ask the person who maintains ViTally." / "ViTally 还没有今年的 13614-C 表。请联系负责维护 ViTally 的人。" 繁體 is generated.

### D8: New workspaces start in season 2026 (apply-time decision, Dec 18)
- **Choice:** migration 068 also runs `alter table public.workspaces alter column current_season set default 2026`. No existing row changes.
- **Why:** 010's default is 2025, so a fresh workspace (every CI and database-test workspace, the story's fresh stack, any new site) would get tax year 2024 once the catalogue holds offsets. It would ask about 2024, refuse a 2025 death year, and refuse the draft (no 2024 form). The default was out of scope at planning; Hailey moved it in on Dec 18 after Task 2 surfaced it.
- **Hosted:** its workspace is already at season 2026 (relabel-season.mjs moved it from 2025 to 2026 on Nov 21), so the default doesn't touch it.
- **Alternatives considered:** each test and the story set `current_season = 2026` in its own workspace (rejected: edits the story and many database tests, and new sites would still start at TY 2024).

## Risks / Trade-offs

- [Risk] A computation runs under the wrong active year (e.g. a case loaded but the year not yet switched). → Mitigation: the switch sits in the controller's single state-update path. Unit tests open a season-2027 case and a draft in a 2027 workspace and read the wording, `checkValue`, `spouseShown` and `missingToSubmit`. A test also asserts that `withTaxYear` restores the previous year.
- [Risk] A module-level constant captures 2025 text. → Mitigation: the plan lists every module-level read of `CATALOGUE`, found by search. A unit test resolves the catalogue for 2026 and checks that no rendered client screen of a 2027 case contains "2025".
- [Risk] Season 2026 changes by accident. → Mitigation:
  - a unit test compares the whole resolved catalogue for 2025 with the committed catalogue from `main` (kept as a test fixture);
  - the draft PDF and story tests stay unchanged;
  - `build:hant -- --check` passes.
- [Risk] Dropped SQL signatures still have a caller. → Mitigation: a search of the migrations for each name at apply time, and the database suite on CI.
- [Trade-off] A leftover draft started in 2026 reads 2026 wording after the start. → Accepted (Dec 1): a case without a season belongs to the current season.
- [Trade-off] The sign-in page shows the newest form year, not the workspace's. → Accepted until a public season read exists. It is right whenever the forms are current, which the yearly review (#250, Nov 21) ensures.

## Migration Plan

- **Order:** 068 (loader and checks), then 069 (catalogue). Both are hand-applied on hosted on merge day, after the PR is approved and before merging, like earlier catalogue changes. Season 2026 behaves the same before and after.
- **Rollback:** a later migration restores the fixed numbers. Reverting the code alone would break the hosted database, because the old signatures are dropped. So roll back with a new migration plus the code.
- **CI:** `checks`, `database`, `sign-in` and both `story` legs on the PR. Use `database-quick.yml` with `tests/database-intake.mjs` while iterating. No local Docker.

## Open Questions

- **C5/D6, text before sign-in** (owner: Hailey). This affects only the sign-in footnote and the first tab title, until #42.
- **C6, where the draft refusal shows** (owner: Hailey). It goes in the draft tab and the editing copy's upload failure. Say if a banner is wanted instead.
- **#42 timing** (owner: Hailey). Until it lands, season-2027 drafts are refused by design.
