## 1. Site files resolve against the site root

- [x] 1.1 Add `src/site-root.mjs` with a function that resolves a site path against `new URL("../", import.meta.url)`; an absolute URL passes through unchanged (design D3)
- [x] 1.2 Unit tests in `tests/site-root.test.mjs`: `"public-config.json"` and `"src/forms/f13614c-2025.pdf"` resolve to the repository root's files; an `https://` font URL is unchanged
- [x] 1.3 In `src/app.mjs`, fetch `public-config.json` and every `fetchBytes` URL through the helper; `FORM_FILES`, `FORM_14446_FILES` and `EXIT_FORM_FILE` stay as they are. A source-pinned assertion in `tests/shell.test.mjs` that no `fetch("./…")` is left in `src/app.mjs`
- [x] 1.4 In `src/views.mjs`, the PCDC logo (`:107` client bar, `:371` sidebar brand) takes its `src` from `siteUrl("src/pcdc-logo.png")`; no `<base>` element (design D3). Update the two logo assertions in `tests/shell.test.mjs` (`:49`, `:167`) to match the URL's ending, and assert no `src="src/` is left in `src/views.mjs`

## 2. The app at /app/

- [x] 2.1 `git mv index.html app/index.html`; its `./src/…` references become `../src/…` (design D2)
- [x] 2.2 `tests/shell.test.mjs` reads `app/index.html` for the title and `lang`
- [x] 2.3 `app/index.html` carries `<meta name="robots" content="noindex">`; a unit test pins it, and pins that the root `index.html` has no `noindex` (design D10)

## 3. The landing page at the root

- [x] 3.1 `git mv` `about/index.html` to the root `index.html`, and `about/landing.css`, `about/landing.mjs`, `about/text.mjs`, `about/img/` to `landing/`; remove `about/` (design D1)
- [x] 3.2 In the root `index.html`: `./landing.css` → `./landing/landing.css`, `./landing.mjs` → `./landing/landing.mjs`, `img/…` → `landing/img/…`; the three Sign in links (`href="/"`) → `/signin/`. `landing/landing.mjs`'s `../src/language.mjs` import stays (same depth)
- [x] 3.3 Point `tools/build-landing-text.mjs` (`TEXT_FILE`, its comments and messages), `tests/landing-page.test.mjs` and `package.json`'s `build:landing-text` at `landing/` and the root `index.html` (design D6)
- [x] 3.4 Landing-page unit tests: the three Sign in links go to `/signin/`; no link points at `/` or `/app/`; the page and `landing/landing.mjs` load no Supabase module and read no Supabase storage key
- [x] 3.5 The FAQ line on federal + PA/NJ/DE state + Philadelphia-only city tax: keep it if Hailey has PCDC's confirmation, otherwise remove it and its text entry, and run `npm run build:landing-text`

## 4. The /signin/ redirect

- [x] 4.1 Add `signin/index.html`: `<meta name="robots" content="noindex">`, `location.replace("../app/" + location.search + location.hash)` and a plain link to `../app/` reading "Continue to sign in · 继续登录 · 繼續登錄" for browsers that do not run it (design D4, D10)
- [x] 4.2 Unit test that the page replaces (not assigns) the location, keeps `location.search` and `location.hash`, says `noindex`, and has the fallback link with that text

## 5. The local server

- [x] 5.1 `server.mjs`: the allowlist of design D7 (landing page at `/` and `/index.html`, the `landing/` files, `.webp` as `image/webp`, `/app/` and `/app/index.html`, `/signin/` and `/signin/index.html`; `src/`, forms and config unchanged), still on the raw path; `/app` and `/signin` answer `301` to the slash form with the query kept. Update the allowlist comment
- [x] 5.2 `tests/server.test.mjs`: the three pages and the landing files are served with their types; `/about/`, `/landing/`, the `..` and percent-escape forms under `/landing/` and `/app/`, `/server.mjs`, `/tools/…` and `/.env.local` are `404`; the two `301`s keep the query; `405` and HEAD on the new pages; the existing tests that use `/index.html` still hold (it is now the landing page)

## 6. Browser and sign-in tests start at /app/

- [x] 6.1 The seven `page.goto(appOrigin)` calls go to `${appOrigin}/app/`: `tests/support/browser-fixture.mjs` (1), `tests/browser.mjs` (4), `tests/auth-browser.mjs` (2). `appOrigin` stays the origin for the CORS route and the forms fetch (design D8)
- [x] 6.2 Search `tests/` for any other place that opens the root as the app, and change it the same way
- [x] 6.3 The site-response guard (design D11): the fixture records every response from `appOrigin` with status ≥ 400 on every page and context the suites open (including the contexts `tests/browser.mjs` creates itself); a test can declare a URL it fails on purpose (the faked form-PDF 500); `tests/browser.mjs` and `tests/auth-browser.mjs` each end with a top-level test that fails listing the URLs if any was recorded
- [x] 6.4 A story step at `/app/` checks that the sidebar logo and the client bar logo loaded (`naturalWidth > 0`)

## 7. Docs

- [x] 7.1 README: the landing page at govitally.org's root (not `/about/`), the app at `/app/`, sign-in links at `/signin/`; local `http://127.0.0.1:4173` opens the landing page and `/app/` the app
- [x] 7.2 `docs/setup.md`: local "Open …" lines point at `/app/`; hosted Auth Site URL `https://govitally.org/app/` and Redirect URLs; `VITALLY_SITE_URL` `https://govitally.org/signin/`; §7 Hosting describes the three pages; old invitations and bookmarks reach the landing page and need one more Sign in
- [x] 7.3 `docs/developer/` (`README.md` file map and diagram, `architecture.md`, `backend.md` allowlist and static files, `frontend.md`) and the other docs that mention govitally.org or the root page (`docs/roadmap.md`, `docs/design/README.md`): update where the page now lives; leave `docs/superpowers/` untouched
- [x] 7.4 `server.mjs`'s start-up line names the landing page and `/app/`

## 8. Checks

- [x] 8.1 `npm test` (including the landing, site-root, shell and server tests), `npm run build:hant -- --check` and `npx openspec validate --all` pass locally
- [x] 8.2 Push the branch and run CI on it: `checks`, `sign-in` and both `story` legs pass; link the run in `verify.md` and the PR, and review the story's screenshots from its artifacts (no local Docker: the CI run stands in for the local sign-in and story runs)

## 9. After the PR opens

- [x] 9.1 Close draft PR #310 with a comment pointing at this change's PR (#311)

## 10. Merge day (manual, after the PR is merged by a teammate)

- [ ] 10.1 Supabase → Authentication → URL Configuration: Site URL `https://govitally.org/app/`, Redirect URLs to match (Hailey)
- [ ] 10.2 Edge Function secret `VITALLY_SITE_URL` → `https://govitally.org/signin/` (Hailey)
- [ ] 10.3 When Pages has deployed, on govitally.org: `/` in English, 简体 and 繁體 with Sign in to `/signin/`; `/signin/?x=1#y` lands on `/app/?x=1#y`; `/app/` shows the sign-in form (config read) and the PCDC logo; sign in with a test account and open a page
- [ ] 10.4 Send one invitation to a test address and follow its link through `/signin/` to `/app/`. Local and CI invitations do not pass through `/signin/`, so this is the only check of that path (design, Risks)
