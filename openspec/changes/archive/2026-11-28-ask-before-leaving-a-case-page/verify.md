# Verification Report

**Change**: `ask-before-leaving-a-case-page`
**Verified at**: `2026-11-28`
**Verifier**: Claude (controller session), on branch `ask-before-leaving-a-case-page`, worktree `D:/dev/vitally-leave-case-page`

Precheck:
- There are 20 commits on the branch since its merge base with `origin/main`. That count includes the merge of `main` (`6c33d0d`).
- `tasks.md` has 21 of 21 ticked.

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] Every item returns `"valid": true`

**Result**:

```text
27 items, 27 passed, 0 failed (1 change, 26 specs), from npx openspec validate --all --json on 2026-11-28.
The text output prints long-requirement warnings only, and they come from existing canonical specs. This change validates clean with --strict.
```

| Item | Type | Issues |
|---|---|---|
| — | — | — |

---

## 2. Task Completion (`tasks.md`)

- [x] Every `- [ ]` is now `- [x]`

**Unfinished tasks**: none.

| Task | Why unfinished | Blocks archive? |
|---|---|---|
| — | — | — |

---

## 3. Delta Spec Sync State

| Capability | Sync state | Note |
|---|---|---|
| `staff-case-work` | ✗ Needs sync | Adds 3 requirements: the ways out ask first; what counts as unsaved; Keep editing. Archive merges them. |
| `staff-workspaces` | ✗ Needs sync | MODIFIED "Pressing the switch on a list or a case keeps the person in place" gains the unsaved-input scenario. |
| `screen-states` | ✗ Needs sync | MODIFIED "Every confirmation dialog has the same shape" now names the case-page leave dialog. |
| `volunteer-clearance` | ✗ Needs sync | MODIFIED "Every dialog is classified…" now names both Leave without saving dialogs. |

These deltas are unsynced by design. Lifecycle step 8 merges them at archive, after `main` is merged in again. None of the four requirement headers changed on `main` since the branch started; the merge at `6c33d0d` had no conflict in `openspec/specs/`.

---

## 4. Design / Specs Coherence Spot Check

| Sample | Design says | Specs say | Gap |
|---|---|---|---|
| D1 exits | Switch, Switch to Cases, sidebar links, `open-case`, Continue in Add a case | staff-case-work: "every way out that would drop unsaved input SHALL first open" the dialog, with scenarios for a sidebar link and Switch to Cases; staff-workspaces covers the switch | none (the spec is general on purpose; `open-case` has no scenario because no case page shows it, brainstorm Q9) |
| D2 rule | "An entry counts if it differs from the field's saved value (blank when nothing is saved)" | staff-case-work "Unsaved input on a case page is what was typed and not sent", with scenarios for emptied, typed back, and nothing typed | none |
| D3 dialog | `confirmBody`, exact copy, no capability | screen-states shared-shape list; volunteer-clearance no-capability list; staff-case-work copy | none |
| D5 focus | Re-find by action plus side or id; `#main` only when the control is gone | staff-case-work "Keep editing leaves the case page as it was" | none |
| D6a | Leave and discard clears drafts | staff-case-work "Switching back after Leave and discard" | none |

**Drift warnings** (non-blocking):
- The specs don't name "Continue in Add a case" as a way out, because the requirement is general. design.md D1 lists it, and `tests/shell.test.mjs` pins it. No browser scenario covers it.

---

## 5. Implementation Signal

- [x] No unstaged files in the worktree. The only open edit is this verify step's own `tasks.md` tick for 7.2, committed with this file.
- [x] All relevant commits are pushed: `origin/ask-before-leaving-a-case-page` at `6c33d0d`.

**Commit range**: `bfda320..6c33d0d`. Against `origin/main`, the change's own diff is 27 files, +1310 / −102. Of that, `src`, `tests` and `docs` account for 17 files, +580 / −102. The rest is the change folder.

**Checks run, and why.** Following CLAUDE.md, this change touches browser behaviour, so it needs unit tests plus the browser story. It touches no database and no sign-in, but CI ran every job anyway.

- **Local, on `6c33d0d`:**
  - `npm test`: 2625/2625.
  - `npx openspec validate --all`: 27/27.
  - `npm run build:hant -- --check`: clean. No client text was touched.
- **CI, run [46176042701](https://github.com/jin-yu-yang/vitally/actions/runs/46176042701) on `6c33d0d`:** every job passed on the first attempt.
  - `checks`: 2625 tests.
  - `database`: 1032.
  - `sign-in`: 28.
  - `story (chrome-client)`: 58 tests in 777 s; the whole story took 587 s.
  - `story (firefox-client)`: 58 tests in 760 s; the whole story took 568 s.
- **The new test, "a case page asks before dropping a half-typed note":** it passed in both legs, in 12.3 s and 12.6 s. Step marks in Chrome: asked on the switch 4.0 s, kept on Follow-ups 4.8 s, left and discarded 6.9 s, empty note 8.8 s, My profile 9.4 s.
- **The existing "one person switches between Office and Cases":** it passed in both legs, with its step-4 locator now `#switch-to-cases`.
- **Story screenshots:** reviewed from the run's artifacts. Compared with main's run 46014550558:
  - `office-case-followup-720`, `staff-case-contacts-720`, `add-case-v2-720` and `staff-case-preparing-720` match, apart from data.
  - The sidebar overlay seen in `office-case-followup-720` and `staff-case-preparing-720` is the same on `main`. It was already there before this change.

---

## 6. Front-Door Routing Leak Detector (warning, non-blocking)

```bash
ls docs/superpowers/specs/*.md 2>/dev/null   # 8 files
```

- [x] There are no files, or the files that exist are legitimate and predate the schema install.

The 8 files are the historical part 1–4d design documents. The newest commit touching that folder is b6f640d (Part 4d), and CLAUDE.md says to keep them. This change wrote nothing there: its brainstorm is in `brainstorm.md`.

| File | Captured in the change? | Action |
|---|---|---|
| — | — | — |

---

## 7. Deferred Manual Dogfood vs Automated Test Equivalence

`plan.md` has no `[~]` rows, so this section is empty and passes.

| Deferred dogfood (plan §) | Equivalent automated test | Coverage assessment | Real gap? |
|---|---|---|---|
| — | — | — | — |

---

## Overall Decision

- [x] ✅ PASS: ready for the retrospective and archive
- [ ] ⚠️ PASS WITH WARNINGS
- [ ] ❌ FAIL

**Next step**: write `retrospective.md`. Then stop before archive and the PR, as Hailey asked.
