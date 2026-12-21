// Client-window helpers the browser story (tests/browser.mjs) and the
// tax-year-2026 acceptance (tests/browser-tax-year-2026.mjs) share. Moved here
// unchanged from tests/browser.mjs.
import assert from "node:assert/strict";
import { Buffer } from "node:buffer";
import {
  ARRIVAL_MS,
  RENDER_MS,
  chooseAnswer,
  clickAction,
  railJump,
  tickBox,
  waitFor,
  waitForQuiet,
} from "./support/story-pages.mjs";

/** Start one fictional application and read back the generated reference. */
export async function startApplication(page) {
  await clickAction(page, "start-application");
  const card = page.locator(".reference-card strong");
  await card.waitFor({ state: "visible", timeout: ARRIVAL_MS });
  return (await card.innerText()).trim();
}

/**
 * The Form 14446 consent at 0.4 (openspec change add-form-14446-consent):
 * until it is ticked, every place after "Before you start" is locked. Jump to
 * 0.4, tick the box, and wait until About you is a link on the rail again.
 * Found by ids and data attributes only, so it works in every language.
 */
export async function consent14446(page) {
  await railJump(page, "before.virtual");
  await tickBox(page, "field-client-vc_agree-yes");
  await waitFor(
    page,
    "the rail to unlock About you",
    () =>
      Boolean(document.querySelector('.rail-step[data-step-id="about"] .rail-link[data-action="go-substep"]')) &&
      !document.querySelector(".rail-tree .is-locked"),
    undefined,
    RENDER_MS,
  );
}

/**
 * Sign Form 14446 at 1.5: "I consent" to the IRS review, the client's typed
 * name as the signature, then Tab. The date fills itself with today (in the
 * browser's own calendar) on the first keystroke, so once the signature is
 * left its box appears already filled. `name` defaults to the name the page
 * shows it will print. Jumps there by the rail unless the form is already
 * on 1.5. Returns the signature typed.
 */
export async function sign14446(page, name) {
  const here = await page.evaluate(() => document.querySelector("#intake-v2-form")?.dataset.substep ?? null);
  if (here !== "about.sign") await railJump(page, "about.sign");
  await chooseAnswer(page, "vc_review", "yes");
  const signature =
    name ?? (await page.evaluate(() => document.querySelector(".sign-details dd")?.textContent.trim() ?? ""));
  assert.ok(signature, "no name to sign Form 14446 with");
  await waitForQuiet(page);
  await page.locator("#field-client-vc_tp_signature").fill(signature);
  await page.keyboard.press("Tab");
  await waitFor(
    page,
    "the Form 14446 date to fill itself with today",
    () => {
      const now = new Date();
      const pad = (n) => String(n).padStart(2, "0");
      const part = (which) => document.querySelector(`#field-client-vc_tp_date-${which}`)?.value ?? null;
      return (
        part("year") === String(now.getFullYear()) &&
        part("month") === pad(now.getMonth() + 1) &&
        part("day") === pad(now.getDate())
      );
    },
    undefined,
    RENDER_MS,
  );
  return signature;
}

/** A draft PDF's bytes, read in its own tab once it has loaded there. */
export async function draftBytes(popup) {
  await popup.waitForURL(/^blob:/, { timeout: ARRIVAL_MS });
  const base64 = await popup.evaluate(async () => {
    const bytes = new Uint8Array(await (await fetch(location.href)).arrayBuffer());
    let binary = "";
    for (let at = 0; at < bytes.length; at += 0x8000)
      binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
    return btoa(binary);
  });
  return Buffer.from(base64, "base64");
}
