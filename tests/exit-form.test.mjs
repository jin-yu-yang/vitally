import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import * as PDFLib from "../src/vendor/pdf-lib.mjs";
import {
  EXIT_FORM_FILE,
  EXIT_FORM_FONTS,
  EXIT_FORM_LABEL_FONT,
  EXIT_FORM_LAYOUT,
  buildExitFormPdf,
  blanksText,
  exitFormFonts,
  exitFormMarks,
  exitFormNeedsFont,
  exitFormTaxYear,
  withBlanks,
} from "../src/exit-form.mjs";
import { exitFormSource } from "../src/exit-form-source.mjs";
import { REMARKS_WIDTH, layoutRemarks } from "../src/exit-form-remarks.mjs";
import { FORM_FONTS } from "../src/form-fonts.mjs";
import { fontBytes } from "./support/form-fonts.mjs";

// Fictional case and answers only.
const CASE = { taxYear: 2025, clientNumber: 31, firstName: "Mei", lastName: "Chen" };
const L = EXIT_FORM_LAYOUT;
const valueAt = (marks, place) => marks.text.find((m) => m.x === place.x && m.y === place.y)?.value;
const ticked = (marks, at) => marks.checks.some((c) => c.x === at[0] && c.y === at[1]);

test("the header comes from the case and today", () => {
  const marks = exitFormMarks({ exitForm: { federal: null, state: null, local: [] } }, CASE, "2026-11-01");
  assert.equal(valueAt(marks, L.taxYear), "2025");
  assert.equal(valueAt(marks, L.date), "11/01/2026");
  assert.equal(valueAt(marks, L.clientNumber), "31");
  assert.equal(valueAt(marks, L.taxpayer), "Mei Chen");
  assert.equal(marks.checks.length, 0);
  assert.equal(marks.fileName, "exit-form-31.pdf");
});

test("a couple is written as taxpayer & spouse", () => {
  const marks = exitFormMarks(
    { exitForm: { federal: null, state: null, local: [] } },
    { ...CASE, spouseFirstName: "Wei", spouseLastName: "Chen" },
    "2026-11-01",
  );
  assert.equal(valueAt(marks, L.taxpayer), "Mei Chen & Wei Chen");
});

test("a refund ticks the method and how it is paid, with the amount as money", () => {
  const q = { exitForm: { federal: { method: "efile", result: "refund", amount: "1234.5", refundBy: "direct_deposit" }, state: null, local: [] } };
  const marks = exitFormMarks(q, CASE, "2026-11-01");
  const g = L.groups.federal;
  assert.equal(valueAt(marks, g.amount), "$1,234.50");
  assert.ok(ticked(marks, g.boxes.efile));
  assert.ok(ticked(marks, g.boxes.direct_deposit));
  assert.equal(marks.checks.length, 2);
});

test("an owed direct debit prints its date", () => {
  const q = {
    exitForm: {
      federal: null,
      state: { method: "paper", result: "owe", amount: "86", oweBy: "direct_debit", debitOn: "2026-04-15" },
      local: [],
    },
  };
  const marks = exitFormMarks(q, CASE, "2026-11-01");
  assert.equal(valueAt(marks, L.groups.state.debitOn), "04/15/2026");
  assert.equal(valueAt(marks, L.groups.state.amount), "$86.00");
  assert.ok(ticked(marks, L.groups.state.boxes.paper));
  assert.ok(ticked(marks, L.groups.state.boxes.direct_debit));
});

test("the header and amounts are bold and larger than the form's 12 pt labels; remarks start at 12 pt", () => {
  const q = { remarks: "Fictional note.", exitForm: { federal: { method: "efile", result: "refund", amount: "10", refundBy: "check" }, state: null, local: [] } };
  const marks = exitFormMarks(q, CASE, "2026-11-01");
  for (const [name, place] of Object.entries({ taxYear: L.taxYear, date: L.date, clientNumber: L.clientNumber, taxpayer: L.taxpayer, amount: L.groups.federal.amount })) {
    const mark = marks.text.find((m) => m.x === place.x && m.y === place.y);
    assert.equal(mark?.bold, true, `${name} is bold`);
    assert.ok(mark.size > 12, `${name} is larger than 12 pt`);
  }
  assert.equal(marks.text.find((m) => m.x === L.remarks.x && m.y === L.remarks.y).size, 12);
});

