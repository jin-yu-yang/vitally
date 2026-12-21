// The shaded section of Form 13614-C ("To be completed by certified volunteer"):
// for each tax year's form, its fields, their stable keys, their names in the
// three forms, and the rules each value follows (shaded-section spec). Tax
// year 2025 (Rev. 10-2025) has 106 fields; 2026 (Rev. 10-2026) has 103
// (design D6). A key never changes meaning between years: a field whose
// meaning changed gets a new key.
//
// Pure: no DOM, no PDF library. The table is explicit; the database repeats the
// keys (vitally_private.shaded_keys), and the draft fill, the editing copy, the
// upload and the editor all build on it. The browser applies the rules before
// sending and names the field it refuses; the database stays the authority.

import { visibleAnswers } from "./intake-catalogue.mjs";
import { caseTaxYear, defaultTaxYear } from "./tax-year.mjs";

export const COUNT_MAX = 99;
export const AMOUNT = /^(0|[1-9][0-9]{0,5})(\.[0-9]{1,2})?$/;
export const VIN = /^[A-Za-z0-9]{1,17}$/;
export const REASON_MAX = 120;
export const NOTE_MAX = 500;
export const YEAR_MIN = 2000;

const PREFIX = "form1[0].";
const FORMS = ["en", "zh-s", "zh-t"];

// "page1.namesOf.Row1.ownSupport" -> "form1[0].page1[0].namesOf[0].Row1[0].ownSupport[0]";
// a part that names its own index ("formW2s[1]") keeps it.
const full = (path) => PREFIX + path.split(".").map((part) => (part.includes("[") ? part : `${part}[0]`)).join(".");

const HOUSEHOLD_COLUMNS = [
  ["QualifyingChild", "qualifyingChildDependent", "Qualifying child or dependent"],
  ["OwnSupport", "ownSupport", "Provided over 50% of own support"],
  ["LowIncome", "lessThanIncome", "Income under {low}"],
  ["SupportProvided", "supportForPerson", "Taxpayer provided over 50% of support"],
  ["CostOfHome", "costMaintainingHome", "Taxpayer paid over half of home costs"],
];

