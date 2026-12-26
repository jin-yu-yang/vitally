import test from "node:test";
import assert from "node:assert/strict";
import { createController, VOLUNTEER_CONFLICT_MESSAGE } from "../src/controller.mjs";
import { SHADED_EDITOR, SHADED_UPLOAD } from "../src/contracts.mjs";
import { POOL_FILTER_KEYS } from "../src/pool-views.mjs";
import { saveStatus } from "../src/client-views.mjs";
import { closeUnsignedDialogBody, closeUnsignedListKey } from "../src/office-views.mjs";
import { connectionNotice, dialog, showsNoAccess, staffScreen } from "../src/views.mjs";
import { staffEligibility } from "../src/staff-views.mjs";
import { CONTACT_FIELDS, activeTaxYear, findQuestion, isMemberId, spouseShown, useTaxYear } from "../src/intake-catalogue.mjs";
import { createAppError } from "../src/errors.mjs";
import { newMemberId, renderQuestion, reviewAlerts, valuesFromControls, withholdInvalid } from "../src/intake-form.mjs";
import { fictionalAnswers, fillBlankAnswers, makeSampleAnswers } from "../src/sample-data.mjs";
import { cardsFor } from "../src/document-cards.mjs";
import { emptyUpdateForm } from "../src/posted-updates.mjs";
import { CONSENT_14446 } from "./support/consent-14446.mjs";

// Doubles, not mocks: every test asserts the envelopes that reach the store and
// the state the controller ends in, never "this function was called".

function fakeSession(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem: (key) => (data.has(key) ? data.get(key) : null),
    setItem: (key, value) => {
      data.set(key, String(value));
    },
    removeItem: (key) => {
      data.delete(key);
    },
    keys: () => [...data.keys()],
    raw: (key) => (data.has(key) ? data.get(key) : null),
  };
}

function fakeEvents() {
  const handlers = new Map();
  return {
    addEventListener(type, handler) {
      if (!handlers.has(type)) handlers.set(type, new Set());
      handlers.get(type).add(handler);
    },
    removeEventListener(type, handler) {
      handlers.get(type)?.delete(handler);
    },
    count: (type) => handlers.get(type)?.size ?? 0,
    async emit(type) {
      for (const handler of [...(handlers.get(type) ?? [])]) await handler();
    },
  };
}

// A store double that records every read and every action envelope.
function fakeStore({
  principal = { userId: "user-1", workspaceId: "w1", access: "applicant" },
  cases = [],
  people = [],
  assistance = [],
  workspace = {
    id: "w1",
    defaultFollowupPersonId: "person-sam",
    defaultIntakeVersion: 2,
  },
  clearance,
  // Posted updates (change add-posted-updates): the staff feed and the admin
  // table. `feed` items are read state per this one caller.
  feed = [],
  postedUpdates = [],
} = {}) {
  const records = new Map(cases.map((entry) => [entry.id, entry]));
  // A staff principal is cleared by default, for what their roster entry
  // says they may do; `clearance` (or the principal's own) says otherwise.
  // `store.nextClearance` is what the next re-check answers: a value, an
  // Error to reject with, or a function returning either (or a promise).
  const ownClearance = () => {
    const own = people.find((person) => person?.id === principal?.personId);
    const capabilities = [...(own?.capabilities ?? [])];
    return { cleared: true, missing: [], capabilities, isAdmin: capabilities.includes("admin"), siteCoordinatorName: null };
  };
  const firstClearance = () => clearance ?? principal?.clearance ?? ownClearance();
  const items = new Map(assistance.map((entry) => [entry.id, entry]));
  const store = {
    workspace,
    calls: [],
    writes: [],
    subscriptions: 0,
    released: 0,
    handlers: null,
    failNext: null,
    records,
    async getPrincipal() {
      store.calls.push("getPrincipal");
      if (principal instanceof Error) throw principal;
      if (principal?.access === "staff") return { ...principal, clearance: firstClearance() };
      return principal;
    },
    nextClearance: undefined,
    async getClearance() {
      store.calls.push("getClearance");
      const next = store.nextClearance === undefined ? firstClearance() : store.nextClearance;
      const answer = typeof next === "function" ? await next() : next;
      if (answer instanceof Error) throw answer;
      return answer;
    },
    // The sidebar's uploads count (change add-clearance-uploads, D8).
    uploadsCount: 0,
    failCount: false,
    async countUploadsToReview() {
      store.calls.push("countUploadsToReview");
      if (store.failCount) throw Object.assign(new Error("offline"), { code: "OFFLINE" });
      return store.uploadsCount;
    },
    async listPeople() {
      store.calls.push("listPeople");
      return people;
    },
    // The Workload's hours: the checked-in minutes of the week, from the server.
    hourRows: [],
    hourReads: 0,
    async hoursThisWeek() {
      store.calls.push("hoursThisWeek");
      store.hourReads += 1;
      return { weekStart: "2026-11-09", weekEnd: "2026-11-15", hours: store.hourRows.map((row) => ({ ...row })) };
    },
    async listCases() {
      store.calls.push("listCases");
      return [...records.values()];
    },
    labels: [],
    // Label saves keep a receipt per action id, as vitally_save_label does: a
    // repeat answers from it. `loseNextLabelReply` lands a save and then
    // fails it with OFFLINE, as a reply lost on the way back would.
    labelReceipts: new Map(),
    loseNextLabelReply: false,
    async listLabels() {
      store.calls.push("listLabels");
      return store.labels.map((label) => ({ ...label }));
    },
    async saveLabel(request) {
      store.calls.push("saveLabel");
      store.writes.push(request);
      const failure = store.failNext;
      if (failure) {
        store.failNext = null;
        throw failure;
      }
      if (store.labelReceipts.has(request.actionId)) return { ...store.labelReceipts.get(request.actionId) };
      const current = request.labelId ? store.labels.find((label) => label.id === request.labelId) : null;
      if (current && Number(current.revision) !== request.expectedRevision)
        throw Object.assign(new Error("stale"), { code: "CONFLICT" });
      const id = request.labelId ?? `label-${store.labels.length + 1}`;
      const next = { id, ...request.label, revision: (request.expectedRevision ?? 0) + 1 };
      store.labels = [...store.labels.filter((label) => label.id !== id), next];
      const receipt = { actionId: request.actionId, labelId: id, revision: next.revision };
      store.labelReceipts.set(request.actionId, receipt);
      if (store.loseNextLabelReply) {
        store.loseNextLabelReply = false;
        throw Object.assign(new Error("offline"), { code: "OFFLINE" });
      }
      return { ...receipt };
    },
    async setCaseLabel(request) {
      store.calls.push("setCaseLabel");
      store.writes.push(request);
      const failure = store.failNext;
      if (failure) {
        store.failNext = null;
        throw failure;
      }
      return { ...request };
    },
    async getCase(id) {
      store.calls.push(`getCase:${id}`);
      const found = records.get(id);
      if (!found) throw Object.assign(new Error("gone"), { code: "NOT_FOUND" });
      return found;
    },
    async createCase(request) {
      store.calls.push("createCase");
      store.writes.push(request);
      const failure = store.failNext;
      if (failure) {
        store.failNext = null;
        throw failure;
      }
      const seen = [...records.values()].find(
        (entry) => entry.createdBy === request.actionId,
      );
      if (seen)
        return {
          actionId: request.actionId,
          caseId: seen.id,
          reference: seen.reference,
          revision: seen.revision,
        };
      const id = `case-${records.size + 1}`;
      records.set(id, {
        id,
        reference: `VT-NEW${records.size + 1}-AAAA`,
        stage: "draft",
        revision: 1,
        answers: {},
        createdBy: request.actionId,
      });
      return {
        actionId: request.actionId,
        caseId: id,
        reference: records.get(id).reference,
        revision: 1,
      };
    },
    async act(action) {
      store.calls.push(`act:${action.type}`);
      store.writes.push(action);
      const failure = store.failNext;
      if (failure) {
        store.failNext = null;
        throw failure;
      }
      const record = records.get(action.caseId);
      const next = {
        ...record,
        revision: record.revision + 1,
        answers:
          action.type === "SAVE_ANSWERS"
            ? { ...action.payload.answers }
            : record.answers,
        stage: action.type === "START_SCREENING" ? "screening" : record.stage,
      };
      records.set(action.caseId, next);
      return {
        actionId: action.actionId,
        caseId: action.caseId,
        reference: next.reference,
        revision: next.revision,
      };
    },
    items,
    async listAssistance() {
      store.calls.push("listAssistance");
      return [...items.values()];
    },
    async actAssistance(request) {
      store.calls.push(`actAssistance:${request.type}`);
      store.writes.push(request);
      const failure = store.failNext;
      if (failure) {
        store.failNext = null;
        throw failure;
      }
      const current = items.get(request.itemId);
      items.set(request.itemId, {
        ...current,
        revision: current.revision + 1,
        status: request.type === "CLAIM" ? "assigned" : "resolved",
        assigneeId:
          request.type === "CLAIM" ? "person-sam" : current.assigneeId,
        resolutionNote: request.note ?? current.resolutionNote,
      });
    },
    async logContact(request) {
      store.calls.push("logContact");
      store.writes.push(request);
      const failure = store.failNext;
      if (failure) {
        store.failNext = null;
        throw failure;
      }
      const record = records.get(request.caseId);
      const contacts = record.contacts ?? [];
      records.set(request.caseId, {
        ...record,
        contacts: [
          ...contacts,
          { id: `contact-${contacts.length + 1}`, revision: 1, ...request.entry },
        ],
      });
      return { actionId: request.actionId, caseId: request.caseId, revision: 1 };
    },
    async editContact(request) {
      store.calls.push("editContact");
      store.writes.push(request);
      const failure = store.failNext;
      if (failure) {
        store.failNext = null;
        throw failure;
      }
      for (const [id, record] of records) {
        const contacts = record.contacts ?? [];
        if (!contacts.some((entry) => entry.id === request.contactId)) continue;
        records.set(id, {
          ...record,
          contacts: contacts.map((entry) =>
            entry.id === request.contactId
              ? { ...entry, ...request.entry, revision: entry.revision + 1 }
              : entry,
          ),
        });
      }
      return { actionId: request.actionId, contactId: request.contactId, revision: 2 };
    },
    async getWorkspace() {
      store.calls.push("getWorkspace");
      return { ...store.workspace };
    },
    // Posted updates. `failFeed`, `failMark`, `failPosted`, `failSaveUpdate`
    // and `failUpdateAction` make the next such call reject. The feed's
    // badge is counted the way the database counts it.
    feed: feed.map((item) => ({ ...item })),
    postedUpdates: postedUpdates.map((entry) => ({ ...entry })),
    marks: [],
    updateRequests: [],
    failFeed: null,
    failMark: null,
    failPosted: null,
    failSaveUpdate: null,
    failUpdateAction: null,
    async getUpdates() {
      store.calls.push("getUpdates");
      if (store.failFeed) {
        const error = store.failFeed;
        store.failFeed = null;
        throw error;
      }
      const items = store.feed.map((item) => ({ ...item }));
      const unread = items.filter((item) => item.readAt == null || (item.askConfirm && item.confirmedAt == null)).length;
      return { items, unread };
    },
    async markUpdates(request) {
      store.calls.push("markUpdates");
      store.marks.push({ ids: [...request.ids], confirm: request.confirm });
      if (store.failMark) {
        const error = store.failMark;
        store.failMark = null;
        throw error;
      }
      let marked = 0;
      for (const item of store.feed)
        if (request.ids.includes(item.id)) {
          marked += 1;
          item.readAt = item.readAt ?? "2026-11-12T15:00:00Z";
          if (request.confirm && item.askConfirm) item.confirmedAt = item.confirmedAt ?? "2026-11-12T15:00:00Z";
        }
      return { marked };
    },
    async listPostedUpdates() {
      store.calls.push("listPostedUpdates");
      if (store.failPosted) {
        const error = store.failPosted;
        store.failPosted = null;
        throw error;
      }
      return store.postedUpdates.map((entry) => ({ ...entry }));
    },
    async saveUpdate(request) {
      store.calls.push("saveUpdate");
      store.updateRequests.push(request);
      if (store.failSaveUpdate) {
        const error = store.failSaveUpdate;
        store.failSaveUpdate = null;
        throw error;
      }
      return {
        actionId: request.actionId,
        updateId: request.updateId ?? "u-new",
        revision: (request.expectedRevision ?? 0) + 1,
        status: request.update.post ? "posted" : "draft",
      };
    },
    async updateAction(request) {
      store.calls.push("updateAction");
      store.updateRequests.push(request);
      if (store.failUpdateAction) {
        const error = store.failUpdateAction;
        store.failUpdateAction = null;
        throw error;
      }
      const status = { POST: "posted", UNPUBLISH: "unpublished", DELETE: "deleted" }[request.type];
      return { actionId: request.actionId, updateId: request.updateId, revision: request.expectedRevision + 1, status };
    },
    // The service state (change add-pause-service). Not paused by default;
    // `serviceState` is what the next read answers: a value or an Error.
    // An account with no membership is refused this read too.
    serviceState: principal instanceof Error ? principal : {
      paused: false,
      pausedAt: null,
      pausedByName: null,
      canResume: false,
      access: principal?.access === "staff" ? "staff" : "applicant",
    },
    async getServiceState() {
      store.calls.push("getServiceState");
      const answer = store.serviceState;
      if (answer instanceof Error) throw answer;
      return { ...answer };
    },
    async pauseService() {
      store.calls.push("pauseService");
      store.serviceState = {
        ...store.serviceState,
        paused: true,
        pausedAt: "2027-02-06T15:00:00Z",
        pausedByName: "Jordan Lee",
        canResume: true,
      };
      return { ...store.serviceState };
    },
    async resumeService() {
      store.calls.push("resumeService");
      store.serviceState = { ...store.serviceState, paused: false, pausedAt: null, pausedByName: null };
      return { ...store.serviceState };
    },
    subscribe(handlers) {
      store.subscriptions += 1;
      store.handlers = handlers;
      return () => {
        store.released += 1;
        store.handlers = null;
      };
    },
  };
  return store;
}

const idleAuth = () => ({
  getSession: async () => ({ user: { id: "user-1" } }),
  subscribe: () => () => {},
  signOut: async () => {},
  cooldownRemaining: () => 0,
});

function build(options = {}) {
  // `focus` records the argument of every render, because it decides whether
  // the rebuilt page takes the keyboard back to the top.
  const renders = { count: 0, focus: [] };
  const events = options.windowEvents ?? fakeEvents();
  const documents = options.documentEvents ?? Object.assign(fakeEvents(), { visibilityState: "visible" });
  const sessionStorage = options.sessionStorage ?? fakeSession();
  const controller = createController({
    store: options.store,
    auth: options.auth ?? idleAuth(),
    render: (focus = false) => {
      renders.count += 1;
      renders.focus.push(focus === true);
      options.onRender?.();
    },
    sessionStorage,
    windowEvents: events,
    documentEvents: documents,
    clock: options.clock,
    newActionId: options.newActionId,
    cooldownSeconds: options.cooldownSeconds,
    localStorage: options.localStorage,
    languages: options.languages,
    demoTools: options.demoTools,
    reload: options.reload,
    narrow: options.narrow,
  });
  return { controller, events, documents, sessionStorage, renders };
}

test("the controller carries the demo-tools switch it was given", () => {
  assert.equal(build({ demoTools: true }).controller.getState().demoTools, true);
  assert.equal(build().controller.getState().demoTools, false);
});

// ---------------------------------------------------------------------------
// The task brief's test, verbatim.
// ---------------------------------------------------------------------------
test("remote refresh preserves unsaved answers", async () => {
  let current = {
    id: "case-a",
    revision: 1,
    stage: "draft",
    answers: { tp_first_name: "Old" },
  };
  const writes = [];
  const store = {
    getPrincipal: async () => ({ userId: "a", access: "applicant" }),
    listCases: async () => [current],
    getCase: async () => current,
    act: async (action) => {
      writes.push(action);
      current = {
        ...current,
        revision: current.revision + 1,
        answers: action.payload.answers,
      };
      return {
        actionId: action.actionId,
        caseId: current.id,
        revision: current.revision,
      };
    },
    subscribe: () => () => {},
  };
  const controller = createController({
    store,
    auth: { getSession: async () => ({}), subscribe: () => () => {} },
    render: () => {},
    sessionStorage: { getItem: () => null, setItem: () => {} },
  });
  await controller.start();
  await controller.selectCase("case-a");
  controller.editAnswers({ tp_first_name: "Unsaved" });
  current = { ...current, revision: 2, answers: { tp_first_name: "Server edit" } };
  await controller.refresh();
  assert.equal(controller.getState().draftAnswers.tp_first_name, "Unsaved");
  assert.equal(controller.getState().savedCase.revision, 2);
  assert.equal(controller.getState().savedCase.answers.tp_first_name, "Server edit");
  assert.equal(controller.getState().editBaseRevision, 1);
  assert.deepEqual(controller.getState().conflict, {
    code: "REMOTE_CHANGED",
    baseRevision: 1,
    serverRevision: 2,
  });
  await assert.rejects(controller.saveAnswers(), (error) => error.code === "CONFLICT");
  assert.equal(writes.length, 0);
  await assert.rejects(
    controller.reconcileAnswers({
      answers: { tp_first_name: "Chosen" },
      expectedServerRevision: 1,
    }),
    (error) => error.code === "CONFLICT",
  );
  await controller.reconcileAnswers({
    answers: { tp_first_name: "Chosen" },
    expectedServerRevision: 2,
  });
  assert.equal(controller.getState().conflict, null);
  assert.equal(controller.getState().editBaseRevision, 2);
  await controller.saveAnswers();
  assert.equal(writes.length, 1);
  assert.equal(writes[0].type, "SAVE_ANSWERS");
  assert.equal(writes[0].expectedRevision, 2);
  assert.equal(writes[0].payload.answers.tp_first_name, "Chosen");
  controller.stop();
});

// The browser story's two-window conflict, with the re-reads a real window has
// in flight when the person presses "Keep my edits": Realtime publishes more
// than one row per action, so a re-read can answer after the choice — and one
// that left before the other window saved answers with the older revision.
test("re-reads that land after a reconcile never replace the chosen answers", async () => {
  let current = { id: "case-a", revision: 1, stage: "draft", answers: { addr_city: "Base" } };
  const held = [];
  let hold = false;
  const writes = [];
  const store = {
    getPrincipal: async () => ({ userId: "a", access: "applicant" }),
    listCases: async () => [current],
    getCase: async () => {
      const snapshot = current;
      if (!hold) return snapshot;
      return await new Promise((resolve) => held.push(() => resolve(snapshot)));
    },
    act: async (action) => {
      writes.push(action);
      return { actionId: action.actionId, caseId: current.id, revision: current.revision + 1 };
    },
    subscribe: () => () => {},
  };
  const controller = createController({
    store,
    auth: { getSession: async () => ({}), subscribe: () => () => {} },
    render: () => {},
    sessionStorage: { getItem: () => null, setItem: () => {} },
  });
  await controller.start();
  await controller.selectCase("case-a");
  controller.editAnswers({ addr_city: "Keepmine City" });

  // A re-read that leaves before the other window saves, and answers late.
  hold = true;
  const stale = controller.refresh();
  hold = false;
  current = { ...current, revision: 2, answers: { addr_city: "Otherwindow City" } };
  await controller.refresh();
  assert.equal(controller.getState().conflict?.serverRevision, 2);
  // One more that sees the other window's save and is still in flight.
  hold = true;
  const late = controller.refresh();
  hold = false;

  await controller.reconcileAnswers({
    answers: controller.getState().draftAnswers,
    expectedServerRevision: 2,
  });
  for (const release of held.splice(0)) release();
  await Promise.all([stale, late]);

  const state = controller.getState();
  assert.equal(state.draftAnswers.addr_city, "Keepmine City");
  assert.equal(state.conflict, null);
  assert.equal(state.dirty, true);
  assert.equal(state.editBaseRevision, 2);
  await controller.saveAnswers();
  assert.equal(writes.length, 1);
  assert.equal(writes[0].expectedRevision, 2);
  assert.equal(writes[0].payload.answers.addr_city, "Keepmine City");
  controller.stop();
});

// ---------------------------------------------------------------------------

test("start reads the principal before subscribing and makes no staff read as an applicant", async () => {
  const store = fakeStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "draft", revision: 1, answers: {} }],
  });
  const { controller, events } = build({ store });
  await controller.start();
  // The service state comes first (change add-pause-service), then identity.
  assert.deepEqual(store.calls.slice(0, 2), ["getServiceState", "getPrincipal"]);
  assert.ok(!store.calls.includes("listPeople"));
  assert.equal(store.subscriptions, 1);
  // The subscription is opened only after identity is known.
  assert.ok(store.calls.indexOf("getPrincipal") < store.calls.indexOf("listCases"));
  assert.equal(controller.getState().principal.userId, "user-1");
  assert.equal(controller.getState().cases.length, 1);
  assert.equal(events.count("focus"), 1);
  assert.equal(events.count("online"), 1);
  controller.stop();
  assert.equal(store.released, 1);
  assert.equal(events.count("focus"), 0);
  assert.equal(events.count("online"), 0);
});

test("an identity failure never reaches the subscription path", async () => {
  const store = fakeStore({
    principal: Object.assign(new Error("no access"), { code: "FORBIDDEN" }),
  });
  const { controller } = build({ store });
  await controller.start();
  assert.equal(store.subscriptions, 0);
  assert.equal(controller.getState().error.code, "FORBIDDEN");
  assert.equal(controller.getState().principal, null);
  controller.stop();
});

test("a staff start loads people and the staff landing", async () => {
  const store = fakeStore({
    principal: { userId: "p1", workspaceId: "w1", access: "staff", personId: "person-1" },
    people: [{ id: "person-1", name: "Alex", capabilities: ["prepare"] }],
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "received", revision: 1, answers: {} }],
  });
  const { controller } = build({ store });
  await controller.start();
  assert.ok(store.calls.includes("listPeople"));
  assert.equal(controller.getState().people.length, 1);
  assert.equal(controller.getState().screen, "staff");
  controller.stop();
});

test("an out-of-order response never replaces a newer known revision", async () => {
  const store = fakeStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "draft", revision: 4, answers: { tp_first_name: "New" } }],
  });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  assert.equal(controller.getState().savedCase.revision, 4);
  // A slow earlier read lands after the newer one.
  store.records.set("case-a", {
    id: "case-a",
    reference: "VT-AAAA-BBBB",
    stage: "draft",
    revision: 2,
    answers: { tp_first_name: "Stale" },
  });
  await controller.refresh();
  assert.equal(controller.getState().savedCase.revision, 4);
  assert.equal(controller.getState().savedCase.answers.tp_first_name, "New");
  assert.equal(controller.getState().conflict, null);
  controller.stop();
});

test("a subscribed change refreshes the affected case, and another case's change does not", async () => {
  const store = fakeStore({
    cases: [
      { id: "case-a", reference: "VT-AAAA-BBBB", stage: "draft", revision: 1, answers: {} },
      { id: "case-b", reference: "VT-CCCC-DDDD", stage: "draft", revision: 1, answers: {} },
    ],
  });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  const before = store.calls.filter((entry) => entry === "getCase:case-a").length;
  await store.handlers.onChange({ table: "client_events", eventType: "INSERT", id: "e1", caseId: "case-b" });
  assert.equal(
    store.calls.filter((entry) => entry === "getCase:case-a").length,
    before,
  );
  await store.handlers.onChange({ table: "client_events", eventType: "INSERT", id: "e2", caseId: "case-a" });
  assert.equal(
    store.calls.filter((entry) => entry === "getCase:case-a").length,
    before + 1,
  );
  // A case row change also refreshes the list behind "My applications".
  const lists = store.calls.filter((entry) => entry === "listCases").length;
  await store.handlers.onChange({ table: "cases", eventType: "UPDATE", id: "case-b", caseId: "case-b" });
  assert.equal(store.calls.filter((entry) => entry === "listCases").length, lists + 1);
  store.handlers.onConnection("offline");
  assert.equal(controller.getState().connection, "offline");
  controller.stop();
  assert.equal(store.released, 1);
});

test("only a screen change asks the page to take the keyboard back", async () => {
  // The render argument is how the wiring layer knows a new screen was drawn:
  // a new screen puts the keyboard at the top of it, and a rebuild of the same
  // screen — a refresh, somebody else's change, a refused action — must leave
  // it where the person put it.
  const store = fakeStore({
    cases: [
      { id: "case-a", reference: "VT-AAAA-BBBB", stage: "draft", revision: 1, answers: {} },
      { id: "case-b", reference: "VT-CCCC-DDDD", stage: "draft", revision: 1, answers: {} },
    ],
  });
  const { controller, renders, events } = build({ store });
  await controller.start();
  const since = () => renders.focus.slice(mark);
  let mark = renders.focus.length;
  controller.navigate("applications");
  assert.deepEqual(since(), [true], "navigating is a screen change");

  mark = renders.focus.length;
  await controller.selectCase("case-a");
  assert.ok(since().includes(true), "opening a case is a screen change");

  // Everything that redraws the screen the person is already on.
  mark = renders.focus.length;
  await controller.selectCase("case-b", { navigate: false });
  await controller.refresh();
  await events.emit("focus");
  await store.handlers.onChange({
    table: "cases",
    eventType: "UPDATE",
    id: "case-a",
    caseId: "case-a",
  });
  store.handlers.onConnection("offline");
  controller.togglePanel("confirmed");
  controller.openDialog("help");
  controller.closeDialog();
  store.failNext = Object.assign(new Error("no"), { code: "CONFLICT" });
  await assert.rejects(() => controller.runAction("SUBMIT", { confirmed: true }));
  assert.ok(since().length > 0, "these really did re-render");
  assert.deepEqual(
    since().filter(Boolean),
    [],
    "a rebuild of the same screen never moves the keyboard",
  );
  controller.stop();
});

test("the client documents link is read on load and wake, not on every realtime refresh (#157)", async () => {
  const store = fakeStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "preparing", revision: 1, answers: {} }],
  });
  let reads = 0;
  store.getClientDocumentsUrl = async () => {
    reads += 1;
    return "https://example.org/client-documents";
  };
  const { controller, events } = build({ store });
  await controller.start();
  assert.ok(reads >= 1, "read when the window loads");
  assert.equal(controller.getState().clientDocumentsUrl, "https://example.org/client-documents");
  const loaded = reads;
  await store.handlers.onChange({ table: "cases", eventType: "UPDATE", id: "case-a", caseId: "case-a" });
  await controller.refresh();
  assert.equal(reads, loaded, "a realtime change or plain refresh does not re-read it");
  await events.emit("focus");
  assert.equal(reads, loaded + 1, "a wake re-reads it");
  controller.stop();
});

test("a staff window never reads the client documents link (#245 review)", async () => {
  const store = fakeStore({
    principal: { userId: "user-s", workspaceId: "w1", access: "staff", personId: "person-sam" },
    people: [{ id: "person-sam", name: "Sam", capabilities: ["admin", "assist", "followup", "receive_documents"], userId: "user-s" }],
  });
  let reads = 0;
  store.getClientDocumentsUrl = async () => {
    reads += 1;
    return "https://example.org/client-documents";
  };
  const { controller, events } = build({ store });
  await controller.start();
  await events.emit("focus");
  assert.equal(reads, 0);
  assert.equal(controller.getState().clientDocumentsUrl, null);
  controller.stop();
});

test("focus and online events refresh, and stop removes the listeners", async () => {
  const store = fakeStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "draft", revision: 1, answers: {} }],
  });
  const { controller, events } = build({ store });
  await controller.start();
  const before = store.calls.filter((entry) => entry === "listCases").length;
  await events.emit("focus");
  await events.emit("online");
  assert.equal(
    store.calls.filter((entry) => entry === "listCases").length,
    before + 2,
  );
  controller.stop();
  await events.emit("focus");
  assert.equal(
    store.calls.filter((entry) => entry === "listCases").length,
    before + 2,
  );
});

test("save state moves unsaved to saving to saved, and an edit whitelists its keys", async () => {
  const store = fakeStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "draft", revision: 1, answers: {} }],
  });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  assert.equal(controller.getState().saveState, "idle");
  controller.editAnswers({ tp_first_name: "Mei", ownerUserId: "forged", stage: "closed" });
  assert.equal(controller.getState().saveState, "unsaved");
  assert.equal(controller.getState().dirty, true);
  assert.equal(controller.getState().editBaseRevision, 1);
  assert.equal(Object.hasOwn(controller.getState().draftAnswers, "ownerUserId"), false);
  assert.equal(Object.hasOwn(controller.getState().draftAnswers, "stage"), false);
  const seen = [];
  const saving = controller.saveAnswers();
  seen.push(controller.getState().saveState);
  await saving;
  seen.push(controller.getState().saveState);
  assert.deepEqual(seen, ["saving", "saved"]);
  assert.equal(controller.getState().dirty, false);
  assert.equal(controller.getState().editBaseRevision, null);
  assert.equal(store.writes[0].payload.answers.tp_first_name, "Mei");
  assert.equal(Object.hasOwn(store.writes[0].payload.answers, "ownerUserId"), false);
  assert.ok(!("personId" in store.writes[0]));
  assert.equal(controller.getState().savedCase.revision, 2);
  controller.stop();
});

test("an edit with no form open changes nothing", async () => {
  // No case and no new office draft: there is no form the answers belong to,
  // like the other entry points (revealInvalid, goToSubstep, removeMember).
  const store = fakeStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "draft", revision: 1, answers: {} }],
  });
  const { controller, renders } = build({ store });
  await controller.start();
  const drawn = renders.count;
  controller.editAnswers({ tp_first_name: "Mei" });
  const state = controller.getState();
  assert.deepEqual(state.draftAnswers, {});
  assert.equal(state.dirty, false);
  assert.equal(state.saveState, "idle");
  assert.equal(renders.count, drawn, "nothing to redraw");
  // Once a case is open, the same edit lands.
  await controller.selectCase("case-a");
  controller.editAnswers({ tp_first_name: "Mei" });
  assert.equal(controller.getState().draftAnswers.tp_first_name, "Mei");
  assert.equal(controller.getState().dirty, true);
  controller.stop();
});

test("a failed save keeps the draft editable and retries the identical envelope", async () => {
  const store = fakeStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "draft", revision: 1, answers: {} }],
  });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  controller.editAnswers({ tp_first_name: "Mei" });
  store.failNext = Object.assign(new Error("offline"), { code: "OFFLINE" });
  await assert.rejects(controller.saveAnswers(), (error) => error.code === "OFFLINE");
  assert.equal(controller.getState().saveState, "failed");
  assert.equal(controller.getState().dirty, true);
  assert.equal(controller.getState().draftAnswers.tp_first_name, "Mei");
  assert.equal(controller.getState().retryable, true);
  await controller.retryLast();
  assert.equal(store.writes.length, 2);
  // The same envelope object: same action id, payload and expectation.
  assert.equal(store.writes[0], store.writes[1]);
  assert.equal(store.writes[1].actionId, store.writes[0].actionId);
  assert.equal(controller.getState().saveState, "saved");
  assert.equal(controller.getState().retryable, false);
  assert.equal(controller.getState().dirty, false);
  controller.stop();
});

test("a retained envelope never outlives the answers it was built from", async () => {
  const store = fakeStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "draft", revision: 1, answers: {} }],
  });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  controller.editAnswers({ tp_first_name: "First try" });
  store.failNext = Object.assign(new Error("offline"), { code: "OFFLINE" });
  await assert.rejects(controller.saveAnswers(), (error) => error.code === "OFFLINE");
  assert.equal(controller.getState().retryable, true);
  // The person keeps typing while the save is still unsent.
  controller.editAnswers({ tp_first_name: "Newer answer" });
  assert.equal(
    controller.getState().retryable,
    false,
    "no banner may still offer to re-send the older answers",
  );
  assert.equal(await controller.retryLast(), null);
  assert.equal(store.writes.length, 1, "the stale envelope is never re-sent");
  assert.equal(controller.getState().draftAnswers.tp_first_name, "Newer answer");
  assert.equal(controller.getState().dirty, true);
  // Saving now sends the newer answers under a fresh envelope.
  await controller.saveAnswers();
  assert.equal(store.writes.length, 2);
  assert.notEqual(store.writes[1].actionId, store.writes[0].actionId);
  assert.equal(store.writes[1].payload.answers.tp_first_name, "Newer answer");
  assert.equal(controller.getState().savedCase.answers.tp_first_name, "Newer answer");
  controller.stop();
});

test("an unreachable server is never shown as a sign-in form, and retries by itself", async () => {
  const store = fakeStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "draft", revision: 1, answers: {} }],
  });
  let reachable = false;
  const auth = {
    ...idleAuth(),
    getSession: async () => {
      if (!reachable)
        throw Object.assign(
          new Error("Network error. Please try again later."),
          { code: "OFFLINE" },
        );
      return { user: { id: "user-1" } };
    },
  };
  const { controller, events } = build({ store, auth });
  await controller.start();
  let state = controller.getState();
  assert.equal(state.session, "unknown", "whether they are signed in is not known");
  assert.equal(state.principal, null);
  assert.equal(state.error.code, "OFFLINE");
  assert.equal(store.calls.length, 0, "nothing is read and nothing is subscribed");
  assert.equal(store.subscriptions, 0);
  // Coming back to the window re-attempts the identity load.
  await events.emit("focus");
  assert.equal(controller.getState().session, "unknown");
  reachable = true;
  await events.emit("online");
  state = controller.getState();
  assert.equal(state.session, "present");
  assert.equal(state.principal.userId, "user-1");
  assert.equal(state.error, null);
  assert.equal(state.cases.length, 1);
  assert.equal(store.subscriptions, 1);
  controller.stop();
});

test("a signed-in visitor the server cannot identify is not signed out either", async () => {
  const store = fakeStore({
    principal: Object.assign(new Error("offline"), { code: "OFFLINE" }),
  });
  const { controller } = build({ store });
  await controller.start();
  const state = controller.getState();
  assert.equal(state.session, "present", "the session was read; the principal was not");
  assert.equal(state.principal, null);
  assert.equal(state.error.code, "OFFLINE");
  assert.equal(store.subscriptions, 0);
  // Signing out is the one thing that makes the sign-in form right again.
  await controller.signOut();
  assert.equal(controller.getState().session, "none");
  controller.stop();
});

test("a corrected email address is sent at once and bound, not held by the typo's cooldown", async () => {
  const session = fakeSession();
  let now = 2_000_000;
  const sends = [];
  const verified = [];
  const auth = {
    getSession: async () => null,
    subscribe: () => () => {},
    signOut: async () => {},
    cooldownRemaining: () => 0,
    sendCode: async (email) => {
      sends.push(email);
      return {
        state: "code_entry",
        message: "If this address is eligible, check your inbox for a sign-in code.",
        retryAfterSeconds: 65,
      };
    },
    verifyCode: async (email, code) => {
      verified.push([email, code]);
    },
  };
  const { controller } = build({
    store: fakeStore(),
    auth,
    sessionStorage: session,
    clock: () => now,
    cooldownSeconds: 65,
  });
  await controller.start();
  await controller.sendCode("mei@exmaple.org");
  assert.equal(controller.getState().authEmail, "mei@exmaple.org");
  // The typo is noticed and corrected while the cooldown is still running.
  controller.restartSignIn();
  assert.equal(controller.getState().authStep, "email");
  assert.equal(controller.getState().authEmail, "");
  now += 5_000;
  assert.equal(
    controller.cooldownRemaining("mei@exmaple.org"),
    60,
    "R38: the typo's cooldown still runs",
  );
  assert.equal(controller.cooldownRemaining("mei@example.org"), 0, "but only for the typo");
  const answer = await controller.sendCode("mei@example.org");
  assert.deepEqual(sends, ["mei@exmaple.org", "mei@example.org"], "the corrected address is sent");
  assert.equal(
    answer.message,
    "If this address is eligible, check your inbox for a sign-in code.",
  );
  assert.equal(answer.retryAfterSeconds, 65);
  assert.equal(controller.getState().authStep, "code");
  assert.equal(
    controller.getState().authEmail,
    "mei@example.org",
    "the corrected address is bound, not the typo",
  );
  assert.equal(controller.cooldownRemaining(), 65, "Resend counts down for the bound address");

  // Going back to the typo inside its cooldown sends nothing, and binds it.
  controller.restartSignIn();
  now += 1_000;
  const back = await controller.sendCode("MEI@exmaple.org ");
  assert.equal(sends.length, 2, "nothing leaves inside an address's cooldown");
  assert.equal(back.retryAfterSeconds, 59);
  assert.equal(controller.getState().authEmail, "MEI@exmaple.org");
  controller.restartSignIn();
  await controller.sendCode("mei@example.org");
  assert.equal(sends.length, 2, "nor for the corrected address");

  await controller.verifyCode("123456");
  assert.deepEqual(verified, [["mei@example.org", "123456"]]);
  controller.stop();

  // And the binding survives a reload, like the cooldown itself.
  now += 1_000;
  const again = build({
    store: fakeStore(),
    auth: { ...auth, getSession: async () => null },
    sessionStorage: session,
    clock: () => now,
    cooldownSeconds: 65,
  });
  session.setItem(
    "vitally:access:v1",
    JSON.stringify({
      startedAt: now - 5_000,
      email: "mei@example.org",
      message: "If this address is eligible, check your inbox for a sign-in code.",
    }),
  );
  await again.controller.start();
  assert.equal(again.controller.getState().authEmail, "mei@example.org");
  again.controller.stop();
});

test("an action that succeeded is never reported as failed by a later read", async () => {
  const store = fakeStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "draft", revision: 1, answers: {} }],
  });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  controller.editAnswers({ tp_first_name: "Mei" });
  // The write lands, then the connection drops before the re-read.
  const realList = store.listCases;
  store.listCases = async () => {
    store.calls.push("listCases");
    throw Object.assign(new Error("offline"), { code: "OFFLINE" });
  };
  await controller.saveAnswers();
  const state = controller.getState();
  assert.equal(state.saveState, "saved", "the save is not undone by a stale view");
  assert.equal(state.dirty, false);
  assert.equal(state.retryable, false, "there is no envelope left to re-send");
  assert.equal(state.connection, "offline");
  store.listCases = realList;
  await controller.retryLast();
  assert.equal(store.writes.length, 1, "nothing is sent a second time");
  controller.stop();
});

test("panels opened on one application do not follow to another", async () => {
  const store = fakeStore({
    cases: [
      { id: "case-a", reference: "VT-AAAA-BBBB", stage: "draft", revision: 1, answers: {} },
      { id: "case-b", reference: "VT-CCCC-DDDD", stage: "draft", revision: 1, answers: {} },
    ],
  });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  controller.togglePanel("confirmed");
  assert.deepEqual(controller.getState().openPanels, ["confirmed"]);
  await controller.selectCase("case-b");
  assert.deepEqual(controller.getState().openPanels, []);
  controller.stop();
});

test("a refusal nobody has dismissed survives an unrelated background re-read", async () => {
  const store = fakeStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "draft", revision: 1, answers: {} }],
  });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  controller.editAnswers({ tp_first_name: "Mei" });
  store.failNext = Object.assign(
    new Error("Network error. Please try again later."),
    { code: "OFFLINE" },
  );
  await assert.rejects(controller.saveAnswers(), (error) => error.code === "OFFLINE");
  const shown = controller.getState().error;
  assert.equal(shown.code, "OFFLINE");
  assert.match(shown.message, /Network error\. Please try again later\./);

  // Somebody else's window changes a case. That says nothing about
  // this person's save, and must not answer for it.
  await store.handlers.onChange({ table: "cases", eventType: "UPDATE", id: "case-a", caseId: "case-a" });
  assert.deepEqual(controller.getState().error, shown, "the reason is still on screen");
  assert.equal(controller.getState().saveState, "failed");

  // Nor does a reconnect, a window focus or any other re-read.
  await controller.refresh();
  assert.deepEqual(controller.getState().error, shown);

  // Their own next action is what clears it.
  controller.editAnswers({ tp_last_name: "Chen" });
  assert.equal(controller.getState().error, null);
  controller.stop();
});

test("each way a person can answer a refusal clears it", async () => {
  const fresh = async () => {
    const store = fakeStore({
      cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "draft", revision: 1, answers: {} }],
    });
    const { controller } = build({ store });
    await controller.start();
    await controller.selectCase("case-a");
    store.failNext = Object.assign(new Error("offline"), { code: "OFFLINE" });
    await assert.rejects(controller.runAction("SUBMIT", { confirmed: true }));
    assert.equal(controller.getState().error.code, "OFFLINE");
    return { store, controller };
  };

  const dismissed = await fresh();
  dismissed.controller.dismissError();
  assert.equal(dismissed.controller.getState().error, null, "the dismiss control");
  dismissed.controller.stop();

  const navigated = await fresh();
  navigated.controller.navigate("applications");
  assert.equal(navigated.controller.getState().error, null, "navigation");
  navigated.controller.stop();

  const acted = await fresh();
  await acted.controller.runAction("SUBMIT", { confirmed: true });
  assert.equal(acted.controller.getState().error, null, "the next action");
  acted.controller.stop();

  const saved = await fresh();
  saved.controller.editAnswers({ tp_first_name: "Mei" });
  await saved.controller.saveAnswers();
  assert.equal(saved.controller.getState().error, null, "a save");
  saved.controller.stop();
});

test("a conflict explains itself and its own re-read does not erase the explanation", async () => {
  const store = fakeStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "preparing", revision: 3, answers: {} }],
  });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  // The office's work moved the revision a moment ago.
  store.failNext = Object.assign(new Error("conflict"), { code: "CONFLICT" });
  await assert.rejects(
    controller.runAction("RESPOND_DOCUMENT", {
      requestId: "req-1",
      filename: "demo-mileage-record-2025.pdf",
    }),
    (error) => error.code === "CONFLICT",
  );
  // The post-conflict re-read is what shows the newest case; it must not take
  // the sentence explaining the refusal with it.
  const after = controller.getState();
  assert.equal(after.error.code, "CONFLICT");
  assert.match(after.error.message, /someone else changed this/i);
  // And a background change arriving afterwards leaves it alone too.
  await store.handlers.onChange({ table: "cases", eventType: "UPDATE", id: "case-a", caseId: "case-a" });
  assert.equal(controller.getState().error.code, "CONFLICT");
  controller.stop();
});

test("a rejected action is not retryable and a remote conflict refreshes the case", async () => {
  const store = fakeStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "draft", revision: 1, answers: {} }],
  });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  const reads = store.calls.filter((entry) => entry === "getCase:case-a").length;
  store.failNext = Object.assign(new Error("conflict"), { code: "CONFLICT" });
  await assert.rejects(
    controller.runAction("SUBMIT", { confirmed: true }),
    (error) => error.code === "CONFLICT",
  );
  assert.equal(controller.getState().retryable, false);
  assert.match(controller.getState().error.message, /someone else changed this/i);
  assert.equal(
    store.calls.filter((entry) => entry === "getCase:case-a").length,
    reads + 1,
  );
  controller.stop();
});

test("runAction rejects an unknown type locally and sends no staff person for an applicant", async () => {
  const store = fakeStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "preparing", revision: 3, answers: {} }],
  });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  await assert.rejects(
    controller.runAction("DELETE_EVERYTHING", {}),
    (error) => error.code === "VALIDATION",
  );
  assert.equal(store.writes.length, 0);
  await controller.runAction("RESPOND_DOCUMENT", {
    requestId: "req-1",
    filename: "demo-mileage-record-2025.pdf",
  });
  assert.deepEqual(
    { ...store.writes[0], actionId: "id" },
    {
      actionId: "id",
      caseId: "case-a",
      expectedRevision: 3,
      type: "RESPOND_DOCUMENT",
      payload: { requestId: "req-1", filename: "demo-mileage-record-2025.pdf" },
    },
  );
  controller.stop();
});

test("a staff member opens a case on the staff workspace and claims it", async () => {
  const store = fakeStore({
    principal: { userId: "p1", workspaceId: "w1", access: "staff", personId: "morgan" },
    people: [
      { id: "alex", name: "Alex", capabilities: ["prepare"] },
      { id: "morgan", name: "Morgan", capabilities: ["review"] },
    ],
    cases: [
      {
        id: "case-a",
        reference: "VT-AAAA-BBBB",
        stage: "review_ready",
        revision: 4,
        answers: {},
        preparerId: "alex",
        reviewerId: null,
        participants: ["alex"],
      },
    ],
  });
  const { controller } = build({ store });
  await controller.start();
  assert.equal(controller.getState().screen, "staff");
  await controller.selectCase("case-a");
  assert.equal(
    controller.getState().screen,
    "staff-case",
    "staff never land on the client's progress screen",
  );
  // The board's claim button sends exactly this: the canonical type, an empty
  // payload, and no person (the database derives it from the account).
  await controller.runAction("CLAIM_REVIEW", {});
  assert.deepEqual(
    { ...store.writes[0], actionId: "id" },
    {
      actionId: "id",
      caseId: "case-a",
      expectedRevision: 4,
      type: "CLAIM_REVIEW",
      payload: {},
    },
  );
  controller.stop();
});

test("the board's filters are this window's, kept per user and dropped on sign-out", async () => {
  const shared = fakeSession();
  const staffCases = [
    { id: "case-a", reference: "VT-AAAA-BBBB", stage: "review_ready", revision: 4, answers: {} },
  ];
  const store = fakeStore({
    principal: { userId: "p1", workspaceId: "w1", access: "staff", personId: "alex" },
    people: [{ id: "alex", name: "Alex", capabilities: ["prepare"] }],
    cases: staffCases,
  });
  const first = build({ store, sessionStorage: shared });
  await first.controller.start();
  assert.deepEqual(first.controller.getState().boardFilters, {});
  first.controller.setBoardFilter("status", "available");
  first.controller.setBoardFilter("language", "Cantonese");
  assert.deepEqual(first.controller.getState().boardFilters, {
    status: "available",
    language: "Cantonese",
  });
  first.controller.stop();

  // A reload of the same window restores them.
  const again = build({ store, sessionStorage: shared });
  await again.controller.start();
  assert.deepEqual(again.controller.getState().boardFilters, {
    status: "available",
    language: "Cantonese",
  });
  again.controller.clearBoardFilters(["status", "language"]);
  assert.deepEqual(again.controller.getState().boardFilters, {});
  again.controller.setBoardFilter("search", "VT-AAAA");
  assert.equal(again.controller.getState().boardFilters.search, "VT-AAAA");
  // Choosing a tab is choosing what to see, so it ends the search.
  again.controller.setBoardFilter("status", "review");
  assert.deepEqual(again.controller.getState().boardFilters, { status: "review" });

  // Signing out drops them with everything else this window held.
  await again.controller.signOut();
  assert.deepEqual(again.controller.getState().boardFilters, {});
  assert.equal(shared.raw("vitally:client:v1:p1"), null);
  again.controller.stop();
});

test("an open menu survives a realtime refresh and closes with a choice, a move or a dialog", async () => {
  const store = staffStore({ cases: [{ id: "case-a", reference: "VT-AAAA", stage: "review_ready", revision: 4, answers: {} }] });
  const shared = fakeSession();
  const { controller } = build({ store, sessionStorage: shared });
  const open = () => controller.getState().openMenu;
  await controller.start();
  assert.equal(open(), null);
  controller.setOpenMenu("filter-language");
  assert.equal(open(), "filter-language");
  await store.handlers.onChange({ table: "cases", eventType: "UPDATE", id: "case-a", caseId: "case-a" });
  await controller.refresh();
  assert.equal(open(), "filter-language");

  // At most one is open.
  controller.setOpenMenu("filter-officeKind");
  assert.equal(open(), "filter-officeKind");

  for (const [name, close] of [
    ["a filter", () => controller.setBoardFilter("language", "Cantonese")],
    ["a stage", () => controller.setBoardFilters({ poolPhase: "review", poolStage: "review_ready" })],
    ["Clear", () => controller.clearBoardFilters(["language"])],
    ["a dialog", () => controller.openDialog("request-corrections")],
    ["a case", () => controller.selectCase("case-a")],
    ["a case tab", () => controller.setCaseTab("intake")],
    ["a move", () => controller.navigate("staff")],
    ["a sign-out", () => controller.signOut()],
  ]) {
    controller.setOpenMenu("filter-language");
    // Never saved with the window: a reload starts with every menu closed.
    assert.ok(!String(shared.raw("vitally:client:v1:p1") ?? "").includes("openMenu"));
    await close();
    assert.equal(open(), null, `${name} closes the menu`);
  }
  controller.stop();
});

test("the label menu and the other menus are never open together", async () => {
  const store = staffStore({ cases: [{ id: "case-a", reference: "VT-AAAA", stage: "review_ready", revision: 4, answers: {} }] });
  const { controller } = build({ store });
  await controller.start();
  controller.openLabelMenu("case-a");
  controller.setOpenMenu("doc-w2-tp");
  assert.equal(controller.getState().labelMenu, null);
  assert.equal(controller.getState().openMenu, "doc-w2-tp");
  controller.openLabelMenu("case-a");
  assert.equal(controller.getState().openMenu, null);
  assert.equal(controller.getState().labelMenu.caseId, "case-a");
  // Closing a menu that isn't open leaves the label menu alone.
  controller.setOpenMenu(null);
  assert.equal(controller.getState().labelMenu.caseId, "case-a");
  controller.stop();
});

test("losing clearance closes an open menu", async () => {
  const store = staffStore();
  const { controller } = build({ store });
  await controller.start();
  controller.setOpenMenu("filter-language");
  store.nextClearance = { ...UNCLEARED_VOLUNTEER };
  await controller.checkClearance();
  assert.equal(controller.getState().principal.clearance.cleared, false);
  assert.equal(controller.getState().openMenu, null);
  controller.stop();
});

test("clearing named board filters keeps the others", async () => {
  const { controller } = build({ store: fakeStore() });
  await controller.start();
  controller.setBoardFilter("status", "review");
  controller.setBoardFilter("poolLanguage", "Mandarin");
  controller.setBoardFilter("poolPhase", "closed");
  controller.clearBoardFilters(POOL_FILTER_KEYS);
  assert.deepEqual(controller.getState().boardFilters, { status: "review" });
  controller.stop();
});

test("several filters are set at once: one save, one render, and the others stay", async () => {
  const shared = fakeSession();
  const { controller, renders } = build({ store: fakeStore(), sessionStorage: shared });
  await controller.start();
  controller.setBoardFilter("poolLanguage", "Mandarin");
  const drawn = renders.count;
  let saves = 0;
  const setItem = shared.setItem.bind(shared);
  shared.setItem = (...args) => {
    saves += 1;
    return setItem(...args);
  };
  controller.setBoardFilters({ poolPhase: "review", poolStage: "review_ready" });
  assert.deepEqual(controller.getState().boardFilters, { poolLanguage: "Mandarin", poolPhase: "review", poolStage: "review_ready" });
  assert.equal(renders.count, drawn + 1);
  assert.equal(saves, 1);
  controller.stop();
});

test("the board search draft survives a re-render but not a filter change", async () => {
  const store = fakeStore({
    principal: { userId: "p1", workspaceId: "w1", access: "staff", personId: "alex" },
    people: [{ id: "alex", name: "Alex", capabilities: ["prepare"] }],
    cases: [],
  });
  const { controller, sessionStorage } = build({ store });
  await controller.start();
  assert.equal(controller.getState().boardSearchDraft, undefined);

  // Typing sets the draft, like `setLookup` does for the applications lookup.
  controller.setBoardSearchDraft("VT-Z");
  assert.equal(controller.getState().boardSearchDraft, "VT-Z");

  // A search submit — `setBoardFilter("search", …)` — sends it and clears the
  // draft, so the field falls back to reading the saved search.
  controller.setBoardFilter("search", "VT-Z");
  assert.equal(controller.getState().boardSearchDraft, undefined);
  assert.equal(controller.getState().boardFilters.search, "VT-Z");

  // Any other filter choice ends a half-typed search too ("Clear search" is
  // one of these: `set-board-filter` with `data-filter="search"`).
  controller.setBoardSearchDraft("something else");
  controller.setBoardFilter("language", "Cantonese");
  assert.equal(controller.getState().boardSearchDraft, undefined);

  // Clear turns off the menus beside the box, not what is being typed in it.
  controller.setBoardSearchDraft("more typing");
  controller.clearBoardFilters(["language"]);
  assert.equal(controller.getState().boardSearchDraft, "more typing");

  // Never written to window-local storage: only the saved search is.
  controller.setBoardSearchDraft("not persisted");
  const stored = sessionStorage.keys().map((key) => sessionStorage.raw(key)).join("\n");
  assert.doesNotMatch(stored, /not persisted/);
  controller.stop();
});

test("starting a new application is explicit, idempotent and selects the new case", async () => {
  const store = fakeStore();
  let next = 0;
  const { controller, sessionStorage } = build({
    store,
    newActionId: () => `action-${(next += 1)}`,
  });
  await controller.start();
  assert.equal(store.writes.length, 0);
  // A transport failure keeps the pending action id.
  store.failNext = Object.assign(new Error("offline"), { code: "OFFLINE" });
  await assert.rejects(controller.createCase(), (error) => error.code === "OFFLINE");
  assert.equal(store.writes[0].actionId, "action-1");
  assert.ok(
    sessionStorage
      .raw("vitally:client:v1:user-1")
      .includes("action-1"),
    "the pending action id survives in window state",
  );
  // The retry reuses it, so the server replays one receipt instead of acting twice.
  const first = controller.createCase();
  const second = controller.createCase();
  await Promise.all([first, second]);
  assert.equal(store.writes.length, 2, "a second click while pending is a no-op");
  assert.equal(store.writes[1].actionId, "action-1");
  assert.equal(store.writes[1].mode, "client");
  assert.ok(!("personId" in store.writes[1]));
  assert.deepEqual(store.writes[1].answers, {});
  const state = controller.getState();
  assert.equal(state.selectedCaseId, state.savedCase.id);
  assert.equal(state.screen, "reference");
  assert.equal(state.cases.length, 1);
  assert.ok(!sessionStorage.raw("vitally:client:v1:user-1").includes("action-1"));
  // A second deliberate application uses a new action id.
  await controller.createCase();
  assert.equal(store.writes[2].actionId, "action-2");
  assert.equal(controller.getState().cases.length, 2);
  controller.stop();
});

test("window state is keyed by the authenticated user", async () => {
  // case-a is consented, or the 14446 gate would keep it on 0.4 (add-form-14446-consent).
  const shared = fakeSession();
  const storeOne = fakeStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "draft", revision: 1, answers: { ...CONSENT_14446 } }],
  });
  const one = build({ store: storeOne, sessionStorage: shared });
  await one.controller.start();
  await one.controller.selectCase("case-a");
  await one.controller.goToSubstep("about.you");
  one.controller.stop();

  const storeTwo = fakeStore({
    principal: { userId: "user-2", workspaceId: "w1", access: "applicant" },
    cases: [{ id: "case-z", reference: "VT-ZZZZ-YYYY", stage: "draft", revision: 1, answers: {} }],
  });
  const two = build({ store: storeTwo, sessionStorage: shared });
  await two.controller.start();
  assert.equal(two.controller.getState().selectedCaseId, null);
  assert.equal(two.controller.getState().formSubstep, null);
  two.controller.stop();

  // The first user's window state is still their own.
  const again = build({ store: storeOne, sessionStorage: shared });
  await again.controller.start();
  assert.equal(again.controller.getState().selectedCaseId, "case-a");
  assert.equal(again.controller.getState().formSubstep, "about.you");
  assert.equal(again.controller.getState().savedCase.id, "case-a");
  again.controller.stop();
  assert.deepEqual(shared.keys().sort(), [
    "vitally:client:v1:user-1",
    "vitally:client:v1:user-2",
  ]);
});

test("signing out clears cached records, drafts and the user's window state", async () => {
  const store = fakeStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "draft", revision: 1, answers: {} }],
  });
  let signedOut = 0;
  const auth = { ...idleAuth(), signOut: async () => { signedOut += 1; } };
  const { controller, sessionStorage } = build({ store, auth });
  await controller.start();
  await controller.selectCase("case-a");
  controller.editAnswers({ tp_first_name: "Mei" });
  assert.ok(sessionStorage.raw("vitally:client:v1:user-1"));
  await controller.signOut();
  assert.equal(signedOut, 1);
  const state = controller.getState();
  assert.equal(state.principal, null);
  assert.equal(state.savedCase, null);
  assert.deepEqual(state.draftAnswers, {});
  assert.deepEqual(state.cases, []);
  assert.equal(state.dirty, false);
  assert.equal(state.selectedCaseId, null);
  assert.equal(state.screen, "access");
  assert.equal(sessionStorage.raw("vitally:client:v1:user-1"), null);
  assert.equal(store.released, 1, "the subscription is released on sign-out");
  controller.stop();
});

test("the resend cooldown survives a reload of the same window", async () => {
  const session = fakeSession();
  let now = 1_000_000;
  const sends = [];
  const makeAuth = () => ({
    getSession: async () => null,
    subscribe: () => () => {},
    signOut: async () => {},
    cooldownRemaining: () => 0,
    sendCode: async (email) => {
      sends.push(email);
      return {
        state: "code_entry",
        message: "If this address is eligible, check your inbox for a sign-in code.",
        retryAfterSeconds: 65,
      };
    },
    verifyCode: async () => {},
  });
  const store = fakeStore();
  const first = build({
    store,
    auth: makeAuth(),
    sessionStorage: session,
    clock: () => now,
    cooldownSeconds: 65,
  });
  await first.controller.start();
  assert.equal(first.controller.getState().screen, "access");
  assert.equal(store.calls.length, 0, "a signed-out visitor reads nothing");
  await first.controller.sendCode("mei@example.org");
  assert.equal(first.controller.getState().authStep, "code");
  assert.equal(first.controller.cooldownRemaining(), 65);
  first.controller.stop();

  now += 10_000;
  const second = build({
    store,
    auth: makeAuth(),
    sessionStorage: session,
    clock: () => now,
    cooldownSeconds: 65,
  });
  await second.controller.start();
  assert.equal(second.controller.getState().authStep, "code");
  assert.equal(second.controller.cooldownRemaining(), 55);
  // A resend inside the window sends nothing at all and says the same thing.
  const answer = await second.controller.sendCode("mei@example.org");
  assert.equal(sends.length, 1);
  assert.equal(
    answer.message,
    "If this address is eligible, check your inbox for a sign-in code.",
  );
  now += 60_000;
  assert.equal(second.controller.cooldownRemaining(), 0);
  await second.controller.sendCode("mei@example.org");
  assert.equal(sends.length, 2);
  second.controller.stop();
});

test("the code being typed is held in state and cleared on every way out", async () => {
  const store = fakeStore();
  const sent = [];
  let session = null;
  const auth = {
    getSession: async () => session,
    subscribe: () => () => {},
    signOut: async () => {},
    cooldownRemaining: () => 0,
    sendCode: async () => ({
      state: "code_entry",
      message: "If this address is eligible, check your inbox for a sign-in code.",
      retryAfterSeconds: 65,
    }),
    verifyCode: async (email, code) => {
      sent.push([email, code]);
      if (code !== "246") throw Object.assign(new Error("no"), { code: "AUTH_INVALID_CODE" });
      session = { user: { id: "user-1" } };
    },
  };
  const { controller, renders } = build({ store, auth });
  await controller.start();
  await controller.sendCode("mei@example.org");

  // Typing does not re-render: the field already shows the characters, and a
  // rebuild would take them away again.
  const before = renders.count;
  controller.editAuthCode("24");
  controller.editAuthCode("246");
  assert.equal(controller.getState().authCode, "246");
  assert.equal(renders.count, before, "a keystroke never rebuilds the page");
  // Typing the address works the same way.
  controller.editAuthEmail("mei@example.org");
  assert.equal(controller.getState().authEmail, "mei@example.org");
  assert.equal(renders.count, before);

  // Called with nothing, the stored code is what is submitted.
  await assert.rejects(
    (async () => {
      controller.editAuthCode("999");
      await controller.verifyCode();
    })(),
    (error) => error.code === "AUTH_INVALID_CODE",
  );
  assert.deepEqual(sent.at(-1), ["mei@example.org", "999"]);
  assert.equal(controller.getState().authCode, "999", "a failed code stays editable");

  // Called with an argument, state and submission agree on that argument.
  await controller.verifyCode("246");
  assert.deepEqual(sent.at(-1), ["mei@example.org", "246"]);
  assert.equal(controller.getState().authCode, "", "cleared once it is spent");
  assert.equal(controller.getState().principal.userId, "user-1");

  await controller.signOut();
  assert.equal(controller.getState().authCode, "");
  controller.stop();
});

test("restarting sign-in forgets the code as well as the address", async () => {
  const auth = {
    ...idleAuth(),
    getSession: async () => null,
    sendCode: async () => ({
      state: "code_entry",
      message: "If this address is eligible, check your inbox for a sign-in code.",
      retryAfterSeconds: 65,
    }),
    verifyCode: async () => {},
  };
  const { controller } = build({ store: fakeStore(), auth });
  await controller.start();
  await controller.sendCode("mei@exmaple.org");
  controller.editAuthCode("123456");
  controller.restartSignIn();
  assert.equal(controller.getState().authCode, "");
  assert.equal(controller.getState().authEmail, "");
  assert.equal(controller.getState().authStep, "email");
  controller.stop();
});

test("an invalid code is a distinct failure and a verified visitor loads their own cases", async () => {
  const store = fakeStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "draft", revision: 1, answers: {} }],
  });
  let session = null;
  const auth = {
    getSession: async () => session,
    subscribe: () => () => {},
    signOut: async () => {},
    cooldownRemaining: () => 0,
    sendCode: async () => ({
      state: "code_entry",
      message: "If this address is eligible, check your inbox for a sign-in code.",
      retryAfterSeconds: 65,
    }),
    verifyCode: async (email, code) => {
      if (code !== "123456")
        throw Object.assign(
          new Error("That code is invalid or has expired. Request a new code."),
          { code: "AUTH_INVALID_CODE" },
        );
      session = { user: { id: "user-1" } };
    },
  };
  const { controller } = build({ store, auth });
  await controller.start();
  await controller.sendCode("mei@example.org");
  await assert.rejects(
    controller.verifyCode("000000"),
    (error) => error.code === "AUTH_INVALID_CODE",
  );
  assert.equal(controller.getState().authError.code, "AUTH_INVALID_CODE");
  assert.equal(controller.getState().principal, null);
  await controller.verifyCode("123456");
  assert.equal(controller.getState().authError, null);
  assert.equal(controller.getState().principal.userId, "user-1");
  assert.equal(controller.getState().cases.length, 1);
  assert.equal(controller.getState().screen, "applications");
  controller.stop();
});

// ---------------------------------------------------------------------------
// The office: assisted intake and assistance requests (Ruling R52)
// ---------------------------------------------------------------------------

const officeStore = (extra = {}) =>
  fakeStore({
    principal: { userId: "p1", workspaceId: "w1", access: "staff", personId: "sam" },
    people: [
      {
        id: "sam",
        name: "Sam",
        capabilities: ["admin", "assist", "followup", "receive_documents"],
      },
    ],
    ...extra,
  });

test("only a staff window can open Add a case", async () => {
  const client = fakeStore();
  const asClient = build({ store: client });
  await asClient.controller.start();
  await assert.rejects(
    asClient.controller.openAddCase(),
    (error) => error.code === "FORBIDDEN",
  );
  assert.equal(client.writes.length, 0);
  assert.notEqual(asClient.controller.getState().screen, "office-add-case");
  asClient.controller.stop();
});

test("assistance is loaded for a staff window only, and refreshed when its table changes", async () => {
  const applicant = fakeStore();
  const asClient = build({ store: applicant });
  await asClient.controller.start();
  assert.ok(!applicant.calls.includes("listAssistance"));
  assert.deepEqual(asClient.controller.getState().assistance, []);
  asClient.controller.stop();

  const store = officeStore({
    assistance: [
      { id: "item-1", title: "Help with the forms", status: "open", revision: 1 },
    ],
  });
  const { controller } = build({ store });
  await controller.start();
  assert.equal(
    store.calls.filter((entry) => entry === "listAssistance").length,
    1,
  );
  assert.equal(controller.getState().assistance[0].id, "item-1");
  // A change naming the assistance table re-reads the list, and nothing else.
  store.items.set("item-1", {
    id: "item-1",
    title: "Help with the forms",
    status: "assigned",
    revision: 2,
  });
  const listReads = store.calls.filter((entry) => entry === "listCases").length;
  await store.handlers.onChange({
    table: "assistance_items",
    eventType: "UPDATE",
    id: "item-1",
    caseId: null,
  });
  assert.equal(controller.getState().assistance[0].status, "assigned");
  assert.equal(
    store.calls.filter((entry) => entry === "listCases").length,
    listReads,
    "an assistance change is not a case change",
  );
  // A reconnect re-reads it too: a subscription is never the only way back.
  const assistanceReads = store.calls.filter(
    (entry) => entry === "listAssistance",
  ).length;
  await controller.refresh();
  assert.equal(
    store.calls.filter((entry) => entry === "listAssistance").length,
    assistanceReads + 1,
  );
  // Signing out drops the list with everything else.
  await controller.signOut();
  assert.deepEqual(controller.getState().assistance, []);
  controller.stop();
});

test("an assistance action carries the item's own revision and re-reads the list", async () => {
  const store = officeStore({
    assistance: [
      {
        id: "item-1",
        title: "Help with the forms",
        status: "open",
        revision: 4,
        assigneeId: null,
      },
    ],
  });
  let next = 0;
  const { controller } = build({
    store,
    newActionId: () => `action-${(next += 1)}`,
  });
  await controller.start();
  await controller.runAssistanceAction("CLAIM", "item-1");
  assert.deepEqual(store.writes[0], {
    actionId: "action-1",
    itemId: "item-1",
    expectedRevision: 4,
    type: "CLAIM",
    note: null,
  });
  // The list is re-read, so the card now shows the new status and revision.
  assert.equal(controller.getState().assistance[0].status, "assigned");
  assert.equal(controller.getState().assistance[0].revision, 5);
  // A resolution carries the note and the revision the claim produced.
  await controller.runAssistanceAction("RESOLVE", "item-1", "Filled it in together.");
  assert.deepEqual(store.writes[1], {
    actionId: "action-2",
    itemId: "item-1",
    expectedRevision: 5,
    type: "RESOLVE",
    note: "Filled it in together.",
  });
  assert.equal(controller.getState().assistance[0].status, "resolved");
  assert.equal(controller.getState().busy, false);
  // A claim never carries a note, whatever it is handed.
  store.items.set("item-2", {
    id: "item-2",
    title: "Another form",
    status: "open",
    revision: 1,
  });
  await store.handlers.onChange({
    table: "assistance_items",
    eventType: "INSERT",
    id: "item-2",
    caseId: null,
  });
  await controller.runAssistanceAction("CLAIM", "item-2", "smuggled");
  assert.equal(store.writes[2].note, null);
  controller.stop();
});

test("a stale assistance item is a conflict in the words of the item", async () => {
  const store = officeStore({
    assistance: [
      { id: "item-1", title: "Help with the forms", status: "open", revision: 1 },
    ],
  });
  const { controller } = build({ store });
  await controller.start();
  const reads = store.calls.filter((entry) => entry === "listAssistance").length;
  store.failNext = Object.assign(new Error("conflict"), { code: "CONFLICT" });
  await assert.rejects(
    controller.runAssistanceAction("CLAIM", "item-1"),
    (error) => error.code === "CONFLICT",
  );
  const state = controller.getState();
  assert.equal(state.error.code, "CONFLICT");
  assert.match(state.error.message, /Someone else changed this item/);
  assert.equal(state.retryable, false, "an assistance action is never re-sent");
  assert.equal(state.busy, false);
  assert.equal(
    store.calls.filter((entry) => entry === "listAssistance").length,
    reads + 1,
    "the newest version is read before the failure is shown",
  );
  controller.stop();
});

test("an unknown assistance type, or an item that is gone, never reaches the store", async () => {
  const store = officeStore({
    assistance: [
      { id: "item-1", title: "Help with the forms", status: "open", revision: 1 },
    ],
  });
  const { controller } = build({ store });
  await controller.start();
  for (const type of ["RELEASE", "claim", "CLOSE_CASE", "toString", ""])
    await assert.rejects(
      controller.runAssistanceAction(type, "item-1"),
      (error) => error.code === "VALIDATION",
      type,
    );
  await assert.rejects(
    controller.runAssistanceAction("CLAIM", "item-missing"),
    (error) => error.code === "NOT_FOUND",
  );
  assert.equal(store.writes.length, 0);
  controller.stop();
});

test("the office answers for a walk-in client and sends no person", async () => {
  const store = officeStore({
    cases: [
      {
        id: "case-a",
        reference: "VT-AAAA-BBBB",
        stage: "draft",
        revision: 2,
        ownerUserId: null,
        answers: {},
      },
    ],
  });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  controller.editAnswers({ tp_first_name: "Mei" });
  await controller.saveAnswers();
  // The database derives the staff member's person from the account.
  assert.equal(store.writes[0].type, "SAVE_ANSWERS");
  assert.ok(!("personId" in store.writes[0]));
  assert.equal(store.writes[0].expectedRevision, 2);
  assert.deepEqual(store.writes[0].payload, { answers: { tp_first_name: "Mei" } });
  // A client still answers for themselves.
  const asClient = build({
    store: fakeStore({
      cases: [
        { id: "case-a", reference: "VT-AAAA-BBBB", stage: "draft", revision: 1, answers: {} },
      ],
    }),
  });
  await asClient.controller.start();
  await asClient.controller.selectCase("case-a");
  asClient.controller.editAnswers({ tp_first_name: "Mei" });
  await asClient.controller.saveAnswers();
  assert.equal(asClient.controller.getState().savedCase.answers.tp_first_name, "Mei");
  controller.stop();
  asClient.controller.stop();
});

// ---------------------------------------------------------------------------
// The workspace row and the workspace update
// ---------------------------------------------------------------------------

const adminStaffStore = (overrides = {}) =>
  fakeStore({
    principal: { userId: "p1", workspaceId: "w1", access: "staff", personId: "person-sam" },
    people: [{ id: "person-sam", name: "Sam", capabilities: ["admin"] }],
    ...overrides,
  });

const sampleCase = (overrides = {}) => ({
  id: "fixture-a",
  reference: "VT-SEED-1AAA",
  stage: "review_approved",
  revision: 11,
  answers: {},
  ...overrides,
});

test("a staff start reads the workspace its settings live on", async () => {
  const store = adminStaffStore({ cases: [sampleCase()] });
  const { controller } = build({ store });
  await controller.start();
  assert.ok(store.calls.includes("getWorkspace"));
  assert.deepEqual(controller.getState().workspace, {
    id: "w1",
    defaultFollowupPersonId: "person-sam",
    defaultIntakeVersion: 2,
  });
  controller.stop();

});

test("a workspace update refetches the lists, the workspace and the open case", async () => {
  const store = adminStaffStore({
    cases: [sampleCase()],
    assistance: [
      { id: "item-1", title: "Help with the forms", status: "open", revision: 1 },
    ],
  });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("fixture-a");
  const before = {
    cases: store.calls.filter((entry) => entry === "listCases").length,
    workspace: store.calls.filter((entry) => entry === "getWorkspace").length,
    assistance: store.calls.filter((entry) => entry === "listAssistance").length,
  };
  // The workspace row moved, and it names no case at all. The open case is
  // gone, and the window forgets it quietly.
  store.records.delete("fixture-a");
  store.workspace = { ...store.workspace, defaultFollowupPersonId: "person-lee" };
  // The open case's own change comes first: getCase now answers NOT_FOUND.
  await store.handlers.onChange({
    table: "cases",
    eventType: "UPDATE",
    id: "fixture-a",
    caseId: "fixture-a",
  });
  assert.equal(controller.getState().selectedCaseId, null);
  assert.equal("notice" in controller.getState(), false);
  assert.equal(controller.getState().error, null);
  await store.handlers.onChange({
    table: "workspaces",
    eventType: "UPDATE",
    id: "w1",
    caseId: null,
  });
  assert.equal(
    store.calls.filter((entry) => entry === "listCases").length,
    before.cases + 2,
    "one list read per change",
  );
  assert.equal(
    store.calls.filter((entry) => entry === "getWorkspace").length,
    before.workspace + 1,
  );
  assert.equal(
    store.calls.filter((entry) => entry === "listAssistance").length,
    before.assistance + 1,
  );
  assert.equal(controller.getState().workspace.defaultFollowupPersonId, "person-lee");
  assert.equal(controller.getState().selectedCaseId, null);
  assert.equal(controller.getState().screen, "staff");
  assert.equal("notice" in controller.getState(), false, "nothing is said about it");
  assert.equal(controller.getState().error, null, "a case that is gone is not a failure");
  controller.stop();
});

test("a workspace update with the open case still there keeps the selection", async () => {
  const store = adminStaffStore({ cases: [sampleCase()] });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("fixture-a");
  await store.handlers.onChange({
    table: "workspaces",
    eventType: "UPDATE",
    id: "w1",
    caseId: null,
  });
  assert.equal(controller.getState().selectedCaseId, "fixture-a");
  controller.stop();
});

test("signing out forgets the workspace with everything else", async () => {
  const store = adminStaffStore({ cases: [sampleCase()] });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("fixture-a");
  assert.ok(controller.getState().workspace);
  await controller.signOut();
  assert.equal(controller.getState().workspace, null);
  controller.stop();
});

test("the sidebar starts open, toggles, survives a reload and reopens after sign-out", async () => {
  const shared = fakeSession();
  const store = fakeStore({
    principal: { userId: "p1", workspaceId: "w1", access: "staff", personId: "alex" },
    people: [{ id: "alex", name: "Alex", capabilities: ["prepare"] }],
    cases: [],
  });
  const first = build({ store, sessionStorage: shared });
  await first.controller.start();
  assert.equal(first.controller.getState().sidebarOpen, true);
  first.controller.toggleSidebar();
  assert.equal(first.controller.getState().sidebarOpen, false);
  first.controller.stop();

  const again = build({ store, sessionStorage: shared });
  await again.controller.start();
  assert.equal(again.controller.getState().sidebarOpen, false, "a reload keeps it");
  await again.controller.signOut();
  assert.equal(again.controller.getState().sidebarOpen, true);
  again.controller.stop();
});

// The list a case was opened from (change streamline-work-lists-and-case-page).
test("a case remembers the list it was opened from, through other pages, a reload and until sign-out", async () => {
  const shared = fakeSession();
  const store = fakeStore({
    principal: { userId: "p1", workspaceId: "w1", access: "staff", personId: "alex", clearance: { ...PREPARER_CLEARED, scheduleViewer: true } },
    people: [{ id: "alex", name: "Alex", capabilities: ["admin", "prepare"] }],
    cases: ["case-a", "case-b"].map((id) => ({ id, reference: id, stage: "review_ready", revision: 4, answers: {} })),
  });
  const { controller } = build({ store, sessionStorage: shared });
  const from = () => controller.getState().caseFrom;
  await controller.start();
  assert.equal(from(), null);
  await controller.selectCase("case-a");
  assert.equal(from(), "staff");
  controller.navigate("office-cases");
  // Read in place, from a list's own control: the case is not open yet.
  await controller.selectCase("case-b", { navigate: false });
  assert.equal(from(), "staff");
  // A claim opens it with navigate.
  controller.navigate("staff-case");
  assert.equal(from(), "office-cases");
  // From a case page, and from a page that is no list, the last list stays.
  await controller.selectCase("case-a");
  assert.equal(from(), "office-cases");
  controller.navigate("schedule");
  await controller.selectCase("case-b");
  assert.equal(from(), "office-cases");
  controller.navigate("office-volunteers");
  await controller.selectCase("case-a");
  assert.equal(from(), "office-volunteers");
  controller.stop();

  const again = build({ store, sessionStorage: shared }).controller;
  await again.start();
  assert.equal(again.getState().screen, "staff-case");
  assert.equal(again.getState().caseFrom, "office-volunteers");
  await again.signOut();
  assert.equal(again.getState().caseFrom, null);
  again.stop();
});

test("a saved list that is no list of cases is not restored", async () => {
  const shared = fakeSession({ "vitally:client:v1:p1": JSON.stringify({ screen: "staff", caseFrom: "my-profile" }) });
  const store = fakeStore({
    principal: { userId: "p1", workspaceId: "w1", access: "staff", personId: "alex" },
    people: [{ id: "alex", name: "Alex", capabilities: ["prepare"] }],
    cases: [],
  });
  const { controller } = build({ store, sessionStorage: shared });
  await controller.start();
  assert.equal(controller.getState().caseFrom, null);
  controller.stop();
});

// The side menu lies over a narrow page (change streamline-work-lists-and-case-page).
const narrowWindow = async (isNarrow = true) => {
  const size = { narrow: isNarrow };
  const sessionStorage = fakeSession();
  const store = fakeStore({
    principal: { userId: "p1", workspaceId: "w1", access: "staff", personId: "alex", clearance: { ...PREPARER_CLEARED, scheduleViewer: true } },
    people: [{ id: "alex", name: "Alex", capabilities: ["prepare"] }],
    cases: [],
  });
  const built = build({ store, sessionStorage, narrow: () => size.narrow });
  await built.controller.start();
  const reload = async () => {
    const again = build({ store, sessionStorage, narrow: () => size.narrow });
    await again.controller.start();
    const { sidebarOpen } = again.controller.getState();
    again.controller.stop();
    return sidebarOpen;
  };
  return { ...built, size, reload, isOpen: () => built.controller.getState().sidebarOpen };
};

test("the sidebar starts closed in a narrow window, and choosing a page closes it in the same draw", async () => {
  const { controller, renders, isOpen } = await narrowWindow();
  assert.equal(isOpen(), false);
  controller.toggleSidebar({ remember: false });
  assert.equal(isOpen(), true);
  const drawn = renders.count;
  controller.navigate("schedule");
  assert.equal(isOpen(), false);
  assert.equal(renders.count, drawn + 1);
  assert.equal(renders.focus.at(-1), true, "the page takes the keyboard");
  // The page already on screen closes it too.
  controller.toggleSidebar({ remember: false });
  controller.navigate("schedule");
  assert.equal(isOpen(), false);
  controller.stop();
});

test("a narrow window's closes never replace the choice made in a wide one", async () => {
  const { controller, size, reload, isOpen } = await narrowWindow(false);
  assert.equal(isOpen(), true);
  controller.navigate("schedule");
  assert.equal(isOpen(), true, "a wide window keeps it open");
  // Narrow: closed, opened by its button, closed by a page. All of it is saved with the window's place.
  size.narrow = true;
  controller.setSidebar(false, { remember: false });
  assert.equal(isOpen(), false);
  controller.toggleSidebar({ remember: false });
  controller.navigate("staff");
  assert.equal(isOpen(), false);
  size.narrow = false;
  assert.equal(await reload(), true, "a wide reload has it open");
  controller.restoreSidebar();
  assert.equal(isOpen(), true, "and so does the window made wide again");
  // Closed by hand when wide: it stays closed.
  controller.setSidebar(false);
  size.narrow = true;
  controller.toggleSidebar({ remember: false });
  size.narrow = false;
  controller.restoreSidebar();
  assert.equal(isOpen(), false);
  assert.equal(await reload(), false);
  controller.stop();
});

test("the case tab is this window's, and resets for another case and sign-out", async () => {
  const shared = fakeSession();
  const store = fakeStore({
    principal: { userId: "p1", workspaceId: "w1", access: "staff", personId: "alex" },
    people: [
      { id: "alex", name: "Alex", capabilities: ["prepare"] },
      { id: "sam", name: "Sam", capabilities: ["admin"] },
    ],
    cases: [
      { id: "case-a", reference: "VT-AAAA-AAAA", stage: "preparing", revision: 1, answers: {} },
      { id: "case-b", reference: "VT-BBBB-BBBB", stage: "preparing", revision: 1, answers: {} },
    ],
  });
  const first = build({ store, sessionStorage: shared });
  await first.controller.start();
  assert.equal(first.controller.getState().caseTab, "overview");
  await first.controller.selectCase("case-a");
  first.controller.setCaseTab("documents");
  assert.equal(first.controller.getState().caseTab, "documents");
  // Re-opening the same case keeps the tab.
  await first.controller.selectCase("case-a");
  assert.equal(first.controller.getState().caseTab, "documents");
  first.controller.stop();

  // A reload of the same window restores it.
  const again = build({ store, sessionStorage: shared });
  await again.controller.start();
  assert.equal(again.controller.getState().caseTab, "documents");
  // Another case starts on Overview.
  await again.controller.selectCase("case-b");
  assert.equal(again.controller.getState().caseTab, "overview");
  again.controller.setCaseTab("followup");
  await again.controller.signOut();
  assert.equal(again.controller.getState().caseTab, "overview");
  again.controller.stop();
});

// Change streamline-work-lists-and-case-page: the folded Intake answers.
test("opened answer sections last through tabs, live updates and a reload, and end with the case", async () => {
  const shared = fakeSession();
  const store = fakeStore({
    principal: { userId: "p1", workspaceId: "w1", access: "staff", personId: "alex" },
    people: [{ id: "alex", name: "Alex", capabilities: ["prepare"] }],
    cases: [
      { id: "case-a", reference: "VT-AAAA-AAAA", stage: "preparing", revision: 1, answers: {} },
      { id: "case-b", reference: "VT-BBBB-BBBB", stage: "preparing", revision: 1, answers: {} },
    ],
  });
  const { controller, renders } = build({ store, sessionStorage: shared });
  const panels = (from = controller) => from.getState().openPanels;
  await controller.start();
  await controller.selectCase("case-a");
  controller.togglePanel("edit-contact");
  let before = renders.count;
  controller.toggleAnswers("income");
  assert.equal(renders.count, before + 1);
  controller.toggleAnswers("about");
  assert.deepEqual(panels(), ["edit-contact", "answers:income", "answers:about"]);
  controller.toggleAnswers("about");
  assert.deepEqual(panels(), ["edit-contact", "answers:income"]);

  controller.setCaseTab("documents");
  controller.setCaseTab("intake");
  await store.handlers.onChange({ table: "cases", eventType: "UPDATE", id: "case-a", caseId: "case-a" });
  controller.navigate("staff");
  await controller.selectCase("case-a");
  assert.deepEqual(panels(), ["edit-contact", "answers:income"]);

  // Open all and Close all replace the sections only, in one change each.
  before = renders.count;
  controller.setAnswersOpen(["about", "income"]);
  assert.equal(renders.count, before + 1);
  assert.deepEqual(panels(), ["edit-contact", "answers:about", "answers:income"]);
  controller.setAnswersOpen([]);
  assert.deepEqual(panels(), ["edit-contact"]);
  controller.toggleAnswers("income");
  controller.stop();

  const again = build({ store, sessionStorage: shared }).controller;
  await again.start();
  assert.ok(panels(again).includes("answers:income"), "a reload keeps them");
  await again.selectCase("case-b");
  assert.deepEqual(panels(again), []);
  await again.selectCase("case-a");
  assert.deepEqual(panels(again), [], "the first case opens folded again");
  again.stop();
});

// ---------------------------------------------------------------------------
// The office drawers
// ---------------------------------------------------------------------------

test("a dialog can carry what it is about, and every way out forgets it", async () => {
  const store = adminStaffStore({ cases: [sampleCase({ id: "c1" })] });
  const { controller } = build({ store });
  await controller.start();
  controller.openDialog("log-call", { caseId: "c1" });
  assert.equal(controller.getState().dialog, "log-call");
  assert.deepEqual(controller.getState().dialogContext, { caseId: "c1" });
  controller.closeDialog();
  assert.equal(controller.getState().dialog, null);
  assert.equal(controller.getState().dialogContext, null);

  controller.openDialog("log-call", { caseId: "c1" });
  controller.navigate("staff");
  assert.equal(controller.getState().dialog, null);
  assert.equal(controller.getState().dialogContext, null);

  controller.openDialog("help");
  assert.equal(controller.getState().dialog, "help");
  assert.equal(controller.getState().dialogContext, null);
  controller.stop();
});

test("a case that is gone only moves a window that was showing it", async () => {
  const store = adminStaffStore({ cases: [sampleCase({ id: "c1" })] });
  const { controller } = build({ store });
  await controller.start();

  // Elsewhere on purpose: the selection is cleared and the screen stays.
  await controller.selectCase("c1", { navigate: false });
  controller.navigate("office-cases");
  store.records.delete("c1");
  await controller.refresh();
  assert.equal(controller.getState().selectedCaseId, null);
  assert.equal(controller.getState().savedCase, null);
  assert.equal(controller.getState().screen, "office-cases");

  // On the case page itself, the page has nothing left to show.
  store.records.set("c1", sampleCase({ id: "c1" }));
  await controller.selectCase("c1");
  assert.equal(controller.getState().screen, "staff-case");
  store.records.delete("c1");
  await controller.refresh();
  assert.equal(controller.getState().selectedCaseId, null);
  assert.equal(controller.getState().screen, "staff");

  // Opening a gone case in place from elsewhere leaves the screen alone too.
  controller.navigate("office-cases");
  await assert.rejects(
    () => controller.selectCase("c1", { navigate: false }),
    (error) => error.code === "NOT_FOUND",
  );
  assert.equal(controller.getState().selectedCaseId, null);
  assert.equal(controller.getState().screen, "office-cases");
  controller.stop();
});

test("a saved case id that no longer exists is forgotten when the window opens", async () => {
  // A window's saved selection outlives its case: the cleanup deleted it, or
  // a reset replaced it. The read answers NOT_FOUND, and nothing is selected.
  const sessionStorage = fakeSession({
    "vitally:client:v1:user-1": JSON.stringify({ screen: "intake", selectedCaseId: "case-gone", formSubstep: "about.you" }),
  });
  const store = fakeStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "draft", revision: 1, answers: {} }],
  });
  const { controller } = build({ store, sessionStorage });
  await controller.start();
  assert.ok(store.calls.includes("getCase:case-gone"), "the saved id was read");
  const state = controller.getState();
  assert.equal(state.selectedCaseId, null);
  assert.equal(state.savedCase, null);
  assert.equal(state.screen, "applications");
  assert.equal(state.error, null, "a gone case is not a failure to report");
  controller.stop();
});

test("the office screens are a staff admin's, and a client falls back home", async () => {
  const shared = fakeSession();
  const admin = build({ store: adminStaffStore(), sessionStorage: shared });
  await admin.controller.start();
  admin.controller.navigate("office-add-case");
  assert.equal(admin.controller.getState().screen, "office-add-case");
  admin.controller.navigate("office-cases");
  assert.equal(admin.controller.getState().screen, "office-cases");
  admin.controller.stop();

  // A reload keeps either one for a staff admin.
  for (const screen of ["office-add-case", "office-cases"]) {
    const store = adminStaffStore();
    const first = build({ store, sessionStorage: shared });
    await first.controller.start();
    first.controller.navigate(screen);
    first.controller.stop();
    const again = build({ store: adminStaffStore(), sessionStorage: shared });
    await again.controller.start();
    assert.equal(again.controller.getState().screen, screen);
    again.controller.stop();
  }

  // A client principal restoring either screen lands on its own home.
  const client = build({
    store: fakeStore({ principal: { userId: "p1", workspaceId: "w1", access: "applicant" } }),
    sessionStorage: shared,
  });
  await client.controller.start();
  assert.equal(client.controller.getState().screen, "applications");
  client.controller.stop();
});

// ---------------------------------------------------------------------------
// Version 2: the draft, withheld invalid values, sub-steps, visits on the
// server, the revealed list and card actions (spec 2026-09-30 §2.5, §3.3–§3.4;
// spec 2026-10-04 §3.1, §3.7, §3.8, §5.2, §6.3).
// ---------------------------------------------------------------------------

// The version-2 server as the fake sees it: a save merges (null clears) and the
// four contact fields go to the case's contact record, never into answers. Like
// the server, it refuses an envelope whose expected revision is not the case's,
// stores the union of the visited sub-steps it is sent, keeps card rows, and
// bumps the revision for every action.
function v2Store({
  answers = {},
  contact = null,
  revision = 1,
  stage = "draft",
  intakeVisited = [],
  documentCards = [],
  others = [],
  season = undefined,
  ...shared
} = {}) {
  const store = fakeStore({
    ...shared,
    cases: [
      {
        id: "case-v2",
        reference: "VT-V2AA-BBBB",
        stage,
        revision,
        intakeVersion: 2,
        ...(season === undefined ? {} : { season }),
        // Consented and signed unless a test says otherwise (add-form-14446-consent).
        answers: { ...CONSENT_14446, ...answers },
        contact,
        intakeVisited,
        documentCards,
      },
      ...others,
    ],
  });
  // Refusals to throw from `act`, one per call, before anything is stored.
  store.refusals = [];
  store.act = async (action) => {
    store.calls.push(`act:${action.type}`);
    store.writes.push(action);
    const failure = store.failNext ?? store.refusals.shift();
    store.failNext = null;
    if (failure) throw failure;
    const record = store.records.get(action.caseId);
    if (action.expectedRevision !== record.revision)
      throw Object.assign(new Error("stale"), { code: "CONFLICT" });
    const next = { ...record, revision: record.revision + 1 };
    if (action.type === "SAVE_ANSWERS") {
      const merged = { ...record.answers };
      let contact = record.contact;
      for (const [id, value] of Object.entries(action.payload.answers)) {
        if (CONTACT_FIELDS[id]) {
          contact = { ...(contact ?? {}), [CONTACT_FIELDS[id]]: value };
          continue;
        }
        if (value === null) delete merged[id];
        else merged[id] = value;
      }
      next.answers = merged;
      next.contact = contact;
      if (action.payload.visited)
        next.intakeVisited = [...new Set([...(record.intakeVisited ?? []), ...action.payload.visited])];
    }
    // The office's best time and note go to the case's contact record; a null clears.
    if (action.type === "UPDATE_CONTACT")
      next.contact = { ...(record.contact ?? {}), ...action.payload };
    const setCard = (slotId, change) => {
      const cards = [...(record.documentCards ?? [])];
      const at = cards.findIndex((card) => card.slotId === slotId);
      const row = { slotId, status: null, groupOverride: null, ...(at >= 0 ? cards[at] : {}), ...change, changedAt: "2026-10-04T12:00:00Z" };
      if (at >= 0) cards[at] = row;
      else cards.push(row);
      next.documentCards = cards;
    };
    if (action.type === "SET_DOCUMENT_CARD")
      setCard(action.payload.slotId, { status: action.payload.status === "not_done" ? null : action.payload.status });
    if (action.type === "SET_DOCUMENT_GROUP")
      setCard(action.payload.slotId, { groupOverride: action.payload.group === "needed" ? "needed" : null });
    store.records.set(action.caseId, next);
    return { actionId: action.actionId, caseId: action.caseId, reference: next.reference, revision: next.revision };
  };
  return store;
}

test("the office's UPDATE_CONTACT leaves the case's contact changed and its revision the store's", async () => {
  const { controller, store } = await openV2({
    answers: { tp_first_name: "Mei" },
    contact: { phone: "2155550101", bestContactTime: ["weekday_evening"], bestContactNote: "After 6 pm." },
    stage: "preparing",
  });
  await controller.runAction("UPDATE_CONTACT", { bestContactTime: ["weekend"] });
  const saved = controller.getState().savedCase;
  assert.deepEqual(saved.contact.bestContactTime, ["weekend"]);
  assert.equal(saved.contact.phone, "2155550101", "the phone is never part of this action");
  assert.equal(saved.contact.bestContactNote, "After 6 pm.", "a key the form did not send is left alone");
  assert.equal(saved.revision, store.records.get("case-v2").revision);
  assert.equal(store.writes.at(-1).type, "UPDATE_CONTACT");
  assert.deepEqual(store.writes.at(-1).payload, { bestContactTime: ["weekend"] });
  controller.stop();
});

// Somebody else's change to the open case: a newer revision of the record,
// then the realtime signal for it.
async function remoteChange(store, change) {
  const record = store.records.get("case-v2");
  store.records.set("case-v2", { ...record, revision: record.revision + 1, ...change });
  await store.handlers.onChange({ table: "cases", caseId: "case-v2" });
}

const offline = () => Object.assign(new Error("offline"), { code: "OFFLINE" });
const chip = (controller) => saveStatus(controller.getState()).replace(/<[^>]+>/g, "").trim();

async function openV2(options = {}) {
  const store = v2Store(options);
  const built = build({ store, sessionStorage: options.sessionStorage, clock: options.clock });
  await built.controller.start();
  await built.controller.selectCase("case-v2");
  return { store, ...built };
}

// A version-2 case whose last save succeeded: the chip reads "Saved".
async function savedV2(answers = { tp_first_name: "Mei" }) {
  const opened = await openV2({ answers: { ...answers, tp_last_name: "Old" } });
  opened.controller.editAnswers({ tp_last_name: "Chen" });
  await opened.controller.saveAnswers();
  assert.equal(opened.controller.getState().saveState, "saved");
  assert.equal(chip(opened.controller), "Saved");
  return opened;
}

test("a version-2 draft takes its contact fields from the case's contact record", async () => {
  const bare = await openV2({ answers: { tp_first_name: "Mei" }, contact: null });
  const draft = bare.controller.getState().draftAnswers;
  assert.deepEqual(draft, { ...CONSENT_14446, tp_first_name: "Mei" });
  for (const id of Object.keys(CONTACT_FIELDS)) assert.equal(Object.hasOwn(draft, id), false, id);
  bare.controller.stop();

  const withContact = await openV2({
    answers: { tp_first_name: "Mei" },
    contact: { phone: "2155550199", spousePhone: null, bestContactTime: ["weekend"], bestContactNote: null },
  });
  assert.deepEqual(withContact.controller.getState().draftAnswers, {
    ...CONSENT_14446,
    tp_first_name: "Mei",
    tp_phone: "2155550199",
    best_contact_time: ["weekend"],
  });
  withContact.controller.stop();
});

test("a version-2 edit keeps structured values and null, and the save carries them with the contact", async () => {
  const { controller, store } = await openV2({
    answers: { tp_first_name: "Mei", tp_middle_name: "Lan", ownerUserId: "forged" },
    contact: { phone: "2155550199", bestContactTime: ["weekend"] },
  });
  assert.equal(Object.hasOwn(controller.getState().draftAnswers, "ownerUserId"), false);
  controller.editAnswers({ tp_middle_name: null });
  assert.equal(controller.getState().draftAnswers.tp_middle_name, null);
  controller.editAnswers({ hh: [{ member_id: "0123456789abcdef0123456789abcdef", first_name: "Xiao" }], best_contact_time: ["weekend", "any_time"], stage: "closed" });
  assert.deepEqual(controller.getState().draftAnswers.hh, [{ member_id: "0123456789abcdef0123456789abcdef", first_name: "Xiao" }]);
  assert.equal(Object.hasOwn(controller.getState().draftAnswers, "stage"), false);
  await controller.saveAnswers();
  const sent = store.writes[0].payload.answers;
  assert.equal(sent.tp_middle_name, null);
  assert.equal(sent.tp_phone, "2155550199");
  assert.deepEqual(sent.best_contact_time, ["weekend", "any_time"]);
  assert.deepEqual(sent.hh, [{ member_id: "0123456789abcdef0123456789abcdef", first_name: "Xiao" }]);
  controller.stop();
});

test("leaving married drops the spouse from every who answer in the same edit", async () => {
  const { controller } = await openV2({
    answers: { marital_status: "married", us_citizen: ["me", "spouse"], on_visa: ["spouse"], pecf: ["none"] },
  });
  controller.editAnswers({ marital_status: "married", disabled: ["spouse"] });
  assert.deepEqual(controller.getState().draftAnswers.disabled, ["spouse"], "still married: nothing is cleared");
  controller.editAnswers({ marital_status: "never_married" });
  const draft = controller.getState().draftAnswers;
  assert.equal(draft.marital_status, "never_married");
  assert.deepEqual(draft.us_citizen, ["me"]);
  assert.deepEqual(draft.pecf, ["none"]);
  for (const id of ["us_citizen", "on_visa", "disabled", "pecf"])
    assert.equal((draft[id] ?? []).includes("spouse"), false, id);
  controller.stop();
});

test("a death year that ends the joint return drops the spouse from the who answers (add-widowed-spouse-rules)", async () => {
  const { controller } = await openV2({
    answers: { marital_status: "widowed", spouse_death_year: "2025", us_citizen: ["me", "spouse"], pecf: ["spouse"] },
  });
  controller.editAnswers({ spouse_death_year: "2020" });
  const draft = controller.getState().draftAnswers;
  assert.deepEqual(draft.us_citizen, ["me"]);
  assert.equal(draft.pecf, null);
  controller.stop();
});

test("a death year with spaces counts as the whole year the save sends (add-widowed-spouse-rules)", async () => {
  const { controller } = await openV2({
    answers: { marital_status: "widowed", spouse_death_year: "2025", us_citizen: ["me", "spouse"] },
  });
  controller.editAnswers({ spouse_death_year: "2020 " });
  assert.deepEqual(controller.getState().draftAnswers.us_citizen, ["me"]);
  controller.stop();
});

test("retyping the death year keeps the spouse (add-widowed-spouse-rules)", async () => {
  const { controller } = await openV2({
    answers: { marital_status: "widowed", spouse_death_year: "2025", us_citizen: ["me", "spouse"] },
    season: 2026, // tax year 2025
  });
  for (const typed of ["", "2", "20", "202", "2025"]) {
    controller.editAnswers({ spouse_death_year: typed });
    assert.deepEqual(controller.getState().draftAnswers.us_citizen, ["me", "spouse"], `after "${typed}"`);
  }
  controller.editAnswers({ spouse_death_year: "2205" });
  assert.deepEqual(controller.getState().draftAnswers.us_citizen, ["me", "spouse"], "an invalid year waits for a whole one");
  // What a move sends from the marital-status page: every answer on it,
  // the unchanged marital status included.
  controller.editAnswers({ marital_status: "widowed", spouse_death_year: "202" });
  assert.deepEqual(controller.getState().draftAnswers.us_citizen, ["me", "spouse"], "a move with an unchanged status keeps the spouse");
  controller.editAnswers({ marital_status: "divorced" });
  assert.deepEqual(controller.getState().draftAnswers.us_citizen, ["me"], "a changed marital status cleans while J is off");
  controller.stop();
});

// The window's active tax year (make-tax-year-follow-season, design D4):
// the open case's season − 1, else the workspace's current season − 1.
const WORKSPACE_2027 = { id: "w1", defaultFollowupPersonId: "person-sam", defaultIntakeVersion: 2, currentSeason: 2027 };
const yearCase = (id, season) => ({
  id,
  reference: `VT-${id.toUpperCase()}`,
  stage: "draft",
  revision: 1,
  intakeVersion: 2,
  season,
  answers: { ...CONSENT_14446 },
  contact: null,
  intakeVisited: [],
  documentCards: [],
});

test("controller sets the tax year before the first render of a loaded case", async () => {
  useTaxYear(null);
  const store = fakeStore({ cases: [yearCase("case-y", null)], workspace: { ...WORKSPACE_2027 } });
  const seen = [];
  let controller = null;
  const built = build({
    store,
    onRender: () => seen.push({ year: activeTaxYear(), open: controller?.getState().savedCase?.id ?? null }),
  });
  controller = built.controller;
  try {
    await controller.start();
    await controller.selectCase("case-y");
    const opened = seen.filter((entry) => entry.open === "case-y");
    assert.ok(opened.length > 0, "the loaded case was drawn");
    assert.deepEqual([...new Set(opened.map((entry) => entry.year))], [2026]);
    assert.equal(activeTaxYear(), 2026, "actions between renders see the case's year");
  } finally {
    controller.stop();
    useTaxYear(null);
  }
});

test("switching cases switches the tax year", async () => {
  useTaxYear(null);
  const store = adminStaffStore({
    cases: [yearCase("case-2026", 2026), yearCase("case-2027", 2027)],
    workspace: { ...WORKSPACE_2027 },
  });
  const seen = [];
  let controller = null;
  // selectCase writes the session after it assigns the case and before it
  // draws: what the year is there, with no render in between.
  const session = fakeSession();
  const writes = [];
  const sessionStorage = {
    ...session,
    setItem: (key, value) => {
      writes.push({ year: activeTaxYear(), open: controller?.getState().savedCase?.id ?? null, renders: seen.length });
      session.setItem(key, value);
    },
  };
  const built = build({
    store,
    sessionStorage,
    onRender: () => seen.push({ year: activeTaxYear(), open: controller?.getState().savedCase?.id ?? null }),
  });
  controller = built.controller;
  try {
    await controller.start();
    await controller.selectCase("case-2026");
    assert.equal(activeTaxYear(), 2025);
    await controller.selectCase("case-2027");
    assert.equal(activeTaxYear(), 2026);
    const years = (id) => [...new Set(seen.filter((entry) => entry.open === id).map((entry) => entry.year))];
    assert.deepEqual(years("case-2026"), [2025]);
    assert.deepEqual(years("case-2027"), [2026]);
    // Back to the 2026 case: the workspace's year (2026) differs from the
    // case's (2025), so only the assignment itself can have set it.
    const mark = seen.length;
    writes.length = 0;
    await controller.selectCase("case-2026");
    const undrawn = writes.filter((entry) => entry.open === "case-2026" && entry.renders === mark);
    assert.ok(undrawn.length > 0, "a session write came between the assignment and the draw");
    assert.deepEqual([...new Set(undrawn.map((entry) => entry.year))], [2025]);
  } finally {
    controller.stop();
    useTaxYear(null);
  }
});

test("a client window loads its workspace; the staff-only follow-ups stay staff-only", async () => {
  useTaxYear(null);
  const store = fakeStore({ cases: [yearCase("case-c", null)], workspace: { ...WORKSPACE_2027 } });
  const { controller } = build({ store });
  try {
    await controller.start();
    assert.ok(store.calls.includes("getWorkspace"));
    const state = controller.getState();
    assert.equal(state.workspace.currentSeason, 2027);
    assert.equal(activeTaxYear(), 2026, "a client with no open case uses the workspace's season");
    // No staff read, no office draft, no dialog.
    for (const call of ["listPeople", "listAssistance", "listLabels", "getClearance"])
      assert.equal(store.calls.includes(call), false, call);
    assert.equal(state.officeDraft, false);
    assert.equal(state.dialog, null);
    // A workspace change re-reads it for the client too.
    const before = store.calls.filter((entry) => entry === "getWorkspace").length;
    store.workspace = { ...WORKSPACE_2027, currentSeason: 2028 };
    await store.handlers.onChange({ table: "workspaces", eventType: "UPDATE", id: "w1" });
    assert.equal(store.calls.filter((entry) => entry === "getWorkspace").length, before + 1);
    assert.equal(controller.getState().workspace.currentSeason, 2028);
    assert.equal(controller.getState().officeDraft, false);
  } finally {
    controller.stop();
    useTaxYear(null);
  }
});

test("a 2027 draft keeps the spouse when 2026 is retyped", async () => {
  useTaxYear(2026);
  const { controller } = await openV2({
    answers: { marital_status: "widowed", spouse_death_year: "2026", us_citizen: ["me", "spouse"] },
    workspace: { ...WORKSPACE_2027 },
  });
  try {
    assert.equal(activeTaxYear(), 2026);
    for (const typed of ["", "2", "20", "202", "2026"]) {
      controller.editAnswers({ spouse_death_year: typed });
      assert.deepEqual(controller.getState().draftAnswers.us_citizen, ["me", "spouse"], `after "${typed}"`);
    }
    assert.equal(spouseShown(controller.getState().draftAnswers), true, "2026 is the tax year: My spouse is offered");
    controller.editAnswers({ spouse_death_year: "2206" });
    assert.deepEqual(controller.getState().draftAnswers.us_citizen, ["me", "spouse"], "an invalid year waits for a whole one");
    controller.editAnswers({ marital_status: "widowed", spouse_death_year: "202" });
    assert.deepEqual(controller.getState().draftAnswers.us_citizen, ["me", "spouse"], "a move with an unchanged status keeps the spouse");
    controller.editAnswers({ marital_status: "divorced" });
    assert.deepEqual(controller.getState().draftAnswers.us_citizen, ["me"], "a changed marital status cleans while J is off");
  } finally {
    controller.stop();
    useTaxYear(null);
  }
});

test("goToSubstep records the sub-step being left, saves a dirty draft, then moves", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" } });
  assert.equal(controller.getState().formSubstep, "before.ready");
  assert.deepEqual(controller.getState().visitedSubsteps, []);
  await controller.goToSubstep("before.service");
  assert.equal(controller.getState().formSubstep, "before.service");
  assert.deepEqual(controller.getState().visitedSubsteps, ["before.ready"]);
  controller.editAnswers({ tp_first_name: "Ming" });
  await controller.goToSubstep("about.address");
  assert.equal(store.writes.length, 2);
  assert.equal(store.writes[1].payload.answers.tp_first_name, "Ming");
  assert.deepEqual(store.writes[1].payload.visited, ["before.ready", "before.service"]);
  assert.equal(controller.getState().formSubstep, "about.address");
  assert.deepEqual(controller.getState().visitedSubsteps, ["before.ready", "before.service"]);
  assert.equal(controller.getState().saveState, "saved");
  assert.equal(controller.getState().dirty, false);
  controller.stop();
});

test("goToSubstep still moves when its save fails", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" } });
  controller.editAnswers({ tp_first_name: "Ming" });
  store.failNext = offline();
  await controller.goToSubstep("about.you");
  assert.equal(controller.getState().formSubstep, "about.you");
  assert.equal(controller.getState().saveState, "failed");
  assert.equal(controller.getState().dirty, true);
  controller.stop();
});

// Holds every `act` until `release()`, so a test can act during a save.
function holdSaves(store) {
  const act = store.act;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  store.actCalls = 0;
  store.act = async (action) => {
    store.actCalls += 1;
    await gate;
    return act(action);
  };
  return () => release();
}

test("a second sub-step change during the first one's save is ignored, so no false conflict", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" } });
  controller.editAnswers({ tp_first_name: "Ming" });
  const release = holdSaves(store);
  const first = controller.goToSubstep("before.service");
  const second = controller.goToSubstep("income.wages");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(store.actCalls, 1, "one SAVE_ANSWERS only");
  release();
  await Promise.all([first, second]);
  assert.equal(store.actCalls, 1);
  assert.equal(controller.getState().formSubstep, "before.service");
  assert.equal(controller.getState().saveState, "saved");
  assert.equal(controller.getState().conflict, null);
  await controller.goToSubstep("income.wages");
  assert.equal(controller.getState().formSubstep, "income.wages", "the guard is gone once the save lands");
  assert.equal(controller.getState().conflict, null);
  controller.stop();
});

test("a sub-step change whose save outlives its case leaves the newly opened case's place alone", async () => {
  const { controller, store } = await openV2({
    answers: { tp_first_name: "Mei" },
    others: [{ id: "case-w", reference: "VT-WWWW-BBBB", stage: "draft", revision: 1, intakeVersion: 2, answers: {} }],
  });
  controller.editAnswers({ tp_first_name: "Ming" });
  const release = holdSaves(store);
  const moving = controller.goToSubstep("income.wages");
  await controller.selectCase("case-w");
  const opened = controller.getState().formSubstep;
  assert.equal(opened, "before.ready");
  release();
  await moving;
  assert.equal(controller.getState().selectedCaseId, "case-w");
  assert.equal(controller.getState().formSubstep, opened);
  controller.stop();
});

test("using the office's values on a version-2 case keeps the four contact fields", async () => {
  const { controller, store } = await openV2({
    answers: { tp_first_name: "Mei" },
    contact: { phone: "2155550199", spousePhone: null, bestContactTime: ["weekend"], bestContactNote: "After six" },
  });
  controller.editAnswers({ tp_first_name: "Ming" });
  store.records.set("case-v2", {
    ...store.records.get("case-v2"),
    revision: 2,
    answers: { tp_first_name: "Lan" },
  });
  await store.handlers.onChange({ table: "cases", caseId: "case-v2" });
  const state = controller.getState();
  assert.equal(state.conflict?.code, "REMOTE_CHANGED");
  assert.equal(Object.hasOwn(state.savedCase.answers, "tp_phone"), false, "the contact is not in answers");
  await controller.reconcileAnswers({
    answers: state.savedCase.answers,
    expectedServerRevision: state.savedCase.revision,
    fromServer: true,
  });
  assert.deepEqual(controller.getState().draftAnswers, {
    tp_first_name: "Lan",
    tp_phone: "2155550199",
    best_contact_time: ["weekend"],
    best_contact_note: "After six",
  });
  assert.equal(controller.getState().conflict, null);
  controller.stop();
});

test("another case starts with no visited sub-steps, nothing revealed and no return", async () => {
  const { controller } = await openV2({
    answers: { tp_first_name: "Mei" },
    others: [{ id: "case-w", reference: "VT-WWWW-BBBB", stage: "draft", revision: 1, intakeVersion: 2, answers: {} }],
  });
  await controller.goToSubstep("about.you");
  controller.editAnswers({ email: "a@" });
  await controller.openForChange("about.address");
  assert.deepEqual(controller.getState().visitedSubsteps, ["before.ready", "about.you"]);
  assert.deepEqual(controller.getState().revealed, ["email"]);
  assert.equal(controller.getState().returnToSummary, true);
  await controller.selectCase("case-w");
  assert.deepEqual(controller.getState().visitedSubsteps, []);
  assert.deepEqual(controller.getState().revealed, []);
  assert.equal(controller.getState().returnToSummary, false);
  assert.equal(controller.getState().formSubstep, "before.ready");
  controller.stop();
});

test("a version-2 save withholds invalid values and trims, and never touches the draft", async () => {
  const { controller, store } = await openV2();
  controller.editAnswers({ tp_first_name: "Mei", email: "a@", addr_zip: " 19107 " });
  await controller.saveAnswers();
  assert.deepEqual(store.writes[0].payload.answers, { ...CONSENT_14446, tp_first_name: "Mei", addr_zip: "19107" });
  const draft = controller.getState().draftAnswers;
  assert.equal(draft.addr_zip, " 19107 ");
  assert.equal(draft.email, "a@");
  controller.stop();
});

test("version-2 dirty means a save would change the server", async () => {
  const { controller } = await savedV2();
  // Valid to invalid: the field is withheld, so nothing would change.
  controller.editAnswers({ email: "a@" });
  assert.equal(controller.getState().dirty, false);
  assert.equal(chip(controller), "Saved");
  controller.revealInvalid("email");
  assert.equal(chip(controller), "1 answer needs checking");
  // Editing an already-invalid value leaves it as it was.
  controller.editAnswers({ email: "a@@" });
  assert.equal(controller.getState().dirty, false);
  // Spaces alone would send the same value.
  controller.editAnswers({ tp_first_name: "Mei " });
  assert.equal(controller.getState().dirty, false);
  assert.equal(controller.getState().editBaseRevision, null);
  assert.equal(controller.getState().saveState, "saved");
  // A real change pins the revision the person was looking at.
  controller.editAnswers({ tp_first_name: "Ming" });
  assert.equal(controller.getState().dirty, true);
  assert.equal(controller.getState().saveState, "unsaved");
  assert.equal(controller.getState().editBaseRevision, 2);
  controller.stop();
});

test("an undo returns to the save state it replaced", async () => {
  const saved = await savedV2();
  saved.controller.editAnswers({ tp_first_name: "Ming" });
  assert.equal(chip(saved.controller), "Unsaved changes");
  saved.controller.editAnswers({ tp_first_name: "Mei" });
  assert.equal(saved.controller.getState().dirty, false);
  assert.equal(saved.controller.getState().saveState, "saved");
  assert.equal(saved.controller.getState().editBaseRevision, null);
  assert.equal(chip(saved.controller), "Saved");
  // With a revealed invalid email in the draft, the undo shows the count.
  saved.controller.editAnswers({ email: "a@" });
  saved.controller.revealInvalid("email");
  saved.controller.editAnswers({ tp_first_name: "Ming" });
  saved.controller.editAnswers({ tp_first_name: "Mei" });
  assert.equal(chip(saved.controller), "1 answer needs checking");
  saved.controller.stop();

  const fresh = await openV2({ answers: { tp_first_name: "Mei" } });
  fresh.controller.editAnswers({ tp_first_name: "Ming" });
  fresh.controller.editAnswers({ tp_first_name: "Mei" });
  assert.equal(fresh.controller.getState().dirty, false);
  assert.equal(fresh.controller.getState().saveState, "idle");
  assert.equal(chip(fresh.controller), "Up to date");
  fresh.controller.stop();
});

test("the pin is cleared on undo, so a later office save is not a false conflict", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" }, revision: 5 });
  controller.editAnswers({ tp_first_name: "Ming" });
  assert.equal(controller.getState().editBaseRevision, 5);
  controller.editAnswers({ tp_first_name: "Mei" });
  assert.equal(controller.getState().dirty, false);
  assert.equal(controller.getState().editBaseRevision, null);
  // The office saves in between.
  store.records.set("case-v2", {
    ...store.records.get("case-v2"),
    revision: 6,
    answers: { tp_first_name: "Mei", tp_last_name: "Chen" },
  });
  await store.handlers.onChange({ table: "cases", caseId: "case-v2" });
  assert.equal(controller.getState().conflict, null);
  assert.equal(controller.getState().draftAnswers.tp_last_name, "Chen");
  controller.editAnswers({ tp_first_name: "Ming" });
  assert.equal(controller.getState().editBaseRevision, 6);
  await controller.saveAnswers();
  assert.equal(store.writes[0].expectedRevision, 6);
  assert.equal(controller.getState().conflict, null);
  assert.equal(controller.getState().saveState, "saved");
  controller.stop();
});

test("after a failed save an undo stays dirty and keeps its pin", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" } });
  controller.editAnswers({ tp_first_name: "Ming" });
  store.failNext = offline();
  await assert.rejects(controller.saveAnswers(), (error) => error.code === "OFFLINE");
  assert.equal(controller.getState().retryable, true);
  controller.editAnswers({ tp_first_name: "Mei" });
  assert.equal(controller.getState().dirty, true);
  assert.equal(controller.getState().editBaseRevision, 1);
  assert.equal(controller.getState().saveState, "failed");
  assert.equal(controller.getState().retryable, false, "the envelope no longer matches");
  assert.equal(await controller.retryLast(), null);
  await controller.saveAnswers();
  assert.equal(store.writes.length, 2);
  assert.equal(store.writes[1].payload.answers.tp_first_name, "Mei");
  assert.equal(store.writes[1].expectedRevision, 1);
  controller.stop();
});

test("local-only differences survive every refresh", async () => {
  const { controller, store } = await openV2();
  controller.editAnswers({ tp_first_name: "Mei", email: "a@", addr_zip: " 19107 " });
  await controller.saveAnswers();
  assert.equal(Object.hasOwn(store.records.get("case-v2").answers, "email"), false);
  assert.equal(store.records.get("case-v2").answers.addr_zip, "19107");
  let draft = controller.getState().draftAnswers;
  assert.equal(draft.email, "a@");
  assert.equal(draft.addr_zip, " 19107 ");
  // Somebody else changes the name.
  store.records.set("case-v2", {
    ...store.records.get("case-v2"),
    revision: 3,
    answers: { ...store.records.get("case-v2").answers, tp_first_name: "Ming" },
  });
  await store.handlers.onChange({ table: "cases", caseId: "case-v2" });
  draft = controller.getState().draftAnswers;
  assert.equal(draft.tp_first_name, "Ming");
  assert.equal(draft.email, "a@");
  assert.equal(draft.addr_zip, " 19107 ");
  controller.stop();
});

test("a retained envelope ignores withheld fields and spaces", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" } });
  controller.editAnswers({ tp_last_name: "Chen", email: "a@" });
  store.failNext = offline();
  await assert.rejects(controller.saveAnswers());
  controller.editAnswers({ email: "b@" });
  assert.equal(controller.getState().retryable, true, "the invalid email was never in the envelope");
  controller.editAnswers({ tp_last_name: "Chen " });
  assert.equal(controller.getState().retryable, true, "spaces alone send the same value");
  await controller.retryLast();
  assert.equal(store.writes.length, 2);
  assert.equal(store.writes[1], store.writes[0], "the identical envelope");
  assert.equal(controller.getState().saveState, "saved");

  controller.editAnswers({ tp_last_name: "Wang" });
  store.failNext = offline();
  await assert.rejects(controller.saveAnswers());
  controller.editAnswers({ tp_first_name: "Ming" });
  assert.equal(controller.getState().retryable, false);
  assert.equal(await controller.retryLast(), null);
  assert.equal(store.writes.length, 3);
  controller.stop();
});

test("the revealed list: typing never adds, a fix or a new case removes", async () => {
  const { controller } = await savedV2();
  controller.editAnswers({ email: "a@" });
  assert.deepEqual(controller.getState().revealed, [], "typing adds nothing");
  assert.equal(chip(controller), "Saved");
  controller.revealInvalid("email");
  assert.deepEqual(controller.getState().revealed, ["email"]);
  controller.revealInvalid("email");
  assert.deepEqual(controller.getState().revealed, ["email"], "added once");
  controller.revealInvalid("tp_first_name");
  assert.deepEqual(controller.getState().revealed, ["email"], "a valid value is never revealed");
  controller.editAnswers({ email: "mei@example.com" });
  assert.deepEqual(controller.getState().revealed, []);
  controller.editAnswers({ email: "a@" });
  assert.deepEqual(controller.getState().revealed, []);
  controller.revealInvalid("email");
  controller.editAnswers({ email: null });
  assert.deepEqual(controller.getState().revealed, [], "empty is not invalid");
  controller.stop();
});

test("leaving a sub-step reveals its invalid answers", async () => {
  const { controller } = await savedV2();
  await controller.goToSubstep("about.you");
  controller.editAnswers({ email: "a@", sp_dob: "1990-02-30" });
  assert.equal(chip(controller), "Saved");
  await controller.goToSubstep("about.address");
  assert.deepEqual(controller.getState().revealed, ["email"], "only the sub-step being left, and only visible questions");
  assert.equal(chip(controller), "1 answer needs checking");
  controller.stop();
});

test("a revealed answer whose question is hidden is not counted, and stays revealed", async () => {
  const { controller, store } = await openV2({ answers: { marital_status: "married" } });
  controller.editAnswers({ sp_dob: "1990-02-30" });
  assert.equal(controller.getState().dirty, false);
  controller.revealInvalid("sp_dob");
  assert.equal(chip(controller), "1 answer needs checking");
  store.records.set("case-v2", {
    ...store.records.get("case-v2"),
    revision: 2,
    answers: { marital_status: "never_married" },
  });
  await store.handlers.onChange({ table: "cases", caseId: "case-v2" });
  assert.equal(controller.getState().draftAnswers.sp_dob, "1990-02-30");
  assert.deepEqual(controller.getState().revealed, ["sp_dob"]);
  assert.equal(chip(controller), "Up to date");
  controller.stop();
});

test("removing a household member renumbers the revealed ids after it", async () => {
  const { controller } = await openV2();
  controller.editAnswers({
    has_household_members: "yes",
    hh: [
      { member_id: "00000000000000000000000000000001", first_name: "An", dob: "2015-02-30" },
      { member_id: "00000000000000000000000000000002", first_name: "Bo", dob: "2016-02-30" },
      { member_id: "00000000000000000000000000000003", first_name: "Cy", dob: "2017-01-01" },
    ],
  });
  controller.revealInvalid("hh[0].dob");
  controller.revealInvalid("hh[1].dob");
  assert.deepEqual(controller.getState().revealed, ["hh[0].dob", "hh[1].dob"]);
  const before = controller.getState().draftAnswers.hh;
  controller.removeMember(0);
  assert.deepEqual(controller.getState().revealed, ["hh[0].dob"]);
  assert.deepEqual(
    controller.getState().draftAnswers.hh.map((member) => member.first_name),
    ["Bo", "Cy"],
  );
  assert.equal(before.length, 3, "the old array is never changed in place");
  controller.removeMember(1);
  controller.removeMember(0);
  assert.deepEqual(controller.getState().revealed, []);
  assert.equal(controller.getState().draftAnswers.hh, null, "no members left reads null");
  controller.stop();
});

test("taking the office's valid value unreveals it", async () => {
  const { controller, store } = await savedV2();
  controller.editAnswers({ email: "a@" });
  controller.revealInvalid("email");
  controller.editAnswers({ tp_first_name: "Ming" });
  const server = { ...store.records.get("case-v2").answers, email: "office@example.com" };
  store.records.set("case-v2", { ...store.records.get("case-v2"), revision: 3, answers: server });
  await store.handlers.onChange({ table: "cases", caseId: "case-v2" });
  assert.equal(controller.getState().conflict?.code, "REMOTE_CHANGED");
  assert.deepEqual(controller.getState().revealed, ["email"]);
  await controller.reconcileAnswers({ answers: server, expectedServerRevision: 3 });
  assert.equal(controller.getState().draftAnswers.email, "office@example.com");
  assert.deepEqual(controller.getState().revealed, []);
  controller.editAnswers({ email: "a@" });
  assert.deepEqual(controller.getState().revealed, []);
  assert.equal(controller.getState().dirty, false);
  assert.equal(chip(controller), "Saved");
  controller.stop();
});

test("the sub-step and the revealed list round-trip through the window state; visits come from the server", async () => {
  const sessionStorage = fakeSession();
  // The fake server holds an invalid email (the real one never would), so the
  // restored id still has something to point at after the case is re-read.
  const first = await openV2({ answers: { email: "a@" }, sessionStorage });
  await first.controller.goToSubstep("about.you");
  await first.controller.goToSubstep("about.address");
  assert.deepEqual(first.controller.getState().revealed, ["email"]);
  const stored = JSON.parse(sessionStorage.raw("vitally:client:v1:user-1"));
  assert.equal(stored.formSubstep, "about.address");
  assert.deepEqual(stored.revealedAnswers, { caseId: "case-v2", ids: ["email"] });
  assert.equal(Object.hasOwn(stored, "visitedSteps"), false);
  first.controller.stop();

  const second = build({ store: first.store, sessionStorage });
  await second.controller.start();
  assert.equal(second.controller.getState().selectedCaseId, "case-v2");
  assert.equal(second.controller.getState().formSubstep, "about.address");
  assert.deepEqual(second.controller.getState().revealed, ["email"]);
  assert.deepEqual(second.controller.getState().visitedSubsteps, ["before.ready", "about.you"]);
  second.controller.stop();

  // A record for another case is not this case's; a stale 4b record and an id
  // the catalogue doesn't have are ignored (the latter lands on the first).
  const other = fakeSession({
    "vitally:client:v1:user-1": JSON.stringify({
      selectedCaseId: "case-v2",
      formSubstep: "old.gone",
      revealedAnswers: { caseId: "case-other", ids: ["email"] },
      visitedSteps: { caseId: "case-v2", steps: [3], revealed: ["email"] },
    }),
  });
  const third = build({ store: first.store, sessionStorage: other });
  await third.controller.start();
  assert.deepEqual(third.controller.getState().revealed, []);
  assert.equal(Object.hasOwn(third.controller.getState(), "visitedSteps"), false);
  assert.equal(third.controller.currentSubstep(), "before.ready");
  third.controller.stop();
});

test("a refusal that names a field is retried once without it", async () => {
  const refusal = (field) => Object.assign(new Error("refused"), { code: "VALIDATION", ...(field ? { field } : {}) });
  const once = await openV2();
  once.controller.editAnswers({ tp_first_name: "Mei", tp_dob: "1980-01-01" });
  once.store.refusals.push(refusal("tp_dob"));
  await once.controller.saveAnswers();
  assert.equal(once.store.writes.length, 2);
  assert.equal(once.store.writes[0].payload.answers.tp_dob, "1980-01-01");
  assert.equal(Object.hasOwn(once.store.writes[1].payload.answers, "tp_dob"), false);
  assert.equal(once.store.writes[1].payload.answers.tp_first_name, "Mei");
  assert.equal(once.store.writes[1].expectedRevision, once.store.writes[0].expectedRevision);
  assert.equal(once.controller.getState().saveState, "saved");
  once.controller.stop();

  const twice = await openV2();
  twice.controller.editAnswers({ tp_first_name: "Mei", tp_dob: "1980-01-01" });
  twice.store.refusals.push(refusal("tp_dob"), refusal("tp_first_name"), refusal("tp_first_name"));
  await assert.rejects(twice.controller.saveAnswers(), (error) => error.code === "VALIDATION");
  assert.equal(twice.store.writes.length, 2, "never a loop");
  assert.equal(twice.controller.getState().saveState, "failed");
  twice.controller.stop();

  const unnamed = await openV2();
  unnamed.controller.editAnswers({ tp_first_name: "Mei" });
  unnamed.store.refusals.push(refusal());
  await assert.rejects(unnamed.controller.saveAnswers(), (error) => error.code === "VALIDATION");
  assert.equal(unnamed.store.writes.length, 1);
  unnamed.controller.stop();
});

// ---------------------------------------------------------------------------
// Sub-steps, visits on the server, revisions that change no answers, card
// actions and the return to the summary (spec 2026-10-04 §3.1, §3.7, §3.8,
// §5.2, §6.3).
// ---------------------------------------------------------------------------

// Every before.* and about.you answer a Done mark needs, tp_phone from the
// contact record.
const BEFORE_AND_YOU = {
  service: "drop_off",
  language: "english",
  tp_first_name: "Mei",
  tp_last_name: "Chen",
  tp_dob: "1980-01-01",
  tp_job_title: "Cook",
};

test("a new case opens at before.ready, and a resumed one at its first unfinished sub-step", async () => {
  const fresh = await openV2();
  assert.equal(fresh.controller.getState().formSubstep, "before.ready");
  assert.equal(fresh.controller.currentSubstep(), "before.ready");
  assert.equal(fresh.controller.getState().returnToSummary, false);
  fresh.controller.stop();

  const resumed = await openV2({
    answers: BEFORE_AND_YOU,
    contact: { phone: "2155550199" },
    intakeVisited: ["before.ready", "before.service", "before.language", "before.virtual", "about.you"],
  });
  assert.equal(resumed.controller.getState().formSubstep, "about.address");
  assert.deepEqual(resumed.controller.getState().visitedSubsteps, [
    "before.ready",
    "before.service",
    "before.language",
    "before.virtual",
    "about.you",
  ]);
  resumed.controller.stop();
});

test("leaving a sub-step with nothing edited saves the visit once, with the answers unchanged", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" } });
  await controller.goToSubstep("before.service");
  assert.equal(store.writes.length, 1);
  assert.equal(store.writes[0].type, "SAVE_ANSWERS");
  assert.equal(store.writes[0].expectedRevision, 1);
  assert.deepEqual(store.writes[0].payload, { answers: { ...CONSENT_14446, tp_first_name: "Mei" }, visited: ["before.ready"] });
  assert.deepEqual(store.records.get("case-v2").intakeVisited, ["before.ready"]);
  assert.equal(controller.getState().dirty, false);
  assert.equal(controller.getState().formSubstep, "before.service");
  controller.stop();
});

test("revisiting already-visited sub-steps with nothing edited sends nothing", async () => {
  const { controller, store } = await openV2({
    answers: { tp_first_name: "Mei" },
    intakeVisited: ["before.ready", "before.service"],
  });
  assert.equal(controller.getState().formSubstep, "before.service");
  await controller.goToSubstep("before.ready");
  await controller.goToSubstep("before.service");
  assert.equal(store.writes.length, 0);
  assert.equal(controller.getState().dirty, false);
  assert.equal(controller.getState().formSubstep, "before.service");
  controller.stop();
});

test("a visited id the catalogue doesn't know is kept but never sent, and never makes the draft dirty", async () => {
  const { controller, store } = await openV2({
    answers: { tp_first_name: "Mei" },
    intakeVisited: ["old.gone"],
  });
  assert.equal(controller.getState().dirty, false);
  assert.ok(controller.getState().visitedSubsteps.includes("old.gone"));
  await controller.goToSubstep("before.service");
  assert.equal(store.writes.length, 1);
  assert.deepEqual(store.writes[0].payload.visited, ["before.ready"]);
  controller.editAnswers({ tp_first_name: "Ming" });
  await controller.saveAnswers();
  assert.deepEqual(store.writes[1].payload.visited, ["before.ready"]);
  controller.stop();
});

test("staff never send visits, and their visits never make the draft dirty", async () => {
  const store = v2Store({ answers: { tp_first_name: "Mei" } });
  const staffPrincipal = {
    userId: "user-9",
    workspaceId: "w1",
    access: "staff",
    personId: "person-admin",
    clearance: { cleared: true, missing: [], capabilities: ["admin"], isAdmin: true, siteCoordinatorName: null },
  };
  store.getPrincipal = async () => staffPrincipal;
  store.listPeople = async () => [{ id: "person-admin", capabilities: ["admin"] }];
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-v2");
  await controller.goToSubstep("before.service");
  assert.equal(store.writes.length, 0);
  assert.equal(controller.getState().dirty, false);
  controller.editAnswers({ tp_first_name: "Ming" });
  await controller.saveAnswers();
  assert.equal(Object.hasOwn(store.writes[0].payload, "visited"), false);
  assert.ok(!("personId" in store.writes[0]));
  controller.stop();
});

test("on a submitted case, visits are never pending and a card mark sends only the card action", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" }, stage: "received" });
  await controller.goToSubstep("about.you");
  assert.ok(controller.getState().visitedSubsteps.includes("before.ready"), "a visit the server lacks");
  assert.equal(controller.getState().dirty, false);
  await controller.setDocumentCard("w2.household", "later");
  assert.deepEqual(
    store.writes.map((write) => write.type),
    ["SET_DOCUMENT_CARD"],
  );
  assert.deepEqual(store.writes[0].payload, { slotId: "w2.household", status: "later" });
  assert.equal(store.writes[0].expectedRevision, 1);
  assert.ok(!("personId" in store.writes[0]));
  assert.equal(controller.getState().savedCase.documentCards[0].status, "later");
  assert.equal(controller.getState().dirty, false);
  controller.stop();
});

test("two tabs: a submit elsewhere while only visits are unsaved takes the newer case, and a card mark goes through", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" } });
  store.failNext = offline();
  await controller.goToSubstep("before.service");
  assert.equal(controller.getState().dirty, true, "the visit is unsaved");
  // Tab B submits.
  await remoteChange(store, { stage: "received" });
  let state = controller.getState();
  assert.equal(state.conflict, null);
  assert.equal(state.savedCase.stage, "received");
  assert.equal(state.dirty, false);
  assert.equal(state.editBaseRevision, null);
  assert.deepEqual(state.visitedSubsteps, [], "the server's visits, the unsent one dropped");
  assert.equal(state.retryable, false, "the visits' envelope can no longer be sent");
  await controller.setDocumentCard("w2.household", "none");
  state = controller.getState();
  assert.deepEqual(
    store.writes.map((write) => write.type),
    ["SAVE_ANSWERS", "SET_DOCUMENT_CARD"],
  );
  assert.equal(store.writes[1].expectedRevision, 2);
  assert.equal(state.conflict, null);
  assert.equal(state.error, null);
  controller.stop();
});

test("§3.8 (a): a newer revision that changes no answers moves the pin and keeps the typing", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" } });
  controller.editAnswers({ tp_first_name: "Ming" });
  assert.equal(controller.getState().editBaseRevision, 1);
  await remoteChange(store, {
    documentCards: [{ slotId: "w2.household", status: "later", groupOverride: null, changedAt: "2026-10-04T12:00:00Z" }],
  });
  const state = controller.getState();
  assert.equal(state.conflict, null);
  assert.equal(state.editBaseRevision, 2);
  assert.equal(state.dirty, true);
  assert.equal(state.saveState, "unsaved");
  assert.equal(state.draftAnswers.tp_first_name, "Ming");
  assert.equal(state.savedCase.documentCards.length, 1);
  await controller.saveAnswers();
  assert.equal(store.writes[0].expectedRevision, 2);
  assert.equal(controller.getState().saveState, "saved");
  assert.equal(store.records.get("case-v2").answers.tp_first_name, "Ming");
  controller.stop();
});

test("§3.8 (b): a newer revision that changes an answer while answers are unsaved is a conflict", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" } });
  controller.editAnswers({ tp_first_name: "Ming" });
  await remoteChange(store, { answers: { tp_first_name: "Mei", addr_city: "Philadelphia" } });
  const state = controller.getState();
  assert.equal(state.conflict?.code, "REMOTE_CHANGED");
  assert.equal(state.conflict.baseRevision, 1);
  assert.equal(state.conflict.serverRevision, 2);
  assert.equal(state.editBaseRevision, 1);
  assert.equal(state.draftAnswers.tp_first_name, "Ming");
  assert.equal(Object.hasOwn(state.draftAnswers, "addr_city"), false);
  // A later answer-free revision does not clear a conflict already raised.
  await remoteChange(store, { documentCards: [{ slotId: "w2.household", status: "none", groupOverride: null }] });
  assert.equal(controller.getState().conflict?.code, "REMOTE_CHANGED");
  assert.equal(controller.getState().editBaseRevision, 1);
  controller.stop();
});

test("§3.8 (c): with only visits unsaved, a newer revision's answers are taken and the visits still sent", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" } });
  store.failNext = offline();
  await controller.goToSubstep("before.service");
  assert.equal(controller.getState().dirty, true);
  await remoteChange(store, { answers: { tp_first_name: "Mei", addr_city: "Philadelphia" } });
  let state = controller.getState();
  assert.equal(state.conflict, null);
  assert.equal(state.draftAnswers.addr_city, "Philadelphia");
  assert.deepEqual(state.visitedSubsteps, ["before.ready"]);
  assert.equal(state.editBaseRevision, 2);
  assert.equal(state.dirty, true);
  await controller.saveAnswers();
  const sent = store.writes.at(-1);
  assert.equal(sent.expectedRevision, 2);
  assert.deepEqual(sent.payload.visited, ["before.ready"]);
  assert.equal(sent.payload.answers.addr_city, "Philadelphia");
  state = controller.getState();
  assert.equal(state.saveState, "saved");
  assert.equal(state.dirty, false);
  assert.deepEqual(store.records.get("case-v2").intakeVisited, ["before.ready"]);
  controller.stop();
});

test("§3.8 (d): a stage change while answers are unsaved is handled as today", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" } });
  controller.editAnswers({ tp_first_name: "Ming" });
  await remoteChange(store, { stage: "received" });
  const state = controller.getState();
  assert.equal(state.conflict?.code, "REMOTE_CHANGED");
  assert.equal(state.editBaseRevision, 1, "never re-pinned");
  assert.equal(state.savedCase.stage, "received");
  assert.equal(state.draftAnswers.tp_first_name, "Ming");
  controller.stop();
});

test("a card action saves a dirty draft first, and a failed save stops it", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" } });
  controller.editAnswers({ tp_first_name: "Ming" });
  await controller.setDocumentCard("w2.household", "later");
  assert.deepEqual(
    store.writes.map((write) => [write.type, write.expectedRevision]),
    [
      ["SAVE_ANSWERS", 1],
      ["SET_DOCUMENT_CARD", 2],
    ],
  );
  assert.equal(controller.getState().conflict, null);
  assert.equal(controller.getState().dirty, false);
  controller.stop();

  const failing = await openV2({ answers: { tp_first_name: "Mei" } });
  failing.controller.editAnswers({ tp_first_name: "Ming" });
  failing.store.failNext = offline();
  assert.equal(await failing.controller.setDocumentCard("w2.household", "later"), null);
  assert.deepEqual(
    failing.store.writes.map((write) => write.type),
    ["SAVE_ANSWERS"],
  );
  assert.equal(failing.controller.getState().saveState, "failed");
  assert.equal(failing.controller.getState().error?.code, "OFFLINE");
  failing.controller.stop();
});

test("a card's group is moved through the same path", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" }, stage: "received" });
  await controller.setDocumentGroup("w2.household", "needed");
  assert.equal(store.writes.length, 1);
  assert.equal(store.writes[0].type, "SET_DOCUMENT_GROUP");
  assert.deepEqual(store.writes[0].payload, { slotId: "w2.household", group: "needed" });
  assert.equal(controller.getState().savedCase.documentCards[0].groupOverride, "needed");
  controller.stop();
});

test("a rail step collapses and expands in one change each", async () => {
  const { controller, renders } = await openV2({ answers: { tp_first_name: "Mei" } });
  await controller.goToSubstep("about.you");
  controller.togglePanel("rail-open:about");
  let before = renders.count;
  controller.setRailExpanded("about", false);
  assert.equal(renders.count, before + 1);
  let panels = controller.getState().openPanels;
  assert.ok(panels.includes("rail-shut:about"));
  assert.equal(panels.includes("rail-open:about"), false);
  before = renders.count;
  controller.setRailExpanded("about", true);
  assert.equal(renders.count, before + 1);
  panels = controller.getState().openPanels;
  assert.ok(panels.includes("rail-open:about"));
  assert.equal(panels.includes("rail-shut:about"), false);
  assert.equal(panels.filter((name) => name.endsWith(":about")).length, 1);
  controller.stop();
});

test("Expand all and Collapse all set every summary section in one change", async () => {
  const { controller, renders } = await openV2({ answers: { tp_first_name: "Mei" } });
  controller.togglePanel("rail-open:about");
  controller.togglePanel("summary-shut:about");
  let before = renders.count;
  controller.setSummaryShut(["about", "income", "documents"]);
  assert.equal(renders.count, before + 1);
  assert.deepEqual(controller.getState().openPanels, [
    "rail-open:about", "summary-shut:about", "summary-shut:income", "summary-shut:documents",
  ]);
  before = renders.count;
  controller.setSummaryShut([]);
  assert.equal(renders.count, before + 1);
  assert.deepEqual(controller.getState().openPanels, ["rail-open:about"]);
  controller.stop();
});

// A complete, valid draft: the sample's answers, with its contact fields in the
// case's contact record, where the server keeps them.
function completeV2() {
  const { tp_phone, sp_phone, best_contact_time, best_contact_note, ...answers } = makeSampleAnswers();
  return {
    answers,
    contact: {
      phone: tp_phone ?? null,
      spousePhone: sp_phone ?? null,
      bestContactTime: best_contact_time ?? null,
      bestContactNote: best_contact_note ?? null,
    },
  };
}

test("Change sets a return to the summary; Back to summary or a rail jump clears it", async () => {
  const { controller } = await openV2(completeV2());
  await controller.openForChange("about.address");
  assert.equal(controller.getState().formSubstep, "about.address");
  assert.equal(controller.getState().returnToSummary, true);
  await controller.backToSummary();
  assert.equal(controller.getState().formSubstep, "review.summary");
  assert.equal(controller.getState().returnToSummary, false);
  await controller.openForChange("about.address");
  await controller.goToSubstep("about.you");
  assert.equal(controller.getState().returnToSummary, false);
  await controller.openForChange("about.address");
  await controller.moveSubstep(1);
  assert.equal(controller.getState().returnToSummary, false);
  controller.stop();
});

test("moveSubstep goes to the next or previous visible sub-step and does nothing at either end", async () => {
  const { controller, store } = await openV2({ answers: { marital_status: "never_married" } });
  await controller.moveSubstep(-1);
  assert.equal(controller.getState().formSubstep, "before.ready");
  assert.equal(store.writes.length, 0, "nothing left, nothing visited");
  assert.deepEqual(controller.getState().visitedSubsteps, []);
  await controller.moveSubstep(1);
  assert.equal(controller.getState().formSubstep, "before.service");
  await controller.goToSubstep("about.marital");
  await controller.moveSubstep(1);
  assert.equal(controller.getState().formSubstep, "about.sign", "the hidden spouse sub-step is skipped");
  // With alerts the form ends at 9.1: Continue there goes nowhere and sends nothing.
  await controller.goToSubstep("review.submit");
  assert.equal(controller.getState().formSubstep, "review.check");
  const writes = store.writes.length;
  await controller.moveSubstep(1);
  assert.equal(controller.getState().formSubstep, "review.check");
  assert.equal(store.writes.length, writes);
  controller.stop();
});

test("the review gate: only Continue on 9.2 earns 9.3, and an alert sends 9.2 and 9.3 back to 9.1", async () => {
  const { controller, store } = await openV2(completeV2());
  assert.deepEqual(reviewAlerts(controller.getState().draftAnswers), []);
  await controller.goToSubstep("review.submit");
  assert.equal(controller.getState().formSubstep, "review.summary", "9.3 before Continue on 9.2");
  // Leaving 9.2 by a rail jump or a Change link earns nothing.
  await controller.goToSubstep("about.you");
  await controller.goToSubstep("review.summary");
  await controller.openForChange("about.address");
  await controller.backToSummary();
  assert.equal(controller.getState().formSubstep, "review.summary");
  assert.equal(controller.getState().visitedSubsteps.includes("review.submit"), false);
  // Continue does, and the move's save sends the visit.
  await controller.moveSubstep(1);
  assert.equal(controller.getState().formSubstep, "review.submit");
  assert.ok(controller.getState().visitedSubsteps.includes("review.submit"));
  assert.ok(store.records.get("case-v2").intakeVisited.includes("review.submit"), "the earned visit was not saved");
  // An alert: 9.3 resolves to 9.1, and Continue there does nothing.
  controller.editAnswers({ addr_city: null });
  assert.equal(controller.currentSubstep(), "review.check");
  const writes = store.writes.length;
  await controller.moveSubstep(1);
  assert.equal(controller.currentSubstep(), "review.check");
  assert.equal(store.writes.length, writes, "a blocked Continue sent something");
  // "Back to summary" lands on 9.1 too.
  await controller.backToSummary();
  assert.equal(controller.currentSubstep(), "review.check");
  // The fix brings both back: 9.3 without another Continue.
  controller.editAnswers({ addr_city: "Philadelphia" });
  await controller.goToSubstep("review.submit");
  assert.equal(controller.currentSubstep(), "review.submit");
  controller.stop();
});

test("Continue moves from where the form is shown: a stored review.submit with no visit shows 9.2, and Continue earns 9.3", async () => {
  // The first window earns 9.3, which leaves review.submit in its window state.
  const shared = fakeSession();
  const first = await openV2({ ...completeV2(), sessionStorage: shared });
  await first.controller.goToSubstep("review.summary");
  await first.controller.moveSubstep(1);
  assert.equal(first.controller.getState().formSubstep, "review.submit");
  first.controller.stop();
  // A reload whose record lacks the visit (the Continue's save never landed):
  // the window state still says review.submit.
  const { controller, store } = await openV2({ ...completeV2(), sessionStorage: shared });
  assert.equal(controller.getState().formSubstep, "review.submit");
  assert.equal(controller.getState().visitedSubsteps.includes("review.submit"), false);
  assert.equal(controller.currentSubstep(), "review.summary");
  await controller.moveSubstep(1);
  assert.equal(controller.currentSubstep(), "review.submit");
  assert.equal(controller.getState().formSubstep, "review.submit");
  assert.ok(controller.getState().visitedSubsteps.includes("review.submit"));
  assert.ok(store.records.get("case-v2").intakeVisited.includes("review.submit"), "the earned visit was not saved");
  controller.stop();
});

test("guardSubmit: a Submit pressed on a stale page with an alert reveals it and goes to 9.1, sending nothing", async () => {
  const { controller, store } = await openV2(completeV2());
  await controller.goToSubstep("review.summary");
  await controller.moveSubstep(1);
  controller.togglePanel("confirmed");
  assert.equal(controller.currentSubstep(), "review.submit");
  // A clean draft passes, and the guard moves nothing.
  assert.equal(await controller.guardSubmit(), true);
  assert.equal(controller.currentSubstep(), "review.submit");
  // A missing answer alone is refused too: the guard checks the review alerts, not only invalid answers.
  controller.editAnswers({ addr_city: null });
  assert.equal(await controller.guardSubmit(), false);
  assert.equal(controller.getState().formSubstep, "review.check");
  controller.editAnswers({ addr_city: "Philadelphia" });
  await controller.goToSubstep("review.submit");
  assert.equal(controller.currentSubstep(), "review.submit");
  // The draft changes under a page already drawn: an invalid email and no city.
  controller.editAnswers({ email: "a@", addr_city: null });
  assert.equal(await controller.guardSubmit(), false);
  assert.equal(controller.getState().formSubstep, "review.check");
  assert.ok(controller.getState().revealed.includes("email"), "the invalid email was not revealed");
  const record = store.records.get("case-v2");
  assert.equal(record.stage, "draft", "the guard submitted");
  assert.notEqual(record.answers.email, "a@", "an invalid email reached the server");
  controller.stop();
});

test("currentSubstep resolves a place the draft has hidden to the next visible one", async () => {
  const { controller } = await openV2({ answers: { marital_status: "married" } });
  await controller.goToSubstep("about.spouse");
  assert.equal(controller.currentSubstep(), "about.spouse");
  controller.editAnswers({ marital_status: "never_married" });
  assert.equal(controller.getState().formSubstep, "about.spouse");
  assert.equal(controller.currentSubstep(), "about.sign");
  controller.stop();
});

test("an undo after a failed save stays Not saved, keeps its pin, and the next save sends the undone value", async () => {
  // An edit, a failed save, an undo.
  const edited = await savedV2();
  edited.controller.editAnswers({ tp_first_name: "Ming" });
  edited.store.failNext = offline();
  await assert.rejects(edited.controller.saveAnswers());
  edited.controller.editAnswers({ tp_first_name: "Mei" });
  assert.match(chip(edited.controller), /^Not saved\./);
  assert.equal(edited.controller.getState().dirty, true);
  await edited.controller.saveAnswers();
  assert.equal(edited.store.writes.at(-1).payload.answers.tp_first_name, "Mei");
  edited.controller.stop();

  // A failed clean save, then an edit and its undo: the failed save may have
  // landed, so the undo goes back to Not saved, not to Saved.
  const clean = await savedV2();
  clean.store.failNext = offline();
  await assert.rejects(clean.controller.saveAnswers());
  assert.equal(clean.controller.getState().dirty, false);
  clean.controller.editAnswers({ tp_first_name: "Ming" });
  assert.equal(clean.controller.getState().saveState, "unsaved");
  assert.equal(clean.controller.getState().editBaseRevision, 2);
  clean.controller.editAnswers({ tp_first_name: "Mei" });
  let state = clean.controller.getState();
  assert.equal(state.saveState, "failed");
  assert.equal(state.dirty, true);
  assert.equal(state.editBaseRevision, 2);
  assert.equal(state.retryable, false);
  assert.match(chip(clean.controller), /^Not saved\./);
  await clean.controller.saveAnswers();
  const sent = clean.store.writes.at(-1);
  assert.equal(sent.payload.answers.tp_first_name, "Mei");
  assert.equal(sent.expectedRevision, 2);
  state = clean.controller.getState();
  assert.equal(state.saveState, "saved");
  assert.equal(state.dirty, false);
  clean.controller.stop();
});

test("reconciling to the server's own answers leaves the form not dirty", async () => {
  const { controller, store } = await savedV2();
  controller.editAnswers({ tp_first_name: "Ming" });
  await remoteChange(store, { answers: { ...store.records.get("case-v2").answers, tp_last_name: "Wang" } });
  assert.equal(controller.getState().conflict?.code, "REMOTE_CHANGED");
  await controller.reconcileAnswers({ answers: {}, expectedServerRevision: 3, fromServer: true });
  let state = controller.getState();
  assert.equal(state.draftAnswers.tp_last_name, "Wang");
  assert.equal(state.draftAnswers.tp_first_name, "Mei");
  assert.equal(state.dirty, false);
  assert.equal(state.editBaseRevision, null);
  assert.equal(state.conflict, null);
  assert.equal(state.saveState, "saved");
  assert.equal(chip(controller), "Saved");

  // Keeping one's own edits is still a change to save, pinned at the newest.
  controller.editAnswers({ tp_first_name: "Ming" });
  await remoteChange(store, { answers: { ...store.records.get("case-v2").answers, tp_last_name: "Lee" } });
  await controller.reconcileAnswers({
    answers: controller.getState().draftAnswers,
    expectedServerRevision: 4,
  });
  state = controller.getState();
  assert.equal(state.dirty, true);
  assert.equal(state.editBaseRevision, 4);
  assert.equal(state.saveState, "unsaved");
  controller.stop();
});

test("every household member in the draft has a member id", async () => {
  const { controller, store } = await openV2({
    answers: { has_household_members: "yes", hh: [{ first_name: "Bo" }] },
  });
  // From the server: an id is given, and the same one survives a refresh.
  const fromServer = controller.getState().draftAnswers.hh[0].member_id;
  assert.ok(isMemberId(fromServer));
  await remoteChange(store, { answers: { has_household_members: "yes", hh: [{ first_name: "Bo" }], addr_city: "Philadelphia" } });
  assert.equal(controller.getState().draftAnswers.hh[0].member_id, fromServer);

  // An edit: a new member, an invalid id and a shared id all get their own.
  controller.editAnswers({
    hh: [
      { member_id: fromServer, first_name: "Bo" },
      { first_name: "A" },
      { member_id: "x", first_name: "C" },
      { member_id: fromServer, first_name: "D" },
    ],
  });
  const members = controller.getState().draftAnswers.hh;
  assert.equal(members[0].member_id, fromServer);
  assert.ok(members.every((member) => isMemberId(member.member_id)));
  assert.equal(new Set(members.map((member) => member.member_id)).size, 4);
  const ids = members.map((member) => member.member_id);
  controller.editAnswers({ tp_first_name: "Mei" });
  assert.deepEqual(controller.getState().draftAnswers.hh.map((member) => member.member_id), ids, "stable across edits");
  await controller.saveAnswers();
  assert.deepEqual(store.writes.at(-1).payload.answers.hh.map((member) => member.member_id), ids, "the household is sent, not withheld");
  controller.stop();

  const simple = await openV2();
  simple.controller.editAnswers({ hh: [{ first_name: "A" }] });
  assert.ok(isMemberId(simple.controller.getState().draftAnswers.hh[0].member_id));
  simple.controller.stop();
});

// The household's controls as the page renders them, read back the way
// `readForm` (empty cards dropped) and `readField` (kept) read the DOM: each
// <input data-control> as a descriptor, the hidden member id included.
function householdControls(members) {
  const html = renderQuestion(findQuestion(2, "hh"), members, { answers: { has_household_members: "yes", hh: members } });
  return [...html.matchAll(/<input\b[^>]*\bdata-control\b[^>]*>/g)].map(([tag]) => {
    const attr = (name) => tag.match(new RegExp(`\\s${name}="([^"]*)"`))?.[1];
    const descriptor = { q: attr("data-q"), type: attr("type"), value: attr("value") ?? "", checked: /\schecked\b/.test(tag) };
    if (attr("data-member") !== undefined) descriptor.member = Number(attr("data-member"));
    if (attr("data-sub") !== undefined) descriptor.sub = attr("data-sub");
    if (attr("data-date-part") !== undefined) descriptor.part = attr("data-date-part");
    return descriptor;
  });
}

// Task 2 of cleanup-v2-correctness, "not reproduced": `withMemberIds` gives an
// id-less member the id the previous draft had at the same index, so a card
// mark (`ssn.hh.<id>`) would move to whoever arrived there. No path in the app
// produces an id-less member at a shifted index; this pins each one: the mark
// on An's card stays on An or on nobody, never on another person.
// The page's fictional details (app.mjs `fictional` and the office's
// `fillAssistedIntake`): the seed starts again at 1 on every page load and the
// sample's member id is fixed by the seed. After a remove and a reload, a fill
// must not bring back a removed person's id, or the regenerated person takes
// over that person's card marks.
test("fictional details after a reload never reuse a removed member's id or inherit its card marks", async () => {
  for (const replaceEverything of [false, true]) {
    const store = v2Store({ answers: { tp_first_name: "Mei" } });
    const sessionStorage = fakeSession();
    const page = async () => {
      const built = build({ store, sessionStorage });
      await built.controller.start();
      await built.controller.selectCase("case-v2");
      return built.controller;
    };
    const fill = (controller) => {
      const draft = controller.getState().draftAnswers;
      const sample = makeSampleAnswers({ seed: 1, married: draft.marital_status === "married" });
      controller.editAnswers(fictionalAnswers(draft, sample, { replaceEverything }));
    };
    const laterOnHousehold = (controller) =>
      cardsFor(controller.getState().draftAnswers, controller.getState().savedCase.documentCards).filter(
        (card) => card.ruleId === "ssn" && card.owner.startsWith("hh.") && card.status === "later",
      );

    let controller = await page();
    fill(controller);
    await controller.saveAnswers();
    const first = controller.getState().draftAnswers.hh[0].member_id;
    await controller.setDocumentCard(`ssn.hh.${first}`, "later");
    assert.equal(laterOnHousehold(controller).length, 1);
    controller.removeMember(0);
    await controller.saveAnswers();
    assert.equal(controller.getState().draftAnswers.hh, null);
    controller.stop();

    // A reload: the page's seed starts again.
    controller = await page();
    fill(controller);
    const again = controller.getState().draftAnswers.hh[0].member_id;
    assert.ok(isMemberId(again));
    assert.notEqual(again, first, `replaceEverything ${replaceEverything}: the removed person's id came back`);
    assert.deepEqual(laterOnHousehold(controller), [], "the new person starts with no marks");
    controller.stop();
  }
});

// The fill gives generated members fresh ids; members already in the draft
// keep theirs, and the sample's own ids stay fixed by the seed.
test("fictional details give generated household members fresh ids and leave the draft's own alone", () => {
  const sample = makeSampleAnswers({ seed: 1 });
  const fixed = sample.hh[0].member_id;
  const fresh = ["000000000000000000000000000000f1", "000000000000000000000000000000f2"];
  const newId = () => fresh.shift();
  assert.equal(fictionalAnswers({}, sample, { newId }).hh[0].member_id, "000000000000000000000000000000f1");
  assert.equal(fictionalAnswers({ tp_first_name: "Mei" }, sample, { replaceEverything: true, newId }).hh[0].member_id, "000000000000000000000000000000f2");
  assert.equal(sample.hh[0].member_id, fixed, "the sample is never changed in place");
  assert.equal(makeSampleAnswers({ seed: 1 }).hh[0].member_id, fixed, "still fixed by the seed");
  const own = [{ member_id: "000000000000000000000000000000a1", first_name: "An" }];
  assert.equal(fictionalAnswers({ hh: own }, sample, { newId: () => assert.fail("no id for a kept household") }).hh, own);
});

test("a household member's card mark stays with that person on every path that changes the household", async () => {
  const A = "000000000000000000000000000000a1";
  const B = "000000000000000000000000000000b2";
  const household = [
    { member_id: A, first_name: "An", last_name: "Lee" },
    { member_id: B, first_name: "Bo", last_name: "Lee" },
  ];
  const documentCards = [{ slotId: `ssn.hh.${A}`, status: "later", groupOverride: null, changedAt: "2026-10-04T12:00:00Z" }];
  const marked = (controller) =>
    cardsFor(controller.getState().draftAnswers, documentCards)
      .filter((card) => card.ruleId === "ssn" && card.status === "later")
      .map((card) => card.ownerLine.en);
  const ids = (controller) => controller.getState().draftAnswers.hh?.map((member) => member.member_id) ?? null;
  const open = () => openV2({ answers: { has_household_members: "yes", hh: household }, documentCards });

  // Opening: the server's ids are the draft's.
  let { controller, store, sessionStorage } = await open();
  assert.deepEqual(ids(controller), [A, B]);
  assert.deepEqual(marked(controller), ["An Lee"]);

  // The form read: every rendered card carries its hidden id, so An's emptied
  // card is dropped (readForm) and Bo arrives at index 0 with Bo's own id.
  const emptied = householdControls([{ member_id: A }, household[1]]);
  assert.equal(emptied.filter((d) => d.sub === "member_id").length, 2, "one hidden id per card");
  const read = valuesFromControls(emptied);
  assert.deepEqual(read.hh.map((member) => member.member_id), [B]);
  controller.editAnswers(read);
  assert.deepEqual(ids(controller), [B]);
  assert.deepEqual(marked(controller), []);
  // readField keeps the empty card, id and all.
  controller.editAnswers(valuesFromControls(householdControls(household), { keepEmptyMembers: true }));
  assert.deepEqual(ids(controller), [A, B]);
  assert.deepEqual(marked(controller), ["An Lee"]);
  controller.stop();

  // Remove, then add (the page's add: a fresh id): nobody inherits An's.
  ({ controller } = await open());
  controller.removeMember(0);
  assert.deepEqual(ids(controller), [B]);
  controller.editAnswers({ hh: [...controller.getState().draftAnswers.hh, { member_id: newMemberId() }] });
  assert.equal(ids(controller)[0], B);
  assert.ok(isMemberId(ids(controller)[1]) && ![A, B].includes(ids(controller)[1]));
  assert.deepEqual(marked(controller), []);
  controller.stop();

  // Fictional details, as the controller sees them: filling the blanks keeps
  // the household and its marks; replacing everything puts in the example's
  // member, a different person with no marks. (The page's fresh ids for
  // generated members are pinned in the fictionalAnswers test above.)
  ({ controller } = await open());
  const generated = makeSampleAnswers({ seed: 1 });
  controller.editAnswers(fillBlankAnswers(controller.getState().draftAnswers, generated));
  assert.deepEqual(ids(controller), [A, B]);
  controller.editAnswers({ ...generated });
  assert.deepEqual(ids(controller), [generated.hh[0].member_id]);
  assert.ok(![A, B].includes(generated.hh[0].member_id));
  assert.deepEqual(marked(controller), []);
  controller.stop();

  // Reconcile: the office's side comes with the server's ids; one's own side
  // with the draft's.
  ({ controller, store } = await open());
  controller.editAnswers({ tp_first_name: "Mei" });
  await remoteChange(store, { answers: { has_household_members: "yes", hh: [household[1]] } });
  assert.equal(controller.getState().conflict?.code, "REMOTE_CHANGED");
  await controller.reconcileAnswers({ answers: {}, expectedServerRevision: store.records.get("case-v2").revision, fromServer: true });
  assert.deepEqual(ids(controller), [B]);
  assert.deepEqual(marked(controller), []);
  controller.editAnswers({ tp_first_name: "Mei", hh: household });
  await remoteChange(store, { answers: { has_household_members: "yes", hh: [household[1]], tp_first_name: "Lan" } });
  await controller.reconcileAnswers({
    answers: controller.getState().draftAnswers,
    expectedServerRevision: store.records.get("case-v2").revision,
  });
  assert.deepEqual(ids(controller), [A, B]);
  assert.deepEqual(marked(controller), ["An Lee"]);
  controller.stop();

  // Restoring a session: no answer is kept in the window, so the draft is the
  // server's again, ids and all.
  ({ controller, store, sessionStorage } = await open());
  controller.removeMember(0);
  controller.stop();
  for (const key of sessionStorage.keys()) assert.ok(!sessionStorage.raw(key).includes(B), key);
  const restored = build({ store, sessionStorage });
  await restored.controller.start();
  await restored.controller.selectCase("case-v2");
  assert.deepEqual(ids(restored.controller), [A, B]);
  assert.deepEqual(marked(restored.controller), ["An Lee"]);
  restored.controller.stop();
});

test("§3.8: after a failed save of an answer and its undo, a newer revision's answers are a choice, not taken", async () => {
  // The failed save may have landed: the newer revision may be that very
  // edit, which the person undid. Taking it silently would bring it back.
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" } });
  controller.editAnswers({ tp_first_name: "Ming" });
  store.failNext = offline();
  await controller.goToSubstep("before.service");
  controller.editAnswers({ tp_first_name: "Mei" });
  assert.equal(controller.getState().dirty, true);
  await remoteChange(store, { answers: { tp_first_name: "Ming" } });
  const state = controller.getState();
  assert.equal(state.conflict?.code, "REMOTE_CHANGED");
  assert.equal(state.draftAnswers.tp_first_name, "Mei");
  controller.stop();
});

test("a card mark and a sub-step change share one save at a time", async () => {
  // A mark during a sub-step change's save is ignored: no second save.
  const first = await openV2({ answers: { tp_first_name: "Mei" } });
  first.controller.editAnswers({ tp_first_name: "Ming" });
  let release = holdSaves(first.store);
  const moving = first.controller.goToSubstep("before.service");
  const marking = first.controller.setDocumentCard("w2.household", "later");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(first.store.actCalls, 1, "one SAVE_ANSWERS only");
  release();
  const [, marked] = await Promise.all([moving, marking]);
  assert.equal(marked, null);
  assert.deepEqual(first.store.writes.map((write) => write.type), ["SAVE_ANSWERS"]);
  assert.equal(first.controller.getState().formSubstep, "before.service");
  assert.equal(first.controller.getState().conflict, null);
  assert.equal(first.controller.getState().error, null);
  first.controller.stop();

  // A sub-step change during a mark's pre-save is ignored the same way.
  const second = await openV2({ answers: { tp_first_name: "Mei" } });
  second.controller.editAnswers({ tp_first_name: "Ming" });
  release = holdSaves(second.store);
  const marking2 = second.controller.setDocumentCard("w2.household", "later");
  const moving2 = second.controller.goToSubstep("about.you");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(second.store.actCalls, 1, "one SAVE_ANSWERS only");
  release();
  await Promise.all([marking2, moving2]);
  assert.deepEqual(
    second.store.writes.map((write) => [write.type, write.expectedRevision]),
    [
      ["SAVE_ANSWERS", 1],
      ["SET_DOCUMENT_CARD", 2],
    ],
  );
  assert.equal(second.controller.getState().formSubstep, "before.ready");
  assert.equal(second.controller.getState().conflict, null);
  assert.equal(second.controller.getState().error, null);
  second.controller.stop();
});

// A card mark is one action at a time from send to answer, not only during its
// pre-save: a second mark, or a sub-step change, sent while the first mark is
// in flight would carry the same expected revision and meet a false conflict.
test("a second card mark while the first is in flight is ignored, so no false conflict", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" } });
  assert.equal(controller.getState().dirty, false, "no pre-save: the mark goes straight out");
  const release = holdSaves(store);
  const first = controller.setDocumentCard("w2.household", "later");
  const second = controller.setDocumentCard("photo_id.tp", "none");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(store.actCalls, 1, "one SET_DOCUMENT_CARD only");
  release();
  const [marked, ignored] = await Promise.allSettled([first, second]);
  assert.equal(marked.status, "fulfilled");
  assert.deepEqual(ignored, { status: "fulfilled", value: null });
  assert.deepEqual(
    store.writes.map((write) => [write.type, write.payload.slotId, write.expectedRevision]),
    [["SET_DOCUMENT_CARD", "w2.household", 1]],
  );
  const state = controller.getState();
  assert.equal(state.conflict, null);
  assert.equal(state.error, null);
  assert.equal(state.savedCase.documentCards[0].status, "later");
  // Once it has landed, the next mark goes through with the new revision.
  await controller.setDocumentCard("photo_id.tp", "none");
  assert.deepEqual(store.writes.at(-1).expectedRevision, 2);
  assert.equal(controller.getState().error, null);
  controller.stop();
});

test("a sub-step change or a Change link while a card mark is in flight is ignored, so no false conflict", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" } });
  const release = holdSaves(store);
  const marking = controller.setDocumentCard("w2.household", "later");
  const moving = controller.goToSubstep("before.service");
  const continuing = controller.moveSubstep(1);
  const changing = controller.openForChange("about.you");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(store.actCalls, 1, "no visit save beside the mark");
  release();
  const results = await Promise.allSettled([marking, moving, continuing, changing]);
  assert.deepEqual(results.map((result) => result.status), ["fulfilled", "fulfilled", "fulfilled", "fulfilled"]);
  assert.deepEqual(store.writes.map((write) => write.type), ["SET_DOCUMENT_CARD"]);
  const state = controller.getState();
  assert.equal(state.formSubstep, "before.ready", "the page stays where it was");
  assert.equal(state.returnToSummary, false);
  assert.deepEqual(state.visitedSubsteps, [], "an ignored move records no visit");
  assert.equal(state.dirty, false);
  assert.notEqual(state.saveState, "failed");
  assert.equal(state.conflict, null);
  assert.equal(state.error, null);
  // Once the mark has landed, the move goes through on the new revision.
  await controller.goToSubstep("before.service");
  assert.deepEqual(
    store.writes.map((write) => [write.type, write.expectedRevision]),
    [
      ["SET_DOCUMENT_CARD", 1],
      ["SAVE_ANSWERS", 2],
    ],
  );
  assert.equal(controller.getState().formSubstep, "before.service");
  assert.equal(controller.getState().error, null);
  controller.stop();
});

// ---------------------------------------------------------------------------
// The version-2 Add a case: a new office draft (spec 2026-10-04 §10)
// ---------------------------------------------------------------------------

// The office on a version-2 workspace. The server creates a case of the
// workspace's version with no owner, no contact, no visits and no card rows.
// `case-v2` is an owner-less version-2 office draft already saved.
function officeV2(options = {}) {
  const store = v2Store({
    principal: { userId: "p1", workspaceId: "w1", access: "staff", personId: "sam" },
    people: [{ id: "sam", name: "Sam", capabilities: ["admin", "assist", "followup"] }],
    workspace: { id: "w1", defaultFollowupPersonId: "sam", defaultIntakeVersion: 2 },
    ...options,
  });
  store.records.set("case-v2", { ...store.records.get("case-v2"), ownerUserId: null });
  const create = store.createCase;
  store.createCase = async (request) => {
    await store.createGate;
    const receipt = await create(request);
    const record = store.records.get(receipt.caseId);
    if (record.intakeVersion === undefined)
      store.records.set(receipt.caseId, {
        ...record,
        intakeVersion: store.workspace.defaultIntakeVersion,
        ownerUserId: null,
        contact: null,
        intakeVisited: [],
        documentCards: [],
      });
    return receipt;
  };
  // Reads to refuse, one per case id, before anything is returned.
  store.getFailures = new Map();
  const get = store.getCase;
  store.getCase = async (id) => {
    const failure = store.getFailures.get(id);
    if (failure) {
      store.getFailures.delete(id);
      store.calls.push(`getCase:${id}`);
      throw failure;
    }
    return get(id);
  };
  return store;
}

// Holds every create until `release()`.
function holdCreates(store) {
  let release;
  store.createGate = new Promise((resolve) => {
    release = resolve;
  });
  return () => release();
}

async function startOffice(options = {}) {
  const store = officeV2(options);
  let next = 0;
  const built = build({
    store,
    sessionStorage: options.sessionStorage,
    newActionId: () => `action-${(next += 1)}`,
  });
  await built.controller.start();
  return { store, ...built };
}

const writesOf = (store, type) => store.writes.filter((write) => (write.type ?? "createCase") === type);
const creates = (store) => store.writes.filter((write) => write.mode !== undefined);

test("Add a case on a version-2 workspace starts a new office draft that takes version-2 answers", async () => {
  const { controller } = await startOffice();
  await controller.openAddCase();
  let state = controller.getState();
  assert.equal(state.officeDraft, true);
  assert.equal(state.savedCase, null);
  assert.equal(state.selectedCaseId, null);
  assert.equal(state.screen, "office-add-case");
  assert.deepEqual(state.openAddSubsteps, ["before.ready"]);
  assert.equal(state.addCaseShowMissing, false);
  assert.equal(state.dirty, false);
  assert.equal(state.saveState, "idle");
  assert.deepEqual(state.revealed, []);
  controller.editAnswers({ tp_first_name: "Mei" });
  state = controller.getState();
  assert.equal(state.draftAnswers.tp_first_name, "Mei", "the version-2 key is kept");
  assert.equal(state.dirty, true, "anything typed is something to send");
  controller.editAnswers({ hh: [{ first_name: "A" }] });
  assert.ok(isMemberId(controller.getState().draftAnswers.hh[0].member_id));
  controller.stop();
});

test("the first Save draft creates one empty case, adopts it in place and saves without visits", async () => {
  const { controller, store } = await startOffice();
  await controller.openAddCase();
  controller.editAnswers({ tp_first_name: "Mei", email: "not-an-email" });
  const draft = controller.getState().draftAnswers;
  assert.deepEqual(await controller.saveOfficeDraft(), { sent: false });
  assert.deepEqual(creates(store), [
    { actionId: "action-1", mode: "assisted", answers: {} },
  ]);
  const saves = writesOf(store, "SAVE_ANSWERS");
  assert.equal(saves.length, 1);
  assert.equal(saves[0].caseId, "case-2");
  assert.ok(!("personId" in saves[0]));
  assert.deepEqual(saves[0].payload.answers, withholdInvalid(draft, 2));
  assert.equal(Object.hasOwn(saves[0].payload, "visited"), false, "the office never sends visits");
  const state = controller.getState();
  assert.equal(state.officeDraft, false);
  assert.equal(state.officeDraftCaseId, null);
  assert.equal(state.savedCase.id, "case-2");
  assert.equal(state.selectedCaseId, "case-2");
  assert.equal(state.screen, "office-add-case");
  assert.equal(state.dirty, false);
  assert.equal(state.saveState, "saved");
  assert.equal(state.officeSaving, false);
  assert.equal(state.draftAnswers.email, "not-an-email", "the invalid value stays in the draft");
  controller.stop();
});

test("a save that fails after the create keeps the draft and the case, and never creates twice", async () => {
  const { controller, store } = await startOffice();
  await controller.openAddCase();
  controller.editAnswers({ tp_first_name: "Mei" });
  store.refusals.push(offline());
  await assert.rejects(controller.saveOfficeDraft(), { code: "OFFLINE" });
  let state = controller.getState();
  assert.equal(state.draftAnswers.tp_first_name, "Mei");
  assert.equal(state.selectedCaseId, "case-2");
  assert.equal(state.savedCase.id, "case-2");
  assert.equal(state.saveState, "failed");
  assert.equal(state.officeSaving, false);
  assert.equal(state.error.code, "OFFLINE");
  await controller.saveOfficeDraft();
  assert.equal(creates(store).length, 1, "no second case");
  assert.equal(writesOf(store, "SAVE_ANSWERS").length, 2, "one more save");
  state = controller.getState();
  assert.equal(state.saveState, "saved");
  assert.equal(store.records.get("case-2").answers.tp_first_name, "Mei");
  controller.stop();
});

test("a create with an unknown outcome is retried with the same action id", async () => {
  const { controller, store } = await startOffice();
  await controller.openAddCase();
  controller.editAnswers({ tp_first_name: "Mei" });
  store.failNext = offline();
  await assert.rejects(controller.saveOfficeDraft(), { code: "OFFLINE" });
  let state = controller.getState();
  assert.equal(state.officeDraft, true);
  assert.equal(state.savedCase, null);
  assert.equal(state.draftAnswers.tp_first_name, "Mei");
  await controller.saveOfficeDraft();
  assert.deepEqual(creates(store).map((write) => write.actionId), ["action-1", "action-1"]);
  state = controller.getState();
  assert.equal(state.savedCase.id, "case-2");
  assert.equal(writesOf(store, "SAVE_ANSWERS").length, 1);
  controller.stop();
});

test("a create that lands but whose case can't be read is used again, not created again", async () => {
  const { controller, store } = await startOffice();
  await controller.openAddCase();
  controller.editAnswers({ tp_first_name: "Mei" });
  store.getFailures.set("case-2", offline());
  await assert.rejects(controller.saveOfficeDraft(), { code: "OFFLINE" });
  let state = controller.getState();
  assert.equal(state.officeDraftCaseId, "case-2");
  assert.equal(state.officeDraft, true);
  assert.equal(state.savedCase, null);
  assert.equal(state.draftAnswers.tp_first_name, "Mei");
  assert.equal(state.error.code, "OFFLINE");
  assert.equal(writesOf(store, "SAVE_ANSWERS").length, 0);
  await controller.saveOfficeDraft();
  assert.equal(creates(store).length, 1, "no second case");
  assert.equal(writesOf(store, "SAVE_ANSWERS").length, 1);
  state = controller.getState();
  assert.equal(state.officeDraftCaseId, null);
  assert.equal(state.savedCase.id, "case-2");
  controller.stop();
});

test("what the office types while the case is being created is kept and saved", async () => {
  const { controller, store } = await startOffice();
  await controller.openAddCase();
  controller.editAnswers({ tp_first_name: "Mei" });
  const release = holdCreates(store);
  const saving = controller.saveOfficeDraft();
  await new Promise((resolve) => setImmediate(resolve));
  controller.editAnswers({ addr_city: "Camden" });
  release();
  await saving;
  const [save] = writesOf(store, "SAVE_ANSWERS");
  assert.equal(save.payload.answers.tp_first_name, "Mei");
  assert.equal(save.payload.answers.addr_city, "Camden");
  assert.equal(controller.getState().draftAnswers.addr_city, "Camden");
  assert.equal(controller.getState().dirty, false);
  controller.stop();
});

test("adopting the new case resets nothing on the page", async () => {
  const { controller } = await startOffice();
  await controller.openAddCase();
  controller.editAnswers({ tp_first_name: "Mei", email: "not-an-email" });
  controller.revealInvalid("email");
  controller.toggleAddSubstep("about.address");
  controller.togglePanel("confirmed");
  await controller.saveOfficeDraft();
  const state = controller.getState();
  assert.equal(state.savedCase.id, "case-2");
  assert.deepEqual(state.revealed, ["email"]);
  assert.deepEqual(state.openAddSubsteps, ["before.ready", "about.address"]);
  assert.ok(state.openPanels.includes("confirmed"));
  assert.equal(state.addCaseShowMissing, false);
  controller.stop();
});

test("one save at a time: a second press, or a card mark, during a Save draft does nothing", async () => {
  const { controller, store } = await startOffice();
  await controller.openAddCase();
  controller.editAnswers({ tp_first_name: "Mei" });
  const release = holdCreates(store);
  const first = controller.saveOfficeDraft();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(controller.getState().officeSaving, true);
  assert.deepEqual(await controller.saveOfficeDraft({ send: true }), { sent: false, reason: "busy" });
  assert.deepEqual(await controller.saveOfficeDraft(), { sent: false, reason: "busy" });
  assert.equal(await controller.setDocumentCard("w2.household", "later"), null);
  release();
  await first;
  assert.equal(creates(store).length, 1);
  assert.equal(writesOf(store, "SET_DOCUMENT_CARD").length, 0);
  assert.equal(controller.getState().officeSaving, false);
  // Once it has landed, a mark goes through on the saved case.
  await controller.setDocumentCard("w2.household", "later");
  assert.equal(writesOf(store, "SET_DOCUMENT_CARD").length, 1);
  controller.stop();
});

test("a new office draft never outlives the page, and starts again on a reload or when the workspace arrives", async () => {
  // Leaving resets it.
  const left = await startOffice();
  await left.controller.openAddCase();
  left.controller.editAnswers({ tp_first_name: "Mei" });
  left.controller.navigate("staff");
  let state = left.controller.getState();
  assert.equal(state.officeDraft, false);
  assert.equal(state.officeDraftCaseId, null);
  assert.equal(state.addCaseShowMissing, false);
  left.controller.stop();

  // A reload on Add a case with no case starts a new draft.
  const sessionStorage = fakeSession();
  const first = await startOffice({ sessionStorage });
  await first.controller.openAddCase();
  first.controller.stop();
  const again = await startOffice({ sessionStorage });
  state = again.controller.getState();
  assert.equal(state.screen, "office-add-case");
  assert.equal(state.officeDraft, true);
  assert.deepEqual(state.openAddSubsteps, ["before.ready"]);

  // A realtime workspace change doesn't wipe what is being typed.
  again.controller.editAnswers({ tp_first_name: "Mei" });
  again.store.workspace = { ...again.store.workspace, defaultFollowupPersonId: "person-lee" };
  await again.store.handlers.onChange({ table: "workspaces" });
  state = again.controller.getState();
  assert.equal(state.workspace.defaultFollowupPersonId, "person-lee");
  assert.equal(state.officeDraft, true);
  assert.equal(state.draftAnswers.tp_first_name, "Mei");
  assert.equal(state.dirty, true);
  again.controller.stop();

  // Pressed before the workspace row has loaded: the draft starts when it arrives.
  const store = officeV2();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const getWorkspace = store.getWorkspace;
  store.getWorkspace = async () => {
    await gate;
    return getWorkspace();
  };
  const early = build({ store });
  const starting = early.controller.start();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(early.controller.getState().workspace, null);
  await early.controller.openAddCase();
  state = early.controller.getState();
  assert.equal(state.screen, "office-add-case");
  assert.equal(state.officeDraft, false);
  release();
  await starting;
  state = early.controller.getState();
  assert.equal(state.officeDraft, true);
  assert.equal(state.screen, "office-add-case");
  early.controller.stop();
});

test("a refused Send saves the draft, shows what is missing and opens its part", async () => {
  const { controller, store } = await startOffice();
  await controller.openAddCase();
  const { addr_city: _city, ...answers } = makeSampleAnswers();
  controller.editAnswers(answers);
  controller.togglePanel("confirmed");
  assert.deepEqual(await controller.saveOfficeDraft({ send: true }), { sent: false, reason: "answers" });
  assert.equal(creates(store).length, 1);
  assert.equal(writesOf(store, "SAVE_ANSWERS").length, 1);
  assert.equal(writesOf(store, "SUBMIT").length, 0);
  let state = controller.getState();
  assert.equal(state.addCaseShowMissing, true);
  assert.ok(state.openAddSubsteps.includes("about.address"));
  assert.ok(state.openAddSubsteps.includes("before.ready"), "opening one closes none");
  assert.equal(state.screen, "office-add-case");
  assert.equal(state.savedCase.id, "case-2");
  // Answered now: the next Send goes, and the missing marks are reset.
  controller.editAnswers({ addr_city: "Camden" });
  assert.deepEqual(await controller.saveOfficeDraft({ send: true }), { sent: true });
  state = controller.getState();
  assert.equal(state.addCaseShowMissing, false);
  assert.equal(state.screen, "staff-case");
  assert.equal(creates(store).length, 1);
  assert.equal(writesOf(store, "SUBMIT").length, 1);
  controller.stop();

  // Leaving resets the missing marks too.
  const other = await startOffice();
  await other.controller.openAddCase();
  other.controller.editAnswers({ tp_first_name: "Mei" });
  other.controller.togglePanel("confirmed");
  await other.controller.saveOfficeDraft({ send: true });
  assert.equal(other.controller.getState().addCaseShowMissing, true);
  other.controller.navigate("staff");
  assert.equal(other.controller.getState().addCaseShowMissing, false);
  other.controller.stop();
});

test("Send needs the confirmation; ticked, a complete new draft is created, saved and sent", async () => {
  const unticked = await startOffice();
  await unticked.controller.openAddCase();
  unticked.controller.editAnswers(makeSampleAnswers());
  assert.deepEqual(await unticked.controller.saveOfficeDraft({ send: true }), {
    sent: false,
    reason: "unconfirmed",
  });
  assert.deepEqual(unticked.store.writes, [], "nothing is created, saved or sent");
  assert.equal(unticked.controller.getState().officeDraft, true);
  unticked.controller.stop();

  const { controller, store } = await startOffice();
  await controller.openAddCase();
  controller.editAnswers(makeSampleAnswers());
  controller.togglePanel("confirmed");
  assert.deepEqual(await controller.saveOfficeDraft({ send: true }), { sent: true });
  assert.deepEqual(
    store.writes.map((write) => write.type ?? "createCase"),
    ["createCase", "SAVE_ANSWERS", "SUBMIT"],
  );
  const submit = writesOf(store, "SUBMIT")[0];
  assert.deepEqual(submit.payload, { confirmed: true });
  assert.ok(!("personId" in submit));
  assert.equal(submit.expectedRevision, 2, "the saved revision");
  const state = controller.getState();
  assert.equal(state.screen, "staff-case");
  assert.equal(state.selectedCaseId, "case-2");
  assert.equal(state.officeSaving, false);
  controller.stop();
});

test("a Send with an invalid answer saves, reveals it and sends nothing", async () => {
  const { controller, store } = await startOffice();
  await controller.openAddCase();
  controller.editAnswers({ ...makeSampleAnswers(), email: "not-an-email" });
  controller.togglePanel("confirmed");
  assert.deepEqual(await controller.saveOfficeDraft({ send: true }), { sent: false, reason: "answers" });
  assert.equal(writesOf(store, "SAVE_ANSWERS").length, 1);
  assert.equal(writesOf(store, "SUBMIT").length, 0);
  const state = controller.getState();
  assert.ok(state.revealed.includes("email"));
  assert.ok(state.openAddSubsteps.includes("about.you"));
  assert.equal(state.addCaseShowMissing, true);
  assert.equal(state.screen, "office-add-case");
  controller.stop();
});

test("Add a case opens a saved office draft on the page", async () => {
  const { controller } = await startOffice({ answers: { tp_first_name: "Mei" } });
  await controller.openAddCase({ caseId: "case-v2" });
  const state = controller.getState();
  assert.equal(state.selectedCaseId, "case-v2");
  assert.equal(state.savedCase.id, "case-v2");
  assert.equal(state.officeDraft, false);
  assert.equal(state.screen, "office-add-case");
  assert.deepEqual(state.openAddSubsteps, ["before.ready"]);
  assert.equal(state.draftAnswers.tp_first_name, "Mei");
  controller.stop();
});

test("Add a case's parts open and close independently", async () => {
  const { controller } = await startOffice();
  await controller.openAddCase();
  controller.toggleAddSubstep("about.you");
  controller.toggleAddSubstep("documents");
  assert.deepEqual(controller.getState().openAddSubsteps, ["before.ready", "about.you", "documents"]);
  controller.toggleAddSubstep("before.ready");
  assert.deepEqual(controller.getState().openAddSubsteps, ["about.you", "documents"]);
  controller.stop();
});

test("the adopted draft is pinned: a re-read of the new case before its save lands keeps the draft", async () => {
  const { controller, store } = await startOffice();
  await controller.openAddCase();
  controller.editAnswers({ tp_first_name: "Mei" });
  const release = holdSaves(store);
  const saving = controller.saveOfficeDraft();
  await new Promise((resolve) => setImmediate(resolve));
  let state = controller.getState();
  assert.equal(state.savedCase.id, "case-2");
  assert.equal(state.editBaseRevision, 1);
  // The create's own change arrives while the save is out.
  await store.handlers.onChange({ table: "cases", caseId: "case-2" });
  state = controller.getState();
  assert.equal(state.draftAnswers.tp_first_name, "Mei");
  assert.equal(state.conflict, null);
  release();
  await saving;
  assert.equal(store.records.get("case-2").answers.tp_first_name, "Mei");
  assert.equal(controller.getState().saveState, "saved");
  controller.stop();
});

// ---- fix round 1 ----------------------------------------------------------

// Starts a Save draft whose create is held, runs `meanwhile`, then lets the
// create land. Returns the Save draft's result.
async function leaveMidCreate(controller, store, meanwhile) {
  await controller.openAddCase();
  controller.editAnswers({ tp_first_name: "Lin" });
  const release = holdCreates(store);
  const saving = controller.saveOfficeDraft();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(controller.getState().officeSaving, true, "the create is out");
  await meanwhile();
  release();
  return await saving;
}

test("a create that lands after another case was opened adopts nothing and saves nothing", async () => {
  const { controller, store } = await startOffice({ answers: { tp_first_name: "Mei" } });
  const result = await leaveMidCreate(controller, store, () => controller.selectCase("case-v2"));
  assert.deepEqual(result, { sent: false, reason: "left" });
  const state = controller.getState();
  assert.equal(state.selectedCaseId, "case-v2");
  assert.equal(state.savedCase.id, "case-v2");
  assert.equal(state.screen, "staff-case");
  assert.equal(state.officeDraftCaseId, null);
  assert.equal(writesOf(store, "SAVE_ANSWERS").length, 0);
  assert.ok(store.records.has("case-2"), "the empty case stays, unselected");
  assert.equal(store.records.get("case-v2").answers.tp_first_name, "Mei");
  assert.equal(state.officeSaving, false);
  controller.stop();
});

test("a create that lands after the office left for the board adopts nothing and saves nothing", async () => {
  const { controller, store } = await startOffice();
  const result = await leaveMidCreate(controller, store, async () => controller.navigate("staff"));
  assert.deepEqual(result, { sent: false, reason: "left" });
  const state = controller.getState();
  assert.equal(state.screen, "staff");
  assert.equal(state.selectedCaseId, null);
  assert.equal(state.savedCase, null);
  assert.equal(state.officeDraftCaseId, null);
  assert.equal(writesOf(store, "SAVE_ANSWERS").length, 0);
  controller.stop();
});

test("a create that lands after sign-out, or after a fresh draft started, adopts nothing", async () => {
  const signedOut = await startOffice();
  const result = await leaveMidCreate(signedOut.controller, signedOut.store, () => signedOut.controller.signOut());
  assert.deepEqual(result, { sent: false, reason: "left" });
  let state = signedOut.controller.getState();
  assert.equal(state.principal, null);
  assert.equal(state.selectedCaseId, null);
  assert.equal(state.savedCase, null);
  assert.equal(state.officeDraftCaseId, null);
  assert.equal(writesOf(signedOut.store, "SAVE_ANSWERS").length, 0);
  signedOut.controller.stop();

  const fresh = await startOffice();
  const again = await leaveMidCreate(fresh.controller, fresh.store, () => fresh.controller.openAddCase());
  assert.deepEqual(again, { sent: false, reason: "left" });
  state = fresh.controller.getState();
  assert.equal(state.officeDraft, true, "the fresh draft is untouched");
  assert.equal(state.savedCase, null);
  assert.equal(state.officeDraftCaseId, null);
  assert.deepEqual(state.draftAnswers, {});
  assert.equal(writesOf(fresh.store, "SAVE_ANSWERS").length, 0);
  fresh.controller.stop();
});

test("a Send whose save outlives its case sends nothing", async () => {
  const { controller, store } = await startOffice({ answers: { tp_first_name: "Mei" } });
  await controller.openAddCase();
  controller.editAnswers(makeSampleAnswers());
  controller.togglePanel("confirmed");
  const release = holdSaves(store);
  const sending = controller.saveOfficeDraft({ send: true });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(controller.getState().savedCase.id, "case-2");
  await controller.selectCase("case-v2");
  release();
  assert.deepEqual(await sending, { sent: false, reason: "left" });
  assert.equal(writesOf(store, "SUBMIT").length, 0);
  assert.equal(controller.getState().selectedCaseId, "case-v2");
  controller.stop();
});

test("Add a case drops an open case's selection and starts a new office draft", async () => {
  const { controller } = await startOffice({ answers: { tp_first_name: "Mei" } });
  await controller.selectCase("case-v2");
  assert.equal(controller.getState().selectedCaseId, "case-v2");
  await controller.openAddCase();
  const state = controller.getState();
  assert.equal(state.screen, "office-add-case");
  assert.equal(state.selectedCaseId, null);
  assert.equal(state.savedCase, null);
  assert.equal(state.officeDraft, true);
  assert.deepEqual(state.draftAnswers, {});
  assert.equal(state.dirty, false);
  controller.stop();
});

test("on a new office draft, typing while the first save is out is kept and still to send", async () => {
  const { controller, store } = await startOffice();
  await controller.openAddCase();
  controller.editAnswers({ tp_first_name: "Mei" });
  const release = holdSaves(store);
  const saving = controller.saveOfficeDraft();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(store.actCalls, 1);
  controller.editAnswers({ addr_city: "Camden" });
  release();
  await saving;
  let state = controller.getState();
  assert.equal(store.records.get("case-2").answers.tp_first_name, "Mei");
  assert.equal(Object.hasOwn(store.records.get("case-2").answers, "addr_city"), false);
  assert.equal(state.draftAnswers.addr_city, "Camden");
  assert.equal(state.draftAnswers.tp_first_name, "Mei");
  assert.equal(state.dirty, true);
  assert.equal(state.saveState, "unsaved");
  await controller.saveOfficeDraft();
  assert.equal(store.records.get("case-2").answers.addr_city, "Camden");
  state = controller.getState();
  assert.equal(state.dirty, false);
  assert.equal(state.error, null);
  controller.stop();
});

test("on the client's own version-2 draft, typing while a save is out is kept; the same value is not dirty", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" } });
  controller.editAnswers({ tp_first_name: "Ming" });
  let release = holdSaves(store);
  let saving = controller.saveAnswers();
  await new Promise((resolve) => setImmediate(resolve));
  controller.editAnswers({ addr_city: "Camden" });
  release();
  await saving;
  let state = controller.getState();
  assert.equal(state.draftAnswers.tp_first_name, "Ming");
  assert.equal(state.draftAnswers.addr_city, "Camden");
  assert.equal(state.dirty, true);
  await controller.saveAnswers();
  assert.equal(store.records.get("case-v2").answers.addr_city, "Camden");
  assert.equal(store.writes.at(-1).expectedRevision, 2);
  assert.equal(controller.getState().dirty, false);

  // Changed and changed back while the save is out: nothing new to send.
  controller.editAnswers({ tp_first_name: "Lan" });
  release = holdSaves(store);
  saving = controller.saveAnswers();
  await new Promise((resolve) => setImmediate(resolve));
  controller.editAnswers({ tp_first_name: "Mei" });
  controller.editAnswers({ tp_first_name: "Lan" });
  release();
  await saving;
  state = controller.getState();
  assert.equal(state.draftAnswers.tp_first_name, "Lan");
  assert.equal(state.dirty, false);
  assert.equal(state.saveState, "saved");
  controller.stop();
});

// Part 4c, Task 4 fix round 1 (I1): a saved office draft changed elsewhere
// while the office has unsaved edits raises the usual choice on Add a case,
// and choosing keeps the office on the page with nothing visited sent.
test("a conflict on a saved office draft is reconciled on Add a case, then saves", async () => {
  const { controller, store } = await startOffice({ answers: { tp_first_name: "Mei" } });
  await controller.openAddCase({ caseId: "case-v2" });
  controller.editAnswers({ tp_first_name: "Ming" });
  store.records.set("case-v2", { ...store.records.get("case-v2"), revision: 2, answers: { tp_first_name: "Lan" } });
  await store.handlers.onChange({ table: "cases", caseId: "case-v2" });
  let state = controller.getState();
  assert.equal(state.conflict?.code, "REMOTE_CHANGED");
  assert.equal(state.screen, "office-add-case");
  await assert.rejects(controller.saveOfficeDraft(), { code: "CONFLICT" });
  assert.equal(writesOf(store, "SAVE_ANSWERS").length, 0, "nothing is rebased behind the office's back");
  state = controller.getState();
  await controller.reconcileAnswers({ answers: state.draftAnswers, expectedServerRevision: state.savedCase.revision });
  state = controller.getState();
  assert.equal(state.conflict, null);
  assert.equal(state.screen, "office-add-case", "the office stays on Add a case");
  assert.equal(state.draftAnswers.tp_first_name, "Ming");
  assert.equal(state.dirty, true);
  assert.deepEqual(await controller.saveOfficeDraft(), { sent: false });
  const saves = writesOf(store, "SAVE_ANSWERS");
  assert.equal(saves.length, 1);
  assert.equal(saves[0].expectedRevision, 2);
  assert.equal(saves[0].payload.answers.tp_first_name, "Ming");
  assert.equal(Object.hasOwn(saves[0].payload, "visited"), false, "the office never sends visits");
  assert.equal(controller.getState().saveState, "saved");
  assert.equal(controller.getState().screen, "office-add-case");
  controller.stop();
});

// ---------------------------------------------------------------------------
// Part 4d: the language (spec 2026-10-05 §2). Saved per browser in
// localStorage; never part of the window state in sessionStorage.
// ---------------------------------------------------------------------------

test("the language comes from the browser's saved choice, else its languages", () => {
  const saved = build({ store: fakeStore(), localStorage: fakeSession({ "vitally.lang": "zh-Hant" }), languages: ["en-US"] });
  assert.equal(saved.controller.getState().lang, "zh-Hant");
  const fromBrowser = build({ store: fakeStore(), localStorage: fakeSession(), languages: ["zh-CN", "en"] });
  assert.equal(fromBrowser.controller.getState().lang, "zh-Hans");
  const nothing = build({ store: fakeStore() });
  assert.equal(nothing.controller.getState().lang, "en", "no storage and no languages is English");
  const blocked = {
    getItem() { throw new Error("SecurityError"); },
    setItem() { throw new Error("SecurityError"); },
  };
  const refused = build({ store: fakeStore(), localStorage: blocked, languages: ["zh-TW"] });
  assert.equal(refused.controller.getState().lang, "zh-Hant", "blocked storage falls back to the browser's languages");
  refused.controller.setLanguage("en");
  assert.equal(refused.controller.getState().lang, "en", "a choice that cannot be saved still lasts for this page");
});

test("setLanguage saves the choice and redraws; an unknown language throws", async () => {
  const localStorage = fakeSession();
  const { controller, renders } = build({ store: fakeStore(), localStorage, languages: ["en"] });
  await controller.start();
  const before = renders.count;
  controller.setLanguage("zh-Hans");
  assert.equal(controller.getState().lang, "zh-Hans");
  assert.equal(localStorage.raw("vitally.lang"), "zh-Hans");
  assert.equal(renders.count, before + 1);
  assert.equal(renders.focus.at(-1), false, "a language change keeps the keyboard where it is");
  assert.throws(() => controller.setLanguage("fr"), /Unknown language/);
  assert.equal(controller.getState().lang, "zh-Hans", "a refused language changes nothing");
  assert.equal(localStorage.raw("vitally.lang"), "zh-Hans");
  controller.stop();
});

test("adoptLanguage follows a choice made elsewhere without writing it", async () => {
  const localStorage = fakeSession({ "vitally.lang": "zh-Hant" });
  const { controller, renders } = build({ store: fakeStore(), localStorage });
  // Startup's fallback: nothing is drawn before start.
  controller.adoptLanguage("zh-Hans", { draw: false });
  assert.equal(controller.getState().lang, "zh-Hans");
  assert.equal(renders.count, 0);
  assert.equal(localStorage.raw("vitally.lang"), "zh-Hant", "the saved choice stays");
  await controller.start();
  const before = renders.count;
  // Another tab's choice (the storage event): drawn, not written back.
  controller.adoptLanguage("en");
  assert.equal(controller.getState().lang, "en");
  assert.equal(renders.count, before + 1);
  assert.equal(localStorage.raw("vitally.lang"), "zh-Hant");
  assert.throws(() => controller.adoptLanguage("fr"), /Unknown language/);
  controller.stop();
});

test("the window state never holds the language", async () => {
  const sessionStorage = fakeSession();
  const localStorage = fakeSession();
  const { controller } = build({ store: fakeStore(), sessionStorage, localStorage });
  await controller.start();
  controller.setLanguage("zh-Hant");
  controller.toggleSidebar(); // a change that writes the window state
  controller.navigate("applications");
  const keys = sessionStorage.keys();
  assert.ok(keys.length > 0, "the window state was written");
  for (const key of keys) {
    assert.doesNotMatch(key, /lang/i, key);
    assert.doesNotMatch(String(sessionStorage.raw(key)), /"lang"|zh-Hant/, key);
  }
  assert.deepEqual(localStorage.keys(), ["vitally.lang"]);
  controller.stop();
});

// Cleanup: the version-2 save path. A save that lands after another case was
// opened, a re-read that fails after a save, a visit recorded while a save is
// out, and the chip after a quiet re-pin.
// ---------------------------------------------------------------------------

test("a save that lands after another case was opened leaves that case's edits dirty", async () => {
  const { controller, store } = await openV2({
    answers: { tp_first_name: "Mei" },
    others: [{ id: "case-w", reference: "VT-WWWW-BBBB", stage: "draft", revision: 1, intakeVersion: 2, answers: {} }],
  });
  controller.editAnswers({ tp_first_name: "Ming" });
  const release = holdSaves(store);
  const saving = controller.saveAnswers();
  await new Promise((resolve) => setImmediate(resolve));
  await controller.selectCase("case-w");
  controller.editAnswers({ addr_city: "Camden" });
  release();
  await saving;
  assert.equal(store.records.get("case-v2").answers.tp_first_name, "Ming", "the first case's save landed");
  const state = controller.getState();
  assert.equal(state.selectedCaseId, "case-w");
  assert.equal(state.draftAnswers.addr_city, "Camden", "the open case's typing is kept");
  assert.equal(state.dirty, true);
  assert.equal(state.editBaseRevision, 1);
  assert.equal(state.saveState, "unsaved");
  await controller.saveAnswers();
  assert.equal(store.records.get("case-w").answers.addr_city, "Camden");
  assert.equal(controller.getState().saveState, "saved");
  controller.stop();
});

test("a save whose re-read fails still pins the next edit to the revision the save made", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" } });
  controller.editAnswers({ tp_first_name: "Ming" });
  const getCase = store.getCase;
  store.getCase = async () => {
    throw offline();
  };
  await controller.saveAnswers();
  store.getCase = getCase;
  assert.equal(controller.getState().saveState, "saved");
  assert.equal(controller.getState().savedCase.revision, 1, "the re-read failed");
  controller.editAnswers({ addr_city: "Camden" });
  assert.equal(controller.getState().editBaseRevision, 2);
  await controller.saveAnswers();
  assert.equal(store.writes.at(-1).expectedRevision, 2);
  assert.equal(store.records.get("case-v2").answers.addr_city, "Camden");
  assert.equal(controller.getState().saveState, "saved");
  assert.equal(controller.getState().conflict, null);
  controller.stop();
});

test("a save whose re-read fails, then a Save with nothing changed, expects the revision the save made", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" } });
  controller.editAnswers({ tp_first_name: "Ming" });
  const getCase = store.getCase;
  store.getCase = async () => {
    throw offline();
  };
  await controller.saveAnswers();
  store.getCase = getCase;
  assert.equal(controller.getState().dirty, false);
  await controller.saveAnswers();
  assert.equal(store.writes.at(-1).expectedRevision, 2);
  assert.equal(controller.getState().saveState, "saved");
  controller.stop();
});

test("a sub-step change ignored during a save records no visit, and the next one sends it", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" } });
  controller.editAnswers({ tp_first_name: "Ming" });
  const release = holdSaves(store);
  const saving = controller.saveAnswers();
  await new Promise((resolve) => setImmediate(resolve));
  const moving = controller.goToSubstep("before.service");
  await new Promise((resolve) => setImmediate(resolve));
  release();
  await Promise.all([saving, moving]);
  let state = controller.getState();
  assert.deepEqual(state.visitedSubsteps, [], "the ignored change recorded nothing");
  assert.equal(state.formSubstep, "before.ready");
  assert.equal(state.dirty, false);
  await controller.goToSubstep("before.service");
  assert.deepEqual(store.writes.at(-1).payload.visited, ["before.ready"]);
  assert.deepEqual(store.records.get("case-v2").intakeVisited, ["before.ready"]);
  assert.equal(controller.getState().dirty, false);
  controller.stop();
});

test("a re-pin that leaves nothing to send settles the chip", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" } });
  store.failNext = offline();
  await controller.goToSubstep("before.service");
  assert.equal(controller.getState().dirty, true);
  assert.equal(controller.getState().saveState, "failed");
  // The save in doubt had landed after all: the next read shows its visit.
  await remoteChange(store, { intakeVisited: ["before.ready"] });
  const state = controller.getState();
  assert.equal(state.conflict, null);
  assert.equal(state.dirty, false, "nothing differs from the server");
  assert.equal(state.editBaseRevision, null);
  assert.equal(state.saveState, "idle");
  assert.equal(chip(controller), "Up to date");
  controller.stop();
});

test("a save refused as a conflict that a quiet re-pin answers leaves no failure behind", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" } });
  controller.editAnswers({ tp_first_name: "Ming" });
  // A card mark in another tab whose change has not reached this window.
  const record = store.records.get("case-v2");
  store.records.set("case-v2", {
    ...record,
    revision: 2,
    documentCards: [{ slotId: "w2.household", status: "later", groupOverride: null, changedAt: "2026-10-04T12:00:00Z" }],
  });
  await assert.rejects(controller.saveAnswers(), { code: "CONFLICT" });
  const state = controller.getState();
  assert.equal(state.conflict, null, "nothing to choose between");
  assert.equal(state.editBaseRevision, 2);
  assert.equal(state.dirty, true);
  assert.equal(state.saveState, "unsaved");
  assert.equal(state.error, null);
  assert.equal(chip(controller), "Unsaved changes");
  await controller.saveAnswers();
  assert.equal(store.writes.at(-1).expectedRevision, 2);
  assert.equal(store.records.get("case-v2").answers.tp_first_name, "Ming");
  assert.equal(controller.getState().saveState, "saved");
  controller.stop();
});

test("a sub-step change or a card mark during an explicit Save sends no second save", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" } });
  controller.editAnswers({ tp_first_name: "Ming" });
  const release = holdSaves(store);
  const saving = controller.saveAnswers();
  await new Promise((resolve) => setImmediate(resolve));
  const moving = controller.goToSubstep("before.service");
  const marking = controller.setDocumentCard("w2.household", "later");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(store.actCalls, 1, "one SAVE_ANSWERS only");
  release();
  await Promise.all([saving, moving, marking]);
  assert.deepEqual(store.writes.map((write) => [write.type, write.expectedRevision]), [["SAVE_ANSWERS", 1]]);
  const state = controller.getState();
  assert.equal(state.error, null, "no conflict banner");
  assert.equal(state.saveState, "saved");
  assert.equal(state.dirty, false);
  controller.stop();
});

test("a save that fails after another case was opened leaves that case's chip, banner and retry alone", async () => {
  const { controller, store } = await openV2({
    answers: { tp_first_name: "Mei" },
    others: [{ id: "case-w", reference: "VT-WWWW-BBBB", stage: "draft", revision: 1, intakeVersion: 2, answers: {} }],
  });
  controller.editAnswers({ tp_first_name: "Ming" });
  const release = holdSaves(store);
  const saving = controller.saveAnswers();
  await new Promise((resolve) => setImmediate(resolve));
  await controller.selectCase("case-w");
  controller.editAnswers({ addr_city: "Camden" });
  store.failNext = offline();
  release();
  await assert.rejects(saving, { code: "OFFLINE" });
  const state = controller.getState();
  assert.equal(state.selectedCaseId, "case-w");
  assert.equal(state.saveState, "unsaved");
  assert.equal(state.error, null);
  assert.equal(state.retryable, false);
  assert.equal(state.dirty, true);
  assert.equal(await controller.retryLast(), null, "the first case's save is not retried here");
  assert.equal(store.writes.length, 1);
  await controller.saveAnswers();
  assert.equal(store.writes.at(-1).caseId, "case-w");
  assert.equal(store.records.get("case-w").answers.addr_city, "Camden");
  controller.stop();
});

test("a save whose re-read fails, then a card mark, expects the revision the save made", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" } });
  controller.editAnswers({ tp_first_name: "Ming" });
  const getCase = store.getCase;
  store.getCase = async () => {
    throw offline();
  };
  await controller.saveAnswers();
  store.getCase = getCase;
  await controller.setDocumentCard("w2.household", "later");
  assert.deepEqual(store.writes.at(-1).type, "SET_DOCUMENT_CARD");
  assert.equal(store.writes.at(-1).expectedRevision, 2);
  assert.equal(controller.getState().error, null);
  assert.equal(store.records.get("case-v2").documentCards.length, 1);
  controller.stop();
});

// Fix round 1 (I1): an explicit Save while another save is out waits for it,
// then saves what is still unsaved, or fails visibly; it is never a quiet null.
test("Save during a sub-step change's save waits for it, then sends what was typed since", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" } });
  controller.editAnswers({ tp_first_name: "Ming" });
  const release = holdSaves(store);
  const moving = controller.goToSubstep("before.service");
  await new Promise((resolve) => setImmediate(resolve));
  controller.editAnswers({ addr_city: "Camden" });
  const saving = controller.saveAnswers();
  release();
  await moving;
  const receipt = await saving;
  assert.ok(receipt, "Save says it saved only when it did");
  assert.equal(store.records.get("case-v2").answers.addr_city, "Camden");
  assert.deepEqual(store.writes.map((write) => write.expectedRevision), [1, 2], "one save after the other");
  assert.equal(controller.getState().dirty, false);
  assert.equal(controller.getState().saveState, "saved");
  controller.stop();
});

test("Save during a sub-step change's save that fails fails too, and sends nothing more", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" } });
  controller.editAnswers({ tp_first_name: "Ming" });
  const release = holdSaves(store);
  const moving = controller.goToSubstep("before.service");
  await new Promise((resolve) => setImmediate(resolve));
  controller.editAnswers({ addr_city: "Camden" });
  const saving = controller.saveAnswers();
  store.failNext = offline();
  release();
  await moving;
  await assert.rejects(saving, { code: "OFFLINE" });
  assert.equal(store.writes.length, 1);
  assert.equal(controller.getState().saveState, "failed");
  assert.equal(controller.getState().dirty, true);
  controller.stop();
});

test("Save on a case opened while the old case's save is out saves the open case", async () => {
  const { controller, store } = await openV2({
    answers: { tp_first_name: "Mei" },
    others: [{ id: "case-w", reference: "VT-WWWW-BBBB", stage: "draft", revision: 1, intakeVersion: 2, answers: {} }],
  });
  controller.editAnswers({ tp_first_name: "Ming" });
  const release = holdSaves(store);
  const moving = controller.goToSubstep("before.service");
  await new Promise((resolve) => setImmediate(resolve));
  await controller.selectCase("case-w");
  controller.editAnswers({ addr_city: "Camden" });
  const saving = controller.saveAnswers();
  release();
  await moving;
  assert.ok(await saving);
  assert.equal(store.records.get("case-w").answers.addr_city, "Camden");
  assert.equal(controller.getState().saveState, "saved");
  controller.stop();
});

// Fix round 1 (minor): the old case's failure is not the open case's doubt,
// and its refusal is not retried.
test("an unknown outcome for the old case's save leaves the open case's visit-only draft settling quietly", async () => {
  const { controller, store } = await openV2({
    answers: { tp_first_name: "Mei" },
    others: [{ id: "case-w", reference: "VT-WWWW-BBBB", stage: "draft", revision: 1, intakeVersion: 2, answers: { tp_first_name: "Lan" } }],
  });
  controller.editAnswers({ tp_first_name: "Ming" });
  const release = holdSaves(store);
  const saving = controller.saveAnswers();
  await new Promise((resolve) => setImmediate(resolve));
  await controller.selectCase("case-w");
  store.failNext = offline();
  release();
  await assert.rejects(saving, { code: "OFFLINE" });
  // Only a visit is unsaved on the open case.
  store.failNext = offline();
  await controller.goToSubstep("before.service");
  assert.equal(controller.getState().dirty, true);
  const record = store.records.get("case-w");
  store.records.set("case-w", { ...record, revision: record.revision + 1, answers: { tp_first_name: "Lan", addr_city: "Camden" } });
  await store.handlers.onChange({ table: "cases", caseId: "case-w" });
  const state = controller.getState();
  assert.equal(state.conflict, null, "nothing to choose between");
  assert.equal(state.draftAnswers.addr_city, "Camden");
  controller.stop();
});

test("a refusal naming a field for the old case's save is not retried once another case is open", async () => {
  const { controller, store } = await openV2({
    answers: { tp_first_name: "Mei" },
    others: [{ id: "case-w", reference: "VT-WWWW-BBBB", stage: "draft", revision: 1, intakeVersion: 2, answers: {} }],
  });
  controller.editAnswers({ tp_first_name: "Ming", tp_dob: "1980-01-01" });
  const release = holdSaves(store);
  const saving = controller.saveAnswers();
  await new Promise((resolve) => setImmediate(resolve));
  await controller.selectCase("case-w");
  store.refusals.push(Object.assign(new Error("refused"), { code: "VALIDATION", field: "tp_dob" }));
  release();
  await assert.rejects(saving, { code: "VALIDATION" });
  assert.equal(store.writes.length, 1, "no retry for the case that was left");
  controller.stop();
});

// Fix round 1 (minor): Retry is a version-2 save like any other.
test("a sub-step change during a Retry sends no second save", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" } });
  controller.editAnswers({ tp_first_name: "Ming" });
  store.failNext = offline();
  await assert.rejects(controller.saveAnswers(), { code: "OFFLINE" });
  assert.equal(controller.getState().retryable, true);
  const release = holdSaves(store);
  const retrying = controller.retryLast();
  await new Promise((resolve) => setImmediate(resolve));
  const moving = controller.goToSubstep("before.service");
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(store.actCalls, 1, "one SAVE_ANSWERS only");
  release();
  await Promise.all([retrying, moving]);
  assert.equal(controller.getState().error, null, "no conflict banner");
  assert.equal(store.records.get("case-v2").answers.tp_first_name, "Ming");
  controller.stop();
});

// ---- cleanup: a create that lands after sign-out ---------------------------

test("a client's create that lands after sign-out reloads no list and selects nothing", async () => {
  const store = fakeStore();
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const create = store.createCase;
  store.createCase = async (request) => {
    await gate;
    return create(request);
  };
  const { controller } = build({ store });
  await controller.start();
  const creating = controller.createCase();
  await new Promise((resolve) => setImmediate(resolve));
  await controller.signOut();
  const before = store.calls.length;
  release();
  const receipt = await creating;
  assert.ok(receipt?.caseId, "the case exists: the receipt still comes back");
  assert.deepEqual(store.calls.slice(before), ["createCase"], "no list or case read for the signed-out window");
  const state = controller.getState();
  assert.equal(state.principal, null);
  assert.deepEqual(state.cases, []);
  assert.equal(state.selectedCaseId, null);
  assert.equal(state.savedCase, null);
  assert.equal(state.screen, "access");
  controller.stop();
});

test("an office create that lands after sign-out reloads no list", async () => {
  const { controller, store } = await startOffice();
  let before = 0;
  const result = await leaveMidCreate(controller, store, async () => {
    await controller.signOut();
    before = store.calls.length;
  });
  assert.deepEqual(result, { sent: false, reason: "left" });
  assert.deepEqual(store.calls.slice(before).filter((call) => call === "listCases"), [], "no list read after sign-out");
  assert.deepEqual(controller.getState().cases, []);
  controller.stop();
});

test("a client's create that lands after signing out and back in reloads no list and selects nothing", async () => {
  // A fresh principal object on every read, as the real store returns.
  const store = fakeStore();
  const getPrincipal = store.getPrincipal;
  store.getPrincipal = async () => ({ ...(await getPrincipal()) });
  let release;
  const gate = new Promise((resolve) => { release = resolve; });
  const create = store.createCase;
  store.createCase = async (request) => {
    await gate;
    return create(request);
  };
  const auth = { ...idleAuth(), verifyCode: async () => {} };
  const { controller } = build({ store, auth });
  await controller.start();
  const creating = controller.createCase();
  await new Promise((resolve) => setImmediate(resolve));
  await controller.signOut();
  await controller.verifyCode("123456");
  assert.equal(controller.getState().session, "present", "signed in again: the session alone looks unchanged");
  assert.ok(controller.getState().principal);
  const before = store.calls.length;
  release();
  await creating;
  assert.deepEqual(store.calls.slice(before), ["createCase"], "no list or case read for the earlier sign-in");
  const state = controller.getState();
  assert.equal(state.selectedCaseId, null);
  assert.equal(state.savedCase, null);
  assert.notEqual(state.screen, "reference");
  controller.stop();
});

// ---- cleanup follow-ups: the version-2 save path ----------------------------

const caseW = { id: "case-w", reference: "VT-WWWW-BBBB", stage: "draft", revision: 1, intakeVersion: 2, answers: {} };
const tick = () => new Promise((resolve) => setImmediate(resolve));

test("a save that lands after its case was left and opened again leaves the reopened draft at the saved values", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" }, others: [caseW] });
  controller.editAnswers({ tp_first_name: "Ming" });
  const release = holdSaves(store);
  const saving = controller.saveAnswers();
  await tick();
  await controller.selectCase("case-w");
  await controller.selectCase("case-v2");
  assert.equal(controller.getState().draftAnswers.tp_first_name, "Mei", "reopened from before the save");
  release();
  await saving;
  assert.equal(store.records.get("case-v2").answers.tp_first_name, "Ming", "the save landed");
  let state = controller.getState();
  assert.equal(state.savedCase.revision, 2);
  assert.equal(state.draftAnswers.tp_first_name, "Ming", "the reopened draft shows the saved values");
  assert.equal(state.dirty, false);
  assert.equal(state.editBaseRevision, null);
  assert.notEqual(state.saveState, "unsaved");
  // Nothing old goes back: the next save sends only what is typed now.
  controller.editAnswers({ addr_city: "Camden" });
  await controller.saveAnswers();
  assert.equal(store.writes.at(-1).expectedRevision, 2);
  assert.equal(store.records.get("case-v2").answers.tp_first_name, "Ming");
  assert.equal(store.records.get("case-v2").answers.addr_city, "Camden");
  state = controller.getState();
  assert.equal(state.saveState, "saved");
  assert.equal(state.conflict, null);
  controller.stop();
});

test("typing in the reopened case while the earlier opening's save is out is kept, and the newer save is a choice", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" }, others: [caseW] });
  controller.editAnswers({ tp_first_name: "Ming" });
  const release = holdSaves(store);
  const saving = controller.saveAnswers();
  await tick();
  await controller.selectCase("case-w");
  await controller.selectCase("case-v2");
  controller.editAnswers({ addr_city: "Camden" });
  release();
  await saving;
  const state = controller.getState();
  assert.equal(state.draftAnswers.addr_city, "Camden", "the reopened typing is kept");
  assert.equal(state.dirty, true);
  assert.equal(state.editBaseRevision, 1, "pinned to what the reopened draft was built from");
  assert.equal(state.saveState, "unsaved", "the earlier opening's save is not this draft's");
  assert.equal(state.conflict?.serverRevision, 2, "the save it did not see is a choice, never taken quietly");
  controller.stop();
});

test("a plain save, and a re-read of the open case while it is out, behave as before", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" } });
  controller.editAnswers({ tp_first_name: "Ming" });
  const release = holdSaves(store);
  const saving = controller.saveAnswers();
  await tick();
  // A refresh, a realtime catch-up and a board control's re-read of the same
  // case are the same opening: the save is still this draft's.
  await controller.refresh();
  await store.handlers.onChange({ table: "cases", caseId: "case-v2" });
  await controller.selectCase("case-v2", { navigate: false });
  controller.editAnswers({ addr_city: "Camden" });
  release();
  assert.ok(await saving);
  let state = controller.getState();
  assert.equal(state.savedCase.revision, 2);
  assert.equal(state.draftAnswers.tp_first_name, "Ming");
  assert.equal(state.draftAnswers.addr_city, "Camden", "typed while the save was out, kept");
  assert.equal(state.dirty, true);
  assert.equal(state.editBaseRevision, 2);
  assert.equal(state.conflict, null);
  await controller.saveAnswers();
  state = controller.getState();
  assert.equal(store.writes.at(-1).expectedRevision, 2);
  assert.equal(store.records.get("case-v2").answers.addr_city, "Camden");
  assert.equal(state.saveState, "saved");
  assert.equal(state.dirty, false);
  controller.stop();
});

test("two Saves waiting on a sub-step change's failing save: one fails, the other is not saved", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" } });
  controller.editAnswers({ tp_first_name: "Ming" });
  const release = holdSaves(store);
  const moving = controller.goToSubstep("before.service");
  await tick();
  const first = controller.saveAnswers();
  const second = controller.saveAnswers();
  store.failNext = offline();
  release();
  await moving;
  const [one, two] = await Promise.allSettled([first, second]);
  // The sub-step change shows nothing of its own: the first Save reports it.
  assert.equal(one.status, "rejected");
  assert.equal(one.reason.code, "OFFLINE");
  assert.deepEqual(two, { status: "fulfilled", value: null }, "reported once");
  const state = controller.getState();
  assert.equal(store.writes.length, 1);
  assert.equal(state.saveState, "failed");
  assert.equal(state.error?.code, "OFFLINE", "the banner shows it");
  assert.equal(state.retryable, true);
  assert.match(chip(controller), /^Not saved\./);
  controller.stop();
});

test("two Saves waiting on a Save that fails are not saved: the Save that sent it reports it", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" } });
  controller.editAnswers({ tp_first_name: "Ming" });
  const release = holdSaves(store);
  const owner = controller.saveAnswers();
  await tick();
  const first = controller.saveAnswers();
  const second = controller.saveAnswers();
  store.failNext = offline();
  release();
  const results = await Promise.allSettled([owner, first, second]);
  assert.equal(results[0].status, "rejected");
  assert.equal(results[0].reason.code, "OFFLINE");
  assert.deepEqual(results.slice(1), [
    { status: "fulfilled", value: null },
    { status: "fulfilled", value: null },
  ]);
  const state = controller.getState();
  assert.equal(store.writes.length, 1);
  assert.equal(state.saveState, "failed");
  assert.equal(state.error?.code, "OFFLINE");
  controller.stop();
});

test("Retry while a version-2 save is out answers null and sends nothing", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" } });
  controller.editAnswers({ tp_first_name: "Ming" });
  store.failNext = offline();
  await assert.rejects(controller.saveAnswers(), { code: "OFFLINE" });
  assert.equal(controller.getState().retryable, true);
  const release = holdSaves(store);
  const saving = controller.saveAnswers();
  await tick();
  const retrying = controller.retryLast();
  await tick();
  assert.equal(store.actCalls, 1, "only the Save's own SAVE_ANSWERS");
  release();
  assert.equal(await retrying, null);
  assert.ok(await saving);
  assert.equal(store.writes.length, 2);
  assert.equal(controller.getState().saveState, "saved");
  controller.stop();
});

test("a sub-step change whose save outlives its opening leaves the case opened again at its own place", async () => {
  const moving = await openV2({ answers: { tp_first_name: "Mei" }, others: [caseW] });
  moving.controller.editAnswers({ tp_first_name: "Ming" });
  const release = holdSaves(moving.store);
  const move = moving.controller.goToSubstep("income.wages");
  await tick();
  await moving.controller.selectCase("case-w");
  await moving.controller.selectCase("case-v2");
  const place = moving.controller.getState().formSubstep;
  release();
  await move;
  assert.equal(moving.controller.getState().formSubstep, place, "the move was the earlier opening's");
  moving.controller.stop();
});

test("a card mark whose pre-save outlives its opening is not sent to the case opened again", async () => {
  const marking = await openV2({ answers: { tp_first_name: "Mei" }, others: [caseW] });
  marking.controller.editAnswers({ tp_first_name: "Ming" });
  const release = holdSaves(marking.store);
  const mark = marking.controller.setDocumentCard("w2.household", "later");
  await tick();
  await marking.controller.selectCase("case-w");
  await marking.controller.selectCase("case-v2");
  release();
  assert.equal(await mark, null);
  assert.deepEqual(writesOf(marking.store, "SET_DOCUMENT_CARD"), [], "the mark was the earlier opening's");
  marking.controller.stop();
});

test("a Send whose save outlives its opening sends nothing from the draft opened again", async () => {
  const sending = await startOffice({ answers: { tp_first_name: "Mei" } });
  await sending.controller.openAddCase();
  sending.controller.editAnswers(makeSampleAnswers());
  sending.controller.togglePanel("confirmed");
  const release = holdSaves(sending.store);
  const send = sending.controller.saveOfficeDraft({ send: true });
  await tick();
  assert.equal(sending.controller.getState().savedCase.id, "case-2");
  await sending.controller.selectCase("case-v2");
  await sending.controller.openAddCase({ caseId: "case-2" });
  release();
  assert.deepEqual(await send, { sent: false, reason: "left" });
  assert.equal(writesOf(sending.store, "SUBMIT").length, 0);
  sending.controller.stop();
});

test("a save whose re-read fails after its case was opened again does not pin the reopened draft past what it read", async () => {
  const { controller, store } = await openV2({ answers: { tp_first_name: "Mei" }, others: [caseW] });
  controller.editAnswers({ tp_first_name: "Ming" });
  const release = holdSaves(store);
  const saving = controller.saveAnswers();
  await tick();
  await controller.selectCase("case-w");
  await controller.selectCase("case-v2");
  const getCase = store.getCase;
  store.getCase = async () => {
    throw offline();
  };
  release();
  await saving;
  store.getCase = getCase;
  assert.equal(controller.getState().savedCase.revision, 1, "the re-read failed");
  controller.editAnswers({ addr_city: "Camden" });
  assert.equal(controller.getState().editBaseRevision, 1, "pinned to what this opening read");
  await assert.rejects(controller.saveAnswers(), { code: "CONFLICT" });
  assert.equal(store.records.get("case-v2").answers.tp_first_name, "Ming", "the saved values are not put back quietly");
  assert.equal(controller.getState().conflict?.serverRevision, 2, "a choice instead");
  assert.equal(controller.getState().draftAnswers.addr_city, "Camden");
  controller.stop();
});

test("the 14446 gate: no move past step 0 until consented, and unticking keeps the answers (add-form-14446-consent)", async () => {
  const { controller } = await openV2({ answers: { vc_agree: null, tp_first_name: "Mei" } });
  await controller.goToSubstep("about.address");
  assert.equal(controller.currentSubstep(), "before.virtual");
  controller.editAnswers({ vc_agree: ["yes"] });
  await controller.goToSubstep("about.address");
  assert.equal(controller.currentSubstep(), "about.address");
  controller.editAnswers({ vc_agree: null });
  assert.equal(controller.currentSubstep(), "before.virtual");
  assert.equal(controller.getState().draftAnswers.tp_first_name, "Mei");
  controller.stop();
});

test("signing Form 14446 fills its date with today, and a typed date is kept (add-form-14446-consent)", async () => {
  const clock = () => new Date(2026, 1, 3, 10).getTime();
  const { controller } = await openV2({ clock, answers: { vc_tp_signature: null, vc_tp_date: null, marital_status: "married" } });
  controller.editAnswers({ vc_tp_signature: "M" });
  assert.equal(controller.getState().draftAnswers.vc_tp_date, "2026-02-03");
  controller.editAnswers({ vc_sp_date: "2026-01-30" });
  controller.editAnswers({ vc_sp_signature: "W" });
  assert.equal(controller.getState().draftAnswers.vc_sp_date, "2026-01-30");
  controller.editAnswers({ vc_tp_date: "2026-01-31" });
  controller.editAnswers({ vc_tp_signature: "Mei Chen" });
  assert.equal(controller.getState().draftAnswers.vc_tp_date, "2026-01-31", "a signature already filled fills nothing");
  controller.editAnswers({ gcf_consent: "yes", gcf_tp_signature: "Mei Chen" });
  assert.equal(controller.getState().draftAnswers.gcf_tp_date ?? null, null, "15080's dates are not filled");
  controller.stop();
});

test("a refusal is recorded before it is thrown, and offers no retry", async () => {
  const store = fakeStore();
  const { controller } = build({ store });
  await controller.start();
  await assert.rejects(controller.runAction("SUBMIT", { confirmed: true }), (error) => error.code === "NOT_FOUND");
  assert.deepEqual(controller.getState().error, { code: "NOT_FOUND", message: "Open an application first." });
  assert.equal(controller.getState().retryable, false);
  controller.stop();
});

test("noteLocalFailure records the error, and Try again runs its retry once, synchronously", async () => {
  const store = fakeStore();
  const { controller } = build({ store });
  await controller.start();
  let runs = 0;
  controller.noteLocalFailure({ code: "DRAFT", message: "The draft could not be made. Try again." }, () => {
    runs += 1;
  });
  assert.deepEqual(controller.getState().error, { code: "DRAFT", message: "The draft could not be made. Try again." });
  assert.equal(controller.getState().retryable, true);
  const pending = controller.retryLast();
  assert.equal(runs, 1, "a rebuilt draft must open its tab inside the press");
  assert.deepEqual(await pending, { local: true });
  assert.equal(controller.getState().error, null);
  assert.equal(await controller.retryLast(), null, "the retry is used up");
  assert.equal(runs, 1);
  controller.stop();
});

test("without a retry, noteLocalFailure offers Dismiss only", async () => {
  const store = fakeStore();
  const { controller } = build({ store });
  await controller.start();
  controller.noteLocalFailure({ code: "VALIDATION", message: "There is no assisted intake form on screen." });
  assert.equal(controller.getState().retryable, false);
  assert.equal(await controller.retryLast(), null);
  controller.stop();
});

test("a newer error, a dismiss or a sign-out drops the local retry", async () => {
  const store = fakeStore();
  const { controller } = build({ store });
  await controller.start();
  let runs = 0;
  const retry = () => {
    runs += 1;
  };
  controller.noteLocalFailure({ code: "DRAFT", message: "x" }, retry);
  controller.dismissError();
  assert.equal(await controller.retryLast(), null);
  controller.noteLocalFailure({ code: "DRAFT", message: "x" }, retry);
  await assert.rejects(controller.runAction("SUBMIT", { confirmed: true })); // a refusal: a newer error
  assert.equal(await controller.retryLast(), null);
  controller.noteLocalFailure({ code: "DRAFT", message: "x" }, retry);
  await controller.signOut();
  assert.equal(await controller.retryLast(), null);
  assert.equal(runs, 0);
  controller.stop();
});

test("a local failure during a failed save falls back to unsaved and keeps the draft", async () => {
  const store = fakeStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "draft", revision: 1, answers: {} }],
  });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  controller.editAnswers({ tp_first_name: "Mei" });
  store.failNext = Object.assign(new Error("offline"), { code: "OFFLINE" });
  await assert.rejects(controller.saveAnswers());
  assert.equal(controller.getState().saveState, "failed");
  controller.noteLocalFailure({ code: "DRAFT", message: "The draft could not be made. Try again." }, () => {});
  const state = controller.getState();
  assert.equal(state.saveState, "unsaved");
  assert.equal(state.dirty, true, "the draft is still here");
  assert.equal(state.error.code, "DRAFT");
  assert.deepEqual(await controller.retryLast(), { local: true }, "Try again is the draft's, not the dropped save's");
  controller.stop();
});

test("retryLast still replays a pending action when no local retry is pending", async () => {
  const store = fakeStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "draft", revision: 1, answers: {} }],
  });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  controller.editAnswers({ tp_first_name: "Mei" });
  store.failNext = Object.assign(new Error("offline"), { code: "OFFLINE" });
  await assert.rejects(controller.saveAnswers());
  assert.equal(controller.getState().retryable, true);
  const replay = await controller.retryLast();
  assert.ok(replay && !replay.local, "a replayed save is not a local retry");
  controller.stop();
});

// ---------------------------------------------------------------------------
// Lists that are loading or couldn't load (design D6)
// ---------------------------------------------------------------------------

const offlineList = () => async () => {
  throw Object.assign(new Error("offline"), { code: "OFFLINE" });
};

test("a dropped local retry takes its Try again with it", async () => {
  const store = fakeStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "draft", revision: 1, answers: {} }],
  });
  const { controller } = build({ store });
  await controller.start();
  let runs = 0;
  controller.noteLocalFailure({ code: "DRAFT", message: "The draft could not be made. Try again." }, () => {
    runs += 1;
  });
  assert.equal(controller.getState().retryable, true);
  controller.dismissError();
  assert.equal(controller.getState().retryable, false, "Dismiss drops the draft's Try again");
  // A focus or `online` re-read that fails offline: its banner offers no
  // Try again that would do nothing.
  store.listCases = offlineList();
  await controller.refresh();
  assert.equal(controller.getState().error.code, "OFFLINE");
  assert.equal(controller.getState().retryable, false, "no Try again that does nothing");
  assert.equal(await controller.retryLast(), null);
  // A newer error drops it too.
  controller.noteLocalFailure({ code: "DRAFT", message: "x" }, () => {
    runs += 1;
  });
  await controller.refresh();
  assert.equal(controller.getState().retryable, false, "a newer error drops the draft's Try again");
  // And a sign-out.
  controller.noteLocalFailure({ code: "DRAFT", message: "x" }, () => {
    runs += 1;
  });
  await controller.signOut();
  assert.equal(controller.getState().retryable, false);
  assert.equal(runs, 0);
  controller.stop();
});

test("a refusal replacing a retryable error offers no Try again", async () => {
  const store = fakeStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "draft", revision: 1, answers: {} }],
  });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  controller.editAnswers({ tp_first_name: "Mei" });
  store.failNext = Object.assign(new Error("offline"), { code: "OFFLINE" });
  await assert.rejects(controller.saveAnswers());
  assert.equal(controller.getState().retryable, true, "the offline save can be sent again");
  await assert.rejects(controller.runAction("DELETE_EVERYTHING", {}), (error) => error.code === "VALIDATION");
  assert.equal(controller.getState().error.code, "VALIDATION");
  assert.equal(controller.getState().retryable, false);
  controller.stop();
});

test("a save that fails after a draft failure keeps its own Try again", async () => {
  const store = fakeStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "draft", revision: 1, answers: {} }],
  });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  controller.noteLocalFailure({ code: "DRAFT", message: "The draft could not be made. Try again." }, () => {});
  controller.editAnswers({ tp_first_name: "Mei" });
  store.failNext = Object.assign(new Error("offline"), { code: "OFFLINE" });
  await assert.rejects(controller.saveAnswers());
  assert.equal(controller.getState().error.code, "OFFLINE");
  assert.equal(controller.getState().retryable, true, "the save's envelope can be sent again");
  const replay = await controller.retryLast();
  assert.ok(replay && !replay.local, "Try again re-sends the save, not the dropped draft");
  controller.stop();
});

test("every recorded error is counted", async () => {
  const store = fakeStore();
  const { controller } = build({ store });
  assert.equal(controller.getState().errorCount, 0);
  await controller.start();
  const before = controller.getState().errorCount;
  controller.noteLocalFailure({ code: "VALIDATION", message: "There is no assisted intake form on screen." });
  assert.equal(controller.getState().errorCount, before + 1, "noteLocalFailure");
  await assert.rejects(controller.runAction("SUBMIT", { confirmed: true }));
  assert.equal(controller.getState().errorCount, before + 2, "a refusal");
  store.listCases = offlineList();
  await controller.refresh();
  assert.equal(controller.getState().errorCount, before + 3, "a failed read (noteFailure)");
  // The same words again are still a new error.
  await controller.refresh();
  assert.equal(controller.getState().errorCount, before + 4);
  controller.stop();
});

test("clearError clears only its own error", async () => {
  const store = adminStaffStore({ cases: [sampleCase()] });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("fixture-a");
  let runs = 0;
  controller.noteLocalFailure({ code: "DRAFT", message: "The draft could not be made. Try again." }, () => {
    runs += 1;
  });
  controller.clearError("OFFLINE");
  assert.equal(controller.getState().error.code, "DRAFT", "another code is left alone");
  assert.equal(controller.getState().retryable, true);
  controller.clearError("DRAFT");
  assert.equal(controller.getState().error, null);
  assert.equal(controller.getState().retryable, false);
  assert.equal(await controller.retryLast(), null);
  assert.equal(runs, 0);
  controller.stop();
});

test("a list that never loaded says so, and Try again reads everything again", async () => {
  const store = adminStaffStore({ cases: [sampleCase()] });
  const realList = store.listCases;
  store.listCases = offlineList();
  const { controller } = build({ store });
  assert.equal(controller.getState().lists.cases, "loading");
  await controller.start();
  assert.equal(controller.getState().lists.cases, "failed");
  assert.equal(controller.getState().retryable, true);
  store.listCases = realList;
  store.calls.length = 0;
  assert.deepEqual(await controller.retryLast(), { local: true });
  const state = controller.getState();
  assert.equal(state.lists.cases, "ready");
  assert.equal(state.lists.assistance, "ready");
  assert.equal(state.cases.length, 1);
  assert.ok(store.calls.includes("listPeople"), "the people are read again");
  assert.ok(state.people.length > 0);
  assert.ok(state.workspace, "the workspace is read again");
  controller.stop();
});

test("a list that loaded once keeps its cases when a reload fails", async () => {
  const store = fakeStore({ cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "draft", revision: 1, answers: {} }] });
  const { controller } = build({ store });
  await controller.start();
  assert.equal(controller.getState().lists.cases, "ready");
  store.listCases = offlineList();
  await controller.refresh();
  assert.equal(controller.getState().lists.cases, "ready");
  assert.equal(controller.getState().cases.length, 1);
  assert.equal(controller.getState().error?.code, "OFFLINE", "the failed reload is still said");
  controller.stop();
});

test("a first load that fails after both lists are read still offers Try again", async () => {
  const store = adminStaffStore({ cases: [sampleCase()] });
  const realWorkspace = store.getWorkspace;
  store.getWorkspace = offlineList();
  const { controller } = build({ store });
  await controller.start();
  assert.equal(controller.getState().lists.cases, "ready");
  assert.equal(controller.getState().lists.assistance, "ready");
  assert.equal(controller.getState().workspace, null);
  assert.equal(controller.getState().error?.code, "OFFLINE");
  assert.equal(controller.getState().retryable, true, "Try again reads the rest");
  store.getWorkspace = realWorkspace;
  assert.deepEqual(await controller.retryLast(), { local: true });
  assert.ok(controller.getState().workspace, "the workspace is read");
  assert.equal(controller.getState().error, null);
  controller.stop();
});

test("an applicant's help-request list counts as loaded, and sign-out starts over", async () => {
  const store = fakeStore();
  const { controller } = build({ store });
  await controller.start();
  // The Roster's list is a staff admin's, read only on its screen: an
  // applicant never reads it. Nor the posted-update feed and table, which
  // are staff's, nor Season settings, a workspace admin's, nor the Schedule,
  // a schedule viewer's, nor My profile, a cleared staff window's.
  assert.deepEqual(controller.getState().lists, {
    cases: "ready",
    assistance: "ready",
    volunteers: "loading",
    updates: "loading",
    postedUpdates: "loading",
    seasonSettings: "loading",
    schedule: "loading",
    myProfile: "loading",
    myShifts: "loading",
  });
  await controller.signOut();
  assert.deepEqual(controller.getState().lists, {
    cases: "loading",
    assistance: "loading",
    volunteers: "loading",
    updates: "loading",
    postedUpdates: "loading",
    seasonSettings: "loading",
    schedule: "loading",
    myProfile: "loading",
    myShifts: "loading",
  });
  controller.stop();
});

test("a restored open case that also fails to load does not take Try again away from the lists", async () => {
  const shared = fakeSession();
  const record = { id: "case-a", reference: "VT-AAAA-BBBB", stage: "draft", revision: 1, answers: { ...CONSENT_14446 } };
  const store = fakeStore({ cases: [record] });
  const first = build({ store, sessionStorage: shared });
  await first.controller.start();
  await first.controller.selectCase("case-a");
  first.controller.stop();

  const realList = store.listCases;
  const realGet = store.getCase;
  store.listCases = offlineList();
  store.getCase = offlineList();
  const { controller } = build({ store, sessionStorage: shared });
  await controller.start();
  assert.equal(controller.getState().selectedCaseId, "case-a", "the open case was restored");
  assert.equal(controller.getState().lists.cases, "failed");
  assert.equal(controller.getState().retryable, true, "Try again is offered");
  store.listCases = realList;
  store.getCase = realGet;
  assert.deepEqual(await controller.retryLast(), { local: true });
  assert.equal(controller.getState().lists.cases, "ready");
  assert.equal(controller.getState().cases.length, 1);
  controller.stop();
});

test("a later refresh after a failed first load reads the people and the workspace too", async () => {
  const store = adminStaffStore({ cases: [sampleCase()] });
  const realList = store.listCases;
  store.listCases = offlineList();
  const { controller } = build({ store });
  await controller.start();
  assert.equal(controller.getState().lists.cases, "failed");
  assert.equal(controller.getState().people.length, 0);
  assert.equal(controller.getState().workspace, null);
  store.listCases = realList;
  store.calls.length = 0;
  await controller.refresh();
  const state = controller.getState();
  assert.equal(state.lists.cases, "ready");
  assert.equal(state.lists.assistance, "ready");
  assert.ok(state.people.length > 0, "the people are read");
  assert.ok(state.workspace, "the workspace is read");
  assert.ok(store.calls.includes("listPeople"), "listPeople was called again");
  store.calls.length = 0;
  await controller.refresh();
  assert.ok(!store.calls.includes("listPeople"), "once loaded, a refresh does not read the people again");
  controller.stop();
});

// ---------------------------------------------------------------------------
// The contact log (OpenSpec change add-contact-log)
// ---------------------------------------------------------------------------

const CONTACT_ENTRY = Object.freeze({
  contactedAt: "2026-09-04T12:00:00.000Z",
  direction: "outgoing",
  method: "phone",
  note: "Left word.",
  otherName: null,
  outcome: "left_voicemail",
  purpose: "ask_question",
  withWhom: "client",
});

const contactStore = () =>
  officeStore({
    cases: [
      {
        id: "case-a",
        reference: "VT-AAAA-BBBB",
        stage: "preparing",
        revision: 5,
        answers: {},
        contacts: [{ id: "contact-1", revision: 3, ...CONTACT_ENTRY }],
      },
    ],
  });

const readsOf = (store) =>
  store.calls.filter((entry) => entry === "getCase:case-a").length;

test("logging sends the task and no person, then re-reads the case", async () => {
  const store = contactStore();
  const { controller } = build({ store, newActionId: () => "action-1" });
  await controller.start();
  await controller.selectCase("case-a");
  const reads = readsOf(store);
  const request = await controller.logContact("case-a", CONTACT_ENTRY, "followup-1");
  assert.deepEqual(store.writes.at(-1), {
    actionId: "action-1",
    caseId: "case-a",
    followupId: "followup-1",
    entry: CONTACT_ENTRY,
  });
  assert.equal(request.actionId, "action-1");
  assert.equal(readsOf(store), reads + 1);
  assert.equal(controller.getState().savedCase.contacts.length, 2);
  assert.equal(controller.getState().busy, false);
  await controller.logContact("case-a", CONTACT_ENTRY);
  assert.equal(store.writes.at(-1).followupId, null);
  controller.stop();
});

test("editing sends the revision on screen", async () => {
  const store = contactStore();
  const { controller } = build({ store, newActionId: () => "action-2" });
  await controller.start();
  await controller.selectCase("case-a");
  await controller.editContact("contact-1", { ...CONTACT_ENTRY, note: "Changed." });
  assert.deepEqual(store.writes.at(-1), {
    actionId: "action-2",
    contactId: "contact-1",
    expectedRevision: 3,
    entry: { ...CONTACT_ENTRY, note: "Changed." },
  });
  assert.equal(controller.getState().savedCase.contacts[0].note, "Changed.");
  assert.equal(controller.getState().savedCase.contacts[0].revision, 4);
  controller.stop();
});

test("a conflicting edit shows the newest version", async () => {
  const store = contactStore();
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  const reads = readsOf(store);
  store.failNext = Object.assign(new Error("conflict"), { code: "CONFLICT" });
  await assert.rejects(
    controller.editContact("contact-1", CONTACT_ENTRY),
    (error) => error.code === "CONFLICT",
  );
  const state = controller.getState();
  assert.equal(state.error.code, "CONFLICT");
  assert.equal(
    state.error.message,
    "Someone else changed this contact. The newest version is shown — check it and try again.",
  );
  assert.equal(state.busy, false);
  assert.equal(readsOf(store), reads + 1);
  controller.stop();
});

test("a failed log shows the error and throws", async () => {
  const store = contactStore();
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  store.failNext = Object.assign(new Error("Pick an outcome."), { code: "VALIDATION" });
  await assert.rejects(
    controller.logContact("case-a", CONTACT_ENTRY),
    (error) => error.code === "VALIDATION",
  );
  assert.equal(controller.getState().error.code, "VALIDATION");
  assert.equal(controller.getState().error.message, "Pick an outcome.");
  assert.equal(controller.getState().busy, false);
  controller.stop();
});

test("an edit of a contact not on screen is refused without a call", async () => {
  const store = contactStore();
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  await assert.rejects(
    controller.editContact("contact-9", CONTACT_ENTRY),
    (error) => error.code === "NOT_FOUND",
  );
  assert.ok(!store.calls.includes("editContact"));
  assert.equal(controller.getState().error.code, "NOT_FOUND");
  controller.stop();
});

test("a contact log change on the open case re-reads it", async () => {
  const store = contactStore();
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  store.records.set("case-a", { ...store.records.get("case-a"), contacts: [] });
  for (const table of ["contact_log", "contact_log_versions"]) {
    const reads = readsOf(store);
    await store.handlers.onChange({
      table,
      eventType: "INSERT",
      id: "x",
      caseId: "case-a",
    });
    assert.equal(readsOf(store), reads + 1, table);
  }
  assert.deepEqual(controller.getState().savedCase.contacts, []);
  controller.stop();
});

// ---- screening starts when an admin opens a Request sent case ---------------

const RECEIVED = { id: "case-r", reference: "VT-RRRR-RRRR", stage: "received", revision: 3, answers: {} };
const adminPeople = [
  { id: "person-sam", name: "Sam", capabilities: ["admin", "followup"] },
  { id: "person-alex", name: "Alex", capabilities: ["prepare"] },
];
const startWrites = (store) => store.writes.filter((write) => write.type === "START_SCREENING");

test("an admin staff member opening a Request sent case starts screening, once", async () => {
  const store = adminStaffStore({ cases: [RECEIVED], people: adminPeople });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-r");
  await tick();
  assert.equal(startWrites(store).length, 1);
  assert.deepEqual(
    { ...startWrites(store)[0], actionId: "id" },
    { actionId: "id", caseId: "case-r", expectedRevision: 3, type: "START_SCREENING", payload: {} },
  );
  assert.equal(controller.getState().savedCase.stage, "screening", "the case was re-read");
  await controller.selectCase("case-r");
  await tick();
  assert.equal(startWrites(store).length, 1, "not twice");
  assert.equal(controller.getState().busy, false);
  assert.equal(controller.getState().error, null);
  controller.stop();
});

test("another admin got there first: no error, the case is re-read, nothing is sent twice", async () => {
  const store = adminStaffStore({ cases: [RECEIVED], people: adminPeople });
  // The other admin's start lands first: the case is already at screening
  // (revision 4) when ours is refused.
  const act = store.act;
  let first = true;
  store.act = async (action) => {
    if (first && action.type === "START_SCREENING") {
      first = false;
      store.writes.push(action);
      store.records.set("case-r", { ...RECEIVED, stage: "screening", revision: 4 });
      throw Object.assign(new Error("INVALID_TRANSITION"), { code: "INVALID_TRANSITION" });
    }
    return act(action);
  };
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-r");
  await tick();
  const state = controller.getState();
  assert.equal(state.error, null);
  assert.equal(state.retryable, false);
  assert.equal(state.savedCase.stage, "screening", "the case was re-read");
  assert.equal(startWrites(store).length, 1, "no second start");
  controller.stop();
});

test("offline on open: nothing shows, and a refresh sends the same start again", async () => {
  const store = adminStaffStore({ cases: [RECEIVED], people: adminPeople });
  store.failNext = Object.assign(new Error("offline"), { code: "OFFLINE" });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-r");
  await tick();
  assert.equal(controller.getState().error, null);
  assert.equal(controller.getState().connection, "offline", "the offline notice shows");
  assert.equal(controller.getState().retryable, false, "no Try again for a start");
  const first = startWrites(store)[0].actionId;
  await controller.refresh();
  await tick();
  assert.equal(startWrites(store).length, 2);
  assert.equal(startWrites(store)[1].actionId, first, "the same action id, so a receipt answers a replay");
  controller.stop();
});

test("a case past Request sent starts nothing", async () => {
  const store = adminStaffStore({ cases: [{ ...RECEIVED, stage: "screening" }], people: adminPeople });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-r");
  await tick();
  assert.equal(startWrites(store).length, 0);
  controller.stop();
});

test("selecting a case in place from a list is not an open", async () => {
  const store = adminStaffStore({ cases: [RECEIVED], people: adminPeople });
  const { controller } = build({ store });
  await controller.start();
  // Follow-ups' Log contact and the Mark buttons read the case without leaving
  // the list; after start() the window is on its home screen, not a case page.
  await controller.selectCase("case-r", { navigate: false });
  await tick();
  assert.notEqual(controller.getState().screen, "staff-case");
  assert.equal(startWrites(store).length, 0);
  controller.stop();
});

test("a reload on the case page starts screening", async () => {
  const store = adminStaffStore({ cases: [RECEIVED], people: adminPeople });
  // The window's stored record (window-state.mjs), under the staff member's
  // user id: this case open on the staff case page.
  const sessionStorage = fakeSession({
    "vitally:client:v1:p1": JSON.stringify({
      screen: "staff-case",
      selectedCaseId: "case-r",
    }),
  });
  const { controller } = build({ store, sessionStorage });
  await controller.start();
  await tick();
  assert.equal(controller.getState().screen, "staff-case");
  assert.equal(startWrites(store).length, 1);
  controller.stop();
});

test("a restored staff window on a past-season case goes home", async () => {
  // The store answers a past-season case as absent (NOT_FOUND, from VT002),
  // so the restore takes the same path as any gone case: home, no error.
  const store = adminStaffStore({ cases: [RECEIVED], people: adminPeople });
  const sessionStorage = fakeSession({
    "vitally:client:v1:p1": JSON.stringify({ screen: "staff-case", selectedCaseId: "case-2025" }),
  });
  const { controller } = build({ store, sessionStorage });
  await controller.start();
  const state = controller.getState();
  assert.ok(store.calls.includes("getCase:case-2025"), "the saved id was read");
  assert.equal(state.screen, "staff");
  assert.equal(state.selectedCaseId, null);
  assert.equal(state.error, null, "no error toast");
  controller.stop();
});

test("the connection's return sends the held start, unchanged", async () => {
  const store = adminStaffStore({ cases: [RECEIVED], people: adminPeople });
  store.failNext = Object.assign(new Error("offline"), { code: "OFFLINE" });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-r");
  await tick();
  assert.equal(controller.getState().connection, "offline", "the offline notice shows");
  await store.handlers.onConnection("offline");
  await store.handlers.onConnection("online");
  await tick();
  assert.equal(controller.getState().connection, "online");
  const sent = startWrites(store);
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[1], sent[0], "the same action, id and revision alike");
  controller.stop();
});

test("a race that leaves the case at Request sent tries once more, at the new revision", async () => {
  const store = adminStaffStore({ cases: [RECEIVED], people: adminPeople });
  // The first start meets a case that moved on (another admin logged a
  // contact): revision 4, still Request sent.
  const act = store.act;
  let first = true;
  store.act = async (action) => {
    if (first && action.type === "START_SCREENING") {
      first = false;
      store.writes.push(action);
      store.records.set("case-r", { ...RECEIVED, revision: 4 });
      throw Object.assign(new Error("CONFLICT"), { code: "CONFLICT" });
    }
    return act(action);
  };
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-r");
  await tick();
  const sent = startWrites(store);
  assert.equal(sent.length, 2);
  assert.notEqual(sent[1].actionId, sent[0].actionId, "a fresh action");
  assert.equal(sent[1].expectedRevision, 4);
  assert.equal(controller.getState().error, null);
  controller.stop();
});

test("a refusal that isn't a race is given up on for this case", async () => {
  const store = adminStaffStore({ cases: [RECEIVED], people: adminPeople });
  store.failNext = Object.assign(new Error("FORBIDDEN"), { code: "FORBIDDEN" });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-r");
  await tick();
  await controller.refresh();
  await tick();
  assert.equal(startWrites(store).length, 1, "no retry on every refresh");
  assert.equal(controller.getState().error, null);
  controller.stop();
});

test("a held start is sent after the admin's own pending action goes through", async () => {
  const store = adminStaffStore({ cases: [RECEIVED], people: adminPeople });
  store.failNext = Object.assign(new Error("offline"), { code: "OFFLINE" });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-r");
  await tick();
  assert.equal(startWrites(store).length, 1, "the start is held");
  // The admin presses an action while still offline: it is held too.
  store.failNext = Object.assign(new Error("offline"), { code: "OFFLINE" });
  await assert.rejects(controller.runAction("ESCALATE_CONTACT", {}));
  assert.equal(controller.getState().retryable, true);
  // The connection returns, but the action is still pending: no start yet.
  await store.handlers.onConnection("online");
  await tick();
  assert.equal(startWrites(store).length, 1, "waits for the pending action");
  // Try again: the action goes through, then the held start is sent, unchanged.
  await controller.retryLast();
  await tick();
  const sent = startWrites(store);
  assert.equal(sent.length, 2);
  assert.deepEqual(sent[1], sent[0], "the same action, id and revision alike");
  assert.equal(controller.getState().error, null);
  controller.stop();
});

test("a case action pressed while the start is out waits for it and pins the new revision", async () => {
  const store = adminStaffStore({ cases: [RECEIVED], people: adminPeople });
  const act = store.act;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  store.act = async (action) => {
    if (action.type === "START_SCREENING") await gate;
    return act(action);
  };
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-r");
  await tick();
  const pressed = controller.runAction("ESCALATE_CONTACT", {});
  await tick();
  assert.equal(store.writes.filter((write) => write.type === "ESCALATE_CONTACT").length, 0, "held back");
  release();
  await pressed;
  await tick();
  const types = store.writes.map((write) => write.type);
  assert.deepEqual(types, ["START_SCREENING", "ESCALATE_CONTACT"], "the start first");
  assert.equal(store.writes[1].expectedRevision, 4, "the revision after the start");
  assert.equal(controller.getState().error, null);
  controller.stop();
});

test("a held start belongs to its case: opening another case drops it", async () => {
  const other = { ...RECEIVED, id: "case-b", reference: "VT-BBBB-BBBB" };
  const store = adminStaffStore({ cases: [RECEIVED, other], people: adminPeople });
  store.failNext = Object.assign(new Error("offline"), { code: "OFFLINE" });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-r");
  await tick();
  assert.equal(startWrites(store).length, 1, "case A's start is held");
  await controller.selectCase("case-b");
  await tick();
  await store.handlers.onConnection("offline");
  await store.handlers.onConnection("online");
  await tick();
  const sent = startWrites(store);
  assert.deepEqual(sent.map((write) => write.caseId), ["case-r", "case-b"], "A is not resent; B has its own");
  assert.notEqual(sent[1].actionId, sent[0].actionId);
  controller.stop();
});

test("signing out drops a held start: nothing is sent when the connection returns", async () => {
  const store = adminStaffStore({ cases: [RECEIVED], people: adminPeople });
  store.failNext = Object.assign(new Error("offline"), { code: "OFFLINE" });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-r");
  await tick();
  assert.equal(startWrites(store).length, 1, "the start is held");
  await controller.signOut();
  await controller.refresh();
  await tick();
  assert.equal(startWrites(store).length, 1, "nothing resent");
  controller.stop();
});

test("a start skipped while a contact write is out is sent when the write settles", async () => {
  const store = adminStaffStore({ cases: [RECEIVED], people: adminPeople });
  const logContact = store.logContact;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  store.logContact = async (request) => {
    await gate;
    return logContact(request);
  };
  const { controller } = build({ store });
  await controller.start();
  // Read in place from a list, so this is not an open yet.
  await controller.selectCase("case-r", { navigate: false });
  await tick();
  assert.equal(startWrites(store).length, 0, "not an open");
  const logged = controller.logContact("case-r", CONTACT_ENTRY);
  await tick();
  assert.equal(controller.getState().busy, true, "the write is out");
  // The case page opens while the write is out: the start is skipped.
  await controller.selectCase("case-r");
  await tick();
  assert.equal(startWrites(store).length, 0, "skipped while busy");
  release();
  await logged;
  await tick();
  assert.equal(startWrites(store).length, 1, "sent once the write settles");
  assert.equal(controller.getState().savedCase.stage, "screening");
  assert.equal(controller.getState().error, null);
  controller.stop();
});

// A store whose first START_SCREENING is held open until `release()`.
function storeHoldingFirstStart(cases) {
  const store = adminStaffStore({ cases, people: adminPeople });
  const act = store.act;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  let held = false;
  store.act = async (action) => {
    if (action.type === "START_SCREENING" && !held) {
      held = true;
      await gate;
    }
    return act(action);
  };
  return { store, release };
}

test("a press that waited for the start is not sent for another case opened meanwhile", async () => {
  const other = { ...RECEIVED, id: "case-b", reference: "VT-BBBB-BBBB" };
  const { store, release } = storeHoldingFirstStart([RECEIVED, other]);
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-r");
  await tick();
  const pressed = controller.runAction("ESCALATE_CONTACT", {});
  await tick();
  await controller.selectCase("case-b");
  release();
  assert.equal(await pressed, null, "a press for the case that was left sends nothing");
  await tick();
  assert.equal(store.writes.filter((write) => write.type === "ESCALATE_CONTACT").length, 0);
  assert.equal(controller.getState().selectedCaseId, "case-b");
  assert.equal(controller.getState().error, null);
  controller.stop();
});

test("a second press while one waits for the start does nothing", async () => {
  const { store, release } = storeHoldingFirstStart([RECEIVED]);
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-r");
  await tick();
  const first = controller.runAction("ESCALATE_CONTACT", {});
  await tick();
  assert.equal(await controller.runAction("ESCALATE_CONTACT", {}), null, "the second press is ignored");
  release();
  await first;
  await tick();
  const sent = store.writes.filter((write) => write.type === "ESCALATE_CONTACT");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].expectedRevision, 4);
  assert.equal(controller.getState().error, null);
  controller.stop();
});

const unsignedStore = () => {
  const store = officeStore({
    cases: [
      { id: "case-a", reference: "VT-A", stage: "review_approved", revision: 4, answers: {} },
      { id: "case-b", reference: "VT-B", stage: "review_approved", revision: 2, answers: {} },
    ],
  });
  store.closeUnsigned = async (request) => {
    store.calls.push("closeUnsigned");
    store.writes.push(request);
    const failure = store.failNext;
    if (failure) {
      store.failNext = null;
      throw failure;
    }
    for (const { caseId } of request.cases)
      store.records.set(caseId, { ...store.records.get(caseId), stage: "closed" });
    return {
      actionId: request.actionId,
      cases: request.cases.map(({ caseId, revision }) => ({ caseId, reference: "R", revision: revision + 1 })),
    };
  };
  return store;
};

test("closeUnsigned sends the ticked list and applies revisions", async () => {
  const store = unsignedStore();
  const { controller } = build({ store, newActionId: () => "action-7" });
  await controller.start();
  controller.openDialog("close-unsigned");
  await controller.closeUnsigned([{ caseId: "case-a", revision: 4 }]);
  assert.deepEqual(store.writes.at(-1), {
    actionId: "action-7",
    cases: [{ caseId: "case-a", revision: 4 }],
    confirmed: true,
  });
  const state = controller.getState();
  assert.equal(state.cases.find((c) => c.id === "case-a").stage, "closed");
  assert.equal(state.cases.find((c) => c.id === "case-b").stage, "review_approved");
  assert.equal(state.busy, false);
  controller.stop();
});

test("closeUnsigned conflict re-reads", async () => {
  const store = unsignedStore();
  const { controller } = build({ store, newActionId: () => "action-8" });
  await controller.start();
  controller.openDialog("close-unsigned");
  const before = structuredClone(controller.getState().cases);
  // Another admin moves case-b first; the call changes nothing.
  store.records.set("case-b", { ...store.records.get("case-b"), stage: "closed" });
  store.failNext = Object.assign(new Error("A case moved."), { code: "CONFLICT" });
  const reads = store.calls.filter((c) => c === "listCases").length;
  await assert.rejects(
    controller.closeUnsigned([
      { caseId: "case-a", revision: 4 },
      { caseId: "case-b", revision: 2 },
    ]),
    (error) => error.code === "CONFLICT",
  );
  const state = controller.getState();
  assert.equal(store.calls.filter((c) => c === "listCases").length, reads + 1);
  assert.equal(state.dialog, "close-unsigned");
  assert.equal(state.error.code, "CONFLICT");
  assert.equal(state.cases.find((c) => c.id === "case-a").stage, "review_approved");
  assert.equal(state.cases.find((c) => c.id === "case-b").stage, "closed");
  assert.equal(state.busy, false);
  // The re-read list is a new list: the dialog asks for its confirmation again
  // (the page drops the ticked box when the key changes) and the button is drawn
  // disabled.
  assert.notEqual(closeUnsignedListKey(state.cases), closeUnsignedListKey(before));
  const html = closeUnsignedDialogBody({ cases: state.cases });
  assert.doesNotMatch(html, /id="field-close-unsigned-confirmed"[^>]*checked/);
  assert.match(html, /id="close-unsigned-submit"[^>]*disabled/);
  controller.stop();
});

// ---------------------------------------------------------------------------
// The shaded section (change add-preparer-13614c-fields, design D5)
// ---------------------------------------------------------------------------

const shadedStore = () =>
  fakeStore({
    principal: { userId: "p1", workspaceId: "w1", access: "staff", personId: "alex" },
    people: [{ id: "alex", name: "Alex", capabilities: ["prepare"] }],
    cases: [
      {
        id: "case-s",
        reference: "VT-SHAD-ED22",
        stage: "preparing",
        revision: 7,
        answers: {},
        preparerId: "alex",
        participants: ["alex"],
        preparerShadedFields: [],
      },
    ],
  });

test("saveShadedSection sends the latest revision", async () => {
  const store = shadedStore();
  let next = 0;
  const { controller } = build({ store, newActionId: () => `action-${(next += 1)}` });
  await controller.start();
  await controller.selectCase("case-s");
  // The office logs a contact meanwhile: realtime brings the newer revision.
  store.records.set("case-s", { ...store.records.get("case-s"), revision: 9 });
  await store.handlers.onChange({ table: "cases", eventType: "UPDATE", id: "case-s", caseId: "case-s" });
  const fields = { incomeW2s: true, incomeW2sCount: 2 };
  await controller.saveShadedSection(fields, 0);
  const sent = store.writes.at(-1);
  assert.equal(sent.type, "SAVE_PREPARER_FIELDS");
  assert.equal(sent.caseId, "case-s");
  assert.equal(sent.expectedRevision, 9);
  assert.ok(!("personId" in sent));
  assert.deepEqual(sent.payload, { fields, basedOnVersion: 0 });
  // Saved, in place beside the upload control.
  assert.deepEqual(controller.getState().shadedStatus, { caseId: "case-s", text: "Saved" });
  controller.stop();
});

// The read of an uploaded copy is held until the preparer confirms
// (change guard-shaded-upload-against-preview, design D1).

const shadedSends = (store) => store.writes.filter((write) => write.type === "SAVE_PREPARER_FIELDS");

async function openShadedCase({ withSecondCase = false } = {}) {
  const store = shadedStore();
  if (withSecondCase)
    store.records.set("case-t", { ...store.records.get("case-s"), id: "case-t", reference: "VT-SHAD-ED33", revision: 3 });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-s");
  return { store, controller };
}

test("a reviewed upload is sent only on confirm", async () => {
  const { store, controller } = await openShadedCase();
  controller.reviewShadedCopy({ values: { incomeW2s: true }, version: 0, preview: false });
  assert.equal(shadedSends(store).length, 0);
  assert.deepEqual(controller.getState().shadedReview, {
    caseId: "case-s",
    values: { incomeW2s: true },
    version: 0,
    preview: false,
  });
  assert.ok(await controller.confirmShadedReview());
  const sends = shadedSends(store);
  assert.equal(sends.length, 1);
  assert.equal(sends[0].caseId, "case-s");
  assert.deepEqual(sends[0].payload, { fields: { incomeW2s: true }, basedOnVersion: 0 });
  const state = controller.getState();
  assert.equal(state.shadedReview, null);
  assert.deepEqual(state.shadedStatus, { caseId: "case-s", text: "Saved" });
  controller.stop();
});

test("a new upload under review clears this case's upload error and Saved", async () => {
  const { controller } = await openShadedCase();
  controller.noteLocalFailure({ code: "VALIDATION", message: "This file isn't a PDF the editor can read.", place: SHADED_UPLOAD });
  controller.reviewShadedCopy({ values: { incomeW2s: true }, version: 0, preview: true });
  const state = controller.getState();
  assert.equal(state.error, null);
  assert.equal(state.shadedStatus, null);
  assert.equal(state.shadedReview.preview, true);
  controller.stop();
});

test("cancel sends nothing", async () => {
  const { store, controller } = await openShadedCase();
  controller.reviewShadedCopy({ values: { incomeW2s: true }, version: 0, preview: false });
  controller.cancelShadedReview();
  assert.equal(shadedSends(store).length, 0);
  assert.equal(controller.getState().shadedReview, null);
  assert.equal(await controller.confirmShadedReview(), null);
  assert.equal(shadedSends(store).length, 0);
  controller.stop();
});

test("a case switch drops the review", async () => {
  const { store, controller } = await openShadedCase({ withSecondCase: true });
  controller.reviewShadedCopy({ values: { incomeW2s: true }, version: 0, preview: false });
  await controller.selectCase("case-t");
  assert.equal(controller.getState().shadedReview, null);
  assert.equal(await controller.confirmShadedReview(), null);
  assert.equal(shadedSends(store).length, 0);
  controller.stop();
});

test("sign-out drops the review", async () => {
  const { store, controller } = await openShadedCase();
  controller.reviewShadedCopy({ values: { incomeW2s: true }, version: 0, preview: false });
  await controller.signOut();
  assert.equal(controller.getState().shadedReview, null);
  assert.equal(await controller.confirmShadedReview(), null);
  assert.equal(shadedSends(store).length, 0);
  controller.stop();
});

test("the review survives a state change", async () => {
  const { store, controller } = await openShadedCase();
  const values = { incomeW2s: true, incomeW2sCount: 2 };
  controller.reviewShadedCopy({ values, version: 0, preview: false });
  // The office logs a contact meanwhile: realtime brings the newer revision.
  store.records.set("case-s", { ...store.records.get("case-s"), revision: 9 });
  await store.handlers.onChange({ table: "cases", eventType: "UPDATE", id: "case-s", caseId: "case-s" });
  const state = controller.getState();
  assert.equal(state.savedCase.revision, 9);
  assert.equal(state.shadedReview.caseId, "case-s");
  assert.deepEqual(state.shadedReview.values, values);
  // Confirming then sends it on the newer revision.
  await controller.confirmShadedReview();
  assert.equal(shadedSends(store).at(-1).expectedRevision, 9);
  controller.stop();
});

test("confirm is single-flight", async () => {
  const { store, controller } = await openShadedCase();
  controller.reviewShadedCopy({ values: { incomeW2s: true }, version: 0, preview: false });
  const first = controller.confirmShadedReview();
  assert.equal(await controller.confirmShadedReview(), null);
  await first;
  assert.equal(shadedSends(store).length, 1);
  controller.stop();
});

test("a CONFLICT after confirm keeps the stale-copy sentence", async () => {
  const { store, controller } = await openShadedCase();
  controller.reviewShadedCopy({ values: { incomeW2s: true }, version: 0, preview: false });
  // The section itself was saved since the copy was downloaded (version 0).
  store.records.set("case-s", {
    ...store.records.get("case-s"),
    revision: 8,
    preparerShadedFields: [{ version: 1, fields: {} }],
  });
  store.failNext = Object.assign(new Error("stale"), { code: "CONFLICT" });
  await assert.rejects(controller.confirmShadedReview(), (error) => error.code === "CONFLICT");
  assert.equal(shadedSends(store).length, 1);
  const state = controller.getState();
  assert.equal(state.error.place, SHADED_UPLOAD);
  assert.equal(
    state.error.message,
    "The shaded section was saved since this copy was downloaded. Download a fresh copy and fill that one.",
  );
  assert.equal(state.shadedReview, null);
  assert.equal(state.retryable, false);
  controller.stop();
});

test("an upload refused only because the case moved is sent once more on the new revision", async () => {
  const store = shadedStore();
  let next = 0;
  const { controller } = build({ store, newActionId: () => `action-${(next += 1)}` });
  await controller.start();
  await controller.selectCase("case-s");
  // The office records materials in another window; this window hasn't heard yet.
  store.records.set("case-s", { ...store.records.get("case-s"), revision: 8 });
  store.failNext = Object.assign(new Error("CONFLICT"), { code: "CONFLICT" });
  const fields = { incomeW2s: true, incomeW2sCount: 2 };
  assert.ok(await controller.saveShadedSection(fields, 0));
  const sends = store.writes.filter((write) => write.type === "SAVE_PREPARER_FIELDS");
  assert.equal(sends.length, 2);
  assert.equal(sends[0].expectedRevision, 7);
  assert.equal(sends[1].expectedRevision, 8);
  assert.notEqual(sends[0].actionId, sends[1].actionId);
  assert.deepEqual(sends[1].payload, { fields, basedOnVersion: 0 });
  const state = controller.getState();
  assert.equal(state.error, null);
  assert.deepEqual(state.shadedStatus, { caseId: "case-s", text: "Saved" });
  controller.stop();
});

test("an upload is never sent again to a case opened while it was out", async () => {
  const store = shadedStore();
  store.records.set("case-t", { ...store.records.get("case-s"), id: "case-t", reference: "VT-SHAD-ED33", revision: 3 });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-s");
  // The first send meets a CONFLICT, and the preparer opens another case meanwhile;
  // that case's section is also at version 0, as the copy's was.
  const act = store.act;
  let first = true;
  store.act = async (action) => {
    if (first) {
      first = false;
      await controller.selectCase("case-t");
      store.failNext = Object.assign(new Error("CONFLICT"), { code: "CONFLICT" });
    }
    return act(action);
  };
  assert.equal(await controller.saveShadedSection({ incomeW2s: true }, 0), null);
  const sends = store.writes.filter((write) => write.type === "SAVE_PREPARER_FIELDS");
  assert.equal(sends.length, 1);
  assert.equal(sends[0].caseId, "case-s");
  const state = controller.getState();
  assert.equal(state.savedCase.id, "case-t");
  // Nothing about case-s is said on case-t.
  assert.equal(state.shadedStatus, null);
  assert.equal(state.error, null);
  controller.stop();
});

test("an upload whose resend meets the case moving again asks for the same file again", async () => {
  const store = shadedStore();
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-s");
  // Every send meets a newer case revision; the section stays at version 0.
  const act = store.act;
  store.act = async (action) => {
    const record = store.records.get(action.caseId);
    store.records.set(action.caseId, { ...record, revision: record.revision + 1 });
    store.failNext = Object.assign(new Error("CONFLICT"), { code: "CONFLICT" });
    return act(action);
  };
  await assert.rejects(controller.saveShadedSection({ incomeW2s: true }, 0));
  assert.equal(store.writes.filter((write) => write.type === "SAVE_PREPARER_FIELDS").length, 2);
  const state = controller.getState();
  assert.equal(state.error.place, SHADED_UPLOAD);
  assert.equal(state.error.message, "The case changed while this copy was being saved. Upload the same file again.");
  assert.equal(state.retryable, false);
  assert.equal(state.shadedStatus, null);
  controller.stop();
});

test("a refused shaded save is said beside the upload control, with Dismiss only", async () => {
  const store = shadedStore();
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-s");
  // The section itself was saved since the copy was downloaded (version 0).
  store.records.set("case-s", {
    ...store.records.get("case-s"),
    revision: 8,
    preparerShadedFields: [{ version: 1, fields: {} }],
  });
  store.failNext = Object.assign(new Error("stale"), { code: "CONFLICT" });
  await assert.rejects(controller.saveShadedSection({}, 0), (error) => error.code === "CONFLICT");
  // A stale copy is not sent again.
  assert.equal(store.writes.filter((write) => write.type === "SAVE_PREPARER_FIELDS").length, 1);
  const state = controller.getState();
  // One name for the place, from contracts.mjs, shared by the controller and the page.
  assert.equal(SHADED_UPLOAD, "shaded-upload");
  assert.equal(state.error.place, SHADED_UPLOAD);
  assert.equal(
    state.error.message,
    "The shaded section was saved since this copy was downloaded. Download a fresh copy and fill that one.",
  );
  assert.equal(state.retryable, false);
  assert.equal(state.shadedStatus, null);
  // An unknown outcome is not offered again either: the upload is pressed again instead.
  store.failNext = Object.assign(new Error("offline"), { code: "OFFLINE" });
  await assert.rejects(controller.saveShadedSection({}, 0), (error) => error.code === "OFFLINE");
  assert.equal(controller.getState().retryable, false);
  assert.equal(controller.getState().error.place, SHADED_UPLOAD);
  assert.equal(await controller.retryLast(), null);
  // A failure the page records itself (a file it couldn't read) goes to the same place.
  controller.noteLocalFailure({ code: "VALIDATION", message: "This file isn't a PDF the editor can read.", place: SHADED_UPLOAD });
  assert.equal(controller.getState().error.place, SHADED_UPLOAD);
  controller.stop();
});

test("a second shaded save while one is out does nothing", async () => {
  const store = shadedStore();
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-s");
  const first = controller.saveShadedSection({ incomeW2s: true }, 0);
  assert.equal(await controller.saveShadedSection({ incomeW2s: true }, 0), null);
  await first;
  assert.equal(store.writes.filter((write) => write.type === "SAVE_PREPARER_FIELDS").length, 1);
  controller.stop();
});

test("an editor's shaded save leaves its refusals to the editor", async () => {
  const store = shadedStore();
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-s");
  for (const code of ["CONFLICT", "INVALID_TRANSITION", "OFFLINE"]) {
    store.failNext = Object.assign(new Error(code), { code });
    await assert.rejects(
      controller.saveShadedSection({ incomeW2s: true }, 0, { from: "editor" }),
      (error) => error.code === code,
    );
    const state = controller.getState();
    // The editor says it in its own status; nothing is said behind it.
    assert.equal(state.error, null, code);
    assert.equal(state.retryable, false, code);
    assert.equal(state.shadedStatus, null, code);
    assert.equal(await controller.retryLast(), null, code);
  }
  // An accepted save says Saved beside the tools, as an upload does.
  await controller.saveShadedSection({ incomeW2s: true }, 0, { from: "editor" });
  assert.deepEqual(controller.getState().shadedStatus, { caseId: "case-s", text: "Saved" });
  controller.stop();
});

test("an editor's save sent again after a CONFLICT goes out on the re-read revision", async () => {
  const store = shadedStore();
  let next = 0;
  const { controller } = build({ store, newActionId: () => `action-${(next += 1)}` });
  await controller.start();
  await controller.selectCase("case-s");
  // Another window moved the case (materials, say).
  (await store.getCase("case-s")).revision = 8;
  store.failNext = Object.assign(new Error("CONFLICT"), { code: "CONFLICT" });
  await assert.rejects(controller.saveShadedSection({ incomeW2s: true }, 0, { from: "editor" }));
  // The CONFLICT re-read the case; the section is still at the editor's version.
  assert.equal((controller.getState().savedCase.preparerShadedFields ?? [])[0]?.version ?? 0, 0);
  // The second send is not blocked by the first, and is not a retry envelope.
  assert.ok(await controller.saveShadedSection({ incomeW2s: true }, 0, { from: "editor" }));
  const sends = store.writes.filter((write) => write.type === "SAVE_PREPARER_FIELDS");
  assert.equal(sends.length, 2);
  assert.notEqual(sends[0].actionId, sends[1].actionId);
  // Pinned to the revision the window holds after the re-read, never older.
  assert.equal(sends[1].expectedRevision, 8);
  assert.equal(controller.getState().error, null);
  controller.stop();
});

test("an editor that couldn't be opened is recorded in the shaded panel, with Try again", async () => {
  const store = shadedStore();
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-s");
  let opened = 0;
  controller.noteLocalFailure(
    { code: "EDITOR", message: "The editor could not be opened. Try again, or use Download to fill elsewhere.", place: SHADED_EDITOR },
    () => void (opened += 1),
  );
  assert.equal(SHADED_EDITOR, "shaded-editor");
  assert.equal(controller.getState().error.place, SHADED_EDITOR);
  assert.equal(controller.getState().retryable, true);
  assert.deepEqual(await controller.retryLast(), { local: true });
  assert.equal(opened, 1);
  assert.equal(controller.getState().error, null);
  controller.stop();
});

// ---------------------------------------------------------------------------
// A staff account acts as its own person (add-staff-identity, design D9)
// ---------------------------------------------------------------------------

const STAFF_PRINCIPAL = Object.freeze({
  userId: "user-riley",
  workspaceId: "w1",
  access: "staff",
  email: "riley.park@example.test",
  personId: "person-riley",
  personName: "Riley Park",
});
const staffPeople = [
  { id: "person-riley", name: "Riley Park", capabilities: ["prepare", "admin", "followup"] },
  { id: "person-sam", name: "Sam", capabilities: ["admin", "followup"] },
];
const staffStore = (overrides = {}) =>
  fakeStore({ principal: { ...STAFF_PRINCIPAL }, people: staffPeople, ...overrides });

test("a staff start loads the staff landing and acts as the staff person", async () => {
  const store = staffStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "preparing", revision: 1, answers: {} }],
  });
  const { controller } = build({ store });
  await controller.start();
  const state = controller.getState();
  assert.equal(state.screen, "staff");
  assert.ok(store.calls.includes("listPeople"));
  assert.ok(store.calls.includes("listAssistance"));
  assert.ok(state.workspace, "the workspace is read");
  await controller.selectCase("case-a");
  assert.equal(controller.getState().screen, "staff-case");
  controller.stop();
});

// The staff twin of staff-views' "the viewer's own case ... show the
// revealable phone" and "someone else's case show the locked phone": the board
// is drawn from the controller's own state, so the viewer is whatever person
// the controller says this window acts as.
test("a staff board reveals the phone of the staff person's own case and locks another's", async () => {
  const boardRow = (html, reference) =>
    html.split('<tr class="board-row').slice(1).find((row) => row.includes(reference))?.split("</tr>")[0] ?? "";
  const onBoard = (overrides) => ({
    stage: "preparing",
    revision: 3,
    preparationVersion: 0,
    answers: { service: "Drop-off", language: "English" },
    intakeVerified: true,
    reviewerId: null,
    lastRemindedAt: null,
    updatedAt: "2026-09-12T16:30:00.000Z",
    phone: "2155550123",
    ...overrides,
  });
  const store = staffStore({
    // Riley is a volunteer here: office staff see every phone, which would
    // hide the rule.
    people: [
      { id: "person-riley", name: "Riley Park", capabilities: ["prepare"] },
      { id: "person-sam", name: "Sam", capabilities: ["prepare"] },
    ],
    cases: [
      onBoard({ id: "riley-1", reference: "VT-PHON-0001", preparerId: "person-riley" }),
      onBoard({ id: "sam-1", reference: "VT-PHON-0002", preparerId: "person-sam" }),
    ],
  });
  const { controller } = build({ store });
  await controller.start();
  controller.setBoardFilter("search", "VT-PHON");
  const html = staffScreen(controller.getState());
  const mine = boardRow(html, "VT-PHON-0001");
  assert.match(mine, /<span class="phone-mask" id="board-phone-riley-1" tabindex="0">/);
  assert.ok(mine.includes('<span class="phone-full">(215) 555-0123</span>'));
  const theirs = boardRow(html, "VT-PHON-0002");
  assert.match(theirs, /<span class="phone-mask is-locked" title="Claim this case to see the full number">/);
  assert.doesNotMatch(theirs, /555/, "the number reached Riley's locked row");
  controller.stop();
});

test("a staff controller's actions carry no person", async () => {
  const store = staffStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "preparation_ready", revision: 2, answers: {} }],
    assistance: [{ id: "item-1", caseId: null, kind: "intake_help", status: "open", revision: 4, assigneeId: null }],
  });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  await controller.runAction("CLAIM_PREPARATION", {});
  assert.ok(!("personId" in store.writes.at(-1)));
  await controller.logContact("case-a", CONTACT_ENTRY);
  assert.ok(!("personId" in store.writes.at(-1)));
  await controller.runAssistanceAction("CLAIM", "item-1");
  assert.ok(!("personId" in store.writes.at(-1)));
  controller.stop();
});

test("a staff window ignores a persona left in its storage and never stores one", async () => {
  const sessionStorage = fakeSession({
    "vitally:client:v1:user-riley": JSON.stringify({
      screen: "staff-case",
      selectedCaseId: "case-a",
      selectedPersonId: "person-sam",
    }),
  });
  const store = staffStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "preparation_ready", revision: 2, answers: {} }],
  });
  const { controller } = build({ store, sessionStorage });
  await controller.start();
  // The rest of the record is still this window's.
  assert.equal(controller.getState().selectedCaseId, "case-a");
  assert.ok(!("selectedPersonId" in controller.getState()), "the leftover is not restored");
  await controller.runAction("CLAIM_PREPARATION", {});
  assert.ok(!("personId" in store.writes.at(-1)), "Riley never acts as Sam");
  const record = JSON.parse(sessionStorage.raw("vitally:client:v1:user-riley"));
  assert.equal(record.selectedCaseId, "case-a");
  assert.ok(!("selectedPersonId" in record), "no persona is written for staff");
  controller.stop();
});

// Whether this window acts as an admin is decided by the account's own person.
test("screening starts for an admin staff member only", async () => {
  const admin = staffStore({ cases: [RECEIVED] });
  const first = build({ store: admin });
  await first.controller.start();
  await first.controller.selectCase("case-r");
  await tick();
  assert.equal(startWrites(admin).length, 1);
  assert.ok(!("personId" in startWrites(admin)[0]), "the store derives the person");
  first.controller.stop();

  const preparer = staffStore({
    cases: [RECEIVED],
    people: [{ id: "person-riley", name: "Riley Park", capabilities: ["prepare"] }],
  });
  const second = build({ store: preparer });
  await second.controller.start();
  await second.controller.selectCase("case-r");
  await tick();
  assert.equal(startWrites(preparer).length, 0);
  second.controller.stop();
});

test("a staff member without admin starts no screening, whatever persona the window once held", async () => {
  const sessionStorage = fakeSession({
    "vitally:client:v1:user-riley": JSON.stringify({ selectedPersonId: "person-sam" }),
  });
  const store = staffStore({
    cases: [RECEIVED],
    people: [{ id: "person-riley", name: "Riley Park", capabilities: ["prepare"] }, ...adminPeople],
  });
  const { controller } = build({ store, sessionStorage });
  await controller.start();
  await controller.selectCase("case-r");
  await tick();
  assert.equal(startWrites(store).length, 0);
  controller.stop();
});

// An account with no membership (an account that lost its membership): the
// store's getPrincipal answers FORBIDDEN, and the window shows `no-access`.
// getPrincipal is the only store call it may ever make, however often the
// window is woken (refresh() re-asks it, so a granted membership is noticed).
function noMembership() {
  const saved = JSON.stringify({ screen: "case", selectedCaseId: "case-a" });
  const sessionStorage = fakeSession({ "vitally:client:v1:p1": saved });
  const store = fakeStore({
    principal: Object.assign(new Error("no access"), { code: "FORBIDDEN" }),
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "received", revision: 1, answers: {} }],
  });
  const { controller, events } = build({ store, sessionStorage });
  const quiet = async (trigger) => {
    await controller.start();
    const calls = store.calls.length;
    await trigger({ controller, events });
    assert.deepEqual(
      store.calls.slice(calls).filter((call) => call !== "getServiceState" && call !== "getPrincipal"),
      [],
    );
    assert.equal(store.subscriptions, 0);
    assert.equal(sessionStorage.raw("vitally:client:v1:p1"), saved);
    assert.equal(controller.getState().screen, "no-access");
    assert.equal(controller.getState().principal, null);
    controller.stop();
  };
  return { store, quiet };
}

test("a window with no membership shows no-access and loads nothing", async () => {
  const { store, quiet } = noMembership();
  await quiet(async () => {});
  assert.deepEqual(store.calls, ["getServiceState", "getPrincipal"]);
});

test("a window with no membership reads and saves nothing on tab focus", async () => {
  await noMembership().quiet(({ events }) => events.emit("focus"));
});

test("a window with no membership reads and saves nothing when back online", async () => {
  await noMembership().quiet(({ events }) => events.emit("online"));
});

test("a window with no membership reads and saves nothing on Try again (retry-connection)", async () => {
  // app.mjs sends retry-connection to controller.refresh().
  await noMembership().quiet(({ controller }) => controller.refresh());
});

test("a window with no membership makes no store call but the service state and getPrincipal, however often it is woken", async () => {
  const { store, quiet } = noMembership();
  await quiet(async ({ controller, events }) => {
    await events.emit("focus");
    await events.emit("online");
    await controller.refresh();
    await controller.refresh();
  });
  assert.ok(store.calls.length >= 1);
  assert.ok(store.calls.every((call) => call === "getServiceState" || call === "getPrincipal"), store.calls.join());
});

test("a window with no membership stays on no-access after Dismiss and after the logo, and reads nothing", async () => {
  const { store, quiet } = noMembership();
  await quiet(async ({ controller }) => {
    controller.dismissError();
    assert.equal(controller.getState().screen, "no-access");
    assert.equal(controller.getState().error, null);
    // The logo asks to open the applications.
    controller.navigate("applications");
    assert.equal(controller.getState().screen, "no-access");
    controller.navigate("progress");
    assert.equal(controller.getState().screen, "no-access");
  });
  assert.deepEqual(store.calls, ["getServiceState", "getPrincipal"]);
});

test("a no-access window whose account is later given a membership leaves no-access on refresh", async () => {
  const store = fakeStore({
    principal: Object.assign(new Error("no access"), { code: "FORBIDDEN" }),
    cases: [],
  });
  const { controller } = build({ store });
  await controller.start();
  assert.equal(controller.getState().screen, "no-access");
  controller.dismissError();
  store.getPrincipal = async () => ({ userId: "user-1", workspaceId: "w1", access: "applicant" });
  await controller.refresh();
  assert.notEqual(controller.getState().screen, "no-access");
  assert.ok(controller.getState().principal);
  controller.stop();
});

test("a principal whose access is neither staff nor applicant gets no-access and nothing is read", async () => {
  const store = fakeStore({
    principal: { userId: "p1", workspaceId: "w1", access: "viewer" },
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "received", revision: 1, answers: {} }],
  });
  const { controller, events } = build({ store });
  await controller.start();
  await events.emit("focus");
  await controller.refresh();
  assert.equal(controller.getState().screen, "no-access");
  assert.equal(controller.getState().principal, null);
  assert.equal(store.subscriptions, 0);
  assert.ok(store.calls.every((call) => call === "getServiceState" || call === "getPrincipal"), store.calls.join());
  controller.stop();
});

// A payload already queued on a released channel can still call onChange. The
// handler's `!state.principal` guard is all that keeps a late change from
// reading for a window with no principal (no membership, or signed out).
test("a late change on a released channel reads nothing for a no-access or signed-out window", async () => {
  const store = staffStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "preparing", revision: 2, answers: {} }],
  });
  const { controller } = build({ store });
  await controller.start();
  const late = store.handlers;
  controller.stop();
  const staffPrincipal = store.getPrincipal;
  store.getPrincipal = async () => {
    store.calls.push("getPrincipal");
    throw Object.assign(new Error("no access"), { code: "FORBIDDEN" });
  };
  await controller.start();
  assert.equal(controller.getState().screen, "no-access");
  let calls = store.calls.length;
  await late.onChange({ table: "workspaces" });
  await late.onChange({ table: "cases", caseId: "case-a" });
  await late.onChange({ table: "assistance_items" });
  assert.deepEqual(store.calls.slice(calls), []);
  assert.equal(controller.getState().screen, "no-access");
  controller.stop();

  // And after a sign-out of a window that did have a principal.
  store.getPrincipal = staffPrincipal;
  await controller.start();
  const second = store.handlers;
  await controller.signOut();
  calls = store.calls.length;
  await second.onChange({ table: "workspaces" });
  await second.onChange({ table: "cases", caseId: "case-a" });
  await second.onChange({ table: "assistance_items" });
  assert.deepEqual(store.calls.slice(calls), []);
  controller.stop();
});

test("a staff action sends no persona", async () => {
  const store = staffStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "preparation_ready", revision: 2, answers: {} }],
  });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  await controller.runAction("CLAIM_PREPARATION", {});
  assert.equal(store.writes.at(-1).type, "CLAIM_PREPARATION");
  assert.ok(!("personId" in store.writes.at(-1)));
  assert.ok(!("selectedPersonId" in controller.getState()));
  controller.stop();
});

// ---------------------------------------------------------------------------
// The volunteer Roster (change add-volunteer-roster-records, design D9)
// ---------------------------------------------------------------------------

const ROSTER_VOLUNTEER = Object.freeze({
  id: "v-1",
  name: "Mira Patel",
  email: "mira@example.test",
  phone: null,
  works: "on_site",
  languages: ["english"],
  otherLanguage: null,
  roles: ["preparer"],
  certificates: [],
  revision: 4,
  hasSignIn: false,
  account: { status: "none", revision: null },
});

const VOLUNTEER_PAYLOAD = Object.freeze({
  name: "Mira Patel",
  email: "mira@example.test",
  phone: "215-555-0199",
  works: "remote",
  languages: ["english"],
  otherLanguage: null,
  roles: ["preparer", "reviewer"],
  certificates: ["vsc", "itqr", "basic"],
  isNew: false,
  photoIdChecked: false,
});

// The admin store, with the Roster's calls. `volunteers` is what the next
// read returns; `failRead` / `failSave` make the next call reject.
const rosterStore = (overrides = {}) => {
  const store = adminStaffStore(overrides);
  store.volunteers = [{ ...ROSTER_VOLUNTEER }];
  store.failRead = null;
  store.failSave = null;
  store.earlier = [];
  // Both lists come from one store call (#270).
  store.listRoster = async () => {
    store.calls.push("listRoster");
    if (store.failRead) {
      const error = store.failRead;
      store.failRead = null;
      throw error;
    }
    return {
      volunteers: store.volunteers.map((entry) => ({ ...entry })),
      earlier: store.earlier.map((entry) => ({ ...entry })),
    };
  };
  store.saveVolunteer = async (request) => {
    store.calls.push("saveVolunteer");
    store.writes.push({ type: "saveVolunteer", ...request });
    if (store.failSave) {
      const error = store.failSave;
      store.failSave = null;
      throw error;
    }
    return { actionId: request.actionId, personId: request.volunteerId ?? "v-new", revision: 1 };
  };
  // The account calls: `accountAnswer` is what the next call resolves to,
  // `failAccount` makes the next call reject.
  store.accountAnswer = { status: "invited", emailSent: true, accountRevision: 1 };
  store.failAccount = null;
  for (const [method, type] of [
    ["createAccount", "create"],
    ["resendAccount", "resend"],
    ["deactivateAccount", "deactivate"],
    ["reactivateAccount", "reactivate"],
    ["cancelInvitation", "cancel"],
  ])
    store[method] = async (request) => {
      store.calls.push(method);
      store.writes.push({ type, ...request });
      if (store.failAccount) {
        const error = store.failAccount;
        store.failAccount = null;
        throw error;
      }
      return { ...store.accountAnswer };
    };
  // Remove from this season's roster (change add-remove-from-roster):
  // `failRemove` makes the next call reject.
  store.failRemove = null;
  store.removeFromRoster = async (request) => {
    store.calls.push("removeFromRoster");
    store.writes.push({ type: "remove", ...request });
    if (store.failRemove) {
      const error = store.failRemove;
      store.failRemove = null;
      throw error;
    }
    return { actionId: request.actionId, volunteerId: request.volunteerId, revision: 5, accountDeactivated: false };
  };
  return store;
};
const volunteerReads = (store) => store.calls.filter((entry) => entry === "listRoster").length;

test("the Roster is a staff screen: navigated to and restored from a saved session", async () => {
  const shared = fakeSession();
  const store = rosterStore();
  const first = build({ store, sessionStorage: shared });
  await first.controller.start();
  assert.equal(volunteerReads(store), 0, "nothing is read off the Roster");
  first.controller.navigate("office-volunteers");
  assert.equal(first.controller.getState().screen, "office-volunteers");
  first.controller.stop();

  const again = rosterStore();
  const second = build({ store: again, sessionStorage: shared });
  await second.controller.start();
  const state = second.controller.getState();
  assert.equal(state.screen, "office-volunteers");
  assert.equal(volunteerReads(again), 1, "a restored Roster loads its list");
  assert.equal(state.lists.volunteers, "ready");
  assert.deepEqual(state.volunteers.map((entry) => entry.id), ["v-1"]);
  second.controller.stop();
});

test("the Roster's state starts empty, with its filters and no form error", async () => {
  const { controller } = build({ store: rosterStore() });
  const state = controller.getState();
  assert.deepEqual(state.volunteers, []);
  assert.equal(state.lists.volunteers, "loading");
  assert.deepEqual(state.volunteerFilters, { search: "", role: "all" });
  assert.equal(state.volunteerFormError, null);
});

test("loadVolunteers reads the list, and a failed first read says it failed with Try again", async () => {
  const store = rosterStore();
  const { controller } = build({ store });
  await controller.start();
  controller.navigate("office-volunteers");
  store.failRead = Object.assign(new Error("offline"), { code: "OFFLINE" });
  await controller.loadVolunteers();
  let state = controller.getState();
  assert.equal(state.lists.volunteers, "failed");
  assert.equal(state.error.code, "OFFLINE");
  assert.equal(state.retryable, true);
  await controller.retryLast();
  state = controller.getState();
  assert.equal(state.lists.volunteers, "ready");
  assert.equal(state.volunteers.length, 1);
  assert.equal(state.error, null);
  controller.stop();
});

test("a failed read on a restored Roster marks the list failed", async () => {
  const sessionStorage = fakeSession();
  const seed = build({ store: rosterStore(), sessionStorage });
  await seed.controller.start();
  seed.controller.navigate("office-volunteers");
  seed.controller.stop();
  const store = rosterStore();
  store.failRead = Object.assign(new Error("boom"), { code: "SERVER_ERROR" });
  const { controller } = build({ store, sessionStorage });
  await controller.start();
  const state = controller.getState();
  assert.equal(state.lists.volunteers, "failed");
  assert.equal(state.retryable, true);
  controller.stop();
});

test("a non-admin's window never reads the Roster", async () => {
  const store = rosterStore({ people: [{ id: "person-sam", name: "Sam", capabilities: ["prepare"] }] });
  const { controller } = build({ store });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.loadVolunteers();
  assert.equal(volunteerReads(store), 0);
  assert.deepEqual(controller.getState().volunteers, []);
  controller.stop();
});

test("setVolunteerFilter keeps the search and the role", async () => {
  const { controller } = build({ store: rosterStore() });
  await controller.start();
  controller.setVolunteerFilter("search", "mira");
  controller.setVolunteerFilter("role", "reviewer");
  controller.setVolunteerFilter("bogus", "x");
  assert.deepEqual(controller.getState().volunteerFilters, { search: "mira", role: "reviewer" });
  controller.stop();
});

test("a volunteer with a problem is not sent, and the drawer says why", async () => {
  const store = rosterStore();
  const { controller } = build({ store });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.loadVolunteers();
  controller.openDialog("volunteer", null);
  const saved = await controller.saveVolunteer({ ...VOLUNTEER_PAYLOAD, email: "other@example.test", roles: ["intaker"], certificates: ["vsc"] });
  assert.equal(saved, false);
  assert.equal(controller.getState().volunteerFormError, "Intaker needs IT&QR.");
  assert.equal(store.calls.includes("saveVolunteer"), false);
  // A duplicate of a listed email, in another case.
  assert.equal(await controller.saveVolunteer({ ...VOLUNTEER_PAYLOAD, email: "MIRA@example.test" }), false);
  assert.equal(controller.getState().volunteerFormError, "That email is already on the Roster.");
  controller.clearVolunteerFormError();
  assert.equal(controller.getState().volunteerFormError, null);
  controller.stop();
});

test("an Add sends a fresh action id and no revision, then reloads the list", async () => {
  const store = rosterStore();
  const ids = ["action-1", "action-2"];
  const { controller } = build({ store, newActionId: () => ids.shift() });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.loadVolunteers();
  controller.openDialog("volunteer", null);
  const payload = { ...VOLUNTEER_PAYLOAD, email: "noor@example.test", name: "Noor Haddad" };
  const reads = volunteerReads(store);
  assert.equal(await controller.saveVolunteer(payload), true);
  assert.deepEqual(store.writes.at(-1), {
    type: "saveVolunteer",
    actionId: "action-1",
    volunteerId: null,
    expectedRevision: null,
    volunteer: payload,
  });
  assert.equal(volunteerReads(store), reads + 1);
  assert.equal(controller.getState().busy, false);
  assert.equal(controller.getState().volunteerFormError, null);
  controller.stop();
});

test("an Edit sends the volunteer's id and revision, each time with a fresh action id", async () => {
  const store = rosterStore();
  const ids = ["action-1", "action-2"];
  const { controller } = build({ store, newActionId: () => ids.shift() });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.loadVolunteers();
  controller.openDialog("volunteer", { volunteerId: "v-1" });
  assert.equal(await controller.saveVolunteer(VOLUNTEER_PAYLOAD), true);
  assert.deepEqual(store.writes.at(-1), {
    type: "saveVolunteer",
    actionId: "action-1",
    volunteerId: "v-1",
    expectedRevision: 4,
    volunteer: VOLUNTEER_PAYLOAD,
  });
  assert.equal(await controller.saveVolunteer(VOLUNTEER_PAYLOAD), true);
  assert.equal(store.writes.at(-1).actionId, "action-2");
  controller.stop();
});

test("a conflicting save says someone else changed the volunteer, reloads and rethrows", async () => {
  const store = rosterStore();
  const { controller } = build({ store, newActionId: () => "action-1" });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.loadVolunteers();
  controller.openDialog("volunteer", { volunteerId: "v-1" });
  store.volunteers = [{ ...ROSTER_VOLUNTEER, revision: 5, name: "Mira P." }];
  store.failSave = Object.assign(new Error("stale"), { code: "CONFLICT" });
  const reads = volunteerReads(store);
  await assert.rejects(() => controller.saveVolunteer(VOLUNTEER_PAYLOAD), (error) => error.code === "CONFLICT");
  const state = controller.getState();
  assert.equal(state.error.code, "CONFLICT");
  assert.equal(
    state.error.message,
    "Someone else changed this volunteer. Close this and open it again to see their changes.",
  );
  assert.equal(state.error.message, VOLUNTEER_CONFLICT_MESSAGE);
  assert.equal(volunteerReads(store), reads + 1);
  assert.equal(state.volunteers[0].revision, 5);
  assert.equal(state.busy, false);
  assert.equal(state.dialog, "volunteer", "the drawer stays open");
  controller.stop();
});

test("any other refusal is shown in the drawer and rethrown, and the list is read again", async () => {
  const store = rosterStore();
  const ids = ["action-1", "action-2"];
  const { controller } = build({ store, newActionId: () => ids.shift() });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.loadVolunteers();
  controller.openDialog("volunteer", { volunteerId: "v-1" });
  store.failSave = Object.assign(new Error("Not allowed."), { code: "FORBIDDEN" });
  const reads = volunteerReads(store);
  await assert.rejects(() => controller.saveVolunteer(VOLUNTEER_PAYLOAD), (error) => error.code === "FORBIDDEN");
  assert.equal(controller.getState().error.code, "FORBIDDEN");
  assert.equal(volunteerReads(store), reads + 1);
  // A refusal is a known outcome: pressing Save again is a new save.
  assert.equal(await controller.saveVolunteer(VOLUNTEER_PAYLOAD), true);
  assert.equal(store.writes.at(-1).actionId, "action-2");
  controller.stop();
});

test("a refusal for a role's certificates is said in the form, not as a banner", async () => {
  const store = rosterStore();
  const { controller } = build({ store });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.loadVolunteers();
  controller.openDialog("volunteer", { volunteerId: "v-1" });
  store.failSave = Object.assign(new Error("Please check the information and try again."), {
    code: "VALIDATION",
    cause: { code: "VT007", message: "ROLE_NEEDS", details: "preparer: IT&QR, Basic or Advanced" },
  });
  assert.equal(await controller.saveVolunteer(VOLUNTEER_PAYLOAD), false);
  const state = controller.getState();
  assert.equal(state.volunteerFormError, "Preparer needs IT&QR and Basic or Advanced.");
  assert.equal(state.error, null);
  assert.equal(state.busy, false);
  controller.stop();
});

test("an OPEN_WORK refusal lists the work in the form, keeps the drawer, and reads the list again", async () => {
  const store = rosterStore();
  const { controller } = build({ store });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.loadVolunteers();
  controller.openDialog("volunteer", { volunteerId: "v-1" });
  store.failSave = Object.assign(new Error("This step is not available right now."), {
    code: "INVALID_TRANSITION",
    cause: { code: "VT004", message: "OPEN_WORK", details: '["preparing client 1042","default follow-up person"]' },
  });
  const reads = volunteerReads(store);
  assert.equal(await controller.saveVolunteer(VOLUNTEER_PAYLOAD), false);
  const state = controller.getState();
  assert.equal(
    state.volunteerFormError,
    "Mira Patel still has open work: preparing client 1042, default follow-up person. Finish it or hand it over first.",
  );
  assert.equal(state.error, null);
  assert.equal(state.dialog, "volunteer");
  assert.equal(volunteerReads(store), reads + 1);
  controller.stop();
});

test("an OPEN_WORK refusal whose details can't be read falls back to the safe message", async () => {
  const store = rosterStore();
  const { controller } = build({ store });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.loadVolunteers();
  controller.openDialog("volunteer", { volunteerId: "v-1" });
  store.failSave = Object.assign(new Error("This step is not available right now."), {
    code: "INVALID_TRANSITION",
    cause: { code: "VT004", message: "OPEN_WORK", details: "SELECT secret FROM x" },
  });
  await assert.rejects(() => controller.saveVolunteer(VOLUNTEER_PAYLOAD), (error) => error.code === "INVALID_TRANSITION");
  const state = controller.getState();
  assert.equal(state.error.message, "This step is not available right now.");
  assert.equal(state.volunteerFormError, null);
  controller.stop();
});

test("a role held before the drawer opened that lost its certificate is dropped, not refused", async () => {
  const store = rosterStore();
  const { controller } = build({ store, newActionId: () => "action-1" });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.loadVolunteers();
  controller.openDialog("volunteer", { volunteerId: "v-1" });
  // v-1 held preparer; the form still sends it, with the certificates gone.
  const payload = { ...VOLUNTEER_PAYLOAD, roles: ["preparer"], certificates: ["vsc"] };
  assert.equal(await controller.saveVolunteer(payload), true);
  assert.deepEqual(store.writes.at(-1).volunteer.roles, []);
  controller.stop();
});

// The store as the database answers: a save is kept by its action id, and the
// same id answers with the stored receipt; another id for a listed email is a
// VALIDATION refusal. `dropNextReply` lets the next save land and then throws
// as a lost answer does (OFFLINE: the fetch never got its response).
const receiptStore = () => {
  const store = rosterStore();
  const receipts = new Map();
  store.receipts = receipts;
  store.dropNextReply = false;
  store.saveVolunteer = async (request) => {
    store.calls.push("saveVolunteer");
    store.writes.push({ type: "saveVolunteer", ...request });
    if (receipts.has(request.actionId)) return receipts.get(request.actionId);
    const email = request.volunteer.email.toLowerCase();
    const listed = store.volunteers.find((entry) => entry.email === email && entry.id !== request.volunteerId);
    if (listed) throw Object.assign(new Error("Please check the information and try again."), { code: "VALIDATION" });
    const id = request.volunteerId ?? `v-${receipts.size + 2}`;
    const before = store.volunteers.find((entry) => entry.id === id);
    if (before && Number(before.revision) !== request.expectedRevision)
      throw Object.assign(new Error("stale"), { code: "CONFLICT" });
    const revision = before ? Number(before.revision) + 1 : 1;
    store.volunteers = [
      ...store.volunteers.filter((entry) => entry.id !== id),
      { ...ROSTER_VOLUNTEER, ...request.volunteer, email, id, revision },
    ];
    const receipt = { actionId: request.actionId, personId: id, revision };
    receipts.set(request.actionId, receipt);
    if (store.dropNextReply) {
      store.dropNextReply = false;
      throw Object.assign(new Error("Failed to fetch"), { code: "OFFLINE" });
    }
    return receipt;
  };
  return store;
};

test("an Add whose answer was lost: Save again sends the same action id, and the receipt closes it as one volunteer", async () => {
  const store = receiptStore();
  const ids = ["action-1", "action-2"];
  const { controller } = build({ store, newActionId: () => ids.shift() });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.loadVolunteers();
  controller.openDialog("volunteer", null);
  const payload = { ...VOLUNTEER_PAYLOAD, email: "noor@example.test", name: "Noor Haddad" };
  store.dropNextReply = true;
  const reads = volunteerReads(store);
  await assert.rejects(() => controller.saveVolunteer(payload), (error) => error.code === "OFFLINE");
  let state = controller.getState();
  assert.equal(state.error.code, "OFFLINE");
  assert.equal(state.dialog, "volunteer", "the drawer stays open");
  // The list is read again, and shows what the lost save did.
  assert.equal(volunteerReads(store), reads + 1);
  assert.equal(state.volunteers.filter((entry) => entry.email === "noor@example.test").length, 1);
  // Save again, with the same values: the same request, which the window's own
  // "already on the Roster" check would otherwise stop.
  assert.equal(await controller.saveVolunteer({ ...payload }), true);
  state = controller.getState();
  assert.deepEqual(store.writes.map((write) => write.actionId), ["action-1", "action-1"]);
  assert.equal(store.receipts.size, 1, "one receipt");
  assert.equal(state.volunteers.filter((entry) => entry.email === "noor@example.test").length, 1, "one volunteer");
  assert.equal(state.error, null);
  assert.equal(state.volunteerFormError, null);
  assert.equal(state.busy, false);
  // That save is spent: another Save is a new one.
  controller.openDialog("volunteer", null);
  assert.equal(await controller.saveVolunteer({ ...payload, email: "sam@example.test", name: "Sam Ortiz" }), true);
  assert.equal(store.writes.at(-1).actionId, "action-2");
  controller.stop();
});

test("an Edit whose answer was lost is sent again at the revision it was read at", async () => {
  const store = receiptStore();
  const ids = ["action-1", "action-2"];
  const { controller } = build({ store, newActionId: () => ids.shift() });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.loadVolunteers();
  controller.openDialog("volunteer", { volunteerId: "v-1" });
  store.dropNextReply = true;
  await assert.rejects(() => controller.saveVolunteer(VOLUNTEER_PAYLOAD), (error) => error.code === "OFFLINE");
  assert.equal(controller.getState().volunteers[0].revision, 5, "the re-read shows the landed edit");
  assert.equal(await controller.saveVolunteer(VOLUNTEER_PAYLOAD), true);
  assert.deepEqual(
    store.writes.map(({ actionId, expectedRevision }) => ({ actionId, expectedRevision })),
    [{ actionId: "action-1", expectedRevision: 4 }, { actionId: "action-1", expectedRevision: 4 }],
  );
  assert.equal(controller.getState().error, null);
  controller.stop();
});

test("after a lost answer, changed values are a new save with a new action id", async () => {
  const store = rosterStore();
  const ids = ["action-1", "action-2"];
  const { controller } = build({ store, newActionId: () => ids.shift() });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.loadVolunteers();
  controller.openDialog("volunteer", { volunteerId: "v-1" });
  store.failSave = Object.assign(new Error("boom"), { code: "SERVER_ERROR" });
  await assert.rejects(() => controller.saveVolunteer(VOLUNTEER_PAYLOAD), (error) => error.code === "SERVER_ERROR");
  assert.equal(await controller.saveVolunteer({ ...VOLUNTEER_PAYLOAD, phone: "215-555-0100" }), true);
  assert.deepEqual(store.writes.map((write) => write.actionId), ["action-1", "action-2"]);
  controller.stop();
});

test("signing out forgets a save whose answer was lost", async () => {
  const store = rosterStore();
  const ids = ["action-1", "action-2"];
  const { controller } = build({ store, newActionId: () => ids.shift() });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.loadVolunteers();
  controller.openDialog("volunteer", null);
  const payload = { ...VOLUNTEER_PAYLOAD, email: "noor@example.test" };
  store.failSave = Object.assign(new Error("offline"), { code: "OFFLINE" });
  await assert.rejects(() => controller.saveVolunteer(payload), (error) => error.code === "OFFLINE");
  await controller.signOut();
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.loadVolunteers();
  controller.openDialog("volunteer", null);
  assert.equal(await controller.saveVolunteer(payload), true);
  assert.deepEqual(store.writes.map((write) => write.actionId), ["action-1", "action-2"]);
  controller.stop();
});

test("signing out forgets the Roster", async () => {
  const store = rosterStore();
  const { controller } = build({ store });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.loadVolunteers();
  controller.setVolunteerFilter("search", "mira");
  await controller.signOut();
  const state = controller.getState();
  assert.deepEqual(state.volunteers, []);
  assert.equal(state.lists.volunteers, "loading");
  assert.deepEqual(state.volunteerFilters, { search: "", role: "all" });
  assert.equal(state.volunteerFormError, null);
});


test("a staff member's own people entry carries their effective capabilities, not the roster's", async () => {
  const store = fakeStore({
    principal: {
      userId: "user-9",
      workspaceId: "w1",
      access: "staff",
      personId: "person-sam",
      clearance: { cleared: true, missing: [], capabilities: ["prepare"], isAdmin: false, siteCoordinatorName: null },
    },
    people: [
      { id: "person-sam", capabilities: ["prepare", "review"] },
      { id: "person-lee", capabilities: ["prepare", "review"] },
    ],
  });
  const { controller } = build({ store });
  await controller.start();
  const byId = Object.fromEntries(controller.getState().people.map((person) => [person.id, person]));
  assert.deepEqual(byId["person-sam"].capabilities, ["prepare"]);
  assert.deepEqual(byId["person-lee"].capabilities, ["prepare", "review"]);
  controller.stop();
});

// ---------------------------------------------------------------------------
// Posted updates: the feed and the Post an update screen
// (change add-posted-updates, Task 4)
// ---------------------------------------------------------------------------

const feedItem = (id, overrides = {}) => ({
  source: "posted_update",
  id,
  kind: "office_notice",
  title: `Office notice ${id}`,
  message: "The office opens at 9 on Saturday.",
  irsLink: null,
  postedAt: "2026-11-10T14:00:00Z",
  postedByName: "Sam Rivera",
  edited: false,
  pinned: false,
  askConfirm: false,
  readAt: null,
  confirmedAt: null,
  ...overrides,
});

const postedRow = (id, overrides = {}) => ({
  id,
  kind: "irs_policy",
  title: `IRS update ${id}`,
  message: "The standard mileage rate changed.",
  irsLink: "https://www.irs.gov/newsroom",
  audience: "roles",
  roles: ["preparer", "reviewer"],
  keepTopUntil: "2026-11-20",
  askConfirm: true,
  status: "posted",
  createdAt: "2026-11-09T14:00:00Z",
  postedAt: "2026-11-09T14:00:00Z",
  postedByName: "Sam Rivera",
  editedAt: null,
  unpublishedAt: null,
  revision: 3,
  audienceSize: 8,
  readCount: 5,
  confirmedCount: 2,
  people: [],
  ...overrides,
});

const NOT_ADMIN_CLEARED = Object.freeze({
  cleared: true,
  missing: [],
  capabilities: ["prepare"],
  isAdmin: false,
  siteCoordinatorName: null,
});
const UNCLEARED_ADMIN = Object.freeze({
  cleared: false,
  missing: [{ kind: "form13615" }],
  capabilities: [],
  isAdmin: true,
  siteCoordinatorName: "Jordan Avery",
});
const UNCLEARED_VOLUNTEER = Object.freeze({
  cleared: false,
  missing: [{ kind: "form13615" }],
  capabilities: [],
  isAdmin: false,
  siteCoordinatorName: "Jordan Avery",
});

const VALID_UPDATE = Object.freeze({
  kind: "office_notice",
  title: "Closed on Thanksgiving",
  message: "The office is closed on Thursday.",
  irsLink: "",
  audience: "everyone",
  roles: [],
  keepTopUntil: "",
  askConfirm: false,
});

const callCount = (store, name) => store.calls.filter((entry) => entry === name).length;
const domainError = (code, details) =>
  Object.assign(new Error(code), { code, cause: details ? { message: code, details } : undefined });

// An admin window on the Post an update screen, cleared unless told.
async function onUpdatesScreen(overrides = {}) {
  const store = adminStaffStore({ postedUpdates: [postedRow("u-1")], ...overrides });
  const built = build({ store });
  await built.controller.start();
  built.controller.navigate("office-updates");
  await built.controller.loadPostedUpdates();
  return { store, ...built };
}

test("posted updates: a window starts with an empty feed, a closed panel and an empty form", () => {
  const state = build({ store: adminStaffStore() }).controller.getState();
  assert.deepEqual(state.updates, []);
  assert.equal(state.updatesUnread, 0);
  assert.equal(state.notificationsOpen, false);
  assert.deepEqual(state.notificationsFresh, []);
  assert.equal(state.lists.updates, "loading");
  assert.deepEqual(state.postedUpdates, []);
  assert.equal(state.lists.postedUpdates, "loading");
  assert.deepEqual(state.updateForm, emptyUpdateForm());
  assert.equal(state.updateEditing, null);
  assert.equal(state.updateFormError, null);
});

test("posted updates: a cleared staff load reads the feed and takes the badge from the RPC", async () => {
  const store = staffStore({ feed: [feedItem("f-1"), feedItem("f-2", { readAt: "2026-11-11T15:00:00Z" })] });
  const { controller } = build({ store });
  await controller.start();
  const state = controller.getState();
  assert.equal(callCount(store, "getUpdates"), 1);
  assert.equal(state.lists.updates, "ready");
  assert.deepEqual(state.updates.map((item) => item.id), ["f-1", "f-2"]);
  assert.equal(state.updatesUnread, 1);
  controller.stop();
});

test("posted updates: a client window never reads the feed", async () => {
  const store = fakeStore({ feed: [feedItem("f-1")] });
  const { controller } = build({ store });
  await controller.start();
  assert.equal(callCount(store, "getUpdates"), 0);
  controller.stop();
});

test("posted updates: a failed feed read marks the feed failed and blocks nothing else", async () => {
  const store = staffStore({ cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "preparing", revision: 1, answers: {} }] });
  store.failFeed = domainError("OFFLINE");
  const { controller, events } = build({ store });
  await controller.start();
  let state = controller.getState();
  assert.equal(state.lists.updates, "failed");
  assert.equal(state.lists.cases, "ready");
  assert.equal(state.cases.length, 1);
  assert.equal(state.error, null, "no page-wide error");
  // The next read lands, and a later failure keeps what was shown.
  store.feed = [feedItem("f-1")];
  await events.emit("focus");
  state = controller.getState();
  assert.equal(state.lists.updates, "ready");
  assert.equal(state.updatesUnread, 1);
  store.failFeed = domainError("SERVER_ERROR");
  await store.handlers.onChange({ table: "posted_updates" });
  state = controller.getState();
  assert.equal(state.lists.updates, "failed");
  assert.deepEqual(state.updates.map((item) => item.id), ["f-1"], "the previous items stay");
  assert.equal(state.error, null);
  controller.stop();
});

test("posted updates: an uncleared window reads the feed on load and with every clearance check", async () => {
  const store = staffStore({ clearance: { ...UNCLEARED_VOLUNTEER }, feed: [feedItem("f-1")] });
  const { controller, events } = build({ store });
  await controller.start();
  assert.equal(callCount(store, "getUpdates"), 1);
  assert.equal(controller.getState().updatesUnread, 1);
  store.feed.push(feedItem("f-2"));
  await controller.checkClearance();
  assert.equal(callCount(store, "getUpdates"), 2);
  assert.equal(controller.getState().updatesUnread, 2);
  await events.emit("focus");
  assert.equal(callCount(store, "getUpdates"), 3);
  // A failed check still reads the feed.
  store.nextClearance = domainError("OFFLINE");
  await controller.checkClearance();
  assert.equal(callCount(store, "getUpdates"), 4);
  assert.equal(store.calls.includes("listCases"), false);
  controller.stop();
});

test("posted updates: a window whose connection comes back re-reads the feed, so a missed Unpublish is caught up", async () => {
  const store = staffStore({ feed: [feedItem("f-1")] });
  const { controller } = build({ store });
  await controller.start();
  assert.equal(controller.getState().updatesUnread, 1);
  await store.handlers.onConnection("online");
  await store.handlers.onConnection("offline");
  // The update was unpublished while the window was away: the feed no longer has it.
  store.feed = [];
  const reads = callCount(store, "getUpdates");
  await store.handlers.onConnection("online");
  await tick();
  assert.equal(callCount(store, "getUpdates"), reads + 1);
  assert.deepEqual(controller.getState().updates, []);
  assert.equal(controller.getState().updatesUnread, 0);
  controller.stop();
});

test("posted updates: a posted_updates change re-reads the feed, and the admin table only on its screen", async () => {
  const { store, controller } = await onUpdatesScreen();
  const feedReads = callCount(store, "getUpdates");
  const listReads = callCount(store, "listPostedUpdates");
  store.feed = [feedItem("f-1")];
  await store.handlers.onChange({ table: "posted_updates" });
  assert.equal(callCount(store, "getUpdates"), feedReads + 1);
  assert.equal(callCount(store, "listPostedUpdates"), listReads + 1);
  assert.equal(controller.getState().updatesUnread, 1);
  controller.navigate("staff");
  await store.handlers.onChange({ table: "posted_updates" });
  assert.equal(callCount(store, "getUpdates"), feedReads + 2);
  assert.equal(callCount(store, "listPostedUpdates"), listReads + 1, "off the screen: no table read");
  controller.stop();
});

test("posted updates: opening the panel marks the unread items shown in one call, then re-reads", async () => {
  const store = staffStore({
    feed: [feedItem("f-1"), feedItem("f-2"), feedItem("f-3", { readAt: "2026-11-11T15:00:00Z" })],
  });
  const { controller } = build({ store });
  await controller.start();
  assert.equal(controller.getState().updatesUnread, 2);
  const reads = callCount(store, "getUpdates");
  controller.openDialog("notifications");
  await controller.openNotifications();
  const state = controller.getState();
  assert.equal(state.notificationsOpen, true);
  assert.deepEqual(store.marks, [{ ids: ["f-1", "f-2"], confirm: false }]);
  assert.equal(callCount(store, "getUpdates"), reads + 1);
  assert.equal(state.updatesUnread, 0);
  controller.closeNotifications();
  assert.equal(controller.getState().notificationsOpen, false);
  controller.stop();
});

test("posted updates: opening the panel with nothing unread marks nothing", async () => {
  const store = staffStore({ feed: [feedItem("f-1", { readAt: "2026-11-11T15:00:00Z" })] });
  const { controller } = build({ store });
  await controller.start();
  controller.openDialog("notifications");
  await controller.openNotifications();
  assert.equal(controller.getState().notificationsOpen, true);
  assert.equal(callCount(store, "markUpdates"), 0);
  controller.stop();
});

test("posted updates: a change while the panel is open marks only newly shown unread items (Review Focus 1)", async () => {
  const store = staffStore({ feed: [feedItem("f-1")] });
  const { controller } = build({ store });
  await controller.start();
  controller.openDialog("notifications");
  await controller.openNotifications();
  assert.equal(store.marks.length, 1);
  // An admin fixes a typo: the item is re-read with its new text, still read.
  store.feed[0] = { ...store.feed[0], title: "Office notice, corrected", edited: true };
  await store.handlers.onChange({ table: "posted_updates" });
  let state = controller.getState();
  assert.equal(state.updates[0].title, "Office notice, corrected");
  assert.equal(state.updates[0].edited, true);
  assert.equal(store.marks.length, 1, "an edit to a read item marks nothing");
  // A new update arrives while the panel is open: only it is marked.
  store.feed.unshift(feedItem("f-2"));
  await store.handlers.onChange({ table: "posted_updates" });
  assert.deepEqual(store.marks.at(-1), { ids: ["f-2"], confirm: false });
  assert.equal(store.marks.length, 2);
  state = controller.getState();
  assert.equal(state.updatesUnread, 0);
  // Closed: a new update stays unread.
  controller.closeNotifications();
  store.feed.unshift(feedItem("f-3"));
  await store.handlers.onChange({ table: "posted_updates" });
  assert.equal(store.marks.length, 2);
  assert.equal(controller.getState().updatesUnread, 1);
  controller.stop();
});

test("posted updates: the panel open on the setup screen marks what a clearance check shows", async () => {
  const store = staffStore({ clearance: { ...UNCLEARED_VOLUNTEER }, feed: [feedItem("f-1")] });
  const { controller } = build({ store });
  await controller.start();
  controller.openDialog("notifications");
  await controller.openNotifications();
  assert.deepEqual(store.marks, [{ ids: ["f-1"], confirm: false }]);
  store.feed.unshift(feedItem("f-2"));
  await controller.checkClearance();
  assert.deepEqual(store.marks.at(-1), { ids: ["f-2"], confirm: false });
  assert.equal(controller.getState().updatesUnread, 0);
  controller.stop();
});

test("posted updates: the panel keeps highlighting what was unread when it opened, until it closes", async () => {
  const store = staffStore({
    feed: [feedItem("f-1"), feedItem("f-2", { readAt: "2026-11-11T15:00:00Z" })],
  });
  const { controller } = build({ store });
  await controller.start();
  assert.deepEqual(controller.getState().notificationsFresh, []);
  controller.openDialog("notifications");
  await controller.openNotifications();
  let state = controller.getState();
  // Marked and re-read: f-1 is read now, and still fresh.
  assert.deepEqual(store.marks, [{ ids: ["f-1"], confirm: false }]);
  assert.notEqual(state.updates.find((item) => item.id === "f-1").readAt, null);
  assert.deepEqual(state.notificationsFresh, ["f-1"]);
  // A new update while the panel is open joins the set.
  store.feed.unshift(feedItem("f-3"));
  await store.handlers.onChange({ table: "posted_updates" });
  state = controller.getState();
  assert.deepEqual([...state.notificationsFresh].sort(), ["f-1", "f-3"]);
  // Closed: the set is gone.
  controller.closeDialog();
  controller.closeNotifications();
  assert.deepEqual(controller.getState().notificationsFresh, []);
  controller.stop();
});

test("posted updates: closing the dialog by any path ends the panel's fresh set", async () => {
  const store = staffStore({ feed: [feedItem("f-1")] });
  const { controller } = build({ store });
  await controller.start();
  controller.openDialog("notifications");
  await controller.openNotifications();
  assert.deepEqual(controller.getState().notificationsFresh, ["f-1"]);
  controller.closeDialog();
  const state = controller.getState();
  assert.equal(state.notificationsOpen, false);
  assert.deepEqual(state.notificationsFresh, []);
  controller.stop();
});

test("posted updates: the panel does not open, or mark, without its dialog", async () => {
  const store = staffStore({ feed: [feedItem("f-1")] });
  const { controller } = build({ store });
  await controller.start();
  await controller.openNotifications();
  assert.equal(controller.getState().notificationsOpen, false);
  assert.equal(callCount(store, "markUpdates"), 0);
  controller.stop();
});

test("posted updates: after navigating away from the open panel, a realtime change marks nothing", async () => {
  const store = staffStore({ feed: [feedItem("f-1")] });
  const { controller } = build({ store });
  await controller.start();
  controller.openDialog("notifications");
  await controller.openNotifications();
  assert.equal(callCount(store, "markUpdates"), 1);
  controller.navigate("staff");
  let state = controller.getState();
  assert.equal(state.dialog, null);
  assert.equal(state.notificationsOpen, false);
  assert.deepEqual(state.notificationsFresh, []);
  store.feed.unshift(feedItem("f-2"));
  await store.handlers.onChange({ table: "posted_updates" });
  assert.equal(callCount(store, "markUpdates"), 1, "no panel shows: nothing is marked");
  state = controller.getState();
  assert.equal(state.updatesUnread, 1);
  controller.stop();
});

test("posted updates: after clearance is lost with the panel open, a realtime change marks nothing", async () => {
  const store = staffStore({ feed: [feedItem("f-1")] });
  const { controller, events } = build({ store });
  await controller.start();
  controller.openDialog("notifications");
  await controller.openNotifications();
  assert.equal(callCount(store, "markUpdates"), 1);
  store.nextClearance = { ...UNCLEARED_VOLUNTEER };
  await controller.checkClearance();
  let state = controller.getState();
  assert.equal(state.principal.clearance.cleared, false);
  assert.equal(state.dialog, null);
  assert.equal(state.notificationsOpen, false);
  assert.deepEqual(state.notificationsFresh, []);
  // An uncleared window has no realtime channel: focus re-reads the feed.
  store.feed.unshift(feedItem("f-2"));
  await store.handlers?.onChange({ table: "posted_updates" });
  await events.emit("focus");
  assert.equal(callCount(store, "markUpdates"), 1, "no panel shows: nothing is marked");
  state = controller.getState();
  assert.equal(state.updatesUnread, 1);
  controller.stop();
});

test("posted updates: I've read this confirms the one item, then re-reads", async () => {
  const store = staffStore({ feed: [feedItem("f-1", { askConfirm: true, readAt: "2026-11-11T15:00:00Z" })] });
  const { controller } = build({ store });
  await controller.start();
  assert.equal(controller.getState().updatesUnread, 1);
  const reads = callCount(store, "getUpdates");
  assert.equal(await controller.confirmUpdate("f-1"), true);
  assert.deepEqual(store.marks, [{ ids: ["f-1"], confirm: true }]);
  assert.equal(callCount(store, "getUpdates"), reads + 1);
  const state = controller.getState();
  assert.equal(state.updatesUnread, 0);
  assert.equal(state.updates[0].confirmedAt, "2026-11-12T15:00:00Z");
  controller.stop();
});

test("posted updates: a non-admin window restored on Post an update lands on the board", async () => {
  const sessionStorage = fakeSession();
  const seed = build({ store: adminStaffStore(), sessionStorage });
  await seed.controller.start();
  seed.controller.navigate("office-updates");
  seed.controller.stop();
  // Another window of the same user, now without admin.
  const store = adminStaffStore({ clearance: { ...NOT_ADMIN_CLEARED } });
  const { controller } = build({ store, sessionStorage });
  await controller.start();
  assert.equal(controller.getState().screen, "staff");
  assert.equal(callCount(store, "listPostedUpdates"), 0);
  // Navigating there lands on the board too, and the table is not read.
  controller.navigate("office-updates");
  await controller.loadPostedUpdates();
  assert.equal(controller.getState().screen, "staff");
  assert.equal(callCount(store, "listPostedUpdates"), 0);
  controller.stop();
});

test("posted updates: an admin window restored on Post an update reads the table", async () => {
  const sessionStorage = fakeSession();
  const seed = build({ store: adminStaffStore(), sessionStorage });
  await seed.controller.start();
  seed.controller.navigate("office-updates");
  seed.controller.stop();
  const store = adminStaffStore({ postedUpdates: [postedRow("u-1")] });
  const { controller } = build({ store, sessionStorage });
  await controller.start();
  const state = controller.getState();
  assert.equal(state.screen, "office-updates");
  assert.equal(state.lists.postedUpdates, "ready");
  assert.deepEqual(state.postedUpdates.map((entry) => entry.id), ["u-1"]);
  controller.stop();
});

test("posted updates: an uncleared ceiling admin keeps Post an update, with its table and no case", async () => {
  const sessionStorage = fakeSession();
  const seed = build({ store: adminStaffStore({ clearance: { ...UNCLEARED_ADMIN } }), sessionStorage });
  await seed.controller.start();
  seed.controller.navigate("office-updates");
  await seed.controller.loadPostedUpdates();
  assert.equal(seed.controller.getState().screen, "office-updates");
  seed.controller.stop();
  const store = adminStaffStore({ clearance: { ...UNCLEARED_ADMIN }, postedUpdates: [postedRow("u-1")] });
  const { controller, events } = build({ store, sessionStorage });
  await controller.start();
  let state = controller.getState();
  assert.equal(state.screen, "office-updates", "the restored screen survives the setup hold");
  assert.equal(state.lists.postedUpdates, "ready");
  assert.equal(store.calls.includes("listCases"), false);
  // Focus re-reads the clearance, the feed and the table.
  const listReads = callCount(store, "listPostedUpdates");
  await events.emit("focus");
  assert.equal(callCount(store, "listPostedUpdates"), listReads + 1);
  // Becoming cleared keeps the screen.
  store.nextClearance = { ...UNCLEARED_ADMIN, cleared: true, missing: [] };
  await controller.checkClearance();
  state = controller.getState();
  assert.equal(state.principal.clearance.cleared, true);
  assert.equal(state.screen, "office-updates");
  controller.stop();
});

test("posted updates: an invalid form sets its error, keeps the form and sends nothing", async () => {
  const { store, controller } = await onUpdatesScreen();
  const form = { ...VALID_UPDATE, title: "   ", audience: "roles", roles: [] };
  assert.equal(await controller.saveUpdate(form, { post: true }), null);
  const state = controller.getState();
  assert.deepEqual(state.updateFormError, {
    title: "Enter a title of up to 120 characters.",
    roles: "Choose at least one role.",
  });
  assert.equal(state.updateForm.title, "   ");
  assert.equal(callCount(store, "saveUpdate"), 0);
  controller.stop();
});

test("posted updates: a valid post sends post true, clears the form and re-reads the table and the feed", async () => {
  const { store, controller } = await onUpdatesScreen();
  const listReads = callCount(store, "listPostedUpdates");
  const feedReads = callCount(store, "getUpdates");
  controller.setUpdateForm({ ...VALID_UPDATE });
  assert.equal(controller.getState().updateForm.title, VALID_UPDATE.title);
  const result = await controller.saveUpdate({ ...VALID_UPDATE }, { post: true });
  assert.equal(result.status, "posted");
  const sent = store.updateRequests.at(-1);
  assert.equal(sent.updateId, null);
  assert.equal(sent.expectedRevision, null);
  assert.equal(typeof sent.actionId, "string");
  assert.deepEqual(sent.update, {
    kind: "office_notice",
    title: "Closed on Thanksgiving",
    message: "The office is closed on Thursday.",
    irsLink: null,
    audience: "everyone",
    roles: [],
    keepTopUntil: null,
    askConfirm: false,
    post: true,
    askAgain: false,
  });
  const state = controller.getState();
  assert.deepEqual(state.updateForm, emptyUpdateForm());
  assert.equal(state.updateEditing, null);
  assert.equal(state.updateFormError, null);
  assert.equal(state.busy, false);
  assert.equal(callCount(store, "listPostedUpdates"), listReads + 1);
  assert.equal(callCount(store, "getUpdates"), feedReads + 1);
  // Save draft sends post false.
  const draft = await controller.saveUpdate({ ...VALID_UPDATE }, { post: false });
  assert.equal(draft.status, "draft");
  assert.equal(store.updateRequests.at(-1).update.post, false);
  controller.stop();
});

test("posted updates: OFFLINE keeps the request, and the retry sends the very same one (Review Focus 4)", async () => {
  let minted = 0;
  const store = adminStaffStore({ postedUpdates: [postedRow("u-1")] });
  const { controller } = build({ store, newActionId: () => `action-${(minted += 1)}` });
  await controller.start();
  controller.navigate("office-updates");
  await controller.loadPostedUpdates();
  store.failSaveUpdate = domainError("OFFLINE");
  assert.equal(await controller.saveUpdate({ ...VALID_UPDATE }, { post: true }), null);
  let state = controller.getState();
  assert.equal(state.error.code, "OFFLINE");
  assert.equal(state.updateForm.title, VALID_UPDATE.title, "the typed form stays");
  const first = store.updateRequests.at(-1);
  const result = await controller.saveUpdate({ ...VALID_UPDATE }, { post: true });
  assert.equal(result.status, "posted");
  const second = store.updateRequests.at(-1);
  assert.equal(second, first, "the same request object");
  assert.equal(second.actionId, "action-1");
  assert.equal(minted, 1);
  state = controller.getState();
  assert.equal(state.error, null);
  // Different values after a lost answer are a new save.
  store.failSaveUpdate = domainError("OFFLINE");
  await controller.saveUpdate({ ...VALID_UPDATE }, { post: true });
  await controller.saveUpdate({ ...VALID_UPDATE, title: "Closed on Friday too" }, { post: true });
  assert.equal(store.updateRequests.at(-1).actionId, "action-3");
  controller.stop();
});

test("posted updates: a second press while a save is out sends nothing", async () => {
  const { store, controller } = await onUpdatesScreen();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const save = store.saveUpdate;
  store.saveUpdate = async (request) => {
    await gate;
    return save(request);
  };
  const first = controller.saveUpdate({ ...VALID_UPDATE }, { post: true });
  assert.equal(await controller.saveUpdate({ ...VALID_UPDATE }, { post: true }), null);
  release();
  assert.equal((await first).status, "posted");
  assert.equal(callCount(store, "saveUpdate"), 1);
  controller.stop();
});

test("posted updates: CONFLICT and INVALID_TRANSITION re-read the table and keep the form", async () => {
  const { store, controller } = await onUpdatesScreen();
  const listReads = callCount(store, "listPostedUpdates");
  store.failSaveUpdate = domainError("CONFLICT");
  assert.equal(await controller.saveUpdate({ ...VALID_UPDATE }, { post: true }), null);
  let state = controller.getState();
  assert.equal(state.error.message, "Someone changed this update. Check the table and try again.");
  assert.equal(state.updateForm.title, VALID_UPDATE.title);
  assert.equal(callCount(store, "listPostedUpdates"), listReads + 1);
  store.failSaveUpdate = domainError("INVALID_TRANSITION");
  assert.equal(await controller.saveUpdate({ ...VALID_UPDATE }, { post: true }), null);
  state = controller.getState();
  assert.equal(state.error.message, "This update can no longer be changed.");
  assert.equal(state.updateForm.title, VALID_UPDATE.title);
  assert.equal(callCount(store, "listPostedUpdates"), listReads + 2);
  // A refusal is final: the next press is a new request.
  const before = store.updateRequests.at(-1);
  await controller.saveUpdate({ ...VALID_UPDATE }, { post: true });
  assert.notEqual(store.updateRequests.at(-1), before);
  controller.stop();
});

for (const status of ["posted", "unpublished"]) {
  test(`posted updates: an edit of a ${status} update that meets CONFLICT keeps the typed text, takes the current revision, and the next save succeeds`, async () => {
    const { store, controller } = await onUpdatesScreen({
      postedUpdates: [postedRow("u-1", { status, revision: 3, unpublishedAt: status === "unpublished" ? "2026-11-10T14:00:00Z" : null })],
    });
    assert.equal(controller.editUpdate("u-1"), true);
    const typed = { ...controller.getState().updateForm, title: "My fix", message: "My message" };
    // Another admin saves first: the row is now at revision 4 with their text.
    Object.assign(store.postedUpdates[0], { revision: 4, title: "Their fix", message: "Their message", editedAt: "2026-11-12T15:00:00Z" });
    store.failSaveUpdate = domainError("CONFLICT");
    assert.equal(await controller.saveUpdate(typed, { post: true }), null);
    assert.equal(store.updateRequests.at(-1).expectedRevision, 3);
    let state = controller.getState();
    assert.equal(state.updateForm.title, "My fix", "the typed title stays");
    assert.equal(state.updateForm.message, "My message", "the typed message stays");
    assert.deepEqual(state.updateEditing, {
      id: "u-1",
      revision: 4,
      status,
      conflict: { title: "Their fix", message: "Their message" },
    });
    assert.equal(state.error, null, "said in the form, not as the banner");
    assert.equal(state.busy, false);
    // Saving again sends the new revision and replaces theirs.
    const result = await controller.saveUpdate(state.updateForm, { post: true });
    assert.notEqual(result, null);
    const sent = store.updateRequests.at(-1);
    assert.equal(sent.expectedRevision, 4);
    assert.equal(sent.updateId, "u-1");
    assert.equal(sent.update.title, "My fix");
    assert.equal(sent.update.post, status === "posted", "an unpublished update is never posted by its save");
    state = controller.getState();
    assert.equal(state.updateEditing, null);
    assert.equal(state.error, null);
    controller.stop();
  });
}

test("posted updates: Cancel after a CONFLICT drops the typed text and leaves the other admin's version", async () => {
  const { store, controller } = await onUpdatesScreen();
  controller.editUpdate("u-1");
  Object.assign(store.postedUpdates[0], { revision: 4, title: "Their fix" });
  store.failSaveUpdate = domainError("CONFLICT");
  await controller.saveUpdate({ ...controller.getState().updateForm, title: "My fix" }, { post: true });
  assert.equal(controller.getState().updateEditing.conflict.title, "Their fix");
  const saves = callCount(store, "saveUpdate");
  controller.cancelUpdateEdit();
  const state = controller.getState();
  assert.deepEqual(state.updateForm, emptyUpdateForm());
  assert.equal(state.updateEditing, null);
  assert.equal(state.postedUpdates.find((row) => row.id === "u-1").title, "Their fix");
  assert.equal(callCount(store, "saveUpdate"), saves, "nothing is saved");
  controller.stop();
});

test("posted updates: a CONFLICT on an edit whose update is gone, or whose table can't be read, says so in the banner", async () => {
  const { store, controller } = await onUpdatesScreen();
  controller.editUpdate("u-1");
  store.postedUpdates = [];
  store.failSaveUpdate = domainError("CONFLICT");
  await controller.saveUpdate({ ...controller.getState().updateForm }, { post: true });
  let state = controller.getState();
  assert.equal(state.error.message, "Someone changed this update. Check the table and try again.");
  assert.equal(state.updateEditing.conflict, undefined);
  store.postedUpdates = [postedRow("u-1", { revision: 5 })];
  store.failSaveUpdate = domainError("CONFLICT");
  store.failPosted = domainError("OFFLINE");
  await controller.saveUpdate({ ...controller.getState().updateForm }, { post: true });
  state = controller.getState();
  assert.equal(state.updateEditing.revision, 3, "no revision is taken without reading it");
  assert.equal(state.updateEditing.conflict, undefined);
  controller.stop();
});

test("posted updates: a VALIDATION refusal names its field in the form, in the form's words", async () => {
  const { store, controller } = await onUpdatesScreen();
  store.failSaveUpdate = domainError("VALIDATION", "irsLink");
  const form = { ...VALID_UPDATE, kind: "irs_policy", irsLink: "https://www.irs.gov/x" };
  assert.equal(await controller.saveUpdate(form, { post: true }), null);
  let state = controller.getState();
  assert.deepEqual(state.updateFormError, { irsLink: "Use an https link on irs.gov." });
  assert.equal(state.updateForm.irsLink, "https://www.irs.gov/x");
  assert.equal(state.error, null, "said in the form, not as a banner");
  store.failSaveUpdate = domainError("VALIDATION", "update");
  await controller.saveUpdate(form, { post: true });
  state = controller.getState();
  assert.deepEqual(state.updateFormError, { form: "Please check the update and try again." });
  controller.stop();
});

test("posted updates: Unpublish passes the row's revision and re-reads the table", async () => {
  const { store, controller } = await onUpdatesScreen();
  const listReads = callCount(store, "listPostedUpdates");
  const result = await controller.updateAction("u-1", "UNPUBLISH");
  assert.equal(result.status, "unpublished");
  const sent = store.updateRequests.at(-1);
  assert.equal(sent.updateId, "u-1");
  assert.equal(sent.expectedRevision, 3);
  assert.equal(sent.type, "UNPUBLISH");
  assert.equal(typeof sent.actionId, "string");
  assert.equal(callCount(store, "listPostedUpdates"), listReads + 1);
  // A refusal re-reads and says so.
  store.failUpdateAction = domainError("CONFLICT");
  assert.equal(await controller.updateAction("u-1", "UNPUBLISH"), null);
  assert.equal(controller.getState().error.message, "Someone changed this update. Check the table and try again.");
  assert.equal(callCount(store, "listPostedUpdates"), listReads + 2);
  controller.stop();
});

test("posted updates: an action on an update another admin deleted says it is gone and re-reads the table", async () => {
  const { store, controller } = await onUpdatesScreen({ postedUpdates: [postedRow("u-2", { status: "draft", revision: 1 })] });
  const listReads = callCount(store, "listPostedUpdates");
  store.failUpdateAction = domainError("NOT_FOUND");
  assert.equal(await controller.updateAction("u-2", "POST"), null);
  assert.equal(controller.getState().error.message, "This update is no longer in the table.");
  assert.equal(callCount(store, "listPostedUpdates"), listReads + 1);
  // A save of an edit to it says the same.
  controller.editUpdate("u-2");
  store.failSaveUpdate = domainError("NOT_FOUND");
  assert.equal(await controller.saveUpdate({ ...controller.getState().updateForm }, { post: false }), null);
  assert.equal(controller.getState().error.message, "This update is no longer in the table.");
  assert.equal(callCount(store, "listPostedUpdates"), listReads + 2);
  controller.stop();
});

test("posted updates: a keep-at-the-top date before today is refused, unless it is the saved date of the update being edited", async () => {
  const now = Date.parse("2026-11-25T15:00:00Z");
  const store = adminStaffStore({ postedUpdates: [postedRow("u-1", { keepTopUntil: "2026-11-20" })] });
  const { controller } = build({ store, clock: () => now });
  await controller.start();
  controller.navigate("office-updates");
  await controller.loadPostedUpdates();
  const saves = callCount(store, "saveUpdate");
  // A new update with yesterday's date.
  assert.equal(await controller.saveUpdate({ ...VALID_UPDATE, keepTopUntil: "2026-11-24" }, { post: true }), null);
  assert.deepEqual(controller.getState().updateFormError, { keepTopUntil: "Choose today or a later date." });
  assert.equal(callCount(store, "saveUpdate"), saves);
  // Today saves.
  assert.notEqual(await controller.saveUpdate({ ...VALID_UPDATE, keepTopUntil: "2026-11-25" }, { post: true }), null);
  assert.equal(callCount(store, "saveUpdate"), saves + 1);
  // Editing an update kept since an earlier day: its own date still saves.
  controller.editUpdate("u-1");
  assert.notEqual(await controller.saveUpdate({ ...controller.getState().updateForm, title: "Fixed" }, { post: true }), null);
  assert.equal(callCount(store, "saveUpdate"), saves + 2);
  // ...but another past date does not.
  controller.editUpdate("u-1");
  assert.equal(
    await controller.saveUpdate({ ...controller.getState().updateForm, keepTopUntil: "2026-11-19" }, { post: true }),
    null,
  );
  assert.deepEqual(controller.getState().updateFormError, { keepTopUntil: "Choose today or a later date." });
  assert.equal(callCount(store, "saveUpdate"), saves + 2);
  controller.stop();
});

test("posted updates: an action whose answer was lost is retried with the same request", async () => {
  const { store, controller } = await onUpdatesScreen({ postedUpdates: [postedRow("u-2", { status: "draft", revision: 1 })] });
  store.failUpdateAction = domainError("OFFLINE");
  assert.equal(await controller.updateAction("u-2", "DELETE"), null);
  const first = store.updateRequests.at(-1);
  const result = await controller.updateAction("u-2", "DELETE");
  assert.equal(result.status, "deleted");
  assert.equal(store.updateRequests.at(-1), first);
  controller.stop();
});

test("posted updates: Edit fills the form from the table, saves with its revision, and Cancel resets", async () => {
  const { store, controller } = await onUpdatesScreen();
  assert.equal(controller.editUpdate("u-1"), true);
  let state = controller.getState();
  assert.deepEqual(state.updateEditing, { id: "u-1", revision: 3, status: "posted" });
  assert.deepEqual(state.updateForm, {
    kind: "irs_policy",
    title: "IRS update u-1",
    message: "The standard mileage rate changed.",
    irsLink: "https://www.irs.gov/newsroom",
    audience: "roles",
    roles: ["preparer", "reviewer"],
    keepTopUntil: "2026-11-20",
    askConfirm: true,
    askAgain: false,
  });
  // Save changes, asking everyone to read it again.
  await controller.saveUpdate({ ...state.updateForm, title: "IRS update, corrected", askAgain: true }, { post: true });
  const sent = store.updateRequests.at(-1);
  assert.equal(sent.updateId, "u-1");
  assert.equal(sent.expectedRevision, 3);
  assert.equal(sent.update.askAgain, true);
  assert.equal(sent.update.title, "IRS update, corrected");
  state = controller.getState();
  assert.equal(state.updateEditing, null);
  assert.deepEqual(state.updateForm, emptyUpdateForm());
  // Cancel.
  controller.editUpdate("u-1");
  controller.cancelUpdateEdit();
  state = controller.getState();
  assert.equal(state.updateEditing, null);
  assert.deepEqual(state.updateForm, emptyUpdateForm());
  assert.equal(state.updateFormError, null);
  // An update that is not in the table is not opened.
  assert.equal(controller.editUpdate("u-missing"), false);
  controller.stop();
});

test("posted updates: an unpublished update is edited with its revision, never posted and never asked to be read again", async () => {
  const { store, controller } = await onUpdatesScreen({
    postedUpdates: [postedRow("u-3", { status: "unpublished", revision: 4, unpublishedAt: "2026-11-12T15:00:00Z" })],
  });
  assert.equal(controller.editUpdate("u-3"), true);
  assert.deepEqual(controller.getState().updateEditing, { id: "u-3", revision: 4, status: "unpublished" });
  // Save changes is the form's post intent; for an unpublished update it sends post: false.
  const result = await controller.saveUpdate(
    { ...controller.getState().updateForm, title: "Name removed", askAgain: true },
    { post: true },
  );
  assert.notEqual(result, null);
  const sent = store.updateRequests.at(-1);
  assert.equal(sent.updateId, "u-3");
  assert.equal(sent.expectedRevision, 4);
  assert.equal(sent.update.title, "Name removed");
  assert.equal(sent.update.post, false);
  assert.equal(sent.update.askAgain, false);
  assert.equal(controller.getState().updateEditing, null);
  controller.stop();
});

test("posted updates: a draft's edit never asks everyone to read it again", async () => {
  const { store, controller } = await onUpdatesScreen({ postedUpdates: [postedRow("u-2", { status: "draft", revision: 1 })] });
  controller.editUpdate("u-2");
  await controller.saveUpdate({ ...controller.getState().updateForm, askAgain: true }, { post: false });
  assert.equal(store.updateRequests.at(-1).update.askAgain, false);
  controller.stop();
});

test("posted updates: signing out resets every posted-update field", async () => {
  const { store, controller } = await onUpdatesScreen();
  store.feed = [feedItem("f-1")];
  await controller.loadFeed();
  controller.openDialog("notifications");
  await controller.openNotifications();
  controller.editUpdate("u-1");
  await controller.saveUpdate({ ...VALID_UPDATE, title: "" }, { post: true });
  await controller.signOut();
  const state = controller.getState();
  assert.deepEqual(state.updates, []);
  assert.equal(state.updatesUnread, 0);
  assert.equal(state.notificationsOpen, false);
  assert.deepEqual(state.notificationsFresh, []);
  assert.equal(state.lists.updates, "loading");
  assert.deepEqual(state.postedUpdates, []);
  assert.equal(state.lists.postedUpdates, "loading");
  assert.deepEqual(state.updateForm, emptyUpdateForm());
  assert.equal(state.updateEditing, null);
  assert.equal(state.updateFormError, null);
});

// ---------------------------------------------------------------------------
// The setup screen (change add-volunteer-clearance, Task 8)
// ---------------------------------------------------------------------------

const UNCLEARED = Object.freeze({
  cleared: false,
  missing: [{ kind: "form13615" }],
  capabilities: [],
  isAdmin: false,
  siteCoordinatorName: "Jordan Avery",
});
const RILEY_CLEARED = Object.freeze({
  cleared: true,
  missing: [],
  capabilities: ["prepare", "admin", "followup"],
  isAdmin: true,
  siteCoordinatorName: null,
});
const clearanceCalls = (store) => store.calls.filter((entry) => entry === "getClearance").length;
const SETUP_CASE = Object.freeze({ id: "case-a", reference: "VT-AAAA-BBBB", stage: "preparing", revision: 1, answers: {} });

test("an uncleared staff member signs in to the setup screen, and nothing of the work is read", async () => {
  const store = staffStore({ clearance: { ...UNCLEARED }, cases: [{ ...SETUP_CASE }] });
  const { controller, events } = build({ store });
  await controller.start();
  // The window's own focus re-read reads nothing of the work either.
  await events.emit("focus");
  const state = controller.getState();
  assert.equal(state.principal.clearance.cleared, false);
  const html = staffScreen(state);
  assert.match(html, /Finish your setup for this season/);
  assert.match(html, /Ask Jordan Avery, your site coordinator\./);
  assert.doesNotMatch(html, /Work board/);
  for (const call of ["listCases", "listPeople", "listAssistance", "getWorkspace"])
    assert.equal(store.calls.includes(call), false, call);
  assert.equal(store.subscriptions, 0, "no realtime channel while uncleared");
  assert.deepEqual(state.cases, []);
  assert.equal(state.error, null);
  assert.equal(state.retryable, false);
  controller.stop();
});

test("checkClearance asks once while a check is in flight, and again once it has settled", async () => {
  const store = staffStore({ clearance: { ...UNCLEARED } });
  const { controller } = build({ store });
  await controller.start();
  const before = clearanceCalls(store);
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  store.nextClearance = () => gate;
  const first = controller.checkClearance();
  const second = controller.checkClearance();
  assert.equal(first, second, "the second call gets the pending check");
  await Promise.resolve();
  release({ ...UNCLEARED });
  await Promise.all([first, second]);
  assert.equal(clearanceCalls(store) - before, 1);
  store.nextClearance = { ...UNCLEARED };
  await controller.checkClearance();
  assert.equal(clearanceCalls(store) - before, 2);
  controller.stop();
});

test("a check that finds the person cleared runs the normal staff load", async () => {
  const store = staffStore({ clearance: { ...UNCLEARED }, cases: [{ ...SETUP_CASE }] });
  const { controller } = build({ store });
  await controller.start();
  store.nextClearance = { ...RILEY_CLEARED };
  await controller.checkClearance();
  for (const call of ["listCases", "listPeople", "listAssistance", "getWorkspace"])
    assert.ok(store.calls.includes(call), call);
  assert.equal(store.subscriptions, 1);
  const state = controller.getState();
  assert.equal(state.principal.clearance.cleared, true);
  assert.equal(state.cases.length, 1);
  const html = staffScreen(state);
  assert.doesNotMatch(html, /Finish your setup/);
  assert.match(html, /Follow-ups/);
  controller.stop();
});

test("becoming cleared moves the keyboard to the work, and a check that changes nothing does not", async () => {
  const store = staffStore({ clearance: { ...UNCLEARED }, cases: [{ ...SETUP_CASE }] });
  const { controller, renders } = build({ store });
  await controller.start();
  let mark = renders.focus.length;
  store.nextClearance = { ...UNCLEARED };
  await controller.checkClearance();
  assert.ok(renders.focus.length > mark, "the still-uncleared check renders");
  assert.deepEqual(renders.focus.slice(mark).filter(Boolean), [], "still uncleared: the keyboard stays");
  mark = renders.focus.length;
  store.nextClearance = { ...RILEY_CLEARED };
  await controller.checkClearance();
  assert.equal(controller.getState().principal.clearance.cleared, true);
  assert.ok(renders.focus.slice(mark).includes(true), "cleared: the rebuilt page takes the keyboard");
  controller.stop();
});

test("signing out forgets a pending clearance check, so the next user's Check again asks afresh", async () => {
  const store = staffStore({ clearance: { ...UNCLEARED } });
  const auth = { ...idleAuth(), verifyCode: async () => {} };
  const { controller } = build({ store, auth });
  await controller.start();
  const before = clearanceCalls(store);
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  store.nextClearance = () => gate;
  const first = controller.checkClearance();
  await controller.signOut();
  // Another staff member, also uncleared, signs in to the same window.
  store.getPrincipal = async () => ({
    ...STAFF_PRINCIPAL,
    userId: "user-quinn",
    personId: "person-quinn",
    personName: "Quinn Harper",
    clearance: { ...UNCLEARED },
  });
  await controller.verifyCode("123456");
  assert.equal(controller.getState().principal.userId, "user-quinn");
  store.nextClearance = { ...RILEY_CLEARED };
  const second = controller.checkClearance();
  assert.notEqual(second, first, "a fresh check, not the earlier user's");
  await second;
  assert.equal(clearanceCalls(store) - before, 2, "the press made a store call of its own");
  assert.equal(controller.getState().principal.clearance.cleared, true);
  // The earlier user's check settles late: it changes nothing for Quinn.
  release({ ...UNCLEARED });
  await first;
  assert.equal(controller.getState().principal.userId, "user-quinn");
  assert.equal(controller.getState().principal.clearance.cleared, true);
  controller.stop();
});

test("a refreshed clearance with narrower capabilities narrows the person's own entry", async () => {
  const store = staffStore();
  const { controller } = build({ store });
  await controller.start();
  const caseReads = store.calls.filter((entry) => entry === "listCases").length;
  store.nextClearance = { ...RILEY_CLEARED, capabilities: ["prepare"] };
  await controller.checkClearance();
  const byId = Object.fromEntries(controller.getState().people.map((person) => [person.id, person]));
  assert.deepEqual(byId["person-riley"].capabilities, ["prepare"]);
  assert.deepEqual(byId["person-sam"].capabilities, ["admin", "followup"]);
  assert.equal(store.calls.filter((entry) => entry === "listCases").length, caseReads, "still cleared: no reload");
  controller.stop();
});

test("focus, visibility and a refusal while a check is out send one request, then one follow-up", async () => {
  const store = staffStore({ cases: [{ ...SETUP_CASE }] });
  const { controller, events, documents } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  const before = clearanceCalls(store);
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  store.nextClearance = () => gate;
  const focus = events.emit("focus");
  const visible = documents.emit("visibilitychange");
  // The wake reads the service state first: its check is out after that.
  await tick();
  store.failNext = Object.assign(new Error("Not yours."), { code: "FORBIDDEN" });
  const refused = controller.runAction("CLAIM_PREPARATION", { caseId: "case-a" }).catch(() => {});
  await tick();
  assert.equal(clearanceCalls(store) - before, 1, "no second request until the first is answered");
  release({ ...RILEY_CLEARED });
  await Promise.all([focus, visible, refused]);
  await tick();
  await tick();
  assert.equal(clearanceCalls(store) - before, 2, "the refusal asks once more after the first answered");
  controller.stop();
});

test("an unchanged answer does not redraw", async () => {
  const store = staffStore({ cases: [{ ...SETUP_CASE }] });
  const { controller, renders } = build({ store });
  await controller.start();
  store.nextClearance = { ...RILEY_CLEARED };
  const drawn = renders.count;
  const reads = callCount(store, "getUpdates");
  await controller.checkClearance();
  assert.equal(renders.count, drawn);
  assert.equal(callCount(store, "getUpdates"), reads);
  controller.stop();
});

const losingAdmin = async (setup = async () => {}) => {
  const store = staffStore({
    cases: [{ ...SETUP_CASE }],
    clearance: { ...RILEY_CLEARED },
  });
  const built = build({ store });
  await built.controller.start();
  await setup(built.controller);
  store.nextClearance = { ...RILEY_CLEARED, capabilities: ["prepare"], isAdmin: true };
  const lists = store.calls.filter((entry) => entry.startsWith("list")).length;
  await built.controller.checkClearance();
  assert.equal(store.calls.filter((entry) => entry.startsWith("list")).length, lists, "no list reload");
  return { ...built, store };
};

test("losing Admin on Follow-ups keeps the screen, now the Work board", async () => {
  const { controller } = await losingAdmin();
  const state = controller.getState();
  assert.equal(state.screen, "staff");
  assert.match(staffScreen(state), /Work board/);
  assert.doesNotMatch(staffScreen(state), /All cases/);
  controller.stop();
});

test("losing Admin on All cases moves to the Work board, and regaining Admin does not move back", async () => {
  const { controller, store, renders } = await losingAdmin((c) => c.navigate("office-cases"));
  assert.equal(controller.getState().screen, "staff");
  assert.equal(renders.focus.at(-1), true);
  store.nextClearance = { ...RILEY_CLEARED };
  await controller.checkClearance();
  assert.equal(controller.getState().screen, "staff");
  controller.stop();
});

test("losing Admin on an office case page keeps the case", async () => {
  const { controller } = await losingAdmin((c) => c.selectCase("case-a"));
  const state = controller.getState();
  assert.equal(state.screen, "staff-case");
  assert.equal(state.selectedCaseId, "case-a");
  assert.match(staffScreen(state), /id="case-back"[^]*?Work board<\/button>/);
  controller.stop();
});

test("losing Admin on Add a case keeps the page and its answers", async () => {
  const { controller } = await losingAdmin(async (c) => {
    await c.openAddCase();
    c.editAnswers({ tp_first_name: "Avery" });
  });
  const state = controller.getState();
  assert.equal(state.screen, "office-add-case");
  assert.equal(state.draftAnswers.tp_first_name, "Avery");
  controller.stop();
});

test("a case-page draft survives losing Preparer and shows again when it returns", async () => {
  const mine = { ...SETUP_CASE, preparerId: "person-riley", participants: ["person-riley"] };
  const store = staffStore({
    cases: [mine],
    clearance: { ...RILEY_CLEARED, capabilities: ["prepare"], isAdmin: false },
  });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  controller.editAnswers({ tp_first_name: "Avery" });
  const rights = () => {
    const state = controller.getState();
    const own = state.people.find((person) => person.id === "person-riley");
    return staffEligibility(state.savedCase, own).preparationWork.allowed;
  };
  assert.equal(rights(), true);
  store.nextClearance = { ...RILEY_CLEARED, capabilities: ["receive_documents", "assist"], isAdmin: false };
  await controller.checkClearance();
  assert.equal(controller.getState().dirty, true);
  assert.equal(controller.getState().draftAnswers.tp_first_name, "Avery");
  assert.equal(rights(), false);
  store.nextClearance = { ...RILEY_CLEARED, capabilities: ["prepare"], isAdmin: false };
  await controller.checkClearance();
  assert.equal(controller.getState().dirty, true);
  assert.equal(controller.getState().draftAnswers.tp_first_name, "Avery");
  assert.equal(rights(), true);
  controller.stop();
});

test("a check that fails, or answers nothing, is a failure with Try again, never a clearance", async () => {
  const store = staffStore({ clearance: { ...UNCLEARED } });
  const { controller } = build({ store });
  await controller.start();
  store.nextClearance = null;
  await controller.checkClearance();
  let state = controller.getState();
  assert.equal(state.principal.clearance.cleared, false);
  assert.equal(state.error.code, "SERVER_ERROR");
  assert.equal(state.retryable, true);
  store.nextClearance = Object.assign(new Error("offline"), { code: "OFFLINE" });
  await controller.checkClearance();
  assert.equal(controller.getState().error.code, "OFFLINE");
  assert.equal(store.calls.includes("listCases"), false);
  // The failed check left nothing pending: the next one asks, and lands.
  store.nextClearance = { ...RILEY_CLEARED };
  await controller.checkClearance();
  state = controller.getState();
  assert.equal(state.principal.clearance.cleared, true);
  assert.equal(state.error, null);
  controller.stop();
});

test("an action refused NOT_CLEARED switches the window to the setup screen, with no inline error", async () => {
  const store = staffStore({
    cases: [{ ...SETUP_CASE }],
    assistance: [{ id: "item-1", title: "Help with the forms", status: "open", revision: 1, assigneeId: null }],
  });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  const before = clearanceCalls(store);
  const errorsBefore = controller.getState().errorCount;
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  store.nextClearance = () => gate;
  store.failNext = Object.assign(new Error("Finish your setup for this season first."), { code: "NOT_CLEARED" });
  await assert.rejects(controller.runAssistanceAction("CLAIM", "item-1"), (error) => error.code === "NOT_CLEARED");
  // The refusal is recorded (app.mjs's safety net adds nothing), and the
  // window is on the setup screen before the re-read answers.
  assert.equal(controller.getState().errorCount, errorsBefore + 1);
  assert.equal(controller.getState().principal.clearance.cleared, false);
  assert.match(staffScreen(controller.getState()), /Finish your setup for this season/);
  // The re-read it started is the pending check.
  const pending = controller.checkClearance();
  release({ ...UNCLEARED });
  await pending;
  const state = controller.getState();
  assert.equal(clearanceCalls(store) - before, 1);
  assert.equal(state.principal.clearance.cleared, false);
  assert.equal(state.error, null);
  assert.equal(state.dialog, null);
  assert.deepEqual(state.cases, []);
  assert.deepEqual(state.assistance, []);
  assert.equal(state.savedCase, null);
  assert.equal(state.screen, "staff");
  assert.equal(store.released, 1, "the realtime channel is closed");
  const html = staffScreen(state);
  assert.match(html, /Finish your setup for this season/);
  assert.doesNotMatch(html, /Finish your setup for this season first\./);
  controller.stop();
});

test("a screening start refused NOT_CLEARED switches the window to the setup screen (#193)", async () => {
  const store = adminStaffStore({ cases: [{ id: "case-r", reference: "VT-RRRR-RRRR", stage: "received", revision: 3, answers: {} }] });
  const { controller } = build({ store });
  await controller.start();
  const errorsBefore = controller.getState().errorCount;
  store.nextClearance = { ...UNCLEARED };
  // The automatic start is the first write once the admin opens the case.
  store.failNext = Object.assign(new Error("Finish your setup for this season first."), { code: "NOT_CLEARED" });
  await controller.selectCase("case-r");
  await tick();
  await tick();
  const state = controller.getState();
  assert.equal(store.writes.filter((write) => write.type === "START_SCREENING").length, 1);
  assert.equal(state.errorCount, errorsBefore + 1, "the refusal is recorded");
  assert.equal(state.principal.clearance.cleared, false);
  assert.equal(state.error, null, "no inline error: the setup screen says it");
  assert.equal(state.savedCase, null, "the case is dropped with the rest of the work");
  assert.match(staffScreen(state), /Finish your setup for this season/);
  // Once cleared again, opening the case starts screening as usual.
  store.nextClearance = undefined;
  await controller.checkClearance();
  await controller.selectCase("case-r");
  await tick();
  assert.equal(store.writes.filter((write) => write.type === "START_SCREENING").length, 2);
  assert.equal(controller.getState().savedCase.stage, "screening");
  controller.stop();
});

// Change add-workspace-switch: an Intaker is office-capable, so the Office side
// draws Follow-ups and the office case page; All cases stays the admin's.
test("a ceiling admin whose only role is Intaker gets Volunteers and Follow-ups, and none of the office admin's screens", async () => {
  const store = rosterStore({
    people: [{ id: "person-sam", name: "Sam", capabilities: ["admin", "followup", "assist", "receive_documents"] }],
    clearance: { cleared: true, missing: [], capabilities: ["assist", "receive_documents"], isAdmin: true, siteCoordinatorName: null },
    cases: [{ ...SETUP_CASE }],
  });
  const { controller } = build({ store });
  await controller.start();
  const board = staffScreen(controller.getState());
  assert.match(board, /data-action="open-volunteers"/);
  assert.doesNotMatch(board, /data-action="open-cases"/);
  assert.match(board, /Follow-ups/);
  assert.doesNotMatch(board, /Work board/);
  assert.doesNotMatch(board, /data-action="open-add-case"/);
  controller.navigate("office-cases");
  assert.doesNotMatch(staffScreen(controller.getState()), /<h1>All cases/);
  await controller.selectCase("case-a");
  const onCase = staffScreen(controller.getState());
  // The office's case page. All cases is not theirs, so the link leads to their board.
  assert.match(onCase, /How this case reached the office/);
  assert.match(onCase, /data-action="open-board" id="case-back">[^]*?Follow-ups<\/button>/);
  controller.navigate("office-volunteers");
  await controller.loadVolunteers();
  assert.equal(volunteerReads(store), 1);
  assert.match(staffScreen(controller.getState()), /<h1>Volunteers<\/h1>/);
  controller.stop();
});

test("an uncleared admin can open the Roster and is read no case", async () => {
  const store = rosterStore({ clearance: { ...UNCLEARED, isAdmin: true }, cases: [{ ...SETUP_CASE }] });
  const { controller } = build({ store });
  await controller.start();
  const setup = staffScreen(controller.getState());
  assert.match(setup, /Finish your setup for this season/);
  assert.match(setup, /data-action="open-volunteers"/);
  controller.navigate("office-volunteers");
  await controller.loadVolunteers();
  assert.equal(volunteerReads(store), 1);
  const roster = staffScreen(controller.getState());
  assert.match(roster, /<h1>Volunteers<\/h1>/);
  assert.match(roster, /class="volunteer-row"/);
  assert.doesNotMatch(roster, /data-action="open-cases"/);
  assert.equal(store.calls.includes("listCases"), false);
  // The way back from the Roster is the setup screen.
  controller.navigate("staff");
  assert.match(staffScreen(controller.getState()), /Finish your setup for this season/);
  assert.equal(store.calls.includes("listCases"), false);
  controller.stop();
});

test("the window's focus re-checks the clearance in the setup screen and, with the work, re-reads it too", async () => {
  const store = staffStore({ clearance: { ...UNCLEARED }, cases: [{ ...SETUP_CASE }] });
  const { controller, events } = build({ store });
  await controller.start();
  assert.equal(events.count("focus"), 1, "one focus listener");
  const before = clearanceCalls(store);
  // Cleared while the window was in the background: focus opens the work.
  store.nextClearance = { ...RILEY_CLEARED };
  await events.emit("focus");
  assert.equal(clearanceCalls(store) - before, 1);
  let state = controller.getState();
  assert.equal(state.principal.clearance.cleared, true);
  assert.equal(state.cases.length, 1);
  assert.doesNotMatch(staffScreen(state), /Finish your setup/);
  // A cleared window's focus re-reads the clearance first, then the work.
  const caseReads = store.calls.filter((entry) => entry === "listCases").length;
  await events.emit("focus");
  assert.equal(clearanceCalls(store) - before, 2);
  assert.equal(store.calls.filter((entry) => entry === "listCases").length, caseReads + 1);
  state = controller.getState();
  assert.equal(state.error, null);
  controller.stop();
});

// ---- the site check (change add-account-invitations, decision 4) ----------

const SITE_CHECK = Object.freeze({ ...UNCLEARED, siteCheck: true });
// An invited volunteer's store: `siteAnswer` is what the next site check
// answers (a value or an Error to reject with).
const siteCheckStore = () => {
  const store = staffStore({ clearance: { ...SITE_CHECK } });
  store.siteAnswer = { status: "active" };
  store.siteCalls = [];
  store.completeSiteCheck = async (name, sidn) => {
    store.calls.push("completeSiteCheck");
    store.siteCalls.push([name, sidn]);
    if (store.siteAnswer instanceof Error) throw store.siteAnswer;
    return store.siteAnswer;
  };
  return store;
};
const siteRefusal = (details) =>
  Object.assign(new Error("VALIDATION"), { code: "VALIDATION", cause: { message: "VALIDATION", details } });

test("an invited volunteer's window shows the site check, not the setup screen", async () => {
  const store = siteCheckStore();
  const { controller } = build({ store });
  await controller.start();
  const html = staffScreen(controller.getState());
  assert.match(html, /<h1>Confirm your site<\/h1>/);
  assert.doesNotMatch(html, /Finish your setup for this season/);
  for (const call of ["listCases", "listAssistance"]) assert.equal(store.calls.includes(call), false, call);
  controller.stop();
});

test("the right SIDN reads the clearance again and moves on to the setup screen", async () => {
  const store = siteCheckStore();
  const { controller } = build({ store });
  await controller.start();
  const before = clearanceCalls(store);
  store.nextClearance = { ...UNCLEARED, siteCheck: false };
  assert.equal(await controller.completeSiteCheck("  Kim Novak ", "S12345"), "active");
  assert.deepEqual(store.siteCalls, [["Kim Novak", "S12345"]]);
  assert.equal(clearanceCalls(store) - before, 1);
  const state = controller.getState();
  assert.equal(state.siteCheck, null);
  assert.equal(state.busy, false);
  assert.match(staffScreen(state), /Finish your setup for this season/);
  controller.stop();
});

test("a wrong SIDN keeps the name and says so exactly", async () => {
  const store = siteCheckStore();
  const { controller } = build({ store });
  await controller.start();
  store.siteAnswer = { status: "invited", reason: "WRONG_SITE", attemptsLeft: 3 };
  assert.equal(await controller.completeSiteCheck("Kim Novak", "S99999"), "wrong-site");
  const state = controller.getState();
  assert.deepEqual(state.siteCheck, { name: "Kim Novak", error: "That isn't this site's number.", cancelled: false });
  const html = staffScreen(state);
  assert.match(html, /value="Kim Novak"/);
  assert.match(html, /id="site-check-sidn" name="sidn" type="text" value=""/);
  assert.match(html, /That isn&#39;t this site&#39;s number\./);
  assert.equal(state.error, null);
  controller.stop();
});

test("a cancelled invitation replaces the form, and the window stops asking about the clearance", async () => {
  for (const reason of ["EXPIRED", "TOO_MANY_ATTEMPTS"]) {
    const store = siteCheckStore();
    const { controller, events } = build({ store });
    await controller.start();
    store.siteAnswer = { status: "cancelled", reason };
    assert.equal(await controller.completeSiteCheck("Kim Novak", "S99999"), "cancelled");
    const html = staffScreen(controller.getState());
    assert.match(html, /This invitation was cancelled\. Ask your site coordinator to invite you again\./);
    assert.doesNotMatch(html, /site-check-form/);
    assert.match(html, /data-action="sign-out"/);
    // No membership is left: the window's focus asks nothing more.
    const before = clearanceCalls(store);
    await events.emit("focus");
    assert.equal(clearanceCalls(store), before, reason);
    assert.equal(controller.getState().error, null);
    controller.stop();
  }
});

test("an empty name is refused without asking the server", async () => {
  const store = siteCheckStore();
  const { controller } = build({ store });
  await controller.start();
  assert.equal(await controller.completeSiteCheck("   ", "S12345"), "invalid");
  assert.equal(store.calls.includes("completeSiteCheck"), false);
  assert.equal(controller.getState().siteCheck.error, "Enter your name.");
  controller.stop();
});

test("the server's NO_NAME and SITE_NOT_SET are said on the screen; anything else is the safety net", async () => {
  const store = siteCheckStore();
  const { controller } = build({ store });
  await controller.start();
  store.siteAnswer = siteRefusal("NO_NAME");
  assert.equal(await controller.completeSiteCheck("K", "S1"), "invalid");
  assert.equal(controller.getState().siteCheck.error, "Enter your name.");
  store.siteAnswer = siteRefusal("SITE_NOT_SET");
  assert.equal(await controller.completeSiteCheck("Kim Novak", "S1"), "invalid");
  assert.deepEqual(controller.getState().siteCheck, {
    name: "Kim Novak",
    error: "This site isn't set up for sign-in yet. Ask your site coordinator.",
    cancelled: false,
  });
  assert.equal(controller.getState().error, null);
  store.siteAnswer = siteRefusal("NO_SIDN");
  assert.equal(await controller.completeSiteCheck("Kim Novak", ""), "invalid");
  assert.equal(controller.getState().siteCheck.error, "Enter this site's SIDN.");
  store.siteAnswer = Object.assign(new Error("SERVER_ERROR"), { code: "SERVER_ERROR" });
  await assert.rejects(() => controller.completeSiteCheck("Kim Novak", "S1"), (error) => error.code === "SERVER_ERROR");
  assert.equal(controller.getState().busy, false);
  controller.stop();
});

// Review round finding I1: the invitation went away before the press, or an
// earlier press landed and its answer was lost.
test("a site check refused as FORBIDDEN says the invitation was cancelled", async () => {
  const store = siteCheckStore();
  const { controller } = build({ store });
  await controller.start();
  store.siteAnswer = Object.assign(new Error("FORBIDDEN"), { code: "FORBIDDEN" });
  assert.equal(await controller.completeSiteCheck("Kim Novak", "S1"), "cancelled");
  const state = controller.getState();
  assert.match(staffScreen(state), /This invitation was cancelled\. Ask your site coordinator to invite you again\./);
  assert.equal(state.error, null);
  controller.stop();
});

test("a site check refused as INVALID_TRANSITION reads the clearance again", async () => {
  const store = siteCheckStore();
  const { controller } = build({ store });
  await controller.start();
  store.siteAnswer = Object.assign(new Error("INVALID_TRANSITION"), { code: "INVALID_TRANSITION" });
  store.nextClearance = { ...UNCLEARED, siteCheck: false };
  const before = clearanceCalls(store);
  assert.equal(await controller.completeSiteCheck("Kim Novak", "S1"), "active");
  assert.equal(clearanceCalls(store) - before, 1);
  const state = controller.getState();
  assert.equal(state.siteCheck, null);
  assert.equal(state.error, null);
  assert.match(staffScreen(state), /Finish your setup for this season/);
  controller.stop();
});

test("a window with no site check sends nothing", async () => {
  const store = siteCheckStore();
  store.nextClearance = { ...UNCLEARED, siteCheck: false };
  const { controller } = build({ store });
  await controller.start();
  // The re-check says this account is past its site check.
  await controller.checkClearance();
  assert.equal(await controller.completeSiteCheck("Kim Novak", "S1"), null);
  assert.deepEqual(store.siteCalls, []);
  assert.doesNotMatch(staffScreen(controller.getState()), /Confirm your site/);
  controller.stop();
});

// ---- the drawer's Account section (change add-account-invitations) --------

const accountRefusal = (code, message, details) =>
  Object.assign(new Error(code), { code, cause: { message, details } });

async function accountDrawer(store, options = {}) {
  let n = 0;
  const built = build({ store, newActionId: () => `action-${++n}`, ...options });
  await built.controller.start();
  built.controller.navigate("office-volunteers");
  await built.controller.loadVolunteers();
  built.controller.openDialog("volunteer", { volunteerId: "v-1" });
  return built;
}

test("create account shows the sent message and re-reads the roster", async () => {
  const store = rosterStore();
  const { controller } = await accountDrawer(store);
  const reads = volunteerReads(store);
  store.volunteers = [{ ...ROSTER_VOLUNTEER, account: { status: "invited", revision: 1 } }];
  controller.openDialog("send-invitation", { volunteerId: "v-1" });
  assert.equal(await controller.createAccount(), true);
  assert.deepEqual(store.writes.at(-1), { type: "create", actionId: "action-1", volunteerId: "v-1" });
  const state = controller.getState();
  assert.deepEqual(state.volunteerAccountNotice, { kind: "ok", text: "Account created and invitation sent" });
  assert.equal(volunteerReads(store), reads + 1);
  assert.equal(state.volunteers[0].account.status, "invited");
  assert.equal(state.dialog, "volunteer");
  assert.equal(state.busy, false);
  controller.stop();
});

test("email not sent shows the Resend message", async () => {
  const store = rosterStore();
  const { controller } = await accountDrawer(store);
  store.accountAnswer = { status: "invited", emailSent: false, accountRevision: 1 };
  controller.openDialog("send-invitation", { volunteerId: "v-1" });
  assert.equal(await controller.createAccount(), true);
  assert.equal(
    controller.getState().volunteerAccountNotice.text,
    "Account created; the invitation email wasn't sent. Use Resend later.",
  );
  // A replayed Resend says the same: nothing was sent this time.
  store.accountAnswer = { status: "invited", emailSent: false, accountRevision: 1, replay: true };
  assert.equal(await controller.resendAccount(), true);
  assert.equal(controller.getState().volunteerAccountNotice.text, "The invitation email wasn't sent. Use Resend later.");
  controller.stop();
});

test("a refusal with a sentence is said in the drawer and returns false", async () => {
  const store = rosterStore();
  const { controller } = await accountDrawer(store);
  store.failAccount = accountRefusal("VALIDATION", "VALIDATION", "NO_EMAIL");
  controller.openDialog("send-invitation", { volunteerId: "v-1" });
  assert.equal(await controller.createAccount(), false);
  const state = controller.getState();
  assert.deepEqual(state.volunteerAccountNotice, { kind: "error", text: "Add an email first" });
  assert.equal(state.dialog, "volunteer", "back in the drawer, which says it");
  assert.equal(state.error, null);
  assert.equal(state.busy, false);
  controller.stop();
});

const TOO_SOON = "Wait a minute between invitations to the same person. Try again shortly.";
test("a resend too soon is said in the drawer", async () => {
  const store = rosterStore();
  const { controller } = await accountDrawer(store);
  store.failAccount = accountRefusal("VALIDATION", "VALIDATION", "RESEND_TOO_SOON");
  assert.equal(await controller.resendAccount(), false);
  const state = controller.getState();
  assert.deepEqual(state.volunteerAccountNotice, { kind: "error", text: TOO_SOON });
  assert.equal(state.dialog, "volunteer");
  assert.equal(state.error, null);
  assert.equal(state.busy, false);
  controller.stop();
});

test("OPEN_WORK on deactivate shows the open-work sentence", async () => {
  const store = rosterStore();
  store.volunteers = [{ ...ROSTER_VOLUNTEER, account: { status: "active", revision: 3 } }];
  const { controller } = await accountDrawer(store);
  controller.openDialog("deactivate-account", { volunteerId: "v-1" });
  store.failAccount = accountRefusal("INVALID_TRANSITION", "OPEN_WORK", JSON.stringify(["Pat Doe (preparing)"]));
  assert.equal(await controller.deactivateAccount(), false);
  const state = controller.getState();
  assert.equal(
    state.volunteerAccountNotice.text,
    "Mira Patel still has open work: Pat Doe (preparing). Finish it or hand it over first.",
  );
  assert.equal(state.dialog, "volunteer", "back in the drawer, which says it");
  assert.deepEqual(store.writes.at(-1), { type: "deactivate", actionId: "action-1", volunteerId: "v-1", expectedRevision: 3 });
  controller.stop();
});

test("CONFLICT on deactivate says someone else changed this volunteer", async () => {
  const store = rosterStore();
  store.volunteers = [{ ...ROSTER_VOLUNTEER, account: { status: "active", revision: 3 } }];
  const { controller } = await accountDrawer(store);
  controller.openDialog("deactivate-account", { volunteerId: "v-1" });
  store.volunteers = [{ ...ROSTER_VOLUNTEER, account: { status: "deactivated", revision: 4 } }];
  store.failAccount = Object.assign(new Error("stale"), { code: "CONFLICT" });
  const reads = volunteerReads(store);
  await assert.rejects(() => controller.deactivateAccount(), (error) => error.code === "CONFLICT");
  const state = controller.getState();
  assert.equal(state.error.message, VOLUNTEER_CONFLICT_MESSAGE);
  assert.equal(volunteerReads(store), reads + 1);
  assert.equal(state.volunteers[0].account.revision, 4);
  assert.equal(state.dialog, "volunteer");
  controller.stop();
});

test("reactivate whose answer is invited tells the admin to use Resend", async () => {
  const store = rosterStore();
  store.volunteers = [{ ...ROSTER_VOLUNTEER, account: { status: "deactivated", revision: 3 } }];
  const { controller } = await accountDrawer(store);
  store.accountAnswer = { status: "invited", emailSent: false, accountRevision: 4 };
  assert.equal(await controller.reactivateAccount(), true);
  assert.equal(store.writes.at(-1).type, "reactivate");
  assert.equal(
    controller.getState().volunteerAccountNotice.text,
    "Account reactivated. Use Resend to send the invitation.",
  );
  controller.stop();
});

test("deactivate asks for confirmation first", async () => {
  const store = rosterStore();
  store.volunteers = [{ ...ROSTER_VOLUNTEER, account: { status: "active", revision: 3 } }];
  const { controller } = await accountDrawer(store);
  // From the drawer alone, nothing is sent.
  assert.equal(await controller.deactivateAccount(), false);
  assert.equal(store.calls.includes("deactivateAccount"), false);
  controller.openDialog("deactivate-account", { volunteerId: "v-1" });
  assert.equal(store.calls.includes("deactivateAccount"), false, "asking sends nothing");
  // Keeping the account returns to the drawer.
  controller.closeDialog();
  assert.equal(controller.getState().dialog, "volunteer");
  assert.equal(controller.getState().dialogContext.volunteerId, "v-1");
  controller.openDialog("deactivate-account", { volunteerId: "v-1" });
  assert.equal(await controller.deactivateAccount(), true);
  assert.equal(store.calls.filter((entry) => entry === "deactivateAccount").length, 1);
  assert.equal(controller.getState().volunteerAccountNotice.text, "Account deactivated");
  assert.equal(controller.getState().dialog, "volunteer");
  controller.stop();
});

test("an account action whose answer never came is sent again with the same action id", async () => {
  const store = rosterStore();
  const { controller } = await accountDrawer(store);
  store.failAccount = Object.assign(new Error("offline"), { code: "OFFLINE" });
  controller.openDialog("send-invitation", { volunteerId: "v-1" });
  await assert.rejects(() => controller.createAccount(), (error) => error.code === "OFFLINE");
  // Pressed again: asked again, then sent with the same action id.
  controller.openDialog("send-invitation", { volunteerId: "v-1" });
  assert.equal(await controller.createAccount(), true);
  const sent = store.writes.filter((entry) => entry.type === "create");
  assert.equal(sent.length, 2);
  assert.equal(sent[1].actionId, sent[0].actionId);
  assert.equal(await controller.resendAccount(), true);
  assert.notEqual(store.writes.at(-1).actionId, sent[0].actionId);
  controller.stop();
});

test("Create account asks first with the saved email, and nothing is sent before Send", async () => {
  const store = rosterStore();
  store.volunteers = [{ ...ROSTER_VOLUNTEER, email: "ada@example.org" }];
  const { controller } = await accountDrawer(store);
  // From the drawer alone, nothing is sent.
  assert.equal(await controller.createAccount(), false);
  controller.openDialog("send-invitation", { volunteerId: "v-1" });
  const asked = controller.getState();
  assert.match(dialog(asked), /<h2 id="modal-title">Send a sign-in invitation to ada@example\.org\?<\/h2>/);
  assert.equal(store.calls.includes("createAccount"), false, "asking sends nothing");
  // Cancel goes back to the drawer, still sending nothing.
  controller.closeDialog();
  assert.equal(controller.getState().dialog, "volunteer");
  assert.equal(controller.getState().dialogContext.volunteerId, "v-1");
  assert.equal(store.calls.includes("createAccount"), false);
  controller.openDialog("send-invitation", { volunteerId: "v-1" });
  assert.equal(await controller.createAccount(), true);
  assert.equal(store.calls.filter((entry) => entry === "createAccount").length, 1);
  assert.equal(controller.getState().dialog, "volunteer");
  controller.stop();
});

test("a replayed Create account says it was already sent", async () => {
  const store = rosterStore();
  const { controller } = await accountDrawer(store);
  store.accountAnswer = { status: "invited", emailSent: false, accountRevision: 1, replay: true };
  controller.openDialog("send-invitation", { volunteerId: "v-1" });
  assert.equal(await controller.createAccount(), true);
  assert.deepEqual(controller.getState().volunteerAccountNotice, {
    kind: "ok",
    text: "This invitation was already sent. If it didn't arrive, use Resend.",
  });
  controller.stop();
});

test("ALREADY_INVITED on Create account fits a volunteer", async () => {
  const store = rosterStore();
  const { controller } = await accountDrawer(store);
  store.failAccount = accountRefusal("INVALID_TRANSITION", "INVALID_TRANSITION", "ALREADY_INVITED");
  controller.openDialog("send-invitation", { volunteerId: "v-1" });
  assert.equal(await controller.createAccount(), false);
  assert.deepEqual(controller.getState().volunteerAccountNotice, {
    kind: "error",
    text: "This person is already invited or signed in.",
  });
  controller.stop();
});

test("Cancel invitation asks first, then cancels at the account revision and says so", async () => {
  const store = rosterStore();
  store.volunteers = [{ ...ROSTER_VOLUNTEER, hasSignIn: true, account: { status: "invited", revision: 2, activatedAt: null } }];
  const { controller } = await accountDrawer(store);
  // From the drawer alone, nothing is sent.
  assert.equal(await controller.cancelInvitation(), false);
  controller.openDialog("cancel-invitation", { volunteerId: "v-1" });
  assert.equal(store.calls.includes("cancelInvitation"), false, "asking sends nothing");
  // Keeping it returns to the drawer.
  controller.closeDialog();
  assert.equal(controller.getState().dialog, "volunteer");
  controller.openDialog("cancel-invitation", { volunteerId: "v-1" });
  const reads = volunteerReads(store);
  // What the re-read finds: no account, and the email editable again.
  store.volunteers = [{ ...ROSTER_VOLUNTEER, hasSignIn: false, revision: 5, account: { status: "none", revision: null } }];
  assert.equal(await controller.cancelInvitation(), true);
  assert.deepEqual(store.writes.at(-1), {
    type: "cancel",
    actionId: "action-1",
    target: { volunteerId: "v-1" },
    expectedRevision: 2,
  });
  const state = controller.getState();
  assert.deepEqual(state.volunteerAccountNotice, { kind: "ok", text: "Invitation cancelled." });
  assert.equal(state.dialog, "volunteer");
  assert.equal(volunteerReads(store), reads + 1);
  const drawer = dialog(state);
  assert.match(drawer, /Status: <strong>Not created<\/strong>/);
  assert.match(drawer, /data-action="account-create"/);
  assert.doesNotMatch(drawer, /id="volunteer-email"[^>]*readonly/, "the email can be edited again");
  controller.stop();
});

test("Cancel invitation refused INVALID_TRANSITION says it can no longer be cancelled", async () => {
  const store = rosterStore();
  store.volunteers = [{ ...ROSTER_VOLUNTEER, account: { status: "invited", revision: 2, activatedAt: null } }];
  const { controller } = await accountDrawer(store);
  controller.openDialog("cancel-invitation", { volunteerId: "v-1" });
  store.failAccount = accountRefusal("INVALID_TRANSITION", "INVALID_TRANSITION", null);
  assert.equal(await controller.cancelInvitation(), false);
  const state = controller.getState();
  assert.deepEqual(state.volunteerAccountNotice, { kind: "error", text: "This invitation can no longer be cancelled." });
  assert.equal(state.error, null);
  assert.equal(state.dialog, "volunteer");
  // IN_USE (design D15) has its own sentence.
  controller.openDialog("cancel-invitation", { volunteerId: "v-1" });
  store.failAccount = accountRefusal("INVALID_TRANSITION", "INVALID_TRANSITION", "IN_USE");
  assert.equal(await controller.cancelInvitation(), false);
  assert.deepEqual(controller.getState().volunteerAccountNotice, {
    kind: "error",
    text: "This account is already in use, so the invitation can't be cancelled.",
  });
  assert.equal(controller.getState().error, null);
  controller.stop();
});

test("Cancel invitation on a stale drawer says someone else changed this volunteer", async () => {
  const store = rosterStore();
  store.volunteers = [{ ...ROSTER_VOLUNTEER, account: { status: "invited", revision: 2, activatedAt: null } }];
  const { controller } = await accountDrawer(store);
  controller.openDialog("cancel-invitation", { volunteerId: "v-1" });
  store.failAccount = Object.assign(new Error("stale"), { code: "CONFLICT" });
  await assert.rejects(() => controller.cancelInvitation(), (error) => error.code === "CONFLICT");
  const state = controller.getState();
  assert.equal(state.error.message, VOLUNTEER_CONFLICT_MESSAGE);
  assert.equal(state.dialog, "volunteer");
  controller.stop();
});

// ---- the office screen's Invite a client panel (change add-account-invitations)

const INVITATION_ROW = { email: "ana@example.org", status: "invited", invitedAt: "2026-11-10T10:00:00Z", activatedAt: null, accountRevision: 1 };
const inviteStore = () => {
  const store = rosterStore();
  store.invitations = [];
  store.failInvite = null;
  store.inviteAnswer = { status: "invited", emailSent: true, accountRevision: 1 };
  store.listClientInvitations = async () => {
    store.calls.push("listClientInvitations");
    return store.invitations.map((entry) => ({ ...entry }));
  };
  for (const [method, type] of [
    ["inviteClient", "invite"],
    ["resendClient", "resend-client"],
    ["cancelInvitation", "cancel-client"],
  ])
    store[method] = async (request) => {
      store.calls.push(method);
      store.writes.push({ type, ...request });
      if (store.failInvite) {
        const error = store.failInvite;
        store.failInvite = null;
        throw error;
      }
      return { ...store.inviteAnswer };
    };
  return store;
};
const inviteReads = (store) => store.calls.filter((entry) => entry === "listClientInvitations").length;

test("an admin's start reads the client list", async () => {
  const store = inviteStore();
  store.invitations = [INVITATION_ROW];
  const { controller } = build({ store });
  await controller.start();
  assert.equal(inviteReads(store), 1);
  assert.deepEqual(controller.getState().invitations, [INVITATION_ROW]);
  controller.stop();
});

test("invite refused EMAIL_ON_ROSTER shows its sentence", async () => {
  const store = inviteStore();
  const { controller } = build({ store, newActionId: () => "action-1" });
  await controller.start();
  store.failInvite = accountRefusal("VALIDATION", "VALIDATION", "EMAIL_ON_ROSTER");
  assert.equal(controller.askInviteClient(" Mira@Example.org "), true);
  assert.equal(await controller.inviteClient(), false);
  // The question names the trimmed email, and that is what is sent.
  assert.equal(store.writes.at(-1).email, "Mira@Example.org");
  const state = controller.getState();
  assert.deepEqual(state.inviteNotice, { kind: "error", text: "That email belongs to a volunteer. Use another email." });
  assert.equal(state.inviteEmail, " Mira@Example.org ", "what was typed stays");
  assert.equal(state.error, null);
  assert.equal(state.busy, false);
  controller.stop();
});

test("invite success clears the field, shows the sent message and re-reads the list", async () => {
  const store = inviteStore();
  const { controller } = build({ store, newActionId: () => "action-1" });
  await controller.start();
  const reads = inviteReads(store);
  store.invitations = [INVITATION_ROW];
  controller.askInviteClient("ana@example.org");
  assert.equal(await controller.inviteClient(), true);
  assert.deepEqual(store.writes.at(-1), { type: "invite", actionId: "action-1", email: "ana@example.org" });
  const state = controller.getState();
  assert.equal(state.dialog, null, "the question closed; the panel says the result");
  assert.deepEqual(state.inviteNotice, { kind: "ok", text: "Account created and invitation sent" });
  assert.equal(state.inviteEmail, "");
  assert.equal(inviteReads(store), reads + 1);
  assert.deepEqual(state.invitations, [INVITATION_ROW]);
  controller.stop();
});

test("invite with the email not sent says to use Resend; a retry after OFFLINE keeps the action id", async () => {
  const store = inviteStore();
  let n = 0;
  const { controller } = build({ store, newActionId: () => `action-${++n}` });
  await controller.start();
  store.failInvite = Object.assign(new Error("OFFLINE"), { code: "OFFLINE" });
  controller.askInviteClient("ana@example.org");
  await assert.rejects(() => controller.inviteClient(), (error) => error.code === "OFFLINE");
  store.inviteAnswer = { status: "invited", emailSent: false, accountRevision: 1 };
  controller.askInviteClient("ana@example.org");
  assert.equal(await controller.inviteClient(), true);
  assert.deepEqual(store.writes.map((entry) => entry.actionId), ["action-1", "action-1"]);
  assert.equal(controller.getState().inviteNotice.text, "Account created; the invitation email wasn't sent. Use Resend later.");
  controller.stop();
});

test("Invite asks first with the typed, trimmed email; nothing is sent before Send", async () => {
  const store = inviteStore();
  const { controller } = build({ store, newActionId: () => "action-1" });
  await controller.start();
  assert.equal(await controller.inviteClient(), false, "no question, nothing sent");
  assert.equal(controller.askInviteClient("  ada@example.org "), true);
  const state = controller.getState();
  assert.equal(state.dialog, "send-invitation");
  assert.match(dialog(state), /<h2 id="modal-title">Send a sign-in invitation to ada@example\.org\?<\/h2>/);
  assert.equal(state.inviteEmail, "  ada@example.org ", "what was typed stays");
  assert.equal(store.calls.includes("inviteClient"), false, "asking sends nothing");
  // Cancel closes the question; nothing was sent.
  controller.closeDialog();
  assert.equal(controller.getState().dialog, null);
  assert.equal(await controller.inviteClient(), false);
  assert.equal(store.calls.includes("inviteClient"), false);
  controller.stop();
});

test("a replayed invite says it was already sent; ALREADY_INVITED fits a client", async () => {
  const store = inviteStore();
  let n = 0;
  const { controller } = build({ store, newActionId: () => `action-${++n}` });
  await controller.start();
  store.inviteAnswer = { status: "invited", emailSent: false, accountRevision: 1, replay: true };
  controller.askInviteClient("ana@example.org");
  assert.equal(await controller.inviteClient(), true);
  assert.deepEqual(controller.getState().inviteNotice, {
    kind: "ok",
    text: "This invitation was already sent. If it didn't arrive, use Resend.",
  });
  store.failInvite = accountRefusal("INVALID_TRANSITION", "INVALID_TRANSITION", "ALREADY_INVITED");
  controller.askInviteClient("ana@example.org");
  assert.equal(await controller.inviteClient(), false);
  assert.deepEqual(controller.getState().inviteNotice, { kind: "error", text: "This person is already invited or signed in." });
  controller.stop();
});

test("the office list's Cancel asks, cancels by email at the row's revision and re-reads the list", async () => {
  const store = inviteStore();
  store.invitations = [INVITATION_ROW];
  const { controller } = build({ store, newActionId: () => "action-7" });
  await controller.start();
  controller.openDialog("cancel-invitation", { email: "ana@example.org", revision: 1 });
  assert.match(dialog(controller.getState()), /Cancel this invitation\?/);
  assert.equal(store.calls.includes("cancelInvitation"), false, "asking sends nothing");
  const reads = inviteReads(store);
  store.invitations = [];
  assert.equal(await controller.cancelInvitation(), true);
  assert.deepEqual(store.writes.at(-1), {
    type: "cancel-client",
    actionId: "action-7",
    target: { email: "ana@example.org" },
    expectedRevision: 1,
  });
  const state = controller.getState();
  assert.equal(state.dialog, null);
  assert.deepEqual(state.inviteNotice, { kind: "ok", text: "Invitation cancelled." });
  assert.equal(inviteReads(store), reads + 1);
  assert.deepEqual(state.invitations, []);
  // Refused INVALID_TRANSITION: said in the panel.
  store.invitations = [INVITATION_ROW];
  controller.openDialog("cancel-invitation", { email: "ana@example.org", revision: 1 });
  store.failInvite = accountRefusal("INVALID_TRANSITION", "INVALID_TRANSITION", null);
  assert.equal(await controller.cancelInvitation(), false);
  assert.deepEqual(controller.getState().inviteNotice, { kind: "error", text: "This invitation can no longer be cancelled." });
  assert.equal(controller.getState().error, null);
  // IN_USE (design D15): its own sentence, in the panel.
  controller.openDialog("cancel-invitation", { email: "ana@example.org", revision: 1 });
  store.failInvite = accountRefusal("INVALID_TRANSITION", "INVALID_TRANSITION", "IN_USE");
  assert.equal(await controller.cancelInvitation(), false);
  assert.deepEqual(controller.getState().inviteNotice, {
    kind: "error",
    text: "This account is already in use, so the invitation can't be cancelled.",
  });
  assert.equal(controller.getState().error, null);
  controller.stop();
});

test("a client's resend too soon is said in the panel", async () => {
  const store = inviteStore();
  const { controller } = build({ store, newActionId: () => "action-1" });
  await controller.start();
  store.failInvite = accountRefusal("VALIDATION", "VALIDATION", "RESEND_TOO_SOON");
  assert.equal(await controller.resendClient("ana@example.org"), false);
  assert.deepEqual(controller.getState().inviteNotice, { kind: "error", text: TOO_SOON });
  assert.equal(controller.getState().error, null);
  controller.stop();
});

test("resend a client sends the email and says so", async () => {
  const store = inviteStore();
  const { controller } = build({ store, newActionId: () => "action-9" });
  await controller.start();
  assert.equal(await controller.resendClient("ana@example.org"), true);
  assert.deepEqual(store.writes.at(-1), { type: "resend-client", actionId: "action-9", email: "ana@example.org" });
  assert.equal(controller.getState().inviteNotice.text, "Invitation sent");
  controller.stop();
});

test("a focus refresh re-reads the client invitations", async () => {
  const store = inviteStore();
  const { controller, events } = build({ store });
  await controller.start();
  const reads = inviteReads(store);
  store.invitations = [{ ...INVITATION_ROW, status: "active" }];
  await events.emit("focus");
  assert.equal(inviteReads(store), reads + 1);
  assert.equal(controller.getState().invitations[0].status, "active");
  // A failed read never fails the refresh.
  store.listClientInvitations = async () => {
    throw new Error("down");
  };
  await events.emit("focus");
  assert.equal(controller.getState().error, null);
  controller.stop();
});

test("an empty email sends no invite and asks nothing", async () => {
  const store = inviteStore();
  const { controller } = build({ store });
  await controller.start();
  assert.equal(controller.askInviteClient("   "), false);
  assert.equal(controller.getState().dialog, null, "no question");
  assert.equal(await controller.inviteClient(), false);
  assert.equal(store.calls.includes("inviteClient"), false);
  assert.deepEqual(controller.getState().inviteNotice, { kind: "error", text: "Add an email first" });
  controller.stop();
});

// ---------------------------------------------------------------------------
// The Workload tab and the Assign/Reassign drawer (change add-volunteer-workload)
// ---------------------------------------------------------------------------

// A cleared admin's store with the Roster's calls, two volunteers and two
// cases: one waiting for a preparer, one Mira prepares.
const workloadStore = (overrides = {}) => {
  const store = rosterStore({
    people: [
      { id: "person-sam", name: "Sam Lee", capabilities: ["admin"] },
      { id: "v-1", name: "Mira Patel", capabilities: ["prepare"] },
      { id: "v-2", name: "Riley Quinn", capabilities: ["review"] },
    ],
    cases: [
      { id: "case-w1", reference: "VT-WORK-0001", stage: "preparation_ready", revision: 3, answers: {}, preparerId: null },
      { id: "case-w2", reference: "VT-WORK-0002", stage: "preparing", revision: 7, answers: {}, preparerId: "v-1" },
    ],
    ...overrides,
  });
  store.volunteers = [
    { ...ROSTER_VOLUNTEER, cleared: true },
    { ...ROSTER_VOLUNTEER, id: "v-2", name: "Riley Quinn", email: "riley@example.test", roles: ["reviewer"], cleared: true },
  ];
  return store;
};
const caseListReads = (store) => store.calls.filter((entry) => entry === "listCases").length;

test("the Workload tab opens only for a cleared, effective admin, and loads the volunteers", async () => {
  const store = workloadStore();
  const { controller } = build({ store });
  await controller.start();
  controller.navigate("office-volunteers");
  assert.equal(controller.getState().volunteerTab, "roster");
  await controller.setVolunteerTab("workload");
  const state = controller.getState();
  assert.equal(state.volunteerTab, "workload");
  assert.equal(volunteerReads(store), 1, "the Workload reads the volunteers it lists");
  assert.match(staffScreen(state), /id="workload-title"/);
  await controller.setVolunteerTab("roster");
  assert.equal(controller.getState().volunteerTab, "roster");
  controller.stop();
});

test("an uncleared ceiling admin stays on the Roster: no Workload tab and no assign drawer", async () => {
  const store = workloadStore({ clearance: { ...UNCLEARED, isAdmin: true } });
  const { controller } = build({ store });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.setVolunteerTab("workload");
  assert.equal(controller.getState().volunteerTab, "roster");
  controller.openAssign("case-w1", "preparer");
  assert.equal(controller.getState().dialog, null);
  assert.equal(store.calls.includes("listCases"), false, "no case is read");
  controller.stop();
});

test("a cleared staff member without effective admin gets no Workload and no assign drawer", async () => {
  const store = workloadStore({
    // Admin on the ceiling, but the roster gives only Preparer.
    clearance: { cleared: true, missing: [], capabilities: ["prepare"], isAdmin: true, siteCoordinatorName: null },
    people: [{ id: "person-sam", name: "Sam Lee", capabilities: ["admin", "prepare"] }],
  });
  const { controller } = build({ store });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.setVolunteerTab("workload");
  assert.equal(controller.getState().volunteerTab, "roster");
  controller.openAssign("case-w1", "preparer");
  assert.equal(controller.getState().dialog, null);
  controller.stop();
});

test("workload: hours from minutes, and re-reads on check_ins, shifts and schedule_settings changes", async () => {
  const store = workloadStore();
  store.hourRows = [{ volunteerId: "v-1", minutes: 390 }];
  const { controller } = build({ store, clock: () => Date.parse("2026-11-13T15:00:00-05:00") });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.setVolunteerTab("workload");
  assert.equal(store.hourReads, 1);
  const hours = (id) =>
    new RegExp(String.raw`data-row-id="${id}">[\s\S]*?<td data-col="hours">([^<]*)</td>`).exec(staffScreen(controller.getState()))?.[1];
  assert.equal(hours("v-1"), "6.5");
  assert.equal(hours("v-2"), "0");
  controller.setWorkloadView({ sortBy: "hours" });
  assert.deepEqual(controller.getState().workload.sort, { key: "hours", dir: "desc" });
  controller.setWorkloadView({ sortBy: "hours" });
  assert.deepEqual(controller.getState().workload.sort, { key: "hours", dir: "asc" });
  store.hourRows = [...store.hourRows, { volunteerId: "v-2", minutes: 300 }];
  const casesBefore = caseListReads(store);
  const volunteersBefore = volunteerReads(store);
  let expected = 1;
  for (const table of ["check_ins", "shifts", "schedule_settings"]) {
    await store.handlers.onChange({ table, eventType: "INSERT", id: "x-1" });
    expected += 1;
    assert.equal(store.hourReads, expected, `${table} re-reads the hours`);
  }
  assert.equal(hours("v-2"), "5");
  assert.equal(caseListReads(store), casesBefore, "no case list is re-read");
  assert.equal(volunteerReads(store), volunteersBefore, "nor the volunteers");
  await controller.setVolunteerTab("roster");
  await store.handlers.onChange({ table: "check_ins", eventType: "UPDATE", id: "x-1" });
  assert.equal(store.hourReads, expected, "on the Roster tab nothing is read for the Workload");
  controller.stop();
});

test("a refresh on the Workload tab reads the hours again, and not off the Workload tab", async () => {
  const store = workloadStore();
  const { controller } = build({ store, clock: () => Date.parse("2026-11-15T22:00:00-05:00") });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.setVolunteerTab("workload");
  assert.equal(store.hourReads, 1);
  await controller.refresh();
  assert.equal(store.hourReads, 2);
  await controller.setVolunteerTab("roster");
  await controller.refresh();
  assert.equal(store.hourReads, 2);
  controller.stop();
});

test("a navigation to the Workload reads the hours with the rows", async () => {
  const store = workloadStore();
  const { controller } = build({ store, clock: () => Date.parse("2026-11-13T15:00:00-05:00") });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.setVolunteerTab("workload");
  assert.equal(store.hourReads, 1);
  controller.navigate("staff");
  controller.navigate("office-volunteers");
  assert.equal(controller.getState().volunteerTab, "workload");
  await controller.loadVolunteers();
  assert.equal(store.hourReads, 2, "the arrival reads the hours with the rows");
  controller.stop();
});

test("a failed hours read in a change does not stop the open case from being re-read", async () => {
  const store = workloadStore();
  const { controller } = build({ store, clock: () => Date.parse("2026-11-13T15:00:00-05:00") });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.setVolunteerTab("workload");
  await controller.selectCase("case-w2");
  controller.navigate("office-volunteers");
  store.hoursThisWeek = async () => {
    throw Object.assign(new Error("offline"), { code: "OFFLINE" });
  };
  const before = store.calls.filter((entry) => entry === "getCase:case-w2").length;
  await store.handlers.onChange({ table: "shifts", eventType: "UPDATE", id: "s-1", caseId: "case-w2" });
  assert.ok(store.calls.filter((entry) => entry === "getCase:case-w2").length > before, "the open case is read after the failure");
  controller.stop();
});

test("the Workload's view: a header pressed again reverses, a new one starts at its natural order", async () => {
  const { controller } = build({ store: workloadStore() });
  await controller.start();
  assert.deepEqual(controller.getState().workload, { sort: { key: "open", dir: "desc" }, search: "", expanded: [] });
  controller.setWorkloadView({ sortBy: "open" });
  assert.deepEqual(controller.getState().workload.sort, { key: "open", dir: "asc" });
  controller.setWorkloadView({ sortBy: "name" });
  assert.deepEqual(controller.getState().workload.sort, { key: "name", dir: "asc" });
  controller.setWorkloadView({ sortBy: "name" });
  assert.deepEqual(controller.getState().workload.sort, { key: "name", dir: "desc" });
  controller.setWorkloadView({ sortBy: "stalled" });
  assert.deepEqual(controller.getState().workload.sort, { key: "stalled", dir: "desc" });
  controller.setWorkloadView({ sortBy: "bogus" });
  assert.deepEqual(controller.getState().workload.sort, { key: "stalled", dir: "desc" }, "an unknown key changes nothing");
  controller.setWorkloadView({ search: "par" });
  assert.equal(controller.getState().workload.search, "par");
  controller.setWorkloadView({ toggleRow: "unassigned" });
  controller.setWorkloadView({ toggleRow: "v-1" });
  assert.deepEqual(controller.getState().workload.expanded, ["unassigned", "v-1"]);
  controller.setWorkloadView({ toggleRow: "unassigned" });
  assert.deepEqual(controller.getState().workload.expanded, ["v-1"]);
  // getState hands out a copy.
  controller.getState().workload.expanded.push("x");
  assert.deepEqual(controller.getState().workload.expanded, ["v-1"]);
  controller.stop();
});

test("openAssign opens the drawer for a case and slot, with the revision and holder it was opened on, and its search is kept", async () => {
  const { controller } = build({ store: workloadStore() });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.setVolunteerTab("workload");
  controller.openAssign("case-w1", "preparer");
  const state = controller.getState();
  assert.equal(state.dialog, "assign");
  const opened = { caseId: "case-w1", slot: "preparer", search: "", revision: 3, holderId: null };
  assert.deepEqual(state.dialogContext, opened);
  controller.setAssignSearch("mi");
  assert.deepEqual(controller.getState().dialogContext, { ...opened, search: "mi" });
  controller.closeDialog();
  controller.openAssign("case-w2", "preparer");
  assert.deepEqual(controller.getState().dialogContext, {
    caseId: "case-w2",
    slot: "preparer",
    search: "",
    revision: 7,
    holderId: "v-1",
  });
  controller.closeDialog();
  controller.openAssign("case-w1", "owner");
  assert.equal(controller.getState().dialog, null, "an unknown slot opens nothing");
  controller.openAssign("case-gone", "preparer");
  assert.equal(controller.getState().dialog, null, "a case that isn't listed opens nothing");
  controller.stop();
});

test("assignCase sends ASSIGN_CASE with the revision and holder the drawer opened on, then closes, re-reads and says who was assigned", async () => {
  const store = workloadStore();
  const { controller } = build({ store, newActionId: () => "assign-1" });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.setVolunteerTab("workload");
  controller.openAssign("case-w1", "preparer");
  const caseReads = caseListReads(store);
  const rosterReads = volunteerReads(store);
  const done = await controller.assignCase("v-1");
  assert.deepEqual(store.writes.at(-1), {
    actionId: "assign-1",
    caseId: "case-w1",
    expectedRevision: 3,
    type: "ASSIGN_CASE",
    payload: { slot: "preparer", personId: "v-1", expectedHolderId: null },
  });
  assert.equal(done.notice, "Assigned Mira Patel as preparer.");
  const state = controller.getState();
  assert.equal(state.dialog, null);
  assert.equal(state.dialogContext, null);
  assert.equal(state.busy, false);
  assert.equal(state.error, null);
  assert.ok(caseListReads(store) > caseReads, "cases re-read");
  assert.ok(volunteerReads(store) > rosterReads, "volunteers re-read");
  assert.equal(state.savedCase, null, "no case was opened");
  assert.equal(state.screen, "office-volunteers");
  controller.stop();
});

test("assignCase as reviewer says so", async () => {
  const store = workloadStore();
  store.records.set("case-w3", { id: "case-w3", reference: "VT-WORK-0003", stage: "prepared", revision: 5, answers: {}, preparerId: "v-1", reviewerId: null });
  const { controller } = build({ store });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.setVolunteerTab("workload");
  controller.openAssign("case-w3", "reviewer");
  const done = await controller.assignCase("v-2");
  assert.equal(store.writes.at(-1).expectedRevision, 5);
  assert.deepEqual(store.writes.at(-1).payload, { slot: "reviewer", personId: "v-2", expectedHolderId: null });
  assert.equal(done.notice, "Assigned Riley Quinn as reviewer.");
  controller.stop();
});

for (const code of ["CONFLICT", "INELIGIBLE", "SELF_REVIEW"]) {
  test(`assignCase refused ${code}: the drawer stays open with the error inside it`, async () => {
    const store = workloadStore();
    const { controller } = build({ store });
    await controller.start();
    controller.navigate("office-volunteers");
    await controller.setVolunteerTab("workload");
    controller.openAssign("case-w2", "preparer");
    const caseReads = caseListReads(store);
    store.failNext = Object.assign(new Error(code), { code });
    await assert.rejects(controller.assignCase("v-1"), (error) => error.code === code);
    const state = controller.getState();
    assert.equal(state.dialog, "assign");
    assert.deepEqual(state.dialogContext, { caseId: "case-w2", slot: "preparer", search: "", revision: 7, holderId: "v-1" });
    assert.equal(state.busy, false);
    assert.equal(state.error.code, code);
    assert.ok(caseListReads(store) > caseReads, "a refusal re-reads the list");
    if (code === "CONFLICT") assert.match(state.error.message, /Someone else changed this case/);
    assert.match(dialog(state), /id="drawer-error"/);
    controller.stop();
  });
}

// The review finding on PR #195: a volunteer claims the case while the Assign
// drawer is open. The live list (and the drawer) now show the claim, but Choose
// still sends what the drawer was opened on, so the database refuses it with
// CONFLICT rather than taking the case from the volunteer. After the refusal
// the drawer is based on the case as it now shows.
test("assignCase for a case claimed while the drawer is open sends what the drawer opened on", async () => {
  const store = workloadStore();
  const { controller } = build({ store });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.setVolunteerTab("workload");
  controller.openAssign("case-w1", "preparer");
  // Mira claims the waiting case in another window.
  store.records.set("case-w1", { ...store.records.get("case-w1"), stage: "preparing", preparerId: "v-1", revision: 4 });
  await store.handlers.onChange({ table: "cases", caseId: "case-w1" });
  assert.equal(controller.getState().cases.find((record) => record.id === "case-w1").revision, 4, "the list is live");
  store.failNext = Object.assign(new Error("CONFLICT"), { code: "CONFLICT" });
  await assert.rejects(controller.assignCase("v-2"), (error) => error.code === "CONFLICT");
  assert.deepEqual(store.writes.at(-1), {
    actionId: store.writes.at(-1).actionId,
    caseId: "case-w1",
    expectedRevision: 3,
    type: "ASSIGN_CASE",
    payload: { slot: "preparer", personId: "v-2", expectedHolderId: null },
  });
  const state = controller.getState();
  assert.equal(state.dialog, "assign");
  assert.match(state.error.message, /Someone else changed this case/);
  assert.equal(state.dialogContext.revision, 4, "now based on the case as it shows");
  assert.equal(state.dialogContext.holderId, "v-1");
  assert.match(dialog(state), /Reassign the preparer/);
  controller.stop();
});

test("assignCase does nothing for anyone but a cleared admin", async () => {
  const store = workloadStore({ clearance: { ...UNCLEARED, isAdmin: true } });
  const { controller } = build({ store });
  await controller.start();
  assert.equal(await controller.assignCase("v-1"), null);
  assert.equal(store.writes.length, 0);
  controller.stop();
});

test("a Realtime case change redraws the Workload from the new case list", async () => {
  const store = workloadStore();
  const { controller, renders } = build({ store });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.setVolunteerTab("workload");
  const preparing = (html) => html.match(/data-row-id="v-1"[\s\S]*?data-col="preparing">(\d+)</)[1];
  assert.equal(preparing(staffScreen(controller.getState())), "1");
  // Mira claims the waiting case in another window.
  store.records.set("case-w1", { ...store.records.get("case-w1"), stage: "preparing", preparerId: "v-1", revision: 4 });
  const before = renders.count;
  await store.handlers.onChange({ table: "cases", caseId: "case-w1" });
  assert.ok(renders.count > before, "redrawn");
  assert.equal(preparing(staffScreen(controller.getState())), "2");
  controller.stop();
});

// A logged contact touches only contact_log, never the cases row, so the case
// list (and each case's lastContactAt) is re-read for it explicitly.
test("a Realtime contact log change re-reads the case list, so a logged contact clears Stalled", async () => {
  const daysAgo = (days) => new Date(Date.now() - days * 86_400_000).toISOString();
  const store = workloadStore();
  store.records.set("case-w2", { ...store.records.get("case-w2"), updatedAt: daysAgo(8), lastContactAt: null });
  const { controller } = build({ store });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.setVolunteerTab("workload");
  const stalled = (html) => html.match(/data-row-id="v-1"[\s\S]*?data-col="stalled">(\d+)</)[1];
  assert.equal(stalled(staffScreen(controller.getState())), "1");
  // Another window logs a contact on Mira's case.
  const contactAt = daysAgo(0);
  store.records.set("case-w2", { ...store.records.get("case-w2"), lastContactAt: contactAt });
  const reads = caseListReads(store);
  await store.handlers.onChange({ table: "contact_log", eventType: "INSERT", id: "x", caseId: "case-w2" });
  assert.equal(caseListReads(store), reads + 1, "the list is re-read once");
  const listed = controller.getState().cases.find((record) => record.id === "case-w2");
  assert.equal(listed.lastContactAt, contactAt);
  assert.equal(stalled(staffScreen(controller.getState())), "0");
  controller.stop();
});

test("a contact logged in this window re-reads the case list as well as the case", async () => {
  const store = contactStore();
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  const lists = caseListReads(store);
  const reads = readsOf(store);
  await controller.logContact("case-a", CONTACT_ENTRY);
  assert.equal(caseListReads(store), lists + 1, "the list is re-read once");
  assert.equal(readsOf(store), reads + 1, "the case is re-read once");
  controller.stop();
});

// #191: an uncleared admin who saves their own row is asked again at once.
const SELF_ROW = Object.freeze({ ...ROSTER_VOLUNTEER, id: "person-sam", name: "Sam Ortiz", email: "sam@example.test" });
const SELF_PAYLOAD = Object.freeze({
  ...VOLUNTEER_PAYLOAD,
  name: "Sam Ortiz",
  email: "sam@example.test",
  roles: ["admin"],
  certificates: ["vsc", "itqr"],
});

const selfRosterStore = (clearance) => {
  const store = rosterStore({ clearance: { ...clearance } });
  store.volunteers = [{ ...SELF_ROW }, { ...ROSTER_VOLUNTEER }];
  return store;
};

test("an uncleared admin who clears themselves on their own row leaves the setup screen without Check again", async () => {
  const store = selfRosterStore(UNCLEARED_ADMIN);
  const { controller } = build({ store });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.loadVolunteers();
  assert.equal(controller.getState().principal.clearance.cleared, false);
  controller.openDialog("volunteer", { volunteerId: "person-sam" });
  const checks = callCount(store, "getClearance");
  store.nextClearance = { ...UNCLEARED_ADMIN, cleared: true, missing: [], capabilities: ["admin"] };
  assert.equal(await controller.saveVolunteer(SELF_PAYLOAD), true);
  await new Promise((resolve) => setImmediate(resolve));
  const state = controller.getState();
  assert.equal(callCount(store, "getClearance"), checks + 1, "the save asks for the clearance once");
  assert.equal(state.principal.clearance.cleared, true);
  assert.equal(state.screen, "office-volunteers", "the Roster stays where the admin was");
  controller.stop();
});

test("an uncleared admin's own save that leaves them uncleared keeps the setup hold", async () => {
  const store = selfRosterStore(UNCLEARED_ADMIN);
  const { controller } = build({ store });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.loadVolunteers();
  controller.openDialog("volunteer", { volunteerId: "person-sam" });
  const checks = callCount(store, "getClearance");
  assert.equal(await controller.saveVolunteer({ ...SELF_PAYLOAD, roles: [], certificates: ["vsc"] }), true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(callCount(store, "getClearance"), checks + 1);
  assert.equal(controller.getState().principal.clearance.cleared, false);
  controller.stop();
});

test("saving someone else's row asks for no clearance", async () => {
  const uncleared = selfRosterStore(UNCLEARED_ADMIN);
  const { controller } = build({ store: uncleared });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.loadVolunteers();
  controller.openDialog("volunteer", { volunteerId: "v-1" });
  const checks = callCount(uncleared, "getClearance");
  assert.equal(await controller.saveVolunteer(VOLUNTEER_PAYLOAD), true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(callCount(uncleared, "getClearance"), checks, "another person's row");
  controller.stop();
});

const CLEARED_ADMIN_ONLY = Object.freeze({ ...UNCLEARED_ADMIN, cleared: true, missing: [], capabilities: ["admin"] });

const openOwnRow = async (store) => {
  const { controller } = build({ store });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.loadVolunteers();
  controller.openDialog("volunteer", { volunteerId: "person-sam" });
  return controller;
};

test("saving one's own row while cleared asks for the clearance once", async () => {
  const clearedStore = selfRosterStore({ ...CLEARED_ADMIN_ONLY });
  const controller = await openOwnRow(clearedStore);
  const checks = callCount(clearedStore, "getClearance");
  assert.equal(await controller.saveVolunteer(SELF_PAYLOAD), true);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(callCount(clearedStore, "getClearance"), checks + 1, "one's own row while cleared");
  controller.stop();
});

test("saving one's own row while cleared drops a removed role's buttons", async () => {
  const store = selfRosterStore({ ...CLEARED_ADMIN_ONLY, capabilities: ["admin", "prepare"] });
  const controller = await openOwnRow(store);
  assert.ok(controller.getState().people.find((p) => p.id === "person-sam").capabilities.includes("prepare"));
  store.nextClearance = { ...CLEARED_ADMIN_ONLY, capabilities: ["admin"] };
  assert.equal(await controller.saveVolunteer(SELF_PAYLOAD), true);
  await new Promise((resolve) => setImmediate(resolve));
  const own = controller.getState().people.find((p) => p.id === "person-sam");
  assert.equal(own.capabilities.includes("prepare"), false);
  controller.stop();
});

test("saving one's own row with no roles shows the setup screen and stays on the Roster", async () => {
  const store = selfRosterStore({ ...CLEARED_ADMIN_ONLY });
  const controller = await openOwnRow(store);
  store.nextClearance = { ...UNCLEARED_ADMIN };
  assert.equal(await controller.saveVolunteer({ ...SELF_PAYLOAD, roles: [] }), true);
  await new Promise((resolve) => setImmediate(resolve));
  const state = controller.getState();
  assert.equal(state.principal.clearance.cleared, false);
  assert.equal(state.screen, "office-volunteers");
  controller.stop();
});

test("a narrowed role is noticed on an INELIGIBLE claim, and the refusal stays", async () => {
  const store = fakeStore({
    principal: { userId: "p1", workspaceId: "w1", access: "staff", personId: "morgan" },
    people: [
      { id: "alex", name: "Alex", capabilities: ["prepare"] },
      { id: "morgan", name: "Morgan", capabilities: ["prepare", "review"] },
    ],
    cases: [
      { id: "case-a", reference: "VT-AAAA-BBBB", stage: "review_ready", revision: 4, answers: {}, preparerId: "alex", reviewerId: null, participants: ["alex"] },
    ],
  });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  const before = clearanceCalls(store);
  // Held, so the refusal's check is still pending when it is asked for.
  let release;
  store.nextClearance = () => new Promise((resolve) => (release = resolve));
  store.failNext = Object.assign(new Error("Needs review eligibility."), { code: "INELIGIBLE" });
  await assert.rejects(controller.runAction("CLAIM_REVIEW", {}));
  assert.equal(clearanceCalls(store) - before, 1, "the refusal started the check");
  const pending = controller.checkClearance();
  release({ cleared: true, missing: [], capabilities: ["prepare"], isAdmin: false, siteCoordinatorName: null });
  await pending;
  const state = controller.getState();
  assert.equal(clearanceCalls(store) - before, 1);
  assert.equal(state.error.code, "INELIGIBLE");
  const own = state.people.find((p) => p.id === "morgan");
  assert.deepEqual(own.capabilities, ["prepare"]);
  assert.equal(staffEligibility(state.savedCase, own).claimReview.allowed, false);
  controller.stop();
});

const reviewStore = () =>
  fakeStore({
    principal: { userId: "p1", workspaceId: "w1", access: "staff", personId: "morgan" },
    people: [
      { id: "alex", name: "Alex", capabilities: ["prepare"] },
      { id: "morgan", name: "Morgan", capabilities: ["prepare", "review"] },
    ],
    cases: [
      { id: "case-a", reference: "VT-AAAA-BBBB", stage: "review_ready", revision: 4, answers: {}, preparerId: "alex", reviewerId: null, participants: ["alex"] },
    ],
  });

test("a FORBIDDEN action refusal alone starts a clearance check in a cleared window", async () => {
  const store = reviewStore();
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  const before = clearanceCalls(store);
  store.failNext = Object.assign(new Error("Not allowed."), { code: "FORBIDDEN" });
  await assert.rejects(controller.runAction("CLAIM_REVIEW", {}));
  assert.equal(clearanceCalls(store) - before, 1, "the refusal started the check");
  assert.equal(controller.getState().error.code, "FORBIDDEN");
  controller.stop();
});

test("an isAdmin-only flip is a change: it redraws and stores the new isAdmin", async () => {
  const store = reviewStore();
  const { controller, renders } = build({ store });
  await controller.start();
  store.nextClearance = { cleared: true, missing: [], capabilities: ["prepare", "review"], isAdmin: true, siteCoordinatorName: null };
  await controller.checkClearance();
  assert.equal(controller.getState().principal.clearance.isAdmin, true);
  const drawn = renders.count;
  store.nextClearance = { cleared: true, missing: [], capabilities: ["prepare", "review"], isAdmin: false, siteCoordinatorName: null };
  await controller.checkClearance();
  assert.ok(renders.count > drawn, "redrawn");
  assert.equal(controller.getState().principal.clearance.isAdmin, false);
  controller.stop();
});

test("a clearance answer without capabilities is a failed check: the window stays cleared with its work", async () => {
  const store = reviewStore();
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  store.nextClearance = { cleared: true, missing: [], isAdmin: false };
  await controller.checkClearance();
  const state = controller.getState();
  assert.equal(state.principal.clearance.cleared, true);
  assert.ok(Array.isArray(state.principal.clearance.capabilities));
  assert.equal(state.savedCase?.id, "case-a");
  assert.equal(state.error.code, "SERVER_ERROR");
  controller.stop();
});

test("assigning someone uncleared re-reads once and changes nothing", async () => {
  const store = workloadStore();
  const { controller } = build({ store });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.setVolunteerTab("workload");
  controller.openAssign("case-w2", "preparer");
  const before = clearanceCalls(store);
  const ownBefore = controller.getState().people.find((p) => p.id === "person-sam").capabilities;
  // Held, so the refusal's check is still pending when it is asked for. The
  // answer is unchanged.
  let release;
  const unchanged = store.nextClearance;
  store.nextClearance = () => new Promise((resolve) => (release = resolve));
  store.failNext = Object.assign(new Error("INELIGIBLE"), { code: "INELIGIBLE" });
  await assert.rejects(controller.assignCase("v-1"), (error) => error.code === "INELIGIBLE");
  assert.equal(clearanceCalls(store) - before, 1, "the refusal started the check");
  const pending = controller.checkClearance();
  release(unchanged ?? { cleared: true, missing: [], capabilities: ["admin"], isAdmin: true, siteCoordinatorName: null });
  await pending;
  const state = controller.getState();
  assert.equal(clearanceCalls(store) - before, 1);
  assert.equal(state.error.code, "INELIGIBLE");
  assert.deepEqual(state.people.find((p) => p.id === "person-sam").capabilities, ownBefore);
  controller.stop();
});

test("a FORBIDDEN in an uncleared window starts no extra check", async () => {
  const store = selfRosterStore(UNCLEARED_ADMIN);
  const controller = await openOwnRow(store);
  const before = callCount(store, "getClearance");
  store.failSave = Object.assign(new Error("no"), { code: "FORBIDDEN" });
  await controller.saveVolunteer(SELF_PAYLOAD).catch(() => {});
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(callCount(store, "getClearance"), before);
  controller.stop();
});

test("a FORBIDDEN answer to the clearance read itself in a cleared window starts no second check", async () => {
  const store = staffStore({ clearance: { ...RILEY_CLEARED, capabilities: ["prepare"] } });
  const { controller } = build({ store });
  await controller.start();
  const before = clearanceCalls(store);
  store.nextClearance = Object.assign(new Error("no"), { code: "FORBIDDEN" });
  await controller.checkClearance();
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(clearanceCalls(store) - before, 1);
  assert.equal(controller.getState().error.code, "FORBIDDEN");
  controller.stop();
});

test("an own-row save returns before the clearance answers, so the drawer can close at once", async () => {
  const store = selfRosterStore(UNCLEARED_ADMIN);
  const { controller } = build({ store });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.loadVolunteers();
  controller.openDialog("volunteer", { volunteerId: "person-sam" });
  let release;
  store.nextClearance = () => new Promise((resolve) => (release = resolve));
  assert.equal(await controller.saveVolunteer(SELF_PAYLOAD), true, "the save answers without waiting");
  assert.equal(controller.getState().principal.clearance.cleared, false, "the check is still out");
  release({ ...UNCLEARED_ADMIN, cleared: true, missing: [], capabilities: ["admin"] });
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(controller.getState().principal.clearance.cleared, true);
  controller.stop();
});

test("a check already out when the own-row save lands is followed by one more", async () => {
  const store = selfRosterStore(UNCLEARED_ADMIN);
  const { controller } = build({ store });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.loadVolunteers();
  controller.openDialog("volunteer", { volunteerId: "person-sam" });
  // A focus sent a check before the save: it will answer with the old state.
  let release;
  store.nextClearance = () => new Promise((resolve) => (release = resolve));
  const early = controller.checkClearance();
  const checks = callCount(store, "getClearance");
  assert.equal(await controller.saveVolunteer(SELF_PAYLOAD), true);
  store.nextClearance = { ...UNCLEARED_ADMIN, cleared: true, missing: [], capabilities: ["admin"] };
  release({ ...UNCLEARED_ADMIN });
  await early;
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(callCount(store, "getClearance"), checks + 1, "one more check after the early one");
  assert.equal(controller.getState().principal.clearance.cleared, true);
  controller.stop();
});

test("an early check that already finds them cleared is still followed by one more", async () => {
  const store = selfRosterStore(UNCLEARED_ADMIN);
  const { controller } = build({ store });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.loadVolunteers();
  controller.openDialog("volunteer", { volunteerId: "person-sam" });
  let release;
  store.nextClearance = () => new Promise((resolve) => (release = resolve));
  const early = controller.checkClearance();
  const checks = callCount(store, "getClearance");
  assert.equal(await controller.saveVolunteer(SELF_PAYLOAD), true);
  release({ ...UNCLEARED_ADMIN, cleared: true, missing: [], capabilities: ["admin"] });
  await early;
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(callCount(store, "getClearance"), checks + 1, "one more, cleared or not (#190)");
  assert.equal(controller.getState().principal.clearance.cleared, true);
  controller.stop();
});

// ---------------------------------------------------------------------------
// Case labels: the menu state and its writes (change add-case-labels).
// ---------------------------------------------------------------------------
const labelStore = () => {
  const store = contactStore();
  store.labels = [{ id: "label-a", name: "Waiting", color: "sky", revision: 2 }];
  return store;
};

test("toggling a label sends one write, and an offline retry reuses its action id", async () => {
  const store = labelStore();
  let n = 0;
  const { controller } = build({ store, newActionId: () => `action-${++n}` });
  await controller.start();
  assert.equal(controller.getState().labels.length, 1);
  controller.openLabelMenu("case-a");
  store.failNext = Object.assign(new Error("offline"), { code: "OFFLINE" });
  await assert.rejects(controller.toggleCaseLabel("case-a", "label-a", true));
  await controller.toggleCaseLabel("case-a", "label-a", true);
  const sent = store.writes.filter((entry) => "on" in entry);
  assert.equal(sent.length, 2);
  assert.equal(sent[0].actionId, sent[1].actionId);
  assert.deepEqual(sent[1], { actionId: sent[0].actionId, caseId: "case-a", labelId: "label-a", on: true });
  await controller.toggleCaseLabel("case-a", "label-a", false);
  assert.notEqual(store.writes.at(-1).actionId, sent[0].actionId);
  assert.equal(controller.getState().labelMenu.caseId, "case-a");
  controller.stop();
});

test("a taken name is said in the form and nothing is sent", async () => {
  const store = labelStore();
  const { controller } = build({ store });
  await controller.start();
  controller.openLabelMenu("case-a");
  controller.startLabelEdit(null, "waiting ");
  await controller.saveLabelEdit({ name: " WAITING ", color: "amber" });
  assert.equal(controller.getState().labelMenu.editing.error, "A label with this name already exists");
  assert.equal(store.calls.includes("saveLabel"), false);
  controller.stop();
});

test("a conflicting label save re-reads the labels and keeps the form open", async () => {
  const store = labelStore();
  const { controller } = build({ store });
  await controller.start();
  controller.openLabelMenu("case-a");
  controller.startLabelEdit("label-a", "Waiting");
  store.labels = [{ id: "label-a", name: "Waiting", color: "pink", revision: 7 }];
  store.failNext = Object.assign(new Error("stale"), { code: "CONFLICT" });
  await assert.rejects(controller.saveLabelEdit({ name: "Waiting 2", color: "amber" }));
  const state = controller.getState();
  assert.equal(state.labels[0].revision, 7);
  assert.equal(state.labelMenu.editing.labelId, "label-a");
  assert.equal(store.writes.at(-1).expectedRevision, 2);
  await controller.saveLabelEdit({ name: "Waiting 2", color: "amber" });
  assert.equal(store.writes.at(-1).expectedRevision, 7);
  assert.equal(controller.getState().labelMenu.editing, null);
  controller.stop();
});

// Review of #206: the form must send the revision it opened on, not the one a
// live refresh brought in, or another admin's rename is lost without a word.
test("a label renamed elsewhere while the form is open: a color-only save gets CONFLICT", async () => {
  const store = labelStore();
  const { controller } = build({ store });
  await controller.start();
  controller.openLabelMenu("case-a");
  controller.startLabelEdit("label-a", "Waiting");
  // Another admin renames it; the realtime event re-reads the labels.
  store.labels = [{ id: "label-a", name: "Waiting on client", color: "sky", revision: 3 }];
  await store.handlers.onChange({ table: "case_labels", eventType: "UPDATE", id: "label-a" });
  assert.equal(controller.getState().labels[0].revision, 3);
  assert.equal(controller.getState().labelMenu.editing.name, "Waiting", "the form still shows what it opened on");
  await assert.rejects(controller.saveLabelEdit({ name: "Waiting", color: "pink" }), { code: "CONFLICT" });
  assert.equal(store.writes.at(-1).expectedRevision, 2);
  assert.deepEqual(store.labels, [{ id: "label-a", name: "Waiting on client", color: "sky", revision: 3 }]);
  const editing = controller.getState().labelMenu.editing;
  assert.equal(editing.error, "This label was changed elsewhere. Check it and save again");
  assert.equal(editing.revision, 3, "the form takes the fresh revision");
  // Saving again, having seen the message, is judged against revision 3.
  await controller.saveLabelEdit({ name: "Waiting on client", color: "pink" });
  assert.equal(store.writes.at(-1).expectedRevision, 3);
  assert.deepEqual(store.labels, [{ id: "label-a", name: "Waiting on client", color: "pink", revision: 4 }]);
  assert.equal(controller.getState().labelMenu.editing, null);
  controller.stop();
});

test("a create whose reply was lost: Save after reconnecting sends it again and puts the label on the case", async () => {
  const store = labelStore();
  let n = 0;
  const { controller } = build({ store, newActionId: () => `a-${++n}` });
  await controller.start();
  controller.openLabelMenu("case-a");
  controller.startLabelEdit(null, "Docs back");
  store.loseNextLabelReply = true;
  await assert.rejects(controller.saveLabelEdit({ name: "Docs back", color: "green" }), { code: "OFFLINE" });
  // Reconnected: the list is re-read and already holds the new label.
  await controller.refresh();
  assert.ok(controller.getState().labels.some((label) => label.name === "Docs back"));
  assert.equal(await controller.saveLabelEdit({ name: "Docs back", color: "green" }), true);
  const saves = store.writes.filter((entry) => "label" in entry);
  assert.equal(saves.length, 2);
  assert.equal(saves[1].actionId, saves[0].actionId, "the same request, answered by its receipt");
  assert.equal(store.labels.filter((label) => label.name === "Docs back").length, 1);
  assert.deepEqual(store.writes.at(-1), { actionId: store.writes.at(-1).actionId, caseId: "case-a", labelId: "label-2", on: true });
  assert.equal(controller.getState().labelMenu.editing, null);
  controller.stop();
});

test("creating from the menu creates the label, then puts it on the case", async () => {
  const store = labelStore();
  const { controller } = build({ store, newActionId: (() => { let n = 0; return () => `a-${++n}`; })() });
  await controller.start();
  controller.openLabelMenu("case-a");
  controller.startLabelEdit(null, "Docs back");
  await controller.saveLabelEdit({ name: "Docs back", color: "green" });
  const [create, attach] = store.writes.slice(-2);
  assert.deepEqual(create.label, { name: "Docs back", color: "green" });
  assert.equal(create.labelId, null);
  assert.deepEqual(attach, { actionId: attach.actionId, caseId: "case-a", labelId: "label-2", on: true });
  assert.notEqual(create.actionId, attach.actionId);
  assert.equal(controller.getState().labels.length, 2);
  assert.equal(controller.getState().labelMenu.editing, null);
  controller.stop();
});

for (const change of [
  { table: "case_label_links", eventType: "INSERT", id: "x", caseId: "case-a" },
  { table: "case_labels", eventType: "UPDATE", id: "label-a" },
]) {
  test(`a ${change.table} change re-reads the lists and the open case, and keeps the menu`, async () => {
    const store = labelStore();
    const { controller } = build({ store });
    await controller.start();
    await controller.selectCase("case-a");
    controller.openLabelMenu("case-a");
    store.labels = [{ id: "label-a", name: "Renamed", color: "sky", revision: 3 }];
    const lists = caseListReads(store);
    const reads = readsOf(store);
    await store.handlers.onChange(change);
    assert.equal(caseListReads(store), lists + 1, "the list is re-read");
    assert.equal(readsOf(store), reads + 1, "the open case is re-read");
    assert.equal(controller.getState().labels[0].name, "Renamed");
    assert.equal(controller.getState().labelMenu.caseId, "case-a");
    controller.stop();
  });
}

test("a live refresh keeps the label menu, and closing clears it", async () => {
  const store = labelStore();
  const { controller } = build({ store });
  await controller.start();
  controller.openLabelMenu("case-a");
  controller.setLabelSearch("wa");
  store.labels = [...store.labels, { id: "label-b", name: "Zed", color: "slate", revision: 1 }];
  await controller.refresh();
  const state = controller.getState();
  assert.equal(state.labels.length, 2);
  assert.deepEqual({ caseId: state.labelMenu.caseId, search: state.labelMenu.search }, { caseId: "case-a", search: "wa" });
  controller.closeLabelMenu();
  assert.equal(controller.getState().labelMenu, null);
  controller.stop();
});

test("typed label form values stay in state and survive a list refresh", async () => {
  const store = labelStore();
  const { controller } = build({ store });
  await controller.start();
  controller.openLabelMenu("case-a");
  controller.startLabelEdit(null, "");
  controller.setLabelDraft({ name: "Docs ba" });
  controller.setLabelDraft({ color: "violet" });
  const typed = controller.getState().labelMenu.editing;
  assert.deepEqual({ name: typed.name, color: typed.color }, { name: "Docs ba", color: "violet" });
  await controller.refresh();
  const editing = controller.getState().labelMenu.editing;
  assert.deepEqual({ name: editing.name, color: editing.color }, { name: "Docs ba", color: "violet" });
  controller.stop();
});

test("the label menu closes when the screen or the selected case changes", async () => {
  const store = labelStore();
  const { controller } = build({ store });
  await controller.start();
  controller.openLabelMenu("case-a");
  controller.navigate("office-board");
  assert.equal(controller.getState().labelMenu, null);
  controller.openLabelMenu("case-a");
  await controller.selectCase("case-a");
  assert.equal(controller.getState().labelMenu, null);
  controller.stop();
});

test("a cleared window re-reads its clearance on focus, and shows an added role", async () => {
  const store = staffStore({ clearance: { ...RILEY_CLEARED, capabilities: ["prepare"], isAdmin: true } });
  const { controller, events } = build({ store });
  await controller.start();
  const before = clearanceCalls(store);
  store.nextClearance = { ...RILEY_CLEARED, capabilities: ["prepare", "review"] };
  await events.emit("focus");
  assert.equal(clearanceCalls(store) - before, 1);
  const own = controller.getState().people.find((p) => p.id === "person-riley");
  assert.deepEqual(own.capabilities, ["prepare", "review"]);
  controller.stop();
});

test("a tab that becomes visible re-reads the clearance; one that is hidden does not", async () => {
  const store = staffStore();
  const { controller, documents } = build({ store });
  await controller.start();
  const before = clearanceCalls(store);
  documents.visibilityState = "hidden";
  await documents.emit("visibilitychange");
  assert.equal(clearanceCalls(store) - before, 0);
  documents.visibilityState = "visible";
  await documents.emit("visibilitychange");
  assert.equal(clearanceCalls(store) - before, 1);
  controller.stop();
  assert.equal(documents.count("visibilitychange"), 0);
});

test("every role removed: focus shows the setup screen and reads no case list", async () => {
  const store = staffStore({ cases: [{ ...SETUP_CASE }] });
  const { controller, events } = build({ store });
  await controller.start();
  const lists = store.calls.filter((c) => c === "listCases").length;
  store.nextClearance = { ...UNCLEARED };
  await events.emit("focus");
  assert.equal(controller.getState().principal.clearance.cleared, false);
  assert.match(staffScreen(controller.getState()), /Finish your setup for this season/);
  assert.equal(store.calls.filter((c) => c === "listCases").length, lists);
  controller.stop();
});

test("the refresh after a successful action reads no clearance", async () => {
  const store = staffStore({
    assistance: [{ id: "item-1", title: "Help with the forms", status: "open", revision: 1, assigneeId: null }],
  });
  const { controller } = build({ store });
  await controller.start();
  const before = clearanceCalls(store);
  await controller.runAssistanceAction("CLAIM", "item-1");
  assert.equal(clearanceCalls(store) - before, 0);
  controller.stop();
});

test("a wake check that fails keeps the work and still re-reads the lists", async () => {
  const store = staffStore({ cases: [{ ...SETUP_CASE }] });
  const { controller, events } = build({ store });
  await controller.start();
  const lists = store.calls.filter((c) => c === "listCases").length;
  store.nextClearance = Object.assign(new Error("offline"), { code: "OFFLINE" });
  await events.emit("focus");
  const state = controller.getState();
  assert.equal(state.principal.clearance.cleared, true);
  assert.equal(state.cases.length, 1);
  assert.ok(store.calls.filter((c) => c === "listCases").length > lists);
  controller.stop();
});

// A deactivated account (Deactivate, or Start next season; add-start-next-season
// R10): a deactivated member gets no realtime, so its window learns on a wake.
// The clearance re-read is refused FORBIDDEN; the principal is read once more,
// and with no active staff membership the window becomes the no-access
// window the first load shows, with nothing of the work left.
test("a wake check refused because the membership is gone shows no-access and drops the work", async () => {
  const store = staffStore({ cases: [{ ...SETUP_CASE }] });
  const { controller, events } = build({ store });
  await controller.start();
  assert.equal(store.subscriptions, 1);
  const refused = () => Object.assign(new Error("no access"), { code: "FORBIDDEN" });
  store.nextClearance = refused();
  store.getPrincipal = async () => {
    store.calls.push("getPrincipal");
    throw refused();
  };
  const from = store.calls.length;
  const released = store.handlers;
  await events.emit("focus");
  // The released channel then reports itself closed, as removeChannel does:
  // it is not a lost connection, so no offline notice joins the screen.
  released.onConnection("offline");
  const state = controller.getState();
  assert.notEqual(state.connection, "offline", "the released channel's close reads as a lost connection");
  assert.equal(state.screen, "no-access");
  assert.equal(state.principal, null);
  assert.ok(showsNoAccess(state), "the no-access screen is drawn");
  assert.equal(state.retryable, false, "a retryable banner is shown");
  assert.equal(store.released, 1, "realtime is still subscribed");
  assert.deepEqual(state.cases, []);
  assert.deepEqual(state.people, []);
  assert.deepEqual(state.assistance, []);
  assert.equal(state.workspace, null);
  assert.equal(state.selectedCaseId, null);
  // Once: the service state, the clearance read, the principal read, and
  // nothing after them.
  assert.deepEqual(store.calls.slice(from), ["getServiceState", "getClearance", "getPrincipal"]);
  // Later wakes ask only for the principal, as the first load's window does.
  const after = store.calls.length;
  await events.emit("focus");
  assert.ok(
    store.calls.slice(after).every((call) => call === "getServiceState" || call === "getPrincipal"),
    store.calls.slice(after).join(),
  );
  assert.equal(controller.getState().screen, "no-access");
  controller.stop();
});

test("a wake check refused FORBIDDEN for a member still active keeps the window and its work", async () => {
  const store = staffStore({ cases: [{ ...SETUP_CASE }] });
  const { controller, events } = build({ store });
  await controller.start();
  store.nextClearance = Object.assign(new Error("no access"), { code: "FORBIDDEN" });
  const from = store.calls.length;
  await events.emit("focus");
  const state = controller.getState();
  assert.equal(store.calls.slice(from).filter((call) => call === "getPrincipal").length, 1, "the principal is read once");
  assert.ok(state.principal, "the principal was dropped");
  assert.notEqual(state.screen, "no-access");
  assert.equal(state.cases.length, 1);
  assert.equal(store.released, 0);
  assert.equal(state.error?.code, "FORBIDDEN");
  assert.equal(state.retryable, true, "the refusal keeps its Try again");
  controller.stop();
});

test("signing out while a wake check is out applies nothing to the next window state", async () => {
  const store = staffStore();
  const { controller, events } = build({ store });
  await controller.start();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  store.nextClearance = () => gate;
  const wake = events.emit("focus");
  await controller.signOut();
  const lists = store.calls.filter((c) => c === "listCases").length;
  release({ ...UNCLEARED });
  await wake;
  assert.equal(controller.getState().principal, null);
  assert.equal(store.calls.filter((c) => c === "listCases").length, lists, "no list read after the release");
  assert.equal(controller.getState().error, null);
  controller.stop();
});

const callsOf = (store, name) => store.calls.filter((entry) => entry === name).length;
const WAKE_LISTS = ["listCases", "listLabels", "listAssistance", "getUpdates", "getCase:case-a"];

test("focus and visibilitychange together run one wake refresh", async () => {
  const store = staffStore({
    cases: [{ ...SETUP_CASE }],
    assistance: [{ id: "item-1", title: "Help with the forms", status: "open", revision: 1, assigneeId: null }],
  });
  const { controller, events, documents } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  // What one plain focus reads, so nothing is hard-coded.
  let mark = Object.fromEntries(WAKE_LISTS.map((name) => [name, callsOf(store, name)]));
  const clearance = clearanceCalls(store);
  await events.emit("focus");
  const one = Object.fromEntries(WAKE_LISTS.map((name) => [name, callsOf(store, name) - mark[name]]));
  assert.equal(clearanceCalls(store) - clearance, 1);
  assert.ok(one.listCases >= 1 && one.listAssistance >= 1 && one["getCase:case-a"] >= 1, "the plain focus reads the lists");
  mark = Object.fromEntries(WAKE_LISTS.map((name) => [name, callsOf(store, name)]));
  const before = clearanceCalls(store);
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  store.nextClearance = () => gate;
  const focus = events.emit("focus");
  const visible = documents.emit("visibilitychange");
  await tick();
  release({ ...RILEY_CLEARED });
  await Promise.all([focus, visible]);
  await tick();
  assert.equal(clearanceCalls(store) - before, 1);
  for (const name of WAKE_LISTS) assert.equal(callsOf(store, name) - mark[name], one[name], name);
  controller.stop();
});

test("a wake after the first has finished runs again", async () => {
  const store = staffStore();
  const { controller, events } = build({ store });
  await controller.start();
  const before = clearanceCalls(store);
  await events.emit("focus");
  await events.emit("focus");
  assert.equal(clearanceCalls(store) - before, 2);
  controller.stop();
});

test("signing out forgets a pending wake refresh, so the next user's wake runs", async () => {
  const store = staffStore();
  const auth = { ...idleAuth(), verifyCode: async () => {} };
  const { controller, events } = build({ store, auth });
  await controller.start();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  store.nextClearance = () => gate;
  const first = events.emit("focus");
  await tick();
  await controller.signOut();
  store.getPrincipal = async () => ({
    ...STAFF_PRINCIPAL,
    userId: "user-quinn",
    personId: "person-quinn",
    personName: "Quinn Harper",
    clearance: { ...RILEY_CLEARED },
  });
  await controller.verifyCode("123456");
  assert.equal(controller.getState().principal.userId, "user-quinn");
  store.nextClearance = { ...RILEY_CLEARED };
  const before = clearanceCalls(store);
  await events.emit("focus");
  assert.equal(clearanceCalls(store) - before, 1, "the new user's wake ran its own refresh");
  release({ ...UNCLEARED });
  await first;
  assert.equal(controller.getState().principal.userId, "user-quinn");
  assert.equal(controller.getState().principal.clearance.cleared, true);
  controller.stop();
});

test("a refusal while a check is out asks again after it", async () => {
  const store = reviewStore();
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  const before = clearanceCalls(store);
  let release;
  store.nextClearance = () => new Promise((resolve) => (release = resolve));
  const early = controller.checkClearance();
  await tick();
  store.failNext = Object.assign(new Error("Needs review eligibility."), { code: "INELIGIBLE" });
  await assert.rejects(controller.runAction("CLAIM_REVIEW", {}));
  assert.equal(clearanceCalls(store) - before, 1, "no second request while the first is out");
  store.nextClearance = { cleared: true, missing: [], capabilities: ["prepare"], isAdmin: false, siteCoordinatorName: null };
  release({ cleared: true, missing: [], capabilities: ["prepare", "review"], isAdmin: false, siteCoordinatorName: null });
  await early;
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(clearanceCalls(store) - before, 2, "one more after the first answered");
  const own = controller.getState().people.find((p) => p.id === "morgan");
  assert.deepEqual(own.capabilities, ["prepare"]);
  controller.stop();
});

test("two refusals while a check is out make one follow-up check", async () => {
  const store = reviewStore();
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  const before = clearanceCalls(store);
  let release;
  store.nextClearance = () => new Promise((resolve) => (release = resolve));
  const early = controller.checkClearance();
  await tick();
  for (let i = 0; i < 2; i += 1) {
    store.failNext = Object.assign(new Error("Needs review eligibility."), { code: "INELIGIBLE" });
    await assert.rejects(controller.runAction("CLAIM_REVIEW", {}));
  }
  store.nextClearance = { cleared: true, missing: [], capabilities: ["prepare"], isAdmin: false, siteCoordinatorName: null };
  release({ cleared: true, missing: [], capabilities: ["prepare", "review"], isAdmin: false, siteCoordinatorName: null });
  await early;
  await new Promise((resolve) => setImmediate(resolve));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(clearanceCalls(store) - before, 2);
  controller.stop();
});

test("an added Preparer role and an assignment show the preparation form after focus", async () => {
  const other = { ...SETUP_CASE, reviews: [], preparerId: "person-sam", participants: ["person-sam"] };
  const store = staffStore({
    cases: [other],
    clearance: { ...RILEY_CLEARED, capabilities: ["receive_documents", "assist"], isAdmin: false },
  });
  const { controller, events } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  assert.doesNotMatch(staffScreen(controller.getState()), /Record that preparation is complete in TaxSlayer/);
  store.records.set("case-a", { ...other, preparerId: "person-riley", participants: ["person-riley"], revision: 2 });
  store.nextClearance = { ...RILEY_CLEARED, capabilities: ["receive_documents", "assist", "prepare"], isAdmin: false };
  await events.emit("focus");
  // Now on both sides: Office by default, so the preparation form is on the Cases side.
  assert.doesNotMatch(staffScreen(controller.getState()), /Record that preparation is complete in TaxSlayer/);
  assert.equal(controller.getState().screen, "staff-case", "the office case page stays");
  const office = staffScreen(controller.getState());
  assert.match(office, /role="group" aria-label="Workspace"/);
  assert.match(office, /You&#39;re preparing this case — switch to Cases/);
  await controller.setWorkspaceSide("cases");
  assert.match(staffScreen(controller.getState()), /Record that preparation is complete in TaxSlayer/);
  controller.stop();
});

test("an ADMIN_ROLE refusal says only site coordinators change the Admin role, in the form", async () => {
  const store = rosterStore();
  const { controller } = build({ store });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.loadVolunteers();
  controller.openDialog("volunteer", { volunteerId: "v-1" });
  store.failSave = Object.assign(new Error("Not allowed."), {
    code: "FORBIDDEN",
    cause: { code: "VT001", message: "ADMIN_ROLE" },
  });
  const reads = volunteerReads(store);
  assert.equal(await controller.saveVolunteer(VOLUNTEER_PAYLOAD), false);
  const state = controller.getState();
  assert.equal(state.volunteerFormError, "Only site coordinators change the Admin role.");
  assert.equal(state.error, null);
  assert.equal(state.busy, false);
  assert.equal(state.dialog, "volunteer");
  assert.equal(volunteerReads(store), reads + 1);
  controller.stop();
});

test("LAST_SITE_COORDINATOR on deactivate says one must remain, in the drawer", async () => {
  const store = rosterStore();
  store.volunteers = [{ ...ROSTER_VOLUNTEER, account: { status: "active", revision: 3 } }];
  const { controller } = await accountDrawer(store);
  controller.openDialog("deactivate-account", { volunteerId: "v-1" });
  store.failAccount = accountRefusal("INVALID_TRANSITION", "LAST_SITE_COORDINATOR", null);
  assert.equal(await controller.deactivateAccount(), false);
  const state = controller.getState();
  assert.deepEqual(state.volunteerAccountNotice, {
    kind: "error",
    text: "At least one site coordinator must remain. Make someone else a site coordinator first.",
  });
  assert.equal(state.dialog, "volunteer", "back in the drawer, which says it");
  assert.equal(state.error, null);
  controller.stop();
});

// Review fix: deactivating a site coordinator needs a site coordinator. The
// drawer offers no Deactivate to anyone else; a refusal that still arrives
// (for example from a window drawn before a change) says why, in the drawer.
test("FORBIDDEN on deactivating a site coordinator says only site coordinators can", async () => {
  const store = rosterStore();
  store.volunteers = [{ ...ROSTER_VOLUNTEER, account: { status: "active", revision: 3 }, isSiteCoordinator: true }];
  const { controller } = await accountDrawer(store);
  controller.openDialog("deactivate-account", { volunteerId: "v-1" });
  store.failAccount = accountRefusal("FORBIDDEN", "FORBIDDEN", null);
  assert.equal(await controller.deactivateAccount(), false);
  const state = controller.getState();
  assert.deepEqual(state.volunteerAccountNotice, {
    kind: "error",
    text: "Only site coordinators deactivate a site coordinator's account.",
  });
  assert.equal(state.dialog, "volunteer", "back in the drawer, which says it");
  assert.equal(state.error, null);
  controller.stop();
});

// ---------------------------------------------------------------------------
// Season settings (change add-season-settings, Task 10)
// ---------------------------------------------------------------------------

const SC_CLEARED = Object.freeze({
  cleared: true,
  missing: [],
  capabilities: ["admin"],
  isAdmin: true,
  isSiteCoordinator: true,
  siteCoordinatorName: null,
});
const SC_UNCLEARED = Object.freeze({
  cleared: false,
  missing: [{ kind: "form13615" }],
  capabilities: [],
  isAdmin: true,
  isSiteCoordinator: true,
  siteCoordinatorName: "Sam",
});
const PREPARER_CLEARED = Object.freeze({
  cleared: true,
  missing: [],
  capabilities: ["prepare"],
  isAdmin: false,
  isSiteCoordinator: false,
  siteCoordinatorName: null,
});
const settingsAnswer = () => ({
  season: 2027,
  certificateUploadUrl: "https://example.org/certificates",
  clientDocumentsUrl: null,
  revision: 3,
  siteNumber: { set: false, updatedAt: null },
  canEdit: true,
  siteCoordinators: [
    { volunteerId: "person-sam", name: "Sam", email: "sam@example.org", since: "2026-11-02T15:00:00Z", onRoster: true, accountRevision: 4 },
    { volunteerId: "person-dana", name: "Dana Wu", email: "dana@example.org", since: "2026-11-03T15:00:00Z", onRoster: false, accountRevision: 2 },
  ],
  candidates: [{ volunteerId: "person-ana", name: "Ana Ortiz", accountRevision: 1 }],
  history: [],
});
// An admin staff store with the four Season settings calls. `failNextSettings`
// makes the next write reject.
const settingsStore = (overrides = {}) => {
  const store = adminStaffStore({ clearance: { ...SC_CLEARED }, ...overrides });
  store.settings = settingsAnswer();
  store.failNextSettings = null;
  const fail = () => {
    const error = store.failNextSettings;
    store.failNextSettings = null;
    if (error) throw error;
  };
  store.getSeasonSettings = async () => {
    store.calls.push("getSeasonSettings");
    return structuredClone(store.settings);
  };
  store.saveSeasonSettings = async (request) => {
    store.calls.push("saveSeasonSettings");
    store.writes.push({ type: "saveSeasonSettings", ...request });
    fail();
    store.settings = { ...store.settings, ...request.settings, revision: store.settings.revision + 1 };
    return { ...store.settings };
  };
  store.setSiteNumber = async (request) => {
    store.calls.push("setSiteNumber");
    store.writes.push({ type: "setSiteNumber", ...request });
    fail();
    store.settings.siteNumber = { set: true, updatedAt: "2026-11-19T15:00:00Z" };
    return { set: true, updatedAt: "2026-11-19T15:00:00Z" };
  };
  store.setSiteCoordinator = async (request) => {
    store.calls.push("setSiteCoordinator");
    store.writes.push({ type: "setSiteCoordinator", ...request });
    fail();
    return { actionId: request.actionId, volunteerId: request.volunteerId, isSiteCoordinator: request.granted, accountRevision: request.expectedRevision + 1 };
  };
  return store;
};
const settingsReads = (store) => store.calls.filter((entry) => entry === "getSeasonSettings").length;
const settingsRefusal = (code, message, details) =>
  Object.assign(new Error(code), { code, cause: { message: message ?? code, details: details ?? null } });

async function onSettingsScreen(overrides = {}) {
  const store = settingsStore(overrides);
  const built = build({ store });
  await built.controller.start();
  built.controller.navigate("office-settings");
  await built.controller.loadSeasonSettings();
  return { store, ...built };
}

test("season settings: the link is offered to a workspace admin, cleared or not, and not to a preparer", async () => {
  for (const clearance of [SC_CLEARED, SC_UNCLEARED, { ...SC_CLEARED, isSiteCoordinator: false }]) {
    const { controller } = build({ store: settingsStore({ clearance: { ...clearance } }) });
    await controller.start();
    assert.match(staffScreen(controller.getState()), /data-action="open-season-settings"/, JSON.stringify(clearance));
    controller.stop();
  }
  const { controller } = build({ store: settingsStore({ clearance: { ...PREPARER_CLEARED } }) });
  await controller.start();
  assert.doesNotMatch(staffScreen(controller.getState()), /open-season-settings/);
  controller.stop();
});

test("season settings: opening reads the page and shows it", async () => {
  const { store, controller } = await onSettingsScreen();
  const state = controller.getState();
  assert.equal(state.screen, "office-settings");
  assert.equal(state.lists.seasonSettings, "ready");
  assert.equal(state.seasonSettings.revision, 3);
  assert.equal(settingsReads(store), 1);
  assert.match(staffScreen(state), /<h1>Season settings<\/h1>[\s\S]*2027 for TY 2026/);
  controller.stop();
});

test("season settings: a restored window for a preparer goes home and reads nothing", async () => {
  const sessionStorage = fakeSession();
  const seed = build({ store: settingsStore(), sessionStorage });
  await seed.controller.start();
  seed.controller.navigate("office-settings");
  seed.controller.stop();
  const store = settingsStore({ clearance: { ...PREPARER_CLEARED } });
  const { controller } = build({ store, sessionStorage });
  await controller.start();
  assert.equal(controller.getState().screen, "staff");
  controller.navigate("office-settings");
  await controller.loadSeasonSettings();
  assert.equal(controller.getState().screen, "staff");
  assert.equal(settingsReads(store), 0);
  controller.stop();
});

test("season settings: an admin window restored on the page reads it", async () => {
  const sessionStorage = fakeSession();
  const seed = build({ store: settingsStore(), sessionStorage });
  await seed.controller.start();
  seed.controller.navigate("office-settings");
  seed.controller.stop();
  const store = settingsStore();
  const { controller } = build({ store, sessionStorage });
  await controller.start();
  assert.equal(controller.getState().screen, "office-settings");
  assert.equal(controller.getState().lists.seasonSettings, "ready");
  assert.equal(settingsReads(store), 1);
  controller.stop();
});

test("season settings: an uncleared site coordinator keeps the page, restored and re-read on focus", async () => {
  const sessionStorage = fakeSession();
  const seed = build({ store: settingsStore({ clearance: { ...SC_UNCLEARED } }), sessionStorage });
  await seed.controller.start();
  seed.controller.navigate("office-settings");
  seed.controller.stop();
  const store = settingsStore({ clearance: { ...SC_UNCLEARED } });
  const { controller, events } = build({ store, sessionStorage });
  await controller.start();
  const state = controller.getState();
  assert.equal(state.screen, "office-settings");
  assert.equal(state.lists.seasonSettings, "ready");
  assert.equal(store.calls.includes("listCases"), false);
  assert.match(staffScreen(state), /<h1>Season settings<\/h1>/);
  const reads = settingsReads(store);
  await events.emit("focus");
  assert.equal(settingsReads(store), reads + 1);
  controller.stop();
});

test("season settings: a failed first read says so, and Try again reads again", async () => {
  const store = settingsStore();
  const { controller } = build({ store });
  await controller.start();
  const read = store.getSeasonSettings;
  store.getSeasonSettings = async () => {
    store.calls.push("getSeasonSettings");
    throw Object.assign(new Error("Network error."), { code: "OFFLINE" });
  };
  controller.navigate("office-settings");
  await controller.loadSeasonSettings();
  let state = controller.getState();
  assert.equal(state.lists.seasonSettings, "failed");
  assert.equal(state.retryable, true);
  assert.match(staffScreen(state), /Season settings couldn&#39;t load\./);
  store.getSeasonSettings = read;
  await controller.retryLast();
  state = controller.getState();
  assert.equal(state.lists.seasonSettings, "ready");
  controller.stop();
});

test("season settings: Save sends both links at the revision read, and re-reads", async () => {
  const { store, controller } = await onSettingsScreen();
  const text = await controller.saveSeasonSettings({
    certificateUploadUrl: " https://example.org/certificates ",
    clientDocumentsUrl: "https://example.org/client-documents",
  });
  assert.equal(text, "Season settings saved");
  const write = store.writes.find((entry) => entry.type === "saveSeasonSettings");
  assert.equal(write.expectedRevision, 3);
  assert.ok(write.actionId);
  assert.deepEqual(write.settings, {
    certificateUploadUrl: "https://example.org/certificates",
    clientDocumentsUrl: "https://example.org/client-documents",
  });
  assert.equal(settingsReads(store), 2);
  assert.equal(controller.getState().seasonSettings.revision, 4);
  assert.equal(controller.getState().busy, false);
  controller.stop();
});

test("season settings: a refused link is said beside its field", async () => {
  const { store, controller } = await onSettingsScreen();
  store.failNextSettings = settingsRefusal("VALIDATION", "VALIDATION", "certificateUploadUrl");
  assert.equal(await controller.saveSeasonSettings({ certificateUploadUrl: "http://example.org", clientDocumentsUrl: "" }), null);
  const state = controller.getState();
  assert.deepEqual(state.seasonSettingsUi.fieldErrors, { certificateUploadUrl: "Enter a link that starts with https://." });
  assert.equal(state.error, null);
  assert.equal(state.busy, false);
  controller.stop();
});

test("season settings: CONFLICT re-reads and asks to check and save again", async () => {
  const { store, controller } = await onSettingsScreen();
  store.failNextSettings = settingsRefusal("CONFLICT");
  store.settings.revision = 5;
  assert.equal(await controller.saveSeasonSettings({ certificateUploadUrl: "", clientDocumentsUrl: "" }), null);
  const state = controller.getState();
  assert.deepEqual(state.seasonSettingsUi.notice, {
    place: "links",
    text: "Someone else changed these settings. Check them and save again.",
  });
  assert.equal(state.seasonSettings.revision, 5);
  assert.equal(settingsReads(store), 2);
  assert.match(staffScreen(state), /Someone else changed these settings\. Check them and save again\./);
  controller.stop();
});

test("season settings: a links edit begun at revision N saves at N after a focus re-read moved the page to N+1, and the CONFLICT re-reads", async () => {
  const { store, controller, events } = await onSettingsScreen();
  controller.beginSettingsLinksEdit();
  // Another coordinator saved in another window; this one regains focus and re-reads.
  store.settings = { ...store.settings, clientDocumentsUrl: "https://example.org/other", revision: 4 };
  await events.emit("focus");
  assert.equal(controller.getState().seasonSettings.revision, 4);
  store.failNextSettings = settingsRefusal("CONFLICT");
  const reads = settingsReads(store);
  assert.equal(await controller.saveSeasonSettings({ certificateUploadUrl: "", clientDocumentsUrl: "" }), null);
  assert.equal(store.writes.at(-1).expectedRevision, 3);
  assert.equal(settingsReads(store), reads + 1);
  assert.equal(controller.getState().seasonSettingsUi.notice?.place, "links");
  // The CONFLICT cleared the base: the next edit starts at the revision on screen.
  controller.beginSettingsLinksEdit();
  assert.equal(await controller.saveSeasonSettings({ certificateUploadUrl: "", clientDocumentsUrl: "" }), "Season settings saved");
  assert.equal(store.writes.at(-1).expectedRevision, 4);
  controller.stop();
});

test("season settings: the links base clears after a save and on leaving the page", async () => {
  const { store, controller } = await onSettingsScreen();
  controller.beginSettingsLinksEdit();
  await controller.saveSeasonSettings({ certificateUploadUrl: "", clientDocumentsUrl: "" });
  assert.equal(store.writes.at(-1).expectedRevision, 3);
  // Saved: the next edit starts at the revision now read.
  controller.beginSettingsLinksEdit();
  await controller.saveSeasonSettings({ certificateUploadUrl: "", clientDocumentsUrl: "" });
  assert.equal(store.writes.at(-1).expectedRevision, 4);
  // An edit left behind on another screen is forgotten.
  controller.beginSettingsLinksEdit();
  store.settings = { ...store.settings, revision: 9 };
  controller.navigate("staff");
  controller.navigate("office-settings");
  await controller.loadSeasonSettings();
  await controller.saveSeasonSettings({ certificateUploadUrl: "", clientDocumentsUrl: "" });
  assert.equal(store.writes.at(-1).expectedRevision, 9);
  controller.stop();
});

test("season settings: Change the SIDN sends the number, re-reads and says SIDN updated", async () => {
  const { store, controller } = await onSettingsScreen();
  controller.openDialog("change-sidn");
  assert.match(dialog(controller.getState()), /Change the SIDN/);
  assert.equal(await controller.saveSidn("s1234-5678"), "SIDN updated");
  const write = store.writes.find((entry) => entry.type === "setSiteNumber");
  assert.equal(write.sidn, "s1234-5678");
  assert.ok(write.actionId);
  assert.equal(settingsReads(store), 2);
  assert.equal(controller.getState().seasonSettings.siteNumber.set, true);
  controller.stop();
});

test("season settings: a malformed SIDN is said in the dialog, before or after sending", async () => {
  const { store, controller } = await onSettingsScreen();
  controller.openDialog("change-sidn");
  const sentence = "Enter the site's SIDN: S followed by eight digits.";
  assert.equal(await controller.saveSidn("S1234"), null);
  assert.equal(controller.getState().seasonSettingsUi.sidnError, sentence);
  assert.equal(store.writes.some((entry) => entry.type === "setSiteNumber"), false, "nothing sent");
  store.failNextSettings = settingsRefusal("VALIDATION", "VALIDATION", "SIDN_FORMAT");
  assert.equal(await controller.saveSidn("S12345678"), null);
  const state = controller.getState();
  assert.equal(state.seasonSettingsUi.sidnError, sentence);
  assert.equal(state.dialog, "change-sidn");
  assert.match(dialog(state), /Enter the site&#39;s SIDN: S followed by eight digits\./);
  // Closing and opening again starts clean.
  controller.closeDialog();
  controller.openDialog("change-sidn");
  assert.equal(controller.getState().seasonSettingsUi.sidnError, null);
  controller.stop();
});

test("season settings: Add grants the picked person at their account revision and re-reads", async () => {
  const { store, controller } = await onSettingsScreen();
  assert.equal(await controller.addSiteCoordinator("person-ana"), "Ana Ortiz is now a site coordinator");
  const write = store.writes.find((entry) => entry.type === "setSiteCoordinator");
  assert.equal(write.volunteerId, "person-ana");
  assert.equal(write.granted, true);
  assert.equal(write.expectedRevision, 1);
  assert.ok(write.actionId);
  assert.equal(settingsReads(store), 2);
  // No pick sends nothing.
  assert.equal(await controller.addSiteCoordinator(""), null);
  assert.equal(store.writes.filter((entry) => entry.type === "setSiteCoordinator").length, 1);
  controller.stop();
});

test("season settings: Remove takes it away at the account revision and re-reads", async () => {
  const { store, controller } = await onSettingsScreen();
  assert.equal(await controller.removeSiteCoordinator("person-dana"), "Dana Wu is no longer a site coordinator");
  const write = store.writes.find((entry) => entry.type === "setSiteCoordinator");
  assert.deepEqual(
    { volunteerId: write.volunteerId, granted: write.granted, expectedRevision: write.expectedRevision },
    { volunteerId: "person-dana", granted: false, expectedRevision: 2 },
  );
  assert.equal(settingsReads(store), 2);
  controller.stop();
});

test("season settings: removing yourself asks the clearance again", async () => {
  const { store, controller } = await onSettingsScreen();
  const checks = clearanceCalls(store);
  assert.equal(await controller.removeSiteCoordinator("person-sam"), "Sam is no longer a site coordinator");
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(clearanceCalls(store) > checks);
  controller.stop();
});

test("season settings: LAST_SITE_COORDINATOR and DEFAULT_FOLLOWUP are said in the card", async () => {
  const { store, controller } = await onSettingsScreen();
  store.failNextSettings = settingsRefusal("INVALID_TRANSITION", "LAST_SITE_COORDINATOR");
  assert.equal(await controller.removeSiteCoordinator("person-sam"), null);
  assert.deepEqual(controller.getState().seasonSettingsUi.notice, {
    place: "coordinators",
    text: "At least one site coordinator must remain. Make someone else a site coordinator first.",
  });
  assert.equal(controller.getState().error, null);
  store.failNextSettings = settingsRefusal("INVALID_TRANSITION", "DEFAULT_FOLLOWUP");
  assert.equal(await controller.removeSiteCoordinator("person-dana"), null);
  const state = controller.getState();
  assert.deepEqual(state.seasonSettingsUi.notice, {
    place: "coordinators",
    text: "Dana Wu is the default follow-up person, so they stay a site coordinator.",
  });
  assert.equal(settingsReads(store), 3, "each refusal re-reads");
  assert.match(staffScreen(state), /Dana Wu is the default follow-up person, so they stay a site coordinator\./);
  controller.stop();
});

test("season settings: another refusal is the window's own error, and the page re-reads", async () => {
  const { store, controller } = await onSettingsScreen();
  store.failNextSettings = Object.assign(new Error("Network error."), { code: "OFFLINE" });
  assert.equal(await controller.addSiteCoordinator("person-ana"), null);
  const state = controller.getState();
  assert.equal(state.error.code, "OFFLINE");
  assert.equal(state.busy, false);
  assert.equal(settingsReads(store), 2);
  controller.stop();
});

// ---------------------------------------------------------------------------
// Start next season (change add-start-next-season, design D8)
// ---------------------------------------------------------------------------

// The settings store at season 2026, with the start call. `failNextSettings`
// makes it reject; a success moves the workspace and leaves the starter a
// site coordinator with no roles (uncleared).
async function onStartSeason(overrides = {}) {
  const built = await onSettingsScreen(overrides);
  const { store } = built;
  store.settings.season = 2026;
  store.workspace = { ...store.workspace, currentSeason: 2026 };
  store.startNextSeason = async (request) => {
    store.calls.push("startNextSeason");
    store.writes.push({ type: "startNextSeason", ...request });
    const error = store.failNextSettings;
    store.failNextSettings = null;
    if (error) throw error;
    store.settings.season = 2027;
    store.workspace = { ...store.workspace, currentSeason: 2027 };
    store.nextClearance = { ...SC_UNCLEARED, missing: [{ kind: "form13615" }, { kind: "photoId" }] };
    return { actionId: request.actionId, season: 2027, deactivated: 3, defaultFollowupMoved: false };
  };
  await built.controller.loadSeasonSettings();
  built.controller.openDialog("start-season");
  return built;
}

test("start next season: sends the action id, the season read and the typed year", async () => {
  const { store, controller } = await onStartSeason();
  assert.match(dialog(controller.getState()), /Start the 2027 season/);
  await controller.startNextSeason("2027");
  const write = store.writes.find((entry) => entry.type === "startNextSeason");
  assert.ok(write.actionId);
  assert.equal(write.expectedSeason, 2026);
  assert.equal(write.typedYear, 2027);
  controller.stop();
});

test("start next season: a year that is not the next one sends nothing", async () => {
  const { store, controller } = await onStartSeason();
  assert.equal(await controller.startNextSeason("2028"), null);
  assert.equal(await controller.startNextSeason(""), null);
  assert.equal(store.calls.includes("startNextSeason"), false);
  assert.equal(controller.getState().dialog, "start-season");
  controller.stop();
});

test("start next season: SEASON_NOT_FINISHED keeps the dialog open with the lines", async () => {
  const { store, controller } = await onStartSeason();
  const counts = { openCases: 2, openFollowups: 1, claimedHelp: 0, unclaimedHelpOnCases: 1 };
  store.failNextSettings = settingsRefusal("INVALID_TRANSITION", "SEASON_NOT_FINISHED", JSON.stringify(counts));
  assert.equal(await controller.startNextSeason("2027"), null);
  const state = controller.getState();
  assert.equal(state.dialog, "start-season");
  assert.deepEqual(state.seasonSettingsUi.startRefusal, counts);
  assert.equal(state.error, null);
  assert.equal(state.busy, false);
  const html = dialog(state);
  assert.match(html, /Finish these first:/);
  assert.match(html, /<li>2 open cases<\/li><li>1 open follow-up<\/li><li>1 unclaimed help request on cases<\/li>/);
  // Opening it again starts without the lines.
  controller.closeDialog();
  controller.openDialog("start-season");
  assert.equal(controller.getState().seasonSettingsUi.startRefusal ?? null, null);
  controller.stop();
});

test("start next season: CONFLICT re-reads settings, closes the dialog and says The season has already moved.", async () => {
  const { store, controller } = await onStartSeason();
  const reads = settingsReads(store);
  store.failNextSettings = settingsRefusal("CONFLICT");
  store.settings.season = 2027;
  assert.equal(await controller.startNextSeason("2027"), null);
  const state = controller.getState();
  assert.equal(state.dialog, null);
  assert.equal(settingsReads(store), reads + 1);
  assert.equal(state.seasonSettings.season, 2027);
  assert.deepEqual(state.seasonSettingsUi.notice, { place: "next-season", text: "The season has already moved." });
  assert.equal(state.error, null);
  assert.match(staffScreen(state), /The season has already moved\./);
  controller.stop();
});

test("start next season: a lost answer sends the same action id again; a new press a new one", async () => {
  const { store, controller } = await onStartSeason();
  store.failNextSettings = Object.assign(new Error("Network error."), { code: "OFFLINE" });
  assert.equal(await controller.startNextSeason("2027"), null);
  assert.equal(controller.getState().error.code, "OFFLINE");
  assert.equal(controller.getState().dialog, "start-season");
  store.failNextSettings = settingsRefusal("INVALID_TRANSITION", "SEASON_NOT_FINISHED", JSON.stringify({ openCases: 1 }));
  await controller.startNextSeason("2027");
  await controller.startNextSeason("2027");
  const ids = store.writes.filter((entry) => entry.type === "startNextSeason").map((entry) => entry.actionId);
  assert.equal(ids.length, 3);
  assert.equal(ids[0], ids[1], "the retry after a lost answer replays its action id");
  assert.notEqual(ids[1], ids[2], "a press after a refusal is a new action");
  controller.stop();
});

test("start next season: a lost answer whose start landed closes the dialog and routes the starter", async () => {
  const { store, controller } = await onStartSeason();
  const send = store.startNextSeason;
  store.startNextSeason = async (request) => {
    await send(request);
    throw Object.assign(new Error("Network error."), { code: "OFFLINE" });
  };
  const checks = clearanceCalls(store);
  await controller.startNextSeason("2027");
  const state = controller.getState();
  assert.equal(state.seasonSettings.season, 2027);
  assert.equal(state.dialog, null, "the dialog never asks for 2028");
  assert.ok(clearanceCalls(store) > checks, "the clearance is read again");
  assert.equal(state.principal.clearance.cleared, false);
  assert.equal(state.screen, "staff");
  assert.match(staffScreen(state), /Finish your setup for this season/);
  assert.equal(store.writes.filter((entry) => entry.type === "startNextSeason").length, 1, "nothing more is sent");
  controller.stop();
});

test("start next season: a realtime workspace change to the next season closes the open dialog", async () => {
  const { store, controller } = await onStartSeason();
  // Another site coordinator started 2027.
  store.workspace = { ...store.workspace, currentSeason: 2027 };
  store.settings.season = 2027;
  store.nextClearance = { ...SC_UNCLEARED };
  await store.handlers.onChange({ table: "workspaces" });
  await new Promise((resolve) => setImmediate(resolve));
  const state = controller.getState();
  assert.equal(state.dialog, null);
  assert.equal(state.screen, "staff");
  assert.equal(store.calls.includes("startNextSeason"), false);
  controller.stop();
});

test("start next season: a season moved to any other value closes the dialog", async () => {
  const { store, controller } = await onStartSeason();
  store.workspace = { ...store.workspace, currentSeason: 2029 };
  await store.handlers.onChange({ table: "workspaces" });
  assert.equal(controller.getState().dialog, null);
  controller.stop();
});

test("start next season: SEASON_NOT_FINISHED with no lines to show is the window's own error", async () => {
  const { store, controller } = await onStartSeason();
  store.failNextSettings = settingsRefusal(
    "INVALID_TRANSITION",
    "SEASON_NOT_FINISHED",
    JSON.stringify({ openCases: 0, openFollowups: 0, somethingElse: 4 }),
  );
  assert.equal(await controller.startNextSeason("2027"), null);
  const state = controller.getState();
  assert.equal(state.seasonSettingsUi.startRefusal, null);
  assert.equal(state.error.code, "INVALID_TRANSITION");
  controller.stop();
});

test("start next season: success re-reads the workspace, clearance and lists", async () => {
  const { store, controller } = await onStartSeason();
  const workspaceReads = callCount(store, "getWorkspace");
  const checks = clearanceCalls(store);
  const text = await controller.startNextSeason("2027");
  assert.equal(text, "The 2027 season has started");
  const state = controller.getState();
  assert.ok(callCount(store, "getWorkspace") > workspaceReads, "the workspace is read again");
  assert.ok(clearanceCalls(store) > checks, "the clearance is read again");
  assert.equal(state.workspace.currentSeason, 2027);
  assert.equal(state.dialog, null);
  assert.equal(state.busy, false);
  // The starter has no roles in the new season: the existing clearance
  // routing gives them the setup screen.
  assert.equal(state.principal.clearance.cleared, false);
  assert.equal(state.screen, "staff");
  assert.match(staffScreen(state), /Finish your setup for this season/);
  controller.stop();
});

test("start next season: a starter still cleared reads the lists again", async () => {
  const { store, controller } = await onStartSeason();
  const send = store.startNextSeason;
  store.startNextSeason = async (request) => {
    const answer = await send(request);
    store.nextClearance = { ...SC_CLEARED };
    return answer;
  };
  const lists = callCount(store, "listCases");
  assert.equal(await controller.startNextSeason("2027"), "The 2027 season has started");
  assert.ok(callCount(store, "listCases") > lists, "the cases are read again");
  assert.equal(controller.getState().screen, "office-settings");
  controller.stop();
});

// ---------------------------------------------------------------------------
// Setup screen uploads (change add-clearance-uploads, design D6)
// ---------------------------------------------------------------------------

const uploadStore = () => {
  const store = staffStore({ clearance: { ...UNCLEARED_VOLUNTEER, uploadUrl: null } });
  store.sends = [];
  store.failSend = null;
  store.markUploadSent = async (request) => {
    store.calls.push("markUploadSent");
    store.sends.push(request);
    if (store.failSend) {
      const error = store.failSend;
      store.failSend = null;
      throw error;
    }
    return { actionId: request.actionId, document: request.document, sentAt: "2026-11-20T15:00:00Z" };
  };
  return store;
};

test("markUploadSent sends and re-checks the clearance", async () => {
  const store = uploadStore();
  const { controller } = build({ store, newActionId: () => "action-up" });
  await controller.start();
  const before = callCount(store, "getClearance");
  await controller.markUploadSent("form13615");
  assert.deepEqual(store.sends, [{ document: "form13615", actionId: "action-up" }]);
  assert.equal(callCount(store, "getClearance"), before + 1);
  assert.equal(controller.getState().busy, false);
  assert.equal(controller.getState().error, null);
  controller.stop();
});

test("markUploadSent retries a lost send with the same action id", async () => {
  const store = uploadStore();
  let next = 0;
  const { controller } = build({ store, newActionId: () => `action-${(next += 1)}` });
  await controller.start();
  store.failSend = domainError("OFFLINE");
  await controller.markUploadSent("form13615");
  await controller.markUploadSent("form13615");
  assert.equal(store.sends.length, 2);
  assert.equal(store.sends[1].actionId, store.sends[0].actionId);
  // A send that was answered is not repeated: the next press is new.
  await controller.markUploadSent("form13615");
  assert.notEqual(store.sends[2].actionId, store.sends[0].actionId);
  controller.stop();
});

test("markUploadSent says a refusal in plain words", async () => {
  const store = uploadStore();
  const { controller } = build({ store });
  await controller.start();
  store.failSend = Object.assign(domainError("VALIDATION"), { cause: { message: "VALIDATION", details: "PHOTO_ID_NOT_NEEDED" } });
  await controller.markUploadSent("photoId");
  assert.equal(controller.getState().error.message, "Your photo ID doesn't need sending any more.");
  assert.equal(controller.getState().busy, false);
  store.failSend = Object.assign(domainError("VALIDATION"), { cause: { message: "VALIDATION", details: "NO_ROSTER_ENTRY" } });
  await controller.markUploadSent("form13615");
  assert.equal(
    controller.getState().error.message,
    "You're not on this season's roster yet. Ask your site coordinator.",
  );
  store.failSend = domainError("SERVER_ERROR");
  await controller.markUploadSent("form13615");
  assert.equal(controller.getState().error.message, "Something went wrong.");
  controller.stop();
});

test("markUploadSent: a VALIDATION refusal re-reads the clearance, so a stale item goes", async () => {
  const store = uploadStore();
  store.nextClearance = { ...UNCLEARED_VOLUNTEER, missing: [{ kind: "form13615" }, { kind: "photoId", sentAt: null }] };
  const { controller } = build({ store });
  await controller.start();
  const before = callCount(store, "getClearance");
  // Someone ticked Photo ID checked meanwhile: the send is refused, and the
  // re-read answer no longer lists the photo ID.
  store.nextClearance = { ...UNCLEARED_VOLUNTEER, missing: [{ kind: "form13615" }] };
  store.failSend = Object.assign(domainError("VALIDATION"), {
    cause: { message: "VALIDATION", details: "PHOTO_ID_NOT_NEEDED" },
  });
  assert.equal(await controller.markUploadSent("photoId"), false);
  await new Promise((resolve) => setImmediate(resolve));
  const state = controller.getState();
  assert.equal(callCount(store, "getClearance"), before + 1, "the refusal asks for the clearance again");
  assert.deepEqual(
    state.principal.clearance.missing.map((item) => item.kind),
    ["form13615"],
  );
  assert.equal(state.error.message, "Your photo ID doesn't need sending any more.", "the refusal stays said");
  controller.stop();
});

test("markUploadSent: a check already out when the send lands is followed by one more", async () => {
  const store = uploadStore();
  const { controller } = build({ store });
  await controller.start();
  const before = callCount(store, "getClearance");
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const sentAt = "2026-11-20T15:00:00Z";
  let asked = 0;
  store.nextClearance = () => {
    asked += 1;
    // The first (a focus, say) was asked before the send; the next one after it.
    return asked === 1 ? gate : { ...UNCLEARED_VOLUNTEER, missing: [{ kind: "form13615", sentAt }] };
  };
  const focus = controller.checkClearance();
  const sent = controller.markUploadSent("form13615");
  await new Promise((resolve) => setImmediate(resolve));
  assert.ok(store.calls.includes("markUploadSent"), "the send went out");
  release({ ...UNCLEARED_VOLUNTEER, missing: [{ kind: "form13615", sentAt: null }] });
  assert.equal(await sent, true);
  await focus;
  const state = controller.getState();
  assert.equal(callCount(store, "getClearance"), before + 2, "the held check, then one more");
  assert.ok(
    store.calls.lastIndexOf("getClearance") > store.calls.indexOf("markUploadSent"),
    "a clearance read after the send",
  );
  assert.equal(state.principal.clearance.missing[0].sentAt, sentAt, "the later answer is shown");
  controller.stop();
});

test("markUploadSent: busy blocks a second press", async () => {
  const store = uploadStore();
  const { controller } = build({ store });
  await controller.start();
  let release;
  const gate = new Promise((resolve) => (release = resolve));
  const send = store.markUploadSent;
  store.markUploadSent = async (request) => {
    await gate;
    return send(request);
  };
  const first = controller.markUploadSent("form13615");
  assert.equal(controller.getState().busy, true);
  assert.equal(await controller.markUploadSent("form13615"), false);
  release();
  await first;
  assert.equal(store.sends.length, 1);
  controller.stop();
});

test("markUploadSent: a refusal drops an earlier action's Try again", async () => {
  const store = uploadStore();
  store.records.set("case-a", { id: "case-a", reference: "VT-AAAA-BBBB", stage: "preparation_ready", revision: 2, answers: {} });
  const { controller } = build({ store });
  await controller.start();
  await controller.selectCase("case-a");
  // A store action lost to an unknown outcome keeps its own Try again.
  store.failNext = domainError("OFFLINE");
  await assert.rejects(controller.runAction("CLAIM_PREPARATION", {}));
  assert.equal(controller.getState().retryable, true);
  store.failSend = Object.assign(domainError("VALIDATION"), { cause: { message: "VALIDATION", details: "PHOTO_ID_NOT_NEEDED" } });
  await controller.markUploadSent("photoId");
  assert.equal(controller.getState().retryable, false);
  controller.stop();
});

// ---- Mark reviewed (change add-clearance-uploads, design D7) ----

const uploadReviewStore = () => {
  const store = rosterStore();
  store.failReview = null;
  store.markUploadReviewed = async (request) => {
    store.calls.push("markUploadReviewed");
    store.writes.push({ type: "markUploadReviewed", ...request });
    if (store.failReview) {
      const error = store.failReview;
      store.failReview = null;
      throw error;
    }
    // The review bumps the row's revision, as the database does.
    store.volunteers = store.volunteers.map((entry) =>
      entry.id === request.volunteerId ? { ...entry, revision: entry.revision + 1 } : entry,
    );
    return { actionId: request.actionId, personId: request.volunteerId, revision: 5 };
  };
  return store;
};

const openReviewDrawer = async (store, ids = ["action-1", "action-2"]) => {
  const built = build({ store, newActionId: () => ids.shift() });
  await built.controller.start();
  built.controller.navigate("office-volunteers");
  await built.controller.loadVolunteers();
  built.controller.openDialog("volunteer", { volunteerId: "v-1" });
  return built;
};

test("markUploadReviewed sends the reason", async () => {
  const store = uploadReviewStore();
  const { controller } = await openReviewDrawer(store);
  const text = await controller.markUploadReviewed("form13615", "Wrong form");
  assert.equal(text, "Marked reviewed");
  assert.deepEqual(store.writes.at(-1), {
    type: "markUploadReviewed",
    actionId: "action-1",
    volunteerId: "v-1",
    expectedRevision: 4,
    document: "form13615",
    reason: "Wrong form",
  });
  assert.equal(controller.getState().busy, false);
  controller.stop();
});

test("Mark reviewed re-reads the Roster", async () => {
  const store = uploadReviewStore();
  const { controller } = await openReviewDrawer(store);
  const reads = volunteerReads(store);
  await controller.markUploadReviewed("photoId", "Can't read it");
  assert.equal(volunteerReads(store), reads + 1);
  assert.equal(controller.getState().volunteers.find((entry) => entry.id === "v-1").revision, 5);
  controller.stop();
});

test("Mark reviewed keeps the drawer open and the next Save sends the new revision", async () => {
  const store = uploadReviewStore();
  const { controller } = await openReviewDrawer(store);
  // The typed values live in the page (app.mjs drafts). Their survival is checked by the browser test (Task 8): it types into the drawer, presses Mark reviewed and saves.
  const before = controller.getState();
  const { dialog, dialogContext } = before;
  await controller.markUploadReviewed("form13615", "Wrong form");
  const after = controller.getState();
  assert.equal(after.dialog, dialog);
  assert.deepEqual(after.dialogContext, dialogContext);
  assert.equal(after.volunteerFormError, before.volunteerFormError);
  assert.equal(await controller.saveVolunteer(VOLUNTEER_PAYLOAD), true);
  assert.equal(store.writes.at(-1).type, "saveVolunteer");
  assert.equal(store.writes.at(-1).expectedRevision, 5);
  controller.stop();
});

test("a CONFLICT on Mark reviewed says VOLUNTEER_CONFLICT_MESSAGE and re-reads", async () => {
  const store = uploadReviewStore();
  const { controller } = await openReviewDrawer(store);
  store.volunteers = [{ ...ROSTER_VOLUNTEER, revision: 9 }];
  store.failReview = Object.assign(new Error("stale"), { code: "CONFLICT" });
  const reads = volunteerReads(store);
  assert.equal(await controller.markUploadReviewed("form13615", "Wrong form"), null);
  const state = controller.getState();
  assert.equal(state.error.code, "CONFLICT");
  assert.equal(state.error.message, VOLUNTEER_CONFLICT_MESSAGE);
  assert.equal(state.retryable, false);
  assert.equal(state.busy, false);
  assert.equal(state.dialog, "volunteer");
  assert.equal(volunteerReads(store), reads + 1);
  assert.equal(state.volunteers[0].revision, 9);
  controller.stop();
});

test("Mark reviewed does nothing while another action is busy", async () => {
  const store = uploadReviewStore();
  const { controller } = await openReviewDrawer(store);
  let release;
  const held = new Promise((resolve) => (release = resolve));
  const send = store.markUploadReviewed;
  store.markUploadReviewed = async (request) => {
    await held;
    return send(request);
  };
  const first = controller.markUploadReviewed("form13615", "Wrong form");
  assert.equal(controller.getState().busy, true);
  assert.equal(await controller.markUploadReviewed("photoId", "Can't read it"), null);
  release();
  assert.equal(await first, "Marked reviewed");
  assert.equal(store.writes.filter((w) => w.type === "markUploadReviewed").length, 1);
  controller.stop();
});

test("Mark reviewed says NOT_FOUND when the drawer's volunteer is gone", async () => {
  const store = uploadReviewStore();
  const { controller } = await openReviewDrawer(store);
  store.volunteers = [];
  await controller.loadVolunteers();
  await assert.rejects(() => controller.markUploadReviewed("form13615", "Wrong form"), (error) => error.code === "NOT_FOUND");
  assert.equal(store.calls.includes("markUploadReviewed"), false);
  controller.stop();
});

test("Mark reviewed does nothing outside the volunteer dialog", async () => {
  const store = uploadReviewStore();
  const { controller } = await openReviewDrawer(store);
  controller.closeDialog();
  assert.equal(await controller.markUploadReviewed("form13615", "Wrong form"), null);
  assert.equal(store.calls.includes("markUploadReviewed"), false);
  controller.stop();
});

// ---- The sidebar count (change add-clearance-uploads, design D8) ----

const settled = () => new Promise((resolve) => setTimeout(resolve, 5));
const countReads = (store) => store.calls.filter((entry) => entry === "countUploadsToReview").length;

test("an admin window reads the count with its data", async () => {
  const store = adminStaffStore();
  store.uploadsCount = 3;
  const { controller } = build({ store });
  assert.equal(controller.getState().uploadsToReview, 0, "the count starts at zero");
  await controller.start();
  assert.equal(controller.getState().uploadsToReview, 3);
  controller.stop();
});

test("a non-admin window never reads the count", async () => {
  const store = fakeStore({
    principal: { userId: "p2", workspaceId: "w1", access: "staff", personId: "person-alex" },
    people: [{ id: "person-alex", name: "Alex", capabilities: ["prepare"] }],
    clearance: { cleared: true, missing: [], capabilities: ["prepare"], isAdmin: false },
  });
  store.uploadsCount = 5;
  const { controller, events } = build({ store });
  await controller.start();
  await events.emit("focus");
  assert.equal(countReads(store), 0);
  assert.equal(controller.getState().uploadsToReview, 0);
  controller.stop();
});

test("the clearance check re-reads the count for a cleared admin", async () => {
  const store = adminStaffStore();
  const { controller } = build({ store });
  await controller.start();
  store.uploadsCount = 2;
  const reads = countReads(store);
  await controller.checkClearance();
  assert.equal(countReads(store), reads + 1);
  assert.equal(controller.getState().uploadsToReview, 2);
  controller.stop();
});

test("a cleared check with the same standing still redraws when the count changed", async () => {
  const store = adminStaffStore();
  const { controller, renders } = build({ store });
  await controller.start();
  const quiet = renders.count;
  await controller.checkClearance();
  assert.equal(renders.count, quiet, "same standing, same count: no redraw");
  store.uploadsCount = 3;
  await controller.checkClearance();
  assert.equal(renders.count, quiet + 1, "the new count is drawn");
  controller.stop();
});

test("an uncleared admin's clearance check re-reads the count", async () => {
  const store = adminStaffStore({ clearance: { ...UNCLEARED_ADMIN } });
  store.uploadsCount = 1;
  const { controller, events, renders } = build({ store });
  await controller.start();
  assert.equal(controller.getState().principal.clearance.cleared, false);
  assert.equal(controller.getState().uploadsToReview, 0, "no data load while uncleared: the first check reads it");
  store.uploadsCount = 4;
  const drawn = renders.count;
  await events.emit("focus");
  assert.equal(controller.getState().uploadsToReview, 4);
  assert.ok(renders.count > drawn);
  controller.stop();
});

test("a cleared window's wake refresh re-reads the count", async () => {
  const store = adminStaffStore();
  const { controller, events } = build({ store });
  await controller.start();
  store.uploadsCount = 6;
  await events.emit("focus");
  assert.equal(controller.getState().uploadsToReview, 6);
  controller.stop();
});

test("a failed count read keeps the last count and fails nothing else", async () => {
  const store = adminStaffStore({ cases: [sampleCase()] });
  store.uploadsCount = 2;
  const { controller, events } = build({ store });
  await controller.start();
  assert.equal(controller.getState().uploadsToReview, 2);
  store.failCount = true;
  await events.emit("focus");
  const state = controller.getState();
  assert.equal(state.uploadsToReview, 2);
  assert.equal(state.error, null);
  assert.equal(state.cases.length, 1);
  controller.stop();
});

test("a hanging count read never holds back the clearance outcome", async () => {
  const store = adminStaffStore();
  const { controller } = build({ store });
  await controller.start();
  store.countUploadsToReview = () => new Promise(() => {});
  store.nextClearance = { ...UNCLEARED_ADMIN };
  void controller.checkClearance();
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(controller.getState().principal.clearance.cleared, false, "the check's outcome is applied");
  controller.stop();
});

test("Save and Mark reviewed re-read the count", async () => {
  const store = uploadReviewStore();
  store.uploadsCount = 2;
  const { controller } = await openReviewDrawer(store);
  assert.equal(controller.getState().uploadsToReview, 2);
  store.uploadsCount = 1;
  await controller.markUploadReviewed("form13615");
  await settled();
  assert.equal(controller.getState().uploadsToReview, 1);
  store.uploadsCount = 0;
  assert.equal(await controller.saveVolunteer(VOLUNTEER_PAYLOAD), true);
  await settled();
  assert.equal(controller.getState().uploadsToReview, 0);
  controller.stop();
});

test("reading the Roster's list re-reads the count", async () => {
  const store = rosterStore();
  const { controller } = build({ store });
  await controller.start();
  store.uploadsCount = 7;
  controller.navigate("office-volunteers");
  await controller.loadVolunteers();
  await settled();
  assert.equal(controller.getState().uploadsToReview, 7);
  controller.stop();
});

test("the Roster's list does not wait for the count, and a late count redraws", async () => {
  const store = rosterStore();
  const { controller, renders } = build({ store });
  await controller.start();
  let release;
  store.countUploadsToReview = () => new Promise((resolve) => (release = () => resolve(9)));
  controller.navigate("office-volunteers");
  await controller.loadVolunteers();
  assert.equal(controller.getState().lists.volunteers, "ready", "the list finished with the count still out");
  const drawn = renders.count;
  release();
  await settled();
  assert.equal(controller.getState().uploadsToReview, 9);
  assert.ok(renders.count > drawn);
  controller.stop();
});

test("signing out forgets the count", async () => {
  const store = adminStaffStore();
  store.uploadsCount = 3;
  const { controller } = build({ store });
  await controller.start();
  assert.equal(controller.getState().uploadsToReview, 3);
  await controller.signOut();
  assert.equal(controller.getState().uploadsToReview, 0);
  controller.stop();
});

test("losing the workspace admin standing resets the count", async () => {
  const store = adminStaffStore();
  store.uploadsCount = 3;
  const { controller } = build({ store });
  await controller.start();
  assert.equal(controller.getState().uploadsToReview, 3);
  store.nextClearance = { cleared: true, missing: [], capabilities: ["prepare"], isAdmin: false };
  await controller.checkClearance();
  assert.equal(controller.getState().uploadsToReview, 0);
  store.nextClearance = { cleared: true, missing: [], capabilities: ["admin"], isAdmin: true };
  store.uploadsCount = 3;
  await controller.checkClearance();
  assert.equal(controller.getState().uploadsToReview, 3);
  controller.stop();
});

// ---------------------------------------------------------------------------
// The Schedule (change add-volunteer-schedule, Task 7)
// ---------------------------------------------------------------------------

// 10 am in New York on Saturday, February 6, 2027.
const SCHEDULE_NOW = () => Date.parse("2027-02-06T15:00:00Z");
const ADMIN_VIEWER = Object.freeze({
  cleared: true,
  missing: [],
  capabilities: ["admin"],
  isAdmin: true,
  isSiteCoordinator: true,
  siteCoordinatorName: null,
  scheduleViewer: true,
});
const PREPARER_VIEWER = Object.freeze({
  cleared: true,
  missing: [],
  capabilities: ["prepare"],
  isAdmin: false,
  isSiteCoordinator: false,
  siteCoordinatorName: null,
  scheduleViewer: true,
});
const UNCLEARED_VIEWER = Object.freeze({
  cleared: false,
  missing: [{ kind: "form13615" }],
  capabilities: [],
  isAdmin: false,
  isSiteCoordinator: false,
  siteCoordinatorName: "Sam",
  scheduleViewer: true,
});
const scheduleAnswer = (date, canEdit = true) => ({
  date,
  weekday: 6,
  hours: { open: 10, close: 16 },
  anyOpen: true,
  targets: { preparersNeeded: 2, reviewersNeeded: 1, onSiteNeeded: 1 },
  settingsRevision: 1,
  canEdit,
  canEditSettings: canEdit,
  shifts: [
    {
      shiftId: "shift-rowan",
      revision: 3,
      volunteerId: "person-rowan",
      name: "Rowan Diaz",
      role: "preparer",
      startHour: 10,
      endHour: 13,
      ...(canEdit ? { flags: [], counts: "preparer" } : {}),
    },
  ],
  ...(canEdit
    ? {
        candidates: [
          { volunteerId: "person-rowan", name: "Rowan Diaz", roles: ["preparer"], usualDays: ["sat"], cleared: true, works: "on_site", signedIn: true },
        ],
      }
    : {}),
});
// A staff store with the schedule calls. `failNextShift` makes the next write reject.
const scheduleStore = ({ clearance = ADMIN_VIEWER, ...overrides } = {}) => {
  const admin = clearance.isAdmin === true;
  const store = fakeStore({
    principal: { userId: "p1", workspaceId: "w1", access: "staff", personId: admin ? "person-sam" : "person-rowan" },
    people: [
      { id: "person-sam", name: "Sam", capabilities: ["admin"] },
      { id: "person-rowan", name: "Rowan Diaz", capabilities: ["prepare"] },
    ],
    clearance: { ...clearance },
    ...overrides,
  });
  store.failNextShift = null;
  store.days = [];
  const fail = () => {
    const error = store.failNextShift;
    store.failNextShift = null;
    if (error) throw error;
  };
  store.scheduleDay = async (date) => {
    store.calls.push("scheduleDay");
    store.days.push(date);
    return scheduleAnswer(date, admin);
  };
  store.saveShift = async (request) => {
    store.calls.push("saveShift");
    store.writes.push({ type: "saveShift", ...request });
    fail();
    return { shiftId: request.shiftId ?? "shift-new", revision: (request.revision ?? 0) + 1 };
  };
  store.removeShift = async (request) => {
    store.calls.push("removeShift");
    store.writes.push({ type: "removeShift", ...request });
    fail();
    return { shiftId: request.shiftId, revision: request.revision + 1 };
  };
  return store;
};
const dayReads = (store) => store.calls.filter((entry) => entry === "scheduleDay").length;
const shiftRefusal = (code, details = null) => Object.assign(new Error(code), { code, cause: { message: code, details } });
const NAV_ACTIONS = Object.freeze([
  "open-board",
  "open-cases",
  "open-volunteers",
  "open-schedule",
  "open-post-update",
  "open-season-settings",
  "open-notifications",
]);
// The links in the sidebar's nav, in order (the account row is not one of them).
const sidebarNav = (html) => html.match(/<nav class="sidebar-nav"[\s\S]*?<\/nav>/)?.[0] ?? "";
const navOrder = (html) =>
  [...sidebarNav(html).matchAll(/data-action="(open-[a-z-]+)"/g)].map((m) => m[1]).filter((action) => NAV_ACTIONS.includes(action));
// The sidebar's account row: main's My profile link for a cleared window.
const accountRow = (html) => html.match(/<div class="account-row">[\s\S]*?<\/div>/)?.[0] ?? "";

async function onSchedule(options = {}) {
  const store = scheduleStore(options);
  const built = build({ store, clock: SCHEDULE_NOW });
  await built.controller.start();
  await built.controller.openSchedule();
  return { store, ...built };
}

test("schedule: opening reads today in New York and shows the day", async () => {
  const { store, controller } = await onSchedule();
  const state = controller.getState();
  assert.equal(state.screen, "schedule");
  assert.equal(state.schedule.date, "2027-02-06");
  assert.deepEqual(store.days, ["2027-02-06"]);
  assert.equal(state.lists.schedule, "ready");
  assert.match(staffScreen(state), /<h1>Schedule<\/h1>[\s\S]*Saturday, February 6/);
  controller.stop();
});

test("schedule: Prev, Next and Today move the day and read it", async () => {
  const { store, controller } = await onSchedule();
  await controller.scheduleGo("next");
  assert.equal(controller.getState().schedule.date, "2027-02-07");
  await controller.scheduleGo("prev");
  await controller.scheduleGo("prev");
  assert.equal(controller.getState().schedule.date, "2027-02-05");
  await controller.scheduleGo("today");
  assert.equal(controller.getState().schedule.date, "2027-02-06");
  assert.deepEqual(store.days, ["2027-02-06", "2027-02-07", "2027-02-06", "2027-02-05", "2027-02-06"]);
  controller.stop();
});

test("schedule: a window restored on the Schedule without scheduleViewer lands on the home screen and reads nothing", async () => {
  const sessionStorage = fakeSession();
  const seed = build({ store: scheduleStore(), sessionStorage, clock: SCHEDULE_NOW });
  await seed.controller.start();
  await seed.controller.openSchedule();
  seed.controller.stop();
  const store = scheduleStore({ clearance: { ...PREPARER_VIEWER, scheduleViewer: false } });
  const { controller } = build({ store, sessionStorage, clock: SCHEDULE_NOW });
  await controller.start();
  assert.equal(controller.getState().screen, "staff");
  assert.equal(dayReads(store), 0);
  // Asking for it again goes home too.
  await controller.openSchedule();
  assert.equal(controller.getState().screen, "staff");
  assert.equal(dayReads(store), 0);
  assert.doesNotMatch(staffScreen(controller.getState()), /open-schedule/);
  controller.stop();
});

test("schedule: a viewer's window restored on the Schedule reads it", async () => {
  const sessionStorage = fakeSession();
  const seed = build({ store: scheduleStore({ clearance: PREPARER_VIEWER }), sessionStorage, clock: SCHEDULE_NOW });
  await seed.controller.start();
  await seed.controller.openSchedule();
  seed.controller.stop();
  const store = scheduleStore({ clearance: PREPARER_VIEWER });
  const { controller } = build({ store, sessionStorage, clock: SCHEDULE_NOW });
  await controller.start();
  assert.equal(controller.getState().screen, "schedule");
  assert.deepEqual(store.days, ["2027-02-06"]);
  controller.stop();
});

test("schedule: the uncleared viewer's setup sidebar has Schedule, and the Schedule opens and re-reads on focus", async () => {
  const store = scheduleStore({ clearance: UNCLEARED_VIEWER });
  const { controller, events } = build({ store, clock: SCHEDULE_NOW });
  await controller.start();
  assert.match(staffScreen(controller.getState()), /Finish your setup for this season/);
  assert.match(staffScreen(controller.getState()), /data-action="open-schedule"/);
  await controller.openSchedule();
  const state = controller.getState();
  assert.equal(state.screen, "schedule");
  assert.equal(store.calls.includes("listCases"), false);
  assert.match(staffScreen(state), /<h1>Schedule<\/h1>/);
  const reads = dayReads(store);
  await events.emit("focus");
  assert.equal(controller.getState().screen, "schedule");
  assert.equal(dayReads(store), reads + 1);
  // Losing the roster entry sends the window back to the setup screen.
  store.nextClearance = { ...UNCLEARED_VIEWER, scheduleViewer: false };
  await events.emit("focus");
  assert.equal(controller.getState().screen, "staff");
  assert.match(staffScreen(controller.getState()), /Finish your setup for this season/);
  controller.stop();
});

test("schedule: a viewer who becomes cleared stays on the Schedule", async () => {
  const store = scheduleStore({ clearance: UNCLEARED_VIEWER });
  const { controller } = build({ store, clock: SCHEDULE_NOW });
  await controller.start();
  await controller.openSchedule();
  store.nextClearance = { ...PREPARER_VIEWER };
  await controller.checkClearance();
  assert.equal(controller.getState().screen, "schedule");
  assert.match(staffScreen(controller.getState()), /<h1>Schedule<\/h1>/);
  controller.stop();
});

test("schedule: the sidebar order for an admin and for a preparer", async () => {
  const admin = build({ store: scheduleStore(), clock: SCHEDULE_NOW });
  await admin.controller.start();
  const adminHtml = staffScreen(admin.controller.getState());
  assert.deepEqual(navOrder(adminHtml), [
    "open-board",
    "open-cases",
    "open-volunteers",
    "open-schedule",
    "open-post-update",
    "open-season-settings",
    "open-notifications",
  ]);
  assert.match(
    sidebarNav(adminHtml),
    /Follow-ups[\s\S]*All cases[\s\S]*Volunteers[\s\S]*Schedule[\s\S]*Post an update[\s\S]*Season settings[\s\S]*Notifications/,
  );
  // No "My profile" nav link: My profile is main's account-row link.
  assert.doesNotMatch(sidebarNav(adminHtml), /open-my-profile|My profile/);
  assert.match(accountRow(adminHtml), /data-action="open-my-profile"[\s\S]*<span>My profile<\/span>/);
  admin.controller.stop();
  const preparer = build({ store: scheduleStore({ clearance: PREPARER_VIEWER }), clock: SCHEDULE_NOW });
  await preparer.controller.start();
  const preparerHtml = staffScreen(preparer.controller.getState());
  assert.deepEqual(navOrder(preparerHtml), ["open-board", "open-schedule", "open-notifications"]);
  assert.match(sidebarNav(preparerHtml), /Work board[\s\S]*Schedule[\s\S]*Notifications/);
  assert.doesNotMatch(sidebarNav(preparerHtml), /open-my-profile|My profile/);
  assert.match(accountRow(preparerHtml), /data-action="open-my-profile"/);
  preparer.controller.stop();
});

test("schedule: Add shift saves the drawer's values for the day on screen and closes it", async () => {
  const { store, controller } = await onSchedule();
  controller.openShiftDrawer(null);
  assert.equal(controller.getState().dialog, "shift");
  assert.equal(controller.getState().schedule.drawer.mode, "add");
  const result = await controller.saveShift({ volunteerId: "person-rowan", role: "preparer", startHour: "13", endHour: "15" });
  assert.deepEqual(result, { done: true, toast: null });
  const write = store.writes.at(-1);
  assert.equal(write.type, "saveShift");
  assert.equal(write.shiftId, null);
  assert.equal(write.revision, null);
  assert.deepEqual(write.shift, { volunteerId: "person-rowan", date: "2027-02-06", startHour: 13, endHour: 15, role: "preparer" });
  assert.ok(write.actionId);
  assert.equal(controller.getState().dialog, null);
  assert.equal(controller.getState().schedule.drawer, null);
  assert.equal(dayReads(store), 2);
  controller.stop();
});

test("schedule: picking a volunteer in the drawer offers their roles", async () => {
  const { controller } = await onSchedule();
  controller.openShiftDrawer(null);
  controller.editShiftDraft({ volunteerId: "person-rowan" });
  assert.equal(controller.getState().schedule.drawer.volunteerId, "person-rowan");
  assert.equal(controller.getState().schedule.drawer.role, "preparer");
  controller.stop();
});

test("schedule: editing sends the shift's revision", async () => {
  const { store, controller } = await onSchedule();
  controller.openShiftDrawer("shift-rowan");
  const drawer = controller.getState().schedule.drawer;
  assert.equal(drawer.mode, "edit");
  assert.equal(drawer.revision, 3);
  assert.equal(drawer.startHour, 10);
  await controller.saveShift({ role: "preparer", startHour: "10", endHour: "15" });
  const write = store.writes.at(-1);
  assert.equal(write.shiftId, "shift-rowan");
  assert.equal(write.revision, 3);
  assert.equal(write.shift.volunteerId, "person-rowan");
  assert.equal(write.shift.endHour, 15);
  controller.stop();
});

test("schedule: a CONFLICT on save re-reads the day and says the schedule was refreshed", async () => {
  const { store, controller } = await onSchedule();
  controller.openShiftDrawer("shift-rowan");
  store.failNextShift = shiftRefusal("CONFLICT");
  const reads = dayReads(store);
  const result = await controller.saveShift({ role: "preparer", startHour: "10", endHour: "14" });
  assert.deepEqual(result, { done: true, toast: "Someone changed this shift. The schedule has been refreshed." });
  assert.equal(dayReads(store), reads + 1);
  assert.equal(controller.getState().dialog, null);
  assert.equal(controller.getState().error, null);
  controller.stop();
});

test("schedule: a refused save says why in the drawer and keeps it open", async () => {
  const { store, controller } = await onSchedule();
  controller.openShiftDrawer("shift-rowan");
  store.failNextShift = shiftRefusal("VALIDATION", "OUTSIDE_SITE_HOURS");
  const result = await controller.saveShift({ role: "preparer", startHour: "10", endHour: "17" });
  assert.equal(result, null);
  const state = controller.getState();
  assert.equal(state.dialog, "shift");
  assert.equal(state.error.message, "The shift must stay inside site hours.");
  assert.equal(state.schedule.drawer.endHour, 17);
  assert.match(dialog(state), /The shift must stay inside site hours\./);
  controller.stop();
});

test("schedule: an end before the start is said without sending", async () => {
  const { store, controller } = await onSchedule();
  controller.openShiftDrawer(null);
  const writes = store.writes.length;
  assert.equal(await controller.saveShift({ volunteerId: "person-rowan", role: "preparer", startHour: "14", endHour: "12" }), null);
  assert.equal(store.writes.length, writes);
  assert.equal(controller.getState().error.message, "The shift must end after it starts.");
  controller.stop();
});

test("schedule: a drag-made shift saves like the drawer's, with the gesture's action id, and needs no drawer", async () => {
  const { store, controller } = await onSchedule();
  const draft = { volunteerId: "person-rowan", shiftId: null, revision: null, startHour: 14, endHour: 16, role: "preparer", date: "2027-02-06", actionId: "gesture-1" };
  const reads = dayReads(store);
  assert.deepEqual(await controller.saveShiftDrag(draft), { done: true, toast: null });
  const write = store.writes.at(-1);
  assert.equal(write.actionId, "gesture-1");
  assert.equal(write.shiftId, null);
  assert.deepEqual(write.shift, { volunteerId: "person-rowan", date: "2027-02-06", startHour: 14, endHour: 16, role: "preparer" });
  assert.equal(dayReads(store), reads + 1);
  controller.stop();
});

test("schedule: a drag resize sends the shift's id and revision", async () => {
  const { store, controller } = await onSchedule();
  await controller.saveShiftDrag({ volunteerId: "person-rowan", shiftId: "shift-rowan", revision: 3, startHour: 10, endHour: 15, role: "preparer", date: "2027-02-06", actionId: "gesture-2" });
  const write = store.writes.at(-1);
  assert.equal(write.shiftId, "shift-rowan");
  assert.equal(write.revision, 3);
  assert.equal(write.shift.endHour, 15);
  controller.stop();
});

test("schedule: a refused drag shows the refusal and reads the day again; a CONFLICT says it was refreshed", async () => {
  const { store, controller } = await onSchedule();
  const draft = { volunteerId: "person-rowan", shiftId: "shift-rowan", revision: 3, startHour: 10, endHour: 17, role: "preparer", date: "2027-02-06", actionId: "gesture-3" };
  store.failNextShift = shiftRefusal("VALIDATION", "OUTSIDE_SITE_HOURS");
  const reads = dayReads(store);
  assert.equal(await controller.saveShiftDrag(draft), null);
  assert.equal(controller.getState().error.message, "The shift must stay inside site hours.");
  assert.equal(dayReads(store), reads + 1);
  store.failNextShift = shiftRefusal("CONFLICT");
  const result = await controller.saveShiftDrag({ ...draft, endHour: 14, actionId: "gesture-4" });
  assert.deepEqual(result, { done: true, toast: "Someone changed this shift. The schedule has been refreshed." });
  controller.stop();
});

test("schedule: a drag is not sent on a non-admin day or while a drawer is open", async () => {
  const viewer = await onSchedule({ clearance: PREPARER_VIEWER });
  const draft = { volunteerId: "person-rowan", shiftId: null, revision: null, startHour: 14, endHour: 16, role: "preparer", date: "2027-02-06", actionId: "g" };
  assert.equal(await viewer.controller.saveShiftDrag(draft), null);
  assert.equal(viewer.store.writes.length, 0);
  viewer.controller.stop();
  const admin = await onSchedule();
  admin.controller.openShiftDrawer(null);
  assert.equal(await admin.controller.saveShiftDrag(draft), null);
  assert.equal(admin.store.writes.length, 0);
  admin.controller.stop();
});

test("schedule: a drag from another day sends nothing (the day changed mid-drag)", async () => {
  const { store, controller } = await onSchedule();
  const writes = store.writes.length;
  const draft = { volunteerId: "person-rowan", shiftId: "shift-rowan", revision: 3, startHour: 10, endHour: 15, role: "preparer", actionId: "gesture-5" };
  assert.equal(await controller.saveShiftDrag({ ...draft, date: "2027-02-05" }), null);
  assert.equal(await controller.saveShiftDrag(draft), null);
  assert.equal(store.writes.length, writes);
  assert.equal(controller.getState().busy, false);
  controller.stop();
});

test("schedule: Add shift with no volunteer chosen says so in the drawer without sending", async () => {
  const { store, controller } = await onSchedule();
  controller.openShiftDrawer(null);
  const writes = store.writes.length;
  assert.equal(await controller.saveShift({ role: "preparer", startHour: "10", endHour: "12" }), null);
  assert.equal(store.writes.length, writes);
  const state = controller.getState();
  assert.equal(state.dialog, "shift");
  assert.equal(state.error.message, "Choose a volunteer.");
  assert.match(dialog(state), /Choose a volunteer\./);
  controller.stop();
});

test("schedule: a lost answer is sent again with the same action id", async () => {
  const { store, controller } = await onSchedule();
  controller.openShiftDrawer(null);
  store.failNextShift = shiftRefusal("OFFLINE");
  const values = { volunteerId: "person-rowan", role: "preparer", startHour: "13", endHour: "15" };
  assert.equal(await controller.saveShift(values), null);
  const first = store.writes.at(-1).actionId;
  await controller.saveShift(values);
  assert.equal(store.writes.at(-1).actionId, first);
  controller.stop();
});

test("schedule: Remove shift asks first, then removes at the shift's revision", async () => {
  const { store, controller } = await onSchedule();
  controller.openShiftDrawer("shift-rowan");
  controller.openDialog("remove-shift", { shiftId: "shift-rowan" });
  assert.match(dialog(controller.getState()), /Remove Rowan Diaz&#39;s shift\?/);
  // Keeping it goes back to the drawer.
  controller.closeDialog();
  assert.equal(controller.getState().dialog, "shift");
  controller.openDialog("remove-shift", { shiftId: "shift-rowan" });
  const result = await controller.removeShift("shift-rowan");
  assert.deepEqual(result, { done: true, toast: null });
  const write = store.writes.at(-1);
  assert.equal(write.type, "removeShift");
  assert.equal(write.shiftId, "shift-rowan");
  assert.equal(write.revision, 3);
  assert.equal(controller.getState().dialog, null);
  assert.equal(controller.getState().schedule.drawer, null);
  controller.stop();
});

test("schedule: a CONFLICT on remove re-reads and says so", async () => {
  const { store, controller } = await onSchedule();
  controller.openShiftDrawer("shift-rowan");
  controller.openDialog("remove-shift", { shiftId: "shift-rowan" });
  store.failNextShift = shiftRefusal("CONFLICT");
  const reads = dayReads(store);
  const result = await controller.removeShift("shift-rowan");
  assert.equal(result.toast, "Someone changed this shift. The schedule has been refreshed.");
  assert.equal(dayReads(store), reads + 1);
  assert.equal(controller.getState().dialog, null);
  controller.stop();
});

test("schedule: a preparer cannot open the drawer", async () => {
  const { controller } = await onSchedule({ clearance: PREPARER_VIEWER });
  controller.openShiftDrawer("shift-rowan");
  assert.equal(controller.getState().dialog, null);
  controller.stop();
});

test("schedule: a shifts or schedule_settings change re-reads the open day", async () => {
  const { store, controller } = await onSchedule();
  for (const table of ["shifts", "schedule_settings"]) {
    const reads = dayReads(store);
    await store.handlers.onChange({ table, eventType: "UPDATE", id: "x" });
    assert.equal(dayReads(store), reads + 1, table);
  }
  // Not on the Schedule: nothing is read.
  controller.navigate("staff");
  const reads = dayReads(store);
  await store.handlers.onChange({ table: "shifts", eventType: "INSERT", id: "y" });
  assert.equal(dayReads(store), reads);
  controller.stop();
});

test("schedule: focus re-reads the open day", async () => {
  const { store, controller, events } = await onSchedule();
  const reads = dayReads(store);
  await events.emit("focus");
  assert.equal(dayReads(store), reads + 1);
  assert.equal(controller.getState().schedule.date, "2027-02-06");
  controller.stop();
});

test("schedule: a failed first read says so", async () => {
  const store = scheduleStore();
  store.scheduleDay = async () => {
    store.calls.push("scheduleDay");
    throw shiftRefusal("OFFLINE");
  };
  const { controller } = build({ store, clock: SCHEDULE_NOW });
  await controller.start();
  await controller.openSchedule();
  assert.equal(controller.getState().lists.schedule, "failed");
  assert.match(staffScreen(controller.getState()), /The schedule couldn&#39;t load\./);
  controller.stop();
});

test("schedule: an uncleared viewer on the Schedule follows shift changes live and reads no case", async () => {
  const store = scheduleStore({ clearance: UNCLEARED_VIEWER });
  const { controller } = build({ store, clock: SCHEDULE_NOW });
  await controller.start();
  // On the setup screen: no channel.
  assert.equal(store.subscriptions, 0);
  assert.equal(store.handlers, null);
  await controller.openSchedule();
  assert.equal(store.subscriptions, 1);
  const reads = dayReads(store);
  await store.handlers.onChange({ table: "shifts", eventType: "INSERT", id: "s-new" });
  assert.equal(dayReads(store), reads + 1);
  await store.handlers.onChange({ table: "schedule_settings", eventType: "UPDATE", id: "w1" });
  assert.equal(dayReads(store), reads + 2);
  // Anything else does nothing: no list, no case, no workspace.
  const calls = store.calls.length;
  for (const table of ["cases", "workspaces", "assistance_items", "posted_updates", "case_labels"])
    await store.handlers.onChange({ table, eventType: "UPDATE", id: "x", caseId: "case-a" });
  assert.deepEqual(store.calls.slice(calls), []);
  assert.equal(store.calls.includes("listCases"), false);
  assert.equal(store.calls.includes("getWorkspace"), false);
  // Leaving the Schedule releases the channel; coming back opens one.
  controller.navigate("staff");
  assert.equal(store.handlers, null);
  assert.equal(store.released, 1);
  await controller.openSchedule();
  assert.equal(store.subscriptions, 2);
  controller.stop();
});

test("schedule: an uncleared viewer restored on the Schedule gets the channel; losing the viewer flag releases it", async () => {
  const sessionStorage = fakeSession();
  const seed = build({ store: scheduleStore({ clearance: UNCLEARED_VIEWER }), sessionStorage, clock: SCHEDULE_NOW });
  await seed.controller.start();
  await seed.controller.openSchedule();
  seed.controller.stop();
  const store = scheduleStore({ clearance: UNCLEARED_VIEWER });
  const { controller } = build({ store, sessionStorage, clock: SCHEDULE_NOW });
  await controller.start();
  assert.equal(controller.getState().screen, "schedule");
  assert.equal(store.subscriptions, 1);
  store.nextClearance = { ...UNCLEARED_VIEWER, scheduleViewer: false };
  await controller.checkClearance();
  assert.equal(controller.getState().screen, "staff");
  assert.equal(store.handlers, null);
  controller.stop();
});

test("schedule: an uncleared viewer who becomes cleared on the Schedule keeps one channel", async () => {
  const store = scheduleStore({ clearance: UNCLEARED_VIEWER });
  const { controller } = build({ store, clock: SCHEDULE_NOW });
  await controller.start();
  await controller.openSchedule();
  assert.equal(store.subscriptions, 1);
  store.nextClearance = { ...PREPARER_VIEWER };
  await controller.checkClearance();
  assert.equal(controller.getState().screen, "schedule");
  assert.equal(store.subscriptions, 1);
  assert.equal(store.released, 0);
  // Now cleared, the channel is the work's: a case change reads the list.
  await store.handlers.onChange({ table: "cases", eventType: "UPDATE", id: "case-a", caseId: "case-a" });
  assert.ok(store.calls.includes("listCases"));
  controller.stop();
});

test("schedule: signing out releases an uncleared viewer's Schedule channel", async () => {
  const store = scheduleStore({ clearance: UNCLEARED_VIEWER });
  const { controller } = build({ store, clock: SCHEDULE_NOW });
  await controller.start();
  await controller.openSchedule();
  assert.equal(store.subscriptions, 1);
  await controller.signOut();
  assert.equal(store.handlers, null);
  assert.equal(store.released, 1);
  controller.stop();
});

// ---------------------------------------------------------------------------
// My profile (change add-my-profile, design D9)
// ---------------------------------------------------------------------------

const MY_PROFILE_CONFLICT = "Someone else changed these details. Here they are now.";
const profileAnswer = () => ({
  personId: "person-riley",
  name: "Riley Park",
  email: "riley.park@example.test",
  phone: "215-555-0110",
  works: "in_person",
  languages: ["english"],
  otherLanguage: null,
  usualDays: ["tue"],
  revision: 6,
  accountStatus: "active",
  roles: ["preparer"],
  certificates: ["vsc", "basic"],
  form13615: null,
  uploadUrl: "https://example.org/upload",
  siteCoordinatorName: "Sam",
});
const PROFILE_VALUES = Object.freeze({
  name: "Riley Vale",
  phone: "215-555-0142",
  works: "remote",
  languages: ["english", "other"],
  otherLanguage: "Tagalog",
  usualDays: ["mon", "sat"],
});
// A cleared Preparer's staff store with the two My profile calls and the
// upload send. `failNextProfile` makes the next save reject; `loseNextProfile`
// lands it and then rejects OFFLINE, as a reply lost on the way back would.
// A repeat of a landed action id answers from its receipt.
const profileStore = (overrides = {}) => {
  const people = [{ id: "person-riley", name: "Riley Park", capabilities: ["prepare"] }];
  const store = staffStore({ people, clearance: { ...PREPARER_CLEARED }, ...overrides });
  store.profile = profileAnswer();
  store.failNextProfile = null;
  store.loseNextProfile = false;
  store.profileReceipts = new Map();
  store.getMyProfile = async () => {
    store.calls.push("getMyProfile");
    return structuredClone(store.profile);
  };
  store.saveMyProfile = async (request) => {
    store.calls.push("saveMyProfile");
    store.writes.push({ type: "saveMyProfile", ...request });
    if (store.profileReceipts.has(request.actionId)) return store.profileReceipts.get(request.actionId);
    if (store.failNextProfile) {
      const error = store.failNextProfile;
      store.failNextProfile = null;
      throw error;
    }
    store.profile = { ...store.profile, ...request.profile, revision: store.profile.revision + 1 };
    people[0] = { ...people[0], name: request.profile.name };
    const answer = { actionId: request.actionId, personId: "person-riley", revision: store.profile.revision };
    store.profileReceipts.set(request.actionId, answer);
    if (store.loseNextProfile) {
      store.loseNextProfile = false;
      throw Object.assign(new Error("offline"), { code: "OFFLINE" });
    }
    return answer;
  };
  store.markUploadSent = async (request) => {
    store.calls.push("markUploadSent");
    store.writes.push({ type: "markUploadSent", ...request });
    store.profile = { ...store.profile, form13615: { sentAt: "2026-11-20T15:00:00Z", reviewedAt: null, reviewReason: null } };
    return { actionId: request.actionId, document: request.document, sentAt: "2026-11-20T15:00:00Z" };
  };
  return store;
};
const profileReads = (store) => callCount(store, "getMyProfile");

async function onMyProfile(overrides = {}, options = {}) {
  const store = profileStore(overrides);
  const built = build({ store, ...options });
  await built.controller.start();
  await built.controller.navigate("my-profile");
  return { store, ...built };
}

test("navigate to my-profile reads the profile", async () => {
  const { store, controller } = await onMyProfile();
  const state = controller.getState();
  assert.equal(state.screen, "my-profile");
  assert.equal(state.lists.myProfile, "ready");
  assert.equal(state.myProfile.revision, 6);
  assert.equal(state.myProfile.name, "Riley Park");
  assert.equal(profileReads(store), 1);
  controller.stop();
});

// ---- My profile's "Your shifts this week" (change add-volunteer-schedule, D8) ----

// Riley's week, as `vitally_my_shifts()` answers it. `failNextShifts` makes
// the next read reject.
const myWeek = () => ({
  weekStart: "2027-02-01",
  weekEnd: "2027-02-07",
  shifts: [{ shiftId: "shift-tue", date: "2027-02-02", startHour: 17, endHour: 20, role: "preparer" }],
});
const shiftsStore = (overrides = {}) => {
  const store = profileStore(overrides);
  store.week = myWeek();
  store.failNextShifts = null;
  store.myShifts = async () => {
    store.calls.push("myShifts");
    const error = store.failNextShifts;
    store.failNextShifts = null;
    if (error) throw error;
    return structuredClone(store.week);
  };
  return store;
};
const shiftsReads = (store) => callCount(store, "myShifts");
async function onMyShifts(overrides = {}) {
  const store = shiftsStore(overrides);
  const built = build({ store, clock: SCHEDULE_NOW });
  await built.controller.start();
  await built.controller.navigate("my-profile");
  return { store, ...built };
}

test("my shifts: opening My profile reads the week and draws it in main's page", async () => {
  const { store, controller } = await onMyShifts();
  const state = controller.getState();
  assert.equal(shiftsReads(store), 1);
  assert.equal(profileReads(store), 1);
  assert.equal(state.lists.myShifts, "ready");
  assert.deepEqual(state.myShifts, myWeek());
  const html = staffScreen(state);
  assert.match(html, /<form id="my-profile-form"/);
  assert.match(html, /Your shifts this week/);
  assert.match(html, /<li>Tue, Feb 2 · 5 pm – 8 pm · Preparer<\/li>/);
  controller.stop();
});

test("my shifts: focus re-reads them on My profile, and not elsewhere", async () => {
  const { store, controller, events } = await onMyShifts();
  const reads = shiftsReads(store);
  await events.emit("focus");
  assert.equal(shiftsReads(store), reads + 1);
  controller.navigate("staff");
  await events.emit("focus");
  assert.equal(shiftsReads(store), reads + 1);
  controller.stop();
});

test("my shifts: a shifts change re-reads them, not main's profile; a site hours change reads neither", async () => {
  const { store, controller } = await onMyShifts();
  const shifts = shiftsReads(store);
  const profiles = profileReads(store);
  store.week = {
    ...myWeek(),
    shifts: [...myWeek().shifts, { shiftId: "shift-thu", date: "2027-02-04", startHour: 10, endHour: 12, role: "preparer" }],
  };
  await store.handlers.onChange({ table: "shifts", eventType: "INSERT", id: "shift-thu" });
  assert.equal(shiftsReads(store), shifts + 1);
  assert.equal(profileReads(store), profiles);
  assert.match(staffScreen(controller.getState()), /Thu, Feb 4 · 10 am – 12 pm · Preparer/);
  await store.handlers.onChange({ table: "schedule_settings", eventType: "UPDATE", id: "w1" });
  assert.equal(shiftsReads(store), shifts + 1);
  assert.equal(profileReads(store), profiles);
  // Off My profile, a shift change does not read them.
  controller.navigate("staff");
  await store.handlers.onChange({ table: "shifts", eventType: "UPDATE", id: "shift-thu" });
  assert.equal(shiftsReads(store), shifts + 1);
  controller.stop();
});

test("my shifts: a failed read says so in the section only, and main's page still works", async () => {
  const store = shiftsStore();
  store.failNextShifts = Object.assign(new Error("offline"), { code: "OFFLINE" });
  const { controller } = build({ store, clock: SCHEDULE_NOW });
  await controller.start();
  await controller.navigate("my-profile");
  const state = controller.getState();
  assert.equal(state.lists.myShifts, "failed");
  assert.equal(state.lists.myProfile, "ready");
  assert.equal(state.error, null);
  const html = staffScreen(state);
  assert.match(html, /<form id="my-profile-form"/);
  assert.match(html, /Your shifts couldn(?:'|&#39;)t load\./);
  // The next read that lands draws them; a later failure keeps them.
  await controller.navigate("my-profile");
  assert.equal(controller.getState().lists.myShifts, "ready");
  store.failNextShifts = Object.assign(new Error("offline"), { code: "OFFLINE" });
  await store.handlers.onChange({ table: "shifts", eventType: "UPDATE", id: "shift-tue" });
  assert.equal(controller.getState().lists.myShifts, "ready");
  assert.match(staffScreen(controller.getState()), /Tue, Feb 2 · 5 pm – 8 pm · Preparer/);
  controller.stop();
});

test("my shifts: an uncleared viewer has no My profile and no shifts read, and holds the channel only on the Schedule", async () => {
  const store = shiftsStore({ clearance: { ...UNCLEARED_VIEWER } });
  store.scheduleDay = async (date) => {
    store.calls.push("scheduleDay");
    return scheduleAnswer(date, false);
  };
  const { controller, events } = build({ store, clock: SCHEDULE_NOW });
  await controller.start();
  await controller.navigate("my-profile");
  assert.equal(controller.getState().screen, "staff");
  assert.doesNotMatch(staffScreen(controller.getState()), /open-my-profile/);
  assert.equal(store.subscriptions, 0);
  await controller.openSchedule();
  assert.equal(store.subscriptions, 1);
  const days = dayReads(store);
  await store.handlers.onChange({ table: "shifts", eventType: "INSERT", id: "s-new" });
  assert.equal(dayReads(store), days + 1);
  await events.emit("focus");
  assert.equal(shiftsReads(store), 0);
  assert.equal(profileReads(store), 0);
  controller.navigate("staff");
  assert.equal(store.handlers, null);
  controller.stop();
});

// ---------------------------------------------------------------------------
// The site hours card (change add-volunteer-schedule, Task 9).
// ---------------------------------------------------------------------------

// ---- the site hours card ----

const siteSchedule = () => ({
  siteHours: { 6: { open: 10, close: 16 } },
  targets: { preparersNeeded: 2, reviewersNeeded: 1, onSiteNeeded: 1 },
  revision: 5,
});
const hoursStore = (overrides = {}) => {
  const store = settingsStore(overrides);
  store.settings = { ...store.settings, schedule: siteSchedule() };
  store.failNextHours = null;
  store.saveScheduleSettings = async (request) => {
    store.calls.push("saveScheduleSettings");
    store.writes.push({ type: "saveScheduleSettings", ...request });
    const error = store.failNextHours;
    store.failNextHours = null;
    if (error) throw error;
    const schedule = { ...request.settings, revision: store.settings.schedule.revision + 1 };
    store.settings = { ...store.settings, schedule };
    return schedule;
  };
  return store;
};
const WHOLE_SETTINGS = Object.freeze({
  siteHours: { 2: { open: 17, close: 20 }, 6: { open: 10, close: 16 } },
  targets: { preparersNeeded: 3, reviewersNeeded: 1, onSiteNeeded: 0 },
});

async function onHours(overrides = {}) {
  const store = hoursStore(overrides);
  const built = build({ store });
  await built.controller.start();
  built.controller.navigate("office-settings");
  await built.controller.loadSeasonSettings();
  return { store, ...built };
}

test("site hours: Save sends the whole settings at the revision read, and reads the page again", async () => {
  const { store, controller } = await onHours();
  const reads = settingsReads(store);
  const text = await controller.saveScheduleSettings(structuredClone(WHOLE_SETTINGS));
  assert.equal(text, "Site hours saved");
  const write = store.writes.find((entry) => entry.type === "saveScheduleSettings");
  assert.deepEqual(write.settings, WHOLE_SETTINGS);
  assert.equal(write.revision, 5);
  assert.ok(write.actionId);
  assert.equal(settingsReads(store), reads + 1);
  assert.equal(controller.getState().seasonSettings.schedule.revision, 6);
  controller.stop();
});

test("site hours: a VT007 on a day names that weekday's hours; on a target, that target", async () => {
  const { store, controller } = await onHours();
  store.failNextHours = settingsRefusal("VALIDATION", "VALIDATION", "siteHours.6");
  assert.equal(await controller.saveScheduleSettings(structuredClone(WHOLE_SETTINGS)), null);
  assert.deepEqual(controller.getState().seasonSettingsUi.fieldErrors, { "siteHours.6": "Saturday must close after it opens." });
  assert.equal(controller.getState().error, null);
  assert.match(staffScreen(controller.getState()), /Saturday must close after it opens\./);
  store.failNextHours = settingsRefusal("VALIDATION", "VALIDATION", "reviewersNeeded");
  await controller.saveScheduleSettings(structuredClone(WHOLE_SETTINGS));
  assert.deepEqual(controller.getState().seasonSettingsUi.fieldErrors, { reviewersNeeded: "Enter a whole number from 0 to 9." });
  controller.stop();
});

test("site hours: a CONFLICT re-reads and says so in the card; the next save is at the new revision", async () => {
  const { store, controller } = await onHours();
  store.settings = { ...store.settings, schedule: { ...siteSchedule(), revision: 8 } };
  store.failNextHours = settingsRefusal("CONFLICT");
  const reads = settingsReads(store);
  assert.equal(await controller.saveScheduleSettings(structuredClone(WHOLE_SETTINGS)), null);
  assert.equal(settingsReads(store), reads + 1);
  assert.deepEqual(controller.getState().seasonSettingsUi.notice, {
    place: "site-hours",
    text: "Someone else changed these settings. Check them and save again.",
  });
  await controller.saveScheduleSettings(structuredClone(WHOLE_SETTINGS));
  assert.equal(store.writes.at(-1).revision, 8);
  controller.stop();
});

test("site hours: a schedule_settings change re-reads an open Season settings", async () => {
  const { store, controller } = await onHours();
  const reads = settingsReads(store);
  await store.handlers.onChange({ table: "schedule_settings", eventType: "UPDATE", id: "w1" });
  assert.equal(settingsReads(store), reads + 1);
  controller.navigate("staff");
  await store.handlers.onChange({ table: "schedule_settings", eventType: "UPDATE", id: "w1" });
  assert.equal(settingsReads(store), reads + 1);
  controller.stop();
});

// ---- Drafts keep their base revision (ruling R13) ----

test("site hours: an edit begun at revision N saves at N after a live re-read moved the page to N+1, and the CONFLICT re-reads", async () => {
  const { store, controller } = await onHours();
  controller.beginSiteHoursEdit();
  // Another coordinator saved: the live change moves this page to 6.
  store.settings = { ...store.settings, schedule: { ...siteSchedule(), revision: 6 } };
  await store.handlers.onChange({ table: "schedule_settings", eventType: "UPDATE", id: "w1" });
  assert.equal(controller.getState().seasonSettings.schedule.revision, 6);
  store.failNextHours = settingsRefusal("CONFLICT");
  const reads = settingsReads(store);
  assert.equal(await controller.saveScheduleSettings(structuredClone(WHOLE_SETTINGS)), null);
  assert.equal(store.writes.at(-1).revision, 5);
  assert.equal(settingsReads(store), reads + 1);
  assert.equal(controller.getState().seasonSettingsUi.notice?.place, "site-hours");
  // The CONFLICT cleared the base: the next edit starts at the revision on screen.
  controller.beginSiteHoursEdit();
  await controller.saveScheduleSettings(structuredClone(WHOLE_SETTINGS));
  assert.equal(store.writes.at(-1).revision, 6);
  controller.stop();
});

test("site hours: with no concurrent change a save sends the current revision; the base clears after a save and on leaving", async () => {
  const { store, controller } = await onHours();
  controller.beginSiteHoursEdit();
  assert.equal(await controller.saveScheduleSettings(structuredClone(WHOLE_SETTINGS)), "Site hours saved");
  assert.equal(store.writes.at(-1).revision, 5);
  // Saved: the next edit starts at the revision now read.
  controller.beginSiteHoursEdit();
  await controller.saveScheduleSettings(structuredClone(WHOLE_SETTINGS));
  assert.equal(store.writes.at(-1).revision, 6);
  // An edit left behind on another screen is forgotten.
  controller.beginSiteHoursEdit();
  store.settings = { ...store.settings, schedule: { ...store.settings.schedule, revision: 9 } };
  controller.navigate("staff");
  controller.navigate("office-settings");
  await controller.loadSeasonSettings();
  await controller.saveScheduleSettings(structuredClone(WHOLE_SETTINGS));
  assert.equal(store.writes.at(-1).revision, 9);
  controller.stop();
});

test("my-profile: a failed first read marks it failed", async () => {
  const store = profileStore();
  store.getMyProfile = async () => {
    store.calls.push("getMyProfile");
    throw Object.assign(new Error("offline"), { code: "OFFLINE" });
  };
  const { controller } = build({ store });
  await controller.start();
  await controller.navigate("my-profile");
  const state = controller.getState();
  assert.equal(state.lists.myProfile, "failed");
  assert.equal(state.myProfile, null);
  assert.equal(state.error.code, "OFFLINE");
  controller.stop();
});

test("an uncleared window cannot open my-profile", async () => {
  const store = profileStore({ clearance: { ...UNCLEARED_VOLUNTEER } });
  const { controller } = build({ store });
  await controller.start();
  await controller.navigate("my-profile");
  assert.equal(controller.getState().screen, "staff");
  assert.equal(profileReads(store), 0);
  controller.stop();
});

test("an uncleared window restored on my-profile lands on its home", async () => {
  const sessionStorage = fakeSession();
  const seed = build({ store: profileStore(), sessionStorage });
  await seed.controller.start();
  await seed.controller.navigate("my-profile");
  seed.controller.stop();
  const store = profileStore({ clearance: { ...UNCLEARED_VOLUNTEER } });
  const { controller } = build({ store, sessionStorage });
  await controller.start();
  assert.equal(controller.getState().screen, "staff");
  assert.equal(profileReads(store), 0);
  controller.stop();
});

test("a cleared window restored on my-profile reads it", async () => {
  const sessionStorage = fakeSession();
  const seed = build({ store: profileStore(), sessionStorage });
  await seed.controller.start();
  await seed.controller.navigate("my-profile");
  seed.controller.stop();
  const store = profileStore();
  const { controller } = build({ store, sessionStorage });
  await controller.start();
  assert.equal(controller.getState().screen, "my-profile");
  assert.equal(controller.getState().lists.myProfile, "ready");
  assert.equal(profileReads(store), 1);
  controller.stop();
});

test("saveMyProfile sends the read's revision and re-reads the profile and people", async () => {
  const { store, controller } = await onMyProfile({}, { newActionId: () => "action-profile" });
  const reads = profileReads(store);
  const people = callCount(store, "listPeople");
  const checks = callCount(store, "getClearance");
  const text = await controller.saveMyProfile({ ...PROFILE_VALUES, name: "  Riley Vale ", extra: "dropped" });
  assert.equal(text, "Profile saved");
  assert.deepEqual(store.writes.at(-1), {
    type: "saveMyProfile",
    actionId: "action-profile",
    expectedRevision: 6,
    profile: { ...PROFILE_VALUES },
  });
  const state = controller.getState();
  assert.equal(profileReads(store), reads + 1);
  assert.equal(state.myProfile.revision, 7);
  assert.equal(callCount(store, "listPeople"), people + 1);
  assert.equal(state.people.find((person) => person.id === "person-riley").name, "Riley Vale");
  assert.ok(callCount(store, "getClearance") > checks, "the clearance is asked again");
  assert.equal(state.busy, false);
  assert.equal(state.error, null);
  controller.stop();
});

test("saveMyProfile sends no other-language name unless Other is among the languages", async () => {
  const { store, controller } = await onMyProfile();
  await controller.saveMyProfile({ ...PROFILE_VALUES, languages: ["english"], otherLanguage: "Tagalog" });
  assert.equal(store.writes.at(-1).profile.otherLanguage, null);
  assert.deepEqual(store.writes.at(-1).profile.languages, ["english"]);
  controller.stop();
});

test("saveMyProfile sends an empty phone and other language as null", async () => {
  const { store, controller } = await onMyProfile();
  await controller.saveMyProfile({ ...PROFILE_VALUES, phone: "  ", languages: ["english"], otherLanguage: "" });
  const { profile } = store.writes.at(-1);
  assert.equal(profile.phone, null);
  assert.equal(profile.otherLanguage, null);
  assert.deepEqual(Object.keys(profile).sort(), ["languages", "name", "otherLanguage", "phone", "usualDays", "works"]);
  controller.stop();
});

test("saveMyProfile retries a lost save with the same action id", async () => {
  let next = 0;
  const { store, controller } = await onMyProfile({}, { newActionId: () => `action-${(next += 1)}` });
  store.loseNextProfile = true;
  assert.equal(await controller.saveMyProfile(PROFILE_VALUES), null);
  assert.equal(controller.getState().error.code, "OFFLINE");
  const first = store.writes.at(-1);
  assert.equal(await controller.saveMyProfile(PROFILE_VALUES), "Profile saved");
  const again = store.writes.at(-1);
  assert.equal(again.actionId, first.actionId);
  assert.equal(again.expectedRevision, first.expectedRevision);
  assert.deepEqual(again.profile, first.profile);
  // Changed values are a new save, with a new action id.
  await controller.saveMyProfile({ ...PROFILE_VALUES, phone: "215-555-0177" });
  assert.notEqual(store.writes.at(-1).actionId, first.actionId);
  assert.equal(store.writes.at(-1).expectedRevision, 7);
  controller.stop();
});

test("a CONFLICT re-reads and says so", async () => {
  const { store, controller } = await onMyProfile();
  store.profile = { ...store.profile, name: "Riley Q. Park", revision: 9 };
  store.failNextProfile = Object.assign(new Error("stale"), { code: "CONFLICT" });
  const reads = profileReads(store);
  assert.equal(await controller.saveMyProfile(PROFILE_VALUES), null);
  const state = controller.getState();
  assert.equal(state.error.code, "CONFLICT");
  assert.equal(state.error.message, MY_PROFILE_CONFLICT);
  assert.equal(profileReads(store), reads + 1);
  assert.equal(state.myProfile.revision, 9);
  assert.equal(state.myProfile.name, "Riley Q. Park");
  assert.equal(state.busy, false);
  // The next save sends the revision just read.
  await controller.saveMyProfile(PROFILE_VALUES);
  assert.equal(store.writes.at(-1).expectedRevision, 9);
  controller.stop();
});

test("an admin's edit between the form and Save is a CONFLICT even after a refresh", async () => {
  const { store, controller } = await onMyProfile();
  assert.equal(controller.getState().myProfile.revision, 6);
  // An admin saves the volunteer in the Roster: 7.
  store.profile = { ...store.profile, name: "Riley Q. Park", phone: "215-555-0199", revision: 7 };
  store.saveMyProfile = (save => async (request) => {
    if (request.expectedRevision !== store.profile.revision) {
      store.writes.push({ type: "saveMyProfile", ...request });
      throw Object.assign(new Error("stale"), { code: "CONFLICT" });
    }
    return save(request);
  })(store.saveMyProfile);
  // The page refreshes on focus, then the volunteer presses Save.
  await controller.refresh();
  assert.equal(controller.getState().myProfile.revision, 7);
  assert.equal(await controller.saveMyProfile(PROFILE_VALUES), null);
  assert.equal(store.writes.at(-1).expectedRevision, 6);
  const state = controller.getState();
  assert.equal(state.error.code, "CONFLICT");
  assert.equal(state.error.message, MY_PROFILE_CONFLICT);
  assert.equal(store.profile.name, "Riley Q. Park");
  assert.equal(store.profile.phone, "215-555-0199");
  // The page now shows the admin's values; a save from them lands.
  assert.equal(await controller.saveMyProfile(PROFILE_VALUES), "Profile saved");
  assert.equal(store.writes.at(-1).expectedRevision, 7);
  controller.stop();
});

test("the re-read after I've uploaded it does not move the revision Save sends", async () => {
  const { store, controller } = await onMyProfile();
  store.profile = { ...store.profile, revision: 7 };
  await controller.markUploadSent("form13615");
  assert.equal(controller.getState().myProfile.revision, 7);
  await controller.saveMyProfile(PROFILE_VALUES);
  assert.equal(store.writes.filter((write) => write.type === "saveMyProfile").at(-1).expectedRevision, 6);
  controller.stop();
});

test("a landed save moves the revision Save sends next", async () => {
  const { store, controller } = await onMyProfile();
  assert.equal(await controller.saveMyProfile(PROFILE_VALUES), "Profile saved");
  await controller.refresh();
  assert.equal(await controller.saveMyProfile({ ...PROFILE_VALUES, phone: "215-555-0177" }), "Profile saved");
  assert.equal(store.writes.at(-1).expectedRevision, 7);
  controller.stop();
});

test("a refused save keeps the typed values", async () => {
  const { store, controller } = await onMyProfile();
  const shown = controller.getState().myProfile;
  store.failNextProfile = Object.assign(new Error("bad"), {
    code: "VALIDATION",
    cause: { message: "VALIDATION", details: "name" },
  });
  const reads = profileReads(store);
  assert.equal(await controller.saveMyProfile(PROFILE_VALUES), null);
  const state = controller.getState();
  assert.equal(state.error.code, "VALIDATION");
  assert.equal(state.busy, false);
  // What the page drew stays: the form keeps what was typed (app.mjs drafts).
  assert.equal(profileReads(store), reads);
  assert.deepEqual(state.myProfile, shown);
  assert.equal(state.screen, "my-profile");
  controller.stop();
});

test("an empty name is said with the drawer's sentence and nothing is sent", async () => {
  const { store, controller } = await onMyProfile();
  const shown = controller.getState().myProfile;
  const writes = store.writes.length;
  assert.equal(await controller.saveMyProfile({ ...PROFILE_VALUES, name: "   " }), null);
  const state = controller.getState();
  assert.equal(state.error.code, "VALIDATION");
  assert.equal(state.error.message, "Enter a name.");
  assert.equal(store.writes.length, writes);
  assert.equal(state.busy, false);
  assert.deepEqual(state.myProfile, shown);
  // A corrected form saves, and the sentence goes.
  assert.equal(await controller.saveMyProfile(PROFILE_VALUES), "Profile saved");
  assert.equal(controller.getState().error, null);
  controller.stop();
});

test("Other ticked with no language named is said and nothing is sent", async () => {
  const { store, controller } = await onMyProfile();
  const writes = store.writes.length;
  assert.equal(
    await controller.saveMyProfile({ ...PROFILE_VALUES, languages: ["english", "other"], otherLanguage: " " }),
    null,
  );
  assert.equal(controller.getState().error.message, "Name the other language.");
  assert.equal(
    await controller.saveMyProfile({ ...PROFILE_VALUES, languages: ["other"], otherLanguage: "x".repeat(41) }),
    null,
  );
  assert.equal(controller.getState().error.message, "Name the other language in 40 characters or fewer.");
  assert.equal(
    await controller.saveMyProfile({ ...PROFILE_VALUES, phone: "5".repeat(31) }),
    null,
  );
  assert.equal(controller.getState().error.message, "Enter a phone number of 30 characters or fewer.");
  assert.equal(store.writes.length, writes);
  controller.stop();
});

test("losing clearance on my-profile shows the setup screen", async () => {
  const { store, controller } = await onMyProfile();
  store.nextClearance = { ...UNCLEARED_VOLUNTEER };
  await controller.checkClearance();
  const state = controller.getState();
  assert.equal(state.principal.clearance.cleared, false);
  assert.equal(state.screen, "staff");
  assert.match(staffScreen(state), /Finish your setup for this season/);
  controller.stop();
});

test("markUploadSent on my-profile re-reads the profile", async () => {
  const { store, controller } = await onMyProfile();
  const reads = profileReads(store);
  assert.equal(await controller.markUploadSent("form13615"), true);
  assert.equal(profileReads(store), reads + 1);
  assert.equal(controller.getState().myProfile.form13615.sentAt, "2026-11-20T15:00:00Z");
  controller.stop();
});

test("markUploadSent elsewhere does not read the profile", async () => {
  const store = profileStore();
  const { controller } = build({ store });
  await controller.start();
  await controller.markUploadSent("form13615");
  assert.equal(profileReads(store), 0);
  controller.stop();
});

test("the profile is re-read on focus while on my-profile", async () => {
  const { store, controller, events } = await onMyProfile();
  const reads = profileReads(store);
  await events.emit("focus");
  assert.equal(profileReads(store), reads + 1);
  controller.navigate("staff");
  await events.emit("focus");
  assert.equal(profileReads(store), reads + 1);
  controller.stop();
});

test("signing out forgets the profile", async () => {
  const { controller } = await onMyProfile();
  await controller.signOut();
  const state = controller.getState();
  assert.equal(state.myProfile, null);
  assert.equal(state.lists.myProfile, "loading");
  controller.stop();
});

test("saveVolunteer sends usualDays when the values carry them", async () => {
  const store = rosterStore();
  const built = build({ store });
  await built.controller.start();
  built.controller.navigate("office-volunteers");
  await built.controller.loadVolunteers();
  built.controller.openDialog("volunteer", { volunteerId: "v-1" });
  assert.equal(await built.controller.saveVolunteer({ ...VOLUNTEER_PAYLOAD, usualDays: ["mon", "fri"] }), true);
  assert.deepEqual(store.writes.at(-1).volunteer.usualDays, ["mon", "fri"]);
  assert.equal(await built.controller.saveVolunteer(VOLUNTEER_PAYLOAD), true);
  assert.equal("usualDays" in store.writes.at(-1).volunteer, false);
  built.controller.stop();
});

// Returning volunteers (change add-returning-volunteers-and-roster-csv)
const EARLIER_NADIA = Object.freeze({
  id: "e-1", name: "Nadia Kerr", email: "nadia@example.org", phone: null, works: "remote",
  languages: ["english"], otherLanguage: null, usualDays: ["tue"], revision: "7", hasSignIn: false, lastSeason: true,
});
const earlierRoster = async (store) => {
  store.earlier = [{ ...EARLIER_NADIA }];
  const ids = ["action-1", "action-2"];
  const built = build({ store, newActionId: () => ids.shift() });
  await built.controller.start();
  built.controller.navigate("office-volunteers");
  await built.controller.loadVolunteers();
  return built.controller;
};
const earlierReads = (store) => store.calls.filter((entry) => entry === "listRoster").length;

test("readVolunteers also reads the earlier volunteers", async () => {
  const store = rosterStore();
  const controller = await earlierRoster(store);
  assert.deepEqual(controller.getState().earlierVolunteers.map((e) => e.id), ["e-1"]);
  assert.deepEqual(controller.getState().volunteers.map((e) => e.id), ["v-1"]);
  controller.stop();
});

test("a picked earlier volunteer is saved as an Edit on their profile revision", async () => {
  const store = rosterStore();
  const controller = await earlierRoster(store);
  controller.openDialog("volunteer", null);
  controller.pickReturningVolunteer("e-1");
  assert.deepEqual(controller.getState().dialogContext, { volunteerId: "e-1", returning: true });
  const values = { ...VOLUNTEER_PAYLOAD, email: "nadia@example.org", name: "Nadia Kerr" };
  assert.equal(await controller.saveVolunteer(values), true);
  assert.deepEqual(store.writes.at(-1), {
    type: "saveVolunteer", actionId: "action-1", volunteerId: "e-1", expectedRevision: 7, volunteer: values,
  });
  controller.stop();
});

test("a conflict on a picked save says so and re-reads both lists", async () => {
  const store = rosterStore();
  const controller = await earlierRoster(store);
  controller.openDialog("volunteer", null);
  controller.pickReturningVolunteer("e-1");
  store.failSave = Object.assign(new Error("stale"), { code: "CONFLICT" });
  const reads = volunteerReads(store);
  const before = earlierReads(store);
  await assert.rejects(() => controller.saveVolunteer({ ...VOLUNTEER_PAYLOAD, email: "nadia@example.org" }));
  assert.equal(controller.getState().error.message, VOLUNTEER_CONFLICT_MESSAGE);
  assert.equal(volunteerReads(store), reads + 1);
  assert.equal(earlierReads(store), before + 1);
  controller.stop();
});

test("unpicking returns to a plain add, and opening the drawer clears the pick and the search", async () => {
  const store = rosterStore();
  const controller = await earlierRoster(store);
  controller.openDialog("volunteer", null);
  controller.setReturningSearch("nad");
  assert.equal(controller.getState().returningSearch, "nad");
  controller.pickReturningVolunteer("e-1");
  controller.unpickReturningVolunteer();
  assert.equal(controller.getState().dialogContext, null);
  assert.equal(await controller.saveVolunteer({ ...VOLUNTEER_PAYLOAD, email: "noor@example.test", name: "Noor Haddad" }), true);
  assert.equal(store.writes.at(-1).volunteerId, null);
  controller.pickReturningVolunteer("e-1");
  controller.openDialog("volunteer", null);
  assert.equal(controller.getState().dialogContext, null);
  assert.equal(controller.getState().returningSearch, "");
  controller.stop();
});

test("an unpicked add with an earlier volunteer's email is not sent", async () => {
  const store = rosterStore();
  const controller = await earlierRoster(store);
  controller.openDialog("volunteer", null);
  assert.equal(await controller.saveVolunteer({ ...VOLUNTEER_PAYLOAD, email: "Nadia@example.org" }), false);
  assert.equal(
    controller.getState().volunteerFormError,
    "That email belongs to an earlier volunteer. Pick them above.",
  );
  assert.equal(store.calls.includes("saveVolunteer"), false);
  controller.stop();
});

test("an Edit of a current volunteer to an earlier volunteer's email does not get the earlier-volunteer sentence", async () => {
  const store = rosterStore();
  const controller = await earlierRoster(store);
  controller.openDialog("volunteer", { volunteerId: "v-1" });
  assert.equal(await controller.saveVolunteer({ ...VOLUNTEER_PAYLOAD, email: "Nadia@example.org" }), true);
  assert.equal(controller.getState().volunteerFormError ?? null, null);
  assert.equal(store.writes.at(-1).type, "saveVolunteer");
  assert.equal(store.writes.at(-1).volunteerId, "v-1");
  controller.stop();
});

// ---- The check-in control (change add-volunteer-check-in, Task 5, design D6) ----

// 9:52 am in New York on Saturday, February 6, 2027.
const CHECKED_IN_AT = "2027-02-06T14:52:00Z";
// A cleared Preparer's store with the three self calls. `store.checkInState`
// is what `myCheckIn` answers; `failNextCheckIn` / `failNextCheckOut` make the
// next write reject; `holdNextWrite` keeps the next write waiting until its
// `release()` is called.
const checkInStore = (overrides = {}) => {
  const people = [{ id: "person-riley", name: "Riley Park", capabilities: ["prepare"] }];
  const store = staffStore({ people, clearance: { ...PREPARER_CLEARED }, ...overrides });
  store.checkInState = { today: "2027-02-06", canCheckIn: true, open: null };
  store.failNextCheckIn = null;
  store.failNextCheckOut = null;
  store.holdNextWrite = false;
  store.release = null;
  const hold = async () => {
    if (!store.holdNextWrite) return;
    store.holdNextWrite = false;
    await new Promise((resolve) => {
      store.release = resolve;
    });
  };
  store.myCheckIn = async () => {
    store.calls.push("myCheckIn");
    return structuredClone(store.checkInState);
  };
  store.checkIn = async (request) => {
    store.calls.push("checkIn");
    store.writes.push({ type: "checkIn", ...request });
    await hold();
    const error = store.failNextCheckIn;
    store.failNextCheckIn = null;
    if (error) throw error;
    store.checkInState = { ...store.checkInState, open: { checkInId: "ci-1", checkedInAt: CHECKED_IN_AT } };
    return { open: structuredClone(store.checkInState.open) };
  };
  store.checkOut = async (request) => {
    store.calls.push("checkOut");
    store.writes.push({ type: "checkOut", ...request });
    await hold();
    const error = store.failNextCheckOut;
    store.failNextCheckOut = null;
    if (error) throw error;
    store.checkInState = { ...store.checkInState, open: null };
    return { open: null };
  };
  return store;
};
const checkInReads = (store) => callCount(store, "myCheckIn");
async function onStrip(overrides = {}, options = {}) {
  const store = checkInStore(overrides);
  let n = 0;
  const built = build({ store, clock: SCHEDULE_NOW, newActionId: () => `action-${++n}`, ...options });
  await built.controller.start();
  return { store, ...built };
}

test("strip: sign-in reads it, and a cleared preparer sees Check in", async () => {
  const { store, controller } = await onStrip();
  assert.equal(checkInReads(store), 1);
  const state = controller.getState();
  assert.deepEqual(state.checkIn, { loaded: true, canCheckIn: true, open: null, busy: false, today: "2027-02-06", shifts: [] });
  assert.match(staffScreen(state), /data-action="check-in"[^>]*>Check in<\/button>/);
  controller.stop();
});

test("strip: check in sends one action id and is busy until the answer", async () => {
  const { store, controller } = await onStrip();
  store.holdNextWrite = true;
  const first = controller.checkIn();
  await Promise.resolve();
  assert.equal(controller.getState().checkIn.busy, true);
  // A second press while busy sends nothing.
  assert.equal(await controller.checkIn(), null);
  assert.equal(await controller.checkOut(), null);
  assert.equal(callCount(store, "checkIn"), 1);
  assert.equal(callCount(store, "checkOut"), 0);
  store.release();
  await first;
  const state = controller.getState();
  assert.equal(state.checkIn.busy, false);
  assert.deepEqual(state.checkIn.open, { checkInId: "ci-1", checkedInAt: CHECKED_IN_AT });
  assert.deepEqual(store.writes.filter((w) => w.type === "checkIn"), [{ type: "checkIn", actionId: "action-1" }]);
  assert.match(staffScreen(state), /Checked in since 9:52 am/);
  assert.match(staffScreen(state), /data-action="check-out"/);
  controller.stop();
});

test("strip: check out asks nothing and shows Check in again", async () => {
  const { store, controller } = await onStrip();
  store.checkInState = { ...store.checkInState, open: { checkInId: "ci-1", checkedInAt: CHECKED_IN_AT } };
  await controller.readMyCheckIn();
  await controller.checkOut();
  const state = controller.getState();
  assert.equal(state.dialog ?? null, null);
  assert.equal(state.checkIn.open, null);
  assert.equal(state.checkIn.busy, false);
  assert.equal(store.writes.filter((w) => w.type === "checkOut").length, 1);
  assert.match(staffScreen(state), /data-action="check-in"/);
  controller.stop();
});

test("strip: ALREADY_CHECKED_IN re-reads quietly", async () => {
  const { store, controller } = await onStrip();
  const reads = checkInReads(store);
  // Another device checked in first.
  store.checkInState = { ...store.checkInState, open: { checkInId: "ci-9", checkedInAt: CHECKED_IN_AT } };
  store.failNextCheckIn = domainError("VALIDATION", "ALREADY_CHECKED_IN");
  await controller.checkIn();
  const state = controller.getState();
  assert.equal(checkInReads(store), reads + 1);
  assert.equal(state.error, null);
  assert.equal(state.checkIn.busy, false);
  assert.deepEqual(state.checkIn.open, { checkInId: "ci-9", checkedInAt: CHECKED_IN_AT });
  controller.stop();
});

test("strip: NOT_CHECKED_IN on check out re-reads quietly", async () => {
  const { store, controller } = await onStrip();
  store.checkInState = { ...store.checkInState, open: { checkInId: "ci-1", checkedInAt: CHECKED_IN_AT } };
  await controller.readMyCheckIn();
  const reads = checkInReads(store);
  // Another device checked out first.
  store.checkInState = { ...store.checkInState, open: null };
  store.failNextCheckOut = domainError("VALIDATION", "NOT_CHECKED_IN");
  await controller.checkOut();
  const state = controller.getState();
  assert.equal(checkInReads(store), reads + 1);
  assert.equal(state.error, null);
  assert.equal(state.checkIn.open, null);
  controller.stop();
});

test("strip: another refusal is said, the strip re-reads, and a retry keeps the action id", async () => {
  const { store, controller } = await onStrip();
  const reads = checkInReads(store);
  store.failNextCheckIn = domainError("OFFLINE");
  await controller.checkIn();
  const state = controller.getState();
  assert.equal(state.error?.code, "OFFLINE");
  assert.equal(state.checkIn.busy, false);
  assert.equal(checkInReads(store), reads + 1);
  // The retry of an unknown outcome sends the same action id again.
  await controller.checkIn();
  const ids = store.writes.filter((w) => w.type === "checkIn").map((w) => w.actionId);
  assert.deepEqual(ids, ["action-1", "action-1"]);
  controller.stop();
});

// Migration 065: a queued call is answered FORBIDDEN or NOT_CLEARED instead of
// a deadlock. Both are known answers: said or shown, never "Something went wrong".
test("strip: FORBIDDEN on check in is said, the strip re-reads, and a retry sends a new action id", async () => {
  const { store, controller } = await onStrip();
  const reads = checkInReads(store);
  store.failNextCheckIn = createAppError({ code: "VT001" });
  await controller.checkIn();
  const state = controller.getState();
  assert.equal(state.error?.code, "FORBIDDEN");
  assert.equal(state.error?.message, "You do not have access to this step.");
  assert.equal(state.checkIn.busy, false);
  assert.ok(checkInReads(store) >= reads + 1, "the strip re-reads vitally_my_check_in");
  // A known refusal is not an unknown outcome: the next press is a new action.
  await controller.checkIn();
  const ids = store.writes.filter((w) => w.type === "checkIn").map((w) => w.actionId);
  assert.deepEqual(ids, ["action-1", "action-2"]);
  controller.stop();
});

test("strip: FORBIDDEN on check out is said, the strip re-reads, and a retry sends a new action id", async () => {
  const { store, controller } = await onStrip();
  store.checkInState = { ...store.checkInState, open: { checkInId: "ci-1", checkedInAt: CHECKED_IN_AT } };
  await controller.readMyCheckIn();
  const reads = checkInReads(store);
  store.failNextCheckOut = createAppError({ code: "VT001" });
  await controller.checkOut();
  const state = controller.getState();
  assert.equal(state.error?.code, "FORBIDDEN");
  assert.equal(state.error?.message, "You do not have access to this step.");
  assert.equal(state.checkIn.busy, false);
  assert.ok(checkInReads(store) >= reads + 1, "the strip re-reads vitally_my_check_in");
  await controller.checkOut();
  const ids = store.writes.filter((w) => w.type === "checkOut").map((w) => w.actionId);
  assert.equal(ids.length, 2);
  assert.notEqual(ids[0], ids[1]);
  controller.stop();
});

test("strip: NOT_CLEARED on check in shows the setup screen with no inline error", async () => {
  const { store, controller } = await onStrip();
  store.failNextCheckIn = createAppError({ code: "VT009" });
  store.nextClearance = { ...UNCLEARED_VOLUNTEER };
  await controller.checkIn();
  await controller.checkClearance();
  const state = controller.getState();
  assert.equal(state.error, null);
  assert.equal(state.checkIn.busy, false);
  assert.equal(state.principal.clearance.cleared, false);
  const html = staffScreen(state);
  assert.match(html, /Finish your setup for this season/);
  assert.doesNotMatch(html, /check-in-control/);
  assert.doesNotMatch(html, /Something went wrong/);
  controller.stop();
});

test("strip: own check_ins change re-reads, another person's does not", async () => {
  const { store, controller } = await onStrip();
  const reads = checkInReads(store);
  store.checkInState = { ...store.checkInState, open: { checkInId: "ci-2", checkedInAt: CHECKED_IN_AT } };
  await store.handlers.onChange({ table: "check_ins", eventType: "INSERT", id: "ci-2", personId: "person-riley" });
  assert.equal(checkInReads(store), reads + 1);
  assert.match(staffScreen(controller.getState()), /Checked in since 9:52 am/);
  await store.handlers.onChange({ table: "check_ins", eventType: "INSERT", id: "ci-3", personId: "person-sam" });
  assert.equal(checkInReads(store), reads + 1);
  controller.stop();
});

test("strip: focus re-reads", async () => {
  const { store, controller, events } = await onStrip();
  const reads = checkInReads(store);
  await events.emit("focus");
  assert.equal(checkInReads(store), reads + 1);
  controller.stop();
});

test("strip: a clearance change re-reads", async () => {
  const { store, controller } = await onStrip({ clearance: { ...UNCLEARED_VOLUNTEER } });
  // Uncleared: no strip read and no strip.
  assert.equal(checkInReads(store), 0);
  assert.doesNotMatch(staffScreen(controller.getState()), /check-in-control/);
  store.nextClearance = { ...PREPARER_CLEARED };
  await controller.checkClearance();
  assert.equal(checkInReads(store), 1);
  assert.match(staffScreen(controller.getState()), /data-action="check-in"/);
  // Losing it again drops the strip.
  store.nextClearance = { ...UNCLEARED_VOLUNTEER };
  await controller.checkClearance();
  assert.equal(controller.getState().checkIn.canCheckIn, false);
  assert.doesNotMatch(staffScreen(controller.getState()), /check-in-control/);
  controller.stop();
});

test("strip: restore reads it", async () => {
  const sessionStorage = fakeSession();
  const first = await onStrip({}, { sessionStorage });
  first.controller.stop();
  const second = await onStrip({}, { sessionStorage });
  assert.equal(checkInReads(second.store), 1);
  assert.equal(second.controller.getState().checkIn.canCheckIn, true);
  second.controller.stop();
});

test("strip: canCheckIn false draws no strip, and a failed read keeps what it showed", async () => {
  const { store, controller } = await onStrip();
  store.myCheckIn = async () => {
    store.calls.push("myCheckIn");
    throw domainError("OFFLINE");
  };
  await controller.readMyCheckIn();
  assert.equal(controller.getState().checkIn.canCheckIn, true);
  assert.equal(controller.getState().error, null);
  store.myCheckIn = async () => ({ today: "2027-02-06", canCheckIn: false, open: null });
  await controller.readMyCheckIn();
  assert.doesNotMatch(staffScreen(controller.getState()), /check-in-control/);
  controller.stop();
});

// ---- The control's "Your shift" (change streamline-work-lists-and-case-page) ----

// A check-in store that also answers `vitally_my_shifts`: `store.week` is the
// answer, `failShifts` makes every read reject, `holdShifts` keeps reads
// waiting (each one's `release` is pushed to `store.heldShifts`).
const TODAY_SHIFT = Object.freeze({ shiftId: "s-1", date: "2027-02-06", startHour: 13, endHour: 17, role: "preparer" });
const withMyShifts = (store) => {
  store.week = { weekStart: "2027-02-01", weekEnd: "2027-02-07", shifts: [{ ...TODAY_SHIFT }] };
  store.failShifts = false;
  store.holdShifts = false;
  store.heldShifts = [];
  store.myShifts = async () => {
    store.calls.push("myShifts");
    const answer = structuredClone(store.week);
    if (store.holdShifts) await new Promise((resolve) => store.heldShifts.push(resolve));
    if (store.failShifts) throw domainError("OFFLINE");
    return answer;
  };
  return store;
};
const withProfile = (store) => {
  store.getMyProfile = async () => ({ revision: 1, name: "Riley Park" });
  return store;
};
async function onShiftControl(setup = () => {}) {
  const store = withMyShifts(checkInStore());
  setup(store);
  const built = build({ store, clock: SCHEDULE_NOW });
  await built.controller.start();
  await settled();
  return { store, ...built };
}

test("shift today: it shows beside Check in; one on another day of the week does not", async () => {
  const { store, controller, events } = await onShiftControl();
  assert.match(staffScreen(controller.getState()), /Your shift: 1–5 pm/);
  store.week.shifts = [{ ...TODAY_SHIFT, date: "2027-02-05" }];
  await events.emit("focus");
  await settled();
  assert.doesNotMatch(staffScreen(controller.getState()), /Your shift:/);
  controller.stop();
});

test("shift today: a read that fails shows no shift and no error, and the check-in is right", async () => {
  const { controller } = await onShiftControl((store) => {
    store.failShifts = true;
    store.checkInState = { ...store.checkInState, open: { checkInId: "ci-1", checkedInAt: CHECKED_IN_AT } };
  });
  const state = controller.getState();
  assert.equal(state.checkIn.canCheckIn, true);
  assert.deepEqual(state.checkIn.open, { checkInId: "ci-1", checkedInAt: CHECKED_IN_AT });
  assert.deepEqual(state.checkIn.shifts, []);
  assert.equal(state.error, null);
  controller.stop();
});

test("shift today: a read that has not answered holds nothing up, and draws when it does", async () => {
  const { store, controller, renders } = await onShiftControl((store) => {
    store.holdShifts = true;
  });
  assert.match(staffScreen(controller.getState()), /data-action="check-in"/);
  assert.doesNotMatch(staffScreen(controller.getState()), /Your shift/);
  const drawn = renders.count;
  store.heldShifts.shift()();
  await settled();
  assert.equal(renders.count, drawn + 1);
  assert.match(staffScreen(controller.getState()), /Your shift: 1–5 pm/);
  controller.stop();
});

test("shift today: an older read that answers late does not replace a newer one", async () => {
  const { store, controller } = await onShiftControl((store) => {
    store.holdShifts = true;
  });
  store.week.shifts = [{ ...TODAY_SHIFT, startHour: 10, endHour: 12 }];
  await controller.readMyCheckIn();
  const [older, newer] = store.heldShifts;
  newer();
  await settled();
  older();
  await settled();
  assert.match(staffScreen(controller.getState()), /Your shift: 10 am–12 pm/);
  controller.stop();
});

test("shift today: an edit to one of the caller's shifts re-reads it, and another person's reads nothing", async () => {
  const { store, controller, renders } = await onShiftControl();
  const reads = shiftsReads(store);
  const checks = checkInReads(store);
  const drawn = renders.count;
  await store.handlers.onChange({ table: "shifts", eventType: "UPDATE", id: "s-9", personId: "person-sam" });
  await settled();
  assert.equal(shiftsReads(store), reads);
  assert.equal(renders.count, drawn);
  store.week.shifts = [{ ...TODAY_SHIFT, endHour: 18 }];
  await store.handlers.onChange({ table: "shifts", eventType: "UPDATE", id: "s-1", personId: "person-riley" });
  await settled();
  assert.equal(shiftsReads(store), reads + 1);
  assert.equal(checkInReads(store), checks);
  assert.match(staffScreen(controller.getState()), /Your shift: 1–6 pm/);
  controller.stop();
});

test("shift today: on My profile one read serves its list and the control", async () => {
  const { store, controller } = await onShiftControl((store) => {
    store.getMyProfile = async () => ({ revision: 1, name: "Riley Park" });
  });
  await controller.navigate("my-profile");
  await settled();
  const reads = shiftsReads(store);
  store.week.shifts = [{ ...TODAY_SHIFT, endHour: 18 }];
  await store.handlers.onChange({ table: "shifts", eventType: "UPDATE", id: "s-1", personId: "person-riley" });
  await settled();
  assert.equal(shiftsReads(store), reads + 1);
  const html = staffScreen(controller.getState());
  assert.match(html, /Your shift: 1–6 pm/);
  assert.match(html, /Sat, Feb 6 · 1 pm – 6 pm · Preparer/);
  controller.stop();
});

test("shift today: a My profile read that answers after sign-out leaves nothing behind, and the next person's read counts", async () => {
  const store = withProfile(withMyShifts(checkInStore()));
  const auth = { ...idleAuth(), verifyCode: async () => {} };
  const { controller } = build({ store, auth, clock: SCHEDULE_NOW });
  await controller.start();
  await settled();
  store.holdShifts = true;
  void controller.navigate("my-profile");
  void store.handlers.onChange({ table: "shifts", eventType: "UPDATE", id: "s-1", personId: "person-riley" });
  await settled();
  assert.equal(store.heldShifts.length, 2);
  await controller.signOut();
  store.heldShifts.shift()();
  await settled();
  const out = controller.getState();
  assert.equal(out.myShifts, null);
  assert.equal(out.lists.myShifts, "loading");
  assert.deepEqual(out.checkIn.shifts, []);
  // Quinn signs in to the same window; Riley's other read answers while
  // Quinn's is out.
  const late = store.heldShifts.shift();
  store.getPrincipal = async () => ({
    ...STAFF_PRINCIPAL,
    userId: "user-quinn",
    personId: "person-quinn",
    personName: "Quinn Harper",
    clearance: { ...RILEY_CLEARED },
  });
  store.week.shifts = [{ ...TODAY_SHIFT, shiftId: "s-2", startHour: 10, endHour: 12 }];
  await controller.verifyCode("123456");
  await settled();
  assert.equal(controller.getState().principal.userId, "user-quinn");
  late();
  await settled();
  assert.deepEqual(controller.getState().checkIn.shifts, []);
  assert.equal(controller.getState().myShifts, null);
  for (const release of store.heldShifts.splice(0)) release();
  await settled();
  assert.deepEqual(controller.getState().checkIn.shifts.map((shift) => shift.shiftId), ["s-2"]);
  controller.stop();
});

test("shift today: an older My profile read does not replace a newer read of the control's", async () => {
  const { store, controller } = await onShiftControl(withProfile);
  store.holdShifts = true;
  void controller.navigate("my-profile");
  await settled();
  store.week.shifts = [{ ...TODAY_SHIFT, startHour: 10, endHour: 12 }];
  await controller.readMyCheckIn();
  const [older, newer] = store.heldShifts;
  newer();
  await settled();
  older();
  await settled();
  const html = staffScreen(controller.getState());
  assert.match(html, /Your shift: 10 am–12 pm/);
  assert.match(html, /Sat, Feb 6 · 10 am – 12 pm · Preparer/);
  controller.stop();
});

test("shift today: a re-read that fails on My profile drops the shift beside Check in and keeps the list", async () => {
  const { store, controller } = await onShiftControl(withProfile);
  await controller.navigate("my-profile");
  await settled();
  assert.match(staffScreen(controller.getState()), /Your shift: 1–5 pm/);
  // The office removed the shift, and the re-read fails.
  store.failShifts = true;
  await store.handlers.onChange({ table: "shifts", eventType: "UPDATE", id: "s-1", personId: "person-riley" });
  await settled();
  const state = controller.getState();
  assert.deepEqual(state.checkIn.shifts, []);
  assert.equal(state.error, null);
  const html = staffScreen(state);
  assert.doesNotMatch(html, /Your shift:/);
  assert.match(html, /Sat, Feb 6 · 1 pm – 5 pm · Preparer/);
  controller.stop();
});

test("shift today: a refresh, a restore and a workspace change on My profile read the week once", async () => {
  const sessionStorage = fakeSession();
  const store = withProfile(withMyShifts(checkInStore()));
  const first = build({ store, sessionStorage, clock: SCHEDULE_NOW });
  await first.controller.start();
  await first.controller.navigate("my-profile");
  await settled();
  let reads = shiftsReads(store);
  await first.events.emit("focus");
  await settled();
  assert.equal(shiftsReads(store), reads + 1, "focus");
  reads = shiftsReads(store);
  await store.handlers.onChange({ table: "workspaces", eventType: "UPDATE", id: "w1" });
  await settled();
  assert.equal(shiftsReads(store), reads + 1, "workspace");
  first.controller.stop();
  reads = shiftsReads(store);
  const again = build({ store, sessionStorage, clock: SCHEDULE_NOW });
  await again.controller.start();
  await settled();
  assert.equal(again.controller.getState().screen, "my-profile");
  assert.equal(shiftsReads(store), reads + 1, "restore");
  const html = staffScreen(again.controller.getState());
  assert.match(html, /Your shift: 1–5 pm/);
  assert.match(html, /Sat, Feb 6 · 1 pm – 5 pm · Preparer/);
  again.controller.stop();
});

test("shift today: a window that may not check in reads no shift on an edit", async () => {
  const { store, controller } = await onShiftControl((store) => {
    store.checkInState = { ...store.checkInState, canCheckIn: false };
  });
  const reads = shiftsReads(store);
  await store.handlers.onChange({ table: "shifts", eventType: "UPDATE", id: "s-1", personId: "person-riley" });
  await settled();
  assert.equal(shiftsReads(store), reads);
  controller.stop();
});

// ---------------------------------------------------------------------------
// Check-ins on the admin Schedule (change add-volunteer-check-in, Task 6)
// ---------------------------------------------------------------------------

// Ari Moss (fictional) checked in at 9:52 am and out at 1:10 pm New York time.
const ARI_CHECK_IN = Object.freeze({
  checkInId: "ci-ari",
  revision: 4,
  volunteerId: "person-ari",
  name: "Ari Moss",
  checkedInAt: "2027-02-06T14:52:00.000Z",
  checkedOutAt: "2027-02-06T18:10:00.000Z",
  endsAt: "2027-02-06T18:10:00.000Z",
  state: "out",
  minutes: 198,
  flags: Object.freeze({ noCheckOut: false, notScheduled: true, corrected: false, outsideSiteHours: false }),
  correctedByName: null,
});
// The schedule store, with check-ins on an admin's day and the two writes.
const checkInScheduleStore = (options = {}) => {
  const store = scheduleStore(options);
  const read = store.scheduleDay;
  store.scheduleDay = async (date) => {
    const day = await read(date);
    return day.canEdit ? { ...day, checkIns: [structuredClone(ARI_CHECK_IN)] } : day;
  };
  store.failNextCheckIn = null;
  const fail = () => {
    const error = store.failNextCheckIn;
    store.failNextCheckIn = null;
    if (error) throw error;
  };
  store.saveCheckIn = async (request) => {
    store.calls.push("saveCheckIn");
    store.writes.push({ type: "saveCheckIn", ...structuredClone(request) });
    fail();
    return { checkInId: request.checkInId ?? "ci-new", revision: (request.revision ?? 0) + 1 };
  };
  store.removeCheckIn = async (request) => {
    store.calls.push("removeCheckIn");
    store.writes.push({ type: "removeCheckIn", ...request });
    fail();
    return { checkInId: request.checkInId, revision: request.revision + 1 };
  };
  return store;
};
async function onCheckInSchedule(options = {}) {
  const store = checkInScheduleStore(options);
  const built = build({ store, clock: SCHEDULE_NOW });
  await built.controller.start();
  await built.controller.openSchedule();
  return { store, ...built };
}

test("check-in drawer: a bar opens it with its times", async () => {
  const { controller } = await onCheckInSchedule();
  controller.openCheckIn("ci-ari");
  const state = controller.getState();
  assert.equal(state.dialog, "check-in");
  assert.deepEqual(state.schedule.checkInDrawer, {
    mode: "edit",
    checkInId: "ci-ari",
    revision: 4,
    volunteerId: "person-ari",
    name: "Ari Moss",
    checkedIn: "09:52",
    checkedOut: "13:10",
    actionId: null,
  });
  assert.match(dialog(state), /<h2 id="modal-title">Ari Moss<\/h2>/);
  controller.stop();
});

test("drawer keeps 9:52 when only out changes", async () => {
  const { store, controller } = await onCheckInSchedule();
  controller.openCheckIn("ci-ari");
  const reads = dayReads(store);
  const result = await controller.saveCheckIn({ checkedIn: "09:52", checkedOut: "13:30" });
  assert.deepEqual(result, { done: true, toast: null });
  const write = store.writes.at(-1);
  assert.equal(write.type, "saveCheckIn");
  assert.equal(write.checkInId, "ci-ari");
  assert.equal(write.revision, 4);
  assert.deepEqual(write.checkIn, { checkedIn: "09:52", checkedOut: "13:30" });
  assert.ok(write.actionId);
  assert.equal(controller.getState().dialog, null);
  assert.equal(controller.getState().schedule.checkInDrawer, null);
  assert.equal(dayReads(store), reads + 1);
  // Values left out keep what the drawer holds.
  controller.openCheckIn("ci-ari");
  await controller.saveCheckIn({ checkedOut: "13:30" });
  assert.deepEqual(store.writes.at(-1).checkIn, { checkedIn: "09:52", checkedOut: "13:30" });
  controller.stop();
});

test("drawer: Checked out may be empty", async () => {
  const { store, controller } = await onCheckInSchedule();
  controller.openAddCheckIn();
  const drawer = controller.getState().schedule.checkInDrawer;
  assert.equal(drawer.mode, "add");
  assert.equal(drawer.checkedOut, null);
  const result = await controller.saveCheckIn({ volunteerId: "person-rowan", checkedIn: "10:00", checkedOut: "" });
  assert.deepEqual(result, { done: true, toast: null });
  const write = store.writes.at(-1);
  assert.equal(write.checkInId, null);
  assert.equal(write.revision, null);
  assert.deepEqual(write.checkIn, { volunteerId: "person-rowan", date: "2027-02-06", checkedIn: "10:00", checkedOut: null });
  controller.stop();
});

test("check-in drawer: Add with no volunteer says so without sending", async () => {
  const { store, controller } = await onCheckInSchedule();
  controller.openAddCheckIn();
  const writes = store.writes.length;
  assert.equal(await controller.saveCheckIn({ checkedIn: "10:00", checkedOut: "" }), null);
  assert.equal(store.writes.length, writes);
  assert.equal(controller.getState().error.message, "Choose a volunteer.");
  assert.equal(controller.getState().dialog, "check-in");
  controller.stop();
});

test("check-in drawer: Add check-in opens on today and past days only, and only for an admin", async () => {
  const { controller } = await onCheckInSchedule();
  await controller.scheduleGo("next");
  controller.openAddCheckIn();
  assert.equal(controller.getState().dialog ?? null, null);
  assert.equal(controller.getState().schedule.checkInDrawer ?? null, null);
  await controller.scheduleGo("prev");
  await controller.scheduleGo("prev");
  controller.openDialog("check-in", { checkInId: null });
  assert.equal(controller.getState().dialog, "check-in");
  assert.equal(controller.getState().schedule.checkInDrawer.mode, "add");
  controller.stop();
  const viewer = await onCheckInSchedule({ clearance: PREPARER_VIEWER });
  viewer.controller.openAddCheckIn();
  viewer.controller.openCheckIn("ci-ari");
  assert.equal(viewer.controller.getState().dialog ?? null, null);
  assert.equal(await viewer.controller.saveCheckIn({ checkedIn: "10:00" }), null);
  assert.equal(await viewer.controller.removeCheckIn("ci-ari"), null);
  assert.equal(viewer.store.writes.length, 0);
  viewer.controller.stop();
});

test("remove check-in asks first", async () => {
  const { store, controller } = await onCheckInSchedule();
  controller.openCheckIn("ci-ari");
  controller.openDialog("remove-check-in", { checkInId: "ci-ari" });
  const state = controller.getState();
  assert.equal(state.dialog, "remove-check-in");
  assert.match(dialog(state), /Remove Ari Moss&#39;s check-in\?/);
  assert.equal(store.writes.length, 0);
  // Keeping it goes back to the drawer.
  controller.closeDialog();
  assert.equal(controller.getState().dialog, "check-in");
  assert.equal(controller.getState().schedule.checkInDrawer.checkInId, "ci-ari");
  controller.openDialog("remove-check-in", { checkInId: "ci-ari" });
  const result = await controller.removeCheckIn("ci-ari");
  assert.deepEqual(result, { done: true, toast: null });
  const write = store.writes.at(-1);
  assert.equal(write.type, "removeCheckIn");
  assert.equal(write.checkInId, "ci-ari");
  assert.equal(write.revision, 4);
  assert.equal(controller.getState().dialog, null);
  assert.equal(controller.getState().schedule.checkInDrawer, null);
  controller.stop();
});

test("conflict re-reads and says the check-in message", async () => {
  const { store, controller } = await onCheckInSchedule();
  controller.openCheckIn("ci-ari");
  store.failNextCheckIn = shiftRefusal("CONFLICT");
  const reads = dayReads(store);
  const result = await controller.saveCheckIn({ checkedIn: "09:52", checkedOut: "13:30" });
  assert.deepEqual(result, { done: true, toast: "Someone changed this check-in. The schedule has been refreshed." });
  assert.equal(dayReads(store), reads + 1);
  assert.equal(controller.getState().dialog, null);
  assert.equal(controller.getState().error, null);
  controller.stop();
});

test("check-in drawer: a refusal is said in the drawer, which stays open", async () => {
  const { store, controller } = await onCheckInSchedule();
  controller.openCheckIn("ci-ari");
  store.failNextCheckIn = shiftRefusal("VALIDATION", "OVERLAP");
  const result = await controller.saveCheckIn({ checkedIn: "09:52", checkedOut: "13:30" });
  assert.equal(result, null);
  const state = controller.getState();
  assert.equal(state.dialog, "check-in");
  assert.equal(state.error.message, "That volunteer already has a check-in at that time.");
  assert.equal(state.schedule.checkInDrawer.checkedOut, "13:30");
  assert.match(dialog(state), /That volunteer already has a check-in at that time\./);
  controller.stop();
});

test("a check_ins change re-reads an admin's day, not a read-only one", async () => {
  const admin = await onCheckInSchedule();
  let reads = dayReads(admin.store);
  await admin.store.handlers.onChange({ table: "check_ins", eventType: "INSERT", id: "ci-9", personId: "person-ari" });
  assert.equal(dayReads(admin.store), reads + 1);
  admin.controller.stop();
  const viewer = await onCheckInSchedule({ clearance: PREPARER_VIEWER });
  reads = dayReads(viewer.store);
  await viewer.store.handlers.onChange({ table: "check_ins", eventType: "INSERT", id: "ci-9", personId: "person-ari" });
  assert.equal(dayReads(viewer.store), reads);
  viewer.controller.stop();
});

// Remove from this season's roster (change add-remove-from-roster, design D8)
const removals = (store) => store.writes.filter((entry) => entry.type === "remove");

test("removeFromRoster sends only from its confirmation, with the profile revision", async () => {
  const store = rosterStore();
  const { controller } = await accountDrawer(store);
  assert.equal(await controller.removeFromRoster(), false, "from the drawer alone, nothing is sent");
  assert.equal(store.calls.includes("removeFromRoster"), false);
  controller.openDialog("remove-from-roster", { volunteerId: "v-1" });
  assert.equal(store.calls.includes("removeFromRoster"), false, "asking sends nothing");
  store.volunteers = [];
  assert.equal(await controller.removeFromRoster(), true);
  assert.deepEqual(removals(store), [{ type: "remove", actionId: "action-1", volunteerId: "v-1", expectedRevision: 4 }]);
  controller.stop();
});

test("a successful removal closes the dialog and drawer, and re-reads the Roster and the uploads count", async () => {
  const store = rosterStore();
  const { controller } = await accountDrawer(store);
  controller.openDialog("remove-from-roster", { volunteerId: "v-1" });
  store.volunteers = [];
  const reads = volunteerReads(store);
  const counts = store.calls.filter((entry) => entry === "countUploadsToReview").length;
  assert.equal(await controller.removeFromRoster(), true);
  const state = controller.getState();
  assert.equal(state.dialog, null);
  assert.equal(state.dialogContext, null);
  assert.equal(state.busy, false);
  assert.equal(state.removeFromRosterError, null);
  assert.equal(volunteerReads(store), reads + 1);
  assert.ok(store.calls.filter((entry) => entry === "countUploadsToReview").length > counts);
  assert.deepEqual(state.volunteers, []);
  controller.stop();
});

test("Cancel in the removal confirmation returns to the volunteer's drawer, sending nothing", async () => {
  const store = rosterStore();
  const { controller } = await accountDrawer(store);
  controller.openDialog("remove-from-roster", { volunteerId: "v-1" });
  store.failRemove = accountRefusal("INVALID_TRANSITION", "OPEN_WORK", JSON.stringify(["reviewing client 3"]));
  assert.equal(await controller.removeFromRoster(), false);
  assert.ok(controller.getState().removeFromRosterError);
  controller.closeDialog();
  const state = controller.getState();
  assert.equal(state.dialog, "volunteer");
  assert.equal(state.dialogContext.volunteerId, "v-1");
  assert.equal(state.removeFromRosterError, null);
  assert.equal(removals(store).length, 1, "Cancel sends nothing more");
  controller.stop();
});

test("OPEN_WORK keeps the removal dialog open with the open-work sentence", async () => {
  const store = rosterStore();
  const { controller } = await accountDrawer(store);
  controller.openDialog("remove-from-roster", { volunteerId: "v-1" });
  store.failRemove = accountRefusal("INVALID_TRANSITION", "OPEN_WORK", JSON.stringify(["reviewing client 3"]));
  const reads = volunteerReads(store);
  assert.equal(await controller.removeFromRoster(), false);
  const state = controller.getState();
  assert.equal(state.dialog, "remove-from-roster");
  assert.equal(
    state.removeFromRosterError,
    "Mira Patel still has open work: reviewing client 3. Finish it or hand it over first.",
  );
  assert.equal(state.error, null);
  assert.equal(state.busy, false);
  assert.equal(volunteerReads(store), reads + 1);
  // Opening the confirmation again starts without it.
  controller.closeDialog();
  controller.openDialog("remove-from-roster", { volunteerId: "v-1" });
  assert.equal(controller.getState().removeFromRosterError, null);
  controller.stop();
});

test("ADMIN_ROLE and a site coordinator's FORBIDDEN keep the removal dialog open with their sentences", async () => {
  const store = rosterStore();
  store.volunteers = [{ ...ROSTER_VOLUNTEER, roles: ["admin"] }];
  const { controller } = await accountDrawer(store);
  controller.openDialog("remove-from-roster", { volunteerId: "v-1" });
  store.failRemove = accountRefusal("FORBIDDEN", "ADMIN_ROLE", null);
  assert.equal(await controller.removeFromRoster(), false);
  assert.equal(controller.getState().dialog, "remove-from-roster");
  assert.equal(controller.getState().removeFromRosterError, "Only site coordinators change the Admin role.");
  store.volunteers = [{ ...ROSTER_VOLUNTEER, isSiteCoordinator: true, account: { status: "active", revision: 2 } }];
  await controller.loadVolunteers();
  store.failRemove = accountRefusal("FORBIDDEN", "FORBIDDEN", null);
  assert.equal(await controller.removeFromRoster(), false);
  const state = controller.getState();
  assert.equal(state.dialog, "remove-from-roster");
  assert.equal(state.removeFromRosterError, "Only site coordinators remove a site coordinator from the roster.");
  assert.equal(state.error, null);
  controller.stop();
});

test("a SELF refusal keeps the removal dialog open with the own-row sentence", async () => {
  const store = rosterStore();
  const { controller } = await accountDrawer(store);
  controller.openDialog("remove-from-roster", { volunteerId: "v-1" });
  store.failRemove = accountRefusal("VALIDATION", "VT007", "SELF");
  assert.equal(await controller.removeFromRoster(), false);
  const state = controller.getState();
  assert.equal(state.dialog, "remove-from-roster");
  assert.equal(state.removeFromRosterError, "You can't remove yourself from the roster.");
  assert.equal(state.error, null);
  assert.equal(state.busy, false);
  controller.stop();
});

test("CONFLICT on removal goes to the banner and re-reads the list", async () => {
  const store = rosterStore();
  const { controller } = await accountDrawer(store);
  controller.openDialog("remove-from-roster", { volunteerId: "v-1" });
  store.volunteers = [{ ...ROSTER_VOLUNTEER, revision: 5 }];
  store.failRemove = Object.assign(new Error("stale"), { code: "CONFLICT" });
  const reads = volunteerReads(store);
  await assert.rejects(() => controller.removeFromRoster(), (error) => error.code === "CONFLICT");
  const state = controller.getState();
  assert.equal(state.error.message, VOLUNTEER_CONFLICT_MESSAGE);
  assert.equal(state.removeFromRosterError, null);
  assert.equal(volunteerReads(store), reads + 1);
  assert.equal(state.volunteers[0].revision, 5);
  assert.equal(state.dialog, "volunteer", "back in the drawer, which shows the banner");
  assert.equal(state.busy, false);
  controller.stop();
});

test("a removal whose answer never came keeps the action id for the next press", async () => {
  const store = rosterStore();
  const { controller } = await accountDrawer(store);
  controller.openDialog("remove-from-roster", { volunteerId: "v-1" });
  store.failRemove = Object.assign(new Error("offline"), { code: "OFFLINE" });
  await assert.rejects(() => controller.removeFromRoster(), (error) => error.code === "OFFLINE");
  controller.openDialog("remove-from-roster", { volunteerId: "v-1" });
  assert.equal(await controller.removeFromRoster(), true);
  const sent = removals(store);
  assert.equal(sent.length, 2);
  assert.equal(sent[1].actionId, sent[0].actionId);
  controller.stop();
});

test("a removal of a volunteer gone from the list is refused as gone, sending nothing", async () => {
  const store = rosterStore();
  const { controller } = await accountDrawer(store);
  controller.openDialog("remove-from-roster", { volunteerId: "v-1" });
  store.volunteers = [];
  await controller.loadVolunteers();
  await assert.rejects(() => controller.removeFromRoster(), (error) => error.code === "NOT_FOUND");
  assert.equal(controller.getState().error.message, "This volunteer could not be opened. Close this and try again.");
  assert.equal(store.calls.includes("removeFromRoster"), false);
  controller.stop();
});

// After a re-add (#269, design D10)
const NADIA_BACK = Object.freeze({
  ...ROSTER_VOLUNTEER,
  id: "e-1",
  name: "Nadia Kerr",
  email: "nadia@example.org",
  revision: 8,
  account: { status: "deactivated", revision: 3 },
});

test("after saving a picked earlier volunteer whose account is deactivated, the drawer stays open with the notice", async () => {
  const store = rosterStore();
  const controller = await earlierRoster(store);
  controller.openDialog("volunteer", null);
  controller.pickReturningVolunteer("e-1");
  store.volunteers = [{ ...ROSTER_VOLUNTEER }, { ...NADIA_BACK }];
  const values = { ...VOLUNTEER_PAYLOAD, email: "nadia@example.org", name: "Nadia Kerr" };
  assert.equal(await controller.saveVolunteer(values), true);
  const state = controller.getState();
  assert.equal(state.dialog, "volunteer");
  assert.equal(state.dialogContext.volunteerId, "e-1");
  assert.equal(state.dialogContext.returning, undefined);
  assert.deepEqual(state.volunteerAccountNotice, {
    kind: "info",
    text: "Nadia Kerr is back on this season's roster. Their account is deactivated. Reactivate it so they can sign in.",
  });
  controller.stop();
});

test("any other save still closes the drawer: a picked earlier volunteer with no account, and a plain Edit", async () => {
  const store = rosterStore();
  const controller = await earlierRoster(store);
  controller.openDialog("volunteer", null);
  controller.pickReturningVolunteer("e-1");
  store.volunteers = [{ ...ROSTER_VOLUNTEER }, { ...NADIA_BACK, account: { status: "none", revision: null } }];
  assert.equal(await controller.saveVolunteer({ ...VOLUNTEER_PAYLOAD, email: "nadia@example.org", name: "Nadia Kerr" }), true);
  // Still the pick: the page closes the drawer on true.
  assert.deepEqual(controller.getState().dialogContext, { volunteerId: "e-1", returning: true });
  assert.equal(controller.getState().volunteerAccountNotice, null);
  // A plain Edit of someone whose account is deactivated is not a re-add.
  store.volunteers = [{ ...ROSTER_VOLUNTEER, account: { status: "deactivated", revision: 2 } }];
  await controller.loadVolunteers();
  controller.openDialog("volunteer", { volunteerId: "v-1" });
  assert.equal(await controller.saveVolunteer(VOLUNTEER_PAYLOAD), true);
  assert.deepEqual(controller.getState().dialogContext, { volunteerId: "v-1" });
  assert.equal(controller.getState().volunteerAccountNotice, null);
  controller.stop();
});

// ---------------------------------------------------------------------------
// The workspace switch: the controller's side (change add-workspace-switch)
// ---------------------------------------------------------------------------

const SIDE_KEY = "vitally.workspace-side:p1";
const bothSidesPeople = [{ id: "person-sam", name: "Sam", capabilities: ["admin", "prepare"] }];
const bothSidesStore = (overrides = {}) => adminStaffStore({ people: bothSidesPeople, ...overrides });

test("sign-in uses the remembered side", async () => {
  const { controller } = build({ store: bothSidesStore(), localStorage: fakeSession({ [SIDE_KEY]: "cases" }) });
  await controller.start();
  assert.equal(controller.getState().workspaceSide, "cases");
  controller.stop();
});

test("nothing remembered opens Office, also when storage throws", async () => {
  const first = build({ store: bothSidesStore(), localStorage: fakeSession() });
  await first.controller.start();
  assert.equal(first.controller.getState().workspaceSide, "office");
  first.controller.stop();
  const blocked = {
    getItem() { throw new Error("blocked"); },
    setItem() { throw new Error("blocked"); },
    removeItem() {},
  };
  const second = build({ store: bothSidesStore(), localStorage: blocked });
  await second.controller.start();
  assert.equal(second.controller.getState().workspaceSide, "office");
  second.controller.stop();
});

test("sign-out keeps the remembered side, and a second user does not inherit it", async () => {
  const localStorage = fakeSession({ [SIDE_KEY]: "cases" });
  const { controller } = build({ store: bothSidesStore(), localStorage });
  await controller.start();
  await controller.signOut();
  assert.equal(localStorage.raw(SIDE_KEY), "cases");
  controller.stop();
  const other = build({
    store: fakeStore({
      principal: { userId: "p2", workspaceId: "w1", access: "staff", personId: "person-sam" },
      people: bothSidesPeople,
    }),
    localStorage,
  });
  await other.controller.start();
  assert.equal(other.controller.getState().workspaceSide, "office");
  other.controller.stop();
});

test("pressing Cases on a case page keeps the case and resets the tab", async () => {
  const localStorage = fakeSession();
  const store = bothSidesStore({ cases: [sampleCase()] });
  const { controller } = build({ store, localStorage });
  await controller.start();
  await controller.selectCase("fixture-a");
  controller.setCaseTab("contacts");
  assert.equal(controller.getState().caseTab, "contacts");
  await controller.setWorkspaceSide("cases");
  const state = controller.getState();
  assert.equal(state.screen, "staff-case");
  assert.equal(state.selectedCaseId, "fixture-a");
  assert.equal(state.caseTab, "overview");
  assert.equal(state.workspaceSide, "cases");
  assert.equal(localStorage.raw(SIDE_KEY), "cases");
  controller.stop();
});

test("pressing Cases on All cases lands on the board; on Volunteers it stays", async () => {
  const { controller } = build({ store: bothSidesStore(), localStorage: fakeSession() });
  await controller.start();
  controller.navigate("office-cases");
  await controller.setWorkspaceSide("cases");
  assert.equal(controller.getState().screen, "staff");
  await controller.setWorkspaceSide("office");
  controller.navigate("office-volunteers");
  await controller.setWorkspaceSide("cases");
  assert.equal(controller.getState().screen, "office-volunteers");
  controller.stop();
});

test("pressing Cases on Add a case lands on the board and clears the office draft", async () => {
  const { controller } = build({ store: bothSidesStore(), localStorage: fakeSession() });
  await controller.start();
  await controller.openAddCase();
  assert.equal(controller.getState().screen, "office-add-case");
  assert.equal(controller.getState().officeDraft, true);
  await controller.setWorkspaceSide("cases");
  const state = controller.getState();
  assert.equal(state.screen, "staff");
  assert.equal(state.workspaceSide, "cases");
  assert.equal(state.officeDraft, false);
  assert.equal(state.officeDraftCaseId, null);
  assert.equal(state.addCaseShowMissing, false);
  assert.equal(state.error, null);
  controller.stop();
});

test("pressing the pressed side does nothing", async () => {
  const localStorage = fakeSession();
  const { controller, renders } = build({ store: bothSidesStore(), localStorage });
  await controller.start();
  const before = renders.count;
  await controller.setWorkspaceSide("office");
  assert.equal(renders.count, before, "no render");
  assert.equal(localStorage.raw(SIDE_KEY), null, "no write");
  controller.stop();
});

test("a person with one side has no switch: pressing does nothing", async () => {
  const localStorage = fakeSession();
  const { controller } = build({ store: adminStaffStore(), localStorage });
  await controller.start();
  await controller.setWorkspaceSide("cases");
  assert.equal(localStorage.raw(SIDE_KEY), null);
  controller.stop();
});

test("an admin in Cases opening a Received case starts nothing; switching to Office starts screening", async () => {
  const store = bothSidesStore({ cases: [RECEIVED] });
  const { controller } = build({ store, localStorage: fakeSession({ [SIDE_KEY]: "cases" }) });
  await controller.start();
  await controller.selectCase("case-r");
  await tick();
  assert.equal(startWrites(store).length, 0);
  await controller.setWorkspaceSide("office");
  await tick();
  assert.equal(startWrites(store).length, 1);
  controller.stop();
});

test("an Intaker never starts screening", async () => {
  const store = adminStaffStore({
    cases: [RECEIVED],
    people: [{ id: "person-sam", name: "Sam", capabilities: ["receive_documents"] }],
  });
  const { controller } = build({ store, localStorage: fakeSession() });
  await controller.start();
  await controller.selectCase("case-r");
  await tick();
  assert.equal(startWrites(store).length, 0);
  controller.stop();
});

test("the Workload is readable on Cases for an admin", async () => {
  const store = workloadStore({
    people: [
      { id: "person-sam", name: "Sam Lee", capabilities: ["admin", "prepare"] },
      { id: "v-1", name: "Mira Patel", capabilities: ["prepare"] },
    ],
  });
  const { controller } = build({ store, localStorage: fakeSession({ [SIDE_KEY]: "cases" }) });
  await controller.start();
  controller.navigate("office-volunteers");
  await controller.setVolunteerTab("workload");
  assert.equal(controller.getState().volunteerTab, "workload");
  assert.equal(volunteerReads(store), 1);
  controller.stop();
});

// ---------------------------------------------------------------------------
// Capability changes mid-session (change add-workspace-switch, design D10)
// ---------------------------------------------------------------------------
const SIDE_KEY_RILEY = "vitally.workspace-side:user-riley";
const writesTo = (storage) => {
  const writes = [];
  const set = storage.setItem;
  storage.setItem = (key, value) => {
    writes.push(key);
    set(key, value);
  };
  return writes;
};
const caps = (capabilities, isAdmin = capabilities.includes("admin")) => ({ ...RILEY_CLEARED, capabilities, isAdmin });
const sideStart = async (capabilities, remembered) => {
  const localStorage = fakeSession(remembered ? { [SIDE_KEY_RILEY]: remembered } : {});
  const store = staffStore({ cases: [{ ...SETUP_CASE }], clearance: caps(capabilities) });
  const built = build({ store, localStorage });
  await built.controller.start();
  return { ...built, store, localStorage, writes: writesTo(localStorage) };
};

test("gaining Admin keeps the board and the storage", async () => {
  const { controller, store, localStorage, writes } = await sideStart(["prepare"], "cases");
  assert.equal(controller.getState().screen, "staff");
  store.nextClearance = caps(["prepare", "admin", "followup"]);
  await controller.checkClearance();
  const state = controller.getState();
  assert.equal(state.screen, "staff");
  assert.equal(state.workspaceSide, "cases");
  assert.match(staffScreen(state), /Work board/);
  assert.deepEqual(writes, []);
  assert.equal(localStorage.raw(SIDE_KEY_RILEY), "cases");
  controller.stop();
});

test("losing the current side lands on the other", async () => {
  const { controller, store, localStorage, writes } = await sideStart(["admin", "followup", "review"], "cases");
  assert.equal(controller.getState().workspaceSide, "cases");
  store.nextClearance = caps(["admin", "followup"]);
  await controller.checkClearance();
  assert.equal(controller.getState().workspaceSide, "office");
  assert.deepEqual(writes, []);
  assert.equal(localStorage.raw(SIDE_KEY_RILEY), "cases", "the remembered side is not rewritten");
  controller.stop();
});

test("losing the other side keeps the screen", async () => {
  const { controller, store, writes } = await sideStart(["admin", "followup", "review"], "cases");
  await controller.selectCase("case-a");
  store.nextClearance = caps(["followup", "review"], false);
  await controller.checkClearance();
  const state = controller.getState();
  assert.equal(state.workspaceSide, "cases");
  assert.equal(state.screen, "staff-case");
  assert.deepEqual(writes, []);
  controller.stop();
});

test("a reload after gaining Admin with nothing stored opens Office", async () => {
  const first = await sideStart(["prepare"]);
  first.store.nextClearance = caps(["prepare", "admin", "followup"]);
  await first.controller.checkClearance();
  assert.equal(first.localStorage.raw(SIDE_KEY_RILEY), null);
  first.controller.stop();
  const store = staffStore({ cases: [{ ...SETUP_CASE }], clearance: caps(["prepare", "admin", "followup"]) });
  const second = build({ store, localStorage: first.localStorage });
  await second.controller.start();
  assert.equal(second.controller.getState().workspaceSide, "office");
  second.controller.stop();
});

test("losing the Office side on All cases goes home", async () => {
  const { controller, store } = await sideStart(["admin", "followup", "prepare"], "office");
  controller.navigate("office-cases");
  store.nextClearance = caps(["prepare"], false);
  await controller.checkClearance();
  const state = controller.getState();
  assert.equal(state.screen, "staff");
  assert.equal(state.workspaceSide, "cases");
  controller.stop();
});

// ---------------------------------------------------------------------------
// Season export (change add-season-export, design D8)
// ---------------------------------------------------------------------------

const exportAnswer = () => ({
  season: 2026,
  exportedAt: "2026-11-27T20:05:00Z",
  exportedByName: "Dana Wu",
  cases: [],
  events: [],
  clientEvents: [],
  documentRequests: [],
  followups: [],
  contactLog: [],
  contactAttempts: [],
  helpRequests: [],
});

async function onExportSeason() {
  const built = await onSettingsScreen();
  const { store } = built;
  store.settings.season = 2026;
  store.exportFailure = null;
  store.exportGate = null;
  store.exportSeason = async () => {
    store.calls.push("exportSeason");
    if (store.exportGate) await store.exportGate;
    const error = store.exportFailure;
    store.exportFailure = null;
    if (error) throw error;
    return exportAnswer();
  };
  await built.controller.loadSeasonSettings();
  built.controller.openDialog("export-season");
  return built;
}

test("season export: success returns the file, sets Last export and closes the dialog", async () => {
  const { store, controller } = await onExportSeason();
  assert.match(dialog(controller.getState()), /Export the 2026 season/);
  const file = await controller.exportSeason();
  assert.match(file.filename, /^vitally-2026-export-\d{4}-\d{2}-\d{2}\.zip$/);
  assert.ok(file.bytes instanceof Uint8Array && file.bytes.length > 0);
  const state = controller.getState();
  assert.deepEqual(state.seasonSettings.lastExport, { name: "Dana Wu", exportedAt: "2026-11-27T20:05:00Z" });
  assert.equal(state.dialog, null);
  assert.equal(state.seasonSettingsUi.exportBusy, false);
  assert.equal(store.calls.filter((c) => c === "exportSeason").length, 1);
  controller.stop();
});

test("season export: FORBIDDEN closes the dialog and reads Season settings again", async () => {
  const { store, controller } = await onExportSeason();
  const reads = settingsReads(store);
  store.exportFailure = settingsRefusal("FORBIDDEN");
  assert.equal(await controller.exportSeason(), null);
  const state = controller.getState();
  assert.equal(state.dialog, null);
  assert.equal(settingsReads(store), reads + 1);
  assert.equal(state.seasonSettingsUi.exportBusy, false);
  assert.equal(state.seasonSettings.lastExport ?? null, null);
  controller.stop();
});

test("season export: another error keeps the dialog open and clears the busy flag", async () => {
  const { store, controller } = await onExportSeason();
  store.exportFailure = Object.assign(new Error("Network error."), { code: "OFFLINE" });
  assert.equal(await controller.exportSeason(), null);
  const state = controller.getState();
  assert.equal(state.dialog, "export-season");
  assert.equal(state.error.code, "OFFLINE");
  assert.equal(state.seasonSettingsUi.exportBusy, false);
  assert.doesNotMatch(dialog(state), /Preparing…/);
  // It can be pressed again.
  assert.ok(await controller.exportSeason());
  controller.stop();
});

test("season export: an answer after sign-out downloads and writes nothing", async () => {
  const { store, controller } = await onExportSeason();
  let release;
  store.exportGate = new Promise((resolve) => (release = resolve));
  const pending = controller.exportSeason();
  await new Promise((resolve) => setImmediate(resolve));
  await controller.signOut();
  release();
  assert.equal(await pending, null);
  const state = controller.getState();
  assert.equal(state.seasonSettings, null);
  assert.equal(state.dialog, null);
  assert.equal(state.seasonSettingsUi.exportBusy ?? false, false);
  controller.stop();
});

test("season export: a dialog opened meanwhile is not closed by the answer", async () => {
  const { store, controller } = await onExportSeason();
  let release;
  store.exportGate = new Promise((resolve) => (release = resolve));
  const pending = controller.exportSeason();
  await new Promise((resolve) => setImmediate(resolve));
  controller.openDialog("start-season");
  release();
  assert.ok(await pending);
  assert.equal(controller.getState().dialog, "start-season");
  controller.stop();
});

test("season export: a wake refresh during the export still returns the file and clears busy", async () => {
  const { store, controller, events } = await onExportSeason();
  let release;
  store.exportGate = new Promise((resolve) => (release = resolve));
  const pending = controller.exportSeason();
  await new Promise((resolve) => setImmediate(resolve));
  const before = controller.getState().principal;
  await events.emit("focus");
  release();
  assert.ok(await pending, "the same user's export is still downloaded");
  const state = controller.getState();
  assert.equal(state.principal.userId, before.userId);
  assert.equal(state.seasonSettingsUi.exportBusy, false);
  assert.ok(state.seasonSettings.lastExport);
  controller.stop();
});

test("season export: leaving Season settings and returning keeps the busy flag", async () => {
  const { store, controller } = await onExportSeason();
  let release;
  store.exportGate = new Promise((resolve) => (release = resolve));
  const pending = controller.exportSeason();
  await new Promise((resolve) => setImmediate(resolve));
  controller.navigate("office-home");
  controller.navigate("office-settings");
  assert.equal(controller.getState().seasonSettingsUi.exportBusy, true);
  release();
  await pending;
  assert.equal(controller.getState().seasonSettingsUi.exportBusy, false);
  controller.stop();
});

test("season export: Escape (closeDialog) keeps the dialog while the export runs", async () => {
  const { store, controller } = await onExportSeason();
  let release;
  store.exportGate = new Promise((resolve) => (release = resolve));
  const pending = controller.exportSeason();
  await new Promise((resolve) => setImmediate(resolve));
  controller.closeDialog();
  assert.equal(controller.getState().dialog, "export-season");
  release();
  assert.ok(await pending);
  controller.openDialog("export-season");
  controller.closeDialog();
  assert.equal(controller.getState().dialog, null, "closes again once it is done");
  controller.stop();
});

test("season export: NOT_CLEARED shows the setup screen and downloads nothing", async () => {
  const { store, controller } = await onExportSeason();
  store.nextClearance = async () => ({ ...UNCLEARED });
  store.exportFailure = settingsRefusal("NOT_CLEARED");
  assert.equal(await controller.exportSeason(), null);
  await controller.checkClearance();
  const state = controller.getState();
  assert.equal(state.principal.clearance.cleared, false);
  assert.equal(state.seasonSettingsUi?.exportBusy ?? false, false);
  assert.equal(state.error, null);
  controller.stop();
});

test("season export: a second press while one is in flight sends nothing", async () => {
  const { store, controller } = await onExportSeason();
  let release;
  store.exportGate = new Promise((resolve) => (release = resolve));
  const first = controller.exportSeason();
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(controller.getState().seasonSettingsUi.exportBusy, true);
  assert.match(dialog(controller.getState()), /Preparing…/);
  assert.match(dialog(controller.getState()), /<button class="close-btn"[^>]*disabled/);
  assert.equal(await controller.exportSeason(), null);
  assert.equal(store.calls.filter((c) => c === "exportSeason").length, 1);
  release();
  assert.ok(await first);
  assert.equal(controller.getState().seasonSettingsUi.exportBusy, false);
  controller.stop();
});

// ---------------------------------------------------------------------------
// Pausing the service (change add-pause-service, design D6).
// ---------------------------------------------------------------------------

const PAUSED_STATE = Object.freeze({
  paused: true,
  pausedAt: "2027-02-06T15:00:00Z",
  pausedByName: "Jordan Lee",
  canResume: false,
  access: "staff",
});

function pausedWindow({ store = adminStaffStore({ cases: [sampleCase()] }), ...options } = {}) {
  const reloads = [];
  const built = build({ store, reload: () => reloads.push("reload"), ...options });
  return { store, reloads, ...built };
}

test("load reads the service state before the principal", async () => {
  const { store, controller } = pausedWindow();
  await controller.start();
  assert.equal(store.calls[0], "getServiceState");
  assert.ok(store.calls.indexOf("getPrincipal") > 0, store.calls.join());
  assert.equal(controller.getState().paused, null, "an open workspace is not paused");
  controller.stop();
});

test("load in a paused workspace sets the paused state and reads no list", async () => {
  const sessionStorage = fakeSession();
  const { store, controller } = pausedWindow({ sessionStorage });
  store.serviceState = { ...PAUSED_STATE };
  await controller.start();
  const state = controller.getState();
  assert.deepEqual(state.paused, {
    pausedAt: "2027-02-06T15:00:00Z",
    pausedByName: "Jordan Lee",
    canResume: false,
    access: "staff",
  });
  assert.equal(state.principal, null);
  assert.deepEqual(store.calls, ["getServiceState"], "nothing else is read");
  assert.equal(store.subscriptions, 1, "the channel opens, so the resume arrives");
  assert.deepEqual(sessionStorage.keys(), [], "no place is saved");
  controller.stop();
});

test("load in a paused workspace clears the place this window saved before", async () => {
  // A window that first loads while paused reads no principal, so the place
  // it saved before the pause goes here; the resume then loads on home.
  const sessionStorage = fakeSession({
    "vitally:client:v1:user-1": JSON.stringify({ screen: "case", selectedCaseId: "case-a" }),
  });
  const { store, controller } = pausedWindow({ sessionStorage });
  store.serviceState = { ...PAUSED_STATE };
  await controller.start();
  assert.ok(controller.getState().paused);
  assert.equal(sessionStorage.raw("vitally:client:v1:user-1"), null, "the saved place is cleared");
  controller.stop();
});

test("a PAUSED refusal sets the paused state", async () => {
  const store = fakeStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "draft", revision: 1, answers: {} }],
  });
  const { controller } = pausedWindow({ store });
  await controller.start();
  await controller.selectCase("case-a");
  controller.editAnswers({ tp_first_name: "Mei" });
  store.serviceState = { ...PAUSED_STATE, access: "applicant" };
  store.failNext = Object.assign(new Error("ViTally is temporarily unavailable."), { code: "PAUSED" });
  const before = store.calls.length;
  await assert.rejects(controller.saveAnswers(), (error) => error.code === "PAUSED");
  await tick();
  await tick();
  const state = controller.getState();
  assert.equal(store.calls.slice(before).filter((call) => call === "getServiceState").length, 1);
  assert.deepEqual(state.paused, {
    pausedAt: "2027-02-06T15:00:00Z",
    pausedByName: "Jordan Lee",
    canResume: false,
    access: "applicant",
  });
  controller.stop();
});

test("realtime pause sets the paused state", async () => {
  const { store, controller } = pausedWindow();
  await controller.start();
  store.serviceState = { ...PAUSED_STATE };
  const before = store.calls.length;
  await store.handlers.onChange({ table: "workspaces", eventType: "UPDATE", id: "w1", caseId: null, pausedAt: "2027-02-06T15:00:00Z" });
  assert.equal(controller.getState().paused?.pausedAt, "2027-02-06T15:00:00Z");
  assert.equal(controller.getState().paused?.pausedByName, "Jordan Lee");
  assert.deepEqual(store.calls.slice(before), ["getServiceState"], "no list is re-read");
  controller.stop();
});

test("a pause drops the window's saved place, so the resume loads on the home screen", async () => {
  const sessionStorage = fakeSession();
  const { store, controller } = pausedWindow({ sessionStorage });
  await controller.start();
  const placeKeys = () => sessionStorage.keys().filter((key) => key.startsWith("vitally:client:v1:"));
  assert.equal(placeKeys().length, 1, "an open window saves its place");
  store.serviceState = { ...PAUSED_STATE };
  await store.handlers.onChange({ table: "workspaces", eventType: "UPDATE", id: "w1", caseId: null, pausedAt: "2027-02-06T15:00:00Z" });
  assert.ok(controller.getState().paused);
  assert.deepEqual(placeKeys(), [], "the paused window still holds its place");
  controller.stop();
});

test("a refresh refused with PAUSED partway through saves no place", async () => {
  const sessionStorage = fakeSession();
  const store = fakeStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "draft", revision: 1, answers: {} }],
  });
  const { controller } = pausedWindow({ store, sessionStorage });
  await controller.start();
  await controller.selectCase("case-a");
  const placeKeys = () => sessionStorage.keys().filter((key) => key.startsWith("vitally:client:v1:"));
  assert.equal(placeKeys().length, 1, "an open window saves its place");
  // The refresh passes its paused check, then its list read is held.
  let refuse;
  const held = new Promise((resolve) => {
    refuse = resolve;
  });
  const listCases = store.listCases;
  store.listCases = async () => {
    store.listCases = listCases;
    await held;
    throw Object.assign(new Error("ViTally is temporarily unavailable."), { code: "PAUSED" });
  };
  const refreshing = controller.refresh();
  await tick();
  // The pause lands while the read is out: the window drops its place.
  store.serviceState = { ...PAUSED_STATE, access: "applicant" };
  await store.handlers.onChange({ table: "workspaces", eventType: "UPDATE", id: "w1", caseId: null, pausedAt: "2027-02-06T15:00:00Z" });
  assert.ok(controller.getState().paused);
  assert.deepEqual(placeKeys(), [], "the pause kept the place");
  // The held read is refused with PAUSED and the refresh runs to its end.
  refuse();
  await refreshing.catch(() => {});
  await tick();
  await tick();
  assert.ok(controller.getState().paused);
  assert.deepEqual(placeKeys(), [], "the refresh saved the place back while paused");
  controller.stop();
});

test("realtime resume reloads", async () => {
  const { store, controller, reloads } = pausedWindow();
  store.serviceState = { ...PAUSED_STATE };
  await controller.start();
  assert.ok(controller.getState().paused);
  // Another workspaces change during the pause changes nothing.
  await store.handlers.onChange({ table: "workspaces", eventType: "UPDATE", id: "w1", caseId: null, pausedAt: "2027-02-06T15:00:00Z" });
  assert.deepEqual(reloads, []);
  await store.handlers.onChange({ table: "workspaces", eventType: "UPDATE", id: "w1", caseId: null, pausedAt: null });
  assert.deepEqual(reloads, ["reload"]);
  controller.stop();
});

test("a workspaces change with no pause on an open window re-reads as before and never reloads", async () => {
  const { store, controller, reloads } = pausedWindow();
  await controller.start();
  const before = store.calls.length;
  await store.handlers.onChange({ table: "workspaces", eventType: "UPDATE", id: "w1", caseId: null, pausedAt: null });
  assert.deepEqual(reloads, []);
  assert.equal(controller.getState().paused, null);
  assert.ok(store.calls.slice(before).includes("getWorkspace"));
  controller.stop();
});

test("a late pause on a released channel changes nothing for a signed-out window", async () => {
  const { store, controller, reloads } = pausedWindow();
  await controller.start();
  const late = store.handlers;
  await controller.signOut();
  store.serviceState = { ...PAUSED_STATE };
  const before = store.calls.length;
  await late.onChange({ table: "workspaces", eventType: "UPDATE", id: "w1", caseId: null, pausedAt: "2027-02-06T15:00:00Z" });
  assert.equal(controller.getState().paused, null);
  assert.deepEqual(store.calls.slice(before), []);
  assert.deepEqual(reloads, []);
  controller.stop();
});

test("signing out while a pause read is out leaves the signed-out window as it is", async () => {
  const { store, controller } = pausedWindow();
  await controller.start();
  let release;
  store.getServiceState = () => new Promise((resolve) => (release = resolve));
  const change = store.handlers.onChange({ table: "workspaces", eventType: "UPDATE", id: "w1", caseId: null, pausedAt: "2027-02-06T15:00:00Z" });
  await controller.signOut();
  release({ ...PAUSED_STATE });
  await change;
  assert.equal(controller.getState().paused, null);
  controller.stop();
});

test("sign out while a paused wake's read is out", async () => {
  const { store, controller, events, reloads } = pausedWindow();
  store.serviceState = { ...PAUSED_STATE };
  await controller.start();
  assert.ok(controller.getState().paused);
  let release;
  store.getServiceState = () => new Promise((resolve) => (release = resolve));
  const wake = events.emit("focus");
  await controller.signOut();
  release({ ...PAUSED_STATE });
  await wake;
  assert.equal(controller.getState().paused, null, "the sign-in form stays");
  assert.deepEqual(reloads, []);
  controller.stop();
});

test("sign out while an open window's wake read is out", async () => {
  const { store, controller, events } = pausedWindow();
  await controller.start();
  let release;
  store.getServiceState = () => new Promise((resolve) => (release = resolve));
  const wake = events.emit("focus");
  await controller.signOut();
  release({ ...PAUSED_STATE });
  await wake;
  assert.equal(controller.getState().paused, null);
  controller.stop();
});

test("sign out while load's service-state read is out", async () => {
  const { store, controller } = pausedWindow();
  let release;
  store.getServiceState = () => new Promise((resolve) => (release = resolve));
  const started = controller.start();
  await tick();
  await controller.signOut();
  release({ ...PAUSED_STATE });
  await started;
  assert.equal(controller.getState().paused, null);
  assert.equal(store.subscriptions, 0, "no channel for the signed-out window");
  assert.ok(!store.calls.includes("getPrincipal"));
  controller.stop();
});

test("a PAUSED refusal of load's getPrincipal after a sign-out leaves the window signed out", async () => {
  const { store, controller, reloads } = pausedWindow();
  let reject;
  store.getPrincipal = () => {
    store.calls.push("getPrincipal");
    return new Promise((_, fail) => (reject = fail));
  };
  const started = controller.start();
  await tick();
  await tick();
  assert.ok(reject, "getPrincipal is out");
  await controller.signOut();
  // The read made after the sign-out fails: unreadable.
  store.serviceState = Object.assign(new Error("no session"), { code: "FORBIDDEN" });
  reject(Object.assign(new Error("ViTally is temporarily unavailable."), { code: "PAUSED" }));
  await started;
  await tick();
  await tick();
  const state = controller.getState();
  assert.equal(state.paused, null, "no paused screen over the sign-in form");
  assert.equal(state.session, "none");
  assert.equal(state.error, null);
  assert.deepEqual(reloads, []);
  controller.stop();
});

test("a sign-out while pauseService is out applies nothing of its answer", async () => {
  const { store, controller } = pausedWindow();
  await controller.start();
  let release;
  store.pauseService = () => new Promise((resolve) => (release = resolve));
  const pausing = controller.pauseService();
  await controller.signOut();
  release({ ...PAUSED_STATE, canResume: true });
  await pausing;
  assert.equal(controller.getState().paused, null);
  controller.stop();
});

test("a new user's PAUSED refusal never joins the old user's pending pause read", async () => {
  const store = fakeStore({
    cases: [{ id: "case-a", reference: "VT-AAAA-BBBB", stage: "draft", revision: 1, answers: {} }],
  });
  const auth = { ...idleAuth(), verifyCode: async () => {} };
  const { controller } = pausedWindow({ store, auth });
  await controller.start();
  await controller.selectCase("case-a");
  controller.editAnswers({ tp_first_name: "Mei" });
  // The old user's pause read stays out.
  const answer = store.getServiceState.bind(store);
  let releaseOld;
  store.getServiceState = () => {
    store.calls.push("getServiceState");
    return new Promise((resolve) => (releaseOld = resolve));
  };
  store.failNext = Object.assign(new Error("ViTally is temporarily unavailable."), { code: "PAUSED" });
  await assert.rejects(controller.saveAnswers());
  await tick();
  assert.ok(releaseOld, "the old user's read is out");
  await controller.signOut();
  store.getServiceState = answer;
  await controller.verifyCode("123456");
  assert.ok(controller.getState().principal, "the new user is signed in");
  await controller.selectCase("case-a");
  controller.editAnswers({ tp_first_name: "Lan" });
  store.serviceState = { ...PAUSED_STATE, access: "applicant" };
  const before = store.calls.filter((call) => call === "getServiceState").length;
  store.failNext = Object.assign(new Error("ViTally is temporarily unavailable."), { code: "PAUSED" });
  await assert.rejects(controller.saveAnswers());
  await tick();
  await tick();
  assert.equal(store.calls.filter((call) => call === "getServiceState").length, before + 1, "a read of its own");
  assert.equal(controller.getState().paused?.pausedByName, "Jordan Lee");
  // The old read lands late and changes nothing.
  releaseOld({ paused: false, pausedAt: null, pausedByName: null, canResume: false, access: "applicant" });
  await tick();
  assert.equal(controller.getState().paused?.pausedByName, "Jordan Lee");
  controller.stop();
});

test("a sign-out in another tab reaches a paused window", async () => {
  let onAuth = null;
  const auth = { ...idleAuth(), subscribe: (handler) => ((onAuth = handler), () => {}) };
  const { store, controller } = pausedWindow({ auth });
  store.serviceState = { ...PAUSED_STATE };
  await controller.start();
  assert.ok(controller.getState().paused);
  assert.equal(store.subscriptions, 1);
  onAuth({ event: "SIGNED_OUT" });
  assert.equal(controller.getState().paused, null);
  assert.equal(store.released, 1, "the channel is released");
  controller.stop();
});

test("wake while paused re-checks, and reloads once resumed", async () => {
  const { store, controller, events, reloads } = pausedWindow();
  store.serviceState = { ...PAUSED_STATE };
  await controller.start();
  await events.emit("focus");
  assert.deepEqual(reloads, [], "still paused: no reload");
  assert.deepEqual(store.calls.filter((call) => call !== "getServiceState"), [], "a paused wake reads nothing else");
  store.serviceState = { ...PAUSED_STATE, paused: false, pausedAt: null, pausedByName: null };
  await events.emit("focus");
  assert.deepEqual(reloads, ["reload"]);
  controller.stop();
});

test("wake while open finds a pause (a window with no channel)", async () => {
  const { store, controller, events } = pausedWindow();
  await controller.start();
  store.serviceState = { ...PAUSED_STATE };
  const before = store.calls.length;
  await events.emit("focus");
  assert.equal(store.calls[before], "getServiceState", "the service state is read first");
  assert.equal(controller.getState().paused?.pausedByName, "Jordan Lee");
  assert.deepEqual(store.calls.slice(before), ["getServiceState"], "nothing else is read");
  controller.stop();
});

test("no connection notice over the paused screen", async () => {
  const { store, controller } = pausedWindow();
  store.serviceState = { ...PAUSED_STATE };
  await controller.start();
  store.handlers.onConnection("reconnecting");
  assert.equal(connectionNotice(controller.getState()), "");
  controller.stop();
});

test("resumeService calls the store and then reloads", async () => {
  const { store, controller, reloads } = pausedWindow();
  store.serviceState = { ...PAUSED_STATE, canResume: true };
  await controller.start();
  await controller.resumeService();
  assert.equal(store.calls.at(-1), "resumeService");
  assert.deepEqual(reloads, ["reload"]);
  controller.stop();
});

test("pauseService calls the store and sets the paused state from its answer", async () => {
  const { store, controller, reloads } = pausedWindow();
  await controller.start();
  await controller.pauseService();
  assert.equal(store.calls.at(-1), "pauseService");
  assert.deepEqual(controller.getState().paused, {
    pausedAt: "2027-02-06T15:00:00Z",
    pausedByName: "Jordan Lee",
    canResume: true,
    access: "staff",
  });
  assert.deepEqual(reloads, []);
  controller.stop();
});

test("a pause closes the open dialog and drops the refusal's message", async () => {
  const { store, controller } = pausedWindow();
  await controller.start();
  controller.openDialog("help");
  store.serviceState = PAUSED_STATE;
  await store.handlers.onChange({ table: "workspaces", eventType: "UPDATE", id: "w1", pausedAt: PAUSED_STATE.pausedAt });
  const state = controller.getState();
  assert.ok(state.paused);
  assert.equal(state.dialog, null);
  assert.equal(state.error, null);
});

test("pauseService is busy while the call is out, and not after a refusal", async () => {
  const { store, controller } = pausedWindow();
  await controller.start();
  controller.openDialog("pause-service");
  let refuse;
  store.pauseService = () => new Promise((resolve, reject) => (refuse = reject));
  const pausing = controller.pauseService();
  assert.equal(controller.getState().busy, true);
  refuse(Object.assign(new Error("Not allowed."), { code: "FORBIDDEN" }));
  await pausing;
  assert.equal(controller.getState().busy, false);
  assert.equal(controller.getState().dialog, "pause-service", "the dialog stays to say why");
});

test("resumeService is busy while the call is out, and not after a refusal", async () => {
  const { store, controller, reloads } = pausedWindow();
  store.serviceState = { ...PAUSED_STATE, canResume: true };
  await controller.start();
  let refuse;
  store.resumeService = () => new Promise((resolve, reject) => (refuse = reject));
  const resuming = controller.resumeService();
  assert.equal(controller.getState().busy, true);
  refuse(Object.assign(new Error("Not allowed."), { code: "FORBIDDEN" }));
  await resuming;
  assert.equal(controller.getState().busy, false);
  assert.equal(reloads.length, 0);
});
