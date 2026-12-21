import test from "node:test";
import assert from "node:assert/strict";
import { caseTaxYear, FORM_TAX_YEARS, defaultTaxYear, screenTaxYear } from "../src/tax-year.mjs";
import { exitFormTaxYear } from "../src/exit-form.mjs";
import { fill } from "../src/language.mjs";
import { TEXT, SENTENCES } from "../src/client-text.mjs";
import { CARD_TEMPLATES, CARD_WHY } from "../src/document-cards.mjs";

test("caseTaxYear is the case's season minus one, else the workspace's", () => {
  assert.equal(caseTaxYear({ season: 2026 }, { currentSeason: 2027 }), 2025);
  assert.equal(caseTaxYear({ season: null }, { currentSeason: 2027 }), 2026);
  assert.equal(caseTaxYear(null, null), null);
});

test("screenTaxYear falls back to the default tax year", () => {
  assert.deepEqual([...FORM_TAX_YEARS], [2025, 2026]);
  assert.equal(defaultTaxYear, 2026);
  assert.equal(screenTaxYear({}), 2026);
  assert.equal(screenTaxYear(undefined), 2026);
  assert.equal(screenTaxYear({ workspace: { currentSeason: 2027 } }), 2026);
  assert.equal(screenTaxYear({ savedCase: { season: 2026 }, workspace: { currentSeason: 2027 } }), 2025);
});

test("exitFormTaxYear is caseTaxYear", () => {
  assert.equal(exitFormTaxYear, caseTaxYear);
});

test("fill handles {name+N} and {name-N}", () => {
  assert.equal(fill("through {taxYear+2}", { taxYear: 2025 }), "through 2027");
  assert.equal(fill("{taxYear-1}", { taxYear: 2026 }), "2025");
  assert.equal(fill("{taxYear+2}", {}), "{taxYear+2}");
  assert.equal(fill("{n+1}", { n: "x" }), "{n+1}");
  assert.equal(fill("{n} {n}", { n: 3 }), "3 3");
});

test("no current text uses the offset syntax", () => {
  const offset = /\{\w+[+-]\d+\}/;
  const taxYearOnly = /\{taxYear[+-]\d+\}/;
  const strings = [];
  const walk = (v) => {
    if (typeof v === "string") strings.push(v);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(TEXT);
  walk(SENTENCES);
  walk(CARD_TEMPLATES);
  walk(CARD_WHY);
  assert.ok(strings.length > 100);
  for (const s of strings) {
    if (taxYearOnly.test(s)) continue;
    assert.doesNotMatch(s, offset, s);
  }
});
