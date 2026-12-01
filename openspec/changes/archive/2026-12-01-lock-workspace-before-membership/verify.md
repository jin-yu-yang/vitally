# Verification Report

**Change**: `lock-workspace-before-membership`
**Verified at**: `2026-12-01`
**Verifier**: Claude Code (controller of subagent-driven development), with an independent check of 12646d9 by Hailey's cloud session

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] Every item is `"valid": true`

**Result**:

```text
Totals: 29 passed, 0 failed (29 items)
```

The only warnings are about long requirement text. They are the same kind already present across the canonical specs. In this change, one is the MODIFIED season-rollover requirement, which repeats its existing full text, and one is the narrowed volunteer-roster requirement.

| Item | Type | Issues |
|---|---|---|
| — | — | — |

---

## 2. Task Completion (`tasks.md`)

- [x] Every `- [ ]` is now `- [x]`

| Task | Why not done | Blocks archive? |
|---|---|---|
| — | — | — |

---

## 3. Delta Spec Sync State

| Capability | Sync state | Notes |
|---|---|---|
| volunteer-check-in | ✗ Needs sync | ADDED: "A check-in or check-out racing the person's removal never deadlocks", "Whether a caller can check in is decided under the workspace lock". Archive merges them. |
| volunteer-roster | ✗ Needs sync | ADDED: "Removing a volunteer never deadlocks with the volunteer's own calls". |
| sign-in-accounts | ✗ Needs sync | ADDED: "Deactivate never deadlocks with the person's own calls". |
| season-rollover | ✗ Needs sync | MODIFIED: "Only a site coordinator starts the next season, by one, after typing the year" (the lock comes first). ADDED: "Starting the next season never deadlocks with a staff member's own calls". |

Sync happens at archive (CLAUDE.md lifecycle step 8). `/opsx:sync` is not used.

---

## 4. Design / Specs Coherence Spot Check

| Sample | Design | Spec | Gap |
|---|---|---|---|
| D1 helper | The workspace lock comes before the membership `FOR SHARE`, and the re-check needs active and the same workspace | Every race requirement says the lock comes before the caller's membership | none |
| D3 can_check_in under the lock | No second check is needed | volunteer-check-in: "decided under the workspace lock", site coordinator → `NOT_CLEARED` | none |
| D6 both timings | Every race in both orders | Scenarios for "admin action first" and "the person's call first" in all four specs | none |
| Start next season order | The lock comes before `FORBIDDEN` | season-rollover MODIFIED step list | none |

**Drift warnings** (non-blocking):
- design.md D6 says "a check-in is refused with `FORBIDDEN`" after a removal. The final volunteer-roster wording adds `NOT_CLEARED` for a removed site coordinator, and says a removed site coordinator's admin call still lands, by 059's design. These agree with each other; the spec is just more precise than the design.

---

## 5. Implementation Signal

- [x] No unstaged files in the worktree (apart from this file and retrospective.md, which are committed next)
- [x] All code commits are pushed

**Commit range**: `fb011c0..12646d9` (main's merge base to the head CI verified)

**Checks run, and why:**

| Check | Result | Why |
|---|---|---|
| `npm test` | 2700/2700 pass (2697 before; +3 controller tests) | always |
| `npm run build:intake` leaves nothing to commit | clean | CI `checks` parity |
| `npx openspec validate --all` | 29/29 | CI `checks` parity |
| **Full CI** [run 46579031947](https://github.com/jin-yu-yang/vitally/actions/runs/46579031947) on 12646d9 | `checks` ✅ `database` ✅ `sign-in` ✅ `story (chrome-client)` ✅ `story (firefox-client)` ✅, all on the first attempt | Stands in for local `db:migrate:test` + `test:database` (migration and SQL functions), sign-in, and the story. There is no Docker on this machine. |
| Story screenshots from that run (chrome-client artifact) | reviewed: the check-in strip, Schedule check-in bars, the Start next season dialog and its refusal render as before | CLAUDE.md: reviewed when CI stands in for the story |
| Red run before 065: [run 46572664900](https://github.com/jin-yu-yang/vitally/actions/runs/46572664900) | the guard, the four "admin action first" races (40P01) and the site coordinator's check-in (it landed) failed as expected | TDD evidence |
| Quick runs on 065: [46573948849](https://github.com/jin-yu-yang/vitally/actions/runs/46573948849) (9 files, 309/0, no 40P01) and [46578183298](https://github.com/jin-yu-yang/vitally/actions/runs/46578183298) (after the fix wave) | pass | iteration only; not a stand-in |
| Per-function diff (`diff-065.mjs`, kept outside the repo) | exit 0: every added line in the 22 functions is marked `-- 065` against each one's latest earlier definition (deactivate_account and record_account from 052) | migration copy check; confirmed independently by a separate script in Hailey's cloud session |

**CI starts from an empty database.** 065 changes no rows: it is `create function` plus 22 `create or replace function`. So a stack already at 064 gets the same result, and a local run against main's migrations isn't needed.

**Behaviour note for reviewers:** `vitally_activate_client_account` now takes the workspace lock on every call. Before, it took it only on the invited path, so a client's first read can wait briefly behind an admin action. It holds the lock for one short statement.

---

## 6. Front-Door Routing Leak Detector (warning, non-blocking)

```bash
ls docs/superpowers/specs/*.md   # 8 files
```

- [x] No files, or the files that exist predate the schema install

The 8 files are the historical design documents from parts 1–4d (last changed 2026-10-05). CLAUDE.md says to keep them. Nothing from this change landed there.

---

## 7. Deferred Manual Dogfood vs Automated Test Equivalence

plan.md has no `[~]` rows, so this section is empty and passes.

---

## Overall Decision

- [x] ✅ PASS: ready for the retrospective, archive and PR

**Next**: retrospective.md, then merge main and archive, then open the PR.
