import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { staffPausedScreen, clientPausedScreen } from "../src/paused-views.mjs";
import * as views from "../src/views.mjs";
import { viewLang } from "../src/language.mjs";
import { formatTime } from "../src/ui.mjs";
import { setHantMap, toHant } from "../src/hant.mjs";
import MAP from "../src/zh-hant.mjs";
import { textOf } from "./support/language-sweep.mjs";

// The paused screens (change add-pause-service, design D8). Fictional names only.
setHantMap(MAP);

const AT = "2027-02-06T15:00:00Z";
const EN = "ViTally is temporarily unavailable. Anything you've already saved is safe. We'll restore service as soon as we can.";
const HANS = "ViTally 暂时无法使用。您已保存的资料不会丢失。我们会尽快恢复服务。";

const paused = (over = {}) => ({ pausedAt: AT, pausedByName: "Jordan Lee", canResume: false, access: "staff", ...over });
const state = (over = {}, extra = {}) => ({
  session: "present",
  principal: null,
  connection: "online",
  error: null,
  dialog: null,
  lang: "en",
  paused: paused(over),
  ...extra,
});
// The visible words, without the switch and the buttons.
const words = (html) =>
  html
    .replace(/<div class="language-switch"[^]*?<\/div>/, "")
    .replace(/<button[^]*?<\/button>/g, "")
    .replace(/<[^>]+>/g, "")
    .replaceAll("&#39;", "'");

test("the staff screen says it is paused, by whom and when, and what to do", () => {
  const html = staffPausedScreen(state());
  const text = textOf(html).replaceAll("&#39;", "'");
  for (const line of [
    "ViTally is paused",
    `Paused by Jordan Lee on ${formatTime(AT)}.`,
    "Use the paper forms until a site coordinator turns ViTally back on.",
    "Anything that wasn't saved before the pause wasn't kept.",
  ])
    assert.ok(text.includes(line), line);
  assert.match(html, /data-action="sign-out"/);
  assert.doesNotMatch(html, /data-action="resume-service"|sidebar|app-shell|<input|<textarea/);
});

test("only a site coordinator's staff screen has Resume service", () => {
  const html = staffPausedScreen(state({ canResume: true }));
  assert.match(html, /data-action="resume-service"[^>]*>Resume service<\/button>/);
});

test("the pauser's name is escaped, and an unread pause names nobody", () => {
  assert.match(staffPausedScreen(state({ pausedByName: "<b>x</b>" })), /&lt;b&gt;x&lt;\/b&gt;/);
  assert.doesNotMatch(staffPausedScreen(state({ pausedByName: null, pausedAt: null })), /Paused by|null/);
});

test("a failed resume is said on the coordinator's paused screen", () => {
  const error = { code: "OFFLINE", message: "Network error. Please try again later." };
  const html = staffPausedScreen(state({ canResume: true }, { error }));
  assert.match(html, /role="alert"[^]*Network error[^]*data-action="dismiss-error"/);
  assert.doesNotMatch(staffPausedScreen(state({}, { error })), /role="alert"/);
});

for (const [lang, expected] of [["en", EN], ["zh-Hans", HANS], ["zh-Hant", toHant("ViTally 暂时无法使用。") + toHant("您已保存的资料不会丢失。我们会尽快恢复服务。")]]) {
  test(`the client screen in ${lang} holds the exact text, the switch and sign-out only`, () => {
    const html = clientPausedScreen(state({ access: "applicant", canResume: false }), lang);
    const separator = lang === "en" ? " " : "";
    const text = [...html.matchAll(/<(?:h1|p)[^>]*>([^<]*)<\/(?:h1|p)>/g)].map((m) => m[1]);
    assert.equal(text.join(separator).replaceAll("&#39;", "'"), expected);
    assert.equal(words(html).replace(/\s/g, ""), expected.replace(/\s/g, ""));
    assert.match(html, /class="language-switch"/);
    assert.match(html, /data-action="sign-out"/);
    assert.doesNotMatch(html, /Jordan|2027|paper|Airtable|resume-service|sidebar|tel:/);
  });
}

test("the page around a paused screen draws no header, banner, dialog or footer", () => {
  for (const access of ["staff", "applicant"]) {
    const s = state(
      { access },
      { dialog: "help", connection: "offline", error: { code: "PAUSED", message: "ViTally is temporarily unavailable." } },
    );
    const html = views.page(s, "<main id=\"main\">BODY</main>");
    assert.match(html, /BODY/);
    assert.doesNotMatch(html, /client-bar|connection-notice|problem-banner|modal|site-footer/);
  }
});

test("the staff paused screen is English whatever the browser chose", () => {
  assert.equal(viewLang(state({}, { lang: "zh-Hans" })), "en");
  assert.equal(viewLang(state({ access: "applicant" }, { lang: "zh-Hans" })), "zh-Hans");
});

test("back online is not announced over the paused screen", () => {
  const online = { connection: "online", paused: null };
  assert.equal(views.announcesBackOnline("offline", online), true);
  assert.equal(views.announcesBackOnline("reconnecting", online), true);
  assert.equal(views.announcesBackOnline("unknown", online), false);
  assert.equal(views.announcesBackOnline("offline", { ...online, paused: paused() }), false);
});

// app.mjs has no DOM harness; the browser story proves what these lines do.
test("app.mjs wires the paused screens and the Service card", () => {
  const app = readFileSync(new URL("../src/app.mjs", import.meta.url), "utf8");
  assert.match(app, /state\.paused\.access === "staff" \? staffPausedScreen\(state\) : clientPausedScreen\(state, viewLang\(state\)\)/);
  assert.match(app, /if \(views\.announcesBackOnline\(drawnConnection, state\)\)/);
  assert.match(app, /openDialog\("pause-service", null, describeFocus\(target\)\)/);
  assert.match(app, /await controller\.pauseService\(\)/);
  assert.match(app, /await controller\.resumeService\(\)/);
});

test("Resume service is drawn busy while its call is out", () => {
  const busy = staffPausedScreen(state({ canResume: true }, { busy: true }));
  assert.match(busy, /data-action="resume-service" disabled aria-busy="true"/);
  assert.doesNotMatch(staffPausedScreen(state({ canResume: true })), /disabled|aria-busy/);
});
