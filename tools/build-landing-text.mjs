// npm run build:landing-text — fills about/text.mjs's 繁體 from its 简体, the same way
// npm run build:hant does for the app (OpenCC cn → tw, character forms only, plus
// tools/hant-overrides.mjs), so the landing page and the app use the same words.
// `-- --check` only compares. tests/landing-page.test.mjs runs the same comparison.
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import * as OpenCC from "opencc-js";
import OVERRIDES from "./hant-overrides.mjs";

export const TEXT_FILE = new URL("../about/text.mjs", import.meta.url);

const converter = OpenCC.Converter({ from: "cn", to: "tw" });

// Unlike build-hant's convertAll, an override that matches no landing string is
// simply skipped: the overrides belong to the app's text.
export function toLandingHant(simplified) {
  let traditional = converter(simplified);
  for (const { from, to } of OVERRIDES) {
    if (simplified.includes(from)) traditional = traditional.split(converter(from)).join(to);
  }
  return traditional;
}

export function withHant(text) {
  const out = {};
  for (const [key, { "zh-Hans": hans }] of Object.entries(text)) {
    out[key] = { "zh-Hans": hans, "zh-Hant": toLandingHant(hans) };
  }
  return out;
}

export function renderText(text) {
  const lines = Object.entries(text).map(([key, value]) => `  ${JSON.stringify(key)}: ${JSON.stringify(value)},`);
  return `// Landing page text, keyed by the English on the page (data-copy, data-alt, data-label).
// Edit the English in about/index.html and the 简体 here; 繁體 is generated:
// run npm run build:landing-text afterwards.
export default Object.freeze({
${lines.join("\n")}
});
`;
}

async function main() {
  const { default: current } = await import(`${TEXT_FILE.href}?t=${Date.now()}`);
  const text = renderText(withHant(current));
  if (process.argv.includes("--check")) {
    if ((await readFile(TEXT_FILE, "utf8")) !== text) {
      console.error("about/text.mjs is out of date: run npm run build:landing-text");
      process.exit(1);
    }
    return;
  }
  await writeFile(TEXT_FILE, text);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
