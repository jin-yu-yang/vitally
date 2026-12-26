import assert from "node:assert/strict";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import { sessionStateKey } from "./browser-fixture.mjs";

// The page-driving vocabulary the demonstration story is written in (Task 10A).
// Everything here works on a real page through the controls a person uses:
// there is no session injection, no controller handle on `window`, and no
// fixture short-cut around a screen. Two rules hold throughout:
//
//   * **Every wait is a condition with a bound.** A rendered fact, a stored
//     window record or a server-side row — never a sleep, and never an
//     unbounded `waitFor`. A wait that runs out throws, naming what it was
//     waiting for, what the screen said instead and how long it waited, so a
//     failure reads as a defect report rather than as "timeout".
//   * **Nothing here hides a defect.** A helper clicks what the screen offers
//     and asserts what the screen says. When a screen cannot express a step,
//     the story reports it (Ruling R61) instead of reaching past the page.
//   * **A press goes into a still page, and is confirmed to have arrived.**
//     Still means nothing is coming as well as nothing happening: no redraw,
//     no read of the database in flight, and no change notification just in
//     (`waitForQuiet`). A staff press then checks that its click reached the
//     control it was aimed at (`pressControl`). A press that reached nothing
//     provably sent nothing, so it alone is sent once more, and every such
//     repeat is recorded (`redeliveredPresses`); a press that reached its
//     control is never repeated here, and the caller's own wait for what it
//     should show stays the check that it worked (#183). The app holds every
//     redraw while a press is in progress (#186), so a press that reached
//     nothing is an app defect: the story fails on any recorded repeat.

// A change that has to travel: an action, a Realtime notification, a re-read.
export const ARRIVAL_MS = 20_000;
// Something the page renders by itself from state it already holds.
export const RENDER_MS = 10_000;
// One control's own click, which Playwright already waits to be actionable.
export const CLICK_MS = 15_000;

export const DESKTOP = Object.freeze({ width: 1280, height: 900 });
// Two windows side by side on one projector, and one narrow phone.
export const SCREENSHOT_WIDTHS = Object.freeze([720, 390]);
export const MOBILE_WIDTH = 390;

// ---------------------------------------------------------------------------
// The one thing a screen can echo back
// ---------------------------------------------------------------------------

