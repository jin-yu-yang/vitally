## Context

ViTally builds its PDFs in the browser with pdf-lib. A value Helvetica can't draw needs an embedded Noto font. `DRAFT_FONTS` (`src/draft-pdf.mjs`) pins those files on jsDelivr; `fetchCheckedFont` (`src/app.mjs`) downloads and checks them. The Exit Form also draws its bilingual Other Tax labels with the Traditional Chinese font, so it always needs it. Measurements and rejected options are in `brainstorm.md`.

Constraints: GitHub Pages serves `main`'s root with no build step and a 10-minute cache lifetime. `server.mjs` serves an exact allowlist. Staff text is English; client text is English and 简体 with 繁體 generated.

## Goals / Non-Goals

**Goals:**
- No request leaves for jsDelivr, and a second draft downloads no font.
- An Exit Form is always available when the site itself is, whatever the fonts do.
- A reviewer always knows when Remarks will be cut, and what prints is at least 10 pt.
- The preview and the PDF never disagree about where the text breaks or is cut.

**Non-Goals:**
- Bold Chinese; preloading for clients; a blank-value fallback for the 13614-C and 14446; warnings on reviews already approved; a build step for Pages.

## Decisions

### D1: The fonts are committed pre-compressed, and only that
- **Choice:** four files in `src/fonts/`, made with gzip level 9: `NotoSansSC-Regular.ttf.gz`, `NotoSansTC-Regular.ttf.gz`, `NotoSans-Regular.ttf.gz`, `NotoSans-Bold.ttf.gz`, plus `exit-form-labels.ttf` (15 KB, not compressed) and the two OFL licence texts. The browser decompresses with `DecompressionStream("gzip")`.
- **How apply decides:** it doesn't have to. The download size no longer depends on whether Pages compresses fonts. The loader decompresses only when the bytes start with 1f 8b, so it also works if a host sends `Content-Encoding: gzip` and the browser has already decompressed.
- **Why:** plain `.ttf` relies on Pages compressing a 10 MB file, seen only for a 77 KB one. A 10.9 MB `.gz` on another Pages site is served unchanged as `application/gzip`.
- **Alternatives:** plain `.ttf` (unproven, 19 MB checkout); WOFF2 (fontkit 1.1.1's subsetting of it is untested here); a Pages build workflow (changes how the site deploys).

### D2: One loader, `src/form-fonts.mjs`
- **Choice:** `FORM_FONTS` lists each file's `url`, `sha256` (of the **decompressed** font) and `bytes` (of the committed file). `createFontLoader` is the only code that fetches, decompresses, checks and caches. `DRAFT_FONTS` and the new `EXIT_FORM_FONTS` refer to these entries.
- **Behaviour:** two callers asking for one file share one download (a press during a preload joins it). A download with no data for 30 seconds fails. A wrong SHA-256 fails with `error.draftFont = true`, as today.
- **Why:** app.mjs has no DOM harness; a module with injected `fetch`, `caches` and `digest` is unit-testable.

### D3: Cache Storage, keyed by the SHA-256
- **Choice:** cache `vitally-fonts` holds the response bytes as downloaded, under `<file url>?sha256=<hash>`. Every read is decompressed and checked again; a bad entry is deleted and downloaded once more. Storing a file deletes entries for the same file with another hash. If Cache Storage is missing or full, the loader works without it.
- **Why:** Pages' `max-age=600` rules out the HTTP cache. A new font version has a new hash, so nobody gets a stale one. Fonts hold no client data, so sign-out leaves them.

### D4: Labels use their own font
- **Choice:** `src/exit-form-labels.mjs` lists every fixed label. `buildExitFormPdf` takes `labelFont` and draws `embedded` marks with it only. If this file or the blank form can't be loaded, the form fails as today: both come from the site that served the app.

### D5: Values: Helvetica Bold, else Noto Sans Bold, then Chinese in regular
- **Choice:** `EXIT_FORM_FONTS` is a chain: Noto Sans Bold, then TC Regular, then SC Regular. The next file is fetched only when a character is still missing. In a value Helvetica can't draw, each character uses the first font that has it, so `Nguyễn` needs only the 0.3 MB file, and Latin letters beside Chinese are bold.
- **Documented difference:** Chinese characters are regular weight.

### D6: A failed font leaves its value blank
- **Choice:** `exitFormFonts(marks, …)` returns the loaded files and `blanks`, the names of the values ("Taxpayer name", "Remarks") the loaded fonts can't fully draw after a download failed. A value is printed whole or left blank, never in part. If every file loaded and no font has a character, it prints "?" as today.
- **The tab:** shows the message, "Open the form" and "Try again" before the PDF. Open makes a fresh `blob:` address from the bytes at that moment, so it isn't limited by the 60-second rule. Try again reuses the same tab, because a new one could be blocked. Both check that the same user is still signed in.
- **Tab blocked:** the download link beside the button carries the same sentence.

### D7: One layout function for Remarks
- **Choice:** `layoutRemarks(text)` in `src/exit-form-remarks.mjs` decides size, lines and cut. Both the preview and `buildExitFormPdf` use it. It adds up character widths from the generated `src/exit-form-widths.mjs`, never pdf-lib's kerned widths.
- **Rules:** 432 pt wide. One line at 12 pt if it fits (baseline y = 557). Else 10 pt: first line at y = 544.5, second at y = 557, the template's rule under it. Break at spaces and between Chinese characters; never start a line with closing punctuation; split a word only when it alone is wider than a line. If the second line doesn't hold the rest, it ends in "…".
- **What it measures:** the printed text, that is the Local tax notes and then the Remarks (`exitFormRemarks`), so the preview counts the notes too.
- **Limit:** a character no font has (an emoji) shows in the preview and prints as "?".

### D8: The preview
- **Choice:** `remarksPreview()` markup sits under both Remarks boxes (reviewer questionnaire and Return to signing). `syncRemarksPreview(form)` fills it on input and after every render, in place, so typing never redraws the page. The preview is hidden while there is nothing to print. The warning is a polite live region whose text changes only when cutting starts or stops.
- **Copy:** "Prints on the Exit Form as:" and "Too long for the Exit Form: only the text above prints. The full text stays in ViTally."
- Approving is never blocked.

### D9: The waiting tab
- **Choice:** the loader reports each download that starts; the tab adds up the sizes and, from 1 MB, says so with the size rounded to a whole MB. A cached font says nothing.
  - Draft (English): "Preparing your draft… The first Chinese draft on this device downloads fonts (about {mb} MB). On slow Wi-Fi this can take a few minutes."
  - Draft (简体): "正在准备您的草稿… 首次在此设备上制作中文草稿需要下载字体（约 {mb} MB）。Wi-Fi 较慢时可能需要几分钟。"
  - Exit Form: "Preparing the Exit Form… This device is downloading fonts for the first time (about {mb} MB). On slow Wi-Fi this can take a few minutes."

### D10: Preload
- **Choice:** after a render, when the browser is idle, staff windows only, skipped when `navigator.connection.saveData` is true. Each case and place is considered once per page load. Failures are silent.
  - Intake answers tab: `preloadForm(answers)` gives `"zh-t"` for Cantonese, `"zh-s"` for Mandarin, else `"zh-s"` when any answer contains a Chinese character, else nothing. The SC fallback of the 繁體 chain is not preloaded.
  - Exit Form button in view: the same `exitFormFonts` call the press makes.

### D11: `npm run build:fonts`
- **Choice:** `tools/build-fonts.mjs` reads the committed fonts, checks their hashes, and writes `src/fonts/exit-form-labels.ttf` (`subset-font` 2.10.0 on TC Regular) and `src/exit-form-widths.mjs`. `--check` compares without writing and runs in CI's `checks` job.
- **Why not re-check the `.gz` bytes:** gzip output can differ between Node versions; the pinned hash of the decompressed font is what matters.
- **Tests:** `DRAFT_FONT_FIXTURES` goes. A helper in `tests/support/` reads and decompresses the committed files. No test needs the network.

## Risks / Trade-offs

- [Risk] A browser without `DecompressionStream` (Safari before 16.4, Firefox before 113) → Mitigation: treated as a failed download: the Exit Form prints with blanks, a draft shows today's error. `docs/developer/backend.md` states the minimum versions.
- [Risk] Cache Storage cleared or full → the font downloads again; nothing breaks.
- [Risk] `subset-font` output differs on CI's Linux → the `--check` step shows it on the first push. If it does, commit the Linux output only if the unit tests pass on both; otherwise compare glyph outlines and widths instead of bytes, and record that in `verify.md`.
- [Risk] The story now makes real font requests to the local server → it asserts how many, and clears the cache before the failure cases.
- [Trade-off] About 11 MB in history for good → accepted; fonts change rarely.
- [Trade-off] The script (简体 or 繁體) is guessed for the preload → a wrong guess costs one background download; the press still works.

## Acceptance criteria

1. No source file, document or test names `cdn.jsdelivr.net` (historical documents and archived changes excepted).
2. A second Chinese draft in the same browser makes no font request.
3. Wrong bytes are never drawn with, whether downloaded or cached.
4. An Exit Form for a Latin-letter client with Latin Remarks requests only the label font.
5. With the large fonts failing, the Exit Form is made with the value blank and the tab names it.
6. For the test texts, the lines in the PDF equal the preview's lines; the warning shows exactly when the PDF ends in "…".
7. `Nguyễn` is drawn in Noto Sans Bold; no Remarks text is under 10 pt.
8. `npm test`, `build:hant -- --check`, `build:fonts -- --check`, `openspec validate --all` and a full CI run pass on the final commit.

## Migration Plan

Merge deploys the site; there is no database step. Tabs already open keep the old code and still use jsDelivr until reloaded. After the merge, on govitally.org: check that a font file is served at its committed size, make one 简体 draft twice (the second with no font request) and one Exit Form. Rollback: revert the merge; the cached fonts are then unused.

## Open Questions

None.
