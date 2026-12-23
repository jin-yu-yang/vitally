import test from "node:test";
import assert from "node:assert/strict";
import { REMARKS_WIDTH, exitFormRemarks, layoutRemarks, localEntriesFrom, remarksLineWidth } from "../src/exit-form-remarks.mjs";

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
