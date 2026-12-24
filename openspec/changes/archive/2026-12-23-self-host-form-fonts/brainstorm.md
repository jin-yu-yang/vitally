# Brainstorm: form fonts from our own site, and Exit Form Remarks (#121, #122)

Raw capture of the conversation of Dec 21-23, 2026. Decisions marked **Hailey** were made by Hailey; **accepted** means Hailey accepted a recommendation. Nothing here is still open.

## Background

- #121: a Chinese draft's wait is the font download from jsDelivr on a browser's first draft. #122 items 1, 2 and 6 are still open: long Remarks are cut and nobody is told; a failed font download stops every Exit Form; a name such as Nguyễn prints in regular weight beside bold values. Items 3, 4 and 5 shipped in #125 and #281.
- Both issues say "before the February pilot".
- Front end only: no migration, no hosted database deploy. Branch from `main` at 3e4f786, which includes `add-pause-service` (#325).

### What exploring found

- GitHub Pages publishes `main`'s root with no build step (`build_type: legacy`) and sends `Cache-Control: max-age=600`. HTTP caching therefore can't keep a font for later drafts.
- Only the client's name and the Remarks can need a downloaded font. Amounts, dates and the client number are always drawn in Helvetica.
- The Exit Form template has room for a second Remarks line above the existing rule (drawn and checked on the real template: baselines y = 544.5 and y = 557, 10 pt).
- The Return to signing dialog has the same Remarks box (#203), so it has the same problem.
- The case records Mandarin or Cantonese, never Simplified or Traditional.
- pdf-lib measures Helvetica with kerning but draws it without, so its widths come out too small ("AVATAR To Wa. office fifth": 12153 measured, 12833 drawn, in 1/1000 em). The Remarks layout must add up the characters' own widths.

### Measurements

| File | Full size | gzip -9 |
| --- | --- | --- |
| Noto Sans SC Regular | 10,559,284 | 6,289,343 |
| Noto Sans TC Regular | 7,109,460 | 4,252,148 |
| Noto Sans Regular | 629,024 | 300,819 |
| Noto Sans Bold | 630,968 | 310,962 |
| Label subset (32 characters) | 15,356 | not compressed |

| Remarks size | Two lines hold (English / Chinese) |
| --- | --- |
| 12 pt | 152 / 72 |
| 11 pt | 167 / 78 |
| 10 pt | 183 / 86 |
| 9 pt | 203 / 96 |

Today's single 6 pt line holds about 160 / 72.

## Decisions

### Q1. Where do the fonts come from? (Hailey)
From govitally.org, not jsDelivr. Keep the SHA-256 checks. Cache them in the browser so later drafts don't download again. Remove the `cdn.jsdelivr.net` `connect-src` exception from `docs/developer/backend.md`.

### Q2. The Exit Form's own labels (Hailey)
A small built-in subset font with only their characters, shipped with the site. The large fonts download only when the client's own values need them.

### Q3. Remarks (Hailey; layout accepted)
While the reviewer types, show what will print and warn when it will be cut. The full text stays in ViTally. No more shrinking to 6 pt. Accepted: 12 pt when it fits on one line, else two lines at 10 pt, then "…".
Rejected: one line at 10 pt (91 / 43 characters, less than today); 9 pt (hard to read for older clients).

### Q4. Weight (Hailey; Chinese accepted)
Add Noto Sans Bold, so a value Helvetica can't draw prints in the same weight. Accepted: Chinese characters stay in regular weight, and this is documented. Rejected: bold Chinese fonts (about 10 MB more, and no sharing with the drafts' cached fonts).

### Q5. Background preload (accepted)
Staff only, once per page load, silent on failure, skipped when the browser asks to save data.
- Intake answers tab: when the preferred language is Mandarin or Cantonese, or an answer contains Chinese. Cantonese loads the 繁體 draft's fonts, everything else the 简体 draft's; never both. This is a guess, because the case doesn't record the script.
- An approved review with its Exit Form button in view: only the fonts that form's values need.
Rejected: preloading for clients (their own phone data).

### Q6. Waiting tab (accepted)
Say so only when a large font is needed and isn't cached, with the real size.

### Q7. How the fonts reach Pages (accepted; compression by Hailey)
Commit the files; no build step (it would mean changing how Pages deploys).
**Hailey, Dec 23:** don't leave Pages compression to merge day. Put pre-compressed fonts, decompressed in the browser, in the design now, and say which one the plan builds and how apply decides.

- Option A: plain `.ttf`, relying on Pages to compress. Seen only on a 77 KB font on another Pages site; a 10 MB file is unproven. If it failed, a 简体 draft would download 11 MB instead of 6.6 MB.
- Option B: `.ttf.gz`, decompressed with `DecompressionStream("gzip")`, SHA-256 checked on the decompressed bytes. A 10,923,060-byte `.gz` on another Pages site (naptha's tessdata) is served as `application/gzip` with no `Content-Encoding`. Our SC font came back byte-identical in 185 ms in Node.

**The plan builds B, only B. Apply has nothing to decide**: B's size doesn't depend on Pages. The loader decompresses only when the bytes start with the gzip signature (1f 8b), so a host that decompresses on the way works too. B also makes a checkout smaller (11 MB of fonts instead of 19 MB).

### Q8. An Exit Form whose font can't be downloaded (accepted)
The form is made with that value blank. The new tab first says what to write in by hand, with "Open the form" and "Try again". A download counts as failed after 30 seconds with no data, or when the SHA-256 check fails. Rejected: today's error (nothing to give the client); a note on the case page only (it sits behind the PDF).

### Q9. The subset font (accepted)
Generated by a script, `npm run build:fonts`, with `--check` in CI. A unit test confirms it has every label character. New pinned dev package: `subset-font` 2.10.0. In the trial its output was identical twice and fontkit read it. `DRAFT_FONT_FIXTURES` and the three `@expo-google-fonts` packages (167 MB installed) go: tests read the committed files.

## Out of scope

Migrations; bold Chinese; preloading for clients; warnings on reviews already approved; blank-value fallback for the 13614-C and 14446 drafts (they keep today's error).

## Promotion criteria

All five hold (Dec 23): scope above; design choices made; every dependency ready; acceptance criteria listed in design.md; Hailey's last message confirmed the choices and asked for propose.
