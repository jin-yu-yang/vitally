// Every Simplified string a client can see, as source strings (spec §4): the
// catalogue's zh, the client text table and its sentences, and the document
// cards' rules, why lines and templates. Assembled text is never collected.
import CATALOGUE from "../src/intake-catalogue-data.mjs";
import { resolveCatalogue } from "../src/intake-catalogue.mjs";
import { TEXT, SENTENCES } from "../src/client-text.mjs";
import { CARD_RULES, CARD_WHY, CARD_TEMPLATES } from "../src/document-cards.mjs";

const HAN = /\p{Script=Han}/u;

function walkPairs(value, out) {
  if (Array.isArray(value)) {
    for (const item of value) walkPairs(item, out);
    return;
  }
  if (!value || typeof value !== "object") return;
  if (typeof value.zh === "string" && (typeof value.en === "string" || typeof value.en === "object")) {
    if (!value.literal && HAN.test(value.zh)) out.add(value.zh);
  }
  if (value.zh && typeof value.zh === "object" && typeof value.zh.template === "string") out.add(value.zh.template);
  for (const [key, child] of Object.entries(value)) if (key !== "zh") walkPairs(child, out);
}

// Page text limited by line to tax years is joined per year (resolveCatalogue),
// and the browser looks the joined text up, so each year's text is collected:
// the years on either side of every range bound the catalogue names.
function rangeYears(value, out = new Set()) {
  if (Array.isArray(value)) {
    for (const item of value) rangeYears(item, out);
  } else if (value && typeof value === "object") {
    const range = value.taxYears ?? (value.op === "taxYear" || Object.hasOwn(value, "wording") ? value : null);
    for (const bound of [range?.from, range?.to])
      if (Number.isInteger(bound)) for (const year of [bound - 1, bound, bound + 1]) out.add(year);
    for (const child of Object.values(value)) rangeYears(child, out);
  }
  return out;
}

export function collectSimplified() {
  const out = new Set();
  walkPairs(CATALOGUE, out);
  for (const year of [...rangeYears(CATALOGUE)].sort()) walkPairs(resolveCatalogue(CATALOGUE, year), out);
  for (const entry of Object.values(TEXT)) out.add(entry.zh);
  for (const zh of Object.values(SENTENCES)) out.add(zh);
  walkPairs(CARD_RULES, out);
  walkPairs(CARD_WHY, out);
  // A CARD_TEMPLATES string is a zh template; the rest are static pairs.
  for (const value of Object.values(CARD_TEMPLATES)) {
    if (typeof value === "string") out.add(value);
    else walkPairs(value, out);
  }
  return [...out].filter((s) => HAN.test(s)).sort();
}

export { walkPairs };
