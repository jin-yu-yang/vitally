# Verification Report

**Change**: `add-pause-service`
**Verified at**: `2026-12-22 09:30` (New York)
**Verifier**: Claude Opus 5.5 (controller), following `openspec instructions verify` by hand (the `openspec-verify-change` skill is not installed)

**Precheck:** 36 commits on the branch since `origin/main`, and 20 ticked tasks in `tasks.md`. Both are above zero, so verify proceeds.

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] Every item returns `"valid": true`

```text
totals: items 30, passed 30, failed 0  (change 1/1, spec 29/29)
```

| Item | Type | Issues |
|---|---|---|
| — | — | — |

---

## 2. Task Completion (`tasks.md`)

- [x] Every `- [ ]` is now `- [x]`. 7.2 is ticked with this report.

**7.2, the full CI run on the pushed branch:**

| Check | Run | Commit | Result |
|---|---|---|---|
| `ci.yml`: checks, database, sign-in (with "Tax year 2026 intake and drafts"), story (chrome-client), story (firefox-client) | [50979332545](https://github.com/jin-yu-yang/vitally/actions/runs/50979332545) | `afa0b86` | every job passed on its first attempt |
| `database-quick.yml`, the whole database suite (48 files) | 50964762832 | `d2efff7` | passed |
| `database-quick.yml`: `database-pause-service.mjs` and `database-catalog.mjs` after the final fixes | 50979049226 | `afa0b86` | passed (49/49) |
| `npm test` (local) | — | `afa0b86` | 2851/2851 |
| `npm run build:hant -- --check` (local) | — | `afa0b86` | passed |

The commits after `afa0b86` change only `tasks.md` and the planning artifacts. The pull request's own CI run, made after `main` is merged in, re-checks the final head.

**Story screenshots reviewed** (run 50979332545, artifacts `story-screenshots-chrome-client` and `story-screenshots-firefox-client`, at 390 and 720 px in both browsers):
- `pause-service-staff`: "ViTally is paused", "Paused by Avery Lin on Dec 22, 12:33 AM." (fictional name), the paper-forms line and the unsaved-input line, then Sign out. No sidebar or lists.
- `pause-service-site-coordinator`: the same screen, with "Resume service" above Sign out.
- `pause-service-client`: "ViTally is temporarily unavailable." and "Anything you've already saved is safe. We'll restore service as soon as we can.", the English / 简体中文 / 繁體中文 switch, and Sign out. No name, time, paper or phone number.
- The screens match in Chrome and Firefox, and nothing overflows at 390 px. One cosmetic point: at 720 px the client paragraph wraps to leave "can." alone on the last line.

---

## 3. Delta Spec Sync State

| Capability | Sync state | Notes |
|---|---|---|
| `service-pause` | ✗ needs sync | A new capability; archive creates `openspec/specs/service-pause/spec.md` |
| `season-settings` | ✗ needs sync | ADDED requirements for the Service card and the pause dialog; archive merges them |

Archive does the sync (CLAUDE.md lifecycle step 8). `/opsx:sync` was not run.

---

## 4. Design / Specs Coherence Spot Check

| Sample | Design | Spec | Gap |
|---|---|---|---|
| Who may pause or resume | D7: site coordinators only, `FORBIDDEN` first, no clearance check | service-pause: "Only site coordinators pause and resume" | none |
| The read gate | D2: `vitally_policy.workspace_open`, raises only for the caller's own paused workspace | service-pause: direct reads refused with `PAUSED`; other workspaces unaffected | none |
| Zero-row reads | D3, D6: the state is checked on load, sign-in, focus and wake | service-pause: "Every window checks the service state" | none |
| Lock order | D4: pause key before the season lock; pause and resume check, then take the key, then lock the membership | service-pause: "No deadlock with the season lock" | none |
| First sign-in | D5: 072 §6 trigger; activation on the first read after the resume | service-pause: "Sign-in still works while paused" (updated to "first read after the resume") | none |
| Realtime privacy | D7: `workspaces` carries only `paused_at` | service-pause: who and when come from `vitally_service_state` | none |
| Break-glass | D11: the statement, verbatim | service-pause: break-glass requirement | none; verbatim in `docs/setup.md` and `docs/developer/database.md` |
| The Service card | D13: sentence, note, confirm, keep | season-settings delta | none |

**Drift warnings** (non-blocking):
- `/opsx:update` (commit after `5d25a4f`) brought `design.md`, `specs/service-pause/spec.md`, `tasks.md` and `plan.md` in line with the code: rulings R3, R5, R7, R8 and R9, and the Realtime open question, now resolved.
- `brainstorm.md:85` still says `vitally_private.workspace_open`. It is the record of the design agreed on 2026-12-21, so it was left unchanged. `design.md` D2 holds the current fact.

---

## 5. Implementation Signal

- [x] Nothing in the worktree is unstaged or uncommitted.
- [x] Every relevant commit is pushed: `origin/add-pause-service` is at `5d25a4f`. The artifact update and this report are pushed with the archive.

**Commit range:** `f8b6284..69bc635`

---

## 6. Front-Door Routing Leak Detector (warning, non-blocking)

```bash
ls docs/superpowers/specs/*.md   # 8 files
```

- [x] The files present are lawful leftovers from before the schema was installed.

| File | Captured in the change? | Action |
|---|---|---|
| 8 design documents for parts 1–4d | not from this change | none; CLAUDE.md keeps them as historical documents, not to be moved or removed |

---

## 7. Deferred Manual Dogfood vs Automated Test Equivalence

`plan.md` has no rows marked `[~]`, so this section is empty and passes.

The one check that can only run against hosted is the merge-day order: 072, then the `accounts` function, then the site. It is a deploy step, not a deferred test.

---

## Overall Decision

- [ ] ✅ PASS
- [x] ⚠️ PASS WITH WARNINGS: `brainstorm.md` keeps the schema name from the agreed design, and the client paragraph leaves one word alone on its last line at 720 px. Neither blocks.
- [ ] ❌ FAIL

**Next:** the retrospective, then merge `main`, archive, push and open the PR.