test("a debit date starts at 9 pt, and Federal, State and Local amounts at 14, 14 and 13 pt, all bold", () => {
  const q = {
    exitForm: {
      federal: { method: "efile", result: "refund", amount: "10", refundBy: "check" },
      state: { method: "paper", result: "owe", amount: "86", oweBy: "direct_debit", debitOn: "2026-04-15" },
      local: [{ type: "NPT", method: "paper", result: "refund", amount: "40", refundBy: "check" }],
    },
  };
  const marks = exitFormMarks(q, CASE, "2026-11-01");
  const at = (x, y) => marks.text.find((m) => m.x === x && m.y === y);
  const T = L.local;
  const localY = T.firstBaseline;
  for (const [name, mark, size] of [
    ["debit date", at(L.groups.state.debitOn.x, L.groups.state.debitOn.y), 9],
    ["Federal amount", at(L.groups.federal.amount.x, L.groups.federal.amount.y), 14],
    ["State amount", at(L.groups.state.amount.x, L.groups.state.amount.y), 14],
    ["Local amount", at(T.amount.x, localY), 13],
  ]) {
    assert.equal(mark?.size, size, `${name} size`);
    assert.equal(mark.bold, true, `${name} is bold`);
  }
});

test("no refund or tax owed ticks only the filing method", () => {
  const q = { exitForm: { federal: { method: "efile", result: "none" }, state: null, local: [] } };
  const marks = exitFormMarks(q, CASE, "2026-11-01");
  assert.deepEqual(marks.checks, [{ x: L.groups.federal.boxes.efile[0], y: L.groups.federal.boxes.efile[1] }]);
  assert.equal(valueAt(marks, L.groups.federal.amount), undefined);
});

// One "Other Tax" row: which of its three boxes are ticked, and the amount.
const T = L.local;
const ROWS = ["NPT", "BIRT", "EET", "SIT", "PAIBWTR"];
const localRow = (marks, type) => {
  const y = T.firstBaseline + ROWS.indexOf(type) * T.pitch;
  const tick = (x) => marks.checks.some((c) => c.x === x + T.box / 2 && c.y === y - T.box / 2 + 0.5);
  return {
    ticked: tick(T.typeBox),
    owe: tick(T.oweBox),
    refund: tick(T.refundBox),
    amount: marks.text.find((m) => m.x === T.amount.x && m.y === y)?.value ?? "",
  };
};

test("Other Tax prints a row for every Local tax, so it can be ticked by hand", () => {
  const marks = exitFormMarks({ exitForm: { federal: null, state: null, local: [] } }, CASE, "2026-11-01");
  for (const type of ROWS) {
    const y = T.firstBaseline + ROWS.indexOf(type) * T.pitch;
    assert.ok(marks.text.some((m) => m.x === T.typeLabel.x && m.y === y && m.value === type && m.embedded), type);
    assert.ok(marks.text.some((m) => m.x === T.oweLabel.x && m.y === y && m.value === "補繳 Owe"), type);
    assert.ok(marks.text.some((m) => m.x === T.refundLabel.x && m.y === y && m.value === "退稅 Refund"), type);
    assert.deepEqual(localRow(marks, type), { ticked: false, owe: false, refund: false, amount: "" });
  }
  assert.equal(marks.squares.length, 15);
  assert.equal(marks.rules.length, 5);
  assert.equal(marks.checks.length, 0);
  assert.deepEqual(marks.covers, T.covers);
  // The section's label is drawn again at the left edge 聯邦稅 and 州稅 use.
  assert.ok(marks.text.some((m) => m.value === "其他稅" && m.x === 50));
  assert.ok(marks.text.some((m) => m.value === "Other Tax:"));
});

