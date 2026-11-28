# Retrospective: close-check-in-on-roster-removal

> Written: 2026-11-28, after verify passed
> Commit range: `d2514c1..c3baceb` (archive commit to follow)
> Worktree: D:/dev/vitally-close-check-in

> **Update 2026-11-28**: the migration was renumbered from 062 to 063, because #256 (season export) takes 062. References below say 063. Commit subjects quoted from history keep their original wording.

---

## 0. Evidence

- **Commit range**: `d2514c1..c3baceb`, 11 commits before archive.
- **Diff size**: +1366 / −20 lines across 15 files. Most of it is planning artifacts. The code is migration 063 (one file), `tests/database-remove-from-roster.mjs`, one line in `src/volunteer-views.mjs` with its unit tests, and two developer docs.
- **Tasks done**: 13/13.
- **Active hours**: about 3 h. Planning was about 1 h on 2026-11-27, with review and edits by Hailey. Apply and fixes took about 1.5 h. CI and verify took about 0.5 h on 2026-11-28.
- **Subagent dispatches**: 9.
  - 4 implementers: Task 1 on Sonnet, Task 2 on Haiku, Task 3 on Sonnet, plus one final fix wave on Sonnet.
  - 5 reviewers: three task reviewers (Opus, Sonnet, Sonnet), one final whole-branch reviewer (Opus), and one scoped re-reviewer (Sonnet).
  - One more Task 3 dispatch was refused by the permission classifier and resent (see §2).
