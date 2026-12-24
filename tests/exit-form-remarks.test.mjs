import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { REMARKS_WIDTH, exitFormRemarks, layoutRemarks, localEntriesFrom, paintRemarksPreview, remarksLineWidth } from "../src/exit-form-remarks.mjs";
import { remarksPreview } from "../src/staff-views.mjs";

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

test("a word too wide for a line is not split before closing punctuation", () => {
  // 77 of the x (556 wide) fill a 10 pt line, so the "?" (611) would start the next.
  const { lines } = layoutRemarks("x".repeat(77) + "?" + "x".repeat(10));
  assert.deepEqual(lines, ["x".repeat(76), "x?" + "x".repeat(10)]);
});

test("no text gives no lines", () => {
  for (const text of ["", "  \n ", null, undefined]) assert.deepEqual(layoutRemarks(text), { size: 12, lines: [], cut: false });
});

test("text too wide at 12 pt but not at 10 pt is one line at 10 pt", () => {
  const text = "x".repeat(70);
  assert.ok(remarksLineWidth(text, 12) > REMARKS_WIDTH);
  assert.deepEqual(layoutRemarks(text), { size: 10, lines: [text], cut: false });
});

test("a word moves whole to the second line, and no line starts or ends with a space", () => {
  const { lines } = layoutRemarks("word ".repeat(30));
  assert.equal(lines.join(" "), "word ".repeat(30).trim());
  for (const line of lines) assert.match(line, /^word( word)*$/);
});

test("a character outside the BMP is never split", () => {
  const { lines, cut } = layoutRemarks("𠮷".repeat(200));
  assert.equal(cut, true);
  for (const line of lines) assert.doesNotMatch(line, /\p{Surrogate}/u);
});

test("decomposed text is laid out composed", () => {
  assert.deepEqual(layoutRemarks("Nguyễn".normalize("NFD")).lines, ["Nguyễn"]);
});

const SIT = { type: "SIT", method: "efile", result: "owe", oweBy: "direct_debit", debitOn: "2027-04-15" };

test("the Local notes go ahead of the Remarks, in the form's order", () => {
  assert.equal(exitFormRemarks([SIT], "Signed in person."), "SIT: e-filed, direct debit on 04/15/2027; Signed in person.");
  const npt = { type: "NPT", method: "paper", result: "refund", refundBy: "direct_deposit" };
  assert.equal(exitFormRemarks([SIT, npt], " Two\nlines. "), "NPT: direct deposit; SIT: e-filed, direct debit on 04/15/2027; Two lines.");
});

test("characters that show nothing are left out of the printed text", () => {
  // Zero-width space, joiners and marks, a soft hyphen, a byte order mark, and
  // the grapheme joiner, which Unicode doesn't class as a format character.
  for (const ch of ["\u200B", "\u200C", "\u200D", "\u200E", "\u200F", "\u2060", "\u2066", "\u00AD", "\uFEFF", "\u034F"]) {
    const code = ch.codePointAt(0).toString(16);
    assert.equal(exitFormRemarks([SIT], `${ch}Call${ch} ba${ch}ck.${ch}`), "SIT: e-filed, direct debit on 04/15/2027; Call back.", code);
    assert.equal(exitFormRemarks([], ` ${ch} `), "", code);
  }
});

test("the preview leaves them out too", () => {
  const fake = fakeBox();
  paintRemarksPreview(fake.box, { remarks: "call\u200B back" });
  assert.deepEqual(fake.shown(), ["call back"]);
});

test("an entry with nothing to add leaves the Remarks alone", () => {
  assert.equal(exitFormRemarks([{ type: "SIT", method: "paper", result: "none" }], "Done."), "Done.");
  assert.equal(exitFormRemarks(undefined, undefined), "");
});

test("a half-filled Local group gives an entry and no error", () => {
  assert.deepEqual(localEntriesFrom({ "local.SIT.result": "owe" }), [{ type: "SIT", result: "owe" }]);
  assert.deepEqual(localEntriesFrom({ "local.NPT.method": "efile" }), [{ type: "NPT", method: "efile" }]);
});

test("groups with no method or result give no entry", () => {
  assert.deepEqual(localEntriesFrom({ "local.SIT.oweBy": "direct_debit", "local.SIT.debitOn": "2027-04-15", "federal.method": "efile" }), []);
  assert.deepEqual(localEntriesFrom(undefined), []);
});

test("form values give the entry the questionnaire will save", () => {
  const values = {
    "local.SIT.method": "efile",
    "local.SIT.result": "owe",
    "local.SIT.oweBy": "direct_debit",
    "local.SIT.debitOn": "2027-04-15",
    "local.SIT.refundBy": "direct_deposit", // left over from an earlier choice
  };
  assert.deepEqual(localEntriesFrom(values), [SIT]);
  const changed = localEntriesFrom({ ...values, "local.SIT.result": "refund" });
  assert.equal(exitFormRemarks(changed, ""), "SIT: e-filed, direct deposit");
});

// Just the DOM paintRemarksPreview uses; `writes` records what the warning is told.
function fakeBox() {
  const writes = [];
  let warned = "";
  const lines = { children: [], replaceChildren(...nodes) { this.children = nodes; } };
  const warning = {
    get textContent() { return warned; },
    set textContent(text) { writes.push(text); warned = text; },
  };
  const print = { hidden: true };
  const parts = { "[data-remarks-print]": print, "[data-remarks-lines]": lines, "[data-remarks-cut]": warning };
  const box = {
    ownerDocument: { createElement: (tag) => ({ tag, textContent: "" }) },
    querySelector: (selector) => parts[selector],
  };
  return { box, print, writes, shown: () => lines.children.map((line) => line.textContent), warning: () => warned };
}
const WARNING = "Too long for the Exit Form: only the text above prints. The full text stays in ViTally.";

