import test from "node:test";
import assert from "node:assert/strict";
import { recordSiteResponse, recordStrayFont } from "./support/site-watch.mjs";

// The browser suites' site-response guard (design D11), without a browser:
// the one decision watchSite makes for every response.
const origin = "http://127.0.0.1:4173";
const fake = (url, status) => ({ url: () => url, status: () => status });
const watch = (response, expected = new Set()) => {
  const sink = [];
  recordSiteResponse(response, { appOrigin: origin, expected, sink });
  return sink;
};

test("a missing site file is recorded with its URL and status", () => {
  const url = `${origin}/src/pcdc-logo.png`;
  assert.deepEqual(watch(fake(url, 404)), [{ url, status: 404 }]);
});

test("a 200 or a 304 from the site is not recorded", () => {
  assert.deepEqual(watch(fake(`${origin}/src/pcdc-logo.png`, 200)), []);
  assert.deepEqual(watch(fake(`${origin}/src/pcdc-logo.png`, 304)), []);
});

test("a 404 from another origin is not recorded", () => {
  assert.deepEqual(watch(fake("http://127.0.0.1:54321/rest/v1/missing", 404)), []);
  assert.deepEqual(watch(fake("https://example.org/missing.ttf", 404)), []);
});

test("a declared URL's 500 is not recorded, and an undeclared one is", () => {
  const formUrl = `${origin}/src/forms/f14446-pcdc-en.pdf`;
  assert.deepEqual(watch(fake(formUrl, 500), new Set([formUrl])), []);
  assert.deepEqual(watch(fake(`${origin}/src/forms/other.pdf`, 500), new Set([formUrl])), [
    { url: `${origin}/src/forms/other.pdf`, status: 500 },
  ]);
});

test("an unparsable URL is ignored", () => {
  assert.deepEqual(watch(fake("not a url", 404)), []);
});

test("a font asked of another site is recorded, however it is fetched", () => {
  const strays = (url, type) => {
    const sink = [];
    recordStrayFont({ url: () => url, resourceType: () => type }, { appOrigin: origin, sink });
    return sink.map((entry) => entry.url);
  };
  for (const [url, type] of [
    ["https://example.org/NotoSans.ttf", "fetch"],
    ["https://example.org/NotoSans.ttf.gz?v=1", "fetch"],
    ["https://example.org/css-font", "font"],
  ])
    assert.deepEqual(strays(url, type), [url]);
  for (const [url, type] of [
    [`${origin}/src/fonts/NotoSans-Regular.ttf.gz`, "fetch"],
    ["https://example.org/page", "document"],
    ["data:font/ttf;base64,AAAA", "font"],
  ])
    assert.deepEqual(strays(url, type), []);
});
