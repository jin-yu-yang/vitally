# Back end and operations

ViTally has no application server. Supabase provides authentication, the HTTP API, live updates
and the database, and the business logic lives in the database ([database guide](database.md)).
This page covers everything else on the server side: the small local web server, configuration,
Auth and email, the privileged tooling, environments, and what to add when the system needs a
real service.

Step-by-step setup is in [`docs/setup.md`](../setup.md); this page explains how the parts work.

## What runs where

| Piece | Runs on | Talks to | Holds secrets? |
| --- | --- | --- | --- |
| Static files (`index.html`, `app/`, `signin/`, `landing/`, `src/`) | Browser, from `server.mjs` or any static host | Supabase, with the publishable key | No |
| `server.mjs` | Developer machine, `127.0.0.1:4173` | Nothing; serves files and one JSON document | Reads `.env.local`, publishes only public values |
| Supabase (Auth, PostgREST, Realtime, PostgreSQL) | Local Docker stack, or a hosted project | Browsers, and SMTP for sign-in email | Yes: service keys, database password, SMTP credentials |
| `tools/admin/*` | Operator's machine | The database and Auth admin API directly | Uses `.env.test` or `.env.admin` |
| Test suites | Developer machine | The local stack only | Uses `.env.test` |

## The local server

[`server.mjs`](../../server.mjs) exists so a developer can run the app with `npm start`. It is not
needed in production: any static host that serves the files plus a `public-config.json` does the
same job.

