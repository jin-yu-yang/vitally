// The Exit Form: PCDC's one-page bilingual hand-out for the client, filled
// from the reviewer's questionnaire (its Exit Form groups and remarks) and
// the case (tax year, client number, taxpayer name). The template has no
// form fields, so every value is drawn at a fixed place on the page.
// exitFormMarks says what goes where; buildExitFormPdf draws it.
import { oneLine, usDate } from "./draft-form.mjs";
import { needsEmbeddedFont, patchSubsetPadding, printable } from "./draft-pdf.mjs";
import { EXIT_FORM_LABELS } from "./exit-form-labels.mjs";
import { REMARKS_WIDTH, exitFormRemarks, layoutRemarks } from "./exit-form-remarks.mjs";
import { FORM_FONTS } from "./form-fonts.mjs";
import { LOCAL_TYPES } from "./questionnaires.mjs";

// The Local taxes, in the questionnaire's order: a row each under Other Tax.
const LOCAL_TAXES = Object.freeze(LOCAL_TYPES.map(([type]) => type));

// The tax year a case's Exit Form shows (null leaves the field blank).
export { caseTaxYear as exitFormTaxYear } from "./tax-year.mjs";

export const EXIT_FORM_FILE = "src/forms/exit-form-pcdc.pdf";

/** The small font that draws the form's own labels, and nothing else (design D4). */
export const EXIT_FORM_LABEL_FONT = "src/fonts/exit-form-labels.ttf";

// The fonts for a value Helvetica can't draw, in order: each character is drawn
// in the first one that has it. Only Latin letters have a bold (design D5).
export const EXIT_FORM_FONTS = Object.freeze([FORM_FONTS.latinBold, FORM_FONTS.tc, FORM_FONTS.sc]);

const PAGE_HEIGHT = 792;
// What the system fills in is drawn in bold and larger than the form's own
// labels, so it reads at a glance.
const TEXT_SIZE = 15;
const AMOUNT_SIZE = 14;
const SMALL_SIZE = 9;
const ROW_SIZE = 11;
const MIN_SIZE = 6;

// Places on the template, in points from the page's top-left corner (as a
// PDF reader measures them); buildExitFormPdf turns them into PDF space.
// A text place is { x, y, width } with y its baseline; a box is its centre.
export const EXIT_FORM_LAYOUT = Object.freeze({
  taxYear: { x: 226, y: 141, width: 80 },
  date: { x: 134, y: 174, width: 190 },
  clientNumber: { x: 500, y: 174, width: 100 },
  taxpayer: { x: 252, y: 204, width: 310 },
  // y is the last line's baseline, on the template's rule; a line above it is
  // `pitch` higher.
  remarks: { x: 130, y: 557, width: REMARKS_WIDTH, pitch: 12.5 },
  // "Other Tax": the template's own boxes are covered and replaced by one
  // row per Local tax, printed whether or not it applies, so the form can
  // still be ticked by hand: ☐ NPT $____  ☐ 補繳 Owe  ☐ 退稅 Refund.
  local: {
    // The whole Other Tax section of the template, its own label included:
    // the label is drawn again at the left edge 聯邦稅 and 州稅 use.
    covers: [{ x: 47, y: 422.5, width: 538, height: 97.5 }],
    label: { zh: { x: 50, y: 447, size: 14 }, en: { x: 95, y: 447, size: 12 } },
    firstBaseline: 447,
    pitch: 17,
    box: 9,
    typeBox: 163,
    typeLabel: { x: 177, width: 56 },
    dollar: { x: 246, width: 10 },
    amount: { x: 258, width: 74, ruleFrom: 256, ruleTo: 334 },
    oweBox: 352,
    oweLabel: { x: 366, width: 64 },
    refundBox: 440,
    refundLabel: { x: 454, width: 100 },
  },
  groups: {
    federal: {
      amount: { x: 503, y: 246, width: 76 },
      debitOn: { x: 388, y: 299, width: 45.5 },
      boxes: {
        efile: [174, 241], paper: [281, 241],
        direct_deposit: [134, 267], check: [444, 267],
        direct_debit: [132.5, 293], mail_check: [445, 293],
      },
    },
    state: {
      amount: { x: 467, y: 350, width: 95 },
      debitOn: { x: 388, y: 403, width: 45.5 },
      boxes: {
        efile: [147.5, 345], paper: [254.5, 345],
        direct_deposit: [134, 371], check: [444, 371],
        direct_debit: [132.5, 397], mail_check: [445, 397],
      },
    },
  },
});

