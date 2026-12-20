# Verification Report

**Change**: `add-13614c-rev-10-2026`
**Verified at**: `2026-12-20`
**Verifier**: Claude Code (controller of subagent-driven development)

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] Every item is `"valid": true`

**Result**:

```text
Totals: 30 passed, 0 failed (30 items: 1 change, 29 specs)
```

The only warnings are about long requirement text, of the kind the canonical specs already carry. `openspec validate add-13614c-rev-10-2026 --strict` also passes.

| Item | Type | Issues |
|---|---|---|
| — | — | — |

---

## 2. Task Completion (`tasks.md`)

- [x] Every `- [ ]` is now `- [x]` (34 of 34)

| Task | Why not done | Blocks archive? |
|---|---|---|
| — | — | — |

---

## 3. Delta Spec Sync State

| Capability | Sync state | Notes |
|---|---|---|
| case-tax-year | ✗ Needs sync | ADDED: catalogue items can be limited to tax years; the build refuses a malformed range. MODIFIED: intake text names the case's tax year (the Q9.2 fixed-2025 exception, consent dates), text with no case (now 2026). |
| client-intake | ✗ Needs sync | ADDED: the form asks what the case's tax year's 13614-C asks; from tax year 2026: lived-in states only, refund and balance-due choices, gig income, the app tax summary card, events; an option the year doesn't offer counts as unanswered. |
| draft-13614c | ✗ Needs sync | ADDED: boxes mapped by printed labels; the consent page and Additional Comments follow each form. MODIFIED: the draft uses the form for the case's tax year (2026 now has a form; 2028 refused). |
| shaded-section | ✗ Needs sync | RENAMED "106 fields in every form" → "The shaded section's fields follow the case's tax year" and MODIFIED it (106 for 2025, 103 for 2026, other-year upload refused); MODIFIED field rules and the editing copy. |

Sync happens at archive (CLAUDE.md lifecycle step 8). `/opsx:sync` is not used.

---

## 4. Design / Specs Coherence Spot Check

| Sample | Design | Spec | Gap |
|---|---|---|---|
| D1 ranges | `**Tax years**` line, option/tip/page-text tags, `wordingByYear`; DB `option_tax_years` | case-tax-year ADDED "Catalogue items can be limited to tax years" and the malformed-range refusal | none |
| D2 stale options | An option the year doesn't offer counts as unanswered, stays stored, never sent | client-intake "An answer whose option the tax year doesn't offer counts as unanswered" | none |
| D4 fixed year | `FIXED_YEAR_EXCEPTIONS` = `inc_tips`/2025 | case-tax-year MODIFIED "Intake text names the case's tax year" | none |
| D5 maps | Per-form maps by printed label, pages from the PDF, `commentLines` per form | draft-13614c ADDED requirements and scenarios | none (D5 updated in Task 11 to name `commentLines`) |
| D6 shaded keys | 106 / 103; `info1098Vli` new, `infoVehicleCredit` retired | shaded-section RENAMED + MODIFIED requirement; upload-of-another-year scenario | none |
| D9 acceptance | Own workspace at season 2027, EN/zh-s/zh-t drafts, CI step "Tax year 2026 intake and drafts" | — (acceptance, not behaviour) | none |

**Drift warnings** (non-blocking):
- design.md D1's first option example put the tag after the value; the build uses the tag right after `- ` (ruling R5). D1 was updated to match during apply.
- Refusing an uploaded editing copy of another tax year came from plan.md's Review Focus 4; the scenario was added to the shaded-section delta during apply (Task 11), quoting the staff sentence the code shows.

---

## 5. Implementation Signal

- [x] No unstaged files in the worktree (apart from this file, committed next)
- [x] All code commits are pushed (`origin/add-13614c-rev-10-2026` = a7887c3)