test("a Local tax that applies is ticked with its amount and Owe or Refund", () => {
  const q = {
    remarks: "Bring photo ID.",
    exitForm: {
      federal: null,
      state: null,
      local: [
        { type: "NPT", method: "paper", result: "refund", amount: "40", refundBy: "check" },
        { type: "BIRT", method: "paper", result: "owe", amount: "1250", oweBy: "mail_check" },
        { type: "EET", method: "paper", result: "none" },
      ],
    },
  };
  const marks = exitFormMarks(q, CASE, "2026-11-01");
  assert.deepEqual(localRow(marks, "NPT"), { ticked: true, owe: false, refund: true, amount: "40.00" });
  assert.deepEqual(localRow(marks, "BIRT"), { ticked: true, owe: true, refund: false, amount: "1,250.00" });
  assert.deepEqual(localRow(marks, "EET"), { ticked: true, owe: false, refund: false, amount: "" });
  assert.deepEqual(localRow(marks, "SIT"), { ticked: false, owe: false, refund: false, amount: "" });
  assert.equal(valueAt(marks, L.remarks), "Bring photo ID.");
});

test("e-file, direct deposit and direct debit on a Local tax go to the remarks", () => {
  const q = {
    remarks: "Signed in person.",
    exitForm: {
      federal: null,
      state: null,
      local: [{ type: "SIT", method: "efile", result: "owe", amount: "12.3", oweBy: "direct_debit", debitOn: "2026-04-15" }],
    },
  };
  const marks = exitFormMarks(q, CASE, "2026-11-01");
  assert.deepEqual(localRow(marks, "SIT"), { ticked: true, owe: true, refund: false, amount: "12.30" });
  assert.equal(valueAt(marks, L.remarks), "SIT: e-filed, direct debit on 04/15/2026; Signed in person.");
});

test("the filled PDF is one page with a blank author", async () => {
  const q = { remarks: "Signed in person.", exitForm: { federal: { method: "efile", result: "refund", amount: "10", refundBy: "check" }, state: null, local: [] } };
  const marks = exitFormMarks(q, CASE, "2026-11-01");
  const bytes = await filledPdf(marks, await readFile(EXIT_FORM_FILE));
  const doc = await PDFLib.PDFDocument.load(bytes);
  assert.equal(doc.getPageCount(), 1);
  assert.equal(doc.getAuthor() ?? "", "");
});

test("Chinese in a name or the remarks is drawn with the downloaded fonts", async () => {
  const marks = exitFormMarks({ remarks: "已電話確認", exitForm: { federal: null, state: null, local: [] } }, { ...CASE, firstName: "美" }, "2026-11-01");
  assert.equal(exitFormNeedsFont(marks), true);
  await assert.rejects(
    buildExitFormPdf({ PDFLib, fontkit: PDFLib.fontkit, formBytes: await readFile(EXIT_FORM_FILE), labelFont: await readFile(EXIT_FORM_LABEL_FONT), marks }),
    /font files/,
  );
  const bytes = await filledPdf(marks, await readFile(EXIT_FORM_FILE));
  assert.equal((await PDFLib.PDFDocument.load(bytes)).getPageCount(), 1);
});

// As app.mjs makes the form: the fonts the values need, and a value whose font
// failed left blank.
async function filledPdf(marks, formBytes, { fetchFont = fontBytes } = {}) {
  const labelFont = new Uint8Array(await readFile(EXIT_FORM_LABEL_FONT));
  const { fontFiles, blanks } = await exitFormFonts(marks, { fontkit: PDFLib.fontkit, fetchFont });
  return buildExitFormPdf({ PDFLib, fontkit: PDFLib.fontkit, formBytes, labelFont, fontFiles, marks: withBlanks(marks, blanks) });
}

async function readPage(bytes, inspect) {
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0, fontExtraProperties: true });
  try {
    const doc = await task.promise;
    return await inspect(await doc.getPage(1), doc);
  } finally {
    await task.destroy();
  }
}

const textAt = (items, place) => items.filter(
  (item) => item.str.trim() && Math.abs(item.transform[5] - (792 - place.y)) < 1 && item.transform[4] >= place.x - 1,
);

const BLANK_EXIT = { federal: null, state: null, local: [] };
const marksFor = ({ remarks = "", local = [], ...names } = {}) =>
  exitFormMarks({ remarks, exitForm: { ...BLANK_EXIT, local } }, { ...CASE, ...names }, "2026-11-01");

