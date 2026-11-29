import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";
import { renderText, withHant, TEXT_FILE } from "../tools/build-landing-text.mjs";
import TEXT from "../landing/text.mjs";

const html = await readFile(new URL("../index.html", import.meta.url), "utf8");
const script = await readFile(new URL("../landing/landing.mjs", import.meta.url), "utf8");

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
    assert.ok(Object.hasOwn(TEXT, key), `landing/text.mjs has no entry for ${JSON.stringify(key)}`);
    assert.ok(TEXT[key]["zh-Hans"] && TEXT[key]["zh-Hant"], `${JSON.stringify(key)} lacks a translation`);
  }
  for (const key of Object.keys(TEXT)) assert.ok(keys.has(key), `landing/text.mjs keeps an unused entry: ${JSON.stringify(key)}`);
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

test("Sign in opens the sign-in page on the same site", () => {
  const signIns = [...html.matchAll(/<a data-copy href="([^"]*)" class="button">Sign in<\/a>/g)].map(([, href]) => href);
  assert.equal(signIns.length, 3);
  for (const href of signIns) assert.equal(href, "/signin/");
});

test("no link on the landing page points at the app's page", () => {
  assert.doesNotMatch(html, /href="(\/|\/app\/|\.\/app\/)"/);
});

test("the landing page reads no session", () => {
  for (const source of [html, script]) {
    assert.doesNotMatch(source, /supabase/i);
    assert.doesNotMatch(source, /sb-/);
    assert.doesNotMatch(source, /location\.(replace|assign)|location\.href\s*=/);
  }
});

test("the page loads its own files from landing/", () => {
  assert.match(html, /href="\.\/landing\/landing\.css"/);
  assert.match(html, /src="\.\/landing\/landing\.mjs"/);
  const images = [...html.matchAll(/src="([^"]*\.webp)"/g)].map(([, src]) => src);
  assert.ok(images.length > 0);
  for (const src of images) assert.ok(src.startsWith("landing/img/"), `${src} is not under landing/img/`);
});

test("the language choice is the app's own setting", () => {
  assert.match(script, /from "\.\.\/src\/language\.mjs"/);
  assert.doesNotMatch(script, /localStorage\.(get|set)Item/);
});

test("the root page is indexable", () => {
  assert.doesNotMatch(html, /<meta name="robots"[^>]*noindex/);
});

test("/signin/ replaces itself with /app/, keeping the query and hash", async () => {
  const signin = await readFile(new URL("../signin/index.html", import.meta.url), "utf8");
  assert.match(signin, /<html lang="en">/);
  assert.match(signin, /<title>[^<]+<\/title>/);
  assert.match(signin, /<meta name="robots" content="noindex">/);
  assert.ok(signin.includes('<a href="../app/">Continue to sign in · 继续登录 · 繼續登錄</a>'));
  assert.match(signin, /location\.replace\(\s*["']\.\.\/app\/["']\s*\+\s*location\.search\s*\+\s*location\.hash\s*\)/);
  assert.doesNotMatch(signin, /location\.(assign|href)/);
  const body = signin.match(/<script>([\s\S]*?)<\/script>/)[1];
  const location = { search: "?from=invite", hash: "#top", replace(url) { this.to = url; } };
  vm.runInNewContext(body, { location });
  assert.equal(location.to, "../app/?from=invite#top");
});

test("the root page, /app/ and /signin/ carry the same inline icon", async () => {
  const hrefs = [];
  for (const file of ["../index.html", "../app/index.html", "../signin/index.html"]) {
    const page = await readFile(new URL(file, import.meta.url), "utf8");
    const tag = page.match(/<link\s[^>]*rel="icon"[^>]*>/s);
    assert.ok(tag, `${file} has no rel="icon" link`);
    hrefs.push(tag[0].match(/href="([^"]*)"/)[1]);
  }
  assert.ok(hrefs[0].startsWith("data:"));
  assert.equal(hrefs[1], hrefs[0]);
  assert.equal(hrefs[2], hrefs[0]);
});