const money = (amount) => {
  const [whole, cents = ""] = String(amount).split(".");
  return `$${whole.replace(/\B(?=(\d{3})+(?!\d))/g, ",")}.${cents.padEnd(2, "0")}`;
};

function groupMarks(layout, entry, out) {
  if (!entry) return;
  const box = (name) => {
    const at = layout.boxes[name];
    if (at) out.checks.push({ x: at[0], y: at[1] });
  };
  box(entry.method);
  if (entry.result === "none") return;
  if (entry.amount != null) out.text.push({ ...layout.amount, value: money(entry.amount), size: AMOUNT_SIZE, bold: true });
  if (entry.result === "refund") box(entry.refundBy);
  if (entry.result === "owe") {
    box(entry.oweBy);
    if (entry.oweBy === "direct_debit" && entry.debitOn)
      out.text.push({ ...layout.debitOn, value: usDate(entry.debitOn), size: SMALL_SIZE, bold: true });
  }
}

/**
 * What the Exit Form shows, from the reviewer's questionnaire and the case.
 * `case` is { taxYear, clientNumber, firstName, lastName, spouseFirstName,
 * spouseLastName } (the spouse's only for a couple); `today` is
 * 'YYYY-MM-DD'. Returns { text: [{x, y, width, value, size}] (`embedded`: a
 * label; `name`: a value that is left blank if its font fails; `remarks`: laid
 * out by layoutRemarks), checks: [{x, y}], covers and squares: [{x, y, width,
 * height}], rules: [{from, to, y}], fileName }. "Other Tax" has a row for each
 * Local tax; the ones that apply are ticked with their amount and Owe or
 * Refund. Nothing about a bank account is ever drawn.
 */
export function exitFormMarks(
  questionnaire,
  { taxYear, clientNumber, firstName, lastName, spouseFirstName, spouseLastName } = {},
  today,
) {
  const L = EXIT_FORM_LAYOUT;
  const out = { text: [], checks: [], covers: [...L.local.covers], squares: [], rules: [] };
  const put = (place, value, size = TEXT_SIZE, more = {}) => {
    const text = oneLine(value);
    if (text) out.text.push({ ...place, value: text, size, bold: true, ...more });
  };
  put(L.taxYear, taxYear ?? "", 16);
  put(L.date, usDate(today));
  put(L.clientNumber, clientNumber ?? "", 16);
  const name = (first, last) => [first, last].map(oneLine).filter(Boolean).join(" ");
  put(L.taxpayer, [name(firstName, lastName), name(spouseFirstName, spouseLastName)].filter(Boolean).join(" & "), TEXT_SIZE, { name: "Taxpayer name" });

  const exit = questionnaire?.exitForm ?? {};
  groupMarks(L.groups.federal, exit.federal, out);
  groupMarks(L.groups.state, exit.state, out);
  const T = L.local;
  // Drawn in the label font (Noto Sans), the nearest match to the form's own type.
  const row = (place, value, size = ROW_SIZE) => out.text.push({ ...place, value, size, embedded: true });
  row({ ...T.label.zh, width: 44 }, EXIT_FORM_LABELS.otherTaxZh, T.label.zh.size);
  row({ ...T.label.en, width: 60 }, EXIT_FORM_LABELS.otherTaxEn, T.label.en.size);
  const entries = new Map((exit.local ?? []).map((entry) => [entry.type, entry]));
  LOCAL_TAXES.forEach((type, i) => {
    const y = T.firstBaseline + i * T.pitch;
    const square = (x) => {
      out.squares.push({ x, y: y - T.box + 0.5, width: T.box, height: T.box });
      return { x: x + T.box / 2, y: y - T.box / 2 + 0.5 };
    };
    const typeBox = square(T.typeBox);
    row({ ...T.typeLabel, y }, type);
    row({ ...T.dollar, y }, EXIT_FORM_LABELS.dollar);
    out.rules.push({ from: T.amount.ruleFrom, to: T.amount.ruleTo, y: y + 2 });
    const oweBox = square(T.oweBox);
    row({ ...T.oweLabel, y }, EXIT_FORM_LABELS.owe);
    const refundBox = square(T.refundBox);
    row({ ...T.refundLabel, y }, EXIT_FORM_LABELS.refund);

    const entry = entries.get(type);
    if (!entry) return;
    out.checks.push(typeBox);
    if (entry.result === "owe") out.checks.push(oweBox);
    if (entry.result === "refund") out.checks.push(refundBox);
    if (entry.result !== "none" && entry.amount != null) put({ ...T.amount, y }, money(entry.amount).slice(1), 13);
  });
  put(L.remarks, exitFormRemarks(exit.local, questionnaire?.remarks), 12, { name: "Remarks", remarks: true });

  const ref = String(clientNumber ?? "").replace(/[^A-Za-z0-9-]/g, "");
  out.fileName = `exit-form${ref ? `-${ref}` : ""}.pdf`;
  return out;
}

