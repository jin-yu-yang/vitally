// The draft Form 13614-C, part two: the PDF, built in the browser from the
// boxes `draft-form.mjs` chose (spec 2026-10-04 §7). pdf-lib and fontkit are
// passed in, never imported, so this module loads with the page while the
// libraries (src/vendor/pdf-lib.mjs) and the fonts load only when the draft is
// asked for. The PDF never leaves the browser.
import { allShadedNames, shadedFieldsFor, shadedName, shadedNames, shadedPrint } from "./shaded-fields.mjs";

// ---------------------------------------------------------------------------
// Fonts (Task 1's decision: docs/superpowers/notes/2026-10-04-draft-font-spike.md)
// ---------------------------------------------------------------------------

// The downloaded fonts. Each file is fetched in full when it is fetched at all.
const NOTO_SANS_SC = { url: "https://cdn.jsdelivr.net/npm/@expo-google-fonts/noto-sans-sc@0.4.3/400Regular/NotoSansSC_400Regular.ttf",
  sha256: "d45f67f0a7c0ca3f256950777ce6a61cc7ce5f9696d02900cbbaac25f8aa7d16" };   // 10,559,284 bytes
const NOTO_SANS_TC = { url: "https://cdn.jsdelivr.net/npm/@expo-google-fonts/noto-sans-tc@0.4.3/400Regular/NotoSansTC_400Regular.ttf",
  sha256: "add35d53f70727657b4509531677c4e3712b67df3d54661efdee5d3a0c16d954" };   //  7,109,460 bytes
const NOTO_SANS = { url: "https://cdn.jsdelivr.net/npm/@expo-google-fonts/noto-sans@0.4.2/400Regular/NotoSans_400Regular.ttf",
  sha256: "fe8c022f48d8dd29f17b744d16f9346f4357e16f7d4f7be58b000ae7c291b614" };   //    629,024 bytes

// One entry per Chinese form: `files` in fallback order. For each character the first file whose
// cmap has the glyph is used (Latin falls to the last file only where the CJK fonts lack it:
// Ł ł Ż ż ć ą ę š č ... ). The 繁體 chain has SC between TC and Latin, for the simplified
// characters a client may type that TC lacks (陈 张 刘 …, issue #81): what the client typed is
// printed as typed, never converted. SC is `ifMissing`: draftFontFiles fetches it only when
// the other files lack a character the draft prints.
export const DRAFT_FONTS = {
  "zh-s": { files: [NOTO_SANS_SC, NOTO_SANS] },
  "zh-t": { files: [NOTO_SANS_TC, { ...NOTO_SANS_SC, ifMissing: true }, NOTO_SANS] },
};
export const CJK_DRAW = "runs";

// The byte-identical copies npm installs (exact-version devDependencies), so
// tests read the fonts offline: unit tests from these paths, the browser
// story by serving them for the CDN URLs. jsDelivr serves the npm tarball.
export const DRAFT_FONT_FIXTURES = {
  "https://cdn.jsdelivr.net/npm/@expo-google-fonts/noto-sans-sc@0.4.3/400Regular/NotoSansSC_400Regular.ttf":
    { package: "@expo-google-fonts/noto-sans-sc", version: "0.4.3",
      path: "node_modules/@expo-google-fonts/noto-sans-sc/400Regular/NotoSansSC_400Regular.ttf",
      sha256: "d45f67f0a7c0ca3f256950777ce6a61cc7ce5f9696d02900cbbaac25f8aa7d16" },
  "https://cdn.jsdelivr.net/npm/@expo-google-fonts/noto-sans-tc@0.4.3/400Regular/NotoSansTC_400Regular.ttf":
    { package: "@expo-google-fonts/noto-sans-tc", version: "0.4.3",
      path: "node_modules/@expo-google-fonts/noto-sans-tc/400Regular/NotoSansTC_400Regular.ttf",
      sha256: "add35d53f70727657b4509531677c4e3712b67df3d54661efdee5d3a0c16d954" },
  "https://cdn.jsdelivr.net/npm/@expo-google-fonts/noto-sans@0.4.2/400Regular/NotoSans_400Regular.ttf":
    { package: "@expo-google-fonts/noto-sans", version: "0.4.2",
      path: "node_modules/@expo-google-fonts/noto-sans/400Regular/NotoSans_400Regular.ttf",
      sha256: "fe8c022f48d8dd29f17b744d16f9346f4357e16f7d4f7be58b000ae7c291b614" },
};