// Everything a built page draws: each piece with the name of its font, without
// the number pdf-lib puts after an embedded font's name.
async function drawn(marks, options) {
  const bytes = await filledPdf(marks, await readFile(EXIT_FORM_FILE), options);
  return readPage(bytes, async (page) => {
    await page.getOperatorList(); // loads the fonts, so their names can be read
    const { items } = await page.getTextContent();
    return items.filter((item) => item.str.trim())
      .map((item) => ({ ...item, font: page.commonObjs.get(item.fontName).name.replace(/-\d+$/, "") }));
  });
}

// What a built page draws on the line at a place: its text, sizes and fonts.
function lineOf(items, place) {
  const line = textAt(items, place);
  return {
    text: line.map((item) => item.str).join(""),
    sizes: line.map((item) => item.transform[0]),
    fonts: [...new Set(line.map((item) => item.font))],
    pieces: line.map((item) => [item.str, item.font]),
    right: Math.max(...line.map((item) => item.transform[4] + item.width)),
  };
}
const lineAt = async (marks, place, options) => lineOf(await drawn(marks, options), place);

// The two Remarks lines as the page draws them: 12.5 pt apart, the last on the
// template's rule. An undrawn line is left out of `lines`.
const REMARKS_BASELINES = [544.5, 557];
async function remarksLines(remarks, local = []) {
  const items = await drawn(marksFor({ remarks, local }));
  const lines = REMARKS_BASELINES.map((y) => lineOf(items, { x: L.remarks.x, y }));
  return {
    lines: lines.map((line) => line.text).filter(Boolean),
    sizes: lines.flatMap((line) => line.sizes),
    fonts: lines.map((line) => line.fonts),
    right: Math.max(...lines.map((line) => line.right)),
  };
}
const allSize = (sizes, size) => assert.ok(sizes.length > 0 && sizes.every((s) => Math.abs(s - size) < 0.01), JSON.stringify(sizes));
// Spaces at a change of font are not always read back as typed.
const unspaced = (text) => text.replaceAll(" ", "");

test("a short remark is drawn whole at 12 pt", async () => {
  const { lines, sizes } = await remarksLines("Bring the corrected W-2.");
  assert.deepEqual(lines, ["Bring the corrected W-2."]);
  allSize(sizes, 12);
});

test("a wider remark is drawn whole on two lines at 10 pt", async () => {
  const remark = "Bring the corrected W-2 from the restaurant job and the state notice to the signing visit. Call us.";
  const { lines, sizes } = await remarksLines(remark);
  assert.equal(lines.length, 2);
  assert.equal(lines.join(" "), remark);
  allSize(sizes, 10);
});

test("a remark too long for two lines is cut at 10 pt, in English and Chinese (#122)", async () => {
  for (const remark of ["Fictional remark ".repeat(120).slice(0, 2000), "虛構備註".repeat(500)]) {
    const { lines, sizes, right } = await remarksLines(remark);
    assert.deepEqual(lines, layoutRemarks(remark).lines);
    assert.ok(lines[1].endsWith("…"));
    assert.ok(remark.startsWith(lines[0]));
    allSize(sizes, 10);
    assert.ok(right <= L.remarks.x + L.remarks.width + 0.5, `ends at ${right}`);
  }
});

test("invisible characters in pasted Remarks are not printed, and no line passes the width", async () => {
  // fontkit draws each of these as a space the width table doesn't count.
  for (const [what, remark, visible] of [
    ["zero-width spaces", "call back\u200B ".repeat(30), "call back ".repeat(30)],
    ["left-to-right marks", "call back\u200E ".repeat(30), "call back ".repeat(30)],
    ["a Chinese sentence, one per clause", "請帶更正後的虛構表格，\u200B".repeat(12), "請帶更正後的虛構表格，".repeat(12)],
    ["one after every letter", "W\u200B".repeat(60), "W".repeat(60)],
    ["grapheme joiners", "W\u034F".repeat(60), "W".repeat(60)],
  ]) {
    const { lines, sizes, right } = await remarksLines(remark);
    assert.ok(right <= L.remarks.x + REMARKS_WIDTH + 0.01, `${what}: ${(right - L.remarks.x).toFixed(1)} pt wide`);
    assert.deepEqual(lines, layoutRemarks(visible).lines, what);
    allSize(sizes, 10);
  }
});

