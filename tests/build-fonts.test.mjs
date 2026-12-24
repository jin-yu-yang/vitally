import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import fontkit from "@pdf-lib/fontkit";
import { PDFDocument, StandardFonts } from "pdf-lib";
import { buildFonts } from "../tools/build-fonts.mjs";
import { WIN_ANSI_CODE_POINTS } from "../src/draft-pdf.mjs";
import { EXIT_FORM_LABELS, labelText } from "../src/exit-form-labels.mjs";
import { HELVETICA_BOLD, NOTO_SANS_BOLD, OTHER_WIDTHS } from "../src/exit-form-widths.mjs";
import { FORM_FONTS } from "../src/form-fonts.mjs";
import { LOCAL_TYPES } from "../src/questionnaires.mjs";
import { fontBytes } from "./support/form-fonts.mjs";

const committed = (path) => readFile(new URL(`../${path}`, import.meta.url));

// A width table is { width: the characters that wide }; this is character → width.
function widthsOf(table) {
  const out = new Map();
  for (const [width, characters] of Object.entries(table))
    for (const ch of characters) {
      assert.ok(!out.has(ch), `U+${ch.codePointAt(0).toString(16)} is listed twice`);
      out.set(ch, Number(width));
    }
  return out;
}

test("the label font has every label character", async () => {
  for (const label of [...Object.values(EXIT_FORM_LABELS), ...LOCAL_TYPES.map(([type]) => type)])
    assert.ok(labelText().includes(label), label);
  const bytes = await committed("src/fonts/exit-form-labels.ttf");
  const font = fontkit.create(bytes);
  for (const ch of labelText()) assert.ok(font.hasGlyphForCodePoint(ch.codePointAt(0)), ch);
  assert.ok(bytes.length < 30_000, `${bytes.length} bytes`);
});

test("the committed files are what the script builds", async () => {
  const { labelFont, widths } = await buildFonts();
  assert.ok((await committed("src/fonts/exit-form-labels.ttf")).equals(labelFont), "exit-form-labels.ttf");
  assert.equal(await readFile(new URL("../src/exit-form-widths.mjs", import.meta.url), "utf8"), widths);
});

test("the widths file holds no raw control or invisible formatting character", async () => {
  const text = await readFile(new URL("../src/exit-form-widths.mjs", import.meta.url), "utf8");
  const raw = [...text].filter((ch) => ch !== "\n" && /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(ch));
  assert.deepEqual([...new Set(raw)].map((ch) => `U+${ch.codePointAt(0).toString(16)}`), []);
});

test("the widths are the fonts' own", async () => {
  for (const table of [HELVETICA_BOLD, NOTO_SANS_BOLD, OTHER_WIDTHS]) assert.ok(Object.isFrozen(table));
  const [helveticaWidths, boldWidths, otherWidths] = [HELVETICA_BOLD, NOTO_SANS_BOLD, OTHER_WIDTHS].map(widthsOf);

  // One character at a time: pdf-lib's width of a longer text is kerned, its drawing is not.
  const helvetica = await (await PDFDocument.create()).embedFont(StandardFonts.HelveticaBold);
  assert.equal(helveticaWidths.size, WIN_ANSI_CODE_POINTS.size);
  for (const cp of WIN_ANSI_CODE_POINTS) {
    const ch = String.fromCodePoint(cp);
    assert.equal(helveticaWidths.get(ch), helvetica.widthOfTextAtSize(ch, 1000), `U+${cp.toString(16)}`);
  }

  const bold = fontkit.create(await fontBytes(FORM_FONTS.latinBold));
  for (const ch of "ễŁćAa1 ")
    assert.equal(boldWidths.get(ch), (bold.glyphForCodePoint(ch.codePointAt(0)).advanceWidth * 1000) / bold.unitsPerEm, ch);
  assert.equal(boldWidths.get("⃝") ?? otherWidths.get("⃝"), 0);
  for (const widths of [helveticaWidths, boldWidths, otherWidths]) assert.ok(!widths.has("美"));
  for (const ch of otherWidths.keys()) assert.ok(!bold.hasGlyphForCodePoint(ch.codePointAt(0)), ch);
  for (const width of otherWidths.values()) assert.notEqual(width, 1000);
});
