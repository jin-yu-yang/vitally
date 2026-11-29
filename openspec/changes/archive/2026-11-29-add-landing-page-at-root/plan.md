# Landing page at the root — Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** govitally.org's root opens the landing page, the app moves to `/app/`, and `/signin/` redirects to the app (#218).

**Architecture:**
- Three static pages: root `index.html` (landing, files under `landing/`), `app/index.html` (the app, unchanged once open), `signin/index.html` (a `location.replace` redirect). GitHub Pages turns folders into paths; nothing is built.
- The app stops resolving its own files against the page: a new `src/site-root.mjs` resolves site paths against the folder above `src/`, used for `public-config.json`, the form PDFs and the PCDC logo. No `<base>` element (the `#main` skip link would resolve to the landing page).
- `server.mjs` keeps its raw-path allowlist, widened to exactly the new pages and files, plus `301`s for `/app` and `/signin`.

**Tech Stack:** plain ES modules and static HTML; `node --test`; Playwright suites (`tests/browser.mjs`, `tests/auth-browser.mjs`) in CI.

**Spec:** this change folder: `design.md` (D1–D9), `specs/landing-page/spec.md`, `specs/sign-in/spec.md`, `tasks.md`.

## Global Constraints

- Pages: `/` landing, `/app/` app, `/signin/` redirect. `about/` is deleted, with no redirect.
- Sign in links on the landing page: exactly `href="/signin/"`.
- The redirect: `location.replace("../app/" + location.search + location.hash)`, plus a plain `<a href="../app/">Continue to sign in · 继续登录 · 繼續登錄</a>` fallback.
- `<meta name="robots" content="noindex">` on `app/index.html` and `signin/index.html`, never on the root `index.html`.
- Hosted values (docs and merge day only, never in code): Auth Site URL `https://govitally.org/app/`; `VITALLY_SITE_URL` `https://govitally.org/signin/`. Local and CI stacks keep `http://127.0.0.1:4173`.
- `.webp` is served as `image/webp`.
- Keep: `FORM_FILES`, `FORM_14446_FILES`, `EXIT_FORM_FILE` values; the Edge Function code; `src/client-text.mjs`; the landing page's wording (except task 3.5's FAQ line); the "fictional data" sentence.
- Use `git mv` for moved files so history follows.
- Fictional data only. Never touch `src/pcdc-logo.png`. Do not write under `docs/superpowers/`.
- No Docker or local Supabase stack on this machine. Browser, sign-in and database suites run in CI only. Every command gets a timeout; never run a foreground server; bounded CI waits; report BLOCKED when an approval is needed.
- Plan-test regexes: prefer regex literals; a `new RegExp` string needs doubled backslashes.

## Review Focus

1. **A page-relative URL left in the app** breaks only under `/app/` (config, three form PDFs, the logo). Task 1 pins that `src/app.mjs` has no `fetch("./…")`, that `fetchBytes` goes through the helper and that `src/views.mjs` has no `src="src/`; Task 5's site-response guard fails any 404 from the site during the suites, and its story step checks the logo loaded.
2. **Traversal through the new prefixes** (`/landing/../server.mjs`, `/app/../server.mjs`, `/landing/img/..%2f..%2fserver.mjs`, `/signin/../package.json`) must be `404`. Pinned in Task 4.
3. **The redirect losing the hash or query**, or using `assign`/`href` (Back would return to `/signin/`). Pinned in Task 3.
4. **The landing page touching the session** (a Supabase import, a `sb-` storage key, a redirect). Pinned in Task 2.
5. **`/app` without a slash** would load the app with `../src/…` outside the site. Pinned in Task 4 (`301` with the query kept).

---

### Task 1: Site files resolve against the site root; the app moves to /app/