test("one Chinese character puts both Remarks lines in the fonts they were measured in (#122)", async () => {
  const remark = "Bring the corrected W-2 from the restaurant job and the state notice to the signing visit, then call 美 Chen.";
  const { lines, sizes, fonts, right } = await remarksLines(remark);
  assert.ok(!/美/.test(lines[0]) && /美/.test(lines[1]), JSON.stringify(lines));
  assert.deepEqual(lines.map(unspaced), layoutRemarks(remark).lines.map(unspaced));
  assert.deepEqual(fonts[0], ["NotoSans-Bold"], "the Latin line is not in Helvetica");
  assert.deepEqual(fonts[1], ["NotoSans-Bold", "NotoSansTC-Regular"]);
  allSize(sizes, 10);
  assert.ok(right <= L.remarks.x + L.remarks.width + 0.5, `ends at ${right}`);
});

test("a name Helvetica can't draw is bold", async () => {
  const plain = await lineAt(marksFor(), L.taxpayer);
  const accented = await lineAt(marksFor({ firstName: "Nguyễn" }), L.taxpayer);
  assert.equal(plain.text, "Mei Chen");
  assert.deepEqual(plain.fonts, ["Helvetica-Bold"]);
  assert.equal(accented.text, "Nguyễn Chen", "drawn whole");
  assert.deepEqual(accented.fonts, ["NotoSans-Bold"]);
});

test("Chinese is regular beside bold Latin", async () => {
  const { pieces } = await lineAt(marksFor({ firstName: "美" }), L.taxpayer);
  const fontOf = (part) => pieces.find(([text]) => text.includes(part))?.[1];
  assert.equal(fontOf("美"), "NotoSansTC-Regular");
  assert.equal(fontOf("Chen"), "NotoSans-Bold");
});

test("a name typed with separate accents is drawn composed", async () => {
  const { text, fonts } = await lineAt(marksFor({ firstName: "José".normalize("NFD") }), L.taxpayer);
  assert.equal(text, "José Chen");
  assert.deepEqual(fonts, ["Helvetica-Bold"]);
});

test("a name wider than its place is drawn whole and smaller", async () => {
  const { text, sizes, right } = await lineAt(marksFor({ firstName: "Maximiliana Alexandrina", lastName: "Fictionalname-Testperson" }), L.taxpayer);
  assert.equal(text, "Maximiliana Alexandrina Fictionalname-Testperson");
  assert.ok(sizes.every((size) => size < 15 && size >= 6), JSON.stringify(sizes));
  assert.ok(right <= L.taxpayer.x + L.taxpayer.width + 0.5, `ends at ${right}`);
});

test("a name too long for its place at 6 pt is cut there, in Latin letters and with Chinese", async () => {
  for (const firstName of ["Fictional ".repeat(20).trim(), `美 ${"Fictional ".repeat(20).trim()}`]) {
    const { text, sizes, right } = await lineAt(marksFor({ firstName }), L.taxpayer);
    assert.ok(text.endsWith("…"), text);
    assert.ok(unspaced(firstName).startsWith(unspaced(text.slice(0, -1))), text);
    allSize(sizes, 6);
    assert.ok(right <= L.taxpayer.x + L.taxpayer.width + 0.5, `ends at ${right}`);
  }
});

// fetchFont that records what it was asked for and fails for `failing`.
function fonts(...failing) {
  const asked = [];
  return {
    asked,
    fetchFont: async (file) => {
      asked.push(file);
      if (failing.includes(file)) throw new Error(`${file.url}: 503`);
      return fontBytes(file);
    },
  };
}
const exitFonts = (marks, { fetchFont }) => exitFormFonts(marks, { fetchFont, fontkit: PDFLib.fontkit });

