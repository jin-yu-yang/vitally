// The paused screens (change add-pause-service, design D8): what a window
// shows in place of every page while its workspace is paused. No sidebar, no
// list, no header: the staff one is English; the client one speaks the chosen
// language and keeps the language switch and sign-out.
import { esc, button, icon, formatTime } from "./ui.mjs";
import { languageSwitch } from "./views.mjs";
import { t } from "./client-text.mjs";

const screen = (inside) =>
  `<div class="client-shell"><main id="main" class="narrow" tabindex="-1"><div class="center-icon">${icon("clock")}</div>${inside}</main></div>`;

export function staffPausedScreen(state) {
  const { pausedAt, pausedByName, canResume } = state.paused;
  const at = formatTime(pausedAt);
  // A pause that couldn't be read names nobody.
  const who = pausedByName && at ? `<p>Paused by ${esc(pausedByName)} on ${esc(at)}.</p>` : "";
  // Only Resume can fail here, so only its button's screen says a failure.
  const failed =
    canResume && state.error
      ? `<div class="problem-banner" role="alert">${icon("help")}<span>${esc(state.error.message)}</span>${button("Dismiss", "dismiss-error", "inline")}</div>`
      : "";
  return screen(
    `<div class="page-intro centered"><h1>ViTally is paused</h1>${who}<p>Use the paper forms until a site coordinator turns ViTally back on.</p><p>${esc(
      "Anything that wasn't saved before the pause wasn't kept.",
    )}</p></div>${failed}<div class="panel">${canResume ? button("Resume service", "resume-service", "primary full", state.busy ? 'disabled aria-busy="true"' : "") : ""}${button("Sign out", "sign-out", "text")}</div>`,
  );
}

export function clientPausedScreen(state, lang = "en") {
  return screen(
    `<div class="page-intro centered"><h1>${esc(t("paused.title", {}, lang))}</h1><p>${esc(t("paused.body", {}, lang))}</p></div><div class="panel">${languageSwitch(lang)}${button(esc(t("frame.sign_out", {}, lang)), "sign-out", "text")}</div>`,
  );
}
