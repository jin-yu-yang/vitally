import test from "node:test";
import assert from "node:assert/strict";
import {
  closeUnsignedDialogBody,
  closeUnsignedListKey,
  unsignedCases,
  followupQueue,
  intakerKinds,
  logCallDrawerBody,
  officeFilters,
  resolveHelpDrawerBody,
  queueCounts,
  renderAddCaseV2,
  renderFollowups,
  waitingDays,
  waitingLabel,
} from "../src/office-views.mjs";
import { followupForms } from "../src/admin-views.mjs";
import { logContactForm } from "../src/staff-views.mjs";
import { makeSampleAnswers } from "../src/sample-data.mjs";
import { findSubstep, withTaxYear } from "../src/intake-catalogue.mjs";
import { visibleSubsteps } from "../src/intake-form.mjs";

const NOW = Date.parse("2026-09-27T15:00:00");
const daysAgo = (n) => new Date(NOW - n * 86_400_000).toISOString();
const sam = { id: "p-sam", name: "Sam", capabilities: ["admin", "followup", "assist", "receive_documents"] };
const kase = (over) => ({
  id: over.id,
  reference: over.reference ?? `VT-${over.id}`,
  stage: "received",
  intakeVerified: false,
  ownerUserId: "u-1",
  answers: { language: "Cantonese", service: "Drop-off" },
  updatedAt: daysAgo(1),
  revision: 1,
  ...over,
});

test("each queue kind comes from today's data", () => {
  const cases = [
    kase({ id: "a" }), // received → intake
    kase({ id: "b", stage: "draft", ownerUserId: null }), // assisted draft → intake
    kase({ id: "c", stage: "draft" }), // a client's own draft → nothing
    kase({ id: "d", stage: "preparation_ready", preparerId: null }), // → unclaimed
    kase({ id: "e", stage: "preparing", preparerId: "p-alex", openFollowups: 2 }), // → call
  ];
  const help = [
    { id: "h1", status: "open", title: "Help with forms", createdAt: daysAgo(0) },
    { id: "h2", status: "resolved", title: "Done", createdAt: daysAgo(9) },
  ];
  const rows = followupQueue(cases, help, NOW);
  assert.deepEqual(
    rows.map((row) => `${row.kind}:${row.record?.id ?? row.item?.id}`).sort(),
    ["call:e", "help:h1", "intake:a", "intake:b", "unclaimed:d"],
  );
  assert.equal(rows.find((row) => row.record?.id === "b").draft, true);
});

test("most urgent first: longest waiting, then kind order, then reference", () => {
  const rows = followupQueue(
    [
      kase({ id: "x", reference: "VT-B", updatedAt: daysAgo(2) }),
      kase({ id: "y", reference: "VT-A", updatedAt: daysAgo(2) }),
      kase({ id: "z", stage: "preparation_ready", updatedAt: daysAgo(6) }),
    ],
    [],
    NOW,
  );
  assert.deepEqual(rows.map((row) => row.record.id), ["z", "y", "x"]);
});

test("waiting is counted in calendar days, and says so in words", () => {
  assert.equal(waitingDays(daysAgo(0), NOW), 0);
  assert.equal(waitingDays(daysAgo(3), NOW), 3);
  assert.equal(waitingDays("not a date", NOW), null);
  assert.deepEqual([0, 1, 4, null].map(waitingLabel), ["Today", "1 day", "4 days", "—"]);
});

test("the kind and language filters, with counts that respect the language", () => {
  assert.deepEqual(officeFilters({}), { kind: "all", language: "all" });
  assert.deepEqual(officeFilters({ officeKind: "nonsense", language: "Mandarin" }), {
    kind: "all",
    language: "Mandarin",
  });
  const rows = followupQueue(
    [kase({ id: "a" }), kase({ id: "b", answers: { language: "Mandarin" } })],
    [{ id: "h", status: "open", title: "Forms", language: "Mandarin", createdAt: daysAgo(0) }],
    NOW,
  );
  const counts = queueCounts(rows, officeFilters({ language: "Mandarin" }));
  assert.equal(counts.all, 2);
  assert.equal(counts.intake, 1);
  assert.equal(counts.help, 1);
});

// ---------------------------------------------------------------------------
// The page
// ---------------------------------------------------------------------------

const ALEX = { id: "p-alex", name: "Alex", capabilities: ["prepare"] };
const casey = { id: "p-casey", name: "Casey", capabilities: ["assist"] };
const page = (cases, help = [], person = sam, filters = {}) =>
  renderFollowups(cases, help, { person, filters, busy: false, now: NOW });
// The same page with one of its filter menus open.
const openPage = (menu, cases, help = [], person = sam, filters = {}) =>
  renderFollowups(cases, help, { person, filters, openMenu: `filter-${menu}`, busy: false, now: NOW });
// One choice of an open filter menu, its button element whole.
const choice = (html, key, value) => {
  const found = html.match(new RegExp(`<button[^>]*role="menuitemradio"[^>]*data-filter="${key}" data-value="${value}"[^]*?</button>`));
  assert.ok(found, `no ${key} choice ${value}`);
  return found[0];
};
const choices = (html, key) =>
  [...html.matchAll(new RegExp(`role="menuitemradio"[^>]*data-filter="${key}" data-value="([^"]+)"`, "g"))].map((m) => m[1]);
const countOf = (html, key, value) => Number(choice(html, key, value).match(/class="menu-count">(\d+)</)[1]);
const rowOf = (html, id) => {
  const rows = html.split('<tr class="queue-row"').slice(1);
  const found = rows.find(
    (row) => row.includes(`data-case-id="${id}"`) || row.includes(`data-item-id="${id}"`),
  );
  assert.ok(found, `no row for ${id}`);
  return found.slice(0, found.indexOf("</tr>"));
};
const actions = (html) => [...html.matchAll(/data-case-action="([A-Z_]+)"/g)].map((m) => m[1]);

test("an intake row opens the case and carries no workflow action", () => {
  const html = page([
    kase({ id: "a", reference: "VT-AAAA", answers: { language: "Cantonese", tp_first_name: "Wei", tp_last_name: "Chen" } }),
    kase({ id: "b", reference: "VT-BBBB", stage: "draft", ownerUserId: null }),
  ]);
  assert.match(html, /<tr class="queue-row" data-kind="intake">/);
  const a = rowOf(html, "a");
  assert.match(a, /<button class="board-reference" data-action="open-case" data-case-id="a" data-reference="VT-AAAA">Wei Chen<\/button>/);
  assert.match(a, /<button type="button" class="btn primary" data-action="open-case" data-case-id="a">[^]*? Open<\/button>/);
  assert.doesNotMatch(a, /Record intake checks/);
  assert.match(a, /New application: open it to start screening\./);
  assert.deepEqual(actions(a), []);
  assert.match(rowOf(html, "b"), /Finish and send/);
  assert.match(html, /<h2 id="office-queue-title" tabindex="-1">Office queue<\/h2>/);
});