test("the labels need no large font", async () => {
  const marks = marksFor({ remarks: "Bring the corrected W-2." });
  assert.equal(exitFormNeedsFont(marks), false);
  const source = fonts();
  assert.deepEqual(await exitFonts(marks, source), { fontFiles: [], blanks: [] });
  const items = await drawn(marks, source);
  assert.deepEqual(source.asked, []);
  ROWS.forEach((type, i) => {
    const { text } = lineOf(items, { x: T.typeLabel.x, y: T.firstBaseline + i * T.pitch });
    assert.equal(unspaced(text), `${type}$補繳Owe退稅Refund`);
  });
  const label = lineOf(items, T.label.zh);
  assert.ok(unspaced(label.text).startsWith("其他稅OtherTax:"), label.text);
  assert.equal(label.fonts.length, 1, "one font draws every label");
  assert.match(label.fonts[0], /^NotoSansTC/);
});

test("only the fonts the values need", async () => {
  const { latinBold, tc, sc } = FORM_FONTS;
  assert.deepEqual(EXIT_FORM_FONTS, [latinBold, tc, sc]);
  for (const [firstName, needed] of [["Nguyễn", [latinBold]], ["美", [latinBold, tc]], ["陈", [latinBold, tc, sc]]]) {
    const source = fonts();
    const { fontFiles, blanks } = await exitFonts(marksFor({ firstName }), source);
    assert.deepEqual(source.asked, needed, firstName);
    assert.equal(fontFiles.length, needed.length, firstName);
    assert.deepEqual(blanks, [], firstName);
  }
});

test("a failed font blanks the whole value", async () => {
  const chinese = "已電話確認";
  for (const [what, given, blanks, name, remarks] of [
    ["a Chinese name", { firstName: "美" }, ["Taxpayer name"], "", ""],
    ["a couple with one Chinese name", { spouseFirstName: "美", spouseLastName: "Wu" }, ["Taxpayer name"], "", ""],
    ["Chinese Remarks", { remarks: chinese }, ["Remarks"], "Mei Chen", ""],
    ["Chinese Remarks beside an accented name", { firstName: "Nguyễn", remarks: chinese }, ["Remarks"], "Nguyễn Chen", ""],
    ["both", { firstName: "美", remarks: chinese }, ["Taxpayer name", "Remarks"], "", ""],
    ["a Chinese name beside English Remarks", { firstName: "美", remarks: "Call us." }, ["Taxpayer name"], "", "Call us."],
  ]) {
    const marks = marksFor(given);
    const source = fonts(FORM_FONTS.tc);
    assert.deepEqual((await exitFonts(marks, source)).blanks, blanks, what);
    const items = await drawn(marks, source);
    assert.equal(lineOf(items, L.taxpayer).text, name, what);
    assert.equal(lineOf(items, L.remarks).text, remarks, what);
    assert.ok(lineOf(items, L.date).text.includes("11/01/2026"), `${what}: the date is printed`);
  }
});

test("after a failure no further font is fetched", async () => {
  const { latinBold, tc } = FORM_FONTS;
  const chinese = fonts(tc);
  assert.deepEqual((await exitFonts(marksFor({ firstName: "陈" }), chinese)).blanks, ["Taxpayer name"]);
  assert.deepEqual(chinese.asked, [latinBold, tc]);
  const first = fonts(latinBold);
  assert.deepEqual(await exitFonts(marksFor({ firstName: "美" }), first), { fontFiles: [], blanks: ["Taxpayer name"] });
  assert.deepEqual(first.asked, [latinBold]);
});

test("a character no font has prints as ?", async () => {
  const marks = marksFor({ remarks: "Thank you 😀" });
  assert.deepEqual((await exitFonts(marks, fonts())).blanks, []);
  assert.equal((await lineAt(marks, L.remarks)).text, "Thank you ?");
});

const debit = (debitOn) => ({ method: "efile", result: "owe", amount: "86", oweBy: "direct_debit", debitOn });
const DEBIT_DATES = { federal: debit("2027-04-15"), state: debit("2027-04-30"), local: [] };
const BLANK_DATES = { federal: debit(null), state: debit(null), local: [] };
const REVIEW = { id: "review-1", status: "approved", decidedAt: "2026-10-17T15:00:00.000Z" };
const RETURN_TO_SIGNING = { action: "RETURN_TO_SIGNING", createdAt: "2026-11-02T15:00:00.000Z" };

