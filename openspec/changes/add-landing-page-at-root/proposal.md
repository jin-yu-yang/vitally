## Why

The landing page from #310 explains ViTally to clients, volunteers and PCDC, but it sits at `/about/`, and the people it is for search for or type govitally.org, which opens the app's sign-in form. The root should introduce ViTally, the way sites such as workitjobs.ai keep the introduction at the root and sign-in under the same domain. Moving the app to `/app/` and handing out `/signin/` gives the app a stable address after sign-in, and leaves room for `/signup/` later.

## What Changes

**govitally.org's root**
- From: `/` opens the app (its sign-in form for anyone signed out); the landing page is at `/about/`.
- To: `/` opens the landing page in English, 简体 and 繁體, for everyone, signed in or not. It reads no Supabase session. Its three Sign in links go to `/signin/`. Its files live under `landing/`; `about/` is removed with no redirect (it was never live).
- Reason: the root is what searchers and typers see.
- Impact: anyone with a govitally.org bookmark, or an invitation sent before the change, lands on the landing page and presses Sign in once more.

**The app's address**
- From: the app is `/index.html` at the root.
- To: the app is `app/index.html`, at `/app/`; its sign-in, work board and case pages all live there. Nothing the app does once it has opened changes. It reads `/public-config.json` from its new place.
- Impact: hosted Auth's Site URL and Redirect URLs move to `https://govitally.org/app/` on merge day.

**`/signin/`**
- New: a page that only redirects with `location.replace` to `/app/`, keeping the query and hash, with a plain link as a fallback. Outside links and invitation emails use it: the hosted `VITALLY_SITE_URL` becomes `https://govitally.org/signin/` (no function code changes).

**The local server**
- From: serves `/index.html` (also for `/`), `src/` assets, the forms and `/public-config.json`.
- To: serves the landing page and its `landing/` files at `/`, the app at `/app/`, the redirect at `/signin/`, the same `src/` assets and forms, and `/public-config.json`; nothing else. Still matched against the raw path. `/app` and `/signin` redirect to their slash forms, as GitHub Pages does.

**Not changed:** public sign-up, the app's behaviour once open, an "Open ViTally" button, Google Search Console, a link back to the landing page from the app's sign-in screen, and the landing page's "fictional data" sentence (changed when the pilot starts). GitHub Pages settings stay as they are.

## Capabilities

### New Capabilities
- `landing-page`: the landing page at the site root (languages, Sign in to `/signin/`, no session read) and the paths the site serves.

### Modified Capabilities
- `sign-in`: adds the entry addresses: `/signin/` redirects to the app at `/app/`, keeping the query and hash.

## Impact

- New and moved files: root `index.html` (landing page), `landing/` (from `about/`), `app/index.html` (from root `index.html`), `signin/index.html`.
- `src/app.mjs`: the config fetch path.
- `server.mjs` and `tests/server.test.mjs`: the allowlist, `.webp`, the two slash redirects.
- `tools/build-landing-text.mjs`, `tests/landing-page.test.mjs`, `package.json`'s `build:landing-text`: new paths.
- `tests/shell.test.mjs`: reads `app/index.html`.
- Browser and sign-in tests start at `/app/`: `tests/support/browser-fixture.mjs`, `tests/browser.mjs`, `tests/auth-browser.mjs`.
- Docs: README, `docs/setup.md` (Auth URLs, `VITALLY_SITE_URL`, hosting), the other docs that mention govitally.org; the extra Sign in click for old links.
- Hosted, on merge day (manual): Supabase Auth URL Configuration and the `VITALLY_SITE_URL` secret.
- No migration, no RPC, no catalogue or app client-text change.