// [block, key, path under page2/page3 (or the full page path), kind, label,
// optional { form: path } where a form names it otherwise]: Rev. 10-2025.
const INCOME = "page2.incomeIncluded.";
const DEDUCTION = "page3.stndardItemizedDeductions.";
const EXPENSE = "page3.expensesToReport.";
const INFO = "page3.informationToReport.";
const ROWS = [
  ["income", "incomeW2s", INCOME + "formW2s", "box", "W-2s"],
  ["income", "incomeW2sCount", INCOME + "formW2sNumber", "count", "W-2s #"],
  ["income", "incomeTips", INCOME + "tipsBasicReported", "box", "Tips"],
  ["income", "income1099R", INCOME + "form1099R", "box", "1099-R"],
  ["income", "income1099RCount", INCOME + "form1099RNumber", "count", "1099-R #"],
  ["income", "incomeQcd", INCOME + "qualifiedCharitableDistribution", "box", "Qualified charitable distribution"],
  ["income", "incomeQcdAmount", INCOME + "qualifiedCharitableAmount", "amount", "Qualified charitable distribution $"],
  ["income", "incomeDisability", INCOME + "disabilityBenefits", "box", "Disability benefits"],
  ["income", "incomeDisabilityCount", INCOME + "disabilityBenefitsNumber", "count", "Disability benefits #"],
  ["income", "incomeSsaRrb", INCOME + "ssaRRB1099", "box", "SSA-1099, RRB-1099"],
  ["income", "incomeSsaRrbCount", INCOME + "ssaRRB1099Number", "count", "SSA-1099, RRB-1099 #"],
  ["income", "income1099G", INCOME + "form1099G", "box", "1099-G"],
  ["income", "income1099GCount", INCOME + "form1099GNumber", "count", "1099-G #"],
  ["income", "incomeRefund", INCOME + "refund.refund", "box", "Refund"],
  ["income", "incomeRefundAmount", INCOME + "refund.refundAmount", "amount", "Refund $"],
  ["income", "itemizedLastYear", INCOME + "itemizedLastYear.itemizedLastYear", "box", "Itemized last year"],
  ["income", "itemizedLastYearYes", INCOME + "itemizedLastYear.itemizedYes", "box", "Itemized last year: Yes"],
  ["income", "itemizedLastYearNo", INCOME + "itemizedLastYear.itemizedNo", "box", "Itemized last year: No"],
  ["income", "income1099Int", INCOME + "form1099INTDIV.form1099INT", "box", "1099-INT"],
  ["income", "income1099IntCount", INCOME + "form1099INTDIV.form1099INTNumber", "count", "1099-INT #"],
  ["income", "income1099Div", INCOME + "form1099INTDIV.form1099DIV", "box", "1099-DIV"],
  ["income", "income1099DivCount", INCOME + "form1099INTDIV.form1099DIVNumber", "count", "1099-DIV #"],
  ["income", "income1099B", INCOME + "form1099B.form1099B", "box", "1099-B"],
  ["income", "income1099BCount", INCOME + "form1099B.form1099BNumber", "count", "1099-B #"],
  ["income", "capitalLossCarryover", INCOME + "form1099B.capitalLossCarryover.capitalLossCarryover", "box", "Capital loss carryover"],
  ["income", "capitalLossCarryoverYes", INCOME + "form1099B.capitalLossCarryover.capitalLossCarryoverYes", "box", "Capital loss carryover: Yes"],
  ["income", "capitalLossCarryoverNo", INCOME + "form1099B.capitalLossCarryover.capitalLossCarryoverNo", "box", "Capital loss carryover: No"],
  ["income", "incomeAlimony", INCOME + "alimonyIncome.alimonyIncome", "box", "Alimony"],
  ["income", "incomeAlimonyAmount", INCOME + "alimonyIncome.alimonyAmount", "amount", "Alimony $"],
  ["income", "alimonyExcludedYes", INCOME + "alimonyIncome.excludedYes", "box", "Alimony excluded from income: Yes"],
  ["income", "alimonyExcludedNo", INCOME + "alimonyIncome.excludedNo", "box", "Alimony excluded from income: No"],
  ["income", "incomeRental", INCOME + "rentalIncome.rentalIncome", "box", "Rental income"],
  ["income", "incomeRentalExpense", INCOME + "rentalIncome.rentalExpense", "box", "Rental expense"],
  ["income", "incomeRentalExpenseAmount", INCOME + "rentalIncome.rentalExpenseAmount", "amount", "Rental expense $"],
  ["income", "incomeW2G", INCOME + "formW2G.formW2G", "box", "W-2G or gambling winnings"],
  ["income", "incomeW2GCount", INCOME + "formW2G.formW2GNumber", "count", "W-2G or gambling winnings #"],
  ["income", "incomeScheduleC", INCOME + "scheduleC", "box", "Schedule C"],
  ["income", "income1099Misc", INCOME + "form1099MISC", "box", "1099-MISC"],
  ["income", "income1099MiscCount", INCOME + "form1099MISCNumber", "count", "1099-MISC #"],
  ["income", "income1099Nec", INCOME + "form1099NEC", "box", "1099-NEC"],
  ["income", "income1099NecCount", INCOME + "form1099NECNumber", "count", "1099-NEC #"],
  ["income", "income1099K", INCOME + "form1099K", "box", "1099-K"],
  ["income", "income1099KCount", INCOME + "form1099KNumber", "count", "1099-K #"],
  ["income", "incomeReportedElsewhere", INCOME + "otherInomceReported", "box", "Other income reported elsewhere"],
  ["income", "incomeScheduleCExpenses", INCOME + "scheduleCExpenses", "box", "Schedule C expenses"],
  ["income", "incomeScheduleCExpensesAmount", INCOME + "scheduleCExpensesAmount", "amount", "Schedule C expenses $"],
  ["income", "incomeOther", INCOME + "otherIncome.otherIncome", "box", "Other income"],
  ["income", "incomeNotes", "page2.IncomeIncludedComment.IncomeIncludedComments", "note", "Income notes"],
  ["deduction", "deduction1098", DEDUCTION + "form1098", "box", "1098"],
  ["deduction", "deduction1098Count", DEDUCTION + "form1098Number", "count", "1098 #"],
  ["deduction", "deductionStandard", DEDUCTION + "standardDeduction", "box", "Standard deduction"],
  ["deduction", "deductionItemized", DEDUCTION + "itemizedDeduction", "box", "Itemized deduction"],
  ["deduction", "deductionNotes", "page3.stndardItemizedComments.stndardItemizedComments", "note", "Standard or itemized deductions notes"],
  ["expense", "expense1098E", EXPENSE + "form1098E", "box", "1098-E"],
  ["expense", "expenseChildCare", EXPENSE + "childDependentCare", "box", "Child and dependent care credit"],
  ["expense", "expenseIra", EXPENSE + "iraBasicRoth", "box", "IRA"],
  ["expense", "expenseEducator", EXPENSE + "educatorExpensesDeduction", "box", "Educator expenses deduction"],
  ["expense", "expenseEducatorAmount", EXPENSE + "educatorExpensesDeductionAmount", "amount", "Educator expenses deduction $"],
  ["expense", "expenseAlimony", EXPENSE + "alimonyPayments.alimonyPayments", "box", "Alimony payments"],
  ["expense", "expenseAlimonyAmount", EXPENSE + "alimonyPayments.alimonyPaymentsAmount", "amount", "Alimony payments $"],
  ["expense", "alimonyAdjustmentYes", EXPENSE + "alimonyPayments.adjustementYes", "box", "Alimony adjustment to income: Yes"],
  ["expense", "alimonyAdjustmentNo", EXPENSE + "alimonyPayments.adjustementNo", "box", "Alimony adjustment to income: No"],
  ["expense", "expenseNotes", "page3.expensesReportComments.expensesReportComments", "note", "Expenses to report notes"],
  ["info", "infoScholarship", INFO + "taxableScholarshipIncome", "box", "Taxable scholarship income"],
  ["info", "info1098T", INFO + "form1098T", "box", "1098-T"],
  ["info", "infoEducationCredit", INFO + "educationCreditTuition", "box", "Education credit or tuition and fees deduction"],
  ["info", "infoHomeSale", INFO + "saleOfHome", "box", "Sale of home (1099-S)"],
  ["info", "infoHsaContributions", INFO + "hsaContributions", "box", "HSA contributions"],
  ["info", "infoHsaDistributions", INFO + "hsaDistributions", "box", "HSA distributions"],
  ["info", "info1095A", INFO + "form1095A", "box", "1095-A"],
  ["info", "infoEnergyImprovement", INFO + "efficientHomeImprovement.efficientHomeImprovement", "box", "Energy efficient home improvement credit",
    { "zh-s": INFO + "efficientHomeImprovement", "zh-t": INFO + "efficientHomeImprovement" }],
  ["info", "infoVehicleCredit", INFO + "vinNumber.numberVIN", "box", "Vehicle credit"],
  ["info", "infoVin", INFO + "vinNumber.vinNumber", "vin", "VIN"],
  ["info", "info1099C", INFO + "form1099C", "box", "1099-C"],
  ["info", "info1099A", INFO + "form1099A", "box", "1099-A"],
  ["info", "infoDisasterRelief", INFO + "disasterReliefImpacts", "box", "Disaster relief impacts return"],
  ["info", "infoDisallowed", INFO + "disallowedPreviousYear", "box", "EITC, CTC, AOTC or HOH disallowed in a previous year"],
  ["info", "infoDisallowedYear", INFO + "YearDisallowedReason.yearDisallowed", "year", "Year disallowed"],
  ["info", "infoDisallowedReason", INFO + "YearDisallowedReason.reasonDisallowed", "reason", "Reason disallowed"],
  ["info", "infoLitcReferral", INFO + "eligibleLITCReferral", "box", "Eligible for Low Income Taxpayer Clinic referral"],
  ["info", "infoEstimatedPayments", INFO + "estimatedTaxPayments.estimatedTaxPayments", "box", "Estimated tax payments"],
  ["info", "infoEstimatedPaymentsAmount", INFO + "estimatedTaxPayments.taxPaymentsAmount", "amount", "Estimated tax payments $"],
  ["info", "infoPriorRefundApplied", INFO + "lastYearsRefund.lastYearsRefund", "box", "Last year's refund applied to this year"],
  ["info", "infoPriorRefundAppliedAmount", INFO + "lastYearsRefund.refundAmount", "amount", "Last year's refund applied to this year $"],
  ["info", "infoLastReturnAvailable", INFO + "lastReturnAvailable", "box", "Last year's return available"],
  ["info", "infoNotes", "page3.informationReportComment.informationReportComment", "note", "Information to report notes"],
];

