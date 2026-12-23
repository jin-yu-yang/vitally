// Reading a made Exit Form back in the browser story: its text, whatever font
// each value is in, and a picture of the page.
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { readFile } from "node:fs/promises";
import { draftBytes } from "../browser-helpers.mjs";
import { ARRIVAL_MS } from "./story-pages.mjs";

/** { pages, text }: the page count, and page 1's text without spaces (one at a change of font is not always read back). */
export async function exitFormText(bytes) {
  const task = getDocument({ data: new Uint8Array(bytes), verbosity: 0 });
  try {
    const doc = await task.promise;
    const { items } = await (await doc.getPage(1)).getTextContent();
    return { pages: doc.numPages, text: items.map((item) => item.str).join("").replace(/\s+/g, "") };
  } finally {
    await task.destroy();
  }
}

/**
 * The PDF a tab comes to after `act`: Chrome shows it in the tab, Firefox may
 * download it instead.
 */
export async function pdfFromTab(tab, act) {
  const pdf = Promise.any([
    draftBytes(tab),
    tab.waitForEvent("download", { timeout: ARRIVAL_MS }).then(async (download) => readFile(await download.path())),
  ]);
  // If `act` throws, that is the failure to report, not this one.
  pdf.catch(() => {});
  await act();
  return await pdf;
}

/**
 * A picture of page 1, as a PNG. Drawn with the app's own pdf.js, because a
 * headless browser may not show a PDF. `context` is any window's.
 */
export async function exitFormPicture(context, appOrigin, bytes) {
  const page = await context.newPage();
  try {
    // Any plain file of the site: pdf.js loads from the page's own origin.
    await page.goto(`${appOrigin}/src/styles.css`);
    await page.setContent("<!doctype html><body style='margin:0'><canvas style='display:block'></canvas>");
    await page.evaluate(async (base64) => {
      const pdfjs = await import("/src/vendor/pdfjs.mjs");
      pdfjs.GlobalWorkerOptions.workerSrc = "/src/vendor/pdfjs-worker.mjs";
      const data = Uint8Array.from(atob(base64), (ch) => ch.charCodeAt(0));
      const doc = await pdfjs.getDocument({ data }).promise;
      const sheet = await doc.getPage(1);
      const viewport = sheet.getViewport({ scale: 1.5 });
      const canvas = document.querySelector("canvas");
      canvas.width = viewport.width;
      canvas.height = viewport.height;
      await sheet.render({ canvas, viewport }).promise;
    }, Buffer.from(bytes).toString("base64"));
    return await page.locator("canvas").screenshot();
  } finally {
    await page.close();
  }
}