/** The font entry a form uses: the English and Simplified forms the Simplified font, Traditional its own. */
export const draftFontsFor = (form) => (form === "zh-t" ? DRAFT_FONTS["zh-t"] : DRAFT_FONTS["zh-s"]);

/**
 * fontkit 1.1.1's TrueType subsetter copies each glyph record unpadded and
 * then writes a short `loca`, so a record of odd length shifts every later
 * glyph and about half of them come out corrupt (drawn as nothing). Pad every
 * subset record to a multiple of 4. Depends on fontkit 1.1.1 internals, which
 * is why the version is pinned; tests/draft-pdf.test.mjs fails if it stops
 * working. It patches the shared `TTFSubset` prototype of this fontkit copy,
 * so every TrueType font embedded afterwards is padded; calling it again is
 * harmless. Call it once, before the first `embedFont(…, { subset: true })`.
 */
export function patchSubsetPadding(fontkit, anyTtfBytes) {
  const P = Object.getPrototypeOf(fontkit.create(anyTtfBytes).createSubset());
  if (P.__padded) return;
  const orig = P._addGlyph;
  P._addGlyph = function (gid) {
    const r = orig.call(this, gid);
    const i = this.glyf.length - 1, b = this.glyf[i], pad = (4 - (b.length % 4)) % 4;
    // `b.constructor` is the Buffer class bundled inside fontkit: a plain
    // Uint8Array makes its encoder throw.
    if (pad) { this.glyf[i] = b.constructor.concat([b, b.constructor.alloc(pad)]); this.offset += pad; }
    return r;
  };
  P.__padded = true;
}

// ---------------------------------------------------------------------------
// What Helvetica can print
// ---------------------------------------------------------------------------

// WinAnsi: what pdf-lib's standard Helvetica can encode (the test compares
// this with Helvetica's own character set).
export const WIN_ANSI_CODE_POINTS = new Set([
  ...Array.from({ length: 0x7f - 0x20 }, (_, i) => 0x20 + i),
  ...Array.from({ length: 0x100 - 0xa0 }, (_, i) => 0xa0 + i),
  0x152, 0x153, 0x160, 0x161, 0x178, 0x17d, 0x17e, 0x192, 0x2c6, 0x2dc,
  0x2013, 0x2014, 0x2018, 0x2019, 0x201a, 0x201c, 0x201d, 0x201e, 0x2020, 0x2021,
  0x2022, 0x2026, 0x2030, 0x2039, 0x203a, 0x20ac, 0x2122,
]);
// Line breaks and tabs are layout, never printed characters.
const LAYOUT = new Set([0x09, 0x0a, 0x0d]);

/** True when any character of `text` is one Helvetica can't encode (Chinese, "ễ", "Ł", …). */
export function needsEmbeddedFont(text) {
  for (const ch of String(text ?? "").normalize("NFC")) {
    const cp = ch.codePointAt(0);
    if (!WIN_ANSI_CODE_POINTS.has(cp) && !LAYOUT.has(cp)) return true;
  }
  return false;
}

// Form 15080's boxes (draftFields' `consentFields`): blank unless `consentPage`.
// Taken from the map, never from a name: the 2026 forms call them page1[1].…,
// page7[0].… or page6[0].….
const consentHeld = (fields, name) => !fields?.consentPage && (fields?.consentFields ?? []).includes(name);
/** The values that will be printed (Form 15080 only with consent). */
const printedValues = (fields) => [
  ...Object.entries(fields?.text ?? {})
    .filter(([name]) => !consentHeld(fields, name))
    .map(([, value]) => value),
  fields?.comments ?? "",
  ...(fields?.notes ?? []).map((note) => note.text),
];

/** Whether these draft fields need the downloaded font at all. */
export const fieldsNeedFont = (fields) => printedValues(fields).some(needsEmbeddedFont);

/**
 * The bytes of `entry.files` (draftFontsFor's entry) this draft needs, in the
 * entry's order. Files are fetched with `fetchFont(file)`, together; a file
 * marked `ifMissing` is fetched afterwards, and only when the others lack some
 * character of a value that will be drawn in the downloaded fonts. Call it only
 * when fieldsNeedFont(fields).
 */