- **New external dependencies**: none.
- **Bugs encountered post-merge**: not merged yet.
- **OpenSpec validate state at archive**: 27/27 valid at verify; re-checked at archive.
- **Test coverage signal**:
  - unit tests went from 2600 to 2601;
  - the quick database runs on the three touched files went from 116/116 (`fffeaca`) to all passing (`441486e`). The final fix wave added one subtest;
  - full CI [46017153600](https://github.com/jin-yu-yang/vitally/actions/runs/46017153600) passed all 5 jobs on the first run.

Commit chain:

```
1b513c2 Plan close-check-in-on-roster-removal (#277, #300)
7f7723d test: remove from roster closes today's open check-in; replay before ADMIN_ROLE (#277, #300)
cec314e Remove from roster checks out today's open check-in; replay before ADMIN_ROLE (#277, #300)
fffeaca test: compare the same-instant check-out in SQL, not as a JS Date
74c4b51 Tick tasks 1.x
2470029 Removal confirmation: say an open check-in is checked out (#277)
e67fb12 Tick tasks 2.x
796958b Developer docs: 062, check-ins on removal, receipt before ADMIN_ROLE, confirmation line
feb864d Tick tasks 3.1-3.2
441486e Final review fixes: mark moved ADMIN_ROLE lines, lock-order wording, re-wrap, site coordinator check-in test
c3baceb Verify close-check-in-on-roster-removal: CI 46017153600 green on 441486e
(archive commit)
```

---

## 1. Wins

- **The brainstorm carried over cleanly.** Hailey's decisions from the cloud session went straight into `brainstorm.md`. Propose settled no decision again: it only added findings from the code, each marked as a consequence of a decision or as the proposer's call.
- **Reading the code at propose time found two things the brainstorm hadn't covered.**
  - The check-in spec said "Nothing SHALL write a check-out on the volunteer's behalf", which this change contradicts. It became a MODIFIED requirement.
  - 060's `can_check_in`-before-lock race is a gap in #277 itself. It went to follow-up #305.

  Both were found before any code was written.
- **Copying 059 §2 and marking the changes with `-- 063` made review cheap.** Both the task reviewer and the final reviewer diffed 063 §2 against 059 §2 and confirmed that only the intended lines changed (`cec314e`, `441486e`).
- **The RED test worked and caught a real bug.** Run 46012855562 failed on the missing column. Run 46013586590 then caught a same-instant test bug: JS `Date` drops microseconds. `fffeaca` moved the comparison into SQL, and the migration was unchanged.
- **The midnight-safe "today" rows** (`todayAgo`, `TODAY_START`), added after Hailey's review, removed a real flake window in the first minutes after New York midnight.

## 2. Misses

- 🟡 [painful | evidence: the permission classifier refused Task 3's first dispatch] The first Task 3 brief asked the implementer to `git push`. That went beyond Hailey's limit of pushing only for quick database runs, and the dispatch was refused. Copying "commit and push" from the plan into the brief, without checking it against the session's push limit, caused it. The brief was resent without the push.
- 🟡 [painful | evidence: tasks.md and plan.md disagreed at first review] The first tasks.md had five groups and an "optional" build:hant check, while plan.md had three tasks and ran build:hant. Hailey caught it in review. tasks.md was written before plan.md and not reconciled afterwards.
- 📌 [nit | evidence: the background `gh run watch` was stopped for low memory] The first full-CI watcher ran in the background and Claude Code stopped it when memory ran low (see the machine memory limits). One bounded foreground watch worked.
- 📌 [nit | evidence: RED run 46012855562] Because the new column was missing, that RED run masked the individual check-in assertions. Each assertion's own RED was never seen, only the run-level one.
- 📌 [nit | evidence: brainstorm finding 2] The first late-removal example overstated the effect: it compared against the shift end rather than the site close. The removal already removes today's shifts. Hailey corrected the comparison, and design's first risk now states it.

## 3. Plan deviations

| Plan task | What changed | Why |
|-----------|--------------|-----|
| 1 (one commit) | Three commits: tests, migration, test fix | RED needed the tests pushed before the migration. The same-instant fix came after GREEN showed the Date-precision bug. |
| 3 | Also updated `docs/developer/frontend.md`'s confirmation bullet | The Task 2 implementer found stale copy describing the same dialog (ledger ruling). |
| 3.3 | No push in Task 3; ticked at verify | Hailey's push limit. The full CI was dispatched on the already-pushed `441486e`. |
| (none) | Final fix wave: `-- 063` on the moved ADMIN_ROLE lines, the lock-order sentence corrected, re-wraps, and a new site-coordinator-checked-in subtest | Final whole-branch review findings (minor) |

## 4. Skill / workflow compliance

| Skill | Used |
|-------|------|
| superpowers:brainstorming | ✓ (recorded the agreed cloud-session design; no questions asked again, per the user) |
| superpowers:writing-plans | ✓ |
| superpowers:using-git-worktrees | ✓ (sibling worktree D:/dev/vitally-close-check-in, the repo's convention) |
| superpowers:subagent-driven-development | ✓ |
| (transitive) superpowers:test-driven-development | ✓ (RED run 46012855562; RED then GREEN for the view test) |
| (transitive) superpowers:requesting-code-review | ✓ (task reviews and the final review) |
| superpowers:finishing-a-development-branch | ✓ (after archive; push and PR, as Hailey chose) |

### Deliberately Skipped Skills

(None.)

## 5. Surprises

- A same-instant check-out can't be tested with JS `Date`, because microseconds are lost. The comparison has to happen in SQL.
- The story has no screenshot of the removal confirmation, so the new line is checked only by a unit test.
- `vitally_schedule_day` and `vitally_hours_this_week` don't filter check-ins by roster membership. That is why a removed volunteer's closed check-in still shows as "Corrected" and still counts, which is what the spec wants.

## 6. Promote candidates → long-term learning

- [ ] 🟡 **Check every brief's git steps against the user's push limits before dispatch** → **Promote to memory** (type: feedback; extend `implementer-briefs-no-hang-rules`)
  > **Why**: Task 3's brief carried the plan's "commit and push" despite a "push only for quick database runs" limit, and the dispatch was refused.
  > **How to apply**: when writing an implementer brief from a plan task with `git push`, drop or keep the push according to the user's current push limits, and say so in the brief.

- [ ] 🟡 **Reconcile tasks.md with plan.md after writing-plans** → **Promote to memory** (type: feedback)
  > **Why**: tasks.md is written before plan.md, and they drifted (five groups against three tasks, and the build:hant check). The reviewer caught it.
  > **How to apply**: right after plan.md is written in propose, rewrite tasks.md so that its numbered groups match plan.md's tasks, and give one answer for each check.

- [ ] 📌 **Test sub-millisecond time ordering in SQL, not in JS** → **One-off** (record only)
  > **Why**: it is specific to this change's same-instant guard. The test file now shows the pattern.

## Ledger summary (SDD `progress.md`, deleted after this retrospective)

**Rulings:**
1. Pushing the change branch for database-quick runs was pre-authorized by Hailey, so it was not a stop.
2. `docs/developer/frontend.md`'s stale confirmation copy was folded into Task 3. If that was wrong, it costs one doc line.
3. The canonical `volunteer-roster` spec is updated by archive from the delta, not by hand.
4. The commit trailer stays "Claude Opus 5.5" (cosmetic).
5. Task 3 does not push. The push for the PR happens at finish.
6. tasks.md 3.3 stays unticked until CI runs on the pushed commit. It was ticked at verify.
7. Step 13 has no season filter, matching `open_check_in`. An earlier-season open check-in on the day the next season starts is also closed, which is the outcome #277 wants.

**Deferred minor findings, and what happened to them:**
- Task 1: the moved ADMIN_ROLE lines were not marked `-- 063`. Fixed in `441486e`.
- Task 1: the test header line was too long. Re-wrapped in `441486e`.
- Task 1: the hours subtest compares JS-Date minutes. Accepted, because the risk is about nil.
- Task 1: three commits instead of one. Accepted.
- Task 3: `frontend.md` wrapping and a short line in `database.md`'s lock-order bullet. Fixed in `441486e`.
- Final review: `database.md` overstated "none can deadlock". Fixed in `441486e`.
- Final review: no subtest for a site coordinator removed while checked in. Added in `441486e`.

**Parked findings:** none.

**Open before merge (not findings):**
- Zeye's scratch-database deadlock check (#305 tracks the 060 shapes).
- Applying 063 to the hosted database at merge time (Hailey).
