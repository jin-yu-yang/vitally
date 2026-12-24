# Form fonts from our own site, and Exit Form Remarks: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Chinese drafts and the Exit Form use fonts from ViTally's own site, downloaded once per browser; the Exit Form can always be made; and a reviewer sees exactly what of the Remarks will print.

**Architecture:** `src/form-fonts.mjs` owns the pinned list and one loader (fetch, decompress, check, cache). The Exit Form draws labels with a committed 15 KB font, values with a Noto Sans Bold → TC → SC chain, and Remarks with one layout function shared by the on-screen preview. `tools/build-fonts.mjs` generates the label font and the width table.

**Tech Stack:** Browser ES modules with no build step, pdf-lib 1.17.1 with fontkit 1.1.1 (`src/vendor/pdf-lib.mjs`), Cache Storage, `DecompressionStream`, Node 24 `node --test`, Playwright, `subset-font` 2.10.0 (dev).

**Spec:** `openspec/changes/self-host-form-fonts/`: `design.md` (D1-D11), `specs/form-fonts/spec.md`, `specs/review-and-corrections/spec.md`.

## Global Constraints

- Branch `self-host-form-fonts` from `main` at 3e4f786 or later. Never push to `main`; never merge.
- Front end only: no file under `supabase/` changes.
- The plan builds the pre-compressed fonts (design D1) and nothing else. There is no choice to make about Pages.
- SHA-256 of the **decompressed** fonts:
  - Noto Sans SC Regular `d45f67f0a7c0ca3f256950777ce6a61cc7ce5f9696d02900cbbaac25f8aa7d16`
  - Noto Sans TC Regular `add35d53f70727657b4509531677c4e3712b67df3d54661efdee5d3a0c16d954`
  - Noto Sans Regular `fe8c022f48d8dd29f17b744d16f9346f4357e16f7d4f7be58b000ae7c291b614`
  - Noto Sans Bold `13a813c49624ae3ba3c5c6e72c5ebffc4b9e1e6ea32f421c04069b037c6ad431`
- Remarks: 432 pt wide; 12 pt on one line, else two lines at 10 pt (baselines y = 544.5 and 557), then "…". Never under 10 pt.
- Exact copy is in design D8 and D9 and in the specs. Staff text is English. After any 简体 change: `npm run build:hant` and commit `src/zh-hant.mjs`.
- Fictional data only. No test uses the network.
- No local Docker or Supabase stack: browser suites run in CI. Every command gets a timeout, no server runs in the foreground, CI waits are bounded (30 minutes), and anything needing approval is reported as BLOCKED.
- Never trim a test to save time. A removed test names the removed code it covered; otherwise rename or convert it.
- Don't touch `docs/superpowers/` or archived changes.

## Review Focus