// Rev. 10-2026, by the printed label beside each widget (never the tooltip):
// 1099-MISC and its count, Other income reported elsewhere, the energy credit,
// the vehicle credit and the VIN are gone; Qualified overtime, its count and
// 1098-VLI are new, and Other income now reads "(e.g. 1099-MISC)". The
// Chinese forms number the W-2 and overtime rows' twins: zh-s formW2s[1] is
// overtime, formW2sNumber[1] the W-2 count and [0] the overtime count; zh-t
// formW2s[1] / formW2sNumber[1] are overtime. 1098-VLI sits in the old VIN
// subform: numberVIN on EN and zh-t, vinNumber on zh-s.
const RETIRED_2026 = new Set(["income1099Misc", "income1099MiscCount", "incomeReportedElsewhere", "infoEnergyImprovement", "infoVehicleCredit", "infoVin"]);
const ADDED_2026 = {
  incomeW2sCount: [["income", "incomeQualifiedOvertime", INCOME + "qualifiedOT", "box", "Qualified overtime",
    { "zh-s": INCOME + "formW2s[1]", "zh-t": INCOME + "formW2s[1]" }],
  ["income", "incomeQualifiedOvertimeCount", INCOME + "qualifiedOTNumber", "count", "Qualified overtime #",
    { "zh-s": INCOME + "formW2sNumber[0]", "zh-t": INCOME + "formW2sNumber[1]" }]],
  infoVehicleCredit: [["info", "info1098Vli", INFO + "vinNumber.numberVIN", "box", "1098-VLI", { "zh-s": INFO + "vinNumber.vinNumber" }]],
};
const CHANGED_2026 = {
  incomeW2sCount: (row) => [...row.slice(0, 5), { "zh-s": INCOME + "formW2sNumber[1]" }],
  incomeOther: (row) => [...row.slice(0, 4), "Other income (e.g. 1099-MISC)"],
};
const ROWS_2026 = ROWS.flatMap((row) => {
  const key = row[1];
  const kept = RETIRED_2026.has(key) ? [] : [CHANGED_2026[key] ? CHANGED_2026[key](row) : row];
  return [...kept, ...(ADDED_2026[key] ?? [])];
});