test("Follow-ups shows new applications, screening, signing and e-filing", () => {
  const rec = (id, stage, reviewContactStatus = "completed") => ({
    id,
    reference: `VT-${id}`,
    stage,
    ownerUserId: "u",
    reviewContactStatus,
    updatedAt: "2026-10-18T10:00:00Z",
  });
  const now = Date.parse("2026-10-18T12:00:00Z");
  const rows = followupQueue(
    [rec("A", "received"), rec("B", "screening"), rec("C", "review_approved"), rec("D", "ready_to_efile"), rec("E", "efiled")],
    [],
    now,
  );
  const kinds = Object.fromEntries(rows.map((row) => [row.record.id, row.kind]));
  assert.deepEqual(kinds, { A: "intake", B: "screening", C: "signing", D: "efiling", E: "result" });
  // A received case whose intake checks were already recorded still waits
  // for screening to start, so it stays a row.
  const verified = followupQueue([{ ...rec("V", "received"), intakeVerified: true }], [], now);
  assert.deepEqual(verified.map((row) => row.kind), ["intake"]);

  const ui = { person: sam, filters: {}, busy: false, now };
  const html = renderFollowups(
    [rec("A", "received"), rec("B", "screening"), rec("C", "review_approved"), rec("D", "ready_to_efile")],
    [],
    ui,
  );
  assert.match(rowOf(html, "A"), /New application: open it to start screening\./);
  assert.match(rowOf(html, "B"), /Finish screening\./);
  assert.match(rowOf(html, "B"), /data-action="open-case" data-case-id="B">[^]*? Open<\/button>/);
  assert.match(rowOf(html, "C"), /Waiting for the client to sign\./);
  assert.match(rowOf(html, "D"), /Ready to e-file\./);
  assert.match(
    rowOf(html, "C"),
    /<button type="button" class="btn primary" data-action="open-mark-ready-to-efile" data-case-id="C" >[^]*? Mark ready to e-file…<\/button>/,
  );
  assert.match(
    rowOf(html, "D"),
    /<button type="button" class="btn primary" data-action="open-mark-efiled" data-case-id="D" >[^]*? Mark e-filed…<\/button>/,
  );
  // Neither row offers the other's mark, and none carries a workflow action.
  assert.doesNotMatch(rowOf(html, "C"), /open-mark-efiled/);
  assert.doesNotMatch(rowOf(html, "D"), /open-mark-ready-to-efile/);
  assert.deepEqual(actions(html), []);
  // The reviewer hasn't recorded the call yet: the row explains instead of
  // offering the mark, and says what it is waiting for.
  for (const pending of ["pending", null]) {
    const waiting = renderFollowups([rec("F", "review_approved", pending)], [], ui);
    assert.doesNotMatch(waiting, /open-mark-ready-to-efile/);
    assert.match(waiting, /The reviewer still needs to record the conversation with the client\./);
    assert.match(waiting, /Waiting for the reviewer&#39;s call with the client\./); // esc() writes ' as &#39;
    assert.doesNotMatch(waiting, /Waiting for the client to sign\./);
  }
  // #177: while the office's go-over is open, the case is its Call the client row alone.
  const over = renderFollowups([{ ...rec("G", "review_approved"), goOverOpen: true, openFollowups: 1 }], [], ui);
  assert.doesNotMatch(over, /data-kind="signing"/);
  assert.doesNotMatch(over, /Waiting for the office to go over the return with the client\./);
  assert.match(rowOf(over, "G"), /1 open task/);
  assert.match(rowOf(over, "G"), /data-action="open-log-call"/);
  const overDone = renderFollowups([{ ...rec("G", "review_approved"), goOverOpen: false }], [], ui);
  assert.match(overDone, /Waiting for the client to sign\./);
  assert.match(overDone, /open-mark-ready-to-efile/);
  // Only an administrator is offered the marks; someone without admin sees no
  // signing or e-filing row at all (change add-workspace-switch, D8).
  const forAlex = renderFollowups([rec("C", "review_approved"), rec("D", "ready_to_efile")], [], { ...ui, person: ALEX });
  assert.doesNotMatch(forAlex, /open-mark-/);
  assert.doesNotMatch(forAlex, /queue-row/);
  // The new kinds have their own icon and pill class, filter choices and counts.
  const kindsOpen = renderFollowups(
    [rec("A", "received"), rec("B", "screening"), rec("C", "review_approved"), rec("D", "ready_to_efile")],
    [],
    { ...ui, openMenu: "filter-officeKind" },
  );
  for (const kind of ["screening", "signing", "efiling"]) {
    assert.match(html, new RegExp(`<span class="kind-pill ${kind}">`));
    assert.match(choice(kindsOpen, "officeKind", kind), /aria-checked="false"/);
  }
  assert.match(html, /<span class="kind-pill screening"><svg[^]*?<\/svg> Screening<\/span>/);
  for (const [kind, label] of [["screening", "Screening"], ["signing", "Signing"], ["efiling", "E-filing"], ["intake", "Intake checks"]]) {
    assert.match(choice(kindsOpen, "officeKind", kind), new RegExp(`>${label}<`));
    assert.equal(countOf(kindsOpen, "officeKind", kind), 1);
  }
  // Choosing a new kind narrows to it.
  const signing = renderFollowups(
    [rec("A", "received"), rec("C", "review_approved")],
    [],
    { ...ui, filters: { officeKind: "signing" } },
  );
  assert.match(signing, /data-kind="signing"/);
  assert.doesNotMatch(signing, /data-kind="intake"/);
});

test("an open go-over hides the Signing row, whatever else the case waits on (#177)", () => {
  const kinds = (record) => followupQueue([kase(record)], [], NOW).map((row) => row.kind).sort();
  const base = { id: "g", stage: "review_approved", reviewContactStatus: "completed", goOverOpen: true, openFollowups: 1 };
  assert.deepEqual(kinds(base), ["call"]);
  assert.deepEqual(kinds({ ...base, reviewContactStatus: "pending" }), ["call"]);
  assert.deepEqual(kinds({ ...base, federalMethod: "efile" }), ["call"]);
  assert.deepEqual(kinds({ ...base, openFollowups: 2 }), ["call"]);
  assert.match(rowOf(page([kase({ ...base, openFollowups: 2 })]), "g"), /2 open tasks/);
  assert.deepEqual(kinds({ ...base, goOverOpen: false }), ["call", "signing"]);
  assert.deepEqual(kinds({ ...base, goOverOpen: undefined, openFollowups: 0 }), ["signing"]);
  const counts = queueCounts(followupQueue([kase(base)], [], NOW), officeFilters({}));
  assert.equal(counts.signing, 0);
  assert.equal(counts.call, 1);
  assert.equal(counts.all, 1);
});

test("an unclaimed row offers a reminder to the office and a reason to everyone else", () => {
  const record = kase({ id: "d", stage: "preparation_ready", preparerId: null });
  assert.match(rowOf(page([record]), "d"), /data-case-action="REMIND"[^>]*data-case-id="d"/);
  assert.doesNotMatch(rowOf(page([record]), "d"), /No external message sent/);
  const reminded = { ...record, lastRemindedAt: "2026-09-26T09:00:00.000Z" };
  assert.match(page([reminded]), /No external message sent\./);
  // Unclaimed work is not an Intaker's row (change add-workspace-switch, D8).
  const forAlex = page([record], [], ALEX);
  assert.deepEqual(actions(forAlex), []);
  assert.doesNotMatch(forAlex, /queue-row/);
});

test("a call row opens the log-a-call drawer and names the assignees as a label", () => {
  const html = page([
    kase({ id: "e", stage: "preparing", openFollowups: 2, followupAssigneeNames: ["Sam", "Jo"] }),
  ]);
  const row = rowOf(html, "e");
  assert.match(row, /data-action="open-log-call"[^>]*data-case-id="e"/);
  assert.match(row, /2 open tasks · assigned to Sam, Jo/);
});

test("a help row offers the one action its status allows", () => {
  const items = [
    { id: "h1", status: "open", title: "Forms", createdAt: daysAgo(1) },
    { id: "h2", status: "assigned", assigneeId: "p-sam", assigneeName: "Sam", title: "Second request", createdAt: daysAgo(1) },
  ];
  const html = page([], items);
  assert.match(rowOf(html, "h1"), /data-assistance-action="CLAIM" data-item-id="h1"/);
  assert.match(rowOf(html, "h2"), /data-action="open-resolve-help"[^>]*data-item-id="h2"/);
  assert.match(rowOf(html, "h2"), /Helper: Sam/);
  assert.doesNotMatch(rowOf(html, "h2"), /data-assistance-action="CLAIM"/);
  // Somebody else holds h2: an Intaker does not see the row at all
  // (change add-workspace-switch, D8); they still get h1 to claim.
  const forCasey = page([], items, casey);
  assert.doesNotMatch(forCasey, /Second request/);
  assert.match(rowOf(forCasey, "h1"), /data-assistance-action="CLAIM"/);
  // A linked case is shown as a case, with its own stage, not the request status.
  const linked = page(
    [kase({ id: "k", reference: "VT-LINK", stage: "preparing" })],
    [{ ...items[0], id: "h3", caseId: "k" }],
  );
  const row = rowOf(linked, "h3");
  assert.match(row, /data-case-id="k" data-reference="VT-LINK">No name yet<\/button>/);
  assert.match(row, /class="badge/);
  assert.doesNotMatch(row, /Waiting for a helper|Being helped/);
});

test("the task-type menu narrows the rows and shows counts", () => {
  const cases = [kase({ id: "a" }), kase({ id: "e", stage: "preparing", openFollowups: 1 })];
  const html = openPage("officeKind", cases);
  assert.match(html, /id="menu-filter-officeKind"[^>]*aria-expanded="true"[^>]*aria-label="Type of work: All work"/);
  assert.equal(choices(html, "officeKind").length, 13);
  assert.equal(choices(html, "officeKind")[0], "all");
  assert.match(choice(html, "officeKind", "all"), /aria-checked="true"[^]*>All work</);
  assert.doesNotMatch(html, /id="clear-filters"/);
  const calls = openPage("officeKind", cases, [], sam, { officeKind: "call" });
  assert.match(choice(calls, "officeKind", "call"), /aria-checked="true"/);
  assert.match(calls, /id="menu-filter-officeKind" class="menu-button is-on"/);
  assert.match(calls, /data-action="clear-filters"[^>]*data-keys="officeKind,language"/);
  assert.match(calls, /data-kind="call"/);
  assert.doesNotMatch(calls, /data-kind="intake"/);
  assert.equal(countOf(calls, "officeKind", "call"), 1);
});

test("the language menu keeps the shared filter key and narrows the rows", () => {
  const cases = [
    kase({ id: "a", reference: "VT-CANT" }),
    kase({ id: "b", reference: "VT-MAND", answers: { language: "Mandarin" } }),
  ];
  const html = openPage("language", cases, [], sam, { language: "Mandarin" });
  assert.match(choice(html, "language", "Mandarin"), /aria-checked="true"/);
  assert.match(html, /VT-MAND/);
  assert.doesNotMatch(html, /VT-CANT/);
});

test("language codes read and filter by their labels", () => {
  const cases = [
    kase({ id: "a", reference: "VT-V2", answers: { language: "cantonese", service: "drop_off" } }),
    kase({ id: "c", reference: "VT-MAND", answers: { language: "mandarin" } }),
  ];
  const all = openPage("language", cases);
  assert.doesNotMatch(all, /cantonese|mandarin/);
  assert.deepEqual(choices(all, "language"), ["all", "Cantonese", "Mandarin"]);
  const html = page(cases, [], sam, { language: "Cantonese" });
  assert.match(html, /VT-V2/);
  assert.doesNotMatch(html, /VT-MAND/);
});

test("a case row lists every language the client speaks, and the filter for a second language keeps it", () => {
  const cases = [
    kase({ id: "a", reference: "VT-BOTH", answers: { language: "cantonese", language_also: ["mandarin"] } }),
    kase({ id: "b", reference: "VT-ENG", answers: { language: "english" } }),
  ];
  const all = openPage("language", cases);
  assert.match(all, /data-languages="Cantonese\|Mandarin"><span aria-hidden="true">C, M<\/span>/);
  assert.match(all, /title="Cantonese \(preferred\), Mandarin"/);
  assert.equal(countOf(all, "language", "Mandarin"), 1);
  const html = openPage("language", cases, [], sam, { language: "Mandarin" });
  assert.match(html, /VT-BOTH/);
  assert.doesNotMatch(html, /VT-ENG/);
  assert.match(choice(html, "language", "Mandarin"), /aria-checked="true"/);
});

test("a help request with no case shows its own language, a label by its code and any other text as Other", () => {
  const help = [
    { id: "h1", status: "open", title: "Forms", language: "Cantonese", createdAt: daysAgo(0) },
    { id: "h2", status: "open", title: "Taxes", language: "Polish", createdAt: daysAgo(1) },
  ];
  const html = openPage("language", [], help);
  assert.match(html, /<span class="language-letters" title="Cantonese \(preferred\)" data-languages="Cantonese"><span aria-hidden="true">C<\/span>/);
  assert.match(html, /<span class="language-letters" title="Other: Polish \(preferred\)" data-languages="Other"><span aria-hidden="true">O<\/span>/);
  assert.deepEqual(choices(html, "language"), ["all", "Cantonese", "Other"]);
  const other = page([], help, sam, { language: "Other" });
  assert.match(other, /Taxes/);
  assert.doesNotMatch(other, /Forms/);
  const saved = page([], help, sam, { language: "Polish" });
  assert.doesNotMatch(saved, /data-item-id="h2"/, "a saved free-text filter matches no row");
  assert.doesNotMatch(saved, /Taxes/);
  assert.match(saved, /<div class="empty-state">[\s\S]*data-filter="language" data-value="all"[^>]*>Show all languages/);
});

test("waiting is shown in words and marked amber at 3 days, red at 5", () => {
  const html = page([
    kase({ id: "a", updatedAt: daysAgo(6) }),
    kase({ id: "b", updatedAt: daysAgo(3) }),
    kase({ id: "c", updatedAt: daysAgo(1) }),
  ]);
  assert.match(rowOf(html, "a"), /class="queue-waiting late">6 days</);
  assert.match(rowOf(html, "b"), /class="queue-waiting aging">3 days</);
  assert.match(rowOf(html, "c"), /class="queue-waiting ">1 day</);
  assert.match(html, /3 open · 2 over 3 days/);
  // Rebuilt on every render, so it is not a live region: it would re-announce.
  assert.match(html, /<span class="muted small">3 open · 2 over 3 days<\/span>/);
});

test("empty and read-only states explain themselves", () => {
  const empty = page([]);
  assert.match(empty, /class="empty-state"/);
  assert.match(empty, /Nothing is waiting on the office right now\./);
  assert.doesNotMatch(empty, /Show every task|Show all languages/);
  const none = page([kase({ id: "a" })], [], sam, { officeKind: "help" });
  assert.match(none, /Nothing here matches these filters\./);
  assert.match(none, /Show every task/);
  assert.match(none, /data-filter="officeKind" data-value="all"/);
  assert.doesNotMatch(none, /Show all languages/);
  assert.doesNotMatch(none, /clear-board-filters/);
  const noPerson = page(
    [kase({ id: "d", stage: "preparation_ready", preparerId: null })],
    [{ id: "h", status: "open", title: "Forms", createdAt: daysAgo(1) }],
    null,
  );
  assert.match(noPerson, /This account isn(?:'|&#39;)t linked to a volunteer yet\. Ask your site coordinator\./);
  assert.deepEqual(actions(noPerson), []);
  assert.doesNotMatch(noPerson, /data-assistance-action/);
  assert.match(noPerson, /class="staff-reason"/);
});

test("an empty queue offers to undo exactly the filters that emptied it", () => {
  const cases = [kase({ id: "a" })];
  const byLanguage = page(cases, [], sam, { language: "Mandarin" });
  assert.match(byLanguage, /Nothing here matches these filters\./);
  assert.match(byLanguage, /data-filter="language" data-value="all"[^>]*>Show all languages/);
  assert.doesNotMatch(byLanguage, /Show every task/);
  const both = page(cases, [], sam, { language: "Mandarin", officeKind: "help" });
  assert.match(both, /Show every task/);
  assert.match(both, /Show all languages/);
  assert.doesNotMatch(both, /clear-board-filters/);
});

test("references, names, titles and languages are escaped", () => {
  const nasty = '<script>alert("x")</script>';
  const html = page(
    [kase({ id: "a", reference: nasty, answers: { language: nasty, tp_first_name: nasty } })],
    [{ id: "h", status: "open", title: nasty, language: nasty, contactPreference: nasty, createdAt: daysAgo(1) }],
  );
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
});

// ---------------------------------------------------------------------------
// The two drawers
// ---------------------------------------------------------------------------

const task = (over = {}) => ({
  id: "f1",
  status: "open",
  reason: "Ask for the missing W-2",
  assigneeId: "p-sam",
  assigneeName: "Sam",
  ...over,
});
// One contact linked to the task, already decorated with its logger's name.
const rang = {
  id: "k1",
  caseId: "c1",
  followupId: "f1",
  revision: 1,
  loggedAt: "2026-09-26T14:00:00.000Z",
  editedAt: null,
  loggedByPersonId: "p-sam",
  loggedByName: "Sam",
  direction: "outgoing",
  contactedAt: "2026-09-26T14:00:00.000Z",
  withWhom: "client",
  otherName: null,
  method: "phone",
  purpose: "request_documents",
  outcome: "no_answer",
  note: "Rang twice",
  versions: [],
};
const called = (followups, contacts = [rang]) =>
  kase({ id: "c1", reference: "VT-CALL", stage: "preparing", followups, contacts });
const count = (html, pattern) => (html.match(pattern) ?? []).length;

test("the Log contact drawer holds Sam's own task, the shared form and Resolve", () => {
  const html = logCallDrawerBody({ record: called([task()]), person: sam, ui: { now: NOW }, caseId: "c1" });
  assert.match(html, /VT-CALL/);
  assert.match(html, /class="badge/);
  assert.match(html, /Ask for the missing W-2/);
  assert.match(html, /<h4>Contacts so far<\/h4><ul class="contact-task-list"><li>9\/26\/2026 10:00 AM — Sam → client, phone — Request documents — No answer\. Note: Rang twice<\/li>/);
  assert.match(html, /<form class="staff-form contact-form" data-case-id="c1" data-followup-id="f1">/);
  assert.match(html, /<h4>Log contact<\/h4>/);
  // The very form the case page draws, dropdowns and all.
  assert.ok(html.includes(logContactForm(called([task()]), sam, { now: NOW }, { followupId: "f1", purpose: task().purpose ?? null })));
  assert.doesNotMatch(html, /RECORD_CONTACT/);
  assert.match(html, /<h4>Resolve this task<\/h4>/);
  assert.match(html, /data-case-action="RESOLVE_FOLLOWUP"[^>]*data-followup-id="f1"/);
  assert.match(html, /data-action="open-case"[^>]*data-case-id="c1"[^>]*>Open the case</);
});

test("a task assigned to someone else offers the forms (042)", () => {
  const html = logCallDrawerBody({
    record: called([task({ assigneeId: "p-jo", assigneeName: "Jo" })]),
    person: sam,
    ui: {},
    caseId: "c1",
  });
  assert.doesNotMatch(html, /The office assigned this task to someone else\./);
  assert.match(html, /<span>Assigned to<\/span><strong>Jo<\/strong>/);
  assert.match(html, /<form class="staff-form contact-form" data-case-id="c1" data-followup-id="f1">/);
  assert.match(html, /data-case-action="RESOLVE_FOLLOWUP"[^>]*data-followup-id="f1"/);
});

test("two open tasks are two sections with their own field ids", () => {
  const html = logCallDrawerBody({
    record: called([task(), task({ id: "f2", reason: "Confirm the address" })]),
    person: sam,
    ui: {},
    caseId: "c1",
  });
  assert.equal(count(html, /<section class="drawer-task">/g), 2);
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map((match) => match[1]);
  assert.equal(new Set(ids).size, ids.length, "every field id is unique");
  assert.match(html, /data-followup-id="f2"/);
  // Each task lists only its own contacts.
  assert.match(html, /<section class="drawer-task"><h3>Confirm the address<\/h3>[^]*?No contact has been logged on this task yet\./);
});

test("the drawer and its button say Log contact", () => {
  const row = rowOf(page([kase({ id: "e", stage: "preparing", openFollowups: 1 })]), "e");
  assert.match(row, /data-action="open-log-call"[^>]*data-case-id="e"[^>]*>[^]*?<\/svg> Log contact<\/button>/);
  assert.doesNotMatch(row, /Log a call/);
});

test("a case with no open task left says so and offers to close", () => {
  const html = logCallDrawerBody({
    record: called([task({ status: "resolved" })]),
    person: sam,
    ui: {},
    caseId: "c1",
  });
  assert.match(html, /No open follow-up is left on this case\./);
  assert.match(html, /data-action="close-dialog"/);
  assert.doesNotMatch(html, /contact-form/);
});

test("the Log contact drawer's empty line is a muted line, like every case section", () => {
  const html = logCallDrawerBody({
    record: called([task({ status: "resolved" })]),
    person: sam,
    ui: {},
    caseId: "c1",
  });
  assert.match(
    html,
    /<p class="muted">No open follow-up is left on this case\.<\/p><button[^>]*data-action="close-dialog"/,
  );
});

test("a drawer for another case, or none, opens nothing", () => {
  for (const record of [called([task()]), null]) {
    const html = logCallDrawerBody({ record, person: sam, ui: {}, caseId: "c2" });
    assert.match(html, /This case could not be opened\. Close this and try again\./);
    assert.doesNotMatch(html, /<form/);
  }
});

test("a refusal is stated once in the drawer, with its own controls", () => {
  const error = { code: "VALIDATION", message: "The note is too long." };
  const retry = logCallDrawerBody({
    record: called([task()]),
    person: sam,
    ui: { error, retryable: true },
    caseId: "c1",
  });
  assert.match(retry, /<div class="notice error" role="alert" id="drawer-error">/);
  assert.match(retry, /The note is too long\./);
  assert.match(retry, /data-action="dismiss-error"/);
  assert.match(retry, /data-action="retry-action"/);
  const final = logCallDrawerBody({ record: called([task()]), person: sam, ui: { error }, caseId: "c1" });
  assert.match(final, /id="drawer-error"/);
  assert.doesNotMatch(final, /data-action="retry-action"/);
});

test("the help drawer resolves one assigned request, as the old card did", () => {
  const item = {
    id: "h2",
    status: "assigned",
    assigneeId: "p-sam",
    assigneeName: "Sam",
    title: "Help reading a letter",
    language: "Mandarin",
    contactPreference: "Phone call",
    revision: 2,
  };
  const html = resolveHelpDrawerBody({ item, person: sam, ui: {} });
  assert.match(html, /Help reading a letter/);
  assert.match(html, /Mandarin/);
  assert.match(html, /Phone call/);
  assert.match(
    html,
    /Helping a client with their own forms is separate from preparing a return: resolving a request changes nothing about the case's intake, stage or preparer\./,
  );
  const form = html.match(/<form class="staff-form">[\s\S]*?<\/form>/)?.[0] ?? "";
  assert.match(form, /What you helped with/);
  assert.match(form, /<textarea[^>]*maxlength="1000"/);
  assert.match(form, /<textarea[^>]*required/);
  assert.match(form, /<button type="submit"[^>]*data-assistance-action="RESOLVE" data-item-id="h2"/);

  // Somebody else's request: the reason, and nothing to submit.
  const jo = resolveHelpDrawerBody({ item: { ...item, assigneeId: "p-jo" }, person: sam, ui: {} });
  assert.match(jo, /Only the helper holding this request resolves it\./);
  assert.doesNotMatch(jo, /data-assistance-action="RESOLVE"/);
  // Gone, or no longer assigned.
  for (const gone of [null, { ...item, status: "resolved" }])
    assert.match(resolveHelpDrawerBody({ item: gone, person: sam, ui: {} }), /This request is no longer open\./);
  // Its own refusal.
  const refused = resolveHelpDrawerBody({ item, person: sam, ui: { error: { code: "VALIDATION", message: "No." } } });
  assert.match(refused, /id="drawer-error"/);
});

test("the Log contact drawer states a refusal once in every branch without a task", () => {
  const ui = { error: { code: "VALIDATION", message: "Refused here." } };
  for (const [record, caseId] of [
    [called([task()]), "c2"], // another case
    [null, "c1"], // none loaded
    [called([task({ status: "resolved" })]), "c1"], // no open task left
  ]) {
    const html = logCallDrawerBody({ record, person: sam, ui, caseId });
    assert.equal(count(html, /role="alert"/g), 1);
    assert.match(html, /id="drawer-error"[\s\S]*Refused here\./);
  }
});

test("the help drawer states a refusal once in every branch", () => {
  const ui = { error: { code: "VALIDATION", message: "Refused here." } };
  const item = { id: "h2", status: "assigned", assigneeId: "p-sam", title: "Letter", revision: 2 };
  for (const current of [null, { ...item, status: "resolved" }, { ...item, assigneeId: "p-jo" }]) {
    const html = resolveHelpDrawerBody({ item: current, person: sam, ui });
    assert.equal(count(html, /role="alert"/g), 1);
    assert.match(html, /id="drawer-error"[\s\S]*Refused here\./);
  }
});

test("a queue row names the case by number and name, and keeps the Application ID out of its text", () => {
  const html = page([
    kase({ id: "n", reference: "VT-NUM", clientNumber: 1044, answers: { language: "Cantonese", tp_first_name: "Wei", tp_last_name: "Chen" } }),
  ]);
  const text = rowOf(html, "n").replace(/<[^>]*>/g, " ");
  assert.match(text, /#1044\s+Wei Chen/);
  assert.doesNotMatch(text, /VT-NUM/);
  assert.match(html, /Waiting turns amber at 3 days and red at 5\. Names are shown so you can recognize returning clients\.</);
  assert.doesNotMatch(html, /no taxpayer names/);
});

test("the queue's Filters group holds the menus and Clear, not Close unsigned cases…", () => {
  const html = page([kase({ id: "s", stage: "review_approved" })], [], sam, { officeKind: "signing" });
  assert.match(html, /<div class="filter-menus" role="group" aria-label="Filters"><div class="menu"><button type="button" id="menu-filter-officeKind"/);
  assert.match(html, /id="clear-filters"[^>]*>Clear<\/button><\/div><button[^>]*data-action="open-close-unsigned"/);
});

test("a queue row and the Log contact drawer show the client number", () => {
  const html = page([kase({ id: "n", reference: "VT-NUM", clientNumber: 93, season: 2025 })]);
  assert.match(rowOf(html, "n"), /<span class="client-number">#093<\/span><button class="board-reference"/);
  const drawer = logCallDrawerBody({
    record: { ...called([task()]), clientNumber: 93, season: 2025 },
    person: sam,
    ui: {},
    caseId: "c1",
  });
  assert.match(drawer, /#093 · VT-CALL <span class="badge/);
});

// ---------------------------------------------------------------------------
// Part 4c, Task 4: the version-2 Add a case page.
// ---------------------------------------------------------------------------

const V2_SAMPLE = () => makeSampleAnswers();
const withoutIds = (answers, ...ids) =>
  Object.fromEntries(Object.entries(answers).filter(([id]) => !ids.includes(id)));
const ALL_PARTS = () =>
  visibleSubsteps(V2_SAMPLE(), []).filter((id) => findSubstep(id).kind === "questions");
const savedV2 = (over = {}) => ({
  id: "case-v2",
  reference: "VT-V2AA-0001",
  stage: "draft",
  ownerUserId: null,
  intakeVersion: 2,
  revision: 4,
  answers: {},
  contact: null,
  materials: [],
  documentCards: [],
  createdAt: "2026-10-01T15:00:00.000Z",
  internalHistory: [
    { eventType: "case_created", actorPersonId: "p-sam", createdAt: "2026-10-01T15:00:00.000Z" },
    { eventType: "answers_saved", actorPersonId: "p-al", createdAt: "2026-10-02T15:00:00.000Z" },
  ],
  ...over,
});
const addV2 = (over = {}) =>
  renderAddCaseV2({
    person: sam,
    busy: false,
    officeSaving: false,
    draftAnswers: {},
    savedCase: null,
    openAddSubsteps: ["before.ready"],
    openPanels: [],
    addCaseShowMissing: false,
    revealed: [],
    dirty: false,
    saveState: "idle",
    error: null,
    retryable: false,
    people: [sam, { id: "p-al", name: "Alex", capabilities: ["prepare"] }],
    ...over,
  });
const formOf = (html) => html.slice(html.indexOf('<form id="add-case-v2-form"'), html.indexOf("</form>") + 7);
const subOf = (html, id) => {
  const start = html.indexOf(`<div class="add-sub" data-substep="${id}">`);
  assert.ok(start >= 0, `${id} is an accordion`);
  const next = html.indexOf('<div class="add-sub" ', start + 1);
  const end = html.indexOf("</section>", start);
  return html.slice(start, next >= 0 && next < end ? next : end);
};
const statusOf = (html, id) =>
  new RegExp(`<span id="add-sub-${id.replace(/\./g, "-")}-status" class="add-sub-status is-(\\w+)">([^<]*)</span>`).exec(html);
const docCardOf = (html, slot) =>
  new RegExp(`<article class="doc-card" id="doc-${slot.replace(/\./g, "-")}"[\\s\\S]*?</article>`).exec(html)?.[0];
const sendOf = (html) => /<button[^>]*id="add-case-send"[^>]*>/.exec(html)?.[0] ?? "";
const saveOf = (html) => /<button[^>]*data-action="save-office-draft"[^>]*>/.exec(html)?.[0] ?? "";

test("the version-2 Add a case: one section per step in order, without Review", () => {
  const html = addV2({ draftAnswers: V2_SAMPLE() });
  const form = formOf(html);
  const steps = [...form.matchAll(/<section class="add-step" data-step-id="([a-z]+)"[^>]*><h2[^>]*>([^<]*)<\/h2>/g)];
  assert.deepEqual(
    steps.map((m) => m[1]),
    ["before", "about", "household", "income", "expenses", "refund", "optional", "documents", "notes"],
  );
  assert.deepEqual(
    steps.map((m) => m[2]),
    [
      "Before you start",
      "1. About you",
      "2. Household",
      "3. Income",
      "4. Expenses &amp; life events",
      "5. Refund &amp; permission",
      "6. Optional questions",
      "7. Documents",
      "8. Anything else",
    ],
  );
  assert.doesNotMatch(form, /review\.|Review &amp; submit/);
  assert.match(form, /<form id="add-case-v2-form"[^>]* novalidate/);
});

test("Add a case titles a widowed client's spouse part Your late spouse (add-widowed-spouse-rules)", () => {
  const html = addV2({ draftAnswers: { ...V2_SAMPLE(), marital_status: "widowed", spouse_death_year: "2025" } });
  assert.match(html, /data-substep="about\.spouse"/);
  assert.match(html, /<span class="add-sub-title">Your late spouse<\/span>/);
});

test("the visible question sub-steps are accordions, and only the open ones hold questions", () => {
  const single = addV2({ draftAnswers: V2_SAMPLE(), openAddSubsteps: ["about.you"] });
  const parts = [...formOf(single).matchAll(/<div class="add-sub" data-substep="([a-z_.]+)">/g)].map((m) => m[1]);
  // The Documents step sits between Optional questions and Anything else.
  const expected = ALL_PARTS();
  expected.splice(expected.indexOf("notes.anything"), 0, "documents");
  assert.deepEqual(parts, expected);
  assert.doesNotMatch(single, /Your spouse/);
  const married = addV2({ draftAnswers: makeSampleAnswers({ married: true }) });
  assert.match(married, /data-substep="about\.spouse"/);
  assert.match(married, /Your spouse/);
  // Open: its questions; closed: none.
  assert.match(subOf(single, "about.you"), /id="field-office-tp_first_name"/);
  assert.doesNotMatch(subOf(single, "about.address"), /data-control/);
  assert.doesNotMatch(subOf(single, "before.ready"), /data-control/);
  // Each toggle names its id, what it controls and whether it is open.
  for (const id of ALL_PARTS()) {
    const dashed = id.replace(/\./g, "-");
    const toggle = new RegExp(
      `<button type="button" class="add-sub-toggle" data-action="toggle-add-substep" data-substep="${id.replace(/\./g, "\\.")}" id="add-sub-${dashed}-toggle" aria-expanded="(true|false)" aria-controls="add-sub-${dashed}-body">`,
    ).exec(single);
    assert.ok(toggle, `${id} has its toggle`);
    assert.equal(toggle[1], String(id === "about.you"));
  }
  assert.match(single, /id="add-sub-documents-toggle"/);
  assert.match(single, /<div id="add-sub-about-you-body" class="add-sub-body">/);
});

test("a closed part shows a one-line summary of its answers", () => {
  const html = addV2({ draftAnswers: V2_SAMPLE(), openAddSubsteps: [] });
  const summary = /<p class="add-sub-summary">([^<]*)<\/p>/.exec(subOf(html, "about.you"));
  assert.ok(summary, "about.you has a summary");
  assert.ok(summary[1].startsWith("Mei · "), summary[1]);
  const unescaped = (text) =>
    text.replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
  for (const [, text] of html.matchAll(/<p class="add-sub-summary">([^<]*)<\/p>/g))
    assert.ok(unescaped(text).length <= 140, text);
  const long = addV2({ draftAnswers: { ...V2_SAMPLE(), tp_job_title: "x".repeat(300) }, openAddSubsteps: [] });
  const cut = unescaped(/<p class="add-sub-summary">([^<]*)<\/p>/.exec(subOf(long, "about.you"))[1]);
  assert.equal(cut.length, 140);
  assert.ok(cut.endsWith("…"));
  const empty = addV2({ draftAnswers: {}, openAddSubsteps: [] });
  assert.match(subOf(empty, "about.you"), /<p class="add-sub-summary">Nothing entered yet<\/p>/);
});

test("the office's form uses the walk-in client's marital status for the wording", () => withTaxYear(2025, () => {
  const html = (answers) => addV2({ draftAnswers: { ...answers, inc_wages: "yes" }, openAddSubsteps: ["income.wages"] });
  assert.match(subOf(html(makeSampleAnswers()), "income.wages"), /<p class="q-lead">Did you receive any of these in 2025\?<\/p>/);
  assert.match(subOf(html(makeSampleAnswers()), "income.wages"), /How many jobs did you have in 2025\?/);
  assert.match(subOf(html(makeSampleAnswers({ married: true })), "income.wages"), /<p class="q-lead">Did you or your spouse receive any of these in 2025\?<\/p>/);
}));

test("an open part shows its lead line, and no section intro", () => withTaxYear(2025, () => {
  const html = addV2({ draftAnswers: V2_SAMPLE(), openAddSubsteps: ["before.ready", "income.wages", "household.members", "refund.consent", "optional.questions"] });
  assert.match(subOf(html, "income.wages"), /<p class="q-lead">Did you receive any of these in 2025\?<\/p>/);
  for (const intro of ["Please have these ready", "everyone who lived with you", "This consent is optional", "These questions are"])
    assert.doesNotMatch(html, new RegExp(intro), intro);
  assert.doesNotMatch(html, /class="q-intro/);
  // Every household member carries its hidden member id.
  const members = V2_SAMPLE().hh.length;
  assert.equal((subOf(html, "household.members").match(/<input type="hidden" data-control data-q="hh" data-member="\d+" data-sub="member_id"/g) ?? []).length, members);
}));

test("the header: breadcrumb, the Application ID and the save chip inside .application-meta, and no second heading", () => {
  const html = addV2();
  assert.doesNotMatch(html, /<h1/);
  assert.match(html, /<nav aria-label="Breadcrumb"[^>]*>[\s\S]*?<button type="button" class="btn inline" data-action="open-board"[^>]*>Work board<\/button>[\s\S]*?Add a case[\s\S]*?<\/nav>/);
  const meta = /<div class="application-meta">([\s\S]*?)<\/div>/.exec(html);
  assert.ok(meta, "one .application-meta");
  assert.match(meta[1], /Application ID: assigned when you save/);
  assert.match(meta[1], /Draft · <span class="save-chip[^"]*"/);
  const saved = addV2({ savedCase: savedV2() });
  assert.match(/<div class="application-meta">([\s\S]*?)<\/div>/.exec(saved)[1], /Application ID: VT-V2AA-0001/);
  assert.doesNotMatch(saved, /assigned when you save/);
  assert.match(addV2({ dirty: true, saveState: "unsaved" }), /<div class="application-meta">[\s\S]*?Unsaved changes/);
});

test("the layout: the form and its side column are siblings, never nested", () => {
  const html = addV2({ savedCase: savedV2() });
  assert.match(html, /<div class="add-case-layout"><form id="add-case-v2-form"/);
  assert.ok(html.indexOf("</form>") < html.indexOf('id="materials-form"'), "the materials form comes after");
  assert.ok(html.indexOf('<aside class="add-case-side">') > html.indexOf("</form>"));
  assert.equal((html.match(/<form /g) ?? []).length, 2);
  // No browser validation anywhere on the page.
  assert.doesNotMatch(formOf(addV2({ draftAnswers: V2_SAMPLE(), openAddSubsteps: ALL_PARTS() })), / (required|min|max|pattern)(=|\s|>)/);
});

test("the side column: case info and the materials, disabled until the first save", () => {
  const before = addV2();
  const side = before.slice(before.indexOf('<aside class="add-case-side">'));
  assert.match(side, /Case info/);
  assert.match(side, /Stage<\/span><strong>Draft</);
  assert.match(side, /Created by<\/span><strong>Sam</);
  assert.match(side, /Created at<\/span><strong>When you save</);
  assert.match(side, /Materials received/);
  assert.equal((side.match(/<input type="checkbox"[^>]*name="received"[^>]* disabled>/g) ?? []).length, 11);
  assert.match(side, /Save the draft first to record materials/);
  assert.doesNotMatch(side, /data-case-action="RECORD_MATERIALS"/);

  const after = addV2({ savedCase: savedV2() });
  const saved = after.slice(after.indexOf('<aside class="add-case-side">'));
  assert.match(saved, /Created by<\/span><strong>Sam</, "the earliest event's actor");
  assert.doesNotMatch(saved, /When you save/);
  assert.match(saved, /<form id="materials-form"/);
  assert.match(saved, /data-case-action="RECORD_MATERIALS"/);
  assert.doesNotMatch(saved, /name="received"[^>]* disabled/);
  assert.doesNotMatch(saved, /Save the draft first/);
  // The earliest entry decides, whatever the order; nobody named: the office.
  const reordered = savedV2();
  reordered.internalHistory = [...reordered.internalHistory].reverse();
  assert.match(addV2({ savedCase: reordered }), /Created by<\/span><strong>Sam</);
  assert.match(addV2({ savedCase: savedV2({ internalHistory: [] }) }), /Created by<\/span><strong>The office</);
  assert.match(
    addV2({ savedCase: savedV2({ internalHistory: [{ actorPersonId: null, createdAt: "2026-10-01T15:00:00.000Z" }] }) }),
    /Created by<\/span><strong>The office</,
  );
});

test("the Documents accordion: office cards, marked only once the draft is saved", () => {
  const answers = V2_SAMPLE();
  const closed = addV2({ draftAnswers: answers });
  assert.doesNotMatch(subOf(closed, "documents"), /doc-card/);
  const statusNone = statusOf(closed, "documents");
  assert.equal(statusNone[1], "none");

  const before = addV2({ draftAnswers: answers, openAddSubsteps: ["documents"] });
  const docs = subOf(before, "documents");
  assert.match(docs, /<div id="add-sub-documents-body" class="add-sub-body"><p[^>]*>Save the draft first to mark documents\.<\/p>/);
  for (const title of ["Identity", "Income forms", "Health and other events", "Other documents"])
    assert.match(docs, new RegExp(`<h4[^>]*>${title}</h4>`), title);
  const w2 = docCardOf(docs, "w2.household");
  assert.ok(w2, "the W-2 card");
  assert.match(w2, /data-action="mark-card" data-slot="w2\.household" data-status="later" disabled>Later<\/button>/);
  assert.match(w2, /data-status="none" disabled>Don&#39;t have<\/button>/);
  assert.match(w2, /<p class="doc-why">Asked by: /);
  assert.doesNotMatch(w2, /<p class="doc-why">[^<]*You (said|wrote)/);
  assert.doesNotMatch(w2, /Uploads come later|Take a photo|Choose a file/);
  assert.doesNotMatch(w2, /data-action="go-substep"/);

  const saved = addV2({ draftAnswers: answers, savedCase: savedV2(), openAddSubsteps: ["documents"] });
  const open = subOf(saved, "documents");
  assert.doesNotMatch(open, /Save the draft first/);
  assert.match(docCardOf(open, "w2.household"), /data-status="later">Later<\/button>/);
  for (const flag of [{ busy: true }, { officeSaving: true }])
    assert.match(
      docCardOf(subOf(addV2({ draftAnswers: answers, savedCase: savedV2(), openAddSubsteps: ["documents"], ...flag }), "documents"), "w2.household"),
      /data-status="later" disabled>/,
      JSON.stringify(flag),
    );
  // Same-day: still every card in full, with its marks.
  const sameDay = subOf(
    addV2({ draftAnswers: { ...answers, service: "same_day" }, savedCase: savedV2(), openAddSubsteps: ["documents"] }),
    "documents",
  );
  assert.match(docCardOf(sameDay, "w2.household"), /data-status="later">Later<\/button>/);
  assert.doesNotMatch(sameDay, /bring-list/);
});

test("the count of parts, the part statuses and the missing notes", () => {
  const answers = withoutIds(V2_SAMPLE(), "addr_city");
  const html = addV2({ draftAnswers: answers, openAddSubsteps: [] });
  assert.match(html, /<p id="add-case-count"[^>]* tabindex="-1">1 part still needs answers<\/p>/);
  assert.deepEqual([...statusOf(html, "about.address")].slice(1), ["needs", "Needs answers"]);
  for (const id of ALL_PARTS().filter((part) => part !== "about.address"))
    assert.deepEqual([...statusOf(html, id)].slice(1), ["none", ""], id);
  const open = addV2({ draftAnswers: answers, openAddSubsteps: ["about.address"] });
  assert.deepEqual([...statusOf(open, "about.address")].slice(1), ["needs", "Needs answers"]);
  // The note says "Needs an answer" only after a refused Send.
  assert.match(open, /<p id="field-office-addr_city-note" class="q-note" aria-live="polite"><\/p>/);
  const shown = addV2({ draftAnswers: answers, openAddSubsteps: ["about.address"], addCaseShowMissing: true });
  assert.match(shown, /<p id="field-office-addr_city-note" class="q-note is-missing" aria-live="polite">Needs an answer<\/p>/);
  // Two parts; then an invalid answer counts too.
  assert.match(addV2({ draftAnswers: withoutIds(answers, "tp_first_name") }), /2 parts still need answers/);
  assert.match(addV2({ draftAnswers: { ...V2_SAMPLE(), addr_zip: "12" } }), /1 part still needs answers/);
  assert.match(addV2({ draftAnswers: V2_SAMPLE() }), /<p id="add-case-count"[^>]*>Every part is answered<\/p>/);
});

test("the bottom bar: Cancel, Save draft, the confirmation and Send", () => {
  const answers = withoutIds(V2_SAMPLE(), "addr_city");
  const html = addV2({ draftAnswers: answers });
  const bar = html.slice(html.indexOf('<div class="add-case-bar">'));
  assert.match(bar, /<button type="button" class="btn text" data-action="open-board"[^>]*>Cancel<\/button>/);
  assert.match(bar, /<label class="checkbox-row" for="field-confirmed"><input type="checkbox" id="field-confirmed" name="confirmed"\s*><span>I have checked these answers with the client<\/span><\/label>/);
  assert.match(bar, /This confirms the answers on screen\. It is not a signature on a tax or consent form\./);
  assert.doesNotMatch(bar, /data-q=/);
  assert.doesNotMatch(bar, /type="submit"/);
  assert.match(sendOf(html), /type="button"/);
  assert.match(sendOf(html), /data-action="send-office-draft"/);
  assert.match(sendOf(html), / disabled/, "unticked");
  // Ticked: enabled even with a missing answer (option a).
  const ticked = addV2({ draftAnswers: answers, openPanels: ["confirmed"] });
  assert.match(ticked, /id="field-confirmed" name="confirmed" checked>/);
  assert.doesNotMatch(sendOf(ticked), /disabled/);
  assert.match(ticked, />Send to the office<\/button>/);
  assert.doesNotMatch(saveOf(ticked), /disabled/);
  assert.match(saveOf(ticked), /type="button"/);
  for (const flag of [{ busy: true }, { officeSaving: true }]) {
    const off = addV2({ draftAnswers: answers, openPanels: ["confirmed"], ...flag });
    assert.match(sendOf(off), /disabled/, JSON.stringify(flag));
    assert.match(saveOf(off), /disabled/, JSON.stringify(flag));
  }
  // Typing during a save is kept, so the fields stay on.
  assert.doesNotMatch(formOf(addV2({ draftAnswers: answers, officeSaving: true, openAddSubsteps: ["about.address"] })), /<input[^>]*data-control[^>]* disabled/);
  assert.doesNotMatch(html, /fill-assisted-intake/, "no demo pill without demoTools (staff account)");
  assert.match(addV2({ demoTools: true }), /data-action="fill-assisted-intake"/);
});

test("Add a case keeps its fill pill for a staff admin with the switch", () => {
  const body = addV2({ demoTools: true });
  assert.match(body, /data-action="fill-assisted-intake"/);
  assert.doesNotMatch(addV2({ demoTools: false }), /fill-assisted-intake/);
});

test("the version-2 Add a case refuses a volunteer without the right", () => {
  const refused = addV2({ demoTools: true, person: { id: "p-al", name: "Alex", capabilities: ["prepare"] } });
  assert.match(refused, /staff-reason/);
  assert.doesNotMatch(refused, /<form/);
  assert.match(refused, /fill-assisted-intake/);
  assert.match(addV2({ person: null }), /This account isn(?:'|&#39;)t linked to a volunteer yet\. Ask your site coordinator\./);
});

// Fix round 1 (I1): a conflict on a saved office draft shows the shared choice
// under the header, and the document marks wait for it, as the client's do.
test("a conflict on a saved office draft shows the reconcile panel and holds the marks", () => {
  const answers = V2_SAMPLE();
  const conflict = { code: "REMOTE_CHANGED", baseRevision: 4, serverRevision: 5 };
  const record = savedV2({ revision: 5, answers: { ...withoutIds(answers, "tp_phone", "best_contact_time", "best_contact_note"), tp_first_name: "Lan" } });
  const html = addV2({ draftAnswers: answers, savedCase: record, conflict, openAddSubsteps: ["documents"], dirty: true, saveState: "unsaved" });
  const meta = html.indexOf('<div class="application-meta">');
  const panel = html.indexOf('<section class="panel conflict-panel"');
  assert.ok(meta >= 0 && panel > meta, "the panel follows the header");
  assert.ok(panel < html.indexOf('<form id="add-case-v2-form"'), "and comes before the form");
  assert.match(html, /data-action="reconcile-mine"/);
  assert.match(html, /data-action="reconcile-server"/);
  assert.match(html, /<th scope="row">[^<]*<\/th><td>Mei<\/td><td>Lan<\/td>/);
  assert.match(docCardOf(subOf(html, "documents"), "w2.household"), /data-status="later" disabled>/);
  // No conflict: no panel, and the marks are on.
  const calm = addV2({ draftAnswers: answers, savedCase: savedV2(), openAddSubsteps: ["documents"] });
  assert.doesNotMatch(calm, /conflict-panel/);
  assert.match(docCardOf(subOf(calm, "documents"), "w2.household"), /data-status="later">/);
});

test("Add a case is never locked by the 14446 gate (add-form-14446-consent)", () => {
  const html = addV2({ draftAnswers: {}, openAddSubsteps: ["about.you"] });
  assert.match(subOf(html, "about.you"), /id="field-office-tp_first_name"/);
  assert.match(html, /data-substep="before\.virtual"/);
});

test("Follow-ups while the cases or help requests load, and when they couldn't", () => {
  const loading = renderFollowups([], [], { person: ALEX, list: "loading", filters: {}, busy: false, now: NOW });
  assert.match(loading, /Loading cases…/);
  assert.doesNotMatch(loading, /Nothing is waiting on the office right now|data-filter="officeKind"|0 open/);
  const failed = renderFollowups([], [], { person: ALEX, list: "failed", filters: {}, busy: false, now: NOW });
  assert.match(failed, /The cases couldn&#39;t load\./);
  assert.doesNotMatch(failed, /Nothing is waiting on the office right now/);
  assert.match(
    renderFollowups([], [], { person: sam, filters: {}, busy: false, now: NOW }),
    /Nothing is waiting on the office right now\./,
    "ready by default",
  );
});

// A go-over task has no request (design D5): no view may read one.
const goOver = (over = {}) =>
  task({
    id: "g1",
    purpose: "go_over_return",
    requestId: null,
    reason: "Go over the return with the client: the reviewer did not.",
    ...over,
  });

test("follow-up with no request renders", () => {
  const record = kase({
    id: "c1",
    reference: "VT-CALL",
    stage: "preparing",
    preparerId: "p-alex",
    followups: [goOver()],
    openFollowups: 1,
    contacts: [],
  });
  const html = page([record]);
  assert.match(rowOf(html, "c1"), /data-kind="call"/);
  assert.match(rowOf(html, "c1"), /1 open/);
  assert.equal(followupQueue([record], [], NOW).filter((row) => row.kind === "call").length, 1);
  const drawer = logCallDrawerBody({ record, person: sam, ui: { now: NOW }, caseId: "c1" });
  assert.match(drawer, /Go over the return with the client: the reviewer did not\./);
  assert.doesNotMatch(drawer, /undefined|null/);
  assert.doesNotMatch(drawer, /awaiting preparer verification|Request documents<\/h3>/);
});

test("a task's Log contact form starts with its purpose", () => {
  const drawer = logCallDrawerBody({ record: called([goOver()]), person: sam, ui: {}, caseId: "c1" });
  assert.match(drawer, /name="purpose" required>[^]*?<option value="go_over_return" selected>/);
  assert.doesNotMatch(drawer, /<option value="request_documents" selected>/);
  const docs = logCallDrawerBody({
    record: called([task({ purpose: "request_documents" })]),
    person: sam,
    ui: {},
    caseId: "c1",
  });
  assert.match(docs, /name="purpose" required>[^]*?<option value="request_documents" selected>/);
});

// ---------------------------------------------------------------------------
// After E-filed: Filing result and Rejected rows
// ---------------------------------------------------------------------------

const filed = (id, stage, over = {}) =>
  kase({ id, stage, ownerUserId: "u", reviewContactStatus: "completed", ...over });
const E = { federalMethod: "efile", stateMethod: "efile", federalResult: null, stateResult: null };
const P = { federalMethod: "paper", stateMethod: "paper", federalResult: null, stateResult: null };
// The row of one kind for one case (a rejected case may have two rows).
const kindRow = (html, id, kind) => {
  const found = html
    .split('<tr class="queue-row"')
    .slice(1)
    .find((row) => row.startsWith(` data-kind="${kind}"`) && row.includes(`data-case-id="${id}"`));
  assert.ok(found, `no ${kind} row for ${id}`);
  return found.slice(0, found.indexOf("</tr>"));
};

test("Follow-ups queue: Filing result and Rejected rows, none for Accepted", () => {
  const rows = followupQueue(
    [
      filed("e", "efiled", E),
      filed("r", "rejected", { ...E, federalResult: "rejected" }),
      filed("done", "rejected", { ...E, federalResult: "rejected", stateResult: "accepted" }),
      filed("a", "accepted", { ...E, federalResult: "accepted", stateResult: "accepted" }),
    ],
    [],
    NOW,
  );
  assert.deepEqual(
    rows.map((row) => `${row.kind}:${row.record.id}`).sort(),
    ["rejected:done", "rejected:r", "result:e", "result:r"],
  );
});

test("Filing result row texts", () => {
  const html = page([
    filed("both", "efiled", E),
    filed("pa", "efiled", { ...E, federalResult: "accepted" }),
    filed("irs", "efiled", { ...E, stateResult: "accepted" }),
    filed("paper", "efiled", P),
    filed("pstate", "efiled", { federalMethod: "paper", stateMethod: "efile" }),
    filed("old", "efiled", { federalMethod: null, stateMethod: null }),
  ]);
  assert.match(kindRow(html, "both", "result"), /Waiting for the IRS and Pennsylvania\./);
  assert.match(kindRow(html, "pa", "result"), /Waiting for Pennsylvania(&#39;|')s answer\./);
  assert.match(kindRow(html, "irs", "result"), /Waiting for the IRS(&#39;|')s answer\./);
  // A stuck paper return (filed before the rule, no result) renders and never says mailed.
  assert.doesNotMatch(kindRow(html, "paper", "result"), /mailed/i);
  assert.match(kindRow(html, "pstate", "result"), /Waiting for Pennsylvania(&#39;|')s answer\./);
  assert.doesNotMatch(html, /mailed/i);
  assert.match(kindRow(html, "old", "result"), /Waiting for the IRS and Pennsylvania\./);
  assert.match(
    kindRow(html, "both", "result"),
    /data-action="open-record-filing-result" data-case-id="both"[^>]*>[^]*? Record filing result…<\/button>/,
  );
});

test("Filing result tone: amber at 3, red at 5, for any Filing result row", () => {
  const html = page([
    filed("amber", "efiled", { ...E, updatedAt: daysAgo(3) }),
    filed("red", "efiled", { ...E, updatedAt: daysAgo(5) }),
    filed("pstate", "efiled", { federalMethod: "paper", stateMethod: "efile", updatedAt: daysAgo(3) }),
    filed("old", "efiled", { federalMethod: null, stateMethod: null, updatedAt: daysAgo(5) }),
  ]);
  assert.match(kindRow(html, "amber", "result"), /class="queue-waiting aging"/);
  assert.match(kindRow(html, "red", "result"), /class="queue-waiting late"/);
  assert.match(kindRow(html, "old", "result"), /class="queue-waiting late"/);
  assert.match(kindRow(html, "pstate", "result"), /class="queue-waiting aging"/);
});

test("Rejected row: latest fix note, escaped; waiting text instead of the button; never coloured", () => {
  const attempts = [
    { notes: [{ note: "First note", recordedAt: "2026-09-20T10:00:00Z" }] },
    { notes: [{ note: "Fix <b>SSN</b>", recordedAt: "2026-09-25T10:00:00Z" }] },
  ];
  const html = page([
    filed("fix", "rejected", { ...E, federalResult: "rejected", stateResult: "accepted", filingAttempts: attempts, updatedAt: daysAgo(6) }),
    filed("wait", "rejected", { ...E, federalResult: "rejected" }),
    filed("waitp", "rejected", { ...E, federalResult: "rejected", stateMethod: "paper" }),
    filed("nonote", "rejected", { ...E, federalResult: "rejected", stateResult: "accepted" }),
  ]);
  const fix = kindRow(html, "fix", "rejected");
  assert.match(fix, /Rejected: contact the client to fix and sign again\./);
  assert.match(fix, /Fix &lt;b&gt;SSN&lt;\/b&gt;/);
  assert.doesNotMatch(fix, /First note|<b>SSN/);
  assert.match(fix, /data-action="open-return-to-signing" data-case-id="fix"[^>]*>[^]*? Return to signing…<\/button>/);
  assert.match(fix, /class="queue-waiting "/);
  assert.doesNotMatch(kindRow(html, "nonote", "rejected"), /Fix &lt;|<small/);
  const wait = kindRow(html, "wait", "rejected");
  assert.match(wait, /Waiting for Pennsylvania(&#39;|')s answer before the return can go back to signing\./);
  assert.doesNotMatch(wait, /Return to signing…/);
  const waitp = kindRow(html, "waitp", "rejected");
  assert.match(waitp, /Return to signing…/);
  assert.doesNotMatch(waitp, /mailed/i);
});

test("A returned case's Signing row reads for signing again", () => {
  const html = page([filed("back", "review_approved", { ...E, federalResult: "rejected", stateResult: "accepted" })]);
  assert.match(kindRow(html, "back", "signing"), /Waiting for the client to sign again\./);
});

test("a Follow-ups row and the Log contact drawer name E-filed by the filing method", () => {
  const record = filed("m", "efiled", { federalMethod: "efile", stateMethod: "paper", federalResult: null, stateResult: null });
  assert.match(kindRow(page([record]), "m", "result"), /<i><\/i>E-filed, PA on paper</);
  const drawer = logCallDrawerBody({ record, person: sam, ui: {}, caseId: "m" });
  assert.match(drawer, /<i><\/i>E-filed, PA on paper</);
});

test("the Follow-ups filter lists the two new kinds before Call the client", () => {
  const html = openPage("officeKind", [filed("e", "efiled", E)]);
  assert.deepEqual(choices(html, "officeKind"), [
    "all", "intake", "screening", "documents", "hold", "withdrawn", "signing", "efiling", "result", "rejected", "call", "help", "unclaimed",
  ]);
});

test("Waiting for documents row: the sentence, Put on hold…, amber at 3 days and red at 5", () => {
  const html = page([
    filed("d0", "awaiting_documents", { documentsOrigin: "screening", updatedAt: daysAgo(2) }),
    filed("d3", "awaiting_documents", { documentsOrigin: "screening", updatedAt: daysAgo(3) }),
    filed("d5", "awaiting_documents", { documentsOrigin: "preparation_ready", updatedAt: daysAgo(5) }),
  ]);
  const row = kindRow(html, "d3", "documents");
  assert.match(row, /Waiting for the client(&#39;|')s documents\./);
  assert.match(row, /data-action="open-put-on-hold" data-case-id="d3"[^>]*>[^]*? Put on hold…<\/button>/);
  assert.match(row, /class="queue-waiting aging"/);
  assert.match(kindRow(html, "d0", "documents"), /class="queue-waiting "/);
  assert.match(kindRow(html, "d5", "documents"), /class="queue-waiting late"/);
  assert.match(row, /<span class="kind-pill documents">[^]*Waiting for documents/);
});

test("Hold rows: the two sentences, Got in touch… and Close…, never coloured", () => {
  const html = page([
    filed("hd", "on_hold", { holdOrigin: "awaiting_documents", documentsOrigin: "screening", updatedAt: daysAgo(10) }),
    filed("hs", "on_hold", { holdOrigin: "review_approved", updatedAt: daysAgo(10) }),
  ]);
  const docs = kindRow(html, "hd", "hold");
  assert.match(docs, /Can(&#39;|')t reach the client about documents\./);
  assert.match(docs, /data-action="open-resume-from-hold" data-case-id="hd"[^>]*>[^]*? Got in touch…<\/button>/);
  assert.match(docs, /data-action="open-close-case" data-case-id="hd"[^>]*>[^]*? Close…<\/button>/);
  assert.match(docs, /class="queue-waiting "/);
  const signing = kindRow(html, "hs", "hold");
  assert.match(signing, /Can(&#39;|')t reach the client to sign\./);
  assert.match(signing, /class="queue-waiting "/);
  // A held signing case has no Signing row.
  assert.doesNotMatch(html, /data-kind="signing"/);
});

test("Withdrawn row: names the volunteer, escaped, from an open withdrawal notice; never coloured", () => {
  const closed = (id, over) =>
    filed(id, "closed", { closingReason: "withdrawn", preparerId: "p-alex", preparerName: "Alex Rivera", updatedAt: daysAgo(9), ...over });
  // A list row carries the count; an opened case carries the follow-ups.
  const html = page([
    closed("w1", { openFollowups: 1, openWithdrawalNotices: 1 }),
    closed("w2", { followups: [{ id: "f1", status: "open", purpose: "withdrawal_notice" }] }),
    closed("w3", { openFollowups: 0, openWithdrawalNotices: 0 }),
    closed("w4", { openFollowups: 1, openWithdrawalNotices: 1, preparerName: "<b>Alex</b>" }),
  ]);
  for (const id of ["w1", "w2"]) {
    const row = kindRow(html, id, "withdrawn");
    assert.match(row, /The client withdrew; tell Alex Rivera to stop work\./);
    assert.match(row, /data-action="open-log-call" data-case-id="[a-z0-9]+"[^>]*>[^]*? Resolve<\/button>/);
    assert.match(row, /class="queue-waiting "/);
  }
  assert.match(kindRow(html, "w4", "withdrawn"), /tell &lt;b&gt;Alex&lt;\/b&gt; to stop work/);
  // Withdrawn at Review in progress: the reviewer is set, and is the one told.
  const review = page([
    closed("w5", { openFollowups: 1, openWithdrawalNotices: 1, reviewerId: "p-morgan", reviewerName: "Morgan Lee" }),
  ]);
  assert.match(kindRow(review, "w5", "withdrawn"), /tell Morgan Lee to stop work/);
  assert.doesNotMatch(kindRow(review, "w5", "withdrawn"), /Alex Rivera/);
  // The notice is the office's own job: it is not also a "Call the client" task, and a
  // closed case without one has no row.
  assert.doesNotMatch(html, /data-kind="call"/);
  assert.doesNotMatch(html, /data-case-id="w3"/);
});

test("Withdrawn row: an admin's withdrawn close before filing reads the TaxSlayer sentence", () => {
  const TRANSMIT = "The client withdrew; make sure the return is not transmitted in TaxSlayer.";
  const STOP = "The client withdrew the application: tell the volunteer to stop work.";
  const closed = (id, over) =>
    filed(id, "closed", { closingReason: "withdrawn", preparerId: "p-alex", preparerName: "Alex Rivera", updatedAt: daysAgo(9), ...over });
  const html = page([
    // A list row carries the first open notice's text; an opened case carries the follow-ups.
    closed("t1", { openFollowups: 1, openWithdrawalNotices: 1, withdrawalNoticeReason: TRANSMIT }),
    closed("t2", { followups: [{ id: "f1", status: "open", purpose: "withdrawal_notice", reason: TRANSMIT }] }),
    closed("t3", { preparerName: null, preparerId: null, openFollowups: 1, openWithdrawalNotices: 1, withdrawalNoticeReason: TRANSMIT }),
    closed("s1", { openFollowups: 1, openWithdrawalNotices: 1, withdrawalNoticeReason: STOP }),
    closed("s2", { followups: [{ id: "f2", status: "open", purpose: "withdrawal_notice", reason: STOP }] }),
  ]);
  for (const id of ["t1", "t2", "t3"]) {
    const row = kindRow(html, id, "withdrawn");
    assert.match(row, /The client withdrew; make sure the return is not transmitted in TaxSlayer\./);
    assert.doesNotMatch(row, /to stop work/);
  }
  for (const id of ["s1", "s2"])
    assert.match(kindRow(html, id, "withdrawn"), /The client withdrew; tell Alex Rivera to stop work\./);
  // A signing hold closed for another reason stores its own sentence, shown as stored.
  const BEFORE = "The case was closed before filing; make sure the return is not transmitted in TaxSlayer.";
  const other = page([
    closed("b1", { closingReason: "dismissed", openFollowups: 1, openWithdrawalNotices: 1, withdrawalNoticeReason: BEFORE }),
    closed("b2", { closingReason: "dismissed", followups: [{ id: "f3", status: "open", purpose: "withdrawal_notice", reason: BEFORE }] }),
  ]);
  for (const id of ["b1", "b2"]) {
    const row = kindRow(other, id, "withdrawn");
    assert.match(row, /The case was closed before filing; make sure the return is not transmitted in TaxSlayer\./);
    assert.doesNotMatch(row, /The client withdrew/);
  }
});

test("a case on hold with a call task keeps its Call the client row beside the Hold row", () => {
  const html = page([filed("h", "on_hold", { holdOrigin: "awaiting_documents", openFollowups: 1 })]);
  assert.match(kindRow(html, "h", "hold"), /Can(&#39;|')t reach/);
  assert.match(kindRow(html, "h", "call"), /1 open task/);
});

// ---------------------------------------------------------------------------
// The season-end dialog (change adjust-filing-to-pcdc, Close unsigned cases)
// ---------------------------------------------------------------------------
const waitingCase = (id, stage, updatedAt, over = {}) => ({
  id,
  reference: `VT-${id}`,
  stage,
  revision: 4,
  answers: { tp_first_name: "Mei", tp_last_name: `Client ${id}` },
  updatedAt,
  ...over,
});

test("unsignedCases picks Ready to exit and Hold from Ready to exit, oldest first", () => {
  const picked = unsignedCases([
    waitingCase("new", "review_approved", daysAgo(2)),
    waitingCase("other", "on_hold", daysAgo(30), { holdOrigin: "awaiting_documents" }),
    waitingCase("hold", "on_hold", daysAgo(9), { holdOrigin: "review_approved" }),
    waitingCase("old", "review_approved", daysAgo(20)),
    waitingCase("done", "closed", daysAgo(40)),
  ]);
  assert.deepEqual(picked.map((r) => r.id), ["old", "hold", "new"]);
});

test("Close unsigned cases shows for an admin, with Signing chosen and a case waiting for a signature", () => {
  const signing = { officeKind: "signing" };
  const some = [waitingCase("a", "review_approved", daysAgo(3))];
  assert.match(page(some, [], sam, signing), /data-action="open-close-unsigned"[^>]*>Close unsigned cases…</);
  // A Hold that came from Ready to exit is waiting for a signature too.
  const held = [waitingCase("h", "on_hold", daysAgo(3), { holdOrigin: "review_approved" })];
  assert.match(page(held, [], sam, signing), /open-close-unsigned/);
  assert.doesNotMatch(page(some, [], sam, { officeKind: "all" }), /open-close-unsigned/);
  assert.doesNotMatch(page([], [], sam, signing), /open-close-unsigned|No case is waiting for a signature/);
  assert.doesNotMatch(page(some, [], ALEX, signing), /open-close-unsigned|Close unsigned cases/);
});

test("each filter menu counts its choices under the other filter", () => {
  const cases = [
    kase({ id: "a" }),
    kase({ id: "b", answers: { language: "Mandarin" } }),
    kase({ id: "c", stage: "screening", answers: { language: "Mandarin" } }),
  ];
  const kinds = openPage("officeKind", cases, [], sam, { language: "Mandarin", officeKind: "screening" });
  assert.deepEqual(["all", "intake", "screening", "hold"].map((kind) => countOf(kinds, "officeKind", kind)), [2, 1, 1, 0]);
  const languages = openPage("language", cases, [], sam, { officeKind: "screening" });
  assert.deepEqual(["all", "Cantonese", "Mandarin"].map((value) => countOf(languages, "language", value)), [1, 0, 1]);
  assert.match(choice(languages, "language", "Cantonese"), /class="menu-item is-zero"/);
});

test("closeUnsignedDialogBody lists each case ticked, with the heading and the box", () => {
  const cases = [
    waitingCase("a", "review_approved", daysAgo(6)),
    waitingCase("b", "on_hold", daysAgo(4), { holdOrigin: "review_approved" }),
    waitingCase("c", "review_approved", daysAgo(1)),
  ];
  const html = closeUnsignedDialogBody({ cases, now: NOW });
  assert.match(html, /Close 3 cases that are waiting for a signature, as Dismissed\?/);
  for (const id of ["a", "b", "c"])
    assert.match(html, new RegExp(`id="close-unsigned-${id}"[^>]*checked`));
  assert.match(html, /VT-a/);
  assert.match(html, /Mei Client a/);
  assert.match(html, /Ready to exit/);
  assert.match(html, /Hold/);
  assert.match(html, /6 days/);
  assert.match(html, /id="field-close-unsigned-confirmed"/);
  assert.match(
    html,
    /These clients didn(&#39;|')t come back to sign\. None of these returns will be transmitted in TaxSlayer\./,
  );
  assert.match(html, /id="close-unsigned-submit"[^>]*disabled/);
  const one = closeUnsignedDialogBody({ cases, now: NOW, unticked: ["b"] });
  assert.match(one, /Close 2 of 3 cases that are waiting for a signature, as Dismissed\?/);
  assert.doesNotMatch(one, /id="close-unsigned-b"[^>]*checked/);
});

test("closeUnsignedDialogBody words the wait as 1 day, N days, 0 days or a dash", () => {
  const cases = [
    waitingCase("a", "review_approved", daysAgo(1)),
    waitingCase("b", "review_approved", daysAgo(0)),
    waitingCase("c", "review_approved", daysAgo(3)),
    waitingCase("d", "review_approved", undefined),
  ];
  const html = closeUnsignedDialogBody({ cases, now: NOW });
  assert.match(html, /<td>1 day<\/td>/);
  assert.match(html, /<td>0 days<\/td>/);
  assert.match(html, /<td>3 days<\/td>/);
  assert.doesNotMatch(html, /1 days|null/);
  assert.match(html, /<td>—<\/td>/);
});

test("closeUnsignedDialogBody has no count heading when no case is waiting", () => {
  const html = closeUnsignedDialogBody({ cases: [waitingCase("x", "received", daysAgo(2))], now: NOW });
  assert.doesNotMatch(html, /close-unsigned-heading|Close 0 cases/);
  assert.match(html, /No case is waiting for a signature\./);
});

test("closeUnsignedListKey changes with the listed cases and their revisions", () => {
  const a = waitingCase("a", "review_approved", daysAgo(2));
  const b = waitingCase("b", "review_approved", daysAgo(1));
  const key = closeUnsignedListKey([a, b]);
  assert.notEqual(closeUnsignedListKey([a]), key);
  assert.notEqual(closeUnsignedListKey([a, { ...b, revision: 5 }]), key);
  assert.notEqual(closeUnsignedListKey([a, b, waitingCase("c", "review_approved", daysAgo(3))]), key);
  assert.equal(closeUnsignedListKey([b, a, waitingCase("z", "received", daysAgo(1))]), key);
});

// ---- Invite a client (change add-account-invitations) ---------------------

const INVITATIONS = [
  { email: "newer@example.org", status: "invited", invitedAt: "2026-11-10T10:00:00Z", activatedAt: null, accountRevision: 1 },
  { email: "older@example.org", status: "active", invitedAt: "2026-11-01T10:00:00Z", activatedAt: "2026-11-02T10:00:00Z", accountRevision: 2 },
];
const followupsWith = (person, ui = {}) =>
  renderFollowups([], [], { person, now: NOW, list: "ready", invitations: INVITATIONS, ...ui });

test("invite panel has an email field and Invite button", () => {
  const html = followupsWith(sam);
  assert.match(html, /Invite a client/);
  assert.match(html, /<form id="invite-client-form"/);
  assert.match(html, /<input[^>]*name="email"[^>]*type="email"/);
  assert.match(html, /<button type="submit"[^>]*>[^<]*Invite<\/button>/);
});

test("lists clients newest first with status and Resend only while Invited", () => {
  const html = followupsWith(sam);
  assert.ok(html.indexOf("newer@example.org") < html.indexOf("older@example.org"));
  assert.match(html, /newer@example\.org[\s\S]*Invited/);
  assert.match(html, /older@example\.org[\s\S]*Active/);
  const resends = html.match(/data-action="client-resend"[^>]*>/g) ?? [];
  assert.equal(resends.length, 1);
  assert.match(resends[0], /data-email="newer@example\.org"/);
});

test("an invitation never used gets Cancel next to Resend, with its email and revision", () => {
  const html = followupsWith(sam);
  const cancels = html.match(/<button[^>]*data-action="client-cancel"[^>]*>[^<]*</g) ?? [];
  assert.equal(cancels.length, 1, "the active row has none");
  assert.match(cancels[0], /data-email="newer@example\.org"/);
  assert.match(cancels[0], /data-revision="1"/);
  assert.match(cancels[0], />Cancel</);
  assert.ok(html.indexOf('data-action="client-resend"') < html.indexOf('data-action="client-cancel"'), "after Resend");
  // Invited again after it was used: Resend only.
  const used = followupsWith(sam, {
    invitations: [{ ...INVITATIONS[0], activatedAt: "2026-11-02T10:00:00Z", accountRevision: 4 }],
  });
  assert.doesNotMatch(used, /client-cancel/);
  assert.match(used, /client-resend/);
});

test("empty list says No clients invited yet", () => {
  assert.match(followupsWith(sam, { invitations: [] }), /No clients invited yet/);
});

test("the panel shows the typed email and the last result", () => {
  const html = followupsWith(sam, { inviteEmail: "kept@example.org", inviteNotice: { kind: "error", text: "That email belongs to a volunteer. Use another email." } });
  assert.match(html, /value="kept@example\.org"/);
  assert.match(html, /role="alert"[\s\S]*That email belongs to a volunteer/);
});

test("the panel is not rendered for a non-admin office state", () => {
  const helper = { id: "p-h", name: "Hal", capabilities: ["followup"] };
  assert.doesNotMatch(followupsWith(helper), /Invite a client|invite-client-form/);
  assert.doesNotMatch(followupsWith(null), /Invite a client/);
});

// ---------------------------------------------------------------------------
// A form whose capability is gone keeps its text and drops its submit (#190)
// ---------------------------------------------------------------------------

test("a locked Log contact drawer drops both submits and says why", () => {
  const html = logCallDrawerBody({ record: called([task()]), person: sam, ui: { now: NOW, locked: true }, caseId: "c1" });
  assert.doesNotMatch(html, /RECORD_CONTACT|RESOLVE_FOLLOWUP/);
  assert.doesNotMatch(html, /type="submit"/);
  assert.match(html, /Your roles changed, so you can&#39;t send this any more\./);
  assert.match(html, /<h4>Resolve this task<\/h4>/);
});

test("a locked Resolve help drawer drops its submit and says why", () => {
  const item = { id: "h1", title: "Help with a form", status: "assigned", assigneeId: "p-sam", language: "english", contactPreference: "phone" };
  const html = resolveHelpDrawerBody({ item, person: sam, ui: { locked: true } });
  assert.doesNotMatch(html, /data-assistance-action="RESOLVE"/);
  assert.match(html, /Your roles changed, so you can&#39;t send this any more\./);
  assert.match(html, /What you helped with/);
});

test("a locked Log contact form on a task resolved elsewhere says the true reason, not the roles line", () => {
  const nobody = { id: "p-sam", name: "Sam", capabilities: [] };
  const html = followupForms(called([]), task({ status: "resolved" }), nobody, { now: NOW, locked: true });
  assert.match(html, /This task is already resolved\./);
  assert.doesNotMatch(html, /Your roles changed/);
  assert.doesNotMatch(html, /<h4>Resolve this task<\/h4>/);
});

test("a locked Resolve help drawer on a request held by someone else says the true reason", () => {
  const nobody = { id: "p-sam", name: "Sam", capabilities: [] };
  const item = { id: "h1", title: "Help with a form", status: "assigned", assigneeId: "p-lee", language: "english", contactPreference: "phone" };
  const html = resolveHelpDrawerBody({ item, person: nobody, ui: { locked: true } });
  assert.match(html, /Only the helper holding this request resolves it\./);
  assert.doesNotMatch(html, /Your roles changed/);
});

test("a locked drawer where only the capability blocks keeps the form and the roles line", () => {
  const nobody = { id: "p-sam", name: "Sam", capabilities: [] };
  const log = logCallDrawerBody({ record: called([task()]), person: nobody, ui: { now: NOW, locked: true }, caseId: "c1" });
  assert.match(log, /Your roles changed/);
  assert.match(log, /<h4>Resolve this task<\/h4>/);
  const item = { id: "h1", title: "Help with a form", status: "assigned", assigneeId: "p-sam", language: "english", contactPreference: "phone" };
  const help = resolveHelpDrawerBody({ item, person: nobody, ui: { locked: true } });
  assert.match(help, /Your roles changed/);
  assert.match(help, /What you helped with/);
});

test("a locked Add a case page keeps the typed answers and Cancel, and drops both writes", () => {
  const html = renderAddCaseV2({
    person: sam,
    locked: true,
    draftAnswers: { tp_first_name: "Lena" },
    openAddSubsteps: ["about.you"],
    people: [sam],
  });
  assert.doesNotMatch(html, /save-office-draft|send-office-draft/);
  assert.match(html, /id="add-case-cancel"/);
  assert.match(html, /value="Lena"/);
  assert.match(html, /Your roles changed, so you can&#39;t send this any more\./);
});

// ---------------------------------------------------------------------------
// An Intaker's Follow-ups (change add-workspace-switch, design D8)
// ---------------------------------------------------------------------------

const INTAKER = { id: "p1", name: "Ines", capabilities: ["receive_documents", "assist"] };
const helpItem = (id, status, assigneeId = null) => ({ id, status, assigneeId, title: "Help", createdAt: daysAgo(1) });
const waiting = (id, ownerUserId, openRequests = 1) =>
  kase({ id, stage: "awaiting_documents", ownerUserId, openRequests });
const rowIds = (html) =>
  html
    .split('<tr class="queue-row"')
    .slice(1)
    .map((row) => row.slice(0, row.indexOf("</tr>")).match(/data-(?:case|item)-id="([^"]+)"/)?.[1]);

test("an Intaker sees open help and their own", () => {
  const html = page([], [helpItem("h1", "open"), helpItem("h2", "assigned", "p1"), helpItem("h3", "assigned", "p2")], INTAKER);
  assert.deepEqual(rowIds(html).sort(), ["h1", "h2"]);
});

test("an Intaker sees office-owned document waits only", () => {
  const html = page([waiting("w1", null), waiting("w2", "u9"), waiting("w3", null, 0)], [], INTAKER);
  assert.deepEqual(rowIds(html), ["w1"]);
});

test("an Intaker without assist sees no help rows, and without receive_documents no document rows", () => {
  const cases = [waiting("w1", null)];
  const help = [helpItem("h1", "open")];
  const docsOnly = page(cases, help, { ...INTAKER, capabilities: ["receive_documents"] });
  assert.deepEqual(rowIds(docsOnly), ["w1"]);
  const helpOnly = page(cases, help, { ...INTAKER, capabilities: ["assist"] });
  assert.deepEqual(rowIds(helpOnly), ["h1"]);
});

test("an Intaker's task-type menu is help and documents only", () => {
  const html = openPage("officeKind", [], [], INTAKER);
  assert.deepEqual(choices(html, "officeKind"), ["all", ...intakerKinds(INTAKER)]);
  assert.deepEqual(intakerKinds(INTAKER), ["documents", "help"]);
  // With one type there is nothing to choose between, unless it is on.
  const docsOnly = { ...INTAKER, capabilities: ["receive_documents"] };
  assert.doesNotMatch(page([], [], docsOnly), /menu-filter-officeKind/);
  const on = openPage("officeKind", [], [], docsOnly, { officeKind: "documents" });
  assert.deepEqual(choices(on, "officeKind"), ["all", "documents"]);
});

test("a stale officeKind reads as all", () => {
  const html = page([waiting("w1", null)], [helpItem("h1", "open")], INTAKER, { officeKind: "signing" });
  assert.deepEqual(rowIds(html).sort(), ["h1", "w1"]);
  assert.doesNotMatch(html, /Nothing here matches/);
});

test("an Intaker's empty queue says what fills it", () => {
  const html = page([kase({ id: "r" }), kase({ id: "s", stage: "screening" })], [], INTAKER);
  assert.match(html, /Nothing waiting for you\. Help requests and documents to receive show here\./);
  assert.match(html, /class="empty[^"]*"[^]*?Nothing waiting for you/);
  assert.doesNotMatch(html, /Nothing is waiting on the office right now/);
  const narrowed = page([], [], INTAKER, { officeKind: "help" });
  assert.match(narrowed, /Nothing here matches these filters\./);
  assert.match(narrowed, /Show every task/);
});

test("no season-end close for an Intaker", () => {
  const html = page([kase({ id: "g", stage: "review_approved" })], [], INTAKER);
  assert.doesNotMatch(html, /Close unsigned cases/);
});

test("the admin queue is unchanged", () => {
  const cases = [kase({ id: "a" }), waiting("w2", "u9"), kase({ id: "g", stage: "review_approved" })];
  const html = page(cases, [helpItem("h3", "open")], sam);
  assert.deepEqual(rowIds(html).sort(), ["a", "g", "h3", "w2"]);
  assert.match(page([], [helpItem("h4", "assigned", "p2")], sam), /Help request/);
  assert.match(page(cases, [], sam, { officeKind: "signing" }), /Close unsigned cases/);
  assert.match(html, /Nothing is waiting on the office right now|data-kind="intake"/);
});

test("an Intaker's documents row opens the case, and the admin keeps Put on hold", () => {
  const cases = [waiting("w1", null)];
  const intaker = rowOf(page(cases, [], INTAKER), "w1");
  assert.match(intaker, /data-action="open-case" data-case-id="w1">[^]*? Open<\/button>/);
  assert.doesNotMatch(intaker, /Needs office administrator access\./);
  assert.match(rowOf(page(cases, [], sam), "w1"), /Put on hold…/);
});

test("issue 147: a queue row names its cells, so a phone can show it as a card", () => {
  const html = page([{ id: "P", reference: "VT-P", stage: "screening", ownerUserId: "u", updatedAt: "2026-10-18T10:00:00Z" }]);
  const row = html.split('<tr class="queue-row"')[1] ?? "";
  for (const cls of ["queue-kind", "queue-needed", "queue-waiting", "queue-action"]) assert.match(row, new RegExp(`<td class="${cls}[" ]`));
  assert.match(row, /<th scope="row" class="queue-client">/);
  assert.match(row, /<td class="queue-language" data-label="Language">/);
  assert.match(row, /<td class="queue-contact" data-label="Contact preference">/);
});

test("issue 147: Follow-ups' filters are two closed menus above the rows, on a phone too", () => {
  const cases = [kase({ id: "p" }), kase({ id: "q", answers: { language: "English" } })];
  const shut = page(cases);
  assert.match(shut, /id="menu-filter-officeKind"[^>]*aria-expanded="false"[^>]*aria-label="Type of work: All work"/);
  assert.match(shut, /id="menu-filter-language"[^>]*aria-expanded="false"[^>]*aria-label="Language: Any language"/);
  assert.doesNotMatch(shut, /role="menu"|toggle-queue-filters|queue-filters/);

  const chosen = page(cases, [], sam, { officeKind: "intake", language: "English" });
  assert.match(chosen, /aria-label="Type of work: Intake checks"/);
  assert.match(chosen, /aria-label="Language: English"/);
  assert.match(chosen, /id="clear-filters"/);
});

// A choice the tax year doesn't offer counts as unanswered (add-13614c-rev-10-2026,
// design D2): a closed part's line never prints its raw value.
test("a closed part's line leaves out a choice the tax year doesn't offer (#42)", () => {
  const answers = { ...V2_SAMPLE(), refund_method: "check", payment_method: "installment" };
  const line = (year) =>
    withTaxYear(year, () => /<p class="add-sub-summary">([^<]*)<\/p>/.exec(subOf(addV2({ draftAnswers: answers, openAddSubsteps: [] }), "refund.payment"))?.[1]);
  assert.equal(line(2026), "Nothing entered yet");
  const old = line(2025);
  assert.notEqual(old, "Nothing entered yet");
  assert.doesNotMatch(old, /\b(check|installment)\b/);
});
