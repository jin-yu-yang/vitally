## Why

A Chinese draft makes a volunteer wait on 5 to 11 MB of fonts from a third-party CDN, on the first case of the day, on slow site Wi-Fi (#121). Every Exit Form needs one of those fonts even for a client with no Chinese in their details, so a failed download means nothing to hand the client at signing. The same form cuts long Remarks without telling the reviewer, at a size that is hard to read (#122). Both must be fixed before the February pilot.

## What Changes

**Where the form fonts come from**
- From: jsDelivr, downloaded in full and kept only as long as the browser's own cache allows
- To: govitally.org, as pre-compressed files, checked by SHA-256 after decompressing and kept in the browser for later drafts
- Reason: no third party, no repeat downloads, no `connect-src` exception
- Impact: non-breaking; the repository grows by about 11 MB

**The Exit Form's own labels**
- From: drawn with the 7 MB Traditional Chinese font on every form
- To: drawn with a 15 KB font holding only their characters
- Reason: most Exit Forms then need no large download
- Impact: non-breaking

**An Exit Form whose font can't be downloaded**
- From: no form
- To: the form, with that value blank and the tab saying what to write in by hand
- Impact: staff see a new step in that case only

**Remarks**
- From: one line, shrunk to 6 pt and then cut, with no warning
- To: 12 pt on one line, else two lines at 10 pt, then "…"; the reviewer sees what will print while typing and is warned when it will be cut
- Impact: also applies to the Return to signing dialog's Remarks

**Weight**
- From: a name such as Nguyễn prints in regular weight
- To: bold like the other values; Chinese characters stay regular (documented)

**Also new**
- Fonts load in the background for staff when a case is likely to need them.
- The waiting tab says when it is downloading fonts, and how much.
- `npm run build:fonts` (and its `--check` in CI) makes the label font and the width table.

## Capabilities

### New Capabilities
- `form-fonts`: where the forms' fonts come from, how they are checked, kept, loaded ahead and announced

### Modified Capabilities
- `review-and-corrections`: the Exit Form's label font, the blank-value fallback, bold values, the Remarks layout, and the Remarks preview and warning; the two requirements that record the "known problem, #122" are replaced

## Impact

- **Code:** new `src/form-fonts.mjs`, `src/exit-form-labels.mjs`, `src/exit-form-remarks.mjs`, generated `src/exit-form-widths.mjs`, `src/fonts/`, `tools/build-fonts.mjs`; changes in `src/app.mjs`, `src/draft-pdf.mjs`, `src/exit-form.mjs`, `src/staff-views.mjs`, `src/admin-views.mjs`, `src/client-text.mjs`, `src/zh-hant.mjs`, `src/styles.css`, `server.mjs`
- **Dependencies:** adds `subset-font` 2.10.0 (dev); removes `@expo-google-fonts/noto-sans`, `-sc` and `-tc` (dev)
- **CI:** one more step in the `checks` job
- **Docs:** `docs/developer/backend.md`, `frontend.md`, `README.md`, `docs/setup.md`, `CLAUDE.md`
- **No** migration, RPC, policy or hosted deploy
