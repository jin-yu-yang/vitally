import test from "node:test";
import assert from "node:assert/strict";
import {
  CATALOGUE, stepsFor, questionsFor, findQuestion, wording, isVisible, checkValue,
  missingToSubmit, isAnswered, CONTACT_FIELDS, serviceLabel, languageLabel, MATERIALS_ITEMS,
  canSeeContact, substepsFor, findSubstep, substepOfQuestion, substepQuestions, visibleAnswers, isMemberId,
  memberNameParts, spouseShown, spouseOnReturn, substepTitleOf, leadOf, introOf,
  LANGUAGE_LETTERS, clientLanguages, languageLetters, languageNames, speaksLanguage, languageFilterLabels, languageSummary, languageOptions,
  resolveCatalogue, catalogueFor, useTaxYear, withTaxYear, activeTaxYear, CATALOGUE_SOURCE, offeredAnswers, isQuestionId,
} from "../src/intake-catalogue.mjs";
import { defaultTaxYear } from "../src/tax-year.mjs";
import { fill, sourceText } from "../src/language.mjs";
import { makeSampleAnswers } from "../src/sample-data.mjs";
import { INTAKE_VALUE_CASES, VALUE_CASES_TAX_YEAR } from "./support/intake-value-cases.mjs";
import { setHantMap } from "../src/hant.mjs";
import HANT_MAP from "../src/zh-hant.mjs";
import { withholdInvalid } from "../src/intake-form.mjs";

const q = (id) => findQuestion(2, id);

test("memberNameParts: first, middle, last, skipping empty parts", () => {
  assert.deepEqual(memberNameParts({ first_name: "Ana", middle_name: "Mei", last_name: "Lin" }), ["Ana", "Mei", "Lin"]);
  assert.deepEqual(memberNameParts({ first_name: "Ana", last_name: "Lin" }), ["Ana", "Lin"]);
  assert.deepEqual(memberNameParts({ first_name: "Ana", middle_name: "  ", last_name: "Lin" }), ["Ana", "Lin"]);
  assert.deepEqual(memberNameParts({ middle_name: "Mei" }), ["Mei"]);
  assert.deepEqual(memberNameParts({}), []);
  assert.deepEqual(memberNameParts(null), []);
});