const valueNeedsFont = (mark) => !mark.embedded && needsEmbeddedFont(mark.value);

/** Whether any value needs EXIT_FORM_FONTS. The labels never do. */
export const exitFormNeedsFont = (marks) => marks.text.some(valueNeedsFont);

/**
 * The fonts these values need: `fontFiles`, the bytes in EXIT_FORM_FONTS'
 * order, each fetched with `fetchFont(file)` only while a value still has a
 * character that no font before it has. When a font can't be loaded no other
 * is tried, and `blanks` names the values that still have one (design D6).
 */
export async function exitFormFonts(marks, { fetchFont, fontkit }) {
  const fontFiles = [];
  let lacking = marks.text.filter(valueNeedsFont)
    .map(({ name, value }) => ({ name, missing: [...value.normalize("NFC")].map((ch) => ch.codePointAt(0)) }));
  for (const file of EXIT_FORM_FONTS) {
    if (!lacking.length) break;
    let bytes;
    try {
      bytes = await fetchFont(file);
    } catch {
      return { fontFiles, blanks: lacking.map(({ name }) => name) };
    }
    fontFiles.push(bytes);
    const font = fontkit.create(bytes);
    lacking = lacking
      .map(({ name, missing }) => ({ name, missing: missing.filter((cp) => !font.hasGlyphForCodePoint(cp)) }))
      .filter(({ missing }) => missing.length);
  }
  // A character that no font has is printed as "?".
  return { fontFiles, blanks: [] };
}

/** What staff read when a font failed: the fields to write in by hand, never their values. */
export const blanksText = (blanks) =>
  `A font could not be downloaded, so this Exit Form has blanks. Write in by hand: ${blanks.join("; ")}.`;

/** The marks without the values named in `blanks`, which are left blank whole. A mark with no name always stays. */
export const withBlanks = (marks, blanks) => ({
  ...marks,
  text: marks.text.filter((mark) => !mark.name || !blanks.includes(mark.name)),
});

/**
 * The filled Exit Form's bytes. `labelFont` is EXIT_FORM_LABEL_FONT's bytes;
 * `fontFiles` (exitFormFonts' result) is needed only when
 * exitFormNeedsFont(marks). A value too wide for its place is drawn smaller,
 * down to 6 pt, and then cut with "…"; the Remarks go as layoutRemarks says.
 */