const dateAreas = [
  { group: "federal", top: 280.44, underline: 302.04, bottom: 304.08, expected: "04/15/2027" },
  { group: "state", top: 384.36, underline: 405.96, bottom: 408, expected: "04/30/2027" },
];
const innerDateEdge = 434.64;
const outerDateEdge = 435.6;

async function dateAreaPixels(bytes) {
  return readPage(bytes, async (page, doc) => {
    const scale = 4;
    const viewport = page.getViewport({ scale });
    const canvas = doc.canvasFactory.create(viewport.width, viewport.height);
    try {
      await page.render({ canvas: canvas.canvas, canvasContext: canvas.context, viewport }).promise;
      return dateAreas.map(({ top, bottom }) => {
        const x = 386;
        const y = Math.floor(top) - 1;
        const width = 51 * scale;
        const height = (Math.ceil(bottom) + 1 - y) * scale;
        const { data } = canvas.context.getImageData(x * scale, y * scale, width, height);
        return { data, pixel: (px, py) => data[(Math.floor((py - y) * scale) * width + Math.floor((px - x) * scale)) * 4] };
      });
    } finally {
      doc.canvasFactory.destroy(canvas);
    }
  });
}

test("the blank template has continuous date borders and full-length writing rules (#122)", async () => {
  const pixels = await dateAreaPixels(await readFile(EXIT_FORM_FILE));
  for (const [i, { group, top, underline, bottom }] of dateAreas.entries()) {
    const { pixel } = pixels[i];
    for (const y of [top + 0.48, bottom - 0.48]) {
      assert.ok(pixel(430, y) < 64, `${group} horizontal border extends to the date's right end`);
    }
    assert.ok(pixel((innerDateEdge + outerDateEdge) / 2, top + 12) < 64, `${group} right border`);
    assert.ok(pixel(430, underline) < 64, `${group} writing rule extends below the date`);
    assert.ok(pixel(427, top + 12) > 240, `${group} has no old right border in its writing area`);
    assert.ok(pixel(436.5, top + 12) > 240, `${group} has space beyond its border`);
  }
});

for (const [name, questionnaireDates, history, storedDates, populated] of [
  ["approved review with debit dates", DEBIT_DATES, [], null, true],
  ["approved review with undated debit", BLANK_DATES, [], null, false],
  ["Return to signing with corrected debit dates", BLANK_DATES, [{ ...RETURN_TO_SIGNING, detail: { exitFormId: "corrected-1" } }], DEBIT_DATES, true],
  ["Return to signing without corrected values", DEBIT_DATES, [RETURN_TO_SIGNING], null, false],
  ["latest Return to signing without corrected values", DEBIT_DATES, [
    { ...RETURN_TO_SIGNING, detail: { exitFormId: "corrected-1" } },
    { ...RETURN_TO_SIGNING, createdAt: "2026-11-20T15:00:00.000Z" },
  ], DEBIT_DATES, false],
]) {
  test(`${name} preserves the Federal and State date areas (#122)`, async () => {
    const source = exitFormSource({
      reviewerQuestionnaires: [{ reviewId: REVIEW.id, exitForm: questionnaireDates }],
      internalHistory: history,
      returnToSigningExitForms: storedDates ? [{ id: "corrected-1", exitForm: storedDates }] : [],
      federalMethod: "efile", stateMethod: "efile", federalResult: "accepted", stateResult: "accepted",
    }, REVIEW);
    const marks = exitFormMarks(source.questionnaire, CASE, "2026-11-01");
    const formBytes = await readFile(EXIT_FORM_FILE);
    const bytes = await filledPdf(marks, formBytes);
    const { items } = await readPage(bytes, (page) => page.getTextContent());
    for (const { group, expected } of dateAreas) {
      const place = L.groups[group].debitOn;
      const dates = textAt(items, place).filter(({ str }) => /\d\d\/\d\d\/\d{4}/.test(str));
      assert.deepEqual(dates.map(({ str }) => str.trim()), populated ? [expected] : [], group);
      for (const { transform, width } of dates) {
        assert.equal(transform[0], 9, `${group} date is 9 pt`);
        assert.ok(transform[4] + width < innerDateEdge, `${group} date ends inside its frame`);
      }
    }
    if (!populated) {
      const template = await dateAreaPixels(formBytes);
      const filled = await dateAreaPixels(bytes);
      for (const [i, { group }] of dateAreas.entries()) {
        assert.ok(filled[i].data.every((channel, j) => channel === template[i].data[j]), `${group} blank date area matches the template`);
      }
    }
  });
}