test("the preview is hidden while there is nothing to print", () => {
  const fake = fakeBox();
  paintRemarksPreview(fake.box, { remarks: "Old." });
  paintRemarksPreview(fake.box, { remarks: "  ", "local.SIT.amount": "45.00" });
  assert.equal(fake.print.hidden, true);
  assert.deepEqual(fake.shown(), []);
  assert.equal(fake.warning(), "");
});

test("the preview shows a short remark on one line, with no warning", () => {
  const fake = fakeBox();
  paintRemarksPreview(fake.box, { remarks: "Bring the corrected W-2." });
  assert.equal(fake.print.hidden, false);
  assert.deepEqual(fake.shown(), ["Bring the corrected W-2."]);
  assert.equal(fake.warning(), "");
});

test("the preview shows the PDF's two lines and warns of the cut", () => {
  const fake = fakeBox();
  const remarks = "word ".repeat(400);
  paintRemarksPreview(fake.box, { remarks });
  assert.equal(fake.shown().length, 2);
  assert.deepEqual(fake.shown(), layoutRemarks(exitFormRemarks([], remarks)).lines);
  assert.equal(fake.warning(), WARNING);
});

test("the Local tax details show, with no Remarks too", () => {
  const fake = fakeBox();
  paintRemarksPreview(fake.box, {
    "local.SIT.method": "efile",
    "local.SIT.result": "owe",
    "local.SIT.oweBy": "direct_debit",
    "local.SIT.debitOn": "2027-04-15",
  });
  assert.equal(fake.print.hidden, false);
  assert.deepEqual(fake.shown(), ["SIT: e-filed, direct debit on 04/15/2027"]);
});

test("the warning is written only when cutting starts or stops", () => {
  const fake = fakeBox();
  for (const remarks of ["x".repeat(2000), "x".repeat(1999), "Short.", "Shorter", "y".repeat(2000)])
    paintRemarksPreview(fake.box, { remarks });
  assert.deepEqual(fake.writes, [WARNING, "", WARNING]);
});

// The real markup as a tree of fake elements, so what hides what is the page's.
function parsedPreview() {
  const root = { attrs: "", children: [], parent: null };
  let at = root;
  for (const [, closing, tag, attrs] of remarksPreview().matchAll(/<(\/?)(\w+)([^>]*)>/g)) {
    if (closing) {
      at = at.parent;
      continue;
    }
    const node = { tag, attrs, children: [], parent: at, hidden: /\shidden\b/.test(attrs), textContent: "" };
    node.replaceChildren = (...nodes) => (node.children = nodes);
    at.children.push(node);
    at = node;
  }
  const all = (node) => [node, ...(node.children ?? []).flatMap(all)];
  const box = root.children[0];
  box.ownerDocument = { createElement: (tag) => ({ tag, textContent: "" }) };
  box.querySelector = (selector) => all(box).find((node) => node.attrs?.includes(selector.slice(1, -1)));
  return box;
}

test("an empty preview keeps its status region on the page, and a long paste writes it once", () => {
  const box = parsedPreview();
  const status = box.querySelector("[data-remarks-cut]");
  assert.match(status.attrs, /role="status"/);
  const writes = [];
  let text = "";
  Object.defineProperty(status, "textContent", {
    get: () => text,
    set: (value) => writes.push((text = value)),
  });
  const shownInTree = () => {
    for (let node = status; node; node = node.parent) assert.ok(!node.hidden, `hidden: <${node.tag}${node.attrs}>`);
  };
  paintRemarksPreview(box, { remarks: "" });
  assert.equal(box.querySelector("[data-remarks-print]").hidden, true);
  shownInTree();
  paintRemarksPreview(box, { remarks: "x".repeat(2000) });
  assert.equal(box.querySelector("[data-remarks-print]").hidden, false);
  shownInTree();
  assert.deepEqual(writes, [WARNING]);
});

// WCAG relative luminance of a "#rrggbb" colour.
const luminance = (color) => {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

test("the preview is readable on a staff page, and the warning has the app's warning colour", () => {
  const css = readFileSync(new URL("../src/styles.css", import.meta.url), "utf8");
  // The label and the printed lines, then the warning.
  for (const [rule, token] of [
    [/^\.remarks-preview \{[^}]*\bcolor: var\((--vt-[\w-]+)\)/m, "--vt-muted"],
    [/^\.remarks-preview \.field-note \{[^}]*\bcolor: var\((--vt-[\w-]+)\)/m, "--vt-stage-amend"],
  ]) {
    assert.equal(css.match(rule)?.[1], token);
    const [, hex] = css.match(new RegExp(`${token}: (#[\\da-f]{6});`));
    // A panel's white, and the page's own background.
    for (const background of ["#ffffff", css.match(/--vt-background: (#[\da-f]{6});/)[1]]) {
      const ratio = (luminance(background) + 0.05) / (luminance(hex) + 0.05);
      assert.ok(ratio >= 4.5, `${token}: ${ratio.toFixed(2)}:1 on ${background}`);
    }
  }
});

test("markup typed in the Remarks stays text", () => {
  const fake = fakeBox();
  paintRemarksPreview(fake.box, { remarks: "<b>Call</b>" });
  assert.deepEqual(fake.shown(), ["<b>Call</b>"]);
});
