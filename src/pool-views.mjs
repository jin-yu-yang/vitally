import { STAGES, CLOSING_REASONS } from "./contracts.mjs";
import { phaseTab, describeStage, CLOSING_REASON_NAMES } from "./domain.mjs";
import { clientLanguages, languageOptions, languageSummary, speaksLanguage, serviceLabel } from "./intake-catalogue.mjs";
import { esc, icon, relativeDay, stageBadge, languageCell, loadingLine, unloadedLine, emptyState } from "./ui.mjs";
import { sortLabels } from "./case-labels.mjs";
import { menu, filterMenu, clearFilters } from "./menu.mjs";
import { caseLink } from "./case-names.mjs";
import { listPhone, rowLabels, when } from "./staff-views.mjs";

export const POOL_TABS = Object.freeze([
  ["all", "All cases"],
  ["intake", "Intake"],
  ["available", "Unclaimed"],
  ["preparation", "Waiting for preparation"],
  ["review", "Waiting for review"],
  ["signing", "Waiting on client"],
  ["filing", "Filing"],
  ["attention", "Needs attention"],
  ["done", "Done"],
  ["closed", "Closed"],
]);
const TAB_VALUES = Object.freeze(POOL_TABS.map(([value]) => value));
export const POOL_STAGES = STAGES;
export const DEFAULT_POOL_FILTERS = Object.freeze({
  poolPhase: "all", poolStage: "all", poolLanguage: "all",
  poolService: "all", poolLabel: "all", poolPreparer: "all", poolReviewer: "all", poolReason: "all",
});
export const POOL_FILTER_KEYS = Object.freeze(Object.keys(DEFAULT_POOL_FILTERS));

// The office's phases on every stage. The three middle ones are the
// volunteer board's own tabs (`phaseTab`), so a case never sits on one tab
// for a volunteer and another for the office. A case waiting on the client
// (Waiting for documents, or an approved return awaiting the client's signature) is on
// "signing"; once signed, it is the office's to file. A Hold, like a Rejected
// return, needs the office's attention.
export function poolPhase(record) {
  const stage = record?.stage;
  if (["draft", "received", "screening"].includes(stage)) return "intake";
  if (stage === "review_approved" || stage === "awaiting_documents") return "signing";
  if (stage === "on_hold") return "attention";
  if (stage === "ready_to_efile" || stage === "efiled") return "filing";
  if (stage === "rejected") return "attention";
  if (stage === "accepted") return "done";
  if (stage === "closed") return "closed";
  return phaseTab(record);
}

const stagesOf = (phase) => POOL_STAGES.filter((stage) => poolPhase({ stage }) === phase);

export function poolFilters(filters, labels = []) {
  const chosen = { ...DEFAULT_POOL_FILTERS };
  for (const key of POOL_FILTER_KEYS) {
    const value = String(filters?.[key] ?? "").trim();
    if (value) chosen[key] = value;
  }
  if (!TAB_VALUES.includes(chosen.poolPhase)) chosen.poolPhase = "all";
  // A saved stage brings its phase; one of another phase, or the only stage of
  // its own, is dropped. So the list and the menu always agree.
  const own = poolPhase({ stage: chosen.poolStage });
  if (own && chosen.poolPhase === "all") chosen.poolPhase = own;
  if (own !== chosen.poolPhase || stagesOf(own).length === 1) chosen.poolStage = "all";
  if (chosen.poolLabel !== "all" && chosen.poolLabel !== "none" && !labels.some((l) => l.id === chosen.poolLabel)) chosen.poolLabel = "all";
  // The reason filter belongs to Closed: anywhere else it is "all".
  if (chosen.poolPhase !== "closed" || !POOL_REASONS.includes(chosen.poolReason)) chosen.poolReason = "all";
  return chosen;
}

// A closed case's reason: one of the six, or "none" for a case closed before
// reasons existed (it has no reason, and shows the staff name "Closed").
const POOL_REASONS = Object.freeze(["all", ...CLOSING_REASONS, "none"]);
const REASON_OPTIONS = Object.freeze([
  ["all", "Any reason"],
  ...CLOSING_REASONS.map((reason) => [reason, CLOSING_REASON_NAMES[reason]]),
  ["none", "No reason"],
]);
const matchesReason = (record, chosen) =>
  chosen === "all" ||
  (record?.stage === "closed" &&
    (chosen === "none"
      ? !Object.hasOwn(CLOSING_REASON_NAMES, record?.closingReason ?? "")
      : record?.closingReason === chosen));

