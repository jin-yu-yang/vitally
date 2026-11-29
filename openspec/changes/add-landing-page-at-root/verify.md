# Verification Report

**Change**: `add-landing-page-at-root`
**Verified at**: `2026-11-29`
**Verifier**: Claude (Opus 5.5), after apply by subagent-driven development

The `openspec-verify-change` skill is not installed, so the numbered checks were run directly (CLAUDE.md, lifecycle step 6).

PRECHECK: 23 commits on the branch since `origin/main` (merge base `1e74a68`); 26 boxes ticked in `tasks.md`. Both positive.

---

## 1. Structural Validation (`openspec validate --all --json`)

- [x] Every item `"valid": true`

```text
totals: 27 items, 27 passed, 0 failed
change: add-landing-page-at-root ✓
spec: 26 canonical specs ✓
```

| Item | Type | Issues |
|---|---|---|
| — | — | — |

---

## 2. Task Completion (`tasks.md`)

- [ ] Every box ticked: 26 of 31. Tasks 1–8 are all done; the five open boxes come after the PR or after the merge.

| Task | Why it is open | Blocks archive? |
|---|---|---|
| 9.1 Close draft PR #310 | Needs this change's PR, which is opened last (lifecycle step 9) | No |
| 10.1 Supabase Site URL `https://govitally.org/app/` and Redirect URLs | Manual, merge day (Hailey) | No |
| 10.2 `VITALLY_SITE_URL` → `https://govitally.org/signin/` | Manual, merge day (Hailey) | No |
| 10.3 Click through `/`, `/signin/?x=1#y` and `/app/` on govitally.org | Needs the merged site on Pages | No |
| 10.4 Follow a fresh invitation through `/signin/` to `/app/` | Needs the hosted settings of 10.1–10.2; local and CI invitations do not pass through `/signin/` | No |

---

## 3. Delta Spec Sync State

| Capability | Sync state | Note |
|---|---|---|
| `landing-page` | ✗ Needs sync | New capability; `openspec/specs/landing-page/` does not exist yet. Archive creates it. |
| `sign-in` | ✗ Needs sync | Two ADDED requirements, not yet in `openspec/specs/sign-in/spec.md`. Archive merges them. |

Expected before archive: CLAUDE.md step 8 merges `main` and then archives; `/opsx:sync` is not used.

---

## 4. Design / Specs Coherence Spot Check

| Sample | design | specs | Gap |
|---|---|---|---|
| Root is the landing page, reads no session | D1, D5 | landing-page: "The site's root is the landing page, for everyone" (signed-in scenario) | None |
| `/signin/` redirect keeps query and hash, fallback link | D4, D10 | sign-in: "Sign-in starts at /signin/…" (query/hash and no-script scenarios) | None |
| Site files resolve against the site root (config, forms, logo), no `<base>` | D3 | sign-in: "The app at /app/ finds its files at the site's root" (config, forms, logo scenarios) | None |
| Server allowlist on the raw path, 301 for the slashless forms | D7 | landing-page: "The local server serves …, and nothing else" (four scenarios) | None |
| robots `noindex` on `/app/` and `/signin/` only | D10 | landing-page: "Search engines index the landing page, …" | None |
| Guard against missing site files | D11 | sign-in: "Nothing the app asks the site for is missing" | None |

**Drift warnings** (non-blocking): none.

---

## 5. Implementation Signal

- [x] No unstaged or untracked files in the worktree (`git status --short` is empty; `.superpowers/` is ignored)
- [x] Every commit is pushed (`add-landing-page-at-root` is level with `origin/add-landing-page-at-root`)

**Commit range**: `7308142..906dbf6` (includes #310's commits, which this change keeps).

**Checks run:**

- Local: `npm test` passes 2658 tests (2642 on `main`, 16 added, none removed); `npm run build:hant -- --check` passes; `npx openspec validate --all` passes.
- CI: [run 46210223319](https://github.com/jin-yu-yang/vitally/actions/runs/46210223319) on `3f6f597` (the last code commit; `906dbf6` only ticks `tasks.md`). `checks`, `database`, `sign-in`, `story (firefox-client)` and `story (chrome-client)` all passed. It stands in for the local sign-in and story runs (no local Docker).
- An earlier run, [46209042884](https://github.com/jin-yu-yang/vitally/actions/runs/46209042884) on `aa4be75`, failed in `sign-in` before any test ran: Docker on the runner could not set up container networking for the database. It was not re-run; the run above, on later code, is green on every job.
- Story screenshots from run 46210223319's artifacts were reviewed for both legs: the PCDC logo loads in the staff sidebar and the client bar, and the site-response guard recorded nothing.
- `database` ran but this change touches no migration or SQL.

---

## 6. Front-Door Routing Leak Detector (warning, non-blocking)

```bash
ls docs/superpowers/specs/*.md   # 8 files
```

- [x] The 8 files are historical (parts 1–4d) and predate this change; this branch changes nothing under `docs/superpowers/` (`git diff origin/main...HEAD -- docs/superpowers` is empty).

| File | Captured in the change? | Action |
|---|---|---|
| — | — | — |

---

## 7. Deferred Manual Dogfood vs Automated Test Equivalence

`plan.md` has no `[~]` rows. The merge-day checks (tasks 10.3, 10.4) are listed in §2. Their automated counterparts:

| Merge-day check | Automated counterpart | Coverage | Real gap? |
|---|---|---|---|
| 10.3 `/` in three languages, Sign in to `/signin/` | `tests/landing-page.test.mjs` (links, languages, no session read); `build:landing-text` check | Page markup and text; not GitHub Pages serving | No: only Pages itself is untested |
| 10.3 `/signin/?x=1#y` lands on `/app/?x=1#y` | `tests/landing-page.test.mjs` (`/signin/` vm test); `tests/auth-browser.mjs` `/signin/?from=invite#top` step | Redirect, query, hash, Back | No |
| 10.3 `/app/` reads config, shows the logo, sign-in works | `tests/browser.mjs` logo step and guard; `tests/auth-browser.mjs` sign-in at `/app/` | Full app at `/app/` on the local server | No |
| 10.4 A hosted invitation through `/signin/` | None. Local and CI invitations go straight to the app (design, Risks), and Pages' 301 for `/signin` is not in CI | Not covered | Yes: accepted in design; checked by hand on merge day (task 10.4) |

---

## Overall Decision

- [ ] ✅ PASS
- [x] ⚠️ PASS WITH WARNINGS — the hosted invitation path through `/signin/` can only be checked on govitally.org on merge day (task 10.4); tasks 9.1 and 10.x stay open by design.
- [ ] ❌ FAIL

**Next**: retrospective, then merge `main`, archive, and open the PR.
