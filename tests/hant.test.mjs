import test from "node:test";
import assert from "node:assert/strict";
import * as OpenCC from "opencc-js";
import { collectSimplified } from "../tools/hant-sources.mjs";
import { convertAll, renderMap } from "../tools/build-hant.mjs";
import OVERRIDES from "../tools/hant-overrides.mjs";
import MAP from "../src/zh-hant.mjs";

test("the map holds exactly the current Simplified source strings", () => {
  const wanted = collectSimplified();
  assert.ok(wanted.length > 450, "the catalogue alone has about 480 unique strings");
  assert.deepEqual(Object.keys(MAP), wanted, "run npm run build:hant");
});

test("the collector includes each tax year's page text, joined as the browser shows it (add-13614c-rev-10-2026)", async () => {
  const { catalogueFor } = await import("../src/intake-catalogue.mjs");
  const wanted = new Set(collectSimplified());
  let ranged = 0;
  for (const year of [2025, 2026])
    for (const step of catalogueFor(year).steps)
      for (const section of step.sections)
        for (const key of ["intro", "introUnmarried", "footer"])
          for (const variant of ["general", "senior"]) {
            const zh = section[key]?.[variant]?.zh;
            if (!zh) continue;
            const source = typeof zh === "string" ? zh : zh.template;
            if (/10 月 30 日/.test(source)) ranged += 1;
            assert.ok(wanted.has(source), `${year} Section ${section.n} ${key} ${variant}`);
          }
  assert.equal(ranged, 2, "the Form 15080 page text of tax year 2026, both variants");
});

test("the committed map is what the build makes now", async () => {
  const converter = OpenCC.Converter({ from: "cn", to: "tw" });
  const fresh = renderMap(convertAll(collectSimplified(), converter, OVERRIDES));
  const { readFile } = await import("node:fs/promises");
  const committed = await readFile(new URL("../src/zh-hant.mjs", import.meta.url), "utf8");
  assert.equal(committed, fresh, "run npm run build:hant");
});

test("Taiwan character forms, no vocabulary swaps", () => {
  const converter = OpenCC.Converter({ from: "cn", to: "tw" });
  const out = convertAll(["带照片的身份证件", "软件", "信息"], converter, []);
  assert.equal(out["带照片的身份证件"], "帶照片的身份證件");
  assert.equal(out["软件"], "軟件", "tw keeps the word; twp would give 軟體");
  assert.equal(out["信息"], "信息", "tw keeps the word; twp would give 資訊");
});

test("every override really lands in the generated map", async () => {
  const values = Object.values(MAP);
  for (const o of OVERRIDES) assert.ok(values.some((v) => v.includes(o.to)), `override ${o.from} → ${o.to} is not in the map`);
});

test("overrides apply after conversion, and each has a reason", () => {
  for (const o of OVERRIDES) {
    assert.equal(typeof o.from, "string");
    assert.equal(typeof o.to, "string");
    assert.ok(o.reason && o.reason.length > 5, `override ${o.from} needs a reason`);
  }
  const converter = (s) => s; // identity, to see the override alone
  const out = convertAll(["头发"], converter, [{ from: "头发", to: "頭髮", reason: "hair, not 發" }]);
  assert.equal(out["头发"], "頭髮");
});

test("templates keep their {placeholders}", () => {
  for (const [simplified, traditional] of Object.entries(MAP)) {
    const names = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).join(",");
    assert.equal(names(traditional), names(simplified), simplified);
  }
});

test("the collector includes the document cards' tables (Part 4d Task 4)", async () => {
  const { CARD_RULES, CARD_WHY, CARD_TEMPLATES } = await import("../src/document-cards.mjs");
  const wanted = new Set(collectSimplified());
  for (const pair of Object.values(CARD_WHY)) assert.ok(wanted.has(pair.zh), pair.zh);
  for (const value of Object.values(CARD_TEMPLATES)) {
    const zh = typeof value === "string" ? value : value.zh;
    assert.ok(wanted.has(zh), zh);
  }
  for (const rule of CARD_RULES) {
    assert.ok(wanted.has(rule.label.zh), rule.id);
    if (rule.hint) assert.ok(wanted.has(rule.hint.zh), `${rule.id} hint`);
    if (rule.why) assert.ok(wanted.has(rule.why.zh), `${rule.id} why`);
  }
  assert.ok(wanted.has(CARD_TEMPLATES.w2_hint) && CARD_TEMPLATES.w2_hint.includes("{n}"));
});
