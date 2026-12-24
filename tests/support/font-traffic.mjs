// The form fonts as the browser story sees them (openspec change
// self-host-form-fonts): what a page asked the site for, what it keeps in Cache
// Storage, and a font held back or answered with wrong bytes.
import { setTimeout as pause } from "node:timers/promises";
import { FONT_CACHE } from "../../src/form-fonts.mjs";
import { ARRIVAL_MS } from "./story-pages.mjs";

const FONT_PATH = "/src/fonts/";
/** A FORM_FONTS entry's file name, as the counts below use it. */
export const fontName = (file) => file.url.split("/").at(-1);
const routeOf = (file) => `**/${file.url}`;

/**
 * Counts one page's font requests from now on, across reloads. `mark()` is a
 * place in the record; `since(mark)` is { file name: requests } after it.
 */
export function watchFonts(page) {
  const asked = [];
  page.on("request", (request) => {
    const { pathname } = new URL(request.url());
    if (pathname.startsWith(FONT_PATH)) asked.push(pathname.slice(FONT_PATH.length));
  });
  return {
    mark: () => asked.length,
    since(mark) {
      const counts = {};
      for (const name of asked.slice(mark)) counts[name] = (counts[name] ?? 0) + 1;
      return counts;
    },
  };
}

/** The fonts this page's browser keeps, by file name, sorted. */
export const keptFonts = (page) =>
  page.evaluate(async (name) => {
    if (!(await caches.has(name))) return [];
    const requests = await (await caches.open(name)).keys();
    return requests.map((request) => new URL(request.url).pathname.split("/").at(-1)).sort();
  }, FONT_CACHE);

/**
 * Waits until the browser keeps all of `files`. A font is kept only after its
 * download ended and passed its check, so none of them is under way then.
 */
export async function waitForKeptFonts(page, files, timeout = ARRIVAL_MS) {
  // Asked from here, not with waitFor: Playwright's waitForFunction takes the
  // promise of an async predicate as a yes.
  const deadline = Date.now() + timeout;
  for (;;) {
    const kept = await keptFonts(page);
    const missing = files.map(fontName).filter((name) => !kept.includes(name));
    if (!missing.length) return;
    if (Date.now() >= deadline)
      throw new Error(`Timed out after ${timeout}ms waiting for the browser to keep ${missing.join(" and ")}.`);
    await pause(100);
  }
}

/** Throws the kept fonts away. Only when none is being downloaded: it would be kept again. */
export const forgetFonts = (page) => page.evaluate((name) => caches.delete(name), FONT_CACHE);

/**
 * Holds this page's requests for one font until `release()`, so what the page
 * says and does meanwhile can be read. `asked()` waits for the first request.
 * The loader gives up after 30 seconds without data, so release it sooner.
 */
export async function holdFont(page, file) {
  let requests = 0;
  let open;
  const gate = new Promise((resolve) => {
    open = resolve;
  });
  const handler = async (route) => {
    requests += 1;
    await gate;
    // The page may have gone, or given up, meanwhile.
    await route.continue().catch(() => {});
  };
  await page.route(routeOf(file), handler);
  return {
    async asked() {
      const deadline = Date.now() + ARRIVAL_MS;
      while (!requests) {
        if (Date.now() >= deadline) throw new Error(`The page never asked for ${fontName(file)}.`);
        await pause(50);
      }
    },
    async release() {
      open();
      await page.unroute(routeOf(file), handler);
    },
  };
}

/** Answers this page's requests for one font with status 200 and other bytes. Resolves the undo. */
export async function spoilFont(page, file) {
  const handler = (route) =>
    route.fulfill({ status: 200, contentType: "application/gzip", body: "not the pinned font" });
  await page.route(routeOf(file), handler);
  return () => page.unroute(routeOf(file), handler);
}
