# Retrospective: self-host-form-fonts

> Written: 2026-12-23 (after verify passed with warnings)
> Commit range: `3e4f786..137e05c` before this file; the archive commit follows
> Worktree: D:/dev/vitally-self-host-form-fonts (branch `self-host-form-fonts`)

---

## 0. Evidence

- **Commit range:** `3e4f786..137e05c` (17 commits)
- **Diff size:** +4749 / -433 lines across 61 files, plus about 11 MB of compressed fonts
- **Tasks done:** 18/18 in `tasks.md`
- **Active hours:** about 3.5 hours of wall time from the first commit (13:30 New York time) to verify (16:50), including three CI runs of 18 to 25 minutes
- **Subagent dispatches:** 24: 9 implementers, 9 task reviews, 1 whole-branch review, 1 final fixer and 4 scoped re-reviews. Three implementers (Tasks 5, 7 and 9) were each resumed once for a fix round.
- **New external dependencies:** `subset-font` 2.10.0 (BSD-3-Clause), development only. Three `@expo-google-fonts` development packages were removed. The Noto fonts are under the OFL; both licence texts are in `src/fonts/`.
- **Bugs encountered post-merge:** none yet; the change is not merged
- **OpenSpec validate state at archive:** pass (31/31 at verify)
- **Test coverage signal:**
  - `npm test`: 2851 on `main`, 2928 on the branch.
  - The story: 61 tests on both; the lines with an assert in `tests/browser.mjs` went from 1089 to 1115.
  - Three full CI runs, each green on its first attempt: [51426663873](https://github.com/jin-yu-yang/vitally/actions/runs/51426663873), [51431830831](https://github.com/jin-yu-yang/vitally/actions/runs/51431830831), [51441689983](https://github.com/jin-yu-yang/vitally/actions/runs/51441689983).

Commit chain, in order:

```
1aae476 OpenSpec change self-host-form-fonts: planning artifacts
637a5a5 Task 1: committed fonts, pinned and served from our own site
3822bff Task 2: the loader
9f62356 Task 3: label font and width table
75f9a03 Task 4: one layout for the Remarks
7f83a84, d421b36 Task 5: the Exit Form PDF (+ fix round)
38ab913 Task 6: blanks tab, waiting tabs
95d7338, c9d9f29 Task 7: Remarks preview (+ fix round)
55a9d1f Task 8: loading ahead
65677d0, e8bcff4 Task 9: story and documents (+ fix round)
f38147d final review fixes
99d9684 tick 9.3
d6e153d Remarks preview: a readable label
137e05c Verify
```

---

## 1. Wins

- [evidence: design D1, `637a5a5`] Hailey asked for the Pages compression question to be settled in the design. Building only pre-compressed fonts removed a merge-day decision: the download size no longer depends on the host.
- [evidence: `src/exit-form-remarks.mjs`, `75f9a03`] The preview and the PDF use one layout function, so they can't disagree about line breaks. The final reviewer compared the width table with the real fonts for 34,991 characters and found no difference.
- [evidence: `9f62356`, run 51426663873] The label font and the width table came out the same on Windows and on CI's Linux at the first push. This was a listed risk.
- [evidence: `38ab913`] The app's own code for the tab runs in the unit-test sandbox. Sign-out, a changed user and "Try again" are tested by behaviour, not only by source patterns.
- [evidence: `d421b36`, `c9d9f29`, `e8bcff4`] Each of the three fix rounds came from a task review that caught something the tests had passed: lost coverage, a warning that screen readers would probably miss, and a story helper that didn't wait.
- [evidence: the three runs in section 0] The story passed in both browser orders on every run, and took no longer than on `main`.

## 2. Misses

- 🟡 [painful | evidence: Task 9 review, `tests/support/font-traffic.mjs`] `waitForKeptFonts` gave an async predicate to Playwright's `waitForFunction`, which doesn't wait for it. CI was green on `65677d0` with this fault inside, so a green run did not prove the check. Only a reviewer who ran the helper on an empty page found it.
- 🟡 [painful | evidence: Task 5 review, `d421b36`] The plan converted two tests without saying what else they protected. Shrinking and cutting a long name lost its only coverage until the review.
- 📌 [nit | evidence: Task 7 review, `c9d9f29`] The plan put the warning's live region inside a hidden box, where a screen reader may not announce it.
- 📌 [nit | evidence: `f38147d`, `d6e153d`] The preview's colours were too faint: the warning looked like a note, and the label had about 3:1 contrast. Hailey asked for the label to be fixed before verify.
- 📌 [nit | evidence: verify §4] The plan's estimate for the width table was 10 KB; it is 18.8 KB.

### Left as it is, by Hailey's decision

- **A finished draft can open after sign-out.** If someone signs out while a 13614-C or 14446 draft is being made, the draft still opens in its tab. The Exit Form checks that the same person is still signed in; `viewDraft` (`src/app.mjs`) doesn't. This is older than this change. On 2026-12-23 Hailey judged it unlikely enough to leave, with no issue filed. The fix would be one line and a test.

### Rulings made during apply

Hailey accepted all of them on 2026-12-23, except R6, which was then fixed.

| # | Ruling | Why |
|---|---|---|
| R1 | `viewDraft` keeps its missing sign-in check | Older than this change; see above |
| R2 | The Remarks width stays 432 pt; a full line ends about 7 pt past the form's rule | It overlaps nothing, and the spec pins the width |
| R3 | "Try again" after leaving the case says the form could not be made | The case is no longer loaded |
| R4 | The cut warning is amber, not the plan's note style | It was easy to miss in the screenshots |
| R5 | The minor findings listed below wait | Cosmetic, rare, or a browser fault |
| R6 | The preview's label stays pale | **Overruled:** fixed in `d6e153d`, 5.30:1 on white and 4.98:1 on the page |
| R7 | The warning's live region is always on the page | So that it is announced |
| R8 | The label font has no hash check | It is loaded like the blank form; the spec's check is for the large fonts |
| R9 | One font choice for the whole Remarks text | Lines must be drawn as they were measured |
| R10 | Tests added for shrinking and cutting a long name | Their code is still there |
| R11 | `backend.md` names Supabase as `https://` and `wss://` | Live updates use a WebSocket |
| R12 | The review's document fixes went in, and `docs/roadmap.md` marks #121 and #122 done | They would be false after the merge |
| R13 | A stray font request fails the story but isn't blocked | Blocking would change what the sign-in suite sees |
| R14 | Task 5 also changed `app.mjs` a little | A removed export would have stopped the app from loading |
| R15 | pdf-lib loads through a small helper for the Exit Form | So that the tab can be tested |
| R16 | An error in a progress message can't stop a download | Task 6 added the first real messages |
| R17 | The controller pushed and ran CI | One place for network actions |
| R18 | The final fix round also took three small cleanups | Cheap, and next to the required tests |

### Follow-ups (minor findings, not done in this change)

- **Fonts**
  - An emoji in the Remarks downloads all three large fonts, then prints "?".
  - A Cache Storage call that never answers holds up that font until the page is reloaded.
  - After wrong bytes, a retry within 10 minutes can get the same bytes from the browser's HTTP cache.
  - A download with an error status leaves its response body unread.
  - The tests don't cover the abort signal, or a cache whose `match`, `keys` or `delete` fails.
  - `OTHER_WIDTHS` isn't compared with the Chinese fonts in a test. The final reviewer's one-time check found no difference.
  - Loading ahead imports pdf-lib early; if that import fails once, some browsers keep the failure until a reload.
- **Remarks layout**
  - A long web address after a short word leaves the first line short.
  - A line can end in an opening bracket, and a very long run of closing punctuation wastes a line.
  - An accent that doesn't combine, or a joined emoji, can be split across lines.
  - `remarksLineWidth`, used only by tests, picks its table from the line and not the whole text.
  - No test for an exact fit, or that cut text is the start of the original.
- **Tabs and preview**
  - The blanks tab's two buttons need the ViTally window that opened it. If that window is reloaded or closed, they most likely stop working (documented, not tested).
  - A screen reader may repeat the cut warning after a redraw caused by somebody else.
  - The "same person still signed in" condition is written twice in `viewExitForm`.
  - No test combines a blocked tab with a user change during the download.
- **Elsewhere**
  - `docs/roadmap.md` still lists #42 as future work, though #323 merged it.
  - In some screenshots the "Approve this review" button overlaps the note under it. This change doesn't touch either.

## 3. Plan deviations

| Plan task | What changed | Why |
|-----------|--------------|-----|
| 5 | Also a small `app.mjs` change (R14); two more tests (R10); names typed with separate accents are drawn composed | Every commit should load; coverage; Helvetica threw on them |
| 6 | `loadPdfLib` helper (R15); guarded callbacks (R16) | Testing; a message must not stop a download |
| 7 | The live region is outside the hidden box (R7); colours changed (R4, R6) | Screen readers; contrast |
| 8 | `createPreloader` has no `run` parameter | Nothing used it |
| 9 | Stray fonts are recorded, not blocked (R13); `wss://` (R11); the roadmap (R12) | See the rulings |

## 4. Skill / workflow compliance

| Skill                                            | Used |
|--------------------------------------------------|------|
| superpowers:brainstorming                        | ✓ (the method in conversation; the skill wrote `brainstorm.md` at propose) |
| superpowers:writing-plans                        | ✓ (`plan.md`) |
| superpowers:using-git-worktrees                  | ✓ (`D:/dev/vitally-self-host-form-fonts`) |
| superpowers:subagent-driven-development          | ✓ (ledger, a review for each task, the final review, one fix round) |
| (transitive) superpowers:test-driven-development | ✓ (failing tests first in Tasks 1 to 8; in Task 5 the whole file failed on a missing export, not each test) |
| (transitive) superpowers:requesting-code-review  | ✓ (`code-reviewer.md` for the final review) |
| superpowers:finishing-a-development-branch       | ✓ (run after archive: push and PR) |

### Deliberately Skipped Skills

(none)

The label fix in `d6e153d` was made by the controller at Hailey's request, with a failing test first and a full CI run, but without a separate review.

## 5. Surprises

- Playwright's `waitForFunction` takes the promise of an async predicate as true. A wait written that way never waits and never fails.
- pdf-lib measures Helvetica with kerning but draws without it. The width table therefore holds single-character widths.
- By the CSP rules, an `https://` source doesn't cover `wss://` to the same host. The old text of `backend.md` would have blocked live updates.
- The generated width table held 25 invisible characters, for which GitHub shows a hidden-text warning. They are now written as escapes.

## 6. Promote candidates → long-term learning

- [ ] 🟡 **A new wait helper in a browser test must be shown to time out when its condition is false.** → **Promote to memory** (type: feedback)
  > **Why**: `waitForKeptFonts` never waited, and CI was green with it (run 51426663873).
  > **How to apply**: when a story or its helpers gain a wait, run it once against a state where it must fail. Never give `waitForFunction` an async predicate; poll from Node.

- [ ] 🟡 **When a plan converts a test, it names everything the old test protected.** → **Promote to memory** (type: feedback)
  > **Why**: converting two Remarks tests dropped the only coverage of shrinking and cutting a name.
  > **How to apply**: during writing-plans, for each "convert test X", list the code paths X runs that stay, and the test that covers each one afterwards.

- [ ] 📌 **New text on a staff page states its contrast.** → **One-off** (recorded here)
  > **Why**: two colours in one small preview needed fixing after the plan. A test now checks both.
