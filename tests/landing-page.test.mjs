import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { renderText, withHant, TEXT_FILE } from "../tools/build-landing-text.mjs";
import TEXT from "../about/text.mjs";

const html = await readFile(new URL("../about/index.html", import.meta.url), "utf8");
const script = await readFile(new URL("../about/landing.mjs", import.meta.url), "utf8");

const decode = (s) => s.replaceAll("&amp;", "&").replaceAll("&quot;", '"').replaceAll("&lt;", "<").replaceAll("&gt;", ">");

// Every English string the page translates: text of data-copy elements, and the
// values of data-alt and data-label; plus the strings landing.mjs passes to tr().
function pageKeys() {
  const keys = new Set();
  for (const [, , inner] of html.matchAll(/<([a-z0-9]+)[^>]*\bdata-copy\b[^>]*>(.*?)<\/\1>/gs)) keys.add(decode(inner).trim());
  for (const [, value] of html.matchAll(/data-(?:alt|label)="([^"]*)"/g)) keys.add(decode(value));
  for (const [, value] of script.matchAll(/tr\('([^']+)'/g)) keys.add(value);
  for (const [, a, b] of script.matchAll(/tr\(\w+ \? '([^']+)' : '([^']+)'\)/g)) keys.add(a).add(b);
  keys.delete("");
  return keys;
}

test("every string on the landing page has 简体 and 繁體, and nothing else is kept", () => {
  const keys = pageKeys();
  for (const key of keys) {
    assert.ok(Object.hasOwn(TEXT, key), `about/text.mjs has no entry for ${JSON.stringify(key)}`);
    assert.ok(TEXT[key]["zh-Hans"] && TEXT[key]["zh-Hant"], `${JSON.stringify(key)} lacks a translation`);
  }
  for (const key of Object.keys(TEXT)) assert.ok(keys.has(key), `about/text.mjs keeps an unused entry: ${JSON.stringify(key)}`);
});

test("data-copy elements hold plain text only, so the language switch can't drop markup", () => {
  for (const [, , inner] of html.matchAll(/<([a-z0-9]+)[^>]*\bdata-copy\b[^>]*>(.*?)<\/\1>/gs)) {
    assert.doesNotMatch(inner, /</, `data-copy holds markup: ${inner.slice(0, 60)}`);
  }
});

test("繁體 is generated from 简体 the way the app's is (npm run build:landing-text)", async () => {
  assert.equal(await readFile(TEXT_FILE, "utf8"), renderText(withHant(TEXT)), "run npm run build:landing-text");
});

test("the landing page keeps the app's words for the five client steps", () => {
  // src/client-text.mjs progress.step.*: Intake, Preparation, Review, Signing, Filing.
  const steps = [...html.matchAll(/<ol class="milestones">(.*?)<\/ol>/gs)][0][1];
  const labels = [...steps.matchAll(/<li data-copy>([^<]*)<\/li>/g)].map(([, label]) => label);
  assert.deepEqual(labels, ["Intake", "Preparation", "Review", "Signing", "Filing"]);
  assert.deepEqual(labels.map((label) => TEXT[label]["zh-Hans"]), ["登记", "准备", "审核", "签名", "递交"]);
});

test("Sign in opens the app on the same site", () => {
  const signIns = [...html.matchAll(/<a data-copy href="([^"]*)" class="button">Sign in<\/a>/g)].map(([, href]) => href);
  assert.ok(signIns.length >= 2);
  for (const href of signIns) assert.equal(href, "/");
});

test("the language choice is the app's own setting", () => {
  assert.match(script, /from "\.\.\/src\/language\.mjs"/);
  assert.doesNotMatch(script, /localStorage\.(get|set)Item/);
});