const householdRowsOf = (low) => {
  const rows = [];
  for (let n = 1; n <= 4; n++) {
    for (const [suffix, name, column] of HOUSEHOLD_COLUMNS) {
      rows.push(["household", `household${n}${suffix}`, `page1.namesOf.Row${n}.${name}`, "cell", `Row ${n}: ${column.replace("{low}", low)}`]);
    }
  }
  return rows;
};

const tableOf = (rows) => Object.freeze(
  rows.map(([block, key, path, kind, label, names = {}]) => Object.freeze({
    key,
    kind,
    label,
    block,
    ...Object.fromEntries(FORMS.map((form) => [form, full(names[form] ?? path)])),
  })),
);

const TABLES = Object.freeze({
  2025: tableOf([...householdRowsOf("$5,200"), ...ROWS]),
  2026: tableOf([...householdRowsOf("$5,300"), ...ROWS_2026]),
});

// The shaded fields of a tax year's form, as the database's shaded_keys: 2025's
// before 2026 or with no year, 2026's from 2026 on.
const tableYear = (taxYear) => (taxYear != null && Number(taxYear) >= 2026 ? 2026 : 2025);
export const shadedFieldsFor = (taxYear) => TABLES[tableYear(taxYear)];

// Tax year 2025's table (Rev. 10-2025), as the database tests know it.
export const SHADED_FIELDS = TABLES[2025];

