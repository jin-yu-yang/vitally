import test from "node:test";
import assert from "node:assert/strict";
import { POOL_STAGES, POOL_TABS, poolPhase, poolFilters, filterPool, stageChoices, renderCasePool } from "../src/pool-views.mjs";
import { describeStage } from "../src/domain.mjs";
import { STAGES } from "../src/contracts.mjs";

// The stage menu's entry for a phase, or for one of its stages.
const entry = (choices, phase, stage = "all") => choices.find((c) => c.phase === phase && c.stage === stage);
const phaseCounts = (cases, filters, labels) =>
  Object.fromEntries(
    stageChoices(cases, poolFilters(filters, labels))
      .filter((c) => c.stage === "all")
      .map((c) => [c.phase, c.count]),
  );
// What a filter menu, drawn open, offers: [value, label, count], and its button.
const menuOf = (html, key) => {
  const list = html.match(new RegExp(`id="menu-filter-${key}-list"[^>]*>(.*?)</div>`))?.[1] ?? "";
  return [...list.matchAll(/<button[^>]*data-value="([^"]*)"[^>]*>.*?<span class="menu-label">(.*?)<\/span><span class="menu-count">(\d+)<\/span><\/button>/g)].map((m) => [m[1], m[2], Number(m[3])]);
};
const buttonOf = (html, key) => html.match(new RegExp(`<button[^>]*id="menu-filter-${key}"[^>]*><span>(.*?)</span>`))?.[1] ?? null;

test("every stage lands on exactly one pool phase", () => {
  const expected = {
    draft: "intake", received: "intake", screening: "intake",
    awaiting_documents: "signing", on_hold: "attention",
    preparation_ready: "available", preparing: "preparation", corrections_required: "preparation",
    review_ready: "review", reviewing: "review",
    review_approved: "signing", ready_to_efile: "filing", efiled: "filing",
    rejected: "attention", accepted: "done", closed: "closed",
  };
  assert.deepEqual([...POOL_STAGES].sort(), Object.keys(expected).sort());
  assert.deepEqual(POOL_STAGES, STAGES);
  for (const [stage, phase] of Object.entries(expected))
    assert.equal(poolPhase({ stage, preparerId: null }), phase, stage);
  assert.equal(poolPhase({ stage: "preparation_ready", preparerId: "p1" }), "preparation");
  assert.equal(poolPhase({ stage: "made_up" }), null);
  for (const stage of POOL_STAGES) assert.notEqual(describeStage(stage).label, "Application");
});