export async function draftFontFiles(entry, fields, { fetchFont, fontkit }) {
  const fetchAll = (files) => Promise.all(files.map(async (file) => [file, await fetchFont(file)]));
  const got = new Map(await fetchAll(entry.files.filter((file) => !file.ifMissing)));
  const optional = entry.files.filter((file) => file.ifMissing);
  if (optional.length) {
    const loaded = [...got.values()].map((bytes) => fontkit.create(bytes));
    const missing = printedValues(fields).filter(needsEmbeddedFont).some((value) =>
      [...String(value).normalize("NFC")].some((ch) => {
        const cp = ch.codePointAt(0);
        return !LAYOUT.has(cp) && !loaded.some((font) => font.hasGlyphForCodePoint(cp));
      }));
    if (missing) for (const [file, bytes] of await fetchAll(optional)) got.set(file, bytes);
  }
  return entry.files.filter((file) => got.has(file)).map((file) => got.get(file));
}

const charSets = new WeakMap();
const charSetOf = (font) => {
  if (!charSets.has(font)) charSets.set(font, new Set(font.getCharacterSet()));
  return charSets.get(font);
};

/**
 * The text as these fonts can print it: a character no font has is tried
 * without its accents ("ễ" → "e"), and otherwise printed as "?". Never throws.
 * `font` is one embedded font or a list of them (any of them may print a
 * character). Line breaks pass through.
 */
export function printable(text, font) {
  const fonts = (Array.isArray(font) ? font : [font]).filter(Boolean);
  const sets = fonts.map(charSetOf);
  const has = (cp) => sets.some((set) => set.has(cp));
  let out = "";
  for (const ch of String(text ?? "").normalize("NFC")) {
    const cp = ch.codePointAt(0);
    if (cp === 0x0a || has(cp)) {
      out += ch;
      continue;
    }
    const bare = ch.normalize("NFD").replace(/\p{M}/gu, "");
    if (bare && [...bare].every((c) => has(c.codePointAt(0)))) out += bare;
    else if (!/^\p{M}$/u.test(ch)) out += "?";
  }
  return out;
}

// The ruled lines of page 5 (Additional Notes/Comments) when `fields` doesn't
// list them (`commentLines`, per form and tax year in draft-form.mjs): the
// Rev. 10-2025 rules, every 18 pt from y = 558 down. Each line of comments
// sits 2 pt above its rule.
const RULED = { firstBaseline: 560, pitch: 18 };
// The PDF's own lines when `fields.words` has none (draft-form.mjs gives them in the form's language).
const ENGLISH_WORDS = Object.freeze({
  continuedTitle: "Additional comments (continued)",
  continuedOn: "(continued on page {page})",
  notice: "Some characters could not be printed. The online answers have them in full.",
});
const CONTINUED_TITLE_SIZE = 14;
const STAMP_SIZE = 9;
const DARK_RED = [0.55, 0, 0];

// ---------------------------------------------------------------------------
// Layout helpers
// ---------------------------------------------------------------------------

const oneLine = (value) => String(value ?? "").replace(/[\s\p{Cc}]+/gu, " ").trim();
const cleanComments = (value) =>
  String(value ?? "")
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, " ")
    .replace(/[^\P{Cc}\n]/gu, "")
    .trim();

/** The font size in the field's /DA (widget first, then field), or 10. */
function fontSizeOf(field) {
  const widget = field.acroField.getWidgets()[0];
  const da = widget?.getDefaultAppearance?.() ?? field.acroField.getDefaultAppearance() ?? "";
  const match = /(\d*\.?\d+)\s+Tf/.exec(da);
  const size = match ? Number(match[1]) : 0;
  return size > 0 ? size : 10;
}

/** Sets the size in the field's and its widget's /DA, for a value too wide for its box. */
function setFontSize(field, size) {
  const swap = (da) => (da && /\d*\.?\d+\s+Tf/.test(da) ? da.replace(/\d*\.?\d+(\s+Tf)/, `${size}$1`) : da);
  const widget = field.acroField.getWidgets()[0];
  const own = widget?.getDefaultAppearance?.();
  if (own) widget.setDefaultAppearance(swap(own));
  const shared = field.acroField.getDefaultAppearance();
  if (shared) field.acroField.setDefaultAppearance(swap(shared));
}

const borderOf = (widget) => widget.getBorderStyle()?.getWidth() ?? 0;

/** Characters measured one at a time, as they are drawn (no kerning), with a cache. */
function measurer(fontFor, size) {
  const cache = new Map();
  const charWidth = (ch) => {
    if (!cache.has(ch)) cache.set(ch, fontFor(ch).widthOfTextAtSize(ch, size));
    return cache.get(ch);
  };
  return (text) => {
    let width = 0;
    for (const ch of text) width += charWidth(ch);
    return width;
  };
}