1. **The Exit Form is pressed while its font is still loading ahead:** one request, one finished form. Test in Task 2 ("two callers share one download").
2. **A Remarks text of one very long word, or a URL:** it splits at the line's end and never runs past 432 pt. Test in Task 4.
3. **A couple with one Chinese name (`Mei Chen & 美 Wu`) when the font fails:** the whole name is blank, never half printed. Test in Task 5.
4. **A redraw while the reviewer is typing (another person's change arrives):** text, caret and preview stay right. Unit check in Task 7, story check in Task 9.
5. **Cache Storage throws (private window, full disk):** the draft is still made. Test in Task 2.

---

### Task 1: The fonts, committed and served

**Files:**
- Create: `src/fonts/NotoSansSC-Regular.ttf.gz`, `src/fonts/NotoSansTC-Regular.ttf.gz`, `src/fonts/NotoSans-Regular.ttf.gz`, `src/fonts/NotoSans-Bold.ttf.gz`, `src/fonts/OFL-NotoSans.txt`, `src/fonts/OFL-NotoSansCJK.txt`, `src/form-fonts.mjs`, `tests/support/form-fonts.mjs`, `tests/form-fonts.test.mjs`
- Modify: `src/draft-pdf.mjs:12-51`, `server.mjs`, `.gitattributes`, `package.json`, `package-lock.json`
- Test: `tests/draft-pdf.test.mjs`, `tests/draft-14446-pdf.test.mjs`, `tests/flattened-draft.test.mjs`, `tests/exit-form.test.mjs`, `tests/server.test.mjs`

**Interfaces:**
- Produces, in `src/form-fonts.mjs`: `FORM_FONTS = { sc, tc, latin, latinBold }`, each a frozen `{ url, sha256, bytes }`: `url` like `"src/fonts/NotoSansSC-Regular.ttf.gz"`, `bytes` the committed file's size.
- Produces, in `src/draft-pdf.mjs`: `DRAFT_FONTS` and `draftFontsFor(form)` as today, built from `FORM_FONTS` (`{ ...FORM_FONTS.sc, ifMissing: true }` in the 繁體 chain). `DRAFT_FONT_FIXTURES` is gone.
- Produces, in `tests/support/form-fonts.mjs`: `async fontBytes(file) -> Uint8Array`, reading `file.url` from the repo root and gunzipping it; the result is kept per URL.

- [ ] **Step 1:** Before removing the packages, make the four files with Node's `zlib.gzipSync(bytes, { level: 9 })` from `node_modules/@expo-google-fonts/{noto-sans-sc/400Regular/NotoSansSC_400Regular,noto-sans-tc/400Regular/NotoSansTC_400Regular,noto-sans/400Regular/NotoSans_400Regular,noto-sans/700Bold/NotoSans_700Bold}.ttf`. Check each source's SHA-256 against Global Constraints first; on a mismatch stop and report BLOCKED. Copy `LICENSE_FONT` from `noto-sans` and `noto-sans-tc` as the two OFL texts. Add `*.gz binary` to `.gitattributes`.
- [ ] **Step 2: Failing tests.** `tests/form-fonts.test.mjs`:
```js
test("each committed font is the pinned one, at the size the waiting tab announces", async () => {
  assert.deepEqual(Object.keys(FORM_FONTS), ["sc", "tc", "latin", "latinBold"]);
  for (const file of Object.values(FORM_FONTS)) {
    assert.match(file.url, /^src\/fonts\/NotoSans(?:SC|TC)?-(?:Regular|Bold)\.ttf\.gz$/);
    assert.equal(sha256(await fontBytes(file)), file.sha256, file.url);
    assert.equal((await stat(new URL("../" + file.url, import.meta.url))).size, file.bytes, file.url);
  }
});
```
  In `tests/draft-pdf.test.mjs`, change "the fonts: which entry each form uses…" to assert `draftFontsFor("zh-s").files` is `[sc, latin]` and `draftFontsFor("zh-t").files` is `[tc, sc (ifMissing), latin]` by `url`, and that no URL starts with `http`. In `tests/server.test.mjs`: `/src/fonts/NotoSansSC-Regular.ttf.gz` is 200, `application/gzip`, with no `content-encoding` header; `/src/fonts/exit-form-labels.ttf` is matched by the allowlist as `font/ttf` (add its request in Task 3, when the file exists); `/src/fonts/NotoSansSC-Bold.ttf.gz`, `/src/fonts/OFL-NotoSans.txt` and `/src/fonts/` are 404.
- [ ] **Step 3:** Run `node --test tests/form-fonts.test.mjs tests/draft-pdf.test.mjs tests/server.test.mjs`. Expected: the new assertions fail.
- [ ] **Step 4:** Add `FORM_FONTS`; rebuild `DRAFT_FONTS` from it; add `const FONTS = /^\/src\/fonts\/(?:NotoSans(?:SC|TC)?-Regular\.ttf\.gz|NotoSans-Bold\.ttf\.gz|exit-form-labels\.ttf)$/` and the two content types to `server.mjs`. Move every test's fixture reads to `fontBytes`. Search for `DRAFT_FONT_FIXTURES` with `git grep`; only `tests/browser.mjs` may still name it (Task 9), so until then make its import a local constant built from `FORM_FONTS` that keeps the file loading.
- [ ] **Step 5:** `npm uninstall @expo-google-fonts/noto-sans @expo-google-fonts/noto-sans-sc @expo-google-fonts/noto-sans-tc`.
- [ ] **Step 6:** Run `npm test` (10-minute timeout). Expected: PASS.
- [ ] **Step 7: Commit** `Form fonts: committed pre-compressed, pinned and served from our own site (#121)`.

The app can't draw a Chinese draft between this commit and Task 2's, because `fetchCheckedFont` doesn't decompress yet. That is accepted inside the branch.

### Task 2: The loader

**Files:**
- Modify: `src/form-fonts.mjs`, `src/draft-pdf.mjs` (`draftFontFiles`), `src/app.mjs` (`fetchCheckedFont` and its two draft callers)
- Test: `tests/form-fonts.test.mjs`, `tests/draft-pdf.test.mjs`

**Interfaces:**
- Produces: `createFontLoader({ fetch, caches, digest, resolve, stallMs = 30_000, setTimer = setTimeout, clearTimer = clearTimeout }) -> { load }`.
  - `load(file, { onDownload } = {}) -> Promise<Uint8Array>`: the checked, decompressed font. `onDownload(file)` is called once per caller when the font is not kept and must be downloaded, also when joining a download under way.
  - `resolve(url)` is `siteUrl`; `digest(bytes) -> Promise<string>` is the hex SHA-256; `caches` may be undefined.
  - Rejects with `error.draftFont === true` on a wrong hash; with an ordinary Error on a bad status, a stall, or a failed decompression.
- Produces: `FONT_CACHE = "vitally-fonts"`.
- Changes: `draftFontFiles(entry, fields, { fetchFont, fontkit })` fetches `ifMissing` files one at a time, in order, stopping when no character is missing.

- [ ] **Step 1: Failing tests** with fake `fetch` and an in-memory fake of `caches` (`open`, `match`, `put`, `keys`, `delete`):
  - `"a gzip'd font is decompressed and checked"` and `"a font already decompressed is used as it is"`: both return bytes equal to the font.
  - `"wrong bytes are refused and not kept"`: rejects with `draftFont === true`; the cache is empty.
  - `"the second load makes no request"`, including with a new loader on the same cache.
  - `"a damaged kept copy is downloaded again"`: one request, and the entry is replaced.
  - `"a new hash drops the old entry"`: after loading the same `url` with another `sha256`, one entry remains.
  - `"two callers share one download"`: two `load` calls before the response arrives make one request; both `onDownload` callbacks run.
  - `"a failed download can be tried again"`: a second `load` after a rejection makes a new request.
  - `"no data for 30 seconds fails; slow data doesn't"`: with a fake timer, no chunk for 30 s rejects; a chunk every 29 s for ten chunks resolves.
  - `"a cache that throws doesn't stop the font"`, for `caches` undefined, `open` rejecting, and `put` rejecting.
  - In `draft-pdf.test.mjs`: `"optional fonts are fetched one at a time"`: a chain `[A, B ifMissing, C ifMissing]` whose missing character is in B fetches A and B only.
- [ ] **Step 2:** Run both files. Expected: the new tests fail.
- [ ] **Step 3:** Implement. Read the body with `response.body.getReader()`, restarting the stall timer at each chunk and cancelling the reader when it fires. Decompress with `new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()` only when `bytes[0] === 0x1f && bytes[1] === 0x8b`. Cache key: the resolved file URL followed by ?sha256= and the pinned hash; store the bytes as downloaded.
- [ ] **Step 4:** In `app.mjs` create one loader beside `draftOffers` and replace `fetchCheckedFont` in `editingCopy`, `viewDraft` and `viewExitForm` with `fontLoader.load`. Keep both existing `draftFont` messages.
- [ ] **Step 5:** Run `npm test`. Expected: PASS; fix `shell.test.mjs` patterns that name `fetchCheckedFont`, if any, without weakening them.
- [ ] **Step 6: Commit** `Form fonts: one loader that decompresses, checks and keeps them (#121)`.

### Task 3: Label font and width table

**Files:**
- Create: `src/exit-form-labels.mjs`, `tools/build-fonts.mjs`, generated `src/fonts/exit-form-labels.ttf` and `src/exit-form-widths.mjs`, `tests/build-fonts.test.mjs`
- Modify: `package.json` (script `build:fonts`; `subset-font` exactly `2.10.0`), `.github/workflows/ci.yml`, `tests/server.test.mjs`

**Interfaces:**
- Produces: `EXIT_FORM_LABELS = Object.freeze({ otherTaxZh: "其他稅", otherTaxEn: "Other Tax:", dollar: "$", owe: "補繳 Owe", refund: "退稅 Refund" })` and `labelText() -> string`, all of them joined with the `LOCAL_TYPES` codes.
- Produces: `src/exit-form-widths.mjs` exporting `HELVETICA_BOLD`, `NOTO_SANS_BOLD` and `OTHER_WIDTHS`, each a frozen object `{ "<width in 1/1000 em>": "<characters>" }`. `OTHER_WIDTHS` holds only characters outside Noto Sans Bold that are not 1000 wide in the first of TC, SC that has them. About 10 KB.
- Produces: `async buildFonts() -> { labelFont: Uint8Array, widths: string }` from `tools/build-fonts.mjs`.

- [ ] **Step 1: Failing tests** (`tests/build-fonts.test.mjs`):
  - `"the label font has every label character"`: for each character of `labelText()`, `fontkit.create(bytes).hasGlyphForCodePoint(cp)`; the file is under 30,000 bytes.
  - `"the committed files are what the script builds"`: `buildFonts()` equals both committed files.
  - `"the widths are the fonts' own"`: for every character of `WIN_ANSI_CODE_POINTS`, the table equals pdf-lib's Helvetica Bold width of that **single** character; for "ễŁćAa1 ", Noto Sans Bold's advance; "⃝" is 0; "美" is in no table.
  - `server.test.mjs`: `/src/fonts/exit-form-labels.ttf` is 200 and `font/ttf`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** `npm install --save-dev --save-exact subset-font@2.10.0`. Write the tool on the pattern of `tools/build-hant.mjs`: check the pinned hashes of the committed fonts, `subsetFont(tc, labelText(), { targetFormat: "sfnt" })`, write both files; `--check` compares and exits 1 with "The form fonts are out of date: run npm run build:fonts".
- [ ] **Step 4:** Run `npm run build:fonts`, then `npm run build:fonts -- --check`, then the tests. Expected: exit 0 and PASS.
- [ ] **Step 5:** Add a step "Form label font and widths are up to date" running `npm run build:fonts -- --check` after the 繁體 step of the `checks` job.
- [ ] **Step 6: Commit** `Exit Form: a small label font and a width table, built by a script (#122)`.

### Task 4: One layout for Remarks

**Files:**
- Create: `src/exit-form-remarks.mjs`, `tests/exit-form-remarks.test.mjs`
- Modify: `src/exit-form.mjs` (move `localNote` out; `exitFormMarks` uses `exitFormRemarks`)

**Interfaces:**
- Consumes: Task 3's width tables; `needsEmbeddedFont`; `oneLine`, `usDate`.
- Produces:
  - `exitFormRemarks(local, remarks) -> string`: the Local notes in `LOCAL_TYPES` order, then the one-line Remarks, joined by "; ". Same text as today.
  - `localEntriesFrom(values) -> object[]`: from raw form values (`local.SIT.method`, `.result`, `.refundBy`, `.oweBy`, `.debitOn`), the entries with a method or a result; never throws on a half-filled group.
  - `layoutRemarks(text) -> { size: 12 | 10, lines: string[], cut: boolean }`; `lines` is `[]` for empty text.
  - `REMARKS_WIDTH = 432`; `remarksLineWidth(line, size) -> number` in points.

- [ ] **Step 1: Failing tests:**
```js
const LONG = "Bring the corrected W-2 from the restaurant job and the state notice to the signing visit. Call us.";
test("one line at 12 pt when it fits", () =>
  assert.deepEqual(layoutRemarks("Bring the corrected W-2."), { size: 12, lines: ["Bring the corrected W-2."], cut: false }));
test("two lines at 10 pt when it doesn't", () =>
  assert.deepEqual(layoutRemarks(LONG), { size: 10, lines: [LONG.slice(0, -9), "Call us."], cut: false }));
test("cut with … after two lines, never under 10 pt", () => {
  for (const text of ["x".repeat(2000), "虛構備註".repeat(500), "Nguyễn ".repeat(40), "https://example.org/" + "a".repeat(300)]) {
    const { size, lines, cut } = layoutRemarks(text);
    assert.equal(size, 10);
    assert.equal(lines.length, 2);
    assert.equal(cut, true);
    assert.ok(lines[1].endsWith("…"));
    for (const line of lines) assert.ok(remarksLineWidth(line, 10) <= 432, line);
  }
});
test("a line never starts with closing punctuation", () => {
  const { lines } = layoutRemarks("備".repeat(43) + "，請致電。");
  assert.doesNotMatch(lines[1], /^[，。、；：！？）」』]/u);
});
```
  Also: `""` gives no lines; text that needs 10 pt but then fits one line gives one line; `exitFormRemarks` gives "SIT: e-filed, direct debit on 04/15/2027; Signed in person." for a SIT entry with those details; `localEntriesFrom({ "local.SIT.result": "owe" })` gives one entry and no error.
- [ ] **Step 2:** Run `node --test tests/exit-form-remarks.test.mjs`. Expected: FAIL.
- [ ] **Step 3:** Implement on NFC text by code point. Widths: the Helvetica table when `needsEmbeddedFont(text)` is false; otherwise Noto Sans Bold, then `OTHER_WIDTHS`, then 1000. Fill a line greedily; move back to the last allowed break (after a space, or beside a Han, kana or full-width character, and not before closing punctuation); if there is none, split where the line is full. On a cut, fill the second line again, by character, leaving room for "…". Trim spaces at line ends.
- [ ] **Step 4:** Run it and `tests/exit-form.test.mjs`. Expected: PASS.
- [ ] **Step 5: Commit** `Exit Form: one layout for the Remarks, 12 pt or two lines at 10 pt (#122)`.

### Task 5: The Exit Form PDF

**Files:**
- Modify: `src/exit-form.mjs`
- Test: `tests/exit-form.test.mjs`

**Interfaces:**
- Consumes: `FORM_FONTS`, `EXIT_FORM_LABELS`, `layoutRemarks`, `exitFormRemarks`.
- Produces:
  - `EXIT_FORM_LABEL_FONT = "src/fonts/exit-form-labels.ttf"`
  - `EXIT_FORM_FONTS = [latinBold, tc, sc]` (`FORM_FONTS` entries)
  - `exitFormMarks` as today, plus `name: "Taxpayer name"` on the taxpayer mark and `name: "Remarks", remarks: true` on the Remarks mark
  - `async exitFormFonts(marks, { fetchFont, fontkit }) -> { fontFiles: Uint8Array[], blanks: string[] }`
  - `withBlanks(marks, blanks) -> marks` without those named marks
  - `buildExitFormPdf({ PDFLib, fontkit, formBytes, labelFont, fontFiles = [], marks })`
  - `exitFormNeedsFont(marks)` now ignores `embedded` label marks. `exitFormFontFields` is removed.

- [ ] **Step 1: Tests first.** Update `filledPdf` and the other builders to pass `labelFont` and to use `exitFormFonts`. Then:
  - Convert "a remark too long for the line is cut at 6 pt…" to `"a remark too long for two lines is cut at 10 pt, in English and Chinese (#122)"`: the text drawn at y = 544.5 and y = 557 equals `layoutRemarks(text).lines`, every size is 10.
  - Convert "a wider remark is drawn whole and smaller" to `"a wider remark is drawn whole on two lines at 10 pt"`.
  - Convert "a name Helvetica can't draw is not bold…" to `"a name Helvetica can't draw is bold"`: every font used for `Nguyễn Chen` is Noto Sans Bold (read `BaseFont` as `tests/draft-14446-pdf.test.mjs` does). Add `"Chinese is regular beside bold Latin"` for `美 Chen`.
  - `"the labels need no large font"`: `exitFormFonts` for Mei Chen with English Remarks calls `fetchFont` zero times; the built page has all five rows' text.
  - `"only the fonts the values need"`: fetched URLs are `[latinBold]` for Nguyễn; `[latinBold, tc]` for 美; `[latinBold, tc, sc]` for 陈.
  - `"a failed font blanks the whole value"`: `fetchFont` rejects for TC. 美 Chen → `blanks` `["Taxpayer name"]`; `Mei Chen & 美 Wu` → the same, and the page has no "Mei"; Mei Chen with Chinese Remarks → `["Remarks"]` and "Mei Chen" is drawn; Nguyễn Chen with Chinese Remarks → `["Remarks"]` and the name is drawn.
  - `"after a failure no further font is fetched"`.
  - `"a character no font has prints as ?"`: "😀" in the Remarks, all fonts available → `blanks` is `[]` and the page has "?".
- [ ] **Step 2:** Run the file. Expected: the changed and new tests fail.
- [ ] **Step 3:** Implement. `exitFormFonts` walks `EXIT_FORM_FONTS` while a value that `needsEmbeddedFont` still has a character no loaded font has; on a rejection it stops and names the values that still have one. Labels use `labelFont` only. Call `patchSubsetPadding` once with `labelFont`, before the first subset embed. Draw the Remarks from `layoutRemarks` at its size: the last line at y = 557, the one before at y = 544.5. Apply `printable` per line. Other values keep shrinking to 6 pt.
- [ ] **Step 4:** Run `npm test`. Expected: PASS except `app.mjs` wiring checks owned by Task 6; list any.
- [ ] **Step 5:** Render one form with two-line Remarks and `Nguyễn Chen` to PNG in the scratchpad and look at it: the first line clears the dotted rule, the second sits on the Remarks rule.
- [ ] **Step 6: Commit** `Exit Form: small label font, bold values, blanks when a font fails (#122)`.

### Task 6: Making the form in the app, and the waiting tabs

**Files:**
- Modify: `src/app.mjs` (`writeTab`, `viewDraft`, `viewExitForm`, `showDraftLink`), `src/form-fonts.mjs`, `src/client-text.mjs`, `src/zh-hant.mjs` (generated)
- Test: `tests/form-fonts.test.mjs`, `tests/shell.test.mjs`

**Interfaces:**
- Produces:
  - `downloadMeter(say) -> (file) => void` in `src/form-fonts.mjs`: adds each file's `bytes` once and calls `say(mb)` when the total is 1,000,000 or more, with `mb = Math.round(total / 1_000_000)`.
  - `blanksText(blanks) -> string` in `src/exit-form.mjs`: "A font could not be downloaded, so this Exit Form has blanks. Write in by hand: Taxpayer name; Remarks."
  - Client text key `draft.preparing_fonts` with `{mb}` (English and 简体 from design D9).
  - `viewExitForm(reviewId, by, reuse = null)`: `reuse` is a tab to write into instead of opening one.
  - `exitFormMarksFor(record, review, state) -> marks | null` inside `app.mjs`: the marks `viewExitForm` builds today, moved out so Task 8 can use them.

- [ ] **Step 1: Failing tests:**
  - `"the meter speaks from 1 MB, with the sizes added up"`: `latin` alone says nothing; `sc` then `latin` says 6 then 7; the same file twice counts once.
  - `blanksText` for one and two names.
  - `shell.test.mjs`, run in the existing `downloadOfferHarness` sandbox with fakes for the tab and the build: with blanks and an open tab, the tab's body holds the sentence and two buttons, and `location` is unchanged; pressing "Open the form" sets a `blob:` address made at that moment; pressing "Try again" runs again without `window.open`; after the user changes, each closes the tab instead; with no tab, the offered link's text includes the sentence.
  - The text key exists in English and 简体, and `viewDraft` writes it.
- [ ] **Step 2:** Run both files. Expected: FAIL.
- [ ] **Step 3:** Implement. The tab's two buttons are real `button` elements made with `tab.document.createElement`, with listeners from this window. Pass `blanks` to `draftOffers.offer` and print the sentence after the link. A failed blank form or label font, or a build error, keeps today's texts and error notice.
- [ ] **Step 4:** `npm run build:hant`, then `npm run build:hant -- --check` and `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `Exit Form: say what to write in by hand when a font fails; waiting tabs announce downloads (#121, #122)`.

### Task 7: The Remarks preview

**Files:**
- Modify: `src/staff-views.mjs` (`reviewerForm`), `src/admin-views.mjs` (`returnExitFields`), `src/app.mjs` (input and change listeners, `restoreFormDrafts`, `clear-exit-group`), `src/exit-form-remarks.mjs`, `src/styles.css`
- Test: `tests/exit-form-remarks.test.mjs`, `tests/staff-views.test.mjs`, `tests/admin-views.test.mjs`, `tests/shell.test.mjs`

**Interfaces:**
- Consumes: `exitFormRemarks`, `localEntriesFrom`, `layoutRemarks`.
- Produces: `remarksPreview() -> string` (HTML, in `staff-views.mjs`): a `<div class="remarks-preview" data-remarks-preview hidden>` with the label "Prints on the Exit Form as:", `<p data-remarks-lines>` and `<p class="field-note" data-remarks-cut role="status">`.
- Produces: `paintRemarksPreview(box, values)` in `src/exit-form-remarks.mjs`: fills one box from raw form values. It uses only `querySelector`, `textContent`, `replaceChildren`, `hidden` and `ownerDocument.createElement`, so a fake element can test it.

- [ ] **Step 1: Failing tests:**
  - Both forms' HTML has exactly one `data-remarks-preview`, after the Remarks textarea.
  - `paintRemarksPreview`: empty values hide the box; "Bring the corrected W-2." gives one line and an empty warning; 2000 characters give two lines equal to `layoutRemarks` and the exact warning; SIT details with no Remarks still show; painting the same cut state again doesn't set the warning's `textContent` again.
  - `shell.test.mjs`: the preview is painted from the input listener, the change listener, `restoreFormDrafts` and `clear-exit-group`.
- [ ] **Step 2:** Run the four files. Expected: FAIL.
- [ ] **Step 3:** Implement. `syncRemarksPreview(form)` in `app.mjs` reads the values as the submit does (`formValuesWithLists`) and never calls `render`. Style: the page's note text, lines on separate rows, long words wrap on a phone.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `Remarks: show what the Exit Form will print and warn when it is cut (#122)`.

### Task 8: Loading ahead

**Files:**
- Modify: `src/form-fonts.mjs`, `src/app.mjs`
- Test: `tests/form-fonts.test.mjs`, `tests/shell.test.mjs`

**Interfaces:**
- Consumes: `fontLoader.load`, `draftFontsFor`, `exitFormFonts`, `exitFormMarksFor`.
- Produces: `preloadForm(answers) -> "zh-t" | "zh-s" | null`; `createPreloader({ idle, saveData, run }) -> (key, job) => void`, which runs each key's job at most once, when idle, and swallows failures.

- [ ] **Step 1: Failing tests:** `preloadForm` for `{ language: "cantonese" }` → zh-t; `mandarin` → zh-s; `{ language: "english", tp_first_name: "美" }` → zh-s; Chinese inside a household member → zh-s; `{ language: "english", tp_first_name: "Nguyễn" }` → null; empty or null answers → null. `createPreloader`: the same key runs once; `saveData` true runs nothing; a rejecting job raises nothing. `shell.test.mjs`: the call after a render is guarded by `isStaffWindow`.
- [ ] **Step 2:** Run them. Expected: FAIL.
- [ ] **Step 3:** Implement. At the end of `render`, for a staff window with a saved case: when `#case-panel-intake` is present and not hidden, key `<case id>|intake` loads `draftFontsFor(form).files` without the `ifMissing` ones; when a `[data-action="view-exit-form"]` has `getClientRects().length`, key `<case id>|<review id>` imports pdf-lib and runs `exitFormFonts(exitFormMarksFor(…), …)`, only when `exitFormNeedsFont(marks)`. `idle` is `requestIdleCallback`, or `setTimeout(…, 1000)` where it is missing. Don't use a language value that the catalogue doesn't have: check `LANGUAGE_CODES` first.
- [ ] **Step 4:** Run `npm test`. Expected: PASS.
- [ ] **Step 5: Commit** `Form fonts: staff windows load the likely ones ahead (#121)`.

### Task 9: Browser story, documents, full checks

**Files:**
- Modify: `tests/browser.mjs` (about lines 1542, 3010-3060, 3300-3400, 6841-7019, 7366-7394, and the Return to signing dialog near 7960), `docs/developer/backend.md`, `docs/developer/frontend.md`, `docs/developer/README.md`, `docs/setup.md`, `CLAUDE.md`

- [ ] **Step 1: Story, fonts.** The local server now serves the real files, so remove the jsDelivr routes. Fail the run on any request to another site for a font. Count requests under `/src/fonts/` instead:
  - English 14446 → none.
  - First 繁體 14446 with 美 → TC and Latin once each. With 陈 → only SC, because TC and Latin are kept. A repeat → none.
  - Wrong bytes: `caches.delete("vitally-fonts")`, route the Latin file to wrong bytes with status 200, and expect today's texts.
  - The staff English draft: count only requests made after the press, because the page may load fonts ahead.
- [ ] **Step 2: Story, Exit Form.** Change the class case's Remarks to "虛構備註" (search for other checks that read the old text first).
  - Wait until no font request is under way (the page may be loading ahead), clear the cache, route TC to wrong bytes → the tab names "Remarks"; "Open the form" gives a one-page PDF with the client's name; un-route, "Try again" → the full PDF in the same tab.
  - Keep the "could not be made" and Try again checks, now by routing `exit-form-pcdc.pdf` to wrong bytes with status 200.
- [ ] **Step 3: Story, Remarks.** In the reviewer questionnaire: type 300 characters → two preview lines ending in "…" and the warning; shorten → the warning goes. Force a redraw from the other window while the field has focus: text, caret and preview stay. Take a screenshot with the warning showing. In the Return to signing dialog: the same warning once.
- [ ] **Step 4: Documents.**
  - `backend.md`: the CSP item needs only the app's own site and the Supabase URL, and says `src/fonts/` must be published; add `build:fonts` to the build tools table and to the CI list; state the minimum browsers (Chrome 80, Firefox 113, Safari 16.4) for Chinese forms.
  - `frontend.md`: The Exit Form's Fonts, "What goes on it" and Tests; Chinese is regular weight on purpose (#122); the preview; loading ahead; the waiting tab. Correct its sentence that the debit date is 6.5 pt, which #281 changed to 9 pt.
  - `README.md` (developer): the new modules and `src/fonts/`. `setup.md`: `build:fonts` beside `build:hant`. `CLAUDE.md`: `npm run build:fonts -- --check` in the `checks` list and under Verification for label or font changes.
- [ ] **Step 5:** `git grep -n -i jsdelivr -- . ':!docs/superpowers' ':!openspec'`. Expected: nothing, except generic URLs in `site-root` and `site-watch` tests, which change to `https://example.org/`.
- [ ] **Step 6:** Run `npm test`, `npm run build:hant -- --check`, `npm run build:fonts -- --check`, `npx openspec validate --all`. Expected: all pass.
- [ ] **Step 7: Commit** `Story and documents for self-hosted form fonts and Exit Form Remarks (#121, #122)`.
- [ ] **Step 8:** Push the branch and run `gh workflow run ci.yml --ref self-host-form-fonts`; wait at most 30 minutes per check. All jobs must pass on the final commit. On a failure, read its log first. Look at the preview, blanks-tab and Exit Form screenshots. Record the test count on `main` and on the branch for the PR.