**Commit range**: `f26b93b..a7887c3` (the branch base on `make-tax-year-follow-season`, #322, to the head). `main` (61bf945) is already contained: `git rev-list --count HEAD..origin/main` = 0.

**Stacked on #322.** This branch was cut from `make-tax-year-follow-season` (PR #322, migrations 068/069), which isn't merged. The PR waits until #322 merges; then main is merged into this branch and the PR is opened.

**Checks run, and why:**

| Check | Result | Why |
|---|---|---|
| `npm test` | 2800/2800 pass (2738 before, +62) | always |
| `npm run build:hant -- --check` | clean | 简体 text changed (catalogue, card reasons) |
| `npm run build:intake`, then `git status --porcelain` | empty ("the newest catalogue migration already records this catalogue", 071 ab4faf37) | catalogue changed; CI `checks` parity |
| `npx openspec validate --all` | 30/30 | CI `checks` parity |
| **Full CI** [run 50587209002](https://github.com/jin-yu-yang/vitally/actions/runs/50587209002) on bc5b2f1 | `checks` ✅ `database` ✅ `sign-in` ✅ (sign-in suite, then the step "Tax year 2026 intake and drafts") `story (chrome-client)` ✅ `story (firefox-client)` ✅, all on the first attempt | Stands in for local `db:migrate:test` + `test:database` (070, 071), `test:auth-browser`, `test:browser:ty2026` and the story. There is no Docker on this machine. The only later commit (a7887c3) ticks tasks.md. |
| Earlier full CI [run 50583085691](https://github.com/jin-yu-yang/vitally/actions/runs/50583085691) on e5da573 | all five jobs ✅; the new step 4/4 in 71 s | the first run of the tax-year-2026 browser test |
| Story screenshots from run 50587209002 (both artifacts, 154 files) | viewed: English and 简体 review pages, 简体 intake page, staff Intake answers (firefox), staff Documents tab. All read tax year 2025 as the story intends (season-2026 workspaces, D9); 2025 wording such as "Purchased and installed energy improvements" and "Bank account (direct debit)" is intact; no raw option values. The Documents tab capture has the side menu overlapping the page; main's run 50177303385 shows the same, so it predates this change | CLAUDE.md: reviewed when CI stands in for the story |
| database-quick runs while iterating: [50574068920](https://github.com/jin-yu-yang/vitally/actions/runs/50574068920) (intake, shaded, tax-year on 9a79e09), [50576300588](https://github.com/jin-yu-yang/vitally/actions/runs/50576300588) (every database file on efdea18), [50586886759](https://github.com/jin-yu-yang/vitally/actions/runs/50586886759) (shaded on bc5b2f1, 18/18) | pass | iteration only; not a stand-in. An earlier full-database run, 50574300606, failed 16 tests through the sample answers (ruling R8), fixed in 9ebef2c/efdea18 |
| 070 copy check | The Task 5 reviewer diffed each function 070 replaces against its latest earlier definition (068, or 039 for `check_preparer_fields`); every difference is a `-- 070` line; no later migration redefines them | migration copy check |
| Tax year 2025 unchanged | `catalogueFor(2025)` equals the untouched `tests/fixtures/intake-catalogue-ty2025.json`; the Task 6 reviewer found every 2025 draft page's content stream byte-identical to the base commit | season 2026 unchanged |
| Drafts inspected box by box | A fictional tax-year-2026 case (Mei and Lan Lin, VT-TEST-2026) built in Node with the repo's own builders. EN, zh-s and zh-t drafts plus the EN editing copy. For each item, the printed label beside the widget on the blank Rev. 10-2026 form was read with pdfjs, and the draft was checked to fill that widget and leave its partner empty. Items: two states, refund direct deposit, balance due Other and its specify text, self-employed, gig (EN `reportLossNo[1]` stays empty), Purchased a new vehicle, the four Form 15080 fields on page 6, W-2s and count, qualified overtime and count (zh-s `formW2sNumber[0]`, W-2 count `[1]`), 1098-VLI. All correct on all three forms; the pages were also rendered and looked at. The editing copy keeps exactly the 103 tax-year-2026 shaded fields and reads back without errors | task 12.3 |

**CI starts from an empty database.** 070 changes no data rows: it adds a nullable column (`intake_fields.option_tax_years`) and replaces functions with `create or replace`. `check_preparer_fields` now accepts the union of both years' keys, a superset of 039's, so every stored row stays valid. 071 replaces the version-2 rows of `vitally_private.intake_fields`, as every generated catalogue migration does; saved answers don't change. No local run against a stack holding main's migrations was done (no Docker).

**Hosted order:** #322's 068 and 069 first; then, after this PR is approved and before it is merged, 070 and then 071. Before applying, check `select id, current_season from public.workspaces`: a workspace already in season 2027 gets the 2026 questions at once.

**Behaviour notes for reviewers:**
- A draft that chose an option the year no longer offers (Check by mail; Direct pay, Installment or Mail for a balance due) keeps the value stored but shows no choice. The question is missing at Submit, and the value is never sent. The review summary, the submitted page, the staff answers panel, the office summary and the save-conflict form show no raw value (final-review fix b1f4727).
- In 2026 the "other event" card gives "you bought a new vehicle" as its reason instead of quoting the client's description.
- Chinese and senior wording added for 2026 (`inc_gig`, `payment_method_other`, `multi_state`, `evt_other`, tips, the gig card reason) awaits the group's wording review before the January training (ruling 9, owner Hailey).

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

- [x] ⚠️ PASS WITH WARNINGS: ready for the retrospective and archive. The warnings:
  - the PR waits for #322 to merge, then main is merged in;
  - hosted gets 068/069 (#322) first, then 070 and 071 by hand, before this PR merges;
  - the Chinese and senior wording review before the January training.

**Next**: retrospective.md, then archive; push. The PR is opened after #322 merges.
