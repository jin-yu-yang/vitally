# Verification Report

**Change**: `self-host-form-fonts`
**Verified at**: `2026-12-23 16:55` (New York)
**Verifier**: Claude Opus 5.6 (controller), following `openspec instructions verify` by hand (the `openspec-verify-change` skill is not installed)

**Precheck:** 16 commits on the branch since `origin/main`, and 18 ticked tasks in `tasks.md`. Both are above zero, so verify proceeds.

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] Every item returns `"valid": true`

```text
totals: items 31, passed 31, failed 0  (change 1/1, spec 30/30)
```

| Item | Type | Issues |
|---|---|---|
| — | — | — |

The only messages are "Requirement text is very long" warnings, on this change and on older specs.

---

## 2. Task Completion (`tasks.md`)

- [x] Every `- [ ]` is now `- [x]` (18 of 18).

**Checks on the final code, `d6e153d`:**

| Check | Where | Result |
|---|---|---|
| `ci.yml`: checks, database, sign-in (with "Tax year 2026 intake and drafts"), story (chrome-client), story (firefox-client) | [run 51441689983](https://github.com/jin-yu-yang/vitally/actions/runs/51441689983) | every job passed on its first attempt |
| `npm test` | local | 2928/2928 (`main` at 3e4f786: 2851/2851) |
| `npm run build:hant -- --check` | local and CI | passed |
| `npm run build:fonts -- --check` | local (Windows) and CI (Linux) | passed, so the generated files are the same on both |

Two earlier full runs also passed on their first attempt: [51426663873](https://github.com/jin-yu-yang/vitally/actions/runs/51426663873) on `65677d0` and [51431830831](https://github.com/jin-yu-yang/vitally/actions/runs/51431830831) on `f38147d`.

The local database, sign-in and story suites were not run: the CI run on this commit stands in for them. No migration changed. The commits after `d6e153d` change only OpenSpec files; the pull request's own run checks the final head.

**The story:** 61 tests on `main` and on the branch, none removed. Its phases took 671 s (chrome-client) and 681 s (firefox-client), against 717 s and 673 s on `main`; the limit is 900 s.

**Screenshots reviewed** (run 51441689983): the Remarks preview at 720 px with a readable label and an amber warning, and the printed Exit Form. From the two earlier runs: the preview at 390 and 1280 px, and the blanks tab at 390 and 720 px. The preview is right in both browsers and doesn't overflow at 390 px.

---

## 3. Delta Spec Sync State

| Capability | Sync state | Notes |
|---|---|---|
| `form-fonts` | ✗ needs sync | A new capability; archive creates `openspec/specs/form-fonts/spec.md` |
| `review-and-corrections` | ✗ needs sync | 4 added, 1 modified and 2 removed requirements. The two removed ones return under new names, without their "known problem" text |

Archive does the sync (CLAUDE.md lifecycle step 8). `/opsx:sync` was not run.

---

## 4. Design / Specs Coherence Spot Check

| Sample | Design | Spec and code | Gap |
|---|---|---|---|
| Compressed fonts, checked after decompression | D1, D2 | form-fonts: "sent compressed", "only when it is the pinned one"; `createFontLoader` in `src/form-fonts.mjs` | none |
| Kept by hash | D3 | form-fonts: "kept for later drafts"; the story reloads and counts no font request | none |
| Labels need no large font | D4 | review-and-corrections: "The rows need no large font"; test "the labels need no large font" | none |
| Bold values, regular Chinese | D5 | "The Exit Form's values are readable and fit the template"; tests read the font names from the PDF | none |
| A failed font blanks the whole value | D6 | "…leaves that value blank"; unit, shell and story checks | none |
| One layout for preview and PDF | D7 | "The Remarks box shows what the Exit Form will print"; both call `layoutRemarks` | none |
| The warning is heard | D8 | The status element is always on the page; the plan's markup had it inside the hidden box | plan only, see below |
| Loading ahead | D10 | form-fonts: "Staff windows load likely fonts ahead" | none |

**Acceptance criteria** (`design.md`): 1 to 7 are met. No file names `cdn.jsdelivr.net` except the historical documents, archived changes and this change's own artifacts. Criterion 8, a full CI run on the final commit, is met on `d6e153d` and repeats on the pull request.

**Drift warnings** (non-blocking):
- `plan.md` puts the warning's status element inside the hidden preview box and names the plain note style. The code keeps the element on the page at all times and uses the app's amber warning colour. The specs and `design.md` hold for the code.
- `plan.md` estimates the width table at about 10 KB; it is 18.8 KB.
- `design.md` D2 calls the loader "the only code that fetches" a font. The 15 KB label font is loaded like the blank form, with no hash check. The spec asks for the check on the large fonts only.

**Scenarios shown indirectly** (implemented, but with no test that runs the whole scenario):
- "Approving with a cut remark": nothing approves while the warning shows and then reads the stored text. The preview never touches the form's submit.
- "Fonts already kept": the story checks that no font is requested, not that the tab's text stays "Preparing your draft…". The text changes only when a download is announced.
- "The first 简体 draft": the size and the sentence are unit-tested; the story checks the 繁體 case (about 5 MB).

---

## 5. Implementation Signal

- [x] Nothing in the worktree is unstaged or uncommitted.
- [x] Every relevant commit is pushed: `origin/self-host-form-fonts` is at `d6e153d`. This report is pushed with the archive.

**Commit range:** `3e4f786..d6e153d`

---

## 6. Front-Door Routing Leak Detector (warning, non-blocking)

```bash
ls docs/superpowers/specs/*.md   # 8 files
```

- [x] The files present are lawful leftovers from before the schema was installed. This change touches nothing under `docs/superpowers/`.

| File | Captured in the change? | Action |
|---|---|---|
| 8 design documents for parts 1–4d | not from this change | none; CLAUDE.md keeps them as historical documents |

---

## 7. Deferred Manual Dogfood vs Automated Test Equivalence

`plan.md` has no rows marked `[~]`, so this section is empty and passes.

Two things can only be seen after the merge or by a person, and no automated test replaces them:
- how GitHub Pages serves the `.gz` files on govitally.org (the design's migration plan has the check);
- what a real screen reader says when the warning appears.

---

## Overall Decision

- [ ] ✅ PASS
- [x] ⚠️ PASS WITH WARNINGS: `plan.md` differs from the code in three small points, and three scenarios are shown only indirectly. Neither blocks.
- [ ] ❌ FAIL

**Next:** the retrospective, then merge `main`, archive, push and open the PR.