test("a Local note at the front of the Remarks leaves less room for them (#122)", async () => {
  const remark = "Fictional remark ".repeat(9).trim(); // fits with no note
  assert.equal((await remarksLines(remark)).lines.join(" "), remark);
  const local = [{ type: "SIT", method: "efile", result: "owe", amount: "10", oweBy: "direct_debit", debitOn: "2027-04-15" }];
  const { lines } = await remarksLines(remark, local);
  assert.ok(lines[0].startsWith("SIT: e-filed, direct debit on 04/15/2027; Fictional"));
  assert.ok(lines.at(-1).endsWith("…"));
});

test("the template has no document info, and a filled form is titled Exit Form", async () => {
  const template = await PDFLib.PDFDocument.load(await readFile(EXIT_FORM_FILE), { updateMetadata: false });
  assert.equal(template.getAuthor(), undefined);
  assert.equal(template.getTitle(), undefined);
  const marks = exitFormMarks({ exitForm: { federal: null, state: null, local: [] } }, CASE, "2026-11-01");
  const bytes = await filledPdf(marks, await readFile(EXIT_FORM_FILE));
  assert.equal((await PDFLib.PDFDocument.load(bytes, { updateMetadata: false })).getTitle(), "Exit Form");
});

test("the reduced questionnaire draws the header and method ticks only", () => {
  const marks = exitFormMarks({ exitForm: { federal: null, state: { method: "efile" }, local: [] }, remarks: "" }, CASE, "2026-11-03");
  assert.ok(ticked(marks, L.groups.state.boxes.efile));
  assert.equal(marks.checks.length, 1);
  for (const place of [L.groups.state.amount, L.groups.state.debitOn, L.groups.federal.amount, L.remarks]) {
    assert.equal(valueAt(marks, place), undefined);
  }
  assert.equal(valueAt(marks, L.taxYear), "2025");
  assert.equal(valueAt(marks, L.date), "11/03/2026");
  assert.equal(valueAt(marks, L.clientNumber), "31");
  assert.equal(valueAt(marks, L.taxpayer), "Mei Chen");
});

test("a season-2026 case's Exit Form shows 2025", () => {
  assert.equal(exitFormTaxYear({ season: 2026 }, { currentSeason: 2027 }), 2025);
});

test("a case with no season falls back to the current season minus one", () => {
  assert.equal(exitFormTaxYear({}, { currentSeason: 2026 }), 2025);
  assert.equal(exitFormTaxYear(null, { currentSeason: 2026 }), 2025);
});

test("with no season anywhere the tax year is left blank", () => {
  assert.equal(exitFormTaxYear({}, {}), null);
  assert.equal(exitFormTaxYear(undefined, undefined), null);
});

test("only a mark with a name can be left blank", () => {
  const named = { name: "Remarks", value: "Call" };
  const unnamed = [{ value: "2026" }, { name: undefined, value: "45.00" }];
  const marks = { fileName: "exit-form.pdf", text: [named, ...unnamed] };
  assert.deepEqual(withBlanks(marks, [undefined]).text, [named, ...unnamed]);
  assert.deepEqual(withBlanks(marks, ["Remarks", undefined]), { fileName: "exit-form.pdf", text: unnamed });
});

test("the blanks sentence names the fields to write in by hand", () => {
  assert.equal(blanksText(["Remarks"]), "A font could not be downloaded, so this Exit Form has blanks. Write in by hand: Remarks.");
  assert.equal(
    blanksText(["Taxpayer name", "Remarks"]),
    "A font could not be downloaded, so this Exit Form has blanks. Write in by hand: Taxpayer name; Remarks.",
  );
});
