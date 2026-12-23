## 1. Fonts in the repository

- [x] 1.1 Commit the four gzip'd fonts and the OFL texts in `src/fonts/`, and `src/form-fonts.mjs`'s `FORM_FONTS` with URL, SHA-256 of the decompressed font and committed size
- [x] 1.2 Point `DRAFT_FONTS` at them; remove `DRAFT_FONT_FIXTURES`; tests read the committed files through `tests/support/form-fonts.mjs`; remove the three `@expo-google-fonts` packages
- [x] 1.3 Serve the font files from `server.mjs` by exact name, with tests

## 2. The loader

- [x] 2.1 `createFontLoader`: decompress when gzip'd, SHA-256 on the decompressed bytes, shared downloads, 30-second stall limit
- [x] 2.2 Keep fonts in Cache Storage by hash; drop damaged and outdated entries; work without Cache Storage
- [x] 2.3 Use the loader for the drafts and the editing copy in `app.mjs`; fetch the optional fonts of a chain one at a time

## 3. Label font and widths

- [ ] 3.1 `src/exit-form-labels.mjs` and `npm run build:fonts`, which writes `src/fonts/exit-form-labels.ttf` and `src/exit-form-widths.mjs`; `--check`
- [ ] 3.2 Tests: every label character is in the font; widths equal the fonts' own; add `--check` to CI's `checks` job

## 4. Remarks layout

- [ ] 4.1 `src/exit-form-remarks.mjs`: `exitFormRemarks`, `localEntriesFrom` and `layoutRemarks`, with tests

## 5. The Exit Form PDF

- [ ] 5.1 Draw labels with the label font, values with Helvetica Bold or the Noto Sans Bold chain, and Remarks with `layoutRemarks`
- [ ] 5.2 `exitFormFonts` and `withBlanks`: load only what the values need; blank a value whose font failed

## 6. Making the form in the app

- [ ] 6.1 `viewExitForm` uses the label font, the chain and the blanks tab with "Open the form" and "Try again"; the blocked-tab link carries the sentence
- [ ] 6.2 The waiting tabs announce font downloads; new client text in English and 简体; rebuild 繁體

## 7. The Remarks preview

- [ ] 7.1 Preview and warning under both Remarks boxes, filled on input and after each render

## 8. Loading ahead

- [ ] 8.1 `preloadForm` and the idle preload for the Intake answers tab and the Exit Form button

## 9. Browser story and documents

- [ ] 9.1 Update the story: fonts from the local server, the cache, the blanks tab and retry, a real failure, the preview and warning
- [ ] 9.2 Update `backend.md` (remove the jsDelivr exception), `frontend.md`, the developer `README.md`, `setup.md` and `CLAUDE.md`
- [ ] 9.3 Full checks and a CI run on the final commit; review the printed form and the preview in the screenshots