// A CJK character (or full-width form) may start a new line anywhere; other
// text breaks at spaces, or by characters when one word is wider than a line.
const CJK = "\\u2E80-\\u2FFF\\u3000-\\u9FFF\\uAC00-\\uD7AF\\uF900-\\uFAFF\\uFE30-\\uFE4F\\uFF00-\\uFFEF\\u{20000}-\\u{3FFFF}";
const TOKENS = new RegExp(`\\s+|[${CJK}]|[^\\s${CJK}]+`, "gu");

/** Greedy wrapping of one paragraph into lines no wider than `max`. */
function wrap(paragraph, widthOf, max) {
  if (paragraph === "") return [""];
  const lines = [];
  let line = "";
  const push = () => {
    lines.push(line.replace(/\s+$/u, ""));
    line = "";
  };
  const place = (token) => {
    // A token wider than a whole line is cut by characters.
    for (const ch of token) {
      if (line !== "" && widthOf(line + ch) > max) push();
      line += ch;
    }
  };
  for (const token of paragraph.match(TOKENS) ?? []) {
    if (/^\s+$/u.test(token)) {
      if (line !== "") line += token;
      continue;
    }
    if (widthOf(line + token) <= max) line += token;
    else if (line.replace(/\s+$/u, "") === "") {
      line = "";
      place(token);
    } else {
      push();
      if (widthOf(token) <= max) line = token;
      else place(token);
    }
  }
  if (line !== "" || lines.length === 0) push();
  return lines;
}

/**
 * The page a field is on, from the PDF itself: its first widget's /P, else the
 * page whose /Annots holds the widget. Never from the field's name (2026's
 * `page1[1].` and `page7[0].` sit on the sixth page). `field` is a field or
 * its full name.
 */
export function fieldPage(pdfDoc, field) {
  const found = typeof field === "string" ? pdfDoc.getForm().getField(field) : field;
  const widget = found.acroField.getWidgets()[0];
  const pages = pdfDoc.getPages();
  const ref = widget.P();
  const byRef = ref && pages.find((page) => page.ref === ref);
  if (byRef) return byRef;
  const ownRef = pdfDoc.context.getObjectRef(widget.dict);
  const byAnnots = pages.find((page) => {
    const annots = page.node.Annots();
    return annots?.asArray().some((entry) => entry === ownRef || pdfDoc.context.lookup(entry) === widget.dict);
  });
  if (!byAnnots) throw new Error(`No page holds the field ${found.getName()}`);
  return byAnnots;
}

// ---------------------------------------------------------------------------
// The builder
// ---------------------------------------------------------------------------

/**
 * Builds the draft. `fields` is `draftFields(…)`'s result; `fontFiles` the
 * bytes of `draftFontsFor(form).files`, in order (read only when some value
 * needs them); `stamp` the "DRAFT – …" line; `fileName` the document title.
 * Returns the PDF's bytes. `editing` ({ keep, values, keywords }) makes the
 * preparer's editing copy: every field not in `keep` is flattened, and the
 * ones in `keep` stay live and hold `values` (see buildEditingCopy).
 */
