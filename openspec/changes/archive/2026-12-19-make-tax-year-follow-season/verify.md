# Verification Report

**Change**: `make-tax-year-follow-season`
**Verified at**: `2026-12-19`
**Verifier**: Claude Code (controller of subagent-driven development)

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] Every item is `"valid": true`

**Result**:

```text
Totals: 29 passed, 0 failed (29 items: 1 change, 28 specs)
```

The only warnings are about long requirement text ("The year rules follow the case's tax year" in case-tax-year and "The draft uses the form for the case's tax year" in draft-13614c). The canonical specs already carry warnings of the same kind.

| Item | Type | Issues |
|---|---|---|
| — | — | — |

---

## 2. Task Completion (`tasks.md`)

- [x] Every `- [ ]` is now `- [x]` (21 of 21)

| Task | Why not done | Blocks archive? |
|---|---|---|
| — | — | — |

---

## 3. Delta Spec Sync State

| Capability | Sync state | Notes |
|---|---|---|
| case-tax-year | ✗ Needs sync | New capability. ADDED: the case's tax year (with the new-workspace scenario from D8), intake text, year rules, text with no case. Archive creates `openspec/specs/case-tax-year/spec.md`. |
| client-intake | ✗ Needs sync | MODIFIED: the unmarried wording, "who" questions, the recently widowed client, Form 14446 and the death-year check now follow the tax year. |
| draft-13614c | ✗ Needs sync | ADDED: the draft uses the form for the case's tax year, and refuses a year without one. |
| draft-14446 | ✗ Needs sync | MODIFIED: the spouse rule follows the tax year. |

Sync happens at archive (CLAUDE.md lifecycle step 8). `/opsx:sync` is not used.

---

## 4. Design / Specs Coherence Spot Check

| Sample | Design | Spec | Gap |
|---|---|---|---|
| D1 tax year | `coalesce(season, current_season) − 1`, the same in SQL and JS | case-tax-year: "A case's tax year is its season − 1", browser and database alike | none |
| D3 database | The callers pass `case_tax_year(p_case)`; offsets are kept in the loader | case-tax-year: the server takes the year from the case when it saves, updates contact, submits and saves the shaded section | none |
| D6 text with no case | Workspace's current season − 1; before sign-in, the newest form year | case-tax-year: "Text with no case uses the current season" | none |
| D7 forms | Keyed by tax year; `draft.no_form` in the tab and the editing copy | draft-13614c ADDED requirement and scenarios | none |
| D8 default season (apply time) | 068 sets the `current_season` default to 2026 | case-tax-year scenario "A new workspace" | none |

**Drift warnings** (non-blocking):
- design.md D7 names the error `NoFormForTaxYear`. The code throws an `Error` with `.code === "NO_FORM"`, as plan.md's interface says. This was ruled at pre-flight, and the spec names neither.
- brainstorm.md Q6 still lists 010's `current_season` default as out of scope. It is the record of the Dec 1 brainstorm. D8, the proposal and tasks 2.1 record that Hailey moved it into scope on Dec 18.

---

## 5. Implementation Signal