export const SHADED_PAIRS = Object.freeze([
  ["itemizedLastYearYes", "itemizedLastYearNo"],
  ["capitalLossCarryoverYes", "capitalLossCarryoverNo"],
  ["alimonyExcludedYes", "alimonyExcludedNo"],
  ["alimonyAdjustmentYes", "alimonyAdjustmentNo"],
].map((p) => Object.freeze(p)));

const BY_YEAR = Object.freeze(Object.fromEntries(
  Object.entries(TABLES).map(([year, table]) => [year, new Map(table.map((f) => [f.key, f]))]),
));
const byKey = (taxYear) => BY_YEAR[tableYear(taxYear)];
// Any year's field for a key, newest first: for words about a stored key of
// another year (its label, how a cell prints).
const anyYear = (key) => byKey(2026).get(key) ?? byKey(2025).get(key);

const nameOf = (field, form) => {
  if (!FORMS.includes(form)) throw new Error(`Unknown form: ${form}`);
  return field[form];
};

export function shadedName(key, form = "en", taxYear) {
  const field = byKey(taxYear).get(key);
  if (!field) throw new Error(`Unknown shaded field: ${key}`);
  return nameOf(field, form);
}

export const shadedNames = (form = "en", taxYear) => shadedFieldsFor(taxYear).map((f) => nameOf(f, form));

// Every year's shaded names for a form, each with its kind ("box" or another):
// what a filled copy is read for, so a copy of another year is seen and
// refused (readShaded). A name keeps one kind across the English forms.
export const allShadedNames = (form = "en") =>
  [...new Map(Object.values(TABLES).flatMap((table) => table.map((f) => [nameOf(f, form), f.kind]))).entries()];

// The key's label in the tax year's form; a key of another year keeps its own.
export const shadedLabel = (key, taxYear) => (byKey(taxYear).get(key) ?? anyYear(key))?.label ?? key;

const CELL_WORDS = Object.freeze({ y: "yes", yes: "yes", n: "no", no: "no", na: "na", "n/a": "na" });
const CELL_PRINT = Object.freeze({ yes: "Yes", no: "No", na: "N/A" });

export function shadedPrint(key, value) {
  const field = anyYear(key);
  if (field?.kind === "cell" && Object.hasOwn(CELL_PRINT, value)) return CELL_PRINT[value];
  return String(value);
}

const isBlank = (v) => v === null || v === undefined || (typeof v === "string" && v.trim() === "");
const OFF = new Set(["", "off", "false", "0"]);

// Normalise one raw value to its stored form. Returns { value } (value may be
// undefined for "absent") or { bad: true } when the text breaks the rule.
function normalise(field, raw) {
  if (field.kind === "box") {
    if (raw === true) return { value: true };
    if (typeof raw === "string" && !OFF.has(raw.trim().toLowerCase())) return { value: true };
    if (typeof raw === "number" && raw !== 0) return { value: true };
    return {};
  }
  if (isBlank(raw)) return {};
  const text = typeof raw === "string" ? raw : String(raw);
  const trimmed = text.trim();
  switch (field.kind) {
    case "cell": {
      const word = CELL_WORDS[trimmed.toLowerCase()];
      return word ? { value: word } : { bad: true };
    }
    case "count": {
      if (!/^[0-9]{1,6}$/.test(trimmed)) return { bad: true };
      const n = Number(trimmed);
      return n <= COUNT_MAX ? { value: n } : { bad: true };
    }
    case "amount": {
      const amount = trimmed.replace(/[$,\s]/g, "");
      return AMOUNT.test(amount) ? { value: amount } : { bad: true };
    }
    case "vin":
      return VIN.test(trimmed) ? { value: trimmed } : { bad: true };
    case "year":
      return /^[0-9]{4}$/.test(trimmed) ? { value: trimmed } : { bad: true };
    case "reason":
      return [...trimmed].length <= REASON_MAX ? { value: trimmed } : { bad: true };
    default: {
      const note = text.replace(/\r\n?/g, "\n");
      return [...note].length <= NOTE_MAX ? { value: note } : { bad: true };
    }
  }
}