test("the pool's phases, in order: Needs attention and Done before Closed", () => {
  assert.deepEqual(POOL_TABS, [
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
  assert.equal(poolFilters({ poolPhase: "done" }).poolPhase, "done");
  assert.equal(poolFilters({ poolPhase: "filing" }).poolPhase, "filing");
  // Every stage is counted in a phase, so the phase counts add up to All.
  const mapped = [...POOL_STAGES];
  const cases = mapped.map((stage, i) => ({ id: String(i), stage, preparerId: null, answers: {} }));
  const counts = phaseCounts(cases, {});
  const { all, ...tabs } = counts;
  assert.equal(all, mapped.length);
  assert.equal(Object.values(tabs).reduce((a, b) => a + b, 0), all);
  assert.deepEqual(tabs, { intake: 3, available: 1, preparation: 2, review: 2, signing: 2, filing: 2, attention: 2, done: 1, closed: 1 });
  assert.deepEqual(filterPool(cases, poolFilters({ poolPhase: "attention" })).map((c) => c.stage), ["on_hold", "rejected"]);
  assert.deepEqual(filterPool(cases, poolFilters({ poolPhase: "done" })).map((c) => c.stage), ["accepted"]);
  assert.deepEqual(filterPool(cases, poolFilters({ poolPhase: "filing" })).map((c) => c.stage), ["ready_to_efile", "efiled"]);
});

test("unknown saved values fall back to All, and volunteer keys are ignored", () => {
  const chosen = poolFilters({ poolPhase: "mine", poolStage: "made_up", status: "review" });
  assert.equal(chosen.poolPhase, "all");
  assert.equal(chosen.poolStage, "all");
  assert.equal("status" in chosen, false);
});

test("prepared by and reviewed by match a person, or nobody", () => {
  const cases = [
    { id: "1", stage: "preparing", preparerId: "p-alex", answers: {} },
    { id: "2", stage: "preparation_ready", preparerId: null, answers: {} },
  ];
  assert.deepEqual(filterPool(cases, poolFilters({ poolPreparer: "unassigned" })).map((c) => c.id), ["2"]);
  assert.deepEqual(filterPool(cases, poolFilters({ poolPreparer: "p-alex" })).map((c) => c.id), ["1"]);
});

test("the stage menu's counts respect the other filters but not the phase, stage or reason", () => {
  const cases = [
    { id: "1", stage: "received", answers: { language: "Mandarin" } },
    { id: "2", stage: "closed", answers: { language: "English" } },
    { id: "3", stage: "draft", answers: { language: "Mandarin" } },
  ];
  for (const stage of [{ poolPhase: "closed" }, { poolPhase: "intake", poolStage: "draft" }, { poolPhase: "closed", poolReason: "withdrawn" }]) {
    const choices = stageChoices(cases, poolFilters({ ...stage, poolLanguage: "Mandarin" }));
    assert.equal(entry(choices, "all").count, 2);
    assert.equal(entry(choices, "intake").count, 2);
    assert.equal(entry(choices, "intake", "draft").count, 1);
    assert.equal(entry(choices, "closed").count, 0);
  }
});

test("the stage menu lists each phase, with its stages indented when it has more than one", () => {
  const choices = stageChoices([], poolFilters({}));
  assert.deepEqual(
    choices.map((c) => `${c.indent ? "- " : ""}${c.label}`),
    [
      "All cases",
      "Intake", "- Draft", "- Request sent", "- Screening in progress",
      "Unclaimed",
      "Waiting for preparation", "- Filing in progress (preparing)", "- Corrections in progress",
      "Waiting for review", "- Pending review", "- Review in progress",
      "Waiting on client", "- Waiting for documents", "- Ready to exit",
      "Filing", "- Ready to e-file", "- E-filed",
      "Needs attention", "- Hold", "- Rejected",
      "Done",
      "Closed",
    ],
  );
  assert.deepEqual(choices.filter((c) => c.phase === "review"), [
    { phase: "review", stage: "all", label: "Waiting for review", count: 0, indent: false },
    { phase: "review", stage: "review_ready", label: "Pending review", count: 0, indent: true },
    { phase: "review", stage: "reviewing", label: "Review in progress", count: 0, indent: true },
  ]);
});

test("a saved stage and phase always agree", () => {
  const saved = (poolPhase, poolStage) => {
    const chosen = poolFilters({ poolPhase, poolStage });
    return [chosen.poolPhase, chosen.poolStage];
  };
  assert.deepEqual(saved(undefined, "review_ready"), ["review", "review_ready"], "a stage saved before the one menu");
  assert.deepEqual(saved("all", "review_ready"), ["review", "review_ready"]);
  assert.deepEqual(saved("filing", "review_ready"), ["filing", "all"], "a stage of another phase");
  assert.deepEqual(saved("filing", "efiled"), ["filing", "efiled"]);
  // A phase of one stage never needs the stage.
  assert.deepEqual(saved(undefined, "preparation_ready"), ["available", "all"]);
  assert.deepEqual(saved("closed", "closed"), ["closed", "all"]);
  assert.deepEqual(saved(undefined, "made_up"), ["all", "all"]);
  // Whatever was saved, the list holds what the ticked entry counts.
  const cases = POOL_STAGES.map((stage) => ({ id: stage, stage, answers: {} }));
  for (const [phase] of POOL_TABS)
    for (const stage of ["all", ...POOL_STAGES]) {
      const chosen = poolFilters({ poolPhase: phase, poolStage: stage });
      const ticked = entry(stageChoices(cases, chosen), chosen.poolPhase, chosen.poolStage);
      assert.equal(filterPool(cases, chosen).length, ticked?.count, `${phase} / ${stage}`);
    }
});

// ---------------------------------------------------------------------------
// The renderer
// ---------------------------------------------------------------------------

const NOW = Date.parse("2026-03-10T12:00:00Z");
const PEOPLE = [
  { id: "p-alex", name: "Alex" },
  { id: "p-sam", name: "Sam" },
];
const rec = (id, stage, extra = {}) => ({
  id,
  reference: `VT-${id}`,
  stage,
  answers: { language: "English", service: "Federal return" },
  preparerId: null,
  reviewerId: null,
  preparerName: null,
  reviewerName: null,
  updatedAt: "2026-03-09T10:00:00Z",
  ...extra,
});
const CASES = [
  rec("A", "received", { updatedAt: "2026-03-01T10:00:00Z" }),
  rec("B", "preparing", { preparerId: "p-alex", preparerName: "Alex", updatedAt: "2026-03-09T10:00:00Z" }),
  rec("C", "review_ready", { reviewerId: "p-sam", reviewerName: "Sam", answers: { language: "Mandarin", service: "State return" }, updatedAt: "2026-03-05T10:00:00Z" }),
  rec("D", "closed"),
  rec("E", "preparation_ready"),
];
const render = (filters = {}, cases = CASES, ui = {}) =>
  renderCasePool(cases, PEOPLE, { filters, now: NOW, ...ui });
// The page with one filter's menu open.
const openOn = (key, filters = {}, cases = CASES, ui = {}) => render(filters, cases, { openMenu: `filter-${key}`, ...ui });

test("a pool row names E-filed and Accepted by the filing method", () => {
  const html = render({}, [
    rec("M", "efiled", { federalMethod: "efile", stateMethod: "paper" }),
    rec("O", "efiled"),
  ]);
  assert.match(html, /<i><\/i>E-filed, PA on paper</);
  assert.match(html, /<i><\/i>E-filed</);
});

test("the pool's stage menu keeps the plain stage names", () => {
  assert.match(openOn("poolStage", {}, [rec("M", "efiled", { federalMethod: "efile", stateMethod: "paper" })]), /<span class="menu-label">E-filed<\/span>/);
});

test("one stage menu, with counts and a tick, sets the phase and the stage", () => {
  const html = openOn("poolStage", { poolPhase: "review", poolStage: "review_ready" });
  assert.equal(buttonOf(html, "poolStage"), "Pending review");
  assert.match(html, /class="menu stage-menu"/);
  const items = html.match(/<button[^>]*data-action="set-pool-stage"[^>]*>/g) ?? [];
  assert.equal(items.length, 23);
  assert.match(items[0], /data-phase="all" data-stage="all"/);
  assert.equal(items.filter((item) => item.includes('aria-checked="true"')).length, 1);
  const ticked = items.find((item) => item.includes('aria-checked="true"'));
  assert.match(ticked, /data-phase="review" data-stage="review_ready"/);
  assert.match(ticked, /is-indented/);
  assert.match(html, /<span class="menu-label">All cases<\/span><span class="menu-count">5<\/span>/);
  // Closed, until it is chosen.
  assert.doesNotMatch(render(), /set-pool-stage/);
});

test("the stage menu's button names the stage, else the phase, else All cases", () => {
  assert.equal(buttonOf(render(), "poolStage"), "All cases");
  assert.equal(buttonOf(render({ poolPhase: "review" }), "poolStage"), "Waiting for review");
  assert.equal(buttonOf(render({ poolStage: "review_ready" }), "poolStage"), "Pending review");
  assert.match(render({ poolPhase: "review" }), /id="menu-filter-poolStage" class="menu-button is-on"/);
  assert.match(render(), /id="menu-filter-poolStage" class="menu-button"/);
  assert.match(render(), /aria-label="Stage: All cases"/);
});

test("the filter menus, in order, each with its counts and no select", () => {
  const html = render();
  const ids = [...html.matchAll(/data-menu="filter-(\w+)"/g)].map((m) => m[1]);
  // One label choice (none exist) is nothing to choose between.
  assert.deepEqual(ids, ["poolStage", "poolLanguage", "poolService", "poolPreparer", "poolReviewer"]);
  assert.match(html, /<div class="filter-menus" role="group" aria-label="Filters">/);
  assert.doesNotMatch(html, /<select/);
  assert.deepEqual(menuOf(openOn("poolLanguage"), "poolLanguage"), [["all", "Any language", 5], ["English", "English", 4], ["Mandarin", "Mandarin", 1]]);
  assert.deepEqual(menuOf(openOn("poolService"), "poolService").map((o) => o[1]), ["Any service", "Federal return", "State return"]);
  assert.deepEqual(menuOf(openOn("poolPreparer"), "poolPreparer"), [["all", "Any preparer", 5], ["unassigned", "Unassigned", 4], ["p-alex", "Alex", 1], ["p-sam", "Sam", 0]]);
  assert.deepEqual(menuOf(openOn("poolReviewer"), "poolReviewer"), [["all", "Any reviewer", 5], ["unassigned", "Unassigned", 4], ["p-alex", "Alex", 0], ["p-sam", "Sam", 1]]);
  // A menu counts with the other filters as they are, the stage included.
  assert.deepEqual(menuOf(openOn("poolLanguage", { poolPhase: "review" }), "poolLanguage").map((o) => o[2]), [1, 0, 1]);
  assert.equal(buttonOf(render({ poolPreparer: "p-alex" }), "poolPreparer"), "Alex");
});

test("a row shows the number and name, stage, people and how long ago, and not the reference or the phase", () => {
  const named = { ...CASES[1], answers: { ...CASES[1].answers, tp_first_name: "Mei", tp_last_name: "Lin" } };
  const html = render({}, [named, CASES[2]]);
  assert.match(html, /<tr class="pool-row">/);
  assert.match(html, /<button class="board-reference" data-action="open-case" data-case-id="B" data-reference="VT-B">Mei Lin<\/button>/);
  assert.match(html, /data-reference="VT-C">No name yet<\/button>/);
  assert.doesNotMatch(html, />VT-/);
  assert.doesNotMatch(html, /pool-phase|Waiting for preparation|Waiting for review/);
  assert.match(html, /Mandarin/);
  assert.match(html, /State return/);
  assert.match(html, /Alex/);
  assert.match(html, /Unassigned/);
  assert.match(html, /Yesterday/);
  assert.match(html, /5 days ago/);
  assert.match(html, /class="badge/);
});

test("a pool row carries the work board's card classes and column names", () => {
  const row = render({}, [CASES[1]]).split('<tr class="pool-row">')[1].split("</tr>")[0];
  assert.match(row, /<th scope="row" class="board-client">/);
  assert.match(row, /<td class="board-stage">/);
  const named = [...row.matchAll(/<td class="(board-[a-z-]+)" data-label="(\w+)">/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(named, [
    ["board-phone-cell", "Phone"], ["board-language", "Language"], ["board-service", "Service"],
    ["board-preparer", "Preparer"], ["board-reviewer", "Reviewer"], ["board-updated", "Updated"],
  ]);
});

test("rows are newest first", () => {
  const html = render();
  const order = [...html.matchAll(/data-case-id="(\w)"/g)].map((m) => m[1]);
  const dates = { A: "2026-03-01", B: "2026-03-09", C: "2026-03-05", D: "2026-03-09", E: "2026-03-09" };
  const times = order.map((id) => dates[id]);
  assert.deepEqual(times, [...times].sort().reverse());
  assert.equal(order[order.length - 1], "A");
});

test("the count line, and Clear with any filter on, the stage menu included", () => {
  const narrowed = render({ poolLanguage: "Mandarin", poolPhase: "review" });
  assert.match(narrowed, /role="status">Showing 1 of 5 cases</);
  const clear = /<button[^>]*data-action="clear-filters"[^>]*id="clear-filters" data-keys="poolPhase,poolStage,poolLanguage,poolService,poolLabel,poolPreparer,poolReviewer,poolReason"[^>]*>Clear<\/button>/;
  assert.match(narrowed, clear);
  assert.match(render({ poolPhase: "review" }), clear);
  assert.match(render({ poolStage: "review_ready" }), clear);
  assert.match(render({ poolReviewer: "unassigned" }), clear);
  assert.doesNotMatch(render(), /clear-filters|No filters\./);
  assert.match(render(), /role="status">Showing 5 of 5 cases</);
});

test("Add a case sits after the filter menus, in every state the page has", () => {
  const actions = '<button type="button" class="btn primary" data-action="open-add-case">Add a case</button>';
  const ready = render({}, CASES, { actions });
  const row = ready.slice(ready.indexOf('<div class="filter-row">'), ready.indexOf('<p class="pool-summary"'));
  assert.match(row, /menu-filter-poolReviewer/);
  assert.ok(row.endsWith(`</div>${actions}</div>`));
  for (const ui of [{ list: "loading" }, { list: "failed" }, {}])
    assert.equal(render({}, [], { ...ui, actions }).split(actions).length, 2, JSON.stringify(ui));
  assert.doesNotMatch(render({}, CASES), /open-add-case/);
});

test("no matching case is an empty state", () => {
  const html = render({ poolLanguage: "Mandarin", poolPhase: "closed" });
  assert.match(html, /class="empty-state"[^>]*>[\s\S]*No case matches these filters\./);
  assert.doesNotMatch(html, /<tr class="pool-row"/);
});

test("answer codes display and filter by their labels", () => {
  const cases = [
    rec("X", "received", { answers: { language: "cantonese", service: "drop_off" } }),
    rec("Y", "received", { answers: { language: "cantonese", service: "drop_off" } }),
    rec("Z", "received", { answers: { language: "english", service: "online" } }),
  ];
  const html = render({}, cases);
  assert.doesNotMatch(html, /drop_off|cantonese|online<|english</);
  const opts = (key) => menuOf(openOn(key, {}, cases), key).map((o) => o[0]);
  assert.deepEqual(opts("poolLanguage"), ["all", "Cantonese", "English"]);
  assert.deepEqual(opts("poolService"), ["all", "Drop-off", "Online"]);
  const narrowed = render({ poolService: "Drop-off", poolLanguage: "Cantonese" }, cases);
  assert.match(narrowed, /VT-X/);
  assert.match(narrowed, /VT-Y/);
  assert.doesNotMatch(narrowed, /VT-Z/);
});

test("the pool's Language cell lists every language, and its filter and options include second languages", () => {
  const cases = [
    rec("A", "received", { answers: { language: "cantonese", language_also: ["mandarin"] } }),
    rec("B", "received", { answers: { language: "english" } }),
    rec("C", "received", { answers: { language: "english", language_also: ["other"], language_also_other: "Vietnamese" } }),
  ];
  const all = render({}, cases);
  assert.deepEqual(menuOf(openOn("poolLanguage", {}, cases), "poolLanguage").map((o) => o[0]), ["all", "Cantonese", "English", "Mandarin", "Other"]);
  assert.match(all, /data-languages="Cantonese\|Mandarin"><span aria-hidden="true">C, M<\/span>/);
  assert.match(all, /title="English \(preferred\), Other: Vietnamese"/);
  assert.match(all, /data-languages="English\|Other"><span aria-hidden="true">E, O<\/span>/);
  const mandarin = render({ poolLanguage: "Mandarin" }, cases);
  assert.match(mandarin, /VT-A/);
  assert.doesNotMatch(mandarin, /VT-B/);
});

test("names, references and languages are escaped, and the page heading is the only title", () => {
  const html = render({}, [rec("X", "received", { reference: "<script>x</script>", answers: { language: "<script>y</script>", service: "s", tp_first_name: "<script>n</script>" } })]);
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;x/);
  assert.match(html, /&lt;script&gt;y/);
  assert.match(html, /&lt;script&gt;n/);
  assert.match(html, /<section class="panel case-pool" aria-label="Cases">/);
  assert.doesNotMatch(html, /<h[1-6]|pool-title/);
  assert.match(html, /class="board-table pool-table"/);
});

test("the pool's first column is the client number, before the name", () => {
  const html = render({}, [rec("N", "received", { clientNumber: 93, season: 2025 })]);
  assert.match(html, /<th scope="col">Client<\/th>/);
  assert.match(html, /<span class="client-number">#093<\/span><button class="board-reference"/);
});

// The masked phone in the case pool (D5): the same helper and rule as the
// board. Only admins reach the pool, but the rule decides, not the screen.
const ADMIN = { id: "p-sam", name: "Sam", capabilities: ["admin", "followup"] };
const VOLUNTEER = { id: "p-alex", name: "Alex", capabilities: ["prepare"] };
const PHONE_CASES = [
  rec("P", "preparation_ready", { phone: "2155550123" }),
  rec("Q", "preparing", { preparerId: "p-alex", preparerName: "Alex", phone: "2155550124" }),
  rec("R", "received", { phone: null }),
];
const phonePool = (person) => renderCasePool(PHONE_CASES, PEOPLE, { filters: {}, now: NOW, person });
const poolRowOf = (html, reference) =>
  html.split('<tr class="pool-row">').slice(1).find((row) => row.includes(`data-reference="${reference}"`))?.split("</tr>")[0] ?? "";

test("the pool's Phone column comes right after Stage", () => {
  const headers = [...phonePool(ADMIN).matchAll(/<th scope="col">([^<]*)<\/th>/g)].map((match) => match[1]);
  assert.deepEqual(headers, ["Client", "Stage", "Phone", "Language", "Service", "Preparer", "Reviewer", "Updated"]);
});

test("an admin can reveal every listed phone, claimed or not", () => {
  const html = phonePool(ADMIN);
  for (const id of ["P", "Q"]) {
    const row = poolRowOf(html, `VT-${id}`);
    assert.match(row, new RegExp(`<span class="phone-mask" id="pool-phone-${id}" tabindex="0">`));
    assert.ok(row.indexOf('class="board-reference"') < row.indexOf("phone-mask"), "the phone is before the case link");
  }
  assert.match(poolRowOf(html, "VT-R"), /data-label="Phone">—<\/td>/);
});

test("the pool goes through the rule: a volunteer's unclaimed row, and no person at all, are locked", () => {
  const volunteer = phonePool(VOLUNTEER);
  assert.match(poolRowOf(volunteer, "VT-P"), /phone-mask is-locked/);
  assert.doesNotMatch(poolRowOf(volunteer, "VT-P"), /555|id="pool-phone-/);
  assert.match(poolRowOf(volunteer, "VT-Q"), /id="pool-phone-Q"/);
  const nobody = phonePool(undefined);
  for (const id of ["P", "Q"]) {
    assert.match(poolRowOf(nobody, `VT-${id}`), /phone-mask is-locked/);
    assert.doesNotMatch(poolRowOf(nobody, `VT-${id}`), /555/);
  }
});

test("the pool's note says why names show and phones stay masked", () => {
  assert.match(
    phonePool(ADMIN),
    /Names are shown so you can recognize returning clients\. Phone numbers stay masked until you hover over or tab to them, so they don't show on a shared screen\./,
  );
});

test("the case pool while its cases load, and when they couldn't", () => {
  const loading = renderCasePool([], PEOPLE, { list: "loading", filters: {}, now: NOW });
  assert.match(loading, /Loading cases…/);
  assert.doesNotMatch(loading, /No case matches these filters|menu-filter-poolStage|Showing 0/);
  const failed = renderCasePool([], PEOPLE, { list: "failed", filters: {}, now: NOW });
  assert.match(failed, /The cases couldn&#39;t load\./);
  assert.doesNotMatch(failed, /No case matches these filters/);
  assert.match(renderCasePool([], PEOPLE, { filters: {}, now: NOW }), /No cases yet this season\./, "ready by default");
});

test("an empty pool says whether nothing exists or nothing matches", () => {
  const none = renderCasePool([], PEOPLE, { filters: {}, now: NOW });
  assert.match(none, /<div class="empty-state"><svg[^]*?<\/svg><p>No cases yet this season\.<\/p><\/div>/);
  assert.doesNotMatch(none, /No case matches these filters/);
  const filtered = renderCasePool([rec("A", "received", { answers: { language: "english" } })], PEOPLE, {
    filters: { poolLanguage: "Mandarin" },
    now: NOW,
  });
  assert.match(filtered, /<div class="empty-state"><svg[^]*?<\/svg><p>No case matches these filters\.<\/p><\/div>/);
  assert.doesNotMatch(filtered, /No cases yet this season/);
  assert.equal([...filtered.matchAll(/data-action="clear-filters"/g)].length, 1, "Clear shows once");
  const wrongTab = renderCasePool([rec("B", "received")], PEOPLE, { filters: { poolPhase: "closed" }, now: NOW });
  assert.match(wrongTab, /<p>No case matches these filters\.<\/p>/, "a phase is a filter");
  assert.doesNotMatch(wrongTab, /No cases yet this season/);
  const emptyTab = renderCasePool([], PEOPLE, { filters: { poolPhase: "closed" }, now: NOW });
  assert.match(emptyTab, /<p>No case matches these filters\.<\/p>/, "no cases and a phase counts as a filter");
  const both = renderCasePool([rec("A", "received", { answers: { language: "english" } })], PEOPLE, {
    filters: { poolPhase: "closed", poolLanguage: "Mandarin" },
    now: NOW,
  });
  assert.match(both, /<p>No case matches these filters\.<\/p>/);
  assert.equal([...both.matchAll(/data-action="clear-filters"/g)].length, 1, "Clear shows once");
});

test("Closed filters by reason: each of the six, and No reason", () => {
  const closed = (id, closingReason) => ({
    id, reference: `VT-${id}`, stage: "closed", closingReason, answers: {}, updatedAt: "2026-10-01T12:00:00Z",
  });
  const cases = [
    closed("a", "withdrawn"),
    closed("b", "duplicate"),
    closed("c", null), // closed before reasons existed
    closed("d", undefined),
    { id: "e", reference: "VT-e", stage: "preparing", answers: {} },
  ];
  const ids = (filters) => filterPool(cases, poolFilters(filters)).map((r) => r.id).sort();
  assert.deepEqual(ids({ poolPhase: "closed" }), ["a", "b", "c", "d"]);
  assert.deepEqual(ids({ poolPhase: "closed", poolReason: "withdrawn" }), ["a"]);
  assert.deepEqual(ids({ poolPhase: "closed", poolReason: "duplicate" }), ["b"]);
  assert.deepEqual(ids({ poolPhase: "closed", poolReason: "none" }), ["c", "d"]);
  assert.deepEqual(ids({ poolPhase: "closed", poolReason: "other" }), []);
  // The filter belongs to Closed, and an unknown value is All.
  assert.equal(poolFilters({ poolPhase: "all", poolReason: "withdrawn" }).poolReason, "all");
  assert.equal(poolFilters({ poolPhase: "closed", poolReason: "nonsense" }).poolReason, "all");
  // The stage menu's counts ignore it.
  assert.equal(phaseCounts(cases, { poolPhase: "closed", poolReason: "withdrawn" }).closed, 4);
});

test("the reason menu shows while Closed is chosen only, with the staff names", () => {
  const closed = renderCasePool([], [], { filters: { poolPhase: "closed" }, openMenu: "filter-poolReason" });
  assert.deepEqual(
    menuOf(closed, "poolReason").map((o) => o[1]),
    ["Any reason", "Out of scope", "No need to file", "Duplicate", "Dismissed (client unreachable)", "Withdrawn", "Other", "No reason"],
  );
  assert.ok(closed.indexOf("menu-filter-poolStage") < closed.indexOf("menu-filter-poolReason"));
  for (const poolPhase of ["all", "done"])
    assert.doesNotMatch(renderCasePool([], [], { filters: { poolPhase, poolReason: "withdrawn" } }), /menu-filter-poolReason/);
  // A closed row names its reason; one closed before reasons existed says "Closed".
  const row = (closingReason) =>
    renderCasePool([{ id: "x", reference: "VT-X", stage: "closed", closingReason, answers: {} }], [], { filters: { poolPhase: "closed" } });
  assert.match(row("duplicate"), /Closed · Duplicate/);
  assert.doesNotMatch(row(null), /Closed ·/);
});

test("the preparer and reviewer menus skip a person with no capabilities", () => {
  // A volunteer added on the Roster has no sign-in and no capabilities; a
  // person read without the field (an older double) is still offered.
  const people = [
    { id: "p-alex", name: "Alex", capabilities: ["prepare"] },
    { id: "p-ren", name: "Ren", capabilities: [] },
    { id: "p-sam", name: "Sam" },
  ];
  const drawn = (key, filters = {}) => renderCasePool(CASES, people, { filters, now: NOW, openMenu: `filter-${key}` });
  for (const key of ["poolPreparer", "poolReviewer"])
    assert.deepEqual(menuOf(drawn(key), key).map((o) => o[0]), ["all", "unassigned", "p-alex", "p-sam"]);
  // One already chosen keeps its name, never its id: the filter is still on.
  assert.equal(buttonOf(drawn("poolPreparer", { poolPreparer: "p-ren" }), "poolPreparer"), "Ren");
  assert.equal(buttonOf(drawn("poolPreparer", { poolPreparer: "p-gone" }), "poolPreparer"), "Unknown");
});

// ---- Case labels -----------------------------------------------------------
const LBL = [
  { id: "l-multi", name: "Multi-state", color: "blue", revision: 1 },
  { id: "l-city", name: "City Tax", color: "green", revision: 1 },
  { id: "l-mfs", name: "MFS", color: "red", revision: 1 },
];
const LABELED = [
  rec("L1", "received", { labels: [{ id: "l-multi", name: "Multi-state", color: "blue" }] }),
  rec("L2", "received", { labels: [] }),
  rec("L3", "received"),
];
const POOL_ALL = { poolPhase: "all", poolStage: "all", poolLanguage: "all", poolService: "all", poolPreparer: "all", poolReviewer: "all", poolReason: "all", poolLabel: "all" };

test("the pool filters by label, and counts follow", () => {
  const byLabel = filterPool(LABELED, { ...POOL_ALL, poolLabel: "l-multi" });
  assert.deepEqual(byLabel.map((r) => r.id), ["L1"]);
  assert.deepEqual(filterPool(LABELED, { ...POOL_ALL, poolLabel: "none" }).map((r) => r.id), ["L2", "L3"]);
  assert.equal(phaseCounts(LABELED, { poolLabel: "l-multi" }, LBL).all, 1);
});

test("the label menu lists Any label, each label by name, No label", () => {
  const html = renderCasePool(LABELED, PEOPLE, { filters: {}, now: NOW, labels: LBL, openMenu: "filter-poolLabel" });
  assert.match(html, /aria-label="Label: Any label"/);
  assert.deepEqual(menuOf(html, "poolLabel").map((o) => o.slice(1)), [["Any label", 3], ["City Tax", 0], ["MFS", 0], ["Multi-state", 1], ["No label", 2]]);
  assert.ok(html.indexOf("menu-filter-poolStage") < html.indexOf("menu-filter-poolLabel"));
  assert.ok(html.indexOf("menu-filter-poolLabel") < html.indexOf("menu-filter-poolPreparer"));
});

test("choosing a label shows Clear, and an unknown id falls back to all", () => {
  const html = renderCasePool(LABELED, PEOPLE, { filters: { poolLabel: "l-multi" }, now: NOW, labels: LBL });
  assert.match(html, /id="clear-filters"/);
  assert.equal(buttonOf(html, "poolLabel"), "Multi-state");
  assert.doesNotMatch(renderCasePool(LABELED, PEOPLE, { filters: {}, now: NOW, labels: LBL }), /id="clear-filters"/);
  assert.equal(poolFilters({ poolLabel: "unknown-id" }, LBL).poolLabel, "all");
  assert.equal(poolFilters({ poolLabel: "none" }, LBL).poolLabel, "none");
  assert.equal(poolFilters({ poolLabel: "l-mfs" }, LBL).poolLabel, "l-mfs");
});

test("a pool row shows read-only chips under the name, and none when unlabelled", () => {
  const html = renderCasePool(
    [rec("M", "received", { labels: [{ id: "l-mfs", name: "MFS", color: "red" }] }), rec("N", "received")],
    PEOPLE, { filters: {}, now: NOW, labels: LBL });
  const [, mRow, nRow] = html.split('<tr class="pool-row">');
  assert.match(mRow, /data-reference="VT-M">No name yet<\/button>[\s\S]*class="case-label"[^>]*>MFS</);
  assert.doesNotMatch(mRow, /case-label-remove/);
  assert.doesNotMatch(nRow, /case-label/);
});

test("#147: the pool's service cell is marked so the stylesheet keeps it on one line", () => {
  const html = render({ poolPhase: "all" });
  assert.match(html, /<td class="board-service" data-label="Service">Federal return<\/td>/);
  assert.match(html, /<td class="board-service" data-label="Service">State return<\/td>/);
});
