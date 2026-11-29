## ADDED Requirements

### Requirement: Sign-in starts at /signin/, and the app lives at /app/
The app SHALL be served at `/app/`: its sign-in form and every screen after sign-in SHALL live at that one address. `/signin/` SHALL be the address handed out for signing in (outside links, the landing page, and on the hosted site the invitation emails through `VITALLY_SITE_URL`). `/signin/` SHALL only redirect: it SHALL replace itself in the browser's history with `/app/`, keeping the query string and the hash unchanged, and SHALL show a plain link to `/app/`, reading "Continue to sign in · 继续登录 · 繼續登錄", for a browser that does not run the redirect.

#### Scenario: The redirect keeps the query and hash
- **WHEN** someone opens `/signin/?from=invite#top`
- **THEN** the browser shows `/app/?from=invite#top`, and Back does not return to `/signin/`

#### Scenario: No script
- **WHEN** a browser opens `/signin/` and does not run its script
- **THEN** the page shows a link to `/app/` reading "Continue to sign in · 继续登录 · 繼續登錄"

### Requirement: The app at /app/ finds its files at the site's root
The app SHALL find its public configuration, its form PDFs and the PCDC logo at the site's root (`/public-config.json`, `/src/forms/…`, `/src/pcdc-logo.png`), whatever the address of the page that loaded it. Nothing the app does once it has opened SHALL change.

#### Scenario: The app at /app/ reads its configuration
- **WHEN** `/app/` is opened on a configured site
- **THEN** the app reads `/public-config.json` and shows the sign-in form, not the "ViTally is not configured yet" screen

#### Scenario: Form downloads from /app/
- **WHEN** a staff member at `/app/` downloads a draft 13614-C, a draft 14446 or an Exit Form
- **THEN** the app fetches the blank form from `/src/forms/…` and the download opens as it does today

#### Scenario: The logo at /app/
- **WHEN** a client or a staff member is signed in at `/app/`
- **THEN** the PCDC logo in the client bar or the sidebar loads from `/src/pcdc-logo.png`

#### Scenario: Nothing the app asks the site for is missing
- **WHEN** the browser and sign-in suites run their pages at `/app/`
- **THEN** no response from the site's own origin has a status of 400 or more, except one a test fakes on purpose