const rowOf = (key) => {
  const m = /^household([1-4])/.exec(key);
  return m ? Number(m[1]) : 0;
};

export const HOUSEHOLD_ROWS = 4;

// How many household rows the case shows: the household answer, only while
// the catalogue shows it (has_household_members = yes), capped at 4.
export function householdRows(answers, { version = 2 } = {}) {
  const hh = visibleAnswers(version, answers ?? {}).hh;
  return Array.isArray(hh) ? Math.min(hh.length, HOUSEHOLD_ROWS) : 0;
}

// The stored cells without those on rows the case no longer shows.
export function visibleShaded(values, answers, { version = 2 } = {}) {
  const rows = householdRows(answers, { version });
  return Object.fromEntries(
    Object.entries(values ?? {}).filter(([key]) => rowOf(key) <= rows),
  );
}

// What readShaded needs from the case: its tax year (the form's fields, as
// the editing copy is built: screenTaxYear), its household size (rows past it
// take no cell) and its season (the year rule), else the workspace's.
export function shadedCaseRules(record, workspace) {
  const season = Number.isInteger(record?.season)
    ? record.season
    : Number.isInteger(workspace?.currentSeason)
      ? workspace.currentSeason
      : undefined;
  return {
    form: "en",
    taxYear: caseTaxYear(record, workspace) ?? defaultTaxYear,
    householdSize: householdRows(record?.answers, { version: record?.intakeVersion ?? 2 }),
    season,
  };
}

function rule(field, season) {
  const label = field.label;
  switch (field.kind) {
    case "cell": return `${label} must be Yes, No or N/A.`;
    case "box": return `${label} must be ticked or left blank.`;
    case "count": return `${label} must be a whole number from 0 to ${COUNT_MAX}.`;
    case "amount": return `${label} must be dollars from 0 to 999999, with up to two decimals.`;
    case "vin": return `${label} must be 1 to 17 letters and digits.`;
    case "year": return Number.isInteger(season)
      ? `${label} must be a four-digit year from ${YEAR_MIN} to ${season - 1}.`
      : `${label} must be a four-digit year from ${YEAR_MIN}.`;
    case "reason": return `${label} must be 1 to ${REASON_MAX} characters.`;
    default: return `${label} must be 1 to ${NOTE_MAX} characters.`;
  }
}

// Length is in characters (code points), as the database counts them. A stored
// text that is only space, tab, line break, form feed or vertical tab is blank,
// and blank means absent, so it is refused.
const chars = (s) => [...s].length;
const storedText = (value, max) =>
  typeof value === "string" && !/^[ \t\n\r\f\v]*$/.test(value) && chars(value) <= max;

// Does a stored-shape value satisfy its field's own rule?
function valid(field, value, season) {
  switch (field.kind) {
    case "cell": return value === "yes" || value === "no" || value === "na";
    case "box": return value === true;
    case "count": return Number.isInteger(value) && value >= 0 && value <= COUNT_MAX;
    case "amount": return typeof value === "string" && AMOUNT.test(value);
    case "vin": return typeof value === "string" && VIN.test(value);
    case "year": {
      if (typeof value !== "string" || !/^[0-9]{4}$/.test(value)) return false;
      const year = Number(value);
      return year >= YEAR_MIN && (!Number.isInteger(season) || year < season);
    }
    case "reason": return storedText(value, REASON_MAX);
    default: return storedText(value, NOTE_MAX);
  }
}

