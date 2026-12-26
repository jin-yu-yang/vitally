# Retrospective: streamline-work-lists-and-case-page

> Written: 2026-12-25 (after verify passed)
> Commit range: `53ddfad..7ae1748`
> Worktree: D:/dev/vitally-ui-cleanup-1

---

## 0. Evidence

- **Commit range**: `53ddfad..7ae1748` (18 commits, one of them a merge of `main`)
- **Diff size**: +6138 / -2037 lines across 72 files; `src/` is +2091 / -1101 across 19 files
- **Tasks done**: 14/14
- **Active hours**: not measured
- **Subagent dispatches**: 8 implementers, 8 task reviews, 1 whole-branch review, 1 fix wave, and a re-review for each source fix; tasks 2, 6 and 8 each had one fix round
- **New external dependencies**: none
- **Bugs encountered post-merge**: none yet (not merged)
- **OpenSpec validate state at archive**: 32 of 32 pass
- **Test coverage signal**: `npm test` 2932 → 3021; the story keeps its 61 tests

---

## 1. Wins

- [evidence: brainstorm.md] The list of 32 functions the preview leaves out was written before any edit. The whole-branch review checked it item by item and found none lost.
- [evidence: `src/menu.mjs`, `src/page-header.mjs`, `src/case-names.mjs`] Three small shared modules carried the three lists and every staff page. Tasks 3 to 6 reused them.
- [evidence: `56f79a1`] Reading the diff found a live update that could move the keyboard onto a colleague's Undo. No suite covered it.
- [evidence: Task 8's review] It named the wrong story check at `tests/browser.mjs:1285` before CI failed on it.

## 2. Misses

- 🟡 [painful | evidence: run 51868625799] A new story check misread "unclaimed" and stopped both story legs early. That cost one CI run.
- 🟡 [painful | evidence: `738b108`, `bf6130b`] Eight sentences in the delta specs didn't match what was built. They were written before the code and only reread at the end.
- 🟡 [painful | evidence: `e17ad44`] Turning radio buttons into selects let a cancelled Log contact drawer keep its choices: the code that forgets them looked only for radios and checkboxes. Task 7's review checked where drafts are kept, not where they are dropped.
- 📌 [nit | evidence: `892ab26`] That commit's message says a privacy check's screen is gone. It isn't. `d7aec92` restores the check and says so.

## 3. Plan deviations

| Plan task | What changed | Why |
|---|---|---|
| 1, 3 | The phone's "Filters" fold is gone | Filter menus are small enough to stay on screen |
| 4 | Add a case sits in the filter row on All cases | The brief asks for it there |
| 7 | Columns follow the form's width | The office drawer is narrow in a wide window |
| 7 | `form-values.mjs` keeps a changed select over a redraw, on every staff form | Selects need the same rule as text boxes |

## 4. Skill / workflow compliance

| Skill | Used |
|---|---|
| superpowers:brainstorming | ✓ |
| superpowers:writing-plans | ✓ |
| superpowers:using-git-worktrees | ✓ (the worktree was named in the request) |
| superpowers:subagent-driven-development | ✓ |
| (transitive) superpowers:test-driven-development | ✓ |
| (transitive) superpowers:requesting-code-review | ✓ |
| superpowers:finishing-a-development-branch | ✓ (at the pull request) |

### Deliberately Skipped Skills

None. The planning artifacts were not held for a second approval: the brief and the preview were already approved, and the request was to carry on to the pull request.

### Ledger summary

**Rulings:**

1. `pageHeader` takes a `titleId`, so the case page's one heading keeps `#case-title`.
2. The browser suites stayed unedited until Task 8, because they run only in CI.
3. The check-in control holds the week's shifts and picks today's when it draws.
4. `supabase-store.mjs` passes the `personId` a shifts event already carries. No RPC or schema change.
5. Empty lists offer "Show all languages", "Show every service" and "Show everyone", because Clear already stands beside the menus.
6. "Showing N of M cases" stays above All cases; the preview has it below.
7. Choosing a stage turns off the closed-reason filter, so the count and the list agree.
8. A sent preparer questionnaire shows under Review before a reviewer claims the case.
9. A document's status menu leaves out the mark it already has.
10. Log contact's columns follow the form's width.
11. A changed select keeps its draft over a redraw on every staff form, Season settings' hours included. A save over someone else's change is still refused.

**Deferred minor findings, not fixed:**

- Every filter count is computed on each redraw, also while the menus are closed: about 91 ms at 1,000 cases.
- A long note shows one line in the contact Edit form; the box can be resized.
- With "Other" and an outcome both shown, the Log contact button falls to its own row.
- Older than this change: `dropWork` leaves the person's own shifts in memory after clearance is lost, and the first live update after opening a page can scroll to the top of the main area.
- No unit test covers that the shift and check-in drawers close an open menu, or that the check-in button doesn't take the focus back once the person has moved on.
- One Open all / Close all button: with some sections open, closing all takes two presses.

**Parked findings:** none.

## 5. Surprises

- Following a changed control through the code meant following what forgets its value, not only what keeps it.
- A case found by search while still in intake has no preparer either, but isn't "unclaimed" in the spec's words. It keeps the locked mask with its last four digits.

## 6. Promote candidates → long-term learning

- [ ] 🟡 **When a control changes type, search for every place that finds it by type, including the code that clears it** → **Promote to memory** (type: feedback)
  > **Why**: `clearFormTicks` looked for radios and checkboxes, so selects kept a cancelled entry's choices.
  > **How to apply**: when a plan swaps radios, selects, checkboxes or text boxes.
- [ ] 🟡 **Reread the delta specs against the built screens before the final review** → **Promote to memory** (type: feedback)
  > **Why**: eight sentences were wrong and would have become canonical.
  > **How to apply**: after the last screen task of a UI change.