export async function buildDraftPdf({
  PDFLib, fontkit, formBytes, fontFiles = [], fields, stamp = "", fileName = "13614-C-draft.pdf", flatten = true,
  editing = null,
}) {
  const { PDFDocument, StandardFonts, rgb } = PDFLib;
  const doc = await PDFDocument.load(formBytes);
  doc.registerFontkit(fontkit);
  const helvetica = await doc.embedFont(StandardFonts.Helvetica);
  const color = rgb(0, 0, 0);

  // The downloaded fonts, only when some printed value needs them.
  const fonts = [];
  if (fieldsNeedFont(fields)) {
    if (!fontFiles || fontFiles.length === 0) throw new Error("The draft needs its font files.");
    // Any TrueType file reaches the shared prototype; the last is the small
    // Latin one, so the 10 MB CJK file is not parsed an extra time for it.
    patchSubsetPadding(fontkit, fontFiles.at(-1));
    for (const bytes of fontFiles) fonts.push(await doc.embedFont(bytes, { subset: true }));
  }
  // The first font that has the character draws it (printable() made sure one does).
  const fontFor = (ch) => fonts.find((font) => charSetOf(font).has(ch.codePointAt(0))) ?? fonts[0];

  /** Draws text in runs of one font each, starting at (x, y). */
  const drawRuns = (page, text, x, y, size) => {
    let run = "";
    let runFont = null;
    const flush = () => {
      if (run === "") return;
      page.drawText(run, { x, y, size, font: runFont, color });
      x += runFont.widthOfTextAtSize(run, size);
      run = "";
    };
    for (const ch of text) {
      const font = fontFor(ch);
      if (font !== runFont) {
        flush();
        runFont = font;
      }
      run += ch;
    }
    flush();
  };
  /** One line in Helvetica if it can, otherwise in runs of the downloaded fonts. */
  const drawLine = (page, line, x, y, size) => {
    if (line.text === "") return;
    if (line.runs) drawRuns(page, line.text, x, y, size);
    else page.drawText(line.text, { x, y, size, font: helvetica, color });
  };

  const form = doc.getForm();
  const pages = doc.getPages();
  const pageOf = (name) => fieldPage(doc, name);
  const pageNumberOf = (name) => pages.indexOf(pageOf(name)) + 1;
  const commentsName = fields?.commentsField ?? null;
  const later = []; // drawn after flattening, so no field appearance covers it
  let lost = false;

  // Single-line boxes.
  for (const [name, raw] of Object.entries(fields?.text ?? {})) {
    if (name === commentsName) continue;
    if (consentHeld(fields, name)) continue; // Form 15080 stays blank without consent
    const value = oneLine(raw);
    if (value === "") continue;
    const field = form.getTextField(name);
    const widget = field.acroField.getWidgets()[0];
    const rect = widget.getRectangle();
    const size = fontSizeOf(field);
    const room = rect.width - 2 * (borderOf(widget) + 1) - 2;
    if (!needsEmbeddedFont(value)) {
      field.setText(value);
      const width = measurer(() => helvetica, size)(value);
      if (width > room) setFontSize(field, Math.max(4, Math.floor((size * room * 10) / width) / 10));
      continue;
    }
    // CJK_DRAW = "runs": one field appearance can use only one font, and no
    // one file covers every character, so the text is drawn on the page.
    const shown = printable(value, fonts);
    if (shown !== value.normalize("NFC")) lost = true;
    const width = measurer(fontFor, size)(shown);
    const fitted = width > room ? Math.max(4, (size * room) / width) : size;
    const x = rect.x + borderOf(widget) + 2;
    const y = rect.y + Math.max(1.5, (rect.height - fitted * 0.7) / 2);
    const page = pageOf(name); // now: flattening removes the field
    later.push(() => drawRuns(page, shown, x, y, fitted));
  }

  for (const name of fields?.checks ?? []) form.getCheckBox(name).check();

  // The editing copy's stored values, live on the fields it keeps. Text a
  // standard font can encode is set the usual way; anything else (Chinese)
  // goes in as the field's /V with no appearance, after the appearances are
  // made, and the viewer makes it (NeedAppearances).
  const viewerDraws = [];
  if (editing) {
    for (const field of shadedFieldsFor(editing.taxYear)) {
      const value = editing.values?.[field.key];
      if (value === undefined || value === null || value === false || value === "") continue;
      const name = shadedName(field.key, "en", editing.taxYear);
      if (field.kind === "box") {
        form.getCheckBox(name).check();
        continue;
      }
      const text = shadedPrint(field.key, value).replace(/\r\n?/g, "\n");
      if (needsEmbeddedFont(text)) viewerDraws.push([name, text]);
      else form.getTextField(name).setText(text);
    }
  }

  // Additional Comments: wrapped to the box's width at its font size and
  // written on its ruled lines; what doesn't fit continues on plain pages
  // after the form. Nothing is cut off. The text is drawn on the page rather
  // than set as the field's value, because a field's appearance can neither
  // mix fonts nor follow the ruling.
  // The PDF's own lines in the form's language. Without the downloaded fonts
  // (comments and answers all Latin, so none was fetched) a Chinese line
  // can't be drawn, and the English one is used instead.
  const words = Object.fromEntries(Object.entries(ENGLISH_WORDS).map(([key, english]) => {
    const own = fields?.words?.[key] ?? english;
    return [key, needsEmbeddedFont(own) && fonts.length === 0 ? english : own];
  }));
  // The shaded notes: each is wrapped in its own box, with the same wrapping
  // and drawing as Additional Comments. What doesn't fit goes ahead of the
  // comments under "Continued from page <n>, <block> notes:", and from there
  // onto continued pages like any comment.
  const continuations = [];
  for (const note of fields?.notes ?? []) {
    const text = cleanComments(note.text);
    if (text === "") continue;
    if (needsEmbeddedFont(text) && printable(text, fonts) !== text.normalize("NFC")) lost = true;
    const field = form.getTextField(note.name);
    const widget = field.acroField.getWidgets()[0];
    const rect = widget.getRectangle();
    const size = fontSizeOf(field);
    const border = borderOf(widget);
    const x = rect.x + border + 2;
    const maxWidth = rect.width - 2 * (border + 2);
    const pitch = size * 1.2;
    const capacity = Math.max(1, Math.floor((rect.height - 2 * (border + 2)) / pitch));
    const helveticaWidth = measurer(() => helvetica, size);
    const runsWidth = fonts.length ? measurer(fontFor, size) : null;
    const paragraphs = text.split("\n").map((paragraph) => (needsEmbeddedFont(paragraph) ? printable(paragraph, fonts) : paragraph));
    const wrapped = [];
    paragraphs.forEach((paragraph, index) => {
      const runs = needsEmbeddedFont(paragraph);
      let pos = 0;
      for (const line of wrap(paragraph, runs ? runsWidth : helveticaWidth, maxWidth)) {
        while (/\s/u.test(paragraph[pos] ?? "")) pos += 1;
        pos += line.length; // wrap() only drops spaces at a line's ends
        wrapped.push({ text: line, runs, index, pos });
      }
    });
    const inBox = wrapped.slice(0, capacity);
    const page = pageOf(note.name);
    const top = rect.y + rect.height - border - 2 - size;
    later.push(() => inBox.forEach((line, k) => drawLine(page, line, x, top - k * pitch, size)));
    if (wrapped.length > capacity) {
      const last = wrapped[capacity - 1];
      const rest = [paragraphs[last.index].slice(last.pos), ...paragraphs.slice(last.index + 1)];
      if (rest[0].trim() === "") rest.shift();
      continuations.push(`Continued from page ${pageNumberOf(note.name)}, ${note.block} notes:\n${rest.join("\n")}`);
    }
  }

  let comments = [...continuations, cleanComments(fields?.comments)].filter((part) => part !== "").join("\n\n");
  if (needsEmbeddedFont(comments) && printable(comments, fonts) !== comments.normalize("NFC")) lost = true;
  if (lost) comments = [comments, words.notice].filter(Boolean).join("\n\n");
  if (comments !== "") {
    // The 14446 has no Additional Comments: with every character printable
    // there is nothing to write, and otherwise the notice has nowhere to go.
    if (!commentsName || !form.getFieldMaybe(commentsName))
      throw new Error("Some characters can't be printed, and this form has no Additional Comments field for the notice.");
    const field = form.getTextField(commentsName);
    const widget = field.acroField.getWidgets()[0];
    const rect = widget.getRectangle();
    const size = fontSizeOf(field);
    const x = rect.x + borderOf(widget) + 2;
    const maxWidth = rect.width - 2 * (borderOf(widget) + 2);
    const helveticaWidth = measurer(() => helvetica, size);
    const runsWidth = fonts.length ? measurer(fontFor, size) : null;
    const lines = comments.split("\n").flatMap((paragraph) => {
      const runs = needsEmbeddedFont(paragraph);
      const text = runs ? printable(paragraph, fonts) : paragraph;
      return wrap(text, runs ? runsWidth : helveticaWidth, maxWidth).map((line) => ({ text: line, runs }));
    });
    const baselines = fields?.commentLines?.length
      ? fields.commentLines
      : Array.from({ length: Math.floor((RULED.firstBaseline - rect.y) / RULED.pitch) + 1 }, (_, k) => RULED.firstBaseline - k * RULED.pitch);
    const capacity = baselines.length;
    let inBox = lines;
    let overflow = [];
    if (lines.length > capacity) {
      const next = doc.getPageCount() + 1;
      const marker = words.continuedOn.replace("{page}", String(next));
      const runs = needsEmbeddedFont(marker);
      inBox = [...lines.slice(0, capacity - 1), { text: runs ? printable(marker, fonts) : marker, runs }];
      overflow = lines.slice(capacity - 1);
    }
    const page5 = pageOf(commentsName);
    later.push(() =>
      inBox.forEach((line, k) => drawLine(page5, line, x, baselines[k], size)));
    // The continued pages: plain text, the same size as page 5 and the same width as the box.
    const [width, height] = [page5.getWidth(), page5.getHeight()];
    const pitch = size * 1.5;
    while (overflow.length) {
      const page = doc.addPage([width, height]);
      const title = words.continuedTitle;
      const runs = needsEmbeddedFont(title);
      drawLine(page, { text: runs ? printable(title, fonts) : title, runs }, x, height - 40, CONTINUED_TITLE_SIZE);
      for (let y = height - 40 - 14 - pitch; overflow.length && y >= 30; y -= pitch)
        drawLine(page, overflow.shift(), x, y, size);
    }
  }

  form.updateFieldAppearances(helvetica);
  if (editing) {
    partialFlatten(PDFLib, form, editing.keep);
    const { PDFName, PDFHexString, PDFBool } = PDFLib;
    for (const [name, text] of viewerDraws) {
      const field = form.getTextField(name);
      field.acroField.dict.set(PDFName.of("V"), PDFHexString.fromText(text));
      for (const widget of field.acroField.getWidgets()) widget.dict.delete(PDFName.of("AP"));
    }
    if (viewerDraws.length) doc.catalog.lookup(PDFName.of("AcroForm")).set(PDFName.of("NeedAppearances"), PDFBool.True);
    doc.setKeywords(editing.keywords ?? []);
  } else if (flatten) form.flatten({ updateFieldAppearances: false });
  for (const draw of later) draw();

  // The stamp, at the top margin of every page, continued pages included.
  const shownStamp = printable(oneLine(stamp), helvetica);
  if (shownStamp !== "") {
    const stampWidth = helvetica.widthOfTextAtSize(shownStamp, STAMP_SIZE);
    for (const page of doc.getPages())
      page.drawText(shownStamp, {
        x: (page.getWidth() - stampWidth) / 2,
        y: page.getHeight() - 11,
        size: STAMP_SIZE,
        font: helvetica,
        color: rgb(...DARK_RED),
      });
  }

  doc.setTitle(fileName, { showInWindowTitleBar: true });
  return doc.save({ updateFieldAppearances: !editing }); // the editing copy's /V text has no appearance by design
}