const matchesValue = (value, chosen, labelOf = (v) => v) =>
  chosen === "all" || labelOf(value ?? "") === labelOf(chosen);
const matchesLabel = (record, chosen) =>
  chosen === "all" || (chosen === "none" ? !record?.labels?.length : (record?.labels ?? []).some((l) => l.id === chosen));
const matchesPerson = (id, chosen) =>
  chosen === "all" || (chosen === "unassigned" ? !id : id === chosen);

export function filterPool(cases = [], chosen) {
  return (Array.isArray(cases) ? cases : []).filter(
    (record) =>
      (chosen.poolPhase === "all" || poolPhase(record) === chosen.poolPhase) &&
      matchesValue(record?.stage, chosen.poolStage) &&
      matchesReason(record, chosen.poolReason) &&
      speaksLanguage(clientLanguages(record?.answers), chosen.poolLanguage) &&
      matchesValue(record?.answers?.service, chosen.poolService, serviceLabel) &&
      matchesLabel(record, chosen.poolLabel) &&
      matchesPerson(record?.preparerId, chosen.poolPreparer) &&
      matchesPerson(record?.reviewerId, chosen.poolReviewer),
  );
}

/**
 * The stage menu's entries: every phase, and under a phase of more than one
 * stage, its stages. The counts follow the other filters, and ignore the phase,
 * stage and reason chosen now.
 *
 * @returns {{phase: string, stage: string, label: string, count: number, indent: boolean}[]}
 */
export function stageChoices(cases = [], chosen) {
  const scoped = filterPool(cases, { ...chosen, poolPhase: "all", poolStage: "all", poolReason: "all" });
  return POOL_TABS.flatMap(([phase, label]) => {
    const inPhase = phase === "all" ? scoped : scoped.filter((record) => poolPhase(record) === phase);
    const stages = stagesOf(phase);
    return [
      { phase, stage: "all", label, count: inPhase.length, indent: false },
      ...(stages.length > 1 ? stages : []).map((stage) => ({
        phase,
        stage,
        label: describeStage(stage).label,
        count: inPhase.filter((record) => record.stage === stage).length,
        indent: true,
      })),
    ];
  });
}

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

const valueOptions = (cases, key, anyLabel, labelOf) => [
  ["all", anyLabel],
  ...[
    ...new Set(
      cases.map((record) => String(labelOf(record?.answers?.[key] ?? "")).trim()).filter(Boolean),
    ),
  ]
    .sort()
    .map((value) => [value, value]),
];

// A volunteer added on the Roster has no capabilities and could never have
// prepared or reviewed a case, so they are not offered. A person read without
// the field at all is kept, and so is the one already chosen, by name.
const personOptions = (people, anyLabel, chosen) => {
  const offered = people.filter(
    (person) => !Array.isArray(person?.capabilities) || person.capabilities.length > 0 || person.id === chosen,
  );
  const known = ["all", "unassigned"].includes(chosen) || offered.some((person) => person.id === chosen);
  return [
    ["all", anyLabel],
    ["unassigned", "Unassigned"],
    ...offered.map((person) => [person.id, person.name ?? person.id]),
    ...(known ? [] : [[chosen, "Unknown"]]),
  ];
};

// One menu for the phase and the stage. It sets both, so it has its own action.
function stageMenu(cases, chosen, open) {
  const choices = stageChoices(cases, chosen);
  const isChosen = ({ phase, stage }) => phase === chosen.poolPhase && stage === chosen.poolStage;
  return menu({
    id: "filter-poolStage",
    className: "stage-menu",
    name: "Stage",
    label: choices.find(isChosen).label,
    on: chosen.poolPhase !== "all",
    open,
    items: choices.map((choice) => ({
      label: choice.label,
      action: "set-pool-stage",
      attrs: `data-phase="${esc(choice.phase)}" data-stage="${esc(choice.stage)}"`,
      count: choice.count,
      checked: isChosen(choice),
      indent: choice.indent,
    })),
  });
}

const who = (name, id) => (id ? esc(name ?? "Unknown") : `<span class="unassigned">Unassigned</span>`);

