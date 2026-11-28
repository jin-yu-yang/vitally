# Verification Report

**Change**: `close-check-in-on-roster-removal`
**Verified at**: `2026-11-28 13:28`
**Verifier**: Claude Code (Opus 5.5), controller of the subagent-driven apply

The full CI run is on `441486e`, the head of apply:

- Run: [46017153600](https://github.com/jin-yu-yang/vitally/actions/runs/46017153600), dispatched with `gh workflow run ci.yml --ref close-check-in-on-roster-removal`.
- All five jobs passed on the first run. None was skipped or re-run:
  - `checks`;
  - `database`;
  - `sign-in`;
  - `story (chrome-client)`;
  - `story (firefox-client)`.

Per CLAUDE.md, this run stands in for the local database, sign-in and story runs, which were not run because Docker and the local stack are not used on this machine.

The story screenshots (chrome-client artifact) were reviewed:
- `check-in-bars-720` shows the Schedule's check-in bars and tags as before;
- `roster-returning-picker-720` shows Add a volunteer as before.

The story has no screenshot of the removal confirmation. Its new line is covered by `tests/volunteer-views.test.mjs`.

Other checks, by what the change touches:
- `npm test`: 2601 pass, 0 fail (unit; the view and its tests changed).
- Quick database runs while iterating (they never stand in for CI):
  - [46012855562](https://github.com/jin-yu-yang/vitally/actions/runs/46012855562) on `7f7723d`: RED, the missing `check_in_closed`;
  - [46013928584](https://github.com/jin-yu-yang/vitally/actions/runs/46013928584) on `fffeaca`: passed;
  - [46016703963](https://github.com/jin-yu-yang/vitally/actions/runs/46016703963) on `441486e`: passed. It ran `database-remove-from-roster`, `database-check-in` and `database-catalog`.
- `npm run build:hant -- --check`: passed. There is no Chinese text in this change; the check was run as the plan says.
- 062 only adds a column with a default and replaces a function, so it changes no existing rows. The CLAUDE.md rule that a migration changing existing rows needs a local run on a stack with `main`'s migrations does not apply.

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] Every item is `"valid": true`

```text
totals: items 27, passed 27, failed 0 (change 1/1, spec 26/26)
```

| Item | Type | Issues |
|---|---|---|
| — | — | none |

---

## 2. Task Completion (`tasks.md`)

- [x] Every `- [ ]` is now `- [x]` (13 of 13)

| Task | Why not done | Blocks archive |
|---|---|---|
| — | — | — |

---

## 3. Delta Spec Sync State

| Capability | Sync state | Notes |
|---|---|---|
| `volunteer-roster` | ✗ Needs sync | 1 ADDED and 3 MODIFIED requirements. Archive merges them (CLAUDE.md step 8). |
| `volunteer-check-in` | ✗ Needs sync | 1 ADDED and 1 MODIFIED requirement. Archive merges them. |

---

## 4. Design / Specs Coherence Spot Check

| Sample | Design | Specs | Gap |
|---|---|---|---|
| Closing the check-in | D1–D3: today's live open rows; `greatest(now(), in + 1 µs)`; corrected by the remover | roster ADDED "checks out their open check-in from today"; check-in ADDED "the remover's correction" | none |
| The record | D4: `check_in_closed` | roster MODIFIED "Every removal … is recorded" | none |
| Replay order | D6: receipt before `ADMIN_ROLE` | roster MODIFIED "refused when it does not apply", scenario "A replay after the volunteer gained the Admin role" | none |
| Confirmation | D8: an always-shown line | roster MODIFIED "The Edit drawer offers removal", ordered lines and scenario | none |
| Who may write a check-out | Brainstorm finding 1 | check-in MODIFIED "counts to the day's end": two writers on the volunteer's behalf | none |

**Drift warnings** (non-blocking):
- None between design and specs.
- The implementation also matches. The final whole-branch review found 062's step 13 predicate and its SET list identical to `open_check_in` and `vitally_save_check_in`.

---

## 5. Implementation Signal

- [x] No unstaged files in the worktree. This report and the 3.3 tick are committed together with it.
- [x] All implementation commits are pushed: `origin/close-check-in-on-roster-removal` = `441486e`.

**Commit range**: `d2514c1..441486e`. It starts from the planning commit `1b513c2`, followed by tests `7f7723d`, migration `cec314e`, test fix `fffeaca`, view `2470029`, docs `796958b`, final-review fixes `441486e`, and the task ticks.

---

## 6. Front-Door Routing Leak Detector (warning, non-blocking)

```bash
ls docs/superpowers/specs/*.md 2>/dev/null   # 8 files
```

- [x] The 8 files are historical design documents from parts 1–4d, kept per CLAUDE.md. None is added or changed on this branch (`git diff d2514c1..HEAD -- docs/superpowers` is empty).

| File | Captured in the change | Action |
|---|---|---|
| — | — | none |

---

## 7. Deferred Manual Dogfood vs Automated Test Equivalence

plan.md has no `[~]` rows, so this section is empty.

Not part of this verify, and recorded as open before merge:
- Zeye's scratch-database deadlock check (design acceptance list; the 060 shapes are in #305).
- Applying 062 to the hosted database, which Hailey does at merge time.

---

## Overall Decision

- [x] ✅ PASS: ready for the retrospective, archive and finishing-a-development-branch.

**Next**:
1. `retrospective.md`, with the ledger summary.
2. Delete the subagent workspace.
3. Merge `main`, then `/opsx:archive`.
4. Push and open the PR, with no reviewers and no merge.