// ---------------------------------------------------------------------------
// The editing copy and the reader for a filled copy
// ---------------------------------------------------------------------------

/**
 * pdf-lib 1.17.1's PDFForm.flatten, for every field whose full name is not in
 * `keep`: each widget's appearance is drawn on its page, then the field is
 * removed. (findWidgetPage and findWidgetAppearanceRef are what flatten itself
 * calls; they are public in JavaScript and private only in the types.)
 */
function partialFlatten(PDFLib, form, keep) {
  const { pushGraphicsState, popGraphicsState, translate, drawObject, rotateInPlace } = PDFLib;
  for (const field of form.getFields()) {
    if (keep.has(field.getName())) continue;
    for (const widget of field.acroField.getWidgets()) {
      const page = form.findWidgetPage(widget);
      const appearance = form.findWidgetAppearanceRef(field, widget);
      const key = page.node.newXObject("FlatWidget", appearance);
      const rect = widget.getRectangle();
      page.pushOperators(
        pushGraphicsState(),
        translate(rect.x, rect.y),
        ...rotateInPlace({ ...rect, rotation: 0 }),
        drawObject(key),
        popGraphicsState(),
      );
    }
    form.removeField(field);
  }
}

/**
 * The English 13614-C of the case's tax year for the case's preparer: the
 * client's answers drawn as in the draft, with only that year's shaded fields
 * left fillable (106 for 2025, 103 for 2026) and holding `shaded` (the stored
 * values; a key of another year is left out). `formBytes` is that year's
 * form and `fields` is draftFields(…) for that year, made without shaded
 * values. `taxYear` with no value means 2025, as shadedFieldsFor. Keywords
 * carry the case and the section version, so the upload can be checked.
 * Never uploaded or stored.
 */