export async function buildExitFormPdf({ PDFLib, fontkit, formBytes, labelFont, fontFiles = [], marks }) {
  const { PDFDocument, StandardFonts, rgb } = PDFLib;
  const doc = await PDFDocument.load(formBytes);
  const page = doc.getPage(0);
  const color = rgb(0, 0, 0);
  const helvetica = await doc.embedFont(StandardFonts.Helvetica);
  const helveticaBold = await doc.embedFont(StandardFonts.HelveticaBold);
  if (exitFormNeedsFont(marks) && !fontFiles.length) throw new Error("The Exit Form needs its font files.");
  doc.registerFontkit(fontkit);
  patchSubsetPadding(fontkit, labelFont);
  const label = [await doc.embedFont(labelFont, { subset: true })];
  const fonts = [];
  if (exitFormNeedsFont(marks))
    for (const bytes of fontFiles) fonts.push(await doc.embedFont(bytes, { subset: true }));

  // The fonts a mark is drawn in, chosen once from its whole value (as
  // layoutRemarks chooses its widths): every line and every cut of it uses them.
  const fontsOf = (mark) => {
    if (mark.embedded) return label;
    if (valueNeedsFont(mark)) return fonts;
    return [mark.bold ? helveticaBold : helvetica];
  };
  // [text, font] runs: each character in the first of these fonts that has it.
  const runsOf = (text, from) => {
    if (from.length === 1) return [[printable(text, from), from[0]]];
    const runs = [];
    for (const ch of printable(text, from)) {
      const font = from.find((f) => f.getCharacterSet().includes(ch.codePointAt(0))) ?? from[0];
      if (runs.length && runs.at(-1)[1] === font) runs.at(-1)[0] += ch;
      else runs.push([ch, font]);
    }
    return runs;
  };
  const widthOf = (runs, size) => runs.reduce((sum, [text, font]) => sum + font.widthOfTextAtSize(text, size), 0);

  // White boxes over the parts of the template this fill replaces.
  for (const c of marks.covers ?? [])
    page.drawRectangle({ x: c.x, y: PAGE_HEIGHT - c.y - c.height, width: c.width, height: c.height, color: rgb(1, 1, 1) });
  for (const q of marks.squares ?? [])
    page.drawRectangle({ x: q.x, y: PAGE_HEIGHT - q.y - q.height, width: q.width, height: q.height, borderColor: color, borderWidth: 0.75 });
  for (const r of marks.rules ?? [])
    page.drawLine({ start: { x: r.from, y: PAGE_HEIGHT - r.y }, end: { x: r.to, y: PAGE_HEIGHT - r.y }, thickness: 0.6, color });

  const drawRuns = (runs, x, y, size) => {
    for (const [run, font] of runs) {
      page.drawText(run, { x, y: PAGE_HEIGHT - y, size, font, color });
      x += font.widthOfTextAtSize(run, size);
    }
  };
  for (const mark of marks.text) {
    const from = fontsOf(mark);
    if (mark.remarks) {
      const { size, lines } = layoutRemarks(mark.value);
      lines.forEach((line, i) => drawRuns(runsOf(line, from), mark.x, mark.y - (lines.length - 1 - i) * mark.pitch, size));
      continue;
    }
    let text = mark.value;
    let size = mark.size;
    while (size > MIN_SIZE && widthOf(runsOf(text, from), size) > mark.width) size -= 0.5;
    while (text.length > 1 && widthOf(runsOf(text, from), size) > mark.width) text = `${[...text].slice(0, -2).join("")}…`;
    const runs = runsOf(text, from);
    drawRuns(runs, mark.align === "right" ? mark.x + mark.width - widthOf(runs, size) : mark.x, mark.y, size);
  }
  // A tick as an X inside the box.
  for (const { x, y } of marks.checks) {
    const cy = PAGE_HEIGHT - y;
    const r = 3;
    page.drawLine({ start: { x: x - r, y: cy - r }, end: { x: x + r, y: cy + r }, thickness: 1.3, color });
    page.drawLine({ start: { x: x - r, y: cy + r }, end: { x: x + r, y: cy - r }, thickness: 1.3, color });
  }
  doc.setTitle("Exit Form");
  doc.setAuthor("");
  doc.setProducer("ViTally");
  doc.setCreator("ViTally");
  return doc.save();
}
