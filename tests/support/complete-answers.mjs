// Complete version-2 answers for database tests, filled the way the browser
// would: tests/database-intake.mjs and tests/database-tax-year.mjs.
import assert from "node:assert/strict";
import { catalogueFor, isVisible, missingToSubmit, withTaxYear } from "../../src/intake-catalogue.mjs";

const topOf = (catalogue) =>
  catalogue.steps.flatMap((step) => step.sections.flatMap((section) => section.questions));
// The household group's fields carry no years, so any tax year gives them.
const HH_FIELDS = topOf(catalogueFor(2025)).find((question) => question.id === "hh").fields;

// A valid value for one question, preferring answers that reveal little.
export function sampleValue(question) {
  switch (question.type) {
    case "text":
    case "signature":
    case "longtext":
      return "Sample";
    case "email":
      return "sample@example.test";
    case "phone":
      return "2155550100";
    case "zip":
      return "19107";
    case "date":
      return "1980-01-02";
    case "year":
      return "2025";
    case "number":
      return String(question.min ?? 1);
    case "yesno":
      return "no";
    case "id":
      return crypto.randomUUID().replaceAll("-", "");
    case "who":
      return ["none"];
    case "multi":
      return [question.options[0].value];
    case "choice":
      return question.options[0].value;
    default:
      throw new Error(`no sample for ${question.type}`);
  }
}
export const member = (overrides = {}) => ({
  ...Object.fromEntries(HH_FIELDS.map((field) => [field.id, sampleValue(field)])),
  ...overrides,
});
// Fills every required, visible question until the browser's own
// missingToSubmit is empty: never married, no household, self-employed.
// `complete: false` keeps deliberately incomplete members as they are.
// `taxYear` is the case's tax year (default 2025, a fresh workspace's draft):
// visibility and the missing list are the browser's at that year.
export function completeAnswers(base = {}, { complete = true, taxYear = 2025 } = {}) {
  return withTaxYear(taxYear, () => fillAnswers(base, complete, topOf(catalogueFor(taxYear))));
}
function fillAnswers(base, complete, TOP) {
  const answers = {
    marital_status: "never_married",
    has_household_members: "no",
    inc_self_employed: "yes",
    ...base,
  };
  for (let pass = 0; pass < 10; pass++) {
    let added = false;
    for (const question of TOP) {
      if (question.id in answers || !question.required) continue;
      if (!isVisible(question, answers)) continue;
      answers[question.id] =
        question.type === "group" ? [member()] : sampleValue(question);
      added = true;
    }
    if (!added) break;
  }
  if (complete) assert.deepEqual(missingToSubmit(2, answers, {}), []);
  return answers;
}
