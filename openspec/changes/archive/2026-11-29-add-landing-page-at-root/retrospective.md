# Retrospective: add-landing-page-at-root

> Written: 2026-11-29 (after verify passed with warnings)
> Commit range: `d040a61..906dbf6` (this change's apply); the branch also carries #310's commits `7308142..99999e1`
> Worktree: D:/dev/vitally-landing-page-at-root

---

## 0. Evidence

- **Commit range**: `d040a61..906dbf6` (17 commits after the planning commit; 23 on the branch since `origin/main` `1e74a68`, including #310's work and its merge of `main`)
- **Diff size**: apply +595 / −223 lines across 42 files; whole branch +3808 / −178 across 77 files (most of it #310's landing page and images)
- **Tasks done**: 26/31. Tasks 1–8 done; 9.1 (close #310) waits for the PR, 10.1–10.4 are Hailey's on merge day
- **Active hours**: about 1.5 for apply (`d040a61` 19:10 → `906dbf6` 20:35, 2026-11-28 New York), plus two CI runs
- **Subagent dispatches**: about 17 (6 implementers, 6 task reviews, Task 5 follow-up and re-review, Task 6 fix round, final whole-branch review, final fix wave and its re-review)
- **New external dependencies**: none
- **Bugs encountered post-merge**: not merged yet
- **OpenSpec validate state at archive**: pass before archive (27/27); re-checked after archive
- **Test coverage signal**: `npm test` 2658 pass (2642 on `main`, +16, none removed). CI [46210223319](https://github.com/jin-yu-yang/vitally/actions/runs/46210223319) on `3f6f597`: 5/5 jobs green

Commit chain:

```
d040a61 OpenSpec change add-landing-page-at-root: planning artifacts (#218)
00df0fa App at /app/; site files resolve against the site root (#218)
ca40916 Landing page at the site root, files under landing/, Sign in to /signin/ (#218)
db7de3f /signin/ redirects to /app/, keeping the query and hash (#218)
57e1429 Server: serve the landing page, /app/, /signin/ and nothing else (#218)
eacc4f3 Browser and sign-in tests start at /app/ and fail on a missing site file (#218)
5c44636 Unit-test the site-response guard; check the logo comes from the site root (#218)
4b03575 Docs: the landing page at the root, the app at /app/, sign-in at /signin/ (#218)
aaa28ed Docs: public-config.json is fetched from the site root, not relatively (#218)
38524e2 Landing page final review fixes: merge-day wording, favicons, /signin/ browser step, stale comments
3f6f597 auth-browser: goto /signin/ with waitUntil commit, simpler Back assertion
906dbf6 tasks: 8.1-8.2 done (CI run 46210223319 green on 3f6f597)
(tasks-tick commits 0cfb29b, 1b558ae, 21c43e2, 646fc10, b4c96e4, aa4be75 omitted)
```

---

## 1. Wins

- [evidence: `src/site-root.mjs`, `00df0fa`] One helper, `siteUrl()`, fixed every page-relative fetch found during propose: the config, the three form PDFs and the PCDC logo. There is no `<base>` element, so the `#main` skip link still works.
- [evidence: `tests/support/site-watch.mjs`, `5c44636`, CI 46210223319] The site-response guard turns any 4xx/5xx from the site into a failing test. It stayed silent in both story legs, and a unit test shows it does fire on a 404, so its silence means something.
- [evidence: `server.mjs`, `57e1429`] The server still matches an exact list of raw paths. The task reviewer sent traversal, encoded line breaks and lookalike paths at it, and all were refused.
- [evidence: ledger pre-flight] The pre-flight conflict scan was clean, and no task undid another task's work.
- [evidence: verify.md §5] With no local Docker, the CI run stood in for the sign-in and story suites, and the reviewed screenshots showed the logo in both legs.

## 2. Misses

- 🟡 [painful | evidence: CI 46209042884 on `aa4be75`] The `sign-in` job failed at `supabase start` because Docker on the runner could not set up container networking. It was a runner problem, but it cost a full CI cycle to get a clean run on the final code.
- 🟡 [painful | evidence: final review → `3f6f597`] The first version of the `/signin/` browser step went there with the default `waitUntil`. The page's own `location.replace` can cut that navigation off, so the step could have been flaky. Only the re-review of the fix wave caught it, and it never ran red.
- 🟡 [painful | evidence: Task 6 review, `aaa28ed`] The docs task left `./public-config.json` wording in four places (setup.md:59, 75–76, 1114; backend.md:41). The brief said "update where the page now lives", but the wording about *how* the config is fetched changed too, and the brief didn't name it.
- 📌 [nit | evidence: final review triage] Eleven minors were deferred as not needed before merge. They are listed in §3 below.

## 3. Plan deviations

| Plan task | What changed | Why |
|-----------|--------------|-----|
| 3.5 | The FAQ tax-scope line was removed | Ruling: PCDC had not confirmed it ("确认不了就删掉"). If wrong, restoring the `<details>` and its text entry is one small commit |
| 6.3 | A unit test of the guard helper and a `currentSrc` pathname check on the logo were added | Task 5 review: the guard was never shown to fire, and the logo's path wasn't asserted |
| 7.x | Fix wave after the final review: merge-day wording in the docs, the setup.md Pages clause, the `tools/build.mjs` comment, an inline favicon on `/` and `/signin/` (no 404 on `/favicon.ico`), a note that invitation links come out slashless (`/signin`, so Pages 301s first), the D8→D11 comment, and a browser step for `/signin/` | Final whole-branch review, 7 minors fixed in one wave |
| 8.2 | The CI run with the runner failure was not re-run; a fresh run on `3f6f597` stands in | Ruling: the fix wave changed the sign-in suite anyway. If wrong, one extra CI run |
| 8.2 | `/signin/` goto uses `waitUntil: "commit"`, with a simpler Back assertion | Ruling on the fix-wave re-review's Important finding. If wrong, one flaky sign-in run caught by CI |

**Deferred minor findings** (from the task and final reviews; triaged as not needed before merge):

- the robots meta form, which the plan set;
- the `views.mjs` pin checks double quotes only;
- the landing page's `/sb-/` check has no `\b`;
- a slashless `/app` link on the landing page would not be caught;
- the 301 answers `text/plain` with an empty body;
- the 405 block is duplicated in `server.mjs`;
- the start-up line is long;
- 405 and HEAD body coverage is thin;
- a URL a test declares as an expected failure stays excused for the fixture's life;
- a response at a timeout edge can be missed by the guard;
- `docs/roadmap.md:140` doesn't record the `VITALLY_SITE_URL` change.

Also noted, not raised as findings: the `<html lang="en">` `/signin/` page carries Chinese link text, and the app's title still says 2025.

No findings were parked at the fix-loop cap.

## 4. Skill / workflow compliance

| Skill                                            | Used |
|--------------------------------------------------|------|
| superpowers:brainstorming                        | ✓ (in the earlier session; recorded in `brainstorm.md`) |
| superpowers:writing-plans                        | ✓ (`plan.md`) |
| superpowers:using-git-worktrees                  | ✓ (existing worktree confirmed) |
| superpowers:subagent-driven-development          | ✓ (ledger, per-task reviews, final review) |
| (transitive) superpowers:test-driven-development | ✓ (failing tests first in each task's brief) |
| (transitive) superpowers:requesting-code-review  | ✓ (task reviews and final review) |
| superpowers:finishing-a-development-branch       | ✓ (lifecycle step 9, after archive) |

### Deliberately Skipped Skills

None.

## 5. Surprises

- The form PDFs (`src/forms/…`) and the PCDC logo were page-relative too, not only `public-config.json`. Moving the app one folder down would have broken all three silently. The logo was the one Hailey caught in review.
- The invitation link the Edge Function builds comes out slashless (`/signin`), so on Pages it takes a 301 before the redirect page runs. Local and CI invitations go straight to the app, so this path can only be seen on govitally.org.
- A page whose script redirects at once can interrupt Playwright's own `goto`. That is why `waitUntil: "commit"` was needed.

## 6. Promote candidates → long-term learning

- [ ] 🟡 **When a page moves to a subfolder, search for every relative URL it fetches or shows, not only the ones the brief names** → **Promote to memory** (type: feedback; extends [[derive-lists-by-searching-code]])
  > **Why**: config, form PDFs and logo were all page-relative; the logo was found only in review.
  > **How to apply**: any change that moves an HTML page; grep `fetch(`, `src=`, `href=` and `new URL(` with relative paths before writing the plan.

- [ ] 📌 **Playwright `goto` to a page that redirects at once by script needs `waitUntil: "commit"`** → **One-off** (recorded in `tests/auth-browser.mjs`)
  > **Why**: it is specific to redirect pages; the comment beside the step carries it.

- [ ] 📌 **Docs briefs name wording changes, not only moved paths** → **One-off**
  > **Why**: the four stale `./public-config.json` mentions came from a brief that only said where the page lives. Already covered by reviewing docs tasks.