export function buildEditingCopy({ PDFLib, fontkit, formBytes, fontFiles = [], fields, shaded = {}, reference, version, taxYear }) {
  return buildDraftPdf({
    PDFLib, fontkit, formBytes, fontFiles, fields, stamp: fields.stamp, fileName: fields.fileName,
    editing: {
      keep: new Set(shadedNames("en", taxYear)),
      taxYear,
      values: shaded ?? {},
      keywords: ["vitally-shaded", `case:${reference}`, `version:${version}`],
    },
  });
}

const fail = (code, message) => Object.assign(new Error(message), { code });

/**
 * Reads a filled editing copy: `{ raw: { pdfFieldName: value }, version }`,
 * ready for readShaded. Throws an error with a `code` and a sentence for the
 * preparer when the file is not a PDF (NOT_A_PDF), was made for another case
 * (OTHER_CASE) or has none of the shaded fields (NO_FIELDS).
 */
// A box's export value as text, for readShaded to judge: the field's /V
// (a name or a string), else its widget's /AS. Not pdf-lib's isChecked(),
// which is true only for the widget's own on-state name: another PDF tool may
// tick with /1 or /On, and any value but Off is ticked (Review focus).
function boxExport(box) {
  const text = (value) => (typeof value?.decodeText === "function" ? value.decodeText() : "");
  const value = text(box.acroField.V());
  if (value) return value;
  const states = box.acroField.getWidgets().map((widget) => text(widget.getAppearanceState()));
  return states.find((state) => state && state !== "Off") ?? states.find(Boolean) ?? "";
}

