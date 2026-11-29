# landing-page Specification

## Purpose
The public page at govitally.org's root. It explains ViTally to clients, volunteers and PCDC in English, 简体 and 繁體, for every visitor, signed in or not, and reads no session. Its Sign in links go to `/signin/`; the app itself lives at `/app/`. This spec also covers the generated 繁體 text, the local server's list of the pages and files it serves, and which pages search engines may index.

## Requirements

### Requirement: The site's root is the landing page, for everyone
`/` (govitally.org, and the local server's root) SHALL show the landing page, not the app. It SHALL show the same page to a visitor who is signed in and to one who is not: the landing page SHALL NOT read the Supabase session, load the Supabase client, or redirect anywhere on its own. Its files SHALL live under `landing/`. `/about/` SHALL NOT exist.

#### Scenario: A signed-out visitor
- **WHEN** someone with no ViTally session opens `/`
- **THEN** they see the landing page, with its Sign in links

#### Scenario: A signed-in visitor
- **WHEN** someone signed in to ViTally in this browser opens `/`
- **THEN** they see the same landing page, it does not move them to the app, and it reads no Supabase storage key

#### Scenario: The old draft address
- **WHEN** someone opens `/about/`
- **THEN** nothing is served there

### Requirement: Every Sign in on the landing page goes to /signin/
Each Sign in link on the landing page (header, hero, closing section) SHALL link to `/signin/`, and no link on the page SHALL point at the app's page directly.

#### Scenario: Pressing Sign in
- **WHEN** a visitor presses any Sign in on the landing page
- **THEN** the browser goes to `/signin/`, and from there to `/app/`

### Requirement: The landing page speaks English, 简体 and 繁體, with the app's language choice
The landing page SHALL offer English, 简体 and 繁體. It SHALL read and write the same stored language choice as the app (`src/language.mjs`), so a language picked on either is the one the other opens in. Every string the page translates SHALL have a 简体 and a 繁體 entry in `landing/text.mjs`, and no unused entry SHALL be kept.

#### Scenario: Choosing 简体
- **WHEN** a visitor picks 简体 on the landing page and then presses Sign in
- **THEN** the landing page is in 简体, and the app opens in 简体

### Requirement: The landing page's 繁體 is generated from its 简体
The 繁體 in `landing/text.mjs` SHALL be generated from the 简体 by `npm run build:landing-text` (OpenCC cn→tw plus `tools/hant-overrides.mjs`), and a unit test SHALL fail when the committed 繁體 differs from what the build would write.

#### Scenario: 繁體 out of date
- **WHEN** a 简体 entry in `landing/text.mjs` changes and `npm run build:landing-text` is not run
- **THEN** `npm test` fails and names the file to rebuild

### Requirement: The local server serves the landing page, the app, the redirect and their files, and nothing else
`server.mjs` SHALL match each request against its allowlist by the raw request path, before resolving any dot segment or percent escape, ignoring only the query. It SHALL serve, for GET and HEAD:
- `/` and `/index.html`: the landing page;
- `/landing/landing.css`, `/landing/landing.mjs`, `/landing/text.mjs`, and `/landing/img/<name>.webp` where the name is lowercase letters and hyphens, as `image/webp`;
- `/app/` and `/app/index.html`: the app;
- `/signin/` and `/signin/index.html`: the redirect page;
- the `src/` modules, styles, images, vendor bundles and form PDFs it serves today;
- `/public-config.json`.

`/app` and `/signin` SHALL answer `301` to `/app/` and `/signin/`, with the query kept. Any other path SHALL answer `404` without saying what exists, and any other method on a served path SHALL answer `405` with `Allow: GET, HEAD`.

#### Scenario: The three pages
- **WHEN** `/`, `/app/` and `/signin/` are requested
- **THEN** each answers `200` as HTML: the landing page, the app and the redirect page

#### Scenario: The landing page's files
- **WHEN** `/landing/landing.mjs` and `/landing/img/work-board.webp` are requested
- **THEN** they answer `200` as JavaScript and `image/webp`

#### Scenario: Paths that are not on the list
- **WHEN** `/about/`, `/landing/`, `/landing/../server.mjs`, `/landing/img/../../server.mjs`, `/app/../server.mjs`, `/server.mjs`, `/tools/build-landing-text.mjs` or `/.env.local` is requested
- **THEN** each answers `404`

#### Scenario: No trailing slash
- **WHEN** `/signin?x=1` is requested
- **THEN** the answer is `301` to `/signin/?x=1`

### Requirement: Search engines index the landing page, not the app or the redirect
`app/index.html` and `signin/index.html` SHALL each carry `<meta name="robots" content="noindex">`. The landing page SHALL NOT carry a `noindex`.

#### Scenario: The three pages' robots tags
- **WHEN** the three pages are read
- **THEN** `/app/` and `/signin/` say `noindex`, and `/` has no robots `noindex`