- **Allowlist, not a file server.** It serves exactly `/` (the landing page), `/app/` and `/signin/` (each also with
  `index.html`), the landing page's files under `/landing/`, `/src/<name>.mjs|css|svg|png`,
  `/src/vendor/<name>.mjs`, the PDF forms under `/src/forms/` by their exact names (`FORMS` in
  `server.mjs`; the list is in [HTTP headers on the static host](#operations-checklist-for-a-real-deployment)), and
  `/public-config.json`. A new form file is served only once it is added to that pattern. The check runs on the raw request path
  before any `..` or percent-escape is resolved, so path tricks cannot reach migrations, tools or
  `.env` files. Everything else is 404, except that `/app` and `/signin` get a 301 to the slash form.
- **`GET` and `HEAD` only**, with `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.
- **Port** 4173, or `PORT` from `.env.local`. It binds to `127.0.0.1` only.
- Tests: [`tests/server.test.mjs`](../../tests/server.test.mjs) covers traversal attempts, methods,
  and that no private value ever appears in a response.

### The public configuration contract

The browser fetches `public-config.json` from the site root (`siteUrl()`) at start-up. It is one of exactly three shapes:

```json
{"configured": false}
```

```json
{
  "configured": true,
  "supabaseUrl": "https://<project-ref>.supabase.co",
  "supabasePublishableKey": "<publishable key>",
  "authResendCooldownSeconds": 65
}
```

```json
{
  "configured": true,
  "supabaseUrl": "http://127.0.0.1:54321",
  "supabasePublishableKey": "<publishable key>",
  "authResendCooldownSeconds": 65,
  "demoTools": true
}
```

`server.mjs` builds it from `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` and
`AUTH_RESEND_COOLDOWN_SECONDS` in `.env.local`. A static host serves it as a plain committed file.
`server.mjs` adds `"demoTools": true` only when `VITALLY_DEMO_TOOLS` is `1` and `SUPABASE_URL` is a
loopback address (`127.0.0.1`, `localhost` or `[::1]`). If the flag is set but the URL is not on
this machine, the key is left out and the server prints a start-up warning that never includes
the URL. The browser shows the fill tools only when it receives the key and its own
`supabaseUrl` is also a loopback address. A committed `public-config.json` must never carry
`demoTools`; `tests/demo-tools-config.test.mjs` fails if any tracked `public-config*.json` does.
The publishable key is designed to be public; row-level security protects the data. **The
service-role (secret) key must never appear in this file, in `src/`, or in the repository.**

## Configuration files

| File | Committed? | Used by | Contains |
| --- | --- | --- | --- |
| `.env.example` | Yes | Template | Variable names for `.env.local` |
| `.env.local` | No | `npm start` | Public browser config (URL, publishable key, cooldown, optional port) |
| `.env.test.example` | Yes | Template | Variable names for `.env.test` |
| `.env.test` | No | Tests, `migrate`, `roster --target test` | Local stack URL, publishable and secret keys, database URL, instance id, manifest path |
| `.env.admin.example` | Yes | Template | Variable names for `.env.admin` |
| `.env.admin` | No | `migrate`/`roster --target classroom` | Classroom project URL, secret key, database URL, project ref, operator confirmation |
| `.vitally-targets.json` | No | Every privileged tool | Endpoint identity only (hosts, ports, container names, project refs); no keys |
| `.vitally-roster*.json` | No | `roster` | Approved email addresses and roles |
| `supabase/test-stack.config.example.toml` | Yes | Reference | The local stack's Supabase CLI settings |
| `.vitally-runs/` | No | Test fixtures | Records of what each test run created, for cleanup |

`.gitignore` excludes every `.env*` file except the `*.example` templates, and the targets,
roster and run files. Keep private files at mode `600`.

## Auth and email

Sign-in is Supabase Auth email one-time codes. The configuration that makes it safe:

| Setting | Value | Why |
| --- | --- | --- |
| Public sign-up | Off (`[auth] enable_signup = false`) | Only rostered accounts exist |
| Email provider | On (`[auth.email] enable_signup = true`) | The email method itself must stay enabled |
| Anonymous sign-ins | Off | No anonymous sessions |
| Browser call | `signInWithOtp({ shouldCreateUser: false })` | An unknown address creates nothing |
| Minimum resend interval | 60 s (`max_frequency = "60s"`) | The browser adds 5 s and shows a countdown |
| Email template | The **Magic Link** template contains `{{ .Token }}` | Existing users get that template; the app asks for the code, not a link |
| Rate limits | Supabase defaults | The local test stack raises `sign_in_sign_ups` to 1000 for automated tests only. Never copy that to a real project |

**Accounts are created only by the roster command** (below) or, since change
`add-account-invitations`, by an admin: **Create account** in the Roster drawer (a volunteer) and
**Invite a client** on the office screen. Both go through the `accounts` Edge Function, which
creates the confirmed, password-free Auth user and sends its own invitation email, which has no
code. The invitee opens the site and asks for a code on the sign-in screen. The sign-in form
shows the same message for any address, so it cannot reveal who has an account.

An invitation lasts seven days (Resend starts them again) and can be cancelled while it was never
completed, which rolls the volunteer back to no sign-in and makes the email editable again. A
client is active at first sign-in, or at their first read or action if they already held a session
when invited (`vitally_activate_client_account`). Expiry never cancels an invitation whose
membership is in use, and a cancellation that fails is skipped and logged instead of breaking the
read. A volunteer stays invited until they pass the **site check**:
they enter their name and the site's SIDN, which a site coordinator sets on **Season settings** (052; it stays in `vitally_private.site_numbers`); five
wrong numbers cancel the invitation. Until then they are not cleared and read no case data. The
RPCs are `vitally_cancel_invitation`, `vitally_expire_invitations`,
`vitally_complete_site_check` and `vitally_activate_client_account` (migration 047; design D10 to
D12 and D15 of the archived change).

Resend is refused with `RESEND_TOO_SOON` within 60 seconds of the account's last invitation, from
Create account, Invite or Resend (073, #230). A failed send counts too: the database records the
invitation before the email goes out. `vitally_private.account_check` makes the check in the
database, under the workspace lock, so of two resends at the same moment only one passes.

**Email delivery.** Two kinds of email exist, and they go different ways.

- **Sign-in codes** come from Supabase Auth. The local stack catches them in its local mailbox
  (Mailpit, `http://127.0.0.1:54324` with default ports). A hosted project needs custom SMTP
  (Gmail with an app password, or Resend with a verified domain).
- **Invitations** are sent by the `accounts` function itself (`sender.mjs`,
  `invitation-email.mjs`), with no code in them. `senderFromEnv` needs exactly one of
  `RESEND_API_KEY` (Resend's HTTP API, from `ViTally <help@govitally.org>`) or
  `VITALLY_MAIL_CATCHER_URL` (the local mail catcher's HTTP API), and always `VITALLY_SITE_URL`.
  Anything else fails the guard: `index.ts` answers `SERVER_ERROR` before anything is created and
  logs the variable names, never their values. Create account and Invite send
  `Idempotency-Key: <actionId>`; the Resend action sends none. A send times out after 10 s and never throws.
  Resend's `409 invalid_idempotent_request` counts as sent (the first request with that key
  already sent it). `409 concurrent_idempotent_requests`, any other error, a network error or a
  timeout counts as not sent. The answer stays `{ status: "invited", emailSent, accountRevision }`
  and the account stands either way. The failure log has the error name and HTTP status, never the
  address or a key. The expiry in the email is the function's clock plus seven days, shown in
  `America/New_York`; the database sets the real one.

The hosted secrets and the deploy order are in
[`docs/setup.md` section 6](../setup.md#invitation-emails-the-accounts-function). The local mail
path is in [Isolated local Supabase test stack](../setup.md#3-isolated-local-supabase-test-stack).

**Deployment prerequisite.** The hosted project needs custom SMTP (for sign-in codes) and the
`accounts` function deployed with `verify_jwt = false` and the secrets `RESEND_API_KEY` and
`VITALLY_SITE_URL`. Set the secrets first, then redeploy, never the reverse. If the invitation
email can't be sent, the account is recorded and the admin sees "Account created; the invitation
email wasn't sent. Use Resend later." Invitations and sign-in codes share Resend's free quota of
100 emails a day; the real season is tracked in #215.

## Privileged tooling

Everything in [`tools/admin/`](../../tools/admin/) uses the secret key or the database password,
so each tool must prove it is pointed at the intended target before doing anything.

| Module | Role |
| --- | --- |
| `target-common.mjs` | Shared guard helpers: read the manifest, validate an API/database endpoint pair |
| `test-target.mjs` | Approves the local test stack: loopback only, exact container names, labels and ports from the manifest |
| `classroom-target.mjs` | Approves the classroom project: HTTPS, the session pooler (or a verified direct connection) with `sslmode=verify-full`, a project ref the operator typed in by hand, and nothing that matches the test target |
| `database.mjs` | `openDatabase(target)`: guard first, then connect; maps database errors |
| `migrate.mjs` | Applies pending migrations with a SHA-256 ledger. `--target test` (default) or `--target classroom` |
| `workspace-setup.mjs` | `initializeWorkspace`: creates a workspace, its three demo people, memberships, and staff members (038) |
| `roster.mjs` | Reads a roster file, creates confirmed password-free accounts, and calls `initializeWorkspace`. Never prints an address ([roster format](#the-roster)) |
| `relabel-season.mjs` | Renames the current season, keeping what is in it (roster entries, certificates, cases, the client-number counter). Not Start next season. Dry run unless `--apply`; refuses if anyone's capabilities or clearance would change, or the new season already has rows. Prints counts only |
| `seed.mjs` | `npm run seed:local`: builds rehearsal cases on the **local test stack only**. Needs `VITALLY_ALLOW_LOCAL_SEED=1` (checked before any file is read) and refuses any other target as `TARGET_REJECTED`. Records its case ids in `.vitally-runs/seed-<workspaceId>.json`, which the next run uses to replace the previous set. Never prints an address |
| `seed-cases.mjs` | The cases it builds, acting as the role accounts through `vitally_create_case` and `vitally_apply_action`. The only direct insert is the help request |

`seed:local` also adds a previous-season roster (change `add-returning-volunteers-and-roster-csv`): three fictional people with no current-season entry, and a previous-season entry for one of the 8 volunteers, so the Roster's returning-volunteer picker has someone to find. `seedPastSeason` writes these rows directly with SQL in one transaction, the one exception to going through `vitally_save_volunteer` (which writes only the current season). A re-run replaces the three, never a person with a sign-in.

The database has no sample cases, reset or checkpoints (removed in #135, migration 040). Rehearsal cases come from `seed.mjs`.

A guard failure is always `TARGET_REJECTED` and deliberately does not say which check failed;
[`docs/setup.md`](../setup.md#private-test-configuration) lists what to check. The guards are unit
tested in [`tests/targets.test.mjs`](../../tests/targets.test.mjs).

### The roster

The roster is a JSON file (a `.vitally-roster*.json` file, ignored by version control; the template is
[`tools/admin/roster.example.json`](../../tools/admin/roster.example.json), and the base fields are in
[`docs/setup.md`](../setup.md#rosters)). Since 038 it can also create staff accounts:

```json
{
  "workspaceId": "replace-with-a-uuid",
  "staff": [
    { "email": "site-coordinator@example.org", "name": "Sky Chen (site coordinator)", "personKey": "site_coordinator", "siteCoordinator": true },
    { "email": "preparer@example.org", "name": "Rowan Diaz (preparer)", "personKey": "preparer" },
    { "email": "reviewer@example.org", "name": "Ari Novak (reviewer)", "personKey": "reviewer" },
    { "email": "intaker@example.org", "name": "Kai Mensah (intaker)", "personKey": "intaker" }
  ],
  "defaultFollowup": "site_coordinator",
  "applicants": ["client-a@example.org"]
}
```

| Field | Rule |
| --- | --- |
| `staff` | Required, at least one entry. Each entry has `email`, `name` and `personKey`, and optionally `siteCoordinator: true`, which makes that person a site coordinator (052). It grants and never removes: leaving it off does not demote anyone, and a site coordinator is changed on the Roster and Season settings. A person with no roles starts with no capabilities; roles come from the Roster (045) and `people.capabilities` mirrors them. `personKey` is lower-case letters, digits and underscores, and unique on the roster (the keys `alex`, `morgan` and `sam` are no longer reserved). The old `capabilities` key is accepted, ignored and reported (`capabilities is no longer used and was ignored; roles on the Roster decide what each person can do.`) |
| `defaultFollowup` | Required: the `personKey` of a `staff` entry with `siteCoordinator: true`. It becomes the workspace's default follow-up person (who new follow-ups and withdrawal notices go to). A key that names anyone else is refused |
| `siteNumber` | Accepted, ignored and reported since 052 (`siteNumber is no longer used and was ignored; set the SIDN on Season settings.`). The SIDN is set on Season settings by a site coordinator, one row per workspace, stored in `vitally_private.site_numbers` where no signed-in user can read it. `seed:local` sets the fictional `S00000000` when no SIDN is set |
| `presenters` | Removed in #136. An old roster that still has it runs, and the command prints "presenters is no longer used and was ignored; those addresses get no access." A former presenter address cannot sign in; an open window shows "This account has no access" |

For each staff entry the command creates the Auth account as it does for any address, then, inside
`initializeWorkspace`'s one serializable transaction, calls `add_staff_member` (and
`set_default_followup` once, when given). Since 044, if a volunteer with no sign-in on the Roster has the same email as the account (compared lower-case), the command links that person instead of adding a new one: it sets the key and sign-in from the file, keeps the Roster's name, and reports each link by key (`preparer was linked to a volunteer already on the Roster.`, with a second sentence when the Roster's name was kept and differs from the file's). It never prints an address. Linking trusts an email an admin typed, so check the report. Otherwise staff are **new** people, who also get an empty Roster entry. Re-running the same roster is safe; different values for an existing key or account are
refused. `siteCoordinator: true` on an existing member grants the site coordinator role; nothing in the file removes it. Memberships, people and the
default are atomic, but the Auth account is created first, outside the transaction: a failed run can
leave a confirmed account with no membership, and a re-run completes it. The command never prints an
address; a problem is reported by position, such as `staff[1].capabilities`.

**Never run test cleanup against a real project.** The test fixtures create and delete their own
workspaces and accounts; they only ever accept the test target.

## Build tools

Three scripts generate committed files. None needs a key or touches a database.

| Command | Writes | When |
| --- | --- | --- |
| `npm run build:vendor` (`tools/build.mjs`) | `src/vendor/supabase.mjs` (the SDK), `src/vendor/pdf-lib.mjs` (pdf-lib and fontkit) and `src/vendor/pdfjs.mjs` with `src/vendor/pdfjs-worker.mjs` (pdf.js, copied), each pinned | After upgrading `@supabase/supabase-js`, `pdf-lib`, `@pdf-lib/fontkit` or `pdfjs-dist` |
| `npm run build:fonts` (`tools/build-fonts.mjs`) | `src/fonts/exit-form-labels.ttf` (the Exit Form's labels) and `src/exit-form-widths.mjs` (character widths), from the committed fonts, whose SHA-256 it checks | After changing a label in `src/exit-form-labels.mjs` or a font in `src/fonts/` ([the forms' fonts](frontend.md#the-forms-fonts)) |
| `npm run build:intake` (`tools/build-intake-catalogue.mjs`) | `src/intake-catalogue-data.mjs`, and a new `supabase/migrations/NNN_intake_catalogue_<hash8>.sql` when the catalogue's hash changed | After editing `docs/intake-questions/` ([database recipe](database.md#change-the-intake-questions)) |

The catalogue data is a JavaScript module rather than JSON because the local server (and the
allowlist above) serves only `/src/<name>.mjs|css|svg|png`. The migration must still be applied
to each environment with `migrate.mjs`, like any other.

## Environments

| Environment | Status | Purpose |
| --- | --- | --- |
| Local test stack (Docker, Supabase CLI 2.117.0) | Working | Development, all test suites, rehearsal accounts |
| Hosted test project (Supabase; the admin tools call it `classroom`) | Working since Nov 17, 2026 ([roadmap](../roadmap.md#deployment)) | Invited testers, with fictional data and real email |
| GitHub Pages copy of `main` (<https://govitally.org>) | Working, with the committed [`public-config.json`](../../public-config.json) for the hosted test project | The public site: the landing page, and the app at `/app/` |

For production you will want at least a development project, a staging project and a production
project, each with its own keys, SMTP settings and roster, and migrations applied to each in turn.
The target guards already separate a test target from a classroom target; extend the same idea to
staging and production rather than reusing one set of credentials.

## Operations checklist for a real deployment

None of this exists yet; it is the list to work through.

- **Continuous integration.** [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml) runs on every
  pull request into `main` and every push to `main`: it fails on any text file committed with CRLF
  line endings, then runs `npm test`, `npm run build:hant -- --check`, `npm run build:intake` (failing if
  it leaves anything to commit), `npm run build:fonts -- --check` and `npx openspec validate --all`, none of which needs a database or
  a browser. Its `database`, `sign-in` and `story` jobs each start a fresh local Supabase CLI stack
  on the runner and run the database suite, the sign-in suite and the browser story against it
  ([setup guide](../setup.md#continuous-integration)).
- **Backups and restore.** Decide what the plan's backups provide, and practise a restore.
- **Secrets.** Secret keys only in the hosting provider's secret store and operators' private
  files. Rotate them when someone leaves the team.
- **Monitoring.** Supabase logs for Auth failures, database errors and slow queries; alerts on
  email delivery failures.
- **HTTP headers on the static host.** A Content-Security-Policy allowing only the app's own
  scripts and the Supabase URL, plus HSTS. The local server sets `nosniff` but no CSP.
  `connect-src` needs only the app's own site and the Supabase URL, written twice: as `https://` for
  requests and as `wss://` for live updates, because an `https://` source does not allow a
  WebSocket. Nothing is fetched from another site. A static host must publish two folders the forms
  are made from: `src/forms/` (the blank IRS and PCDC forms) and `src/fonts/` (the fonts and their
  licences). The local server serves each form and font by its exact name (`FORMS` and `FONTS` in
  `server.mjs`). The finished draft opens as a `blob:` URL in a new tab.
- **Browsers.** A form that needs one of the four Noto fonts (for Chinese, or a name like "Nguyễn")
  needs Chrome or Edge 80, Firefox 113 or Safari 16.4, or later, because the browser decompresses
  the fonts (`DecompressionStream`). In an older one the font counts as failed: a draft shows its
  error, and the Exit Form is made with that value blank.
- **Data retention.** Tax data has retention and deletion obligations; decide them before any real
  client uses the system.

## Adding a service beside the database

Some production features cannot run in the browser or in SQL alone: sending status emails,
storing and scanning uploaded documents, generating IRS forms (13614-C, 14446) as PDFs, reports,
and any integration. When you need one:

- **Keep the database contract.** Let workflow changes keep going through the fifty RPC functions
  (or new ones added the same way), so every rule stays enforced in one place, for every caller.
- **Run it server-side with the secret key**, as a Supabase Edge Function or a small separate
  service. Never ship the secret key to a browser.
- **React to changes, do not poll.** Subscribe to Realtime or use a database trigger to notify the
  service when a case changes, then read what you need.
- **Keep it idempotent.** Reuse the action-id-and-receipt pattern for anything a service writes, so
  retries are safe.

If the team later wants a conventional back end (for example Node or Python with its own API),
the SQL functions can move into it, but the check order, error codes, receipts and revision
fencing described in the [database guide](database.md#check-order-and-error-codes) are the
contract to keep. The browser's tests and the database tests describe that contract precisely.