// The year a sentence names: the case's, else the table's.
const yearWord = (taxYear) => (Number.isInteger(taxYear) ? taxYear : tableYear(taxYear));
const notOnForm = (field, taxYear) => `${field.label} is not on the tax year ${yearWord(taxYear)} form.`;

export function checkShaded(values, { taxYear, householdSize, season } = {}) {
  const fields = byKey(taxYear);
  const errors = [];
  const source = values ?? {};
  for (const key of Object.keys(source)) {
    const field = fields.get(key);
    if (!field) {
      // A key of another year's form is named by its label; any other by itself.
      const other = anyYear(key);
      errors.push(other
        ? { key, label: other.label, message: notOnForm(other, taxYear) }
        : { key, label: key, message: `${key} is not a field of the shaded section.` });
      continue;
    }
    if (!valid(field, source[key], season)) {
      errors.push({ key, label: field.label, message: rule(field, season) });
      continue;
    }
    const row = rowOf(key);
    if (row && Number.isInteger(householdSize) && row > householdSize) {
      errors.push({ key, label: field.label, message: `Row ${row} has no household member, so ${field.label} must be blank.` });
    }
  }
  for (const [yes, no] of SHADED_PAIRS) {
    if (source[yes] === true && source[no] === true) {
      const label = fields.get(yes).label.replace(/: Yes$/, "");
      errors.push({ key: yes, label, message: `${label}: Yes and No cannot both be ticked.` });
    }
  }
  return errors;
}

// `raw` is { pdfFieldName: value } from a copy or the editor. A copy of another
// tax year's form (one of its own shaded fields is there, filled or not) is
// refused as a whole, by its first such field: its boxes would otherwise be
// read under this year's keys, or dropped (Review Focus 4).
export function readShaded(raw, { form = "en", taxYear, householdSize, season } = {}) {
  const table = shadedFieldsFor(taxYear);
  const byName = new Map(table.map((f) => [nameOf(f, form), f]));
  const source = raw ?? {};
  for (const other of Object.values(TABLES)) {
    if (other === table) continue;
    const foreign = other.find((f) => Object.hasOwn(source, nameOf(f, form)) && !byName.has(nameOf(f, form)));
    if (foreign) {
      const message = `${notOnForm(foreign, taxYear)} This copy is for another tax year: download the copy from this case and fill that one.`;
      return { values: {}, errors: [{ key: foreign.key, label: foreign.label, message }] };
    }
  }
  const values = {};
  const errors = [];
  for (const [name, rawValue] of Object.entries(source)) {
    const field = byName.get(name);
    if (!field) continue;
    const result = normalise(field, rawValue);
    if (result.bad) errors.push({ key: field.key, label: field.label, message: rule(field, season) });
    else if (result.value !== undefined) values[field.key] = result.value;
  }
  errors.push(...checkShaded(values, { taxYear, householdSize, season }));
  return { values, errors };
}

// ---------------------------------------------------------------------------
// The upload's refusal and review words (staff text)
// ---------------------------------------------------------------------------

export const NO_VALUES_MESSAGE =
  "No filled values were found in this copy. If you filled it in macOS Preview, fill it again in Chrome or Adobe Acrobat Reader.";
export const PREVIEW_SAVED_NOTE = " This copy was saved by macOS Preview.";
export const PREVIEW_WARNING =
  "This copy was saved by macOS Preview, which can drop or change values. Check them before saving.";

// The sentence that refuses a copy with nothing filled in; null when it has a value.
export function uploadRefusal({ values, preview } = {}) {
  if (Object.keys(values ?? {}).length > 0) return null;
  return NO_VALUES_MESSAGE + (preview ? PREVIEW_SAVED_NOTE : "");
}

// The values as the review lists them, in the tax year's table order.
export function reviewRows(values, taxYear) {
  return shadedFieldsFor(taxYear).filter((f) => Object.hasOwn(values ?? {}, f.key)).map((f) => ({
    key: f.key,
    label: f.label,
    value: f.kind === "box" ? "ticked" : shadedPrint(f.key, values[f.key]),
  }));
}
