// The Exit Form's Remarks: what gets printed, and where its lines break. The
// PDF and the on-screen preview both use this, so they can't disagree (#122).
// Widths come from a generated table, so no font is loaded.

import { oneLine, usDate } from "./draft-form.mjs";
import { needsEmbeddedFont } from "./draft-pdf.mjs";
import { HELVETICA_BOLD, NOTO_SANS_BOLD, OTHER_WIDTHS } from "./exit-form-widths.mjs";
import { LOCAL_TYPES } from "./questionnaires.mjs";

const HOW_NOTE = Object.freeze({ direct_deposit: "direct deposit", direct_debit: "direct debit" });

// What a Local entry needs said beyond its row (rare: e-file, direct
// deposit, direct debit), for the front of the remarks.
function localNote(entry) {
  const parts = [];
  if (entry.method === "efile") parts.push("e-filed");
  const how = entry.result === "refund" ? entry.refundBy : entry.result === "owe" ? entry.oweBy : null;
  if (HOW_NOTE[how]) parts.push(`${HOW_NOTE[how]}${entry.debitOn ? ` on ${usDate(entry.debitOn)}` : ""}`);
  return parts.length ? `${entry.type}: ${parts.join(", ")}` : "";
}

// Characters that show nothing, such as the zero-width spaces and direction
// marks in pasted text: Unicode's format characters, and U+034F, which isn't
// classed as one. The PDF would draw each as a space that no width counts.
const INVISIBLE = /[\p{Cf}\u034F]/gu;

/**
 * The printed Remarks: the Local notes in the form's order, then the Remarks on
 * one line, without the characters that show nothing.
 */
export function exitFormRemarks(local, remarks) {
  const entries = new Map((local ?? []).map((entry) => [entry.type, entry]));
  const notes = LOCAL_TYPES.map(([type]) => (entries.has(type) ? localNote(entries.get(type)) : ""));
  const typed = oneLine(String(remarks ?? "").replace(INVISIBLE, ""));
  return oneLine([...notes, typed].filter(Boolean).join("; "));
}

/**
 * The Local entries in raw form values ("local.SIT.method", …) that have a
 * method or a result, however incomplete. As when saving, a choice that no
 * longer goes with the result is left out.
 */
export function localEntriesFrom(values) {
  return LOCAL_TYPES.flatMap(([type]) => {
    const field = (key) => String(values?.[`local.${type}.${key}`] ?? "").trim();
    const method = field("method");
    const result = field("result");
    if (!method && !result) return [];
    const entry = { type };
    const put = (key, value) => {
      if (value) entry[key] = value;
    };
    put("method", method);
    put("result", result);
    if (result === "refund") put("refundBy", field("refundBy"));
    if (result === "owe") put("oweBy", field("oweBy"));
    if (entry.oweBy === "direct_debit") put("debitOn", field("debitOn"));
    return [entry];
  });
}

/** The Remarks line's width on the form, in points. */
export const REMARKS_WIDTH = 432;

// Character to width in 1/1000 em, built once: the preview asks on every key.
const widthMap = (...tables) =>
  new Map(tables.flatMap((table) => Object.entries(table).flatMap(([width, chars]) => [...chars].map((ch) => [ch, Number(width)]))));
const HELVETICA = widthMap(HELVETICA_BOLD);
const NOTO = widthMap(OTHER_WIDTHS, NOTO_SANS_BOLD);

// As the PDF chooses: Helvetica if it can draw the whole text, else Noto.
const tableFor = (text) => (needsEmbeddedFont(text) ? NOTO : HELVETICA);
const widthOf = (ch, table) => table.get(ch) ?? 1000;
const unitsOf = (chars, table) => chars.reduce((sum, ch) => sum + widthOf(ch, table), 0);

/** A line's width at `size`, in points. */
export const remarksLineWidth = (line, size) => (unitsOf([...line], tableFor(line)) * size) / 1000;

// Han, kana and full-width characters: a line may break on either side.
const CJK = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}、-ヿ！-｠￠-￦]/u;
const CLOSING = /^[，。、；：！？）」』】》〉］｝％,.;:!?)\]}%’”…]$/u;

// Whether a line may end before chars[i]. `chars` has single spaces only.
function breakable(chars, i) {
  const next = chars[i] === " " ? chars[i + 1] : chars[i];
  if (CLOSING.test(next)) return false;
  return chars[i] === " " || chars[i - 1] === " " || CJK.test(chars[i - 1]) || CJK.test(chars[i]);
}

// Where the characters from `start` stop fitting in `room` units.
function fitEnd(chars, start, room, table) {
  let used = 0;
  let end = start;
  while (end < chars.length && (used += widthOf(chars[end], table)) <= room) end += 1;
  return end;
}

// Where the line starting at `start` ends: the last allowed break that fits,
// else where the line is full (but not ahead of closing punctuation).
function lineEnd(chars, start, room, table) {
  const full = fitEnd(chars, start, room, table);
  if (full === chars.length) return full;
  for (let i = full; i > start; i -= 1) if (breakable(chars, i)) return i;
  let i = full;
  while (i > start + 1 && CLOSING.test(chars[i])) i -= 1;
  return i;
}

/**
 * The printed text as the form lays it out: one line at 12 pt if it fits,
 * else up to two at 10 pt, the second ending in "…" when `cut`.
 */
export function layoutRemarks(text) {
  const printed = oneLine(text).normalize("NFC");
  if (!printed) return { size: 12, lines: [], cut: false };
  const table = tableFor(printed);
  const chars = [...printed];
  const room = (size) => (REMARKS_WIDTH * 1000) / size;
  if (unitsOf(chars, table) <= room(12)) return { size: 12, lines: [printed], cut: false };

  const line = (from, to) => chars.slice(from, to).join("").trim();
  const end = lineEnd(chars, 0, room(10), table);
  const first = line(0, end);
  const start = chars[end] === " " ? end + 1 : end;
  if (start === chars.length) return { size: 10, lines: [first], cut: false };
  if (fitEnd(chars, start, room(10), table) === chars.length) return { size: 10, lines: [first, line(start)], cut: false };
  const last = fitEnd(chars, start, room(10) - widthOf("…", table), table);
  return { size: 10, lines: [first, `${line(start, last)}…`], cut: true };
}

const CUT_WARNING = "Too long for the Exit Form: only the text above prints. The full text stays in ViTally.";

/**
 * Fills the preview under a Remarks box from the form's raw values, with the
 * lines the PDF will draw. The warning is a status region, so it is written
 * only when it changes: a screen reader says it once, not on every key.
 */
export function paintRemarksPreview(box, values) {
  const { lines, cut } = layoutRemarks(exitFormRemarks(localEntriesFrom(values), values?.remarks));
  box.querySelector("[data-remarks-print]").hidden = lines.length === 0;
  box.querySelector("[data-remarks-lines]").replaceChildren(
    ...lines.map((line) => {
      const row = box.ownerDocument.createElement("span");
      row.textContent = line;
      return row;
    }),
  );
  const warning = box.querySelector("[data-remarks-cut]");
  const text = cut ? CUT_WARNING : "";
  if (warning.textContent !== text) warning.textContent = text;
}