**Files:**
- Create: `src/site-root.mjs`, `tests/site-root.test.mjs`
- Move: `index.html` → `app/index.html` (`git mv`)
- Modify: `app/index.html` (`./src/styles.css` → `../src/styles.css`, `./src/app.mjs` → `../src/app.mjs`, add the robots `noindex` meta), `src/app.mjs` (`readConfig` around line 92 and its comment; `fetchBytes` around line 1754), `src/views.mjs` (the logo at `:107` and `:371`), `tests/shell.test.mjs` (`:49`, `:167`, `:993-998`)

**Interfaces:**
- Produces: `siteUrl(path: string) => string` from `src/site-root.mjs`: `new URL(path, new URL("../", import.meta.url)).href`. An absolute URL returns unchanged (that falls out of `new URL`).

- [ ] **Step 1: Write the failing tests** in `tests/site-root.test.mjs`:
  - `siteUrl("public-config.json")` equals `new URL("../public-config.json", import.meta.url).href` (the test file sits in `tests/`, a sibling of `src/`);
  - `siteUrl("src/forms/f13614c-2025.pdf")` equals `new URL("../src/forms/f13614c-2025.pdf", import.meta.url).href`, and the file exists (`existsSync(fileURLToPath(...))`);
  - `siteUrl("https://cdn.jsdelivr.net/npm/x.ttf")` is unchanged.

  In `tests/shell.test.mjs`, add (reading `src/app.mjs` source as the file's other source-pinned tests do):
  - `assert.doesNotMatch(appSource, /fetch\(\s*["']\.\//)`;
  - `assert.match(appSource, /fetch\(siteUrl\("public-config\.json"\)/)`;
  - `assert.match(appSource, /fetch\(siteUrl\(url\)\)/)`.

  Change the `index.html` title test to read `../app/index.html`, rename it `app/index.html keeps lang="en" …`, and assert it matches `/<meta name="robots" content="noindex">/`.

  Logo: change the assertions at `:49` and `:167` to `/<img src="[^"]*\/src\/pcdc-logo\.png" alt="PCDC"/` and add `assert.ok(html.includes(`src="${siteUrl("src/pcdc-logo.png")}"`))` in one of them. Add a source-pinned `assert.doesNotMatch(viewsSource, /src="src\//)` for `src/views.mjs`.
- [ ] **Step 2: Run** `timeout 120 node --test tests/site-root.test.mjs tests/shell.test.mjs`. Expected: FAIL (no module; no `app/index.html`; the `./public-config.json` fetch).
- [ ] **Step 3: Implement** `src/site-root.mjs`. `git mv index.html app/index.html` and fix its two `src` references. Add the robots meta to `app/index.html`. In `src/views.mjs`, import `siteUrl` and build the logo's `src` from one module constant `siteUrl("src/pcdc-logo.png")` (escaped with `esc`). In `src/app.mjs`, import `siteUrl`, use it in `readConfig` and `fetchBytes`; rewrite the comment above `readConfig` to say the path is resolved against the site root so it works from `/app/` and under a sub-path.
- [ ] **Step 4: Run** `timeout 300 npm test`. Expected: PASS. `tests/server.test.mjs`'s `/` and `/index.html` cases may now fail because the root page is gone; if so, note it and leave them for Task 4. No other failure is acceptable.
- [ ] **Step 5: Commit** `git commit -m "App at /app/; site files resolve against the site root (#218)"`.

### Task 2: The landing page at the root

**Files:**
- Move (`git mv`): `about/index.html` → `index.html`; `about/landing.css`, `about/landing.mjs`, `about/text.mjs`, `about/img/` → `landing/`
- Modify: `index.html`, `tools/build-landing-text.mjs`, `tests/landing-page.test.mjs`, `package.json` (only if `build:landing-text` names `about/`), `landing/text.mjs` (regenerated header)

**Interfaces:**
- Consumes: nothing from Task 1.
- Produces: `landing/` paths that Task 4's allowlist serves: `landing.css`, `landing.mjs`, `text.mjs`, `img/<name>.webp`.

- [ ] **Step 1: Move the files** with `git mv`, then point `tests/landing-page.test.mjs` at `../index.html`, `../landing/landing.mjs`, `../landing/text.mjs` and update its messages. Change the test `Sign in opens the app on the same site` to: exactly three Sign in links, each `href` equal to `"/signin/"`. Add:
  - `no link on the landing page points at the app's page`: no `href="/"`, `href="/app/"` or `href="./app/"` in `index.html`;
  - `the landing page reads no session`: neither `index.html` nor `landing/landing.mjs` matches `/supabase/i`, `/\bsb-/`, `/location\.(replace|assign)|location\.href\s*=/`;
  - `the page loads its own files from landing/`: `index.html` matches `/href="\.\/landing\/landing\.css"/` and `/src="\.\/landing\/landing\.mjs"/`; every `src="…\.webp"` starts with `landing/img/`.
- [ ] **Step 2: Run** `timeout 120 node --test tests/landing-page.test.mjs`. Expected: FAIL (old paths in the page; Sign in is `/`).
- [ ] **Step 3: Implement.** In `index.html`, fix the stylesheet, script and image paths and set the three Sign in links to `/signin/`. In `tools/build-landing-text.mjs`, `TEXT_FILE` → `../landing/text.mjs`; the header comment, the generated file's header ("Edit the English in index.html …") and the `--check` message name `landing/text.mjs`. Run `timeout 60 npm run build:landing-text`. `landing/landing.mjs`'s `../src/language.mjs` import stays.
- [ ] **Step 4: FAQ line (task 3.5).** Ask the controller whether Hailey has PCDC's confirmation of the federal + PA/NJ/DE state + Philadelphia-only city tax line. Unconfirmed or no answer: remove that `<details>` and its `landing/text.mjs` entry, then `npm run build:landing-text`.
- [ ] **Step 5: Run** `timeout 120 node --test tests/landing-page.test.mjs` and `timeout 60 npm run build:landing-text -- --check`. Expected: PASS, exit 0.
- [ ] **Step 6: Commit** `git commit -m "Landing page at the site root, files under landing/, Sign in to /signin/ (#218)"`.

### Task 3: The /signin/ redirect

**Files:**
- Create: `signin/index.html`
- Test: `tests/landing-page.test.mjs` (a new block for the redirect page)

**Interfaces:**
- Produces: `/signin/` for Task 4's allowlist and the docs.

- [ ] **Step 1: Write the failing test** `/signin/ replaces itself with /app/, keeping the query and hash`: read `../signin/index.html`; it has `<html lang="en">`, a `<title>` and `<meta name="robots" content="noindex">`; the fallback is exactly `<a href="../app/">Continue to sign in · 继续登录 · 繼續登錄</a>`; matches `/location\.replace\(\s*["']\.\.\/app\/["']\s*\+\s*location\.search\s*\+\s*location\.hash\s*\)/`; does not match `/location\.(assign|href)/`; has `<a href="../app/">`. Then run the inline script in a `node:vm` context with a fake `location` (`{ search: "?from=invite", hash: "#top", replace(url) { this.to = url; } }`) and assert `to === "../app/?from=invite#top"`.
- [ ] **Step 2: Run** `timeout 120 node --test tests/landing-page.test.mjs`. Expected: FAIL (no file).
- [ ] **Step 3: Implement** `signin/index.html`: charset, viewport, `<title>Sign in · ViTally</title>`, an inline `<script>` with the one `location.replace` line, and a body with the fallback link. No external files.

  In the same task, add to `tests/landing-page.test.mjs`: the root `index.html` does not match `/<meta name="robots"[^>]*noindex/`.
- [ ] **Step 4: Run** the same command. Expected: PASS.
- [ ] **Step 5: Commit** `git commit -m "/signin/ redirects to /app/, keeping the query and hash (#218)"`.

### Task 4: The local server's allowlist

**Files:**
- Modify: `server.mjs` (constants and `served` at lines 16-28 and 83-88; the `"/" ? PAGE` mapping at line 93; `TYPES`; the start-up line at 133), `tests/server.test.mjs`

**Interfaces:**
- Consumes: the pages from Tasks 1-3; `src/site-root.mjs` is covered by the existing `src/` rule.

- [ ] **Step 1: Write the failing tests** in `tests/server.test.mjs`:
  - In `the allowlisted browser files are served with their type`, add `/app/`, `/app/index.html`, `/signin/`, `/signin/index.html` (HTML), `/landing/landing.css` (CSS), `/landing/landing.mjs`, `/landing/text.mjs` (JavaScript), `/landing/img/work-board.webp` (`image/webp`). Assert `/` contains `/signin/` and `/app/` contains `../src/app.mjs`.
  - In `private files, tooling and traversal are all not found`, add `/about/`, `/about/index.html`, `/landing/`, `/landing/img/`, `/landing/../server.mjs`, `/landing/img/../../server.mjs`, `/landing/img/..%2f..%2fserver.mjs`, `/landing/%2e%2e/server.mjs`, `/landing/img/Work-Board.webp`, `/landing/img/x.png`, `/app/../server.mjs`, `/app/index.html/`, `/signin/../package.json`, `/tools/build-landing-text.mjs`.
  - New test `a missing trailing slash is redirected, keeping the query`: `/app` → `301`, `location: /app/`; `/signin?x=1` → `301`, `location: /signin/?x=1`; `POST /signin` → `405`; `/app/x` → `404`.
  - In `only GET and HEAD reach the allowlist`, add `/app/` and `/signin/`.
- [ ] **Step 2: Run** `timeout 120 node --test tests/server.test.mjs`. Expected: FAIL on the new paths.
- [ ] **Step 3: Implement.** Replace `PAGE` with a fixed map of exact raw paths to files (`/` and `/index.html` → `index.html`; `/app/` and `/app/index.html` → `app/index.html`; `/signin/` and `/signin/index.html` → `signin/index.html`; the three `/landing/` files), add `LANDING_IMAGE = /^\/landing\/img\/[a-z-]+\.webp$/`, add `".webp": "image/webp"` to `TYPES`, and a `SLASHLESS` set (`/app`, `/signin`) answered with `301` and `Location: <path>/<query>` (GET and HEAD; `405` otherwise). Keep the existing raw-path comment, extended to the new rules. Start-up line: `ViTally demo ready: http://127.0.0.1:${port} (landing page), /app/ (the app)`.
- [ ] **Step 4: Run** `timeout 300 npm test`. Expected: PASS, all files.
- [ ] **Step 5: Commit** `git commit -m "Server: serve the landing page, /app/, /signin/ and nothing else (#218)"`.

### Task 5: Browser and sign-in tests open /app/, and fail on any missing site file

**Files:**
- Modify: `tests/support/browser-fixture.mjs` (`newPage` around line 468-488, a new watcher), `tests/browser.mjs:287,295,1121,1404,2757,4526,5296,7078`, `tests/auth-browser.mjs:476,520`, and the suites' last top-level test

**Interfaces:**
- Produces, on the browser fixture: `fixture.watchSite(context)`: listens to `context.on("response")` and records `{ url, status }` when `new URL(url).origin === appOrigin` and `status >= 400`, unless the URL was declared; `fixture.expectSiteFailure(url: string)`: declares a URL a test fails on purpose; `fixture.siteFailures: Array<{ url, status }>`.

- [ ] **Step 1: Re-derive the list** with `grep -rn "goto(" tests/ | grep -i origin` (line numbers may have moved after merges), and check for any other way a test opens the root as the app (`reload` after a `goto` to the root, `new URL("/", origin)`).
- [ ] **Step 2: Change** each `goto(appOrigin)` / `goto(fixture.appOrigin)` to `` goto(`${…appOrigin}/app/`) ``. Do not change `appOrigin` itself: the CORS route (`createSendRoute`) and the forms fetch at `tests/browser.mjs:~7076` use it as an origin.
- [ ] **Step 3: The site-response guard.** Add `watchSite`, `expectSiteFailure` and `siteFailures` to the fixture (see Interfaces); `newPage` calls `watchSite(context)`; so does every context `tests/browser.mjs` creates itself (`:287`, `:1404`, `:5296`; re-derive with `grep -n "newContext" tests/`). The faked form-PDF 500 at `tests/browser.mjs:~7078` calls `fixture.expectSiteFailure(formUrl)` before routing. Add a last top-level test to `tests/browser.mjs` and to `tests/auth-browser.mjs`, `no response from the site failed`: `assert.deepEqual(fixture.siteFailures, [])` (the message lists each URL and status). Exempt nothing else; if the browser requests `/favicon.ico` or anything else on its own, report BLOCKED rather than exempting it.
- [ ] **Step 4: The logo step.** In the story, once a staff member is signed in at `/app/` and once a client is, assert `await page.locator(".sidebar-brand img").evaluate((img) => img.complete && img.naturalWidth > 0)` and the same for `.client-brand img`.
- [ ] **Step 5: Run** `timeout 300 npm test` and `node --check tests/browser.mjs tests/auth-browser.mjs tests/support/browser-fixture.mjs`. Expected: PASS. (The suites themselves run in CI, Task 7.) Before committing, check the guard by hand once: point the logo back at `"src/pcdc-logo.png"` and confirm the shell test fails, then restore it.
- [ ] **Step 6: Commit** `git commit -m "Browser and sign-in tests start at /app/ and fail on a missing site file (#218)"`.

### Task 6: Docs

**Files:**
- Modify: `README.md`, `docs/setup.md`, `docs/developer/README.md`, `docs/developer/architecture.md`, `docs/developer/backend.md`, `docs/developer/frontend.md`, and whichever of `docs/roadmap.md` and `docs/design/README.md` describe the root page (re-derive with `grep -rn "govitally.org\|127.0.0.1:4173\|index.html\|about/" README.md docs --include=*.md | grep -v docs/superpowers`)

- [ ] **Step 1: Update** each place where the page now lives (tasks.md 7.1-7.3):
  - README: govitally.org opens the landing page (no more `/about/`); the app is at `/app/`; sign-in links use `/signin/`; locally, `http://127.0.0.1:4173` is the landing page and `/app/` the app.
  - `docs/setup.md`: local "Open …" lines → `/app/`; hosted Auth Site URL `https://govitally.org/app/` and Redirect URLs; the `VITALLY_SITE_URL` table row → `https://govitally.org/signin/`; §7 describes the three pages; a note that invitations sent before the change and old bookmarks reach the landing page and need one more Sign in.
  - `docs/developer/`: the file map (`index.html` landing page, `landing/`, `app/index.html` loads `src/app.mjs`, `signin/index.html`), the diagram label, the backend allowlist sentence, the frontend intro, and `src/site-root.mjs`.
  - Mentions of `help@govitally.org` or the domain itself stay as they are.
- [ ] **Step 2: Run** `timeout 120 npx openspec validate --all`. Expected: pass.
- [ ] **Step 3: Commit** `git commit -m "Docs: the landing page at the root, the app at /app/, sign-in at /signin/ (#218)"`.

### Task 7: Checks

- [ ] **Step 1: Run** `timeout 300 npm test`, `timeout 120 npm run build:hant -- --check`, `timeout 60 npm run build:landing-text -- --check`, `timeout 120 npx openspec validate --all`. Expected: all pass.
- [ ] **Step 2: Push and run CI** on the branch (`gh workflow run ci.yml --ref add-landing-page-at-root`, or the PR's run), waiting at most 45 minutes. Expected: `checks`, `sign-in` and both `story` legs pass. Record the run link for `verify.md` and the PR, and look at the story's screenshots in the run's artifacts. Do not trim tests for time.

Tasks 9 and 10 in `tasks.md` (closing #310, the merge-day settings and click-through) are not part of apply: 9.1 is done when the PR opens (finish step), 10.x on merge day by Hailey.