test("steps: ten for version 2", () => {
  assert.equal(stepsFor(2).length, 10);
  assert.deepEqual(stepsFor(2).map((s) => s.id), ["before", "about", "household", "income", "expenses", "refund", "optional", "documents", "notes", "review"]);
  assert.deepEqual(stepsFor(2).map((s) => s.n), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  assert.ok(questionsFor(2, 1).some((x) => x.id === "service"));
  assert.ok(MATERIALS_ITEMS.length > 0 && CATALOGUE.version === 2);
});

test("wording differs by variant where the drafts differ, and by language", () => {
  const all = stepsFor(2).flatMap((s) => s.sections.flatMap((x) => x.questions));
  const differing = all.find((x) => x.wording.general.en !== x.wording.senior.en);
  assert.ok(differing);
  assert.notEqual(wording(differing, { variant: "general" }), wording(differing, { variant: "senior" }));
  assert.equal(wording(differing), differing.wording.general.en);
  assert.equal(wording(differing, { lang: "zh-Hans", variant: "senior" }), differing.wording.senior.zh);
});

test("isVisible: eq, ne, filled, arrays and AND", () => {
  const eq = { showIf: [{ field: "a", op: "eq", value: "x" }] };
  assert.equal(isVisible(eq, { a: "x" }), true);
  assert.equal(isVisible(eq, { a: "y" }), false);
  assert.equal(isVisible(eq, {}), false);
  assert.equal(isVisible(eq, { a: ["x", "z"] }), true);
  assert.equal(isVisible(eq, { a: ["z"] }), false);
  const ne = { showIf: [{ field: "a", op: "ne", value: "x" }] };
  assert.equal(isVisible(ne, {}), false);
  assert.equal(isVisible(ne, { a: "" }), false);
  assert.equal(isVisible(ne, { a: "y" }), true);
  assert.equal(isVisible(ne, { a: "x" }), false);
  assert.equal(isVisible(ne, { a: ["y"] }), true);
  assert.equal(isVisible(ne, { a: ["x", "y"] }), false);
  const filled = { showIf: [{ field: "a", op: "filled" }] };
  assert.equal(isVisible(filled, { a: "" }), false);
  assert.equal(isVisible(filled, { a: [] }), false);
  assert.equal(isVisible(filled, { a: "s" }), true);
  assert.equal(isVisible(filled, { a: ["s"] }), true);
  const both = { showIf: [{ field: "a", op: "eq", value: "x" }, { field: "b", op: "filled" }] };
  assert.equal(isVisible(both, { a: "x", b: "1" }), true);
  assert.equal(isVisible(both, { a: "x" }), false);
  assert.equal(isVisible({}, {}), true);
});

test("checkValue by type", () => {
  const ok = (id, v) => assert.equal(checkValue(q(id), v), null, `${id} ${JSON.stringify(v)}`);
  const bad = (id, v) => assert.equal(typeof checkValue(q(id), v), "string", `${id} ${JSON.stringify(v)}`);
  ok("tp_first_name", "a".repeat(200)); bad("tp_first_name", "a".repeat(201));
  ok("additional_notes", "a".repeat(5000)); bad("additional_notes", "a".repeat(5001));
  ok("gcf_tp_signature", "Jo"); bad("gcf_tp_signature", "a".repeat(201));
  ok("email", "a@b.co"); bad("email", "a@@b"); bad("email", "nope");
  ok("tp_phone", "(215) 555-0100"); bad("tp_phone", "555-0100");
  ok("sp_phone", "2155550100");
  ok("addr_zip", "19104"); bad("addr_zip", "1910");
  ok("tp_dob", "2000-02-29"); bad("tp_dob", "2025-02-30"); bad("tp_dob", "02/03/2000");
  ok("spouse_death_year", "2024"); bad("spouse_death_year", "24");
  ok("inc_wages_job_count", "3"); bad("inc_wages_job_count", "1234567"); bad("inc_wages_job_count", "1a");
  ok("service", "drop_off"); bad("service", "Drop-off");
  ok("best_contact_time", []); bad("best_contact_time", ["nonsense"]);
  const first = q("best_contact_time").options[0].value;
  ok("best_contact_time", [first]); bad("best_contact_time", [first, first]);
  ok("us_citizen", ["me"]); ok("us_citizen", ["none"]); bad("us_citizen", ["none", "me"]); bad("us_citizen", ["other"]);
  ok("inc_wages", "yes"); ok("inc_wages", "not_sure"); bad("inc_wages", "maybe");
  bad("married_last_day", "not_sure");
});

test("checkValue: number ranges and groups", () => {
  const hh = q("hh");
  const months = hh.fields.find((f) => f.id === "months_lived");
  assert.equal(checkValue(months, "12"), null);
  assert.equal(checkValue(months, 12), "Expected text.");
  assert.equal(typeof checkValue(months, "13"), "string");
  const person = { member_id: "0123456789abcdef0123456789abcdef", first_name: "A", last_name: "B", dob: "2020-01-01", months_lived: "12" };
  assert.equal(checkValue(hh, [person]), null);
  assert.equal(typeof checkValue(hh, [{ ...person, nickname: "x" }]), "string");
  assert.equal(typeof checkValue(hh, [{ ...person, dob: "2020-13-01" }]), "string");
  const people = (n) => Array.from({ length: n }, (_, i) => ({ ...person, member_id: i.toString(16).padStart(32, "0") }));
  assert.equal(checkValue(hh, people(10)), null);
  assert.equal(typeof checkValue(hh, people(11)), "string");
  assert.equal(typeof checkValue(hh, "x"), "string");
});

test("missingToSubmit", () => {
  const missing = missingToSubmit(2, {});
  for (const id of ["service", "language", "tp_first_name", "tp_phone"]) assert.ok(missing.includes(id), id);
  for (const id of ["tp_middle_name", "form_version", "sp_first_name", "hh"]) assert.ok(!missing.includes(id), id);
  assert.ok(!missingToSubmit(2, {}, { tp_phone: "2155550100" }).includes("tp_phone"));
  assert.ok(missingToSubmit(2, { marital_status: "single" }).every((id) => !id.startsWith("sp_")));
  const married = missingToSubmit(2, { marital_status: "married" });
  assert.ok(married.includes("sp_first_name"));
  assert.ok(!married.includes("sp_middle_name"));
  const hh = missingToSubmit(2, { has_household_members: "yes", hh: [{ member_id: "0123456789abcdef0123456789abcdef", first_name: "A", last_name: "B", relationship: "parent", months_lived: "3" }] });
  assert.ok(hh.includes("hh[0].dob"));
  assert.ok(!hh.includes("hh[0].first_name"));
  assert.ok(missingToSubmit(2, { has_household_members: "yes" }).includes("hh"));
});

test("missingToSubmit: the Form 15080 signatures are required when shown", () => {
  const section14 = (answers) => missingToSubmit(2, answers).filter((id) => id.startsWith("gcf_")).sort();
  assert.deepEqual(section14({ gcf_consent: "yes" }), ["gcf_tp_signature"]);
  assert.deepEqual(section14({ gcf_consent: "yes", gcf_tp_signature: "  " }), ["gcf_tp_signature"]);
  assert.deepEqual(section14({ gcf_consent: "yes", marital_status: "married" }), ["gcf_sp_signature", "gcf_tp_signature"]);
  assert.deepEqual(section14({ gcf_consent: "yes", marital_status: "married", gcf_tp_signature: "Mei Lin" }), ["gcf_sp_signature"]);
  assert.deepEqual(section14({ gcf_consent: "yes", marital_status: "married", gcf_tp_signature: "Mei Lin", gcf_sp_signature: "Wei Lin" }), []);
  assert.deepEqual(section14({ gcf_consent: "yes", marital_status: "never_married", gcf_tp_signature: "Mei Lin" }), []);
  assert.deepEqual(section14({ gcf_consent: "no" }), []);
  assert.deepEqual(section14({}), []);
});

test("service and language labels: a code is labelled, anything else comes back as it is", () => {
  assert.equal(serviceLabel("drop_off"), "Drop-off");
  assert.equal(serviceLabel("same_day"), "Same-day");
  assert.equal(serviceLabel("Drop-off"), "Drop-off");
  assert.equal(serviceLabel("Federal return"), "Federal return");
  assert.equal(serviceLabel(undefined), undefined);
  assert.equal(languageLabel("cantonese"), "Cantonese");
  assert.equal(languageLabel("Cantonese"), "Cantonese");
  assert.equal(languageLabel("Polish"), "Polish");
});

test("phone: strip every non-digit, then exactly 10 digits", () => {
  const p = q("tp_phone");
  assert.equal(checkValue(p, "(215) 555-0100"), null);
  assert.equal(checkValue(p, "2155550100x"), null);
  assert.equal(typeof checkValue(p, "555-0100"), "string");
  assert.equal(typeof checkValue(p, "21555501001"), "string");
});

test("email is loose but has no spaces: 254 chars, one @, both sides non-empty", () => {
  const e = q("email");
  // Spec §2.5: the browser rejects a space inside; the server's check doesn't
  // (the one intended difference, recorded in the contract table).
  assert.equal(checkValue(e, "a b@c"), "Enter a valid email address.");
  assert.equal(checkValue(e, "mei lin@example.com"), "Enter a valid email address.");
  assert.equal(typeof checkValue(e, "@c"), "string");
  assert.equal(typeof checkValue(e, "a@"), "string");
  assert.equal(typeof checkValue(e, "a@b@c"), "string");
  assert.equal(checkValue(e, "a@" + "b".repeat(252)), null);
  assert.equal(typeof checkValue(e, "a@" + "b".repeat(253)), "string");
});

test("contact accepts the store's shape and the field ids", () => {
  assert.deepEqual(CONTACT_FIELDS, {
    tp_phone: "phone", sp_phone: "spousePhone",
    best_contact_time: "bestContactTime", best_contact_note: "bestContactNote",
  });
  const answers = { marital_status: "married" };
  const time = [q("best_contact_time").options[0].value];
  assert.ok(missingToSubmit(2, answers).includes("tp_phone"));
  assert.ok(!missingToSubmit(2, answers, { phone: "2155550100", bestContactTime: time }).includes("tp_phone"));
  assert.ok(!missingToSubmit(2, answers, { tp_phone: "2155550100" }).includes("tp_phone"));
  assert.ok(missingToSubmit(2, answers, { phone: "" }).includes("tp_phone"));
});

test("empty strings and arrays are unanswered everywhere", () => {
  assert.equal(isAnswered(undefined), false);
  assert.equal(isAnswered(null), false);
  assert.equal(isAnswered(""), false);
  assert.equal(isAnswered("  "), false);
  assert.equal(isAnswered([]), false);
  assert.equal(isAnswered("a"), true);
  assert.equal(isAnswered(["a"]), true);
  const filled = { showIf: [{ field: "a", op: "filled" }] };
  assert.equal(isVisible(filled, { a: "  " }), false);
  assert.equal(isVisible({ showIf: [{ field: "a", op: "ne", value: "x" }] }, { a: "" }), false);
  const m = missingToSubmit(2, { service: "", language: [], tp_first_name: "  " });
  for (const id of ["service", "language", "tp_first_name"]) assert.ok(m.includes(id), id);
  const hh = missingToSubmit(2, { has_household_members: "yes", hh: [{ member_id: "0123456789abcdef0123456789abcdef", first_name: "A", last_name: "B", dob: "", relationship: "parent", months_lived: "3" }] });
  assert.ok(hh.includes("hh[0].dob"));
  for (const id of ["tp_first_name", "tp_dob", "best_contact_time", "hh", "tp_phone"])
    for (const empty of [null, "", []]) assert.equal(checkValue(q(id), empty), null, id);
});

test("canSeeContact: office staff always, a volunteer only on their own case (D5, 013's works_on_case)", () => {
  const record = { preparerId: "p-prep", reviewerId: "p-rev" };
  assert.equal(canSeeContact(record, { id: "p-office", capabilities: ["followup"] }), true);
  assert.equal(canSeeContact(record, { id: "p-admin", capabilities: ["admin"] }), true);
  assert.equal(canSeeContact({}, { id: "p-admin", capabilities: ["admin"] }), true);
  assert.equal(canSeeContact(record, { id: "p-prep", capabilities: ["prepare"] }), true);
  assert.equal(canSeeContact(record, { id: "p-rev", capabilities: ["review"] }), true);
  // A volunteer on an available (unclaimed) case, or on someone else's.
  assert.equal(canSeeContact({ preparerId: null, reviewerId: null }, { id: "p-prep", capabilities: ["prepare", "review"] }), false);
  assert.equal(canSeeContact(record, { id: "p-other", capabilities: ["prepare", "review", "assist", "receive_documents"] }), false);
  // No person, or a person without an id, never matches an empty slot.
  assert.equal(canSeeContact(record, null), false);
  assert.equal(canSeeContact(record, undefined), false);
  assert.equal(canSeeContact({ preparerId: undefined, reviewerId: undefined }, { capabilities: [] }), false);
  assert.equal(canSeeContact({ preparerId: null }, { id: null, capabilities: ["prepare"] }), false);
  assert.equal(canSeeContact(null, { id: "p-prep", capabilities: ["prepare"] }), false);
});

test("the value-check contract table: checkValue gives each row's js result (spec §6)", () => {
  withTaxYear(VALUE_CASES_TAX_YEAR, () => {
    for (const row of INTAKE_VALUE_CASES) {
      const question = q(row.field);
      assert.ok(question, `unknown catalogue id ${row.field}`);
      assert.equal(checkValue(question, row.value) === null, row.js, `${row.field} ${JSON.stringify(row.value).slice(0, 60)}`);
    }
  });
  const marked = INTAKE_VALUE_CASES.filter((row) => row.js !== row.sql);
  assert.deepEqual(marked.map((row) => [row.field, row.value]), [["email", "mei lin@example.com"], ["email", "a b@c"]]);
  const types = new Set(INTAKE_VALUE_CASES.map((row) => q(row.field).type));
  for (const type of ["text", "longtext", "signature", "email", "phone", "zip", "date", "year", "number", "choice", "yesno", "multi", "who", "group"])
    assert.ok(types.has(type), type);
});

const SUBSTEP_IDS = [
  "before.ready", "before.service", "before.language", "before.virtual",
  "about.you", "about.address", "about.marital", "about.spouse", "about.sign", "about.situation", "about.irs",
  "household.members",
  "income.wages", "income.retirement", "income.investments", "income.rental", "income.business", "income.other",
  "expenses.deductible", "expenses.other", "expenses.events",
  "refund.payment", "refund.consent",
  "optional.questions",
  "documents.bring", "documents.identity", "documents.income", "documents.expenses", "documents.events", "documents.other",
  "notes.anything",
  "review.check", "review.summary", "review.submit",
];

test("every step has a sub-step, and every top-level question of the year is in exactly one", () => {
  // A question out of the year's range leaves its sub-step too (inc_gig, evt_energy).
  for (const year of [2025, 2026])
    withTaxYear(year, () => {
      for (const step of stepsFor(2)) assert.ok(step.substeps.length > 0, step.id);
      const all = stepsFor(2).flatMap((s) => s.sections.flatMap((x) => x.questions)).map((x) => x.id);
      const listed = stepsFor(2).flatMap((s) => s.substeps.flatMap((x) => x.questions));
      assert.deepEqual([...listed].sort(), [...all].sort(), `tax year ${year}`);
      assert.equal(new Set(listed).size, listed.length);
      for (const id of listed) assert.ok(q(id), id);
    });
  assert.deepEqual(withTaxYear(2025, () => findSubstep("income.business").questions), ["inc_self_employed", "inc_self_employed_prior_loss"]);
  assert.deepEqual(withTaxYear(2026, () => findSubstep("income.business").questions), ["inc_self_employed", "inc_self_employed_prior_loss", "inc_gig"]);
  assert.deepEqual(withTaxYear(2026, () => findSubstep("refund.payment").questions), ["refund_method", "refund_method_other", "payment_method", "payment_method_other"]);
  assert.ok(!withTaxYear(2026, () => findSubstep("expenses.events").questions).includes("evt_energy"));
  assert.ok(withTaxYear(2025, () => findSubstep("expenses.events").questions).includes("evt_energy"));
});

test("substepsFor lists the sub-steps in order, each with its step", () => {
  const subs = substepsFor(2);
  assert.deepEqual(subs.map((s) => s.id), SUBSTEP_IDS);
  assert.deepEqual(substepsFor(2).filter((s) => s.step.id === "documents").map((s) => s.id)[0], "documents.bring");
  for (const sub of subs) assert.ok(stepsFor(2).includes(sub.step) && sub.step.substeps.some((x) => x.id === sub.id));
  assert.equal(findSubstep("income.other").step.id, "income");
  assert.equal(findSubstep("income.other").kind, "questions");
  assert.equal(findSubstep("nope.nope"), null);
});

test("substepOfQuestion and substepQuestions", () => {
  assert.equal(substepOfQuestion("inc_alimony"), "income.other");
  assert.equal(substepOfQuestion("tp_phone"), "about.you");
  assert.equal(substepOfQuestion("gcf_sp_date"), "refund.consent");
  assert.equal(substepOfQuestion("nonesuch"), null);
  assert.deepEqual(substepQuestions("income.other").map((x) => x.id), ["inc_alimony", "inc_gambling", "inc_other", "inc_other_desc"]);
  assert.deepEqual(substepQuestions("documents.identity"), []);
  assert.deepEqual(substepQuestions("nope.nope"), []);
});

test("visibleAnswers drops the keys of hidden top-level questions", () => {
  const answers = { inc_sale_assets: "no", inc_sale_assets_prior_loss: "yes", tp_first_name: "Mei", nonsense: 1 };
  const seen = visibleAnswers(2, answers);
  assert.equal(Object.hasOwn(seen, "inc_sale_assets_prior_loss"), false);
  assert.equal(seen.inc_sale_assets, "no");
  assert.equal(seen.tp_first_name, "Mei");
  assert.equal(seen.nonsense, 1);
  assert.notStrictEqual(seen, answers);
  assert.equal(answers.inc_sale_assets_prior_loss, "yes");
  assert.equal(Object.hasOwn(visibleAnswers(2, { inc_sale_assets: "yes", inc_sale_assets_prior_loss: "yes" }), "inc_sale_assets_prior_loss"), true);
});

test("gcf_sp_date shows only with consent, a married filer and the spouse's signature", () => {
  const date = q("gcf_sp_date");
  const base = { gcf_consent: "yes", marital_status: "married", gcf_sp_signature: "Wei Lin" };
  assert.equal(isVisible(date, base), true);
  assert.equal(isVisible(date, { ...base, gcf_consent: "no" }), false);
  assert.equal(isVisible(date, { ...base, marital_status: "never_married" }), false);
  const { gcf_sp_signature, ...unsigned } = base;
  assert.equal(isVisible(date, unsigned), false);
});

test("the id type: 32 lowercase hex characters", () => {
  assert.equal(checkValue({ type: "id" }, "0123456789abcdef0123456789abcdef"), null);
  assert.equal(checkValue({ type: "id" }, "XYZ"), "Not a valid id.");
  assert.equal(checkValue({ type: "id" }, "0123"), "Not a valid id.");
  assert.equal(checkValue({ type: "id" }, "0123456789ABCDEF0123456789ABCDEF"), "Not a valid id.");
  assert.equal(isMemberId("0123456789abcdef0123456789abcdef"), true);
  assert.equal(isMemberId("0123456789abcdef0123456789abcde"), false);
  assert.equal(isMemberId(undefined), false);
  assert.equal(isMemberId(12), false);
});

test("a household needs a well-formed, unique id on every member", () => {
  const hh = q("hh");
  const A = "0123456789abcdef0123456789abcdef";
  const B = "fedcba9876543210fedcba9876543210";
  assert.equal(hh.fields[0].id, "member_id");
  assert.equal(hh.fields[0].type, "id");
  assert.equal(hh.fields[0].required, false);
  assert.equal(checkValue(hh, [{ first_name: "A" }]), "Each person needs an id.");
  assert.equal(checkValue(hh, [{ member_id: "", first_name: "A" }]), "Each person needs an id.");
  assert.equal(checkValue(hh, [{ member_id: "XYZ", first_name: "A" }]), "Each person needs an id.");
  assert.equal(checkValue(hh, [{ member_id: A }, { member_id: A }]), "Two people share an id.");
  assert.equal(checkValue(hh, [{ member_id: A }, { member_id: B }]), null);
  assert.equal(checkValue(hh, [{ member_id: A, first_name: "A" }]), null);
  assert.equal(checkValue(hh, [{ member_id: A }, {}]), "Each person needs an id.");
});

// Part 4d, Task 3 (docs/superpowers/specs/2026-10-05-chinese-on-screen-design.md §3.2):
// catalogue lookups go through sourceText; English is unchanged without lang.

test("wording in the screen language: zh-Hans is the catalogue's zh, zh-Hant the map's value", () => {
  setHantMap(HANT_MAP);
  try {
    const all = stepsFor(2).flatMap((s) => s.sections.flatMap((x) => x.questions));
    const every = [...all, ...all.flatMap((x) => x.fields ?? [])];
    for (const question of every)
      for (const variant of ["general", "senior"]) {
        const w = question.wording[variant] ?? question.wording.general;
        assert.equal(wording(question, { variant }), w.en, question.id);
        assert.equal(wording(question, { variant, lang: "en" }), w.en, question.id);
        // A zh naming the tax year is { template, params }: the map is keyed by the template.
        const source = typeof w.zh === "string" ? w.zh : w.zh.template;
        const filled = (text) => (typeof w.zh === "string" ? text : fill(text, w.zh.params));
        assert.equal(wording(question, { variant, lang: "zh-Hans" }), filled(source), question.id);
        assert.equal(wording(question, { variant, lang: "zh-Hant" }), filled(HANT_MAP[source]), question.id);
        assert.notEqual(HANT_MAP[source], undefined, question.id);
      }
    assert.equal(wording(q("tp_first_name"), { lang: "fr" }), q("tp_first_name").wording.general.en);
  } finally {
    setHantMap(null);
  }
});

test("service and language labels in the screen language; English and unknown values unchanged", () => {
  setHantMap(HANT_MAP);
  try {
    const service = q("service").options.find((o) => o.value === "drop_off");
    const language = q("language").options.find((o) => o.value === "cantonese");
    assert.equal(serviceLabel("drop_off", "zh-Hans"), service.label.general.zh);
    assert.equal(serviceLabel("drop_off", "zh-Hant"), HANT_MAP[service.label.general.zh]);
    assert.equal(languageLabel("cantonese", "zh-Hans"), language.label.general.zh);
    assert.equal(languageLabel("cantonese", "en"), "Cantonese");
    assert.equal(serviceLabel("Federal return", "zh-Hans"), "Federal return");
    assert.equal(languageLabel(undefined, "zh-Hans"), undefined);
  } finally {
    setHantMap(null);
  }
});

test("spouseShown: married, or widowed in the tax year; anything else, or unanswered, is not", () => {
  assert.equal(spouseShown({ marital_status: "married" }), true);
  for (const status of ["never_married", "divorced", "separated", "widowed"])
    assert.equal(spouseShown({ marital_status: status }), false, status);
  assert.equal(spouseShown({}), false);
  assert.equal(spouseShown(null), false);
});

test("wording, leadOf and introOf pick the not-married text from the application's answers", () => withTaxYear(2025, () => {
  const single = { marital_status: "never_married" };
  const married = { marital_status: "married" };
  const jobs = q("inc_wages_job_count");
  assert.equal(wording(jobs, { answers: single }), "How many jobs did you have in 2025?");
  assert.equal(wording(jobs, { answers: married }), "How many jobs did you and your spouse have in 2025?");
  assert.equal(wording(jobs, { answers: {} }), "How many jobs did you have in 2025?");
  assert.equal(wording(jobs), "How many jobs did you and your spouse have in 2025?", "no application: today's text");
  assert.equal(wording(jobs, { variant: "senior", lang: "zh-Hans", answers: single }), "2025 年，您一共做了几份工作？");
  assert.equal(wording(q("opt_veteran"), { variant: "senior", answers: single }), "Are you a U.S. military veteran?");
  // A question without not-married text reads the same for everyone.
  assert.equal(wording(q("tp_first_name"), { answers: single }), wording(q("tp_first_name"), { answers: married }));

  const wages = findSubstep("income.wages");
  assert.equal(leadOf(wages, { answers: single }), "Did you receive any of these in 2025?");
  assert.equal(leadOf(wages, { answers: married }), "Did you or your spouse receive any of these in 2025?");
  assert.equal(leadOf(wages), "Did you or your spouse receive any of these in 2025?");
  assert.equal(leadOf(wages, { variant: "senior", lang: "zh-Hans", answers: married }), "2025 年，您或您爱人是否有以下收入？");
  assert.equal(leadOf(findSubstep("about.you"), { answers: single }), "");

  const section6 = CATALOGUE.steps.flatMap((s) => s.sections).find((x) => x.n === 6);
  assert.match(introOf(section6, { answers: married }), /\(except your spouse\)/);
  assert.doesNotMatch(introOf(section6, { answers: single }), /spouse/);
  assert.equal(introOf(CATALOGUE.steps.flatMap((s) => s.sections).find((x) => x.n === 1), { answers: single }), "");
}));

test("before.language asks the preferred language, then the others", () => {
  assert.deepEqual(
    substepQuestions("before.language").map((question) => question.id),
    ["language", "language_other", "language_also", "language_also_other"],
  );
});

test("clientLanguages: the preferred language first, then the others in option order, never twice", () => {
  const codes = (answers) => clientLanguages(answers).map((entry) => entry.code);
  assert.deepEqual(codes({ language: "cantonese", language_also: ["other", "mandarin"] }), ["cantonese", "mandarin", "other"]);
  assert.deepEqual(codes({ language: "mandarin", language_also: ["mandarin", "english"] }), ["mandarin", "english"]);
  assert.deepEqual(codes({ language: "english" }), ["english"]);
  assert.deepEqual(codes({}), []);
  assert.deepEqual(codes({ language: "" , language_also: ["mandarin"] }), ["mandarin"]);
  // Other carries what was typed; the preferred one's box and the follow-up's are separate.
  assert.deepEqual(
    clientLanguages({ language: "other", language_other: " Vietnamese ", language_also: ["other"], language_also_other: "Tagalog" }),
    [
      { code: "other", label: "Other", text: "Vietnamese" },
      { code: "other", label: "Other", text: "Tagalog" },
    ],
  );
  assert.deepEqual(clientLanguages({ language: "other", language_other: "Tagalog", language_also: ["other"], language_also_other: "tagalog" }).length, 1);
  // A label (a version-1 answer, or a help request's text) maps back to its code; anything else is Other.
  assert.deepEqual(clientLanguages({ language: "Cantonese" }), [{ code: "cantonese", label: "Cantonese", text: "" }]);
  assert.deepEqual(clientLanguages({ language: "Polish" }), [{ code: "other", label: "Other", text: "Polish" }]);
  assert.deepEqual(clientLanguages({ language: "cantonese", language_also: "mandarin" }).length, 1, "a non-list follow-up is ignored");
});

test("language letters, names, filter labels and the staff summary", () => {
  const entries = clientLanguages({ language: "cantonese", language_also: ["mandarin", "other"], language_also_other: "Vietnamese" });
  assert.equal(languageLetters(entries), "C, M, O");
  assert.equal(languageNames(entries, { preferred: true }), "Cantonese (preferred), Mandarin, Other: Vietnamese");
  assert.equal(languageNames(entries), "Cantonese, Mandarin, Vietnamese");
  assert.equal(languageNames(entries, { lang: "zh-Hans", separator: "、" }), "粤语、普通话、Vietnamese");
  assert.equal(languageNames(clientLanguages({ language: "other" })), "Other");
  assert.equal(languageNames(clientLanguages({ language: "other" }), { preferred: true }), "Other (preferred)");
  assert.equal(languageNames(clientLanguages({ language: "other" }), { lang: "zh-Hans" }), "其他");
  assert.deepEqual(languageSummary(entries), {
    letters: "C, M, O",
    names: "Cantonese (preferred), Mandarin, Other: Vietnamese",
    labels: ["Cantonese", "Mandarin", "Other"],
  });
  assert.deepEqual(languageSummary([]), { letters: "", names: "", labels: [] });
  assert.equal(speaksLanguage(entries, "all"), true);
  assert.equal(speaksLanguage(entries, "Mandarin"), true);
  assert.equal(speaksLanguage(entries, "mandarin"), true, "a code is compared by its label");
  assert.equal(speaksLanguage(entries, "English"), false);
  assert.deepEqual(
    languageFilterLabels([entries, clientLanguages({ language: "english" }), clientLanguages({ language: "mandarin" })]),
    ["Cantonese", "English", "Mandarin", "Other"],
  );
  assert.deepEqual(
    languageOptions([{ answers: { language: "cantonese", language_also: ["mandarin"] } }], "Any language"),
    [["all", "Any language"], ["Cantonese", "Cantonese"], ["Mandarin", "Mandarin"]],
  );
  assert.deepEqual(LANGUAGE_LETTERS, { english: "E", cantonese: "C", mandarin: "M", other: "O" });
  assert.ok(Object.isFrozen(LANGUAGE_LETTERS));
});

test("isVisible: gte and lte read a whole number, and nothing else (add-widowed-spouse-rules)", () => {
  const atLeast = { showIf: [{ field: "y", op: "gte", value: 2023 }] };
  const atMost = { showIf: [{ field: "y", op: "lte", value: 2025 }] };
  for (const [answers, gte, lte] of [
    [{}, false, false],
    [{ y: "" }, false, false],
    [{ y: "abcd" }, false, false],
    [{ y: 2024 }, false, false],
    [{ y: ["2024"] }, false, false],
    [{ y: "2022" }, false, true],
    [{ y: "2023" }, true, true],
    [{ y: "2025" }, true, true],
    [{ y: "2205" }, true, false],
    [{ y: "02025" }, false, false],
    [{ y: " 2025" }, true, true],
    [{ y: "2024 " }, true, true],
  ]) {
    assert.equal(isVisible(atLeast, answers), gte, `gte ${JSON.stringify(answers)}`);
    assert.equal(isVisible(atMost, answers), lte, `lte ${JSON.stringify(answers)}`);
  }
});

test("isVisible: any holds when one of its AND groups holds (add-widowed-spouse-rules)", () => {
  const rule = {
    showIf: [{ op: "any", groups: [[{ field: "m", op: "eq", value: "a" }], [{ field: "m", op: "eq", value: "b" }, { field: "y", op: "gte", value: 2025 }]] }],
  };
  assert.equal(isVisible(rule, { m: "a" }), true);
  assert.equal(isVisible(rule, { m: "b", y: "2025" }), true);
  assert.equal(isVisible(rule, { m: "b", y: "2024" }), false);
  assert.equal(isVisible(rule, { m: "b" }), false);
  assert.equal(isVisible(rule, { m: "c", y: "2025" }), false);
  assert.equal(isVisible({ showIf: [...rule.showIf, { field: "z", op: "filled" }] }, { m: "a" }), false, "an any is one AND clause among others");
});

test("checkValue: a year with a range (add-widowed-spouse-rules)", () => {
  const year = { id: "y", type: "year", min: 1900, max: 2025 };
  assert.equal(checkValue(year, "1899"), "Enter a year from 1900 to 2025.");
  assert.equal(checkValue(year, "1900"), null);
  assert.equal(checkValue(year, "2025"), null);
  assert.equal(checkValue(year, "2026"), "Enter a year from 1900 to 2025.");
  assert.equal(checkValue(year, "205"), "Enter a 4-digit year.");
  assert.equal(checkValue({ id: "y", type: "year" }, "2205"), null, "without a range, any four digits");
});

test("spouseOnReturn (S) and spouseShown (J) by the year of death (add-widowed-spouse-rules)", () => withTaxYear(2025, () => {
  const widowed = (year) => ({ marital_status: "widowed", ...(year === undefined ? {} : { spouse_death_year: year }) });
  for (const [year, s, j] of [
    [undefined, false, false],
    ["abcd", false, false],
    ["2022", false, false],
    ["2023", true, false],
    ["2024", true, false],
    ["2025", true, true],
    ["2205", false, false],
    ["02025", false, false],
    ["2024 ", true, false],
  ]) {
    assert.equal(spouseOnReturn(widowed(year)), s, `S ${year}`);
    assert.equal(spouseShown(widowed(year)), j, `J ${year}`);
  }
  assert.equal(spouseOnReturn({ marital_status: "married" }), true);
  for (const status of ["never_married", "divorced", "separated"])
    assert.equal(spouseOnReturn({ marital_status: status, spouse_death_year: "2025" }), false, status);
  assert.equal(spouseOnReturn(null), false);
  // The questions follow the same rules.
  const shown = (id, answers) => isVisible(findQuestion(2, id), answers);
  assert.deepEqual(
    ["sp_first_name", "sp_dob", "sp_job_title", "sp_phone"].map((id) => shown(id, widowed("2024"))),
    [true, true, false, false],
  );
  assert.deepEqual(
    ["sp_first_name", "sp_dob", "sp_job_title", "sp_phone"].map((id) => shown(id, widowed("2025"))),
    [true, true, true, false],
  );
  assert.equal(shown("sp_first_name", widowed("2015")), false);
}));

test("substepTitleOf: a widowed client's spouse sub-step reads Your late spouse (add-widowed-spouse-rules)", () => {
  const spouse = findSubstep("about.spouse");
  assert.equal(substepTitleOf(spouse, { answers: { marital_status: "married" } }), "Your spouse");
  assert.equal(substepTitleOf(spouse, { answers: { marital_status: "widowed", spouse_death_year: "2025" } }), "Your late spouse");
  assert.equal(substepTitleOf(spouse, { lang: "zh-Hans", answers: { marital_status: "widowed" } }), "已故配偶");
  assert.equal(substepTitleOf(spouse, { variant: "senior", answers: { marital_status: "widowed" } }), "Your late spouse");
  assert.equal(substepTitleOf(spouse), "Your spouse");
  assert.equal(substepTitleOf(findSubstep("about.you"), { answers: { marital_status: "widowed" } }), "About you");
});

test("missingToSubmit: a recently widowed client's spouse, and no spouse signature (add-widowed-spouse-rules)", () => withTaxYear(2025, () => {
  const base = { ...makeSampleAnswers(), marital_status: "widowed", gcf_consent: "yes", gcf_tp_signature: "Mei Chen" };
  const died2025 = missingToSubmit(2, { ...base, spouse_death_year: "2025", sp_first_name: "Wei", sp_dob: "1960-02-03" });
  assert.ok(died2025.includes("sp_last_name"));
  assert.ok(died2025.includes("sp_job_title"));
  assert.ok(!died2025.includes("gcf_sp_signature"));
  assert.ok(!died2025.includes("sp_phone"));
  const died2024 = missingToSubmit(2, { ...base, spouse_death_year: "2024" });
  assert.ok(died2024.includes("sp_last_name"));
  assert.ok(!died2024.includes("sp_job_title"));
  assert.ok(!missingToSubmit(2, { ...base, spouse_death_year: "2015" }).some((id) => id.startsWith("sp_")));
}));

test("Form 14446: who sees which signing question, and what is missing (add-form-14446-consent)", () => withTaxYear(2025, () => {
  const shown = (id, answers) => isVisible(findQuestion(2, id), answers);
  const married = { marital_status: "married" };
  const died = (year) => ({ marital_status: "widowed", spouse_death_year: year });
  assert.deepEqual(["vc_sp_signature", "vc_sp_email"].map((id) => shown(id, married)), [true, true]);
  assert.deepEqual(["vc_sp_signature", "vc_sp_email"].map((id) => shown(id, died("2025"))), [true, false]);
  assert.deepEqual(["vc_sp_signature", "vc_sp_email"].map((id) => shown(id, died("2024"))), [false, false]);
  assert.equal(shown("vc_tp_date", {}), false);
  assert.equal(shown("vc_tp_date", { vc_tp_signature: "Mei Chen" }), true);
  const { vc_agree: _a, vc_review: _r, vc_tp_signature: _s, ...unsigned } = makeSampleAnswers();
  const missing = missingToSubmit(2, unsigned);
  for (const id of ["vc_agree", "vc_review", "vc_tp_signature"]) assert.ok(missing.includes(id), id);
  assert.deepEqual(missingToSubmit(2, makeSampleAnswers()).filter((id) => id.startsWith("vc_")), []);
}));

// ---------------------------------------------------------------------------
// The active tax year (make-tax-year-follow-season, design D4).
// ---------------------------------------------------------------------------

test("resolveCatalogue fills English and turns a zh placeholder into a template", () => {
  const resolved = resolveCatalogue({ title: { en: "in {taxYear}", zh: "{taxYear} 年" } }, 2026);
  assert.equal(resolved.title.en, "in 2026");
  assert.deepEqual(resolved.title.zh, { template: "{taxYear} 年", params: { taxYear: 2026 } });
  assert.equal(sourceText(resolved.title, "zh-Hans"), "2026 年");
  const offsets = resolveCatalogue({ t: { en: "{taxYear-1} to {taxYear+2}", zh: "{taxYear+2} 年" } }, 2026);
  assert.equal(offsets.t.en, "2025 to 2028");
  assert.equal(sourceText(offsets.t, "zh-Hans"), "2028 年");
});

test("resolveCatalogue's zh template converts to 繁體 before it is filled", () => {
  setHantMap({ "{taxYear} 年基本情况": "{taxYear} 年基本情況" });
  try {
    const resolved = resolveCatalogue({ title: { en: "Your Situation in {taxYear}", zh: "{taxYear} 年基本情况" } }, 2026);
    assert.equal(sourceText(resolved.title, "zh-Hant"), "2026 年基本情況");
  } finally {
    setHantMap(null);
  }
});

test("resolveCatalogue turns { taxYear: n } into the year plus n", () => {
  const resolved = resolveCatalogue(
    {
      showIf: [{ op: "lte", field: "spouse_death_year", value: { taxYear: 0 } }, { op: "gte", field: "x", value: { taxYear: -2 } }],
      max: { taxYear: 0 },
    },
    2026,
  );
  assert.equal(resolved.showIf[0].value, 2026);
  assert.equal(resolved.showIf[1].value, 2024);
  assert.equal(resolved.max, 2026);
});

test("resolveCatalogue returns plain numbers and strings unchanged, deep-frozen", () => {
  const raw = {
    version: 2,
    min: 1900,
    max: 2025,
    label: { en: "As of December 31, 2025", zh: "截至 2025 年 12 月 31 日" },
    options: [{ value: "married", label: { general: { en: "Married", zh: "已婚" } } }],
    extra: { taxYear: 0, other: 1 },
    nothing: null,
  };
  const resolved = resolveCatalogue(raw, 2026);
  assert.deepEqual(resolved, { ...raw });
  assert.ok(Object.isFrozen(resolved));
  assert.ok(Object.isFrozen(resolved.options[0].label.general));
  assert.notEqual(resolved.options, raw.options, "a copy, never the raw data");
});

test("catalogueFor is memoised per year; the default year is today's catalogue", () => {
  assert.equal(catalogueFor(2026), catalogueFor(2026));
  assert.notEqual(catalogueFor(2026), catalogueFor(2025));
  assert.equal(defaultTaxYear, 2026);
  assert.deepEqual(catalogueFor(defaultTaxYear), resolveCatalogue(CATALOGUE_SOURCE, defaultTaxYear));
  assert.notDeepEqual(catalogueFor(defaultTaxYear), { ...CATALOGUE_SOURCE }, "the source holds placeholders");
});

test("withTaxYear switches for fn and restores the year afterwards, also when fn throws", () => {
  useTaxYear(2025);
  assert.equal(withTaxYear(2026, () => activeTaxYear()), 2026);
  assert.equal(activeTaxYear(), 2025);
  assert.equal(withTaxYear(2027, () => CATALOGUE), catalogueFor(2027), "the live binding follows the year");
  assert.equal(CATALOGUE, catalogueFor(2025));
  assert.throws(() => withTaxYear(2026, () => {
    throw new Error("boom");
  }), /boom/);
  assert.equal(activeTaxYear(), 2025);
});

test("useTaxYear(null) gives the default year", () => {
  useTaxYear(2027);
  assert.equal(activeTaxYear(), 2026 + 1);
  useTaxYear(null);
  assert.equal(activeTaxYear(), 2026);
  assert.equal(activeTaxYear(), defaultTaxYear);
  assert.equal(CATALOGUE, catalogueFor(defaultTaxYear));
});

// A 2027 draft: tax year 2026 (make-tax-year-follow-season, spec scenarios).
test("tax year 2026: the married wages lead names 2026", () => {
  withTaxYear(2026, () => {
    const wages = findSubstep("income.wages");
    assert.equal(leadOf(wages, { answers: { marital_status: "married" } }), "Did you or your spouse receive any of these in 2026?");
    assert.equal(leadOf(wages, { answers: { marital_status: "never_married" } }), "Did you receive any of these in 2026?");
    assert.equal(leadOf(wages, { lang: "zh-Hans", answers: { marital_status: "married" } }), "2026 年，您或配偶是否有以下收入？");
  });
});

test("tax year 2026: the death year runs from 1900 to 2026", () => {
  withTaxYear(2026, () => {
    assert.equal(checkValue(q("spouse_death_year"), "2026"), null);
    assert.equal(checkValue(q("spouse_death_year"), "2027"), "Enter a year from 1900 to 2026.");
  });
  withTaxYear(2025, () => assert.equal(checkValue(q("spouse_death_year"), "2026"), "Enter a year from 1900 to 2025.", "tax year 2025 is unchanged"));
});

test("tax year 2026: the spouse rules move with it", () => {
  withTaxYear(2026, () => {
    const died2024 = { marital_status: "widowed", spouse_death_year: "2024" };
    assert.equal(spouseOnReturn(died2024), true);
    assert.equal(spouseShown(died2024), false);
    assert.ok(missingToSubmit(2, died2024).includes("sp_last_name"));
    const died2023 = { marital_status: "widowed", spouse_death_year: "2023" };
    assert.equal(spouseOnReturn(died2023), false);
    assert.ok(!missingToSubmit(2, died2023).includes("sp_last_name"));
    assert.equal(spouseShown({ marital_status: "widowed", spouse_death_year: "2026" }), true);
  });
  withTaxYear(2025, () => assert.equal(spouseOnReturn({ marital_status: "widowed", spouse_death_year: "2023" }), true, "tax year 2025 is unchanged"));
});

// Form 15080 Rev. 10-2026 moves the consent's end from November 30 to October 30.
const section14 = () => stepsFor(2).flatMap((s) => s.sections).find((x) => x.n === 14);

test("tax year 2026: the Form 15080 consent runs to October 30, 2028", () => {
  withTaxYear(2026, () => {
    for (const variant of ["general", "senior"]) {
      assert.match(introOf(section14(), { variant }), /October 30, 2028/);
      assert.doesNotMatch(introOf(section14(), { variant }), /November|2027/);
      assert.match(introOf(section14(), { variant, lang: "zh-Hans" }), /2028 年 10 月 30 日/);
    }
  });
});

test("tax year 2025: the Form 15080 consent still runs to November 30, 2027", () => {
  withTaxYear(2025, () => {
    for (const variant of ["general", "senior"]) {
      assert.match(introOf(section14(), { variant }), /November 30, 2027/);
      assert.doesNotMatch(introOf(section14(), { variant }), /October/);
      assert.match(introOf(section14(), { variant, lang: "zh-Hans" }), /2027 年 11 月 30 日/);
    }
  });
});

// Form 13614-C Rev. 10-2026 (add-13614c-rev-10-2026, design D3).
const tipTexts = (question, variant = "general") =>
  (question.tips?.[variant] ?? []).flatMap((tip) => [tip.en, sourceText(tip, "zh-Hans")]).join("\n");
const optionValues = (id) => q(id).options.map((option) => option.value);

test("tax year 2026: the questions follow Form 13614-C Rev. 10-2026", () => {
  withTaxYear(2026, () => {
    assert.equal(wording(q("multi_state")), "Did you live in two or more states in 2026?");
    assert.equal(wording(q("multi_state"), { lang: "zh-Hans" }), "2026 年，您是否在两个或以上的州居住过？");
    for (const variant of ["general", "senior"]) {
      assert.doesNotMatch(tipTexts(q("multi_state"), variant), /work|工作|上班/i);
      assert.doesNotMatch(wording(q("multi_state"), { variant }), /work/i);
    }
    assert.match(tipTexts(q("multi_state")), /For example, you moved from one state to another during the year\./);
    assert.deepEqual(optionValues("payment_method"), ["bank_account", "other"]);
    assert.deepEqual(optionValues("refund_method"), ["direct_deposit", "split", "other"]);
    assert.equal(isVisible(q("payment_method_other"), { payment_method: "other" }), true);
    assert.equal(isVisible(q("payment_method_other"), { payment_method: "bank_account" }), false);
    assert.equal(q("payment_method_other").type, "text");
    assert.equal(q("payment_method_other").required, false);
    assert.equal(wording(q("evt_other")), "Purchased a new vehicle");
    assert.equal(wording(q("evt_other"), { lang: "zh-Hans" }), "购买了新车");
    assert.equal(q("evt_energy"), null, "evt_energy is not asked");
    assert.ok(!missingToSubmit(2, {}).includes("evt_energy"));
    assert.equal(isVisible(q("inc_gig"), { inc_self_employed: "yes" }), true);
    assert.equal(isVisible(q("inc_gig"), { inc_self_employed: "not_sure" }), false);
    assert.ok(missingToSubmit(2, { inc_self_employed: "yes" }).includes("inc_gig"));
    assert.equal(q("inc_gig").required, true);
    assert.deepEqual(optionValues("inc_gig"), ["yes", "no", "not_sure"]);
    assert.equal(wording(q("inc_gig")), "Did you have gig income (rideshare, food or grocery delivery, etc.)?");
    assert.match(tipTexts(q("inc_gig")), /Also upload the app's yearly tax summary\. You will upload it in the Documents step\./);
    assert.match(introOf(section14()), /October 30, 2028/);
    for (const variant of ["general", "senior"]) {
      assert.match(tipTexts(q("inc_tips"), variant), /starting in 2025/);
      assert.match(tipTexts(q("inc_tips"), variant), /(自|从) 2025 年起/);
      assert.doesNotMatch(tipTexts(q("inc_self_employed"), variant), /yearly tax summary|年度报税摘要/);
    }
  });
});

test("tax year 2025: the Rev. 10-2026 changes don't reach it", () => {
  withTaxYear(2025, () => {
    assert.match(introOf(section14()), /November 30, 2027/);
    assert.equal(q("inc_gig"), null);
    assert.ok(!missingToSubmit(2, { inc_self_employed: "yes" }).includes("inc_gig"));
    assert.equal(q("payment_method_other"), null);
    assert.deepEqual(optionValues("payment_method"), ["bank_account", "direct_pay", "installment", "mail"]);
    assert.deepEqual(optionValues("refund_method"), ["direct_deposit", "check", "split", "other"]);
    assert.equal(wording(q("multi_state")), "Did you live or work in two or more states in 2025?");
    assert.ok(q("evt_energy"));
    assert.match(tipTexts(q("inc_tips")), /starting in 2025/);
    assert.match(tipTexts(q("inc_self_employed")), /yearly tax summary/);
  });
});

// ---------------------------------------------------------------------------
// Tax-year ranges in the browser (add-13614c-rev-10-2026, design D1 and D2).
// Nothing in the real catalogue is ranged until Task 4, so these build their
// own raw catalogue in the builder's shapes.
// ---------------------------------------------------------------------------

const label = (en, zh) => ({ general: { en, zh }, senior: { en: `${en}!`, zh } });
const RANGED = {
  steps: [
    {
      n: 7,
      substeps: [],
      sections: [
        {
          n: 7,
          intro: {
            general: [
              { text: { en: "Refund or balance due.", zh: "退税或补税。" } },
              { text: { en: "", zh: "" } },
              { text: { en: "Checks by mail end after {taxYear-1}." }, taxYears: { to: 2025 } },
              { text: { zh: "{taxYear} 年起不寄支票。" }, taxYears: { from: 2026 } },
              { text: { en: "", zh: "" }, taxYears: { from: 2027 } },
              { text: { en: "Last line.", zh: "最后一行。" } },
            ],
            senior: { en: "Your refund.", zh: "您的退税。" },
          },
          questions: [
            {
              id: "refund_method",
              type: "choice",
              required: true,
              options: [
                { value: "direct_deposit", label: label("Direct deposit", "直接存入") },
                { value: "check", label: label("Check by mail", "邮寄支票"), taxYears: { to: 2025 } },
                { value: "other", label: label("Other", "其他") },
              ],
              tips: {
                general: [
                  { en: "Mail takes weeks.", zh: "邮寄要几周。", taxYears: { to: 2025 } },
                  { en: "Deposit is fastest in {taxYear}.", zh: "{taxYear} 年直接存入最快。" },
                ],
                senior: [{ en: "Deposit is fastest.", zh: "直接存入最快。" }],
              },
              wording: label("How do you want your refund?", "您想怎样收到退税？"),
            },
            {
              id: "evt_other",
              type: "yesno",
              required: false,
              options: [{ value: "yes" }, { value: "no" }],
              wording: label("Other (for example: purchased a new vehicle)", "其他（例如：购买新车）"),
              wordingByYear: [{ from: 2026, wording: label("Purchased a new vehicle", "购买新车") }],
            },
            {
              id: "inc_gig",
              type: "yesno",
              required: true,
              options: [{ value: "yes" }, { value: "no" }],
              showIf: [{ field: "inc_self_employed", op: "eq", value: "yes" }, { op: "taxYear", from: 2026 }],
              wording: label("Gig income in {taxYear}?", "{taxYear} 年零工收入？"),
            },
            {
              id: "pay_how",
              type: "multi",
              required: false,
              options: [{ value: "bank" }, { value: "mail", taxYears: { from: 2024, to: 2025 } }],
              wording: label("How will you pay?", "怎样付款？"),
            },
          ],
        },
      ],
    },
  ],
};
const rangedQuestion = (catalogue, id) =>
  catalogue.steps.flatMap((s) => s.sections.flatMap((x) => x.questions)).find((x) => x.id === id);

test("an option to 2025 is gone in 2026", () => {
  const values = (year) => rangedQuestion(resolveCatalogue(RANGED, year), "refund_method").options.map((o) => o.value);
  assert.deepEqual(values(2025), ["direct_deposit", "check", "other"]);
  assert.deepEqual(values(2026), ["direct_deposit", "other"]);
  assert.deepEqual(rangedQuestion(resolveCatalogue(RANGED, 2025), "pay_how").options.map((o) => o.value), ["bank", "mail"]);
  assert.deepEqual(rangedQuestion(resolveCatalogue(RANGED, 2023), "pay_how").options.map((o) => o.value), ["bank"]);
  // The range is attribute data: a kept option carries none, so 2025 reads as before.
  assert.deepEqual(rangedQuestion(resolveCatalogue(RANGED, 2025), "refund_method").options[1], {
    value: "check",
    label: label("Check by mail", "邮寄支票"),
  });
  // A resolved question's option check refuses what its year doesn't offer.
  assert.equal(checkValue(rangedQuestion(resolveCatalogue(RANGED, 2025), "refund_method"), "check"), null);
  assert.equal(checkValue(rangedQuestion(resolveCatalogue(RANGED, 2026), "refund_method"), "check"), "Not one of the choices.");
  assert.equal(checkValue(rangedQuestion(resolveCatalogue(RANGED, 2026), "pay_how"), ["bank", "mail"]), "Not one of the choices.");
});

test("a tip out of range is gone; one in range keeps no range", () => {
  const tips = (year) => rangedQuestion(resolveCatalogue(RANGED, year), "refund_method").tips;
  assert.deepEqual(tips(2025).general.map((tip) => tip.en), ["Mail takes weeks.", "Deposit is fastest in 2025."]);
  assert.deepEqual(tips(2026).general.map((tip) => tip.en), ["Deposit is fastest in 2026."]);
  assert.deepEqual(tips(2026).general[0], {
    en: "Deposit is fastest in 2026.",
    zh: { template: "{taxYear} 年直接存入最快。", params: { taxYear: 2026 } },
  });
  assert.deepEqual(tips(2026).senior, [{ en: "Deposit is fastest.", zh: "直接存入最快。" }]);
});

test("page text keeps the lines in range, joined as the unranged form would be", () => {
  const intro = (year) => resolveCatalogue(RANGED, year).steps[0].sections[0].intro;
  // 2025: the zh-only 2026 line is gone; the English line stays.
  assert.deepEqual(intro(2025).general, {
    en: "Refund or balance due.\n\nChecks by mail end after 2024.\nLast line.",
    zh: "退税或补税。\n\n最后一行。",
  });
  // 2026: the English-only line is gone, the zh line fills its year.
  const y2026 = intro(2026).general;
  assert.equal(y2026.en, "Refund or balance due.\n\nLast line.");
  assert.equal(sourceText(y2026, "zh-Hans"), "退税或补税。\n\n2026 年起不寄支票。\n最后一行。");
  // 2027: a second break right after the zh line; never two blank lines in a row.
  assert.equal(sourceText(intro(2027).general, "zh-Hans"), "退税或补税。\n\n2027 年起不寄支票。\n\n最后一行。");
  assert.equal(intro(2027).general.en, "Refund or balance due.\n\nLast line.");
  // The other variant keeps its own { en, zh } shape.
  assert.deepEqual(intro(2026).senior, { en: "Your refund.", zh: "您的退税。" });
  withTaxYear(2026, () =>
    assert.equal(introOf(resolveCatalogue(RANGED, 2026).steps[0].sections[0]), "Refund or balance due.\n\nLast line."),
  );
});

test("a taxYear show-if holds by the active year", () => {
  // resolveCatalogue removes these conditions (below); the evaluator still
  // reads one against the active year, as a safety net.
  const gig = { showIf: [{ field: "inc_self_employed", op: "eq", value: "yes" }, { op: "taxYear", from: 2026 }] };
  const answers = { inc_self_employed: "yes" };
  assert.equal(withTaxYear(2026, () => isVisible(gig, answers)), true);
  assert.equal(withTaxYear(2027, () => isVisible(gig, answers)), true);
  assert.equal(withTaxYear(2025, () => isVisible(gig, answers)), false);
  assert.equal(withTaxYear(2026, () => isVisible(gig, { inc_self_employed: "no" })), false, "AND with the rest");
  const bounded = { showIf: [{ op: "taxYear", from: 2024, to: 2025 }] };
  assert.deepEqual([2023, 2024, 2025, 2026].map((year) => withTaxYear(year, () => isVisible(bounded, {}))), [false, true, true, false]);
  assert.equal(withTaxYear(2030, () => isVisible({ showIf: [{ op: "taxYear", to: 2025 }] }, {})), false);
  assert.equal(withTaxYear(1990, () => isVisible({ showIf: [{ op: "taxYear", to: 2025 }] }, {})), true);
});

test("a question out of the year's range is dropped; in range it keeps only its other show-if", () => {
  const raw = {
    steps: [{ sections: [{ questions: [
      { id: "always", type: "text" },
      { id: "inc_gig", type: "yesno", showIf: [{ field: "inc_self_employed", op: "eq", value: "yes" }, { op: "taxYear", from: 2026 }] },
      { id: "evt_energy", type: "yesno", showIf: [{ op: "taxYear", to: 2025 }] },
      { id: "hh", type: "group", fields: [{ id: "first", type: "text" }, { id: "gig_member", type: "text", showIf: [{ op: "taxYear", from: 2026 }] }] },
    ] }] }],
  };
  const ids = (year) => resolveCatalogue(raw, year).steps[0].sections[0].questions.map((x) => x.id);
  const one = (year, id) => resolveCatalogue(raw, year).steps[0].sections[0].questions.find((x) => x.id === id);
  assert.deepEqual(ids(2025), ["always", "evt_energy", "hh"]);
  assert.deepEqual(ids(2026), ["always", "inc_gig", "hh"]);
  assert.deepEqual(one(2026, "inc_gig"), { id: "inc_gig", type: "yesno", showIf: [{ field: "inc_self_employed", op: "eq", value: "yes" }] });
  assert.deepEqual(one(2025, "evt_energy"), { id: "evt_energy", type: "yesno" }, "an emptied show-if goes");
  assert.deepEqual(one(2025, "hh").fields.map((f) => f.id), ["first"]);
  assert.deepEqual(one(2026, "hh").fields[1], { id: "gig_member", type: "text" });
  assert.deepEqual(one(2025, "always"), { id: "always", type: "text" });
});

test("isQuestionId: a top-level id of any tax year, whatever the active year", () => {
  for (const year of [2025, 2026])
    withTaxYear(year, () => {
      assert.equal(isQuestionId("refund_method"), true);
      assert.equal(isQuestionId("hh"), true);
      assert.equal(isQuestionId("owner_id"), false);
      assert.equal(isQuestionId("first_name"), false, "a group field is not top-level");
    });
});

test("an in-range wording replaces the question's", () => {
  const evt = (year) => rangedQuestion(resolveCatalogue(RANGED, year), "evt_other");
  assert.equal(wording(evt(2025)), "Other (for example: purchased a new vehicle)");
  assert.equal(wording(evt(2026)), "Purchased a new vehicle");
  assert.equal(wording(evt(2027), { variant: "senior" }), "Purchased a new vehicle!");
  assert.equal(wording(evt(2026), { lang: "zh-Hans" }), "购买新车");
  assert.equal(Object.hasOwn(evt(2025), "wordingByYear"), false, "the alternatives are resolved away");
  assert.equal(Object.hasOwn(evt(2026), "wordingByYear"), false);
});

test("offeredAnswers drops a choice, or a multi-choice element, the year doesn't offer", () => {
  const answers = { refund_method: "check", pay_how: ["bank", "mail"], inc_gig: "yes", tp_phone: "2125550100" };
  assert.deepEqual(offeredAnswers(answers, { raw: RANGED, year: 2026 }), {
    pay_how: ["bank"],
    inc_gig: "yes",
    tp_phone: "2125550100",
  });
  assert.deepEqual(offeredAnswers(answers, { raw: RANGED, year: 2025 }), answers);
  assert.deepEqual(offeredAnswers({ pay_how: ["mail"] }, { raw: RANGED, year: 2026 }), { pay_how: [] });
  // Only what a year doesn't offer: a value no year offers is checkValue's business.
  assert.deepEqual(offeredAnswers({ refund_method: "bogus" }, { raw: RANGED, year: 2026 }), { refund_method: "bogus" });
  assert.equal(answers.refund_method, "check", "the stored answers are never changed");
  // The real catalogue: tax year 2025 offers "check", tax year 2026 doesn't (design D3).
  const stored = { refund_method: "check", language: "English" };
  assert.deepEqual(withTaxYear(2025, () => offeredAnswers(stored)), stored);
  assert.deepEqual(withTaxYear(2026, () => offeredAnswers(stored)), { language: "English" });
});

test("an answer to a question the year doesn't ask is not visible; another year's is kept (evt_energy)", () => {
  withTaxYear(2026, () => {
    const visible = visibleAnswers(2, { evt_energy: "yes", evt_hsa: "yes", form_version: "senior" });
    assert.equal(Object.hasOwn(visible, "evt_energy"), false);
    assert.equal(visible.evt_hsa, "yes");
    assert.equal(visible.form_version, "senior", "a key that is no question of any year stays");
  });
  withTaxYear(2025, () => {
    assert.equal(visibleAnswers(2, { evt_energy: "yes" }).evt_energy, "yes");
    assert.equal(Object.hasOwn(visibleAnswers(2, { inc_gig: "yes", inc_self_employed: "yes" }), "inc_gig"), false);
  });
});

test("a stale option is unanswered", () => {
  withTaxYear(2026, () => {
    assert.equal(Object.hasOwn(visibleAnswers(2, { refund_method: "check" }), "refund_method"), false);
    assert.ok(missingToSubmit(2, { refund_method: "check" }).includes("refund_method"));
    const sent = withholdInvalid({ refund_method: "check", tp_phone: "2125550100" }, 2);
    assert.equal(sent.tp_phone, "2125550100");
    assert.equal(Object.hasOwn(sent, "refund_method"), false);
  });
  withTaxYear(2025, () => {
    assert.equal(visibleAnswers(2, { refund_method: "check" }).refund_method, "check");
    assert.ok(!missingToSubmit(2, { refund_method: "check" }).includes("refund_method"));
  });
});