// The work board's cell classes and data-labels: the row is the same card in a
// narrow window.
function poolRow(record, now, person) {
  return `<tr class="pool-row"><th scope="row" class="board-client">${caseLink(record)}${rowLabels(record)}</th><td class="board-stage">${stageBadge(record.stage, "en", { record })}</td><td class="board-phone-cell" data-label="Phone">${listPhone(record, person, "pool-phone")}</td><td class="board-language" data-label="Language">${languageCell(languageSummary(clientLanguages(record?.answers)))}</td><td class="board-service" data-label="Service">${esc(serviceLabel(record?.answers?.service) || "—")}</td><td class="board-preparer" data-label="Preparer">${who(record.preparerName, record.preparerId)}</td><td class="board-reviewer" data-label="Reviewer">${who(record.reviewerName, record.reviewerId)}</td><td class="board-updated" data-label="Updated">${esc(
    record.updatedAt ? relativeDay(record.updatedAt, now) : "No updates yet",
  )}</td></tr>`;
}

/**
 * All cases: every case this season, one filter row and one table.
 *
 * @param {object[]} cases  decorated Cases (`decorateStaffCase`)
 * @param {object[]} people `listPeople()`, for the preparer and reviewer menus
 * @param {object}   ui     `{list, person, filters, openMenu, labels, now, actions}`;
 *   `actions` is HTML for the right of the filter row, drawn in every state
 */
export function renderCasePool(cases = [], people = [], ui = {}) {
  const actions = ui.actions ?? "";
  if (ui.list === "loading" || ui.list === "failed")
    return `<section class="panel case-pool" aria-label="Cases">${when(actions, `<div class="filter-row">${actions}</div>`)}${
      ui.list === "loading" ? loadingLine("Loading cases…") : unloadedLine("The cases couldn't load.")
    }</section>`;
  const all = Array.isArray(cases) ? cases : [];
  const now = ui.now ?? Date.now();
  const person = ui.person ?? null;
  const labels = ui.labels ?? [];
  const chosen = poolFilters(ui.filters, labels);
  const shown = filterPool(all, chosen).sort(
    (a, b) => (Date.parse(b?.updatedAt) || 0) - (Date.parse(a?.updatedAt) || 0),
  );
  const narrowed = POOL_FILTER_KEYS.some((key) => chosen[key] !== "all");
  const isOpen = (key) => ui.openMenu === `filter-${key}`;
  // Each choice counts the rows the list would have with it and the other filters.
  const poolMenu = (key, name, options) =>
    filterMenu({
      key,
      name,
      value: chosen[key],
      open: isOpen(key),
      options: options.map(([value, label]) => [value, label, filterPool(all, { ...chosen, [key]: value }).length]),
    });
  const menus = [
    stageMenu(all, chosen, isOpen("poolStage")),
    when(chosen.poolPhase === "closed", poolMenu("poolReason", "Closed reason", REASON_OPTIONS)),
    poolMenu("poolLanguage", "Language", languageOptions(all, "Any language")),
    poolMenu("poolService", "Service", valueOptions(all, "service", "Any service", serviceLabel)),
    poolMenu("poolLabel", "Label", [
      ["all", "Any label"],
      ...sortLabels(labels).map((label) => [label.id, label.name]),
      ["none", "No label"],
    ]),
    poolMenu("poolPreparer", "Prepared by", personOptions(people, "Any preparer", chosen.poolPreparer)),
    poolMenu("poolReviewer", "Reviewed by", personOptions(people, "Any reviewer", chosen.poolReviewer)),
    clearFilters(POOL_FILTER_KEYS, narrowed),
  ].join("");
  const body = shown.length
    ? `<div class="board-table-wrap"><table class="board-table pool-table"><thead><tr><th scope="col">Client</th><th scope="col">Stage</th><th scope="col">Phone</th><th scope="col">Language</th><th scope="col">Service</th><th scope="col">Preparer</th><th scope="col">Reviewer</th><th scope="col">Updated</th></tr></thead><tbody>${shown
        .map((record) => poolRow(record, now, person))
        .join("")}</tbody></table></div>`
    : emptyState({ icon: "folder", text: narrowed ? "No case matches these filters." : "No cases yet this season." });
  return `<section class="panel case-pool" aria-label="Cases"><div class="filter-row"><div class="filter-menus" role="group" aria-label="Filters">${menus}</div>${actions}</div><p class="pool-summary" role="status">Showing ${shown.length} of ${all.length} cases</p>${body}<p class="field-note board-note">${icon("lock")} Names are shown so you can recognize returning clients. Phone numbers stay masked until you hover over or tab to them, so they don't show on a shared screen.</p></section>`;
}