- [x] No unstaged files in the worktree (apart from this file and tasks.md's last tick, which are committed next)
- [x] All code commits are pushed

**Commit range**: `61bf945..979d500` (main's merge base to the head CI verified)

**Apply-time decision (Hailey, Dec 18), design D8.** Migration 010 gives a workspace `current_season` 2025 by default, so a fresh workspace's tax year would be 2024. Once the catalogue holds offsets, it would ask about 2024, refuse a 2025 death year, and refuse every 13614-C draft. 068 therefore sets the default to 2026; no existing row changes. Hosted is already at season 2026 (relabel-season.mjs moved it from 2025 to 2026 on Nov 21). database.md and setup.md say to check `select id, current_season from public.workspaces` before applying 068/069 to an existing database, and to relabel a 2025 workspace first. That includes a teammate's local stack, or yours.

**Checks run, and why:**

| Check | Result | Why |
|---|---|---|
| `npm test` | 2738/2738 pass (2702 before, +36) | always |
| `npm run build:hant -- --check` | clean | Chinese text changed (catalogue placeholders, five client-text keys, `draft.no_form`, two card strings) |
| `npm run build:intake` leaves nothing to commit | clean | catalogue changed; CI `checks` parity |
| `npx openspec validate --all` | 29/29 | CI `checks` parity |
| **Full CI** [run 50448459120](https://github.com/jin-yu-yang/vitally/actions/runs/50448459120) on 979d500 | `checks` ✅ `database` ✅ `sign-in` ✅ `story (chrome-client)` ✅ `story (firefox-client)` ✅, all on the first attempt | Stands in for local `db:migrate:test` + `test:database` (migration 068, SQL functions, catalogue 069), sign-in (client windows now read their workspace), and the story. There is no Docker on this machine. |
| Earlier full CI [run 50447107972](https://github.com/jin-yu-yang/vitally/actions/runs/50447107972) on e44ac17 | all five jobs ✅ on the first attempt | before the final-review fixes (docs, a blocked-tab refusal, comments) |
| Story screenshots from run 50448459120 (both artifacts, 154 files) | reviewed: the progress page's service details and the footer read "Tax year 2025"; the 简体 intake footer reads "2025 报税年度"; the summary reads "Your 2025 situation" and asks "in 2025". Season 2026 looks as before | CLAUDE.md: reviewed when CI stands in for the story |
| database-quick runs while iterating: [50440941061](https://github.com/jin-yu-yang/vitally/actions/runs/50440941061) (068, 71/71), [50441800457](https://github.com/jin-yu-yang/vitally/actions/runs/50441800457) and [50442087943](https://github.com/jin-yu-yang/vitally/actions/runs/50442087943) (the D8 default against every season-advancing file; one date-dependent failure, fixed in the next run), [50442544990](https://github.com/jin-yu-yang/vitally/actions/runs/50442544990) (33/33), [50445224370](https://github.com/jin-yu-yang/vitally/actions/runs/50445224370) (catalogue 069 and the 2027 tests, 108/108) | pass | iteration only; not a stand-in |
| 068 copy check | Two reviewers independently diffed each redefined function against its latest earlier definition (027, 011, 023, 032, 050). Every difference is a `-- 068` change. The dropped signatures have no other caller in migrations, tests/support or tools/ | migration copy check |
| TY 2025 fixture test | `catalogueFor(2025)` equals main's catalogue text-for-text, in both variants and both languages; one reviewer confirmed the fixture equals main's data at dc0c901 | season 2026 unchanged |

**CI starts from an empty database.** 068 changes no data rows: it adds two nullable columns and changes a column default, then has `create or replace` / `drop function if exists`. 069 replaces the version-2 rows of `vitally_private.intake_fields`, as every generated catalogue migration does; saved answers don't change. No local run against a stack holding main's migrations was done (no Docker). The data risk on an existing database is a workspace still at season 2025, covered by the merge-day check above.

**Behaviour notes for reviewers:**
- A client window now reads its workspace on load, as staff windows do (D6). If that read fails, the client's first load fails, the way a staff load does.
- A season-2027 case's 13614-C draft is refused with "This year's Form 13614-C isn't in ViTally yet…" until #42 adds the Rev. 10-2026 forms.
- The Q9.2 tip reads "Some tips may be deductible starting in {taxYear}". That is right for tax year 2025. From season 2027 it would read "starting in 2026", because the law's start year isn't the return's year. This is for #42's wording review (retrospective).

---

## 6. Front-Door Routing Leak Detector (warning, non-blocking)

```bash
ls docs/superpowers/specs/*.md   # 8 files
```

- [x] No files, or the files that exist predate the schema install

The 8 files are the historical design documents from parts 1–4d. CLAUDE.md says to keep them. Nothing from this change landed there.

---

## 7. Deferred Manual Dogfood vs Automated Test Equivalence

plan.md has no `[~]` rows, so this section is empty and passes.

---

## Overall Decision

- [x] ⚠️ PASS WITH WARNINGS: ready for the retrospective, archive and PR. The warnings:
  - hosted gets 068 then 069 by hand before merge;
  - check every existing database's `current_season` before applying them (D8 note);
  - the Q9.2 tip wording for season 2027.

**Next**: retrospective.md, then merge main and archive, then open the PR.
