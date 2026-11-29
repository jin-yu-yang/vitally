import test from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { siteUrl } from "../src/site-root.mjs";

test("siteUrl resolves a site path against the folder above src/", () => {
  assert.equal(siteUrl("public-config.json"), new URL("../public-config.json", import.meta.url).href);
});

test("siteUrl points at a form PDF that exists", () => {
  const url = siteUrl("src/forms/f13614c-2025.pdf");
  assert.equal(url, new URL("../src/forms/f13614c-2025.pdf", import.meta.url).href);
  assert.ok(existsSync(fileURLToPath(url)));
});

test("siteUrl leaves an absolute URL unchanged", () => {
  assert.equal(siteUrl("https://cdn.jsdelivr.net/npm/x.ttf"), "https://cdn.jsdelivr.net/npm/x.ttf");
});