// A test account's address is the only secret a screen ever shows: the access
// form's code step renders "Signing in as <address>" from what was typed
// (`src/client-views.mjs`). Anything read off a page can therefore carry one,
// and everything read off a page ends up in a failure message or a diagnostic.
//
// So it is masked twice: once **inside the page**, so an address never crosses
// into this process at all, and once here, over everything on its way into a
// message — the belt for the in-page braces, and the one that can be tested
// without a browser. `ADDRESS` is the shape an address has in page text:
// non-space either side of an `@`, stopping at the quoting a page or a JSON
// dump puts around it, including the backslash that escapes that quoting.
const ADDRESS = /[^\s<>"'\\]+@[^\s<>"'\\]+/g;
export const ADDRESS_MASK = "<address>";

/** Mask every address in one string, or in anything stringified. */
export const redactAddresses = (value) =>
  value === null || value === undefined
    ? value
    : String(value).replace(ADDRESS, ADDRESS_MASK);

// ---------------------------------------------------------------------------
// Bounded condition waits
// ---------------------------------------------------------------------------

// What a failing wait reports: the case on screen, every badge it carries, any
// refusal it is announcing, the sections it rendered, and the end of the text
// (the top of a staff case is its header, which says the same on every tab).
const screenText = async (page) => {
  try {
    const read = await page.evaluate(() => {
      // The access screen echoes the address somebody typed, and a failure
      // message is printed. Addresses are redacted in the page, so one cannot
      // reach this process at all — the same rule the Task 5A gate keeps.
      const safe = (value) =>
        String(value ?? "").replace(/[^\s<>"'\\]+@[^\s<>"'\\]+/g, "<address>");
      const text = safe(
        (document.querySelector("#main")?.innerText ?? "").replace(/\s+/g, " "),
      );
      return JSON.stringify({
        title:
          document.querySelector("#case-title")?.textContent.trim() ??
          document.querySelector("#main h1")?.textContent.trim() ??
          null,
        badges: [...document.querySelectorAll(".badge, .lifecycle-stage")].map((badge) =>
          badge.textContent.trim(),
        ),
        alert: document.querySelector('[role="alert"]')
          ? safe(document.querySelector('[role="alert"]').innerText.replace(/\s+/g, " ").trim())
          : null,
        toast: safe(document.querySelector("#toast")?.textContent.trim()) || null,
        notices: (window.__vitallyAlerts ?? null)?.map(safe) ?? null,
        sections: [...document.querySelectorAll(".panel h2")].map((heading) =>
          heading.textContent.trim(),
        ),
        tail: text.slice(-700),
      });
    });
    // Masked in the page already; masked again on the way into the message.
    return redactAddresses(read);
  } catch {
    return "<the page could not be read>";
  }
};

/**
 * Wait for a predicate evaluated **in the page**, with a bound and a message
 * that says what was being waited for and what the screen showed instead.
 */
export async function waitFor(page, what, predicate, arg, timeout = ARRIVAL_MS) {
  try {
    await page.waitForFunction(predicate, arg, { timeout, polling: 150 });
  } catch (error) {
    throw new Error(
      `Timed out after ${timeout}ms waiting for ${what}. The screen read: ${await screenText(page)}`,
      { cause: error },
    );
  }
}

/** Wait until the visible page contains this text. */
export const waitForText = (page, text, timeout = ARRIVAL_MS) =>
  waitFor(
    page,
    `the text ${JSON.stringify(text)}`,
    (needle) => (document.querySelector("#app")?.innerText ?? "").includes(needle),
    text,
    timeout,
  );

/** Wait until the visible page no longer contains this text. */
export const waitForTextGone = (page, text, timeout = ARRIVAL_MS) =>
  waitFor(
    page,
    `the text ${JSON.stringify(text)} to disappear`,
    (needle) => !(document.querySelector("#app")?.innerText ?? "").includes(needle),
    text,
    timeout,
  );

// Where a page states a labelled fact: a `detail-row` (a span and a strong),
// a line of Case details (a dt and a dd), or a person in the case header (a
// span and a b). HAS_DETAIL below reads the same three; a predicate runs in
// the page, so it can't share this list.
const DETAIL_ROWS = ".detail-row, .case-facts > div, .case-person";
const DETAIL_LABEL = "span, dt";
const DETAIL_VALUE = "strong, dd, b";

/** Wait for one labelled fact to carry this exact value. */
export const waitForDetail = (page, label, value, timeout = ARRIVAL_MS) =>
  waitFor(
    page,
    `the detail ${JSON.stringify(label)} to read ${JSON.stringify(value)}`,
    HAS_DETAIL,
    { label, value },
    timeout,
  );

/**
 * Wait for a badge with this exact label. Document-request statuses, review
 * attempts and office tasks all state themselves in one, and a case's stage in
 * the case page's `.lifecycle-stage`; colour is never their only signal — the
 * words are what this reads.
 */
export const waitForBadge = (page, label, timeout = ARRIVAL_MS) =>
  waitFor(
    page,
    `a badge reading ${JSON.stringify(label)}`,
    HAS_BADGE,
    label,
    timeout,
  );

/** The one visible value of a labelled fact, for a report or an assertion. */
export async function readDetail(page, label) {
  return await page.evaluate(
    ({ wanted, rows, name, value }) =>
      [...document.querySelectorAll(rows)]
        .find((row) => row.querySelector(name)?.textContent.trim() === wanted)
        ?.querySelector(value)
        ?.textContent.trim() ?? null,
    { wanted: label, rows: DETAIL_ROWS, name: DETAIL_LABEL, value: DETAIL_VALUE },
  );
}

export const pageText = (page) => page.locator("#app").innerText();

// ---------------------------------------------------------------------------
// Controls
// ---------------------------------------------------------------------------

// How long the page must hold still before a click is sent.
//
// A re-render burst is several rebuilds a few hundred milliseconds apart — two
// `cases` rows per accepted action, plus a row per related table — so a short
// window can fall in a gap between two of them and let a press go out just as
// the next one lands. At 300ms about two presses per run reached nothing at
// all; at this length none did. It is the cost of pressing only into a page
// that is actually still.
const QUIET_MS = 600;
// How long a press's click is given to reach its control once it was sent.
// The click event is dispatched as the pointer comes up, so this only has to
// cover the round trip that reads the page's record of it.
const DELIVERY_MS = 1_000;
// How often the stillness conditions are looked at.
const QUIET_POLL_MS = 100;

// ---------------------------------------------------------------------------
// What the page is fetching and being told, seen from outside it
// ---------------------------------------------------------------------------

// Each page's application traffic, attached once: the requests to the database
// (`/rest/v1/`: table reads and RPCs alike) that have been sent and not yet
// answered, when one last started or ended, and when a Realtime change
// notification (`postgres_changes`) last arrived on any of its sockets. A page
// event stays with its page across reloads, so attaching once is enough.
const traffic = new WeakMap();

// A read that has gone unanswered for this long is not a redraw about to land
// but a request an offline engine left hanging (Firefox keeps one pending
// instead of failing it), so it stops holding the page.
const ABANDONED_MS = ARRIVAL_MS;
const inFlight = (record, now) =>
  [...record.pending].filter(([, sent]) => now - sent < ABANDONED_MS).map(([request]) => request);

/**
 * Start watching one page's database reads and change notifications, if this
 * page is not watched yet. Called as soon as a story window opens (from
 * `guardToast`, before sign-in, so the Realtime socket is seen from its first
 * frame) and again, lazily, by `waitForQuiet`. A reply to a request sent
 * before the watch began is simply not counted, never counted below zero.
 */
export function trackAppTraffic(page) {
  let record = traffic.get(page);
  if (record) return record;
  record = { pending: new Map(), lastRequest: 0, lastChange: 0 };
  traffic.set(page, record);
  const isRead = (request) => request.url().includes("/rest/v1/");
  page.on("request", (request) => {
    if (!isRead(request)) return;
    record.lastRequest = Date.now();
    record.pending.set(request, record.lastRequest);
  });
  const settled = (request) => {
    if (record.pending.delete(request)) record.lastRequest = Date.now();
  };
  page.on("requestfinished", settled);
  page.on("requestfailed", settled);
  page.on("websocket", (socket) =>
    socket.on("framereceived", ({ payload }) => {
      if (String(payload).includes("postgres_changes")) record.lastChange = Date.now();
    }),
  );
  return record;
}

// How long ago `#app` (or the toast beside it) last changed, in this
// document; the observer is installed on the first look, which therefore
// reads as "just changed". Null while there is no `#app` to watch.
const domStillFor = () => {
  const app = document.querySelector("#app");
  if (!app) return null;
  if (!window.__vitallyQuiet) {
    window.__vitallyQuiet = { last: performance.now() };
    window.__vitallyQuiet.observer = new MutationObserver(() => {
      window.__vitallyQuiet.last = performance.now();
    });
    window.__vitallyQuiet.observer.observe(app, { childList: true, subtree: true });
    // The toast lives beside #app, not in it: a toast arriving or going
    // is the page changing too.
    const toast = document.querySelector("#toast");
    if (toast)
      window.__vitallyQuiet.observer.observe(toast, { childList: true, subtree: true, characterData: true });
    return 0;
  }
  return performance.now() - window.__vitallyQuiet.last;
};

/**
 * Wait until the page has stopped rebuilding itself **and nothing is on its
 * way to rebuild it**.
 *
 * `render()` replaces `#app`'s whole contents, and a burst of them arrives
 * whenever another window works: every accepted action publishes two `cases`
 * rows, and each one makes this window re-read and re-render. A click sent into
 * that burst is a race — the control it was aimed at is replaced underneath it,
 * and an action built from a revision the burst has already moved is refused.
 * A spell with no redraw is not enough on its own: a re-read takes seconds in
 * Firefox, so a notification can have arrived, or a read can be in flight,
 * while the page looks still, and its redraw then lands under the press (#183).
 *
 * So the page counts as still only when, at one and the same look, all three
 * hold: `#app` has not changed for `quiet` ms; no read of the database is in
 * flight, nor started or ended in the last `quiet` ms (a refresh is a chain of
 * reads, one after another; a read left unanswered for `ABANDONED_MS` no
 * longer counts); and no change notification has arrived in the
 * last `quiet` ms. That is the same idea as Playwright's own actionability
 * check, which waits for an element to stop moving.
 *
 * This is a condition, not a sleep: it watches real DOM mutations and real
 * traffic, and gives up loudly at its bound, saying which condition never held.
 */
export async function waitForQuiet(page, { quiet = QUIET_MS, timeout = ARRIVAL_MS } = {}) {
  const record = trackAppTraffic(page);
  const started = Date.now();
  let blocked = [];
  for (;;) {
    if (page.isClosed()) throw new Error("The page closed while waiting for it to hold still.");
    // A look that cannot be taken (the document is being replaced) is a page
    // that is not still yet.
    const dom = await page.evaluate(domStillFor).catch(() => null);
    const now = Date.now();
    blocked = [];
    if (dom === null) blocked.push("there was no page to watch (#app was missing or the document was loading)");
    else if (dom <= quiet) blocked.push(`the page was still rebuilding itself (it last changed ${Math.round(dom)}ms before)`);
    const reads = inFlight(record, now);
    if (reads.length)
      blocked.push(
        `${reads.length} request(s) to the database were in flight (${reads
          .map((request) => new URL(request.url()).pathname)
          .join(", ")})`,
      );
    else if (now - record.lastRequest <= quiet)
      blocked.push(`a request to the database had ended only ${now - record.lastRequest}ms before`);
    if (now - record.lastChange <= quiet)
      blocked.push(`a change notification had arrived only ${now - record.lastChange}ms before`);
    if (!blocked.length) return;
    if (now - started >= timeout) break;
    await new Promise((resolve) => setTimeout(resolve, QUIET_POLL_MS));
  }
  throw new Error(
    redactAddresses(
      `Timed out after ${timeout}ms waiting for the page to hold still for ${quiet}ms. ` +
        `At the last look ${blocked.join("; ")}. `,
    ) + `The screen read: ${await screenText(page)}`,
  );
}

// ---------------------------------------------------------------------------
// A press that knows whether it arrived
// ---------------------------------------------------------------------------

// Every press that reached nothing and was sent again, in the order it
// happened, with the page it was on: the story puts them in its evidence by
// window, never leaves one out, and fails if there is any (#186).
const redelivered = [];
let pressCount = 0;

/**
 * The presses that reached nothing and were sent once more, since `since`
 * (a `Date.now()` value): `{ page, what, at, repeat }`, where `repeat` says
 * whether the second press arrived.
 */
export const redeliveredPresses = (since = 0) => redelivered.filter((entry) => entry.at >= since);

/**
 * Press one control with the pointer, into a still page, and make sure the
 * click reached it.
 *
 * Before the click, a one-shot listener is put on `document` in the capture
 * phase, so it hears the click before the application does. It notes the press
 * when the click's target is inside an element matching `selector` (and, when
 * `text` is given, one whose words include it) — matched by selector, not by
 * element, so a control redrawn identically still counts. If the click
 * replaced the document (a reload, a sign-out), the listener's record goes with
 * it, and that counts as arrived too: something clearly happened.
 *
 * A click that reached nothing is the one a redraw swallowed: the pointer went
 * down on one control and came up on its replacement, so the browser fired no
 * click and the application never heard of it. The app now holds every redraw
 * while a press is in progress (#186), so this should not happen; when it
 * does, it is an app defect, and the story fails on it in its last phase.
 * Such a press sent nothing, so sending it again is safe even for a toggle or
 * a workflow action: it is sent once more, after the page is still again, and
 * recorded, so the order can go on and its evidence say where it happened.
 * Twice is a failure at once, with what the screen read. A press that did
 * arrive is never repeated here; whether it did what it should is the
 * caller's own wait.
 *
 * `prepare` runs before each attempt's stillness wait — a form's fill, which a
 * redraw can have emptied before the repeat.
 */
export async function pressControl(page, locator, { selector, text = null, what = selector, prepare, timeout = CLICK_MS }) {
  let entry = null;
  for (let attempt = 1; attempt <= 2; attempt += 1) {
    if (prepare) await prepare();
    await waitForQuiet(page);
    pressCount += 1;
    const token = `press-${pressCount}`;
    await page.evaluate(
      ({ token: mark, selector: wanted, text: words }) => {
        window.__vitallyPress?.remove?.();
        const record = { token: mark, heard: false };
        const listener = (event) => {
          const target = event.target instanceof Element ? event.target : event.target?.parentElement;
          const hit = target?.closest(wanted);
          if (!hit || (words && !(hit.textContent ?? "").includes(words))) return;
          record.heard = true;
        };
        record.remove = () => document.removeEventListener("click", listener, true);
        document.addEventListener("click", listener, true);
        window.__vitallyPress = record;
      },
      { token, selector, text },
    );
    let delivered;
    try {
      await locator.click({ timeout });
      delivered = await page
        .waitForFunction(
          // No record, or another one: the click replaced this document.
          (mark) => !window.__vitallyPress || window.__vitallyPress.token !== mark || window.__vitallyPress.heard,
          token,
          { timeout: DELIVERY_MS, polling: 50 },
        )
        .then(
          () => true,
          (error) => {
            if (error?.name === "TimeoutError") return false;
            // The document went while it was being read: the press did something.
            if (!page.isClosed() && /context|navigat|destroyed|detached/i.test(String(error?.message))) return true;
            throw error;
          },
        );
    } finally {
      await page
        .evaluate((mark) => {
          if (window.__vitallyPress?.token !== mark) return;
          window.__vitallyPress.remove();
          window.__vitallyPress = null;
        }, token)
        .catch(() => {});
    }
    if (entry) entry.repeat = delivered ? "arrived" : "reached nothing again";
    if (delivered) return { attempts: attempt };
    if (!entry) {
      entry = { page, what, at: Date.now(), repeat: null };
      redelivered.push(entry);
    }
  }
  throw new Error(
    `The press on ${what} reached nothing twice: neither click arrived at a control matching ` +
      `${JSON.stringify(selector)}${text ? ` and reading ${JSON.stringify(text)}` : ""} ` +
      `(a redraw between the pointer going down and coming up swallows a click). ` +
      `The screen read: ${await screenText(page)}`,
  );
}

/**
 * Make a change from outside this window (`change`, usually a no-change
 * update on a case it shows) and wait until it has rebuilt the page: `#main`
 * carries a marker before the change, and a rebuilt `#main` does not.
 */
export async function rebuiltBy(page, change, what = "a change from elsewhere") {
  await page.evaluate(() => document.querySelector("#main")?.setAttribute("data-rebuild-marker", "1"));
  await change();
  await waitFor(
    page,
    `${what} to rebuild the page`,
    () => Boolean(document.querySelector("#main")) && !document.querySelector("#main[data-rebuild-marker]"),
    undefined,
    ARRIVAL_MS,
  );
  await waitForQuiet(page);
}

export async function clickAction(page, action, { attributes = "", timeout = CLICK_MS } = {}) {
  const selector = `[data-action="${action}"]${attributes}`;
  await pressControl(page, page.locator(selector).first(), { selector, what: `the ${action} control`, timeout });
}

/**
 * Show the case-page tab that holds a control, when it is on a hidden tab. The
 * case page renders every tab and hides the inactive ones (restyle PR 2), so a
 * control can exist and still be unreachable until its tab is chosen.
 */
export async function revealCaseControl(page, selector) {
  const panel = await page.evaluate(
    (wanted) => document.querySelector(wanted)?.closest('[role="tabpanel"][hidden]')?.id ?? null,
    selector,
  );
  if (!panel) return;
  const tab = `[role="tab"][aria-controls="${panel}"]`;
  await pressControl(page, page.locator(tab), { selector: tab, what: `the tab for ${panel}` });
  await waitFor(
    page,
    `the ${panel} tab to be shown`,
    (id) => document.getElementById(id)?.hidden === false,
    panel,
    RENDER_MS,
  );
}

/** Show one case-page tab by its key (overview, intake, documents, followup, history). */
export async function openCaseTab(page, key) {
  const tab = `#case-tab-${key}`;
  await pressControl(page, page.locator(tab), { selector: tab, what: `the ${key} tab` });
  await waitFor(
    page,
    `the ${key} tab to be shown`,
    (id) => document.getElementById(id)?.hidden === false,
    `case-panel-${key}`,
    RENDER_MS,
  );
}

export async function clickCaseAction(page, type, { attributes = "", timeout = CLICK_MS } = {}) {
  const selector = `[data-case-action="${type}"]${attributes}`;
  await waitForQuiet(page);
  await revealCaseControl(page, selector);
  await pressControl(page, page.locator(selector).first(), { selector, what: `the ${type} action`, timeout });
}

export const caseActionCount = (page, type, attributes = "") =>
  page.locator(`[data-case-action="${type}"]${attributes}`).count();

// What the application says when the revision an action was built from has
// already moved: the banner's words and the toast's words for the same refusal.
const STALE_REVISION = /Someone else (changed|updated) this/;

// Every sentence the application uses to refuse a workflow action, from
// `src/errors.mjs`'s one message per domain code plus the controller's two
// re-wordings of a conflict. A notice matching none of these is a confirmation.
export const REFUSAL_NOTICE =
  /Someone else (changed|updated) this|not available right now|do not have access to this step|no longer available|different volunteer has to review|not qualified for this step|check the information and try again|cannot reach the server/;

// The facts a workflow interaction is expected to produce, as predicates the
// page evaluates for itself.
export const HAS_BADGE = (wanted) =>
  [...document.querySelectorAll(".badge, .lifecycle-stage")].some(
    (badge) => badge.textContent.trim() === wanted,
  );
export const HAS_TEXT = (wanted) =>
  (document.querySelector("#main")?.innerText ?? "").includes(wanted);
export const HAS_DETAIL = ({ label, value }) =>
  [...document.querySelectorAll(".detail-row, .case-facts > div, .case-person")].some(
    (row) =>
      row.querySelector("span, dt")?.textContent.trim() === label &&
      row.querySelector("strong, dd, b")?.textContent.trim() === value,
  );

/**
 * Perform one workflow interaction and wait for the fact it should produce,
 * repeating it **only** when repeating is provably safe.
 *
 * Two things can swallow a workflow click, and this run measured both:
 *
 *   * the page rebuilds itself underneath the pointer — every accepted action
 *     publishes two `cases` rows, and each one makes the other window re-read
 *     and re-render — so the press can land on a control that no longer exists
 *     and nothing happens at all;
 *   * the action carries the revision this window last read, and the other
 *     window's work can move it first, so the server refuses it as a conflict
 *     and the screen says to check it and try again.
 *
 * The first is caught inside `press()` now: the press helpers confirm their
 * click reached its control and send it once more if it did not
 * (`pressControl`), so a press that gets here arrived. The second is repeated
 * on sight, because a conflict is proof nothing was applied. A press that
 * arrived and still produced nothing (`lost`) is repeated only when
 * `safeToRepeat()` says the server state has not moved — so a slow-but-accepted
 * action is never sent twice — and the story reports every one (Ruling R65).
 * Anything else is reported, with what the page said since the press.
 *
 * `refusals` carries, for each conflict, both what the window *recorded* and
 * what it is **still showing** at the moment the retry is about to go out —
 * which is several seconds and at least one background change after the
 * refusal, because the wait above ran out first. A refusal the person has not
 * acted on has to survive that (Ruling R65); the caller asserts it.
 */
export async function pressUntilEffect(
  page,
  { press, ready, arg, what, tries = 3, safeToRepeat },
) {
  let conflicts = 0;
  let lost = 0;
  const refusals = [];
  for (let attempt = 1; attempt <= tries; attempt += 1) {
    const before = (await readAlerts(page))?.length ?? 0;
    await press();
    try {
      await page.waitForFunction(ready, arg, { timeout: RENDER_MS, polling: 150 });
      return { attempts: attempt, conflicts, lost, refusals };
    } catch (error) {
      const since = ((await readAlerts(page)) ?? []).slice(before);
      if (since.some((line) => STALE_REVISION.test(line))) {
        conflicts += 1;
        refusals.push({
          recorded: since.find((line) => STALE_REVISION.test(line)),
          onScreen: await alertText(page),
        });
        continue;
      }
      const repeatable = since.length === 0 && (await safeToRepeat?.());
      if (!repeatable)
        throw new Error(
          redactAddresses(
            `The press never produced ${what} (attempt ${attempt} of ${tries}). ` +
              `What it said since the press: ${JSON.stringify(since)}. `,
          ) + `The screen read: ${await screenText(page)}`,
          { cause: error },
        );
      lost += 1;
    }
  }
  throw new Error(
    `${what} never arrived: ${conflicts} stale-revision refusals and ${lost} presses that arrived and produced nothing, in ${tries} attempts.`,
  );
}

/** `pressUntilEffect` for a plain workflow button. */
export const clickCaseActionUntil = (page, type, options) =>
  pressUntilEffect(page, {
    press: () => clickCaseAction(page, type, { attributes: options.attributes ?? "" }),
    ...options,
  });

/** `pressUntilEffect` for a staff form: a repeat re-fills before it re-sends. */
export const submitCaseFormUntil = (page, type, fields, options) =>
  pressUntilEffect(page, {
    press: () =>
      submitCaseForm(page, type, fields, { attributes: options.attributes ?? "" }),
    ...options,
  });

/**
 * The control one visible field label names, resolved through the `for`
 * association the label carries — not by accessible-name matching, which reads
 * a wrapped `<select>`'s own options as part of the label's text and so never
 * matches a select's caption. A label with no control is a defect report, with
 * the labels the form did offer and what it read.
 */
export async function fieldByLabel(form, label, what = "this") {
  const id = await form.evaluate(
    (element, wanted) =>
      [...element.querySelectorAll("label")]
        .find((entry) => entry.querySelector("span")?.textContent.trim() === wanted)
        ?.getAttribute("for") ?? null,
    label,
  );
  if (!id)
    throw new Error(
      redactAddresses(
        `The ${what} form has no field labelled ${JSON.stringify(label)}. ` +
          `Its labels were ${JSON.stringify(await form.locator("label").allInnerTexts())}. ` +
          `It read: ${(await form.innerText()).replace(/\s+/g, " ").slice(0, 300)}`,
      ),
    );
  return form.locator(`[id="${id}"]`);
}

/**
 * Fill one staff form and press its own submit button. The form is found by
 * the action its submit control carries, so the fields filled are always the
 * ones that build that action's payload.
 */
export async function submitCaseForm(page, type, fields = {}, { attributes = "" } = {}) {
  const selector = `button[type="submit"][data-case-action="${type}"]${attributes}`;
  await waitForQuiet(page);
  await revealCaseControl(page, selector);
  const form = page.locator(`form:has(${selector})`).first();
  await form.waitFor({ state: "visible", timeout: RENDER_MS });
  // Still before the boxes are filled — a rebuild would empty a select, whose
  // value the wiring layer does not keep — and still again before the press.
  // A press that reached nothing is filled again before it is sent again,
  // since the redraw that swallowed it may have emptied the form.
  await waitForQuiet(page);
  const fill = async () => {
    for (const [label, value] of Object.entries(fields)) {
      const field = await fieldByLabel(form, label, type);
      await field.waitFor({ state: "visible", timeout: RENDER_MS });
      const tag = await field.evaluate((element) => element.tagName);
      if (tag === "SELECT") await field.selectOption(value, { timeout: CLICK_MS });
      else await field.fill(value, { timeout: CLICK_MS });
    }
  };
  await pressControl(page, form.locator(selector), { selector, what: `the ${type} form's submit`, prepare: fill });
}

/**
 * Tick a checkbox that re-renders the page around itself, and wait for the
 * rebuilt control to come back ticked. `.check()` cannot be used: the element
 * it clicked is detached by the re-render before it can confirm the state.
 */
export async function tickBox(page, id) {
  await waitForQuiet(page);
  await revealCaseControl(page, `#${id}`);
  await pressControl(page, page.locator(`#${id}`), { selector: `#${id}`, what: `the checkbox #${id}` });
  await waitFor(
    page,
    `the checkbox #${id} to come back ticked`,
    (selector) => document.querySelector(selector)?.checked === true,
    `#${id}`,
    RENDER_MS,
  );
}

/**
 * Focus a control and press a key until the page answers, inside one bound.
 *
 * A re-render arriving between the focus and the key press takes the keyboard
 * with it — `describeFocus` can only describe a control with an id or a name,
 * and a `data-action` button has neither — so a single attempt is a race with
 * whatever the subscription happens to deliver. Each attempt is its own short
 * condition wait, and the number of attempts is returned, because that count
 * *is* the measurement of how often the keyboard was dropped.
 */
export async function pressUntil(page, locator, key, ready, what, timeout = RENDER_MS) {
  const deadline = Date.now() + timeout;
  let attempts = 0;
  let last = null;
  while (Date.now() < deadline) {
    attempts += 1;
    await locator.focus();
    await page.keyboard.press(key);
    try {
      await page.waitForFunction(ready, undefined, { timeout: 1_000, polling: 100 });
      return attempts;
    } catch (error) {
      last = error;
    }
  }
  throw new Error(
    `Pressing ${key} never produced ${what} in ${timeout}ms (${attempts} attempts). The screen read: ${await screenText(page)}`,
    { cause: last },
  );
}

/** The first thing this page is announcing as a problem, if anything. */
export const alertText = async (page) =>
  redactAddresses(
    await page.evaluate(() => {
      const alert = document.querySelector('[role="alert"]');
      return alert
        ? alert.innerText
            .replace(/\s+/g, " ")
            .trim()
            .replace(/[^\s<>"'\\]+@[^\s<>"'\\]+/g, "<address>")
        : null;
    }),
  );

/**
 * Record every alert this page shows, each time it appears, including the
 * ones that are gone again before anybody looks.
 *
 * A notice can go before a check reads the screen: a toast times out, and a
 * banner goes when this window presses something else, opens another place or
 * is dismissed. (A background re-read is not one of those: the controller
 * leaves `state.error` alone when another window's change arrives.) Reading
 * the screen at the end would therefore under-report what the person saw —
 * and what they did not get time to read.
 *
 * An entry is words that are on screen now and were not at the last look, so
 * the same words shown again later (the same toast after a second claim, the
 * same refusal after a retry) are a new entry. A check that reads past a mark
 * (`slice(mark)`) sees what appeared after its mark. Words still on screen
 * from before the mark are not recorded again until they go and come back.
 *
 * This observes; it changes nothing. Re-install it after a reload, which
 * throws the record away with the document.
 */
export const watchAlerts = (page) =>
  page.evaluate(() => {
    if (window.__vitallyAlerts) return;
    window.__vitallyAlerts = [];
    const app = document.querySelector("#app");
    if (!app) return;
    // Recorded without the one thing a screen can echo back: whatever address
    // somebody typed into the access form. It never leaves the page.
    const safe = (value) =>
      String(value ?? "").replace(/[^\s<>"'\\]+@[^\s<>"'\\]+/g, "<address>");
    // What the last look found. A redraw replaces #app in one write, so a
    // notice that stays through it is in both looks and is not recorded twice.
    let showing = new Set();
    const sweep = () => {
      const seen = new Set();
      for (const node of document.querySelectorAll('[role="alert"]'))
        seen.add(safe(node.innerText.replace(/\s+/g, " ").trim()));
      // The toast carries only successes, information and warnings now
      // (errors go to the banner, in place, or into the open dialog), and it
      // is a status rather than an alert, so it needs its own look. Its words
      // stay in the host until 0.2 s after it hides, then go.
      const toast = document.querySelector("#toast")?.textContent.trim();
      if (toast) seen.add(`toast: ${safe(toast)}`);
      for (const text of seen)
        if (text && !showing.has(text)) window.__vitallyAlerts.push(text);
      showing = seen;
    };
    new MutationObserver(sweep).observe(app, { childList: true, subtree: true });
    // The toast's host sits beside #app, outside it, so it is watched on its own.
    const toast = document.querySelector("#toast");
    if (toast) new MutationObserver(sweep).observe(toast, { childList: true, subtree: true, characterData: true });
    sweep();
  });

// Hide a visible toast by its own Dismiss, pressed in the page: a toast that
// went by itself a moment ago leaves nothing to wait for, and the focus stays
// where it was. Then the pointer goes to the top centre ((0, 0) is the staff
// sidebar toggle), so it does not hold the next toast by hovering over it.
async function hideToast(page) {
  await page.evaluate(() => document.querySelector("#toast.visible .toast-dismiss")?.click());
  const width = page.viewportSize()?.width ?? DESKTOP.width;
  await page.mouse.move(Math.floor(width / 2), 2);
}

/**
 * A visible toast takes the pointer (it has a Dismiss) and holds itself while
 * hovered, so an action aimed under it would wait. Before every action, a
 * visible toast is dismissed first. A locator handler stays with its page
 * across reloads, so this is registered once per page.
 */
export async function guardToast(page) {
  // Every story window calls this as soon as it opens, so it is also where the
  // page's database reads and change notifications start being watched
  // (`waitForQuiet`), before sign-in opens the Realtime socket.
  trackAppTraffic(page);
  await page.addLocatorHandler(page.locator("#toast.visible"), () => hideToast(page), { noWaitAfter: true });
}

/** Dismiss a visible toast now (a screenshot is about to be taken), if there is one. */
export const clearToast = (page) => hideToast(page);

/**
 * Press the toast's Dismiss with the real pointer, once it has finished
 * arriving. The pointer and keyboard APIs never run a locator handler, so the
 * guard above does not hide the toast first.
 */
export async function pressToastDismiss(page) {
  await waitFor(
    page,
    "the toast to finish arriving",
    () => {
      const toast = document.querySelector("#toast.visible");
      return Boolean(toast) && toast.getAnimations().length === 0;
    },
    undefined,
    RENDER_MS,
  );
  const target = await page.evaluate(() => {
    const box = document.querySelector("#toast.visible .toast-dismiss")?.getBoundingClientRect();
    return box ? { x: box.x + box.width / 2, y: box.y + box.height / 2 } : null;
  });
  assert.ok(target, "the toast went before its Dismiss could be pressed");
  await page.mouse.click(target.x, target.y);
  const width = page.viewportSize()?.width ?? DESKTOP.width;
  await page.mouse.move(Math.floor(width / 2), 2);
}

export const readAlerts = async (page) =>
  (await page.evaluate(() => window.__vitallyAlerts ?? null))?.map(
    redactAddresses,
  ) ?? null;

// ---------------------------------------------------------------------------
// Staff navigation
// ---------------------------------------------------------------------------

export const WORK_BOARD_HEADING = "Work board";
export const OFFICE_BOARD_HEADING = "Office queue";
export const ALL_CASES_HEADING = "All cases";

/**
 * The name a staff account's sidebar says it is signed in as (OpenSpec change
 * add-staff-identity): its account row reads "Signed in as" in a `<small>`
 * and the person's name in a `<strong>`, or, once cleared (add-my-profile),
 * is the My profile link with the name as its second line. Null when there is no such row (a
 * no-access screen has none), so such a window can never pass for a staff
 * one.
 */
export const readSignedInAs = (page) =>
  page.evaluate(() => {
    const row = document.querySelector(".sidebar-account .account-row");
    // A cleared window's row is the My profile link: its second line is the name.
    if (row?.querySelector(".account-link span")?.textContent.trim() === "My profile")
      return row.querySelector(".account-link .account-name")?.textContent.trim() ?? "";
    if (row?.querySelector("small")?.textContent.trim() !== "Signed in as") return null;
    return row.querySelector("strong")?.textContent.trim() ?? "";
  });

/** Open one case from whichever board is on screen, by its reference. */
export async function openCaseByReference(page, reference) {
  // The volunteer board shows one tab at a time; its search reaches every case.
  if (await page.locator("#field-board-search").count()) await findOnBoard(page, reference);
  // A board redraws itself after an action (two `cases` rows, each re-read),
  // and a row replaced under the press loses the click, so the case never
  // opens: the press waits for a still board and confirms it arrived.
  const selector = `button.board-reference[data-reference="${reference}"]`;
  await pressControl(page, page.locator(selector).first(), { selector, what: `the board row for ${reference}` });
  await waitForCaseWorkspace(page, reference);
}

// ---------------------------------------------------------------------------
// The version-2 intake (part 4b2): sub-steps and their rail marks
// ---------------------------------------------------------------------------

/**
 * Wait until the version-2 form is on this sub-step. The form's
 * `data-substep` moves only once the move (and the save before it) has
 * landed, so this is the arrival signal; a heading or a rail link is not.
 */
export const waitForSubstep = (page, id, timeout = ARRIVAL_MS) =>
  waitFor(
    page,
    `the intake sub-step ${id}`,
    (wanted) => document.querySelector("#intake-v2-form")?.dataset.substep === wanted,
    id,
    timeout,
  );

/**
 * One sub-step's rail mark as drawn: `#rail-sub-<id, "." as "->-status`, its
 * class and its word. It is read even inside a collapsed step (the span is
 * there, only hidden), and is `null` when the sub-step is not on the rail.
 */
export const railSub = (page, id) =>
  page.evaluate((wanted) => {
    const span = document.getElementById(`rail-sub-${wanted.replace(/\./g, "-")}-status`);
    return span ? { className: span.className, text: span.textContent.trim() } : null;
  }, id);

/**
 * Wait until a version-2 draft is open on any sub-step: where a case opens
 * depends on what the client has done, and some callers only need the form.
 */
export const waitForIntakeV2 = (page, timeout = ARRIVAL_MS) =>
  waitFor(
    page,
    "the version-2 intake form",
    () => Boolean(document.querySelector("#intake-v2-form")?.dataset.substep),
    undefined,
    timeout,
  );

/**
 * Move the version-2 form by its rail, the way a person jumps around: a
 * collapsed step is opened by its toggle first (its links are hidden until
 * then), then the sub-step's link is pressed once. The move saves whatever is
 * dirty, and arrival is the form's own `data-substep`.
 */
export async function railJump(page, id) {
  const step = id.split(".")[0];
  await waitForQuiet(page);
  const open = await page.evaluate(
    (wanted) =>
      document.querySelector(`.rail-toggle[data-step-id="${wanted}"]`)?.getAttribute("aria-expanded") ===
      "true",
    step,
  );
  if (!open) {
    await page.locator(`.rail-toggle[data-step-id="${step}"]`).click({ timeout: CLICK_MS });
    await waitFor(
      page,
      `the rail step ${step} to open`,
      (wanted) => document.getElementById(`rail-subs-${wanted}`)?.hidden === false,
      step,
      RENDER_MS,
    );
    await waitForQuiet(page);
  }
  await page.locator(`.rail-sublink[data-substep="${id}"]`).click({ timeout: CLICK_MS });
  await waitForSubstep(page, id);
}

/**
 * The way a client reaches the Submit page (openspec change
 * gate-review-and-redesign-summary): 9.1 on the rail, then Continue on 9.1
 * and on 9.2. The draft must have no alerts. Controls are found by selector,
 * so it works in every language.
 */
export async function continueToSubmit(page) {
  await railJump(page, "review.check");
  for (const id of ["review.summary", "review.submit"]) {
    await waitForQuiet(page);
    await page.locator('#intake-v2-form button[type="submit"]').click({ timeout: CLICK_MS });
    await waitForSubstep(page, id);
  }
}

/**
 * Choose one radio answer on a version-2 form. A radio redraws the page around
 * itself, so its label is pressed and the rebuilt radio is read back, not
 * `check()`ed: the element Playwright pressed is gone by then.
 */
export async function chooseAnswer(page, id, value, scope = "client") {
  const radio = `#field-${scope}-${id}-${value}`;
  await waitForQuiet(page);
  await page.locator(`label[for="field-${scope}-${id}-${value}"]`).click({ timeout: CLICK_MS });
  await waitFor(
    page,
    `${id} to come back as ${value}`,
    (selector) => document.querySelector(selector)?.checked === true,
    radio,
    RENDER_MS,
  );
}

export const waitForCaseWorkspace = (page, reference, timeout = ARRIVAL_MS) =>
  waitFor(
    page,
    `the case workspace for ${reference}`,
    (wanted) =>
      document.querySelector("#case-reference")?.textContent.trim() === wanted,
    reference,
    timeout,
  );

/**
 * Open the board from the side menu, and wait for its own heading: the side
 * menu and a case's back link carry the same words on every page.
 */
export async function openBoard(page, heading = WORK_BOARD_HEADING) {
  await clickAction(page, "open-board");
  await waitForHeading(page, heading);
}

/** Wait for a page's own heading (an h1 or h2 in `#main`) to read exactly this. */
export const waitForHeading = (page, heading, timeout = RENDER_MS) =>
  waitFor(
    page,
    `the heading ${JSON.stringify(heading)}`,
    (wanted) => [...document.querySelectorAll("#main h1, #main h2")].some((node) => node.textContent.trim() === wanted),
    heading,
    timeout,
  );

/** Open All cases from the side menu. */
export async function openAllCases(page) {
  await clickAction(page, "open-cases");
  await waitForHeading(page, ALL_CASES_HEADING, ARRIVAL_MS);
  await page.locator(".case-pool").waitFor({ timeout: RENDER_MS });
}

/**
 * One case's row on whichever list is on screen. The Application ID is on the
 * row's link, not in its words. Follow-ups can list a case more than once:
 * `kind` names which of its rows.
 */
export const rowFor = (page, reference, { kind = "" } = {}) =>
  page
    .locator(kind ? `tr.queue-row[data-kind="${kind}"]` : "tr.board-row, tr.queue-row, tr.pool-row")
    .filter({ has: page.locator(`[data-reference="${reference}"]`) });

/** Open one menu by its key ("filter-language", "doc-photo_id-tp"), if it is closed. */
export async function openMenu(page, key) {
  const button = `[id="menu-${key}"]`;
  await waitForQuiet(page);
  await revealCaseControl(page, button);
  if ((await page.locator(button).getAttribute("aria-expanded", { timeout: RENDER_MS })) !== "true")
    await pressControl(page, page.locator(button), { selector: button, what: `the ${key} menu` });
  await page.locator(`[id="menu-${key}-list"]`).waitFor({ timeout: RENDER_MS });
}

// Choose one item of a menu and wait for the menu to close behind it: an open
// list covers what is under it.
async function chooseMenuItem(page, key, selector) {
  await openMenu(page, key);
  const list = `[id="menu-${key}-list"]`;
  const item = `${list} ${selector}`;
  await pressControl(page, page.locator(item), { selector: item, what: `${selector} in the ${key} menu` });
  await page.locator(list).waitFor({ state: "detached", timeout: ARRIVAL_MS });
}

/** Choose one value in a list's filter menu, by the filter's key. */
export const chooseFilter = (page, key, value) =>
  chooseMenuItem(page, `filter-${key}`, `[data-action="set-board-filter"][data-filter="${key}"][data-value="${value}"]`);

/** Choose a phase, or one of its stages, in All cases' stage menu. */
export const choosePoolStage = (page, { phase, stage = "all" }) =>
  chooseMenuItem(page, "filter-poolStage", `[data-action="set-pool-stage"][data-phase="${phase}"][data-stage="${stage}"]`);

/** Choose an action in a document's status menu; `attributes` names it. */
export const chooseStatusAction = (page, slot, attributes) =>
  chooseMenuItem(page, `doc-${slot.replace(/\./g, "-")}`, attributes);

/** Open one folded section of Intake answers, if it is folded. */
export async function openAnswers(page, stepId) {
  const toggle = `[id="answers-toggle-${stepId}"]`;
  await waitForQuiet(page);
  await revealCaseControl(page, toggle);
  if ((await page.locator(toggle).getAttribute("aria-expanded", { timeout: RENDER_MS })) !== "true")
    await pressControl(page, page.locator(toggle), { selector: toggle, what: `the answers section ${stepId}` });
  await page.locator(`[id="answers-${stepId}"]`).waitFor({ state: "visible", timeout: RENDER_MS });
}

/** How many cases the board says it is showing, and out of how many. */
export async function readBoardTotals(page) {
  const text = await page.locator(".staff-board .board-head").innerText();
  const match = /Showing (\d+) of (\d+)/.exec(text);
  return match
    ? { shown: Number(match[1]), total: Number(match[2]) }
    : { shown: null, total: null, text };
}

/** Search the volunteer board for one Application ID and wait for its row. */
export async function findOnBoard(page, reference) {
  await waitForQuiet(page);
  await page.locator("#field-board-search").fill(reference, { timeout: CLICK_MS });
  const submit = '#board-search-form button[type="submit"]';
  await pressControl(page, page.locator(submit), { selector: submit, what: "the board search" });
  await waitFor(
    page,
    `${reference} to be found on the board`,
    (wanted) =>
      [...document.querySelectorAll("button.board-reference")].some((button) => button.dataset.reference === wanted),
    reference,
    ARRIVAL_MS,
  );
}

/** Show one of the board's three tabs. */
export async function showBoardTab(page, value) {
  await clickAction(page, "set-board-filter", {
    attributes: `[data-filter="status"][data-value="${value}"]`,
  });
  await waitFor(
    page,
    `the ${value} tab to be shown`,
    (wanted) =>
      document
        .querySelector(`[data-filter="status"][data-value="${wanted}"]`)
        ?.getAttribute("aria-pressed") === "true",
    value,
    RENDER_MS,
  );
}

// ---------------------------------------------------------------------------
// Window-local state
// ---------------------------------------------------------------------------

/** What this window remembers for this user: the record the app itself wrote. */
export const readWindowState = (page, userId) =>
  page.evaluate((key) => {
    const raw = sessionStorage.getItem(key);
    if (raw === null) return null;
    try {
      return JSON.parse(raw);
    } catch {
      return "<unreadable>";
    }
  }, sessionStateKey(userId));

/** The client's own view of where it is, for a before/after comparison. */
export async function readClientPlace(page, userId) {
  const stored = await readWindowState(page, userId);
  const visible = await page.evaluate(() => ({
    heading: document.querySelector("#main h1")?.textContent.trim() ?? null,
    reference:
      document.querySelector(".id-pill strong,.application-meta span")?.textContent.trim() ??
      null,
    confirmed: document.querySelector("#field-confirmed")?.checked ?? null,
  }));
  return { stored, visible };
}

// ---------------------------------------------------------------------------
// Evidence
// ---------------------------------------------------------------------------

export const screenshotDir = (root) => path.join(root, "artifacts", "browser");

/**
 * One screen at both evidence widths. The narrow one also measures horizontal
 * overflow, because that is the width the measurement is about.
 *
 * Everything on these screens is fictional: the sample answers are invented,
 * the demo withholds the address line, and no access screen is ever captured —
 * that is the only screen carrying an email address.
 */
export async function capture(page, dir, name) {
  await mkdir(dir, { recursive: true });
  const files = [];
  let overflow = null;
  for (const width of SCREENSHOT_WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    const file = path.join(dir, `${name}-${width}.png`);
    await page.screenshot({ path: file, fullPage: true });
    files.push(path.relative(path.join(dir, "..", ".."), file));
    if (width === MOBILE_WIDTH) overflow = await measureOverflow(page);
  }
  await page.setViewportSize(DESKTOP);
  return { files, overflow };
}

export const measureOverflow = (page) =>
  page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));

/** Every console error a page has produced must be one we expected. */
export function assertConsoleQuiet(surface, { name, allow = [] }) {
  // Both lists are printed by a failing assertion, so both are masked first.
  assert.deepEqual(
    surface.pageErrors.map(redactAddresses),
    [],
    `${name}: the application threw in the page`,
  );
  const unexplained = surface.errors
    .filter((line) => !allow.some((pattern) => pattern.test(line)))
    .map(redactAddresses);
  assert.deepEqual(unexplained, [], `${name}: unexplained console errors`);
  return surface.errors.length;
}

// A refused request is logged by the engine itself, and several checks here
// refuse on purpose: a denied action (403), a stale revision or a refused
// payload (400/404/409), and everything a deliberately offline page cannot
// reach. Nothing else is allowed through.
export const REFUSAL_LINES = Object.freeze([
  /\b(400|401|403|404|409)\b/,
  /net::ERR_INTERNET_DISCONNECTED/i,
  /NetworkError|Failed to fetch|Load failed/i,
  /WebSocket/i,
  /Failed to load resource/i,
  // Firefox reports a request that never reached the server this way. It is
  // deliberately narrow: a real CORS *policy* failure names the missing header
  // instead, and would not be excused here.
  /Cross-Origin Request Blocked[\s\S]*CORS request did not succeed/,
]);
