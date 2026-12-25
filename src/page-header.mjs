// The header every staff page starts with (change
// streamline-work-lists-and-case-page): the page's one title, the check-in
// control beside it, and the page's actions. Pure: state in, HTML out.
import { esc, icon, button } from "./ui.mjs";
import { isStaffWindow } from "./contracts.mjs";
import { awaitingClearance } from "./clearance.mjs";
import { timeLabel, shiftLine } from "./volunteer-check-in.mjs";

/**
 * `title` is text; `titleHtml` is HTML already escaped, used instead of it.
 * `titleId` names the title so that code can move the keyboard to it. `line`
 * sits above the title, in small capitals with `capitals`. `back` is
 * `{label, action}`, under the intro; with `above` it comes before the title,
 * and `id` tells it from a side menu button with the same action. `checkIn`
 * and `actions` are HTML.
 */
export function pageHeader({
  line = "",
  capitals = false,
  title = "",
  titleHtml = "",
  titleId = "",
  intro = "",
  back = null,
  checkIn = "",
  actions = "",
}) {
  const above = !line ? "" : capitals ? `<span class="overline">${esc(line)}</span>` : `<p class="page-line">${esc(line)}</p>`;
  const heading = `<h1${titleId ? ` id="${esc(titleId)}" tabindex="-1"` : ""}>${titleHtml || esc(title)}</h1>`;
  const under = intro ? `<p>${esc(intro)}</p>` : "";
  const way = back
    ? button(`${icon("back")} ${esc(back.label)}`, back.action, back.above ? "text page-back" : "text", back.id ? `id="${esc(back.id)}"` : "")
    : "";
  const block = back?.above ? `${way}${above}${heading}${under}` : `${above}${heading}${under}${way}`;
  return `<div class="page-intro page-header"><div class="page-heading">${block}</div>${checkIn}${
    actions ? `<div class="page-actions">${actions}</div>` : ""
  }</div>`;
}

/**
 * Check in, or since when and Check out (capability `volunteer-check-in`): a
 * cleared staff window's, when the last `vitally_my_check_in` read said
 * canCheckIn. Never on the setup screen (an uncleared window) or for a client.
 * Both buttons have one id, so the keyboard stays when one replaces the other.
 */
export function checkInControl(state) {
  if (!isStaffWindow(state?.principal) || awaitingClearance(state)) return "";
  const checkIn = state.checkIn;
  if (checkIn?.canCheckIn !== true) return "";
  const extra = `id="check-in-button"${checkIn.busy === true ? ' disabled aria-busy="true"' : ""}`;
  if (checkIn.open)
    return `<div class="check-in-control checked-in"><span class="check-in-since">Checked in since ${esc(
      timeLabel(checkIn.open.checkedInAt),
    )}</span>${button("Check out", "check-out", "secondary", extra)}</div>`;
  const shift = shiftLine(checkIn.shifts, checkIn.today);
  return `<div class="check-in-control">${shift ? `<span class="check-in-shift">${esc(shift)}</span>` : ""}${button(
    "Check in",
    "check-in",
    "primary",
    extra,
  )}</div>`;
}