export async function readFilledCopy({ PDFLib, bytes, reference }) {
  let doc;
  try {
    doc = await PDFLib.PDFDocument.load(bytes, { updateMetadata: false }); // keep the Producer as the file has it
  } catch {
    throw fail("NOT_A_PDF", "This file isn't a PDF the editor can read.");
  }
  // Fields first: a printed copy keeps neither its fields nor its Keywords,
  // and the Print sentence is the one that helps there.
  const form = doc.getForm();
  // Every year's shaded names, so readShaded can see (and refuse) a copy of
  // another tax year's form.
  const raw = {};
  for (const [name, kind] of allShadedNames("en")) {
    if (!form.getFieldMaybe(name)) continue;
    try {
      raw[name] = kind === "box" ? boxExport(form.getCheckBox(name)) : (form.getTextField(name).getText() ?? "");
    } catch {
      raw[name] = ""; // a field of the wrong type: nothing readable, so nothing set
    }
  }
  if (Object.keys(raw).length === 0)
    throw fail("NO_FIELDS", "This copy has no form fields. In Chrome, use the download button, not Print.");
  const keywords = String(doc.getKeywords() ?? "").split(/\s+/);
  if (!keywords.includes(`case:${reference}`))
    throw fail("OTHER_CASE", "This copy was made for a different case. Download the copy from this case and fill that one.");
  const tag = keywords.find((word) => /^version:\d+$/.test(word));
  // macOS Preview can drop or change values; its Producer is a hint, never a refusal.
  const preview = /Quartz PDFContext/i.test(String(doc.getProducer() ?? ""));
  return { raw, version: tag ? Number(tag.slice(8)) : 0, preview };
}

// ---------------------------------------------------------------------------
// The blocked-tab link (app.mjs viewDraft)
// ---------------------------------------------------------------------------

// When the browser blocks the draft's tab, the page offers a link instead.
// The offer is kept here rather than in the page: every full redraw replaces
// #draft-ready, so app.mjs draws the link again after each render until it
// is opened (or a new press replaces it) or its URL expires. Every draft's
// URL, offered or not, is revoked after `lifetimeMs`; a dead link is worse
// than none, so its offer ends then too and `onExpire` lets the page redraw
// the link's place. The draft holds the answers of whoever made it, unsaved
// edits included, so the offer is that user's alone: `follow` ends it (and
// revokes its URL at once) as soon as anyone else, or nobody, is signed in;
// the URL's timer then finds it already revoked and leaves it.
export function createDraftOffer({ revoke, onExpire = () => {}, setTimer = setTimeout, lifetimeMs = 60_000 }) {
  let offer = null;
  const unrevoked = new Set();
  return {
    keep(url) {
      unrevoked.add(url);
      setTimer(() => {
        if (unrevoked.delete(url)) revoke(url);
        if (offer?.url !== url) return;
        offer = null;
        onExpire();
      }, lifetimeMs);
    },
    // { url, fileName, caseId, userId }: the link for that user on that case's page.
    offer(next) {
      offer = { ...next };
    },
    // The link to draw for `userId` on `caseId`'s page now, or null.
    current(caseId, userId) {
      return offer && offer.caseId === caseId && offer.userId === userId ? { ...offer } : null;
    },
    // Who is signed in now (null: nobody).
    follow(userId) {
      if (!offer || offer.userId === userId) return;
      unrevoked.delete(offer.url);
      revoke(offer.url);
      offer = null;
    },
    drop() {
      offer = null;
    },
  };
}

// The link itself. Its id lets the render's focus restore find it again, so
// a keyboard user on it stays on it across a redraw.
export const DRAFT_LINK_ID = "draft-ready-link";
export function draftLink(document, { url, fileName }, text) {
  const link = document.createElement("a");
  link.id = DRAFT_LINK_ID;
  link.href = url;
  link.download = fileName;
  link.target = "_blank";
  link.textContent = text;
  return link;
}
