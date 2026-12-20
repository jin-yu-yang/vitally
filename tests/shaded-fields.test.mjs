import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PDFDocument, PDFCheckBox, PDFTextField } from "pdf-lib";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { FORM_FILES } from "../src/draft-form.mjs";
import {
  SHADED_FIELDS, shadedFieldsFor, SHADED_PAIRS, shadedName, shadedNames, readShaded, checkShaded, shadedPrint, shadedLabel,
  NO_VALUES_MESSAGE, PREVIEW_SAVED_NOTE, PREVIEW_WARNING, uploadRefusal, reviewRows,
  householdRows, visibleShaded, shadedCaseRules,
} from "../src/shaded-fields.mjs";

const read = (raw, opts) => readShaded({ [shadedName("household1QualifyingChild")]: raw }, opts);
const one = (key, raw, opts = {}) => readShaded({ [shadedName(key, opts.form)]: raw }, opts);

test("the table names every shaded field in all three forms", async () => {
  assert.equal(SHADED_FIELDS.length, 106);
  assert.equal(new Set(SHADED_FIELDS.map((f) => f.key)).size, 106);
  assert.equal(new Set(SHADED_FIELDS.map((f) => f.label)).size, 106, "labels are unique");
  assert.equal(SHADED_PAIRS.length, 4);
  for (const form of Object.keys(FORM_FILES[2025])) {
    const pdf = await PDFDocument.load(await readFile(new URL(`../${FORM_FILES[2025][form]}`, import.meta.url)), { updateMetadata: false });
    const pdfForm = pdf.getForm();
    const names = shadedNames(form);
    assert.equal(names.length, 106);
    assert.equal(new Set(names).size, 106, form);
    for (const field of SHADED_FIELDS) {
      const pdfField = pdfForm.getField(shadedName(field.key, form));
      const want = field.kind === "box" ? PDFCheckBox : PDFTextField;
      assert.ok(pdfField instanceof want, `${form} ${field.key}`);
    }
  }
});

test("the one name that differs", () => {
  assert.ok(shadedName("infoEnergyImprovement", "en").endsWith("efficientHomeImprovement[0].efficientHomeImprovement[0]"));
  for (const form of ["zh-s", "zh-t"]) {
    assert.ok(shadedName("infoEnergyImprovement", form).endsWith("informationToReport[0].efficientHomeImprovement[0]"), form);
  }
  for (const form of ["zh-s", "zh-t"]) {
    const differing = SHADED_FIELDS.filter((f) => f.en !== f[form]).map((f) => f.key);
    assert.deepEqual(differing, ["infoEnergyImprovement"], form);
  }
});

test("cells", () => {
  for (const [typed, stored] of [["y", "yes"], ["Yes", "yes"], ["N", "no"], ["no", "no"], ["n/a", "na"], ["NA", "na"]]) {
    const { values, errors } = read(typed);
    assert.deepEqual(errors, [], typed);
    assert.equal(values.household1QualifyingChild, stored, typed);
  }
  const bad = read("maybe");
  assert.deepEqual(bad.values, {});
  assert.equal(bad.errors.length, 1);
  assert.equal(bad.errors[0].key, "household1QualifyingChild");
  assert.match(bad.errors[0].message, /^Row 1: Qualifying child or dependent must be Yes, No or N\/A\.$/);
  assert.equal(shadedPrint("household1QualifyingChild", "na"), "N/A");
  assert.equal(shadedPrint("household1QualifyingChild", "yes"), "Yes");
});

test("any export value ticks", () => {
  for (const v of ["Yes", "On", "1", true, "/Choice1"]) assert.deepEqual(one("incomeW2s", v).values, { incomeW2s: true }, String(v));
  for (const v of ["Off", false, "", null]) {
    const r = one("incomeW2s", v);
    assert.deepEqual(r.values, {}, String(v));
    assert.deepEqual(r.errors, []);
  }
});

test("counts", () => {
  assert.deepEqual(one("incomeW2sCount", "02").values, { incomeW2sCount: 2 });
  assert.equal(typeof one("incomeW2sCount", "02").values.incomeW2sCount, "number");
  for (const v of ["120", "2.0", "-1"]) {
    const r = one("incomeW2sCount", v);
    assert.deepEqual(r.values, {}, v);
    assert.equal(r.errors.length, 1, v);
    assert.match(r.errors[0].message, /W-2s #/);
  }
});

test("amounts", () => {
  assert.deepEqual(one("incomeRefundAmount", "$1,250.50").values, { incomeRefundAmount: "1250.50" });
  for (const v of ["1000000", "12.345"]) assert.equal(one("incomeRefundAmount", v).errors.length, 1, v);
  assert.match(one("incomeRefundAmount", "12.345").errors[0].message, /Refund \$/);
});

test("vin, year, reason", () => {
  assert.equal(one("infoVin", "1HGCM82633A004352").errors.length, 0);
  assert.equal(one("infoVin", "1HGCM82633A0043521").errors.length, 1);
  const opts = { season: 2026 };
  assert.deepEqual(one("infoDisallowedYear", "2025", opts).values, { infoDisallowedYear: "2025" });
  assert.equal(one("infoDisallowedYear", "2026", opts).errors.length, 1);
  assert.equal(one("infoDisallowedYear", "1999", opts).errors.length, 1);
  assert.equal(one("infoDisallowedYear", "2026").errors.length, 0, "no season: only 4 digits and 2000+");
  assert.equal(one("infoDisallowedYear", "99").errors.length, 1);
  assert.equal(one("infoDisallowedReason", "x".repeat(120)).errors.length, 0);
  assert.equal(one("infoDisallowedReason", "x".repeat(121)).errors.length, 1);
});

test("notes", () => {
  const ok = "a\nb\r\n".repeat(100).slice(0, 500);
  assert.equal(one("incomeNotes", ok).errors.length, 0);
  assert.equal(one("incomeNotes", "x".repeat(501)).errors.length, 1);
  const zh = "收入说明：一份 W-2";
  assert.equal(one("incomeNotes", zh).values.incomeNotes, zh);
  assert.deepEqual(checkShaded({ incomeNotes: zh }), []);
  assert.equal(shadedLabel("incomeNotes"), "Income notes");
  assert.equal(shadedLabel("deductionNotes"), "Standard or itemized deductions notes");
  assert.equal(shadedLabel("expenseNotes"), "Expenses to report notes");
  assert.equal(shadedLabel("infoNotes"), "Information to report notes");
});

test("blank means absent", () => {
  for (const key of ["household1QualifyingChild", "incomeW2sCount", "incomeNotes"]) {
    const r = one(key, "   ");
    assert.deepEqual(r.values, {}, key);
    assert.deepEqual(r.errors, [], key);
  }
});

test("pairs", () => {
  for (const [yes, no] of SHADED_PAIRS) {
    const errors = checkShaded({ [yes]: true, [no]: true });
    assert.equal(errors.length, 1, yes);
    assert.match(errors[0].message, /Yes and No cannot both be ticked/);
    assert.deepEqual(checkShaded({ [yes]: true }), []);
  }
  const { errors } = readShaded({ [shadedName("itemizedLastYearYes")]: "Yes", [shadedName("itemizedLastYearNo")]: "Yes" });
  assert.match(errors[0].message, /^Itemized last year: Yes and No/);
});

test("empty rows", () => {
  const { errors } = readShaded({ [shadedName("household3QualifyingChild")]: "y" }, { householdSize: 2 });
  assert.equal(errors.length, 1);
  assert.match(errors[0].message, /Row 3/);
  assert.equal(readShaded({ [shadedName("household2QualifyingChild")]: "y" }, { householdSize: 2 }).errors.length, 0);
  assert.equal(readShaded({ [shadedName("household3QualifyingChild")]: "y" }).errors.length, 0, "no size: rule skipped");
  assert.equal(SHADED_FIELDS.filter((f) => f.block === "household").length, 20);
  assert.equal(SHADED_FIELDS.some((f) => /^household[5-9]/.test(f.key)), false);
});

test("unknown keys", () => {
  const errors = checkShaded({ nope: true });
  assert.deepEqual(errors.map((e) => [e.key, e.label]), [["nope", "nope"]]);
});

test("readShaded reads the Chinese form names and ignores other fields", () => {
  const raw = { [shadedName("infoEnergyImprovement", "zh-s")]: "Yes", "form1[0].page1[0].somethingElse[0]": "x" };
  assert.deepEqual(readShaded(raw, { form: "zh-s" }), { values: { infoEnergyImprovement: true }, errors: [] });
});

test("stored text counts characters, not UTF-16 units, and is never blank", () => {
  const astral = "\u{1F600}"; // one character, two UTF-16 units
  const reasonKey = "infoDisallowedReason";
  assert.deepEqual(checkShaded({ incomeNotes: astral.repeat(500) }), []);
  assert.equal(checkShaded({ incomeNotes: astral.repeat(501) }).length, 1);
  assert.deepEqual(checkShaded({ [reasonKey]: astral.repeat(120) }), []);
  assert.equal(checkShaded({ [reasonKey]: astral.repeat(121) }).length, 1);
  assert.equal(readShaded({ [shadedName(reasonKey)]: astral.repeat(121) }).errors.length, 1);
  assert.equal(readShaded({ [shadedName("incomeNotes")]: astral.repeat(501) }).errors.length, 1);
  for (const key of [reasonKey, "incomeNotes"]) {
    for (const blank of ["", " ", "\n", " \t\r\n "])
      assert.equal(checkShaded({ [key]: blank }).length, 1, `${key} ${JSON.stringify(blank)}`);
  }
});

test("uploadRefusal says no values were found, with the Preview note when it applies", () => {
  assert.equal(uploadRefusal({ values: {}, preview: false }), NO_VALUES_MESSAGE);
  assert.equal(uploadRefusal({ values: {}, preview: true }), NO_VALUES_MESSAGE + " This copy was saved by macOS Preview.");
  assert.equal(PREVIEW_SAVED_NOTE, " This copy was saved by macOS Preview.");
  assert.match(PREVIEW_WARNING, /^This copy was saved by macOS Preview, which can drop or change values\. Check them before saving\.$/);
  assert.equal(uploadRefusal({ values: { incomeW2s: true } }), null);
});

test("zero is a value, blank is not", () => {
  const count = readShaded({ [shadedName("incomeW2sCount")]: "0" });
  assert.deepEqual(count.values, { incomeW2sCount: 0 });
  assert.equal(uploadRefusal({ values: count.values }), null);
  const note = readShaded({ [shadedName("incomeNotes")]: "   " });
  assert.deepEqual(note.values, {});
  assert.equal(uploadRefusal({ values: note.values }), NO_VALUES_MESSAGE);
});

test("reviewRows lists the values in table order with plain words", () => {
  const rows = reviewRows({ incomeNotes: "a\nb", incomeW2sCount: 2, household1QualifyingChild: "na", incomeW2s: true });
  assert.deepEqual(rows.map((r) => r.key), ["household1QualifyingChild", "incomeW2s", "incomeW2sCount", "incomeNotes"]);
  assert.deepEqual(rows.map((r) => r.value), ["N/A", "ticked", "2", "a\nb"]);
  assert.deepEqual(rows.map((r) => r.label), rows.map((r) => shadedLabel(r.key)));
});

const KEPT = [{ first_name: "Lin" }, { first_name: "Kai" }];
const members = (n) => Array.from({ length: n }, (_, i) => ({ first_name: `M${i}` }));
test("householdRows follows the household answer and caps at 4", () => {
  assert.equal(householdRows({}), 0);
  assert.equal(householdRows({ has_household_members: "no", hh: KEPT }), 0);
  assert.equal(householdRows({ has_household_members: "yes", hh: [] }), 0);
  assert.equal(householdRows({ has_household_members: "yes", hh: members(1) }), 1);
  assert.equal(householdRows({ has_household_members: "yes", hh: members(3) }), 3);
  assert.equal(householdRows({ has_household_members: "yes", hh: members(4) }), 4);
  assert.equal(householdRows({ has_household_members: "yes", hh: members(6) }), 4);
  assert.equal(householdRows({ has_household_members: "yes", hh: "x" }), 0);
  assert.equal(householdRows({ has_household_members: "yes", hh: KEPT }, { version: 2 }), 2);
});
test("visibleShaded drops cells on hidden rows only", () => {
  const stored = { household1QualifyingChild: "yes", household2OwnSupport: "no", household3LowIncome: "na", incomeW2s: true };
  assert.deepEqual(visibleShaded(stored, { has_household_members: "no", hh: KEPT }), { incomeW2s: true });
  assert.deepEqual(visibleShaded(stored, { has_household_members: "yes", hh: KEPT }),
    { household1QualifyingChild: "yes", household2OwnSupport: "no", incomeW2s: true });
  assert.deepEqual(visibleShaded(null, {}), {});
});
test("the case's rules refuse row 1 once the answer is No", () => {
  const record = { answers: { has_household_members: "no", hh: KEPT }, intakeVersion: 2, season: 2026 };
  const { errors } = readShaded({ [shadedName("household1QualifyingChild")]: "yes" }, shadedCaseRules(record, null));
  assert.equal(errors.length, 1);
  assert.match(errors[0].message, /^Row 1 has no household member/);
});
test("hidden stored cells never block a Save with no change", () => {
  const stored = { household1QualifyingChild: "yes", incomeW2s: true };
  const record = { answers: { has_household_members: "no", hh: KEPT }, intakeVersion: 2, season: 2026 };
  const shown = visibleShaded(stored, record.answers, { version: record.intakeVersion });
  const raw = Object.fromEntries(Object.entries(shown).map(([k, v]) => [shadedName(k), v === true ? "On" : v]));
  assert.deepEqual(readShaded(raw, shadedCaseRules(record, null)), { values: { incomeW2s: true }, errors: [] });
});
test("the case's household size is the visible rows, at most 4, and a record with no version reads as 2", () => {
  const record = { answers: { has_household_members: "yes", hh: members(6) } };
  assert.equal(shadedCaseRules(record, null).householdSize, 4);
});

// ---------------------------------------------------------------------------
// The shaded keys follow the case's tax year (change add-13614c-rev-10-2026,
// design D6). Rev. 10-2026 drops six keys and adds three; every 2026 name is
// mapped from the printed label beside its widget.

const RETIRED_2026 = ["income1099Misc", "income1099MiscCount", "incomeReportedElsewhere", "infoEnergyImprovement", "infoVehicleCredit", "infoVin"];
const ADDED_2026 = { incomeQualifiedOvertime: "box", incomeQualifiedOvertimeCount: "count", info1098Vli: "box" };
const keysOf = (year) => shadedFieldsFor(year).map((f) => f.key);
const pdfBytes = (year, form) => readFile(new URL(`../${FORM_FILES[year][form]}`, import.meta.url));

test("2025 has 106 keys, 2026 has 103", () => {
  assert.deepEqual(keysOf(2025), SHADED_FIELDS.map((f) => f.key));
  assert.equal(keysOf(2025).length, 106);
  assert.equal(keysOf(2026).length, 103);
  for (const year of [2025, 2026]) {
    const fields = shadedFieldsFor(year);
    assert.equal(new Set(fields.map((f) => f.key)).size, fields.length, `${year} keys are unique`);
    assert.equal(new Set(fields.map((f) => f.label)).size, fields.length, `${year} labels are unique`);
    for (const f of fields) for (const prop of ["key", "kind", "label", "en", "zh-s", "zh-t"]) assert.ok(f[prop], `${year} ${f.key} ${prop}`);
  }
  // As the database's shaded_keys: before 2026 (or no year) 2025's keys, from 2026 on 2026's.
  for (const year of [2024, null, undefined]) assert.deepEqual(keysOf(year), keysOf(2025), String(year));
  assert.deepEqual(keysOf(2027), keysOf(2026));
  const expected = [...keysOf(2025).filter((key) => !RETIRED_2026.includes(key)), ...Object.keys(ADDED_2026)].sort();
  assert.deepEqual([...keysOf(2026)].sort(), expected);
  for (const [key, kind] of Object.entries(ADDED_2026)) assert.equal(shadedFieldsFor(2026).find((f) => f.key === key).kind, kind, key);
  const label = (year, key) => shadedFieldsFor(year).find((f) => f.key === key).label;
  assert.equal(label(2026, "household1LowIncome"), "Row 1: Income under $5,300");
  assert.equal(label(2025, "household1LowIncome"), "Row 1: Income under $5,200");
  assert.equal(label(2026, "incomeOther"), "Other income (e.g. 1099-MISC)");
  assert.equal(label(2025, "incomeOther"), "Other income");
  assert.equal(label(2026, "incomeQualifiedOvertime"), "Qualified overtime");
  assert.equal(label(2026, "incomeQualifiedOvertimeCount"), "Qualified overtime #");
  assert.equal(label(2026, "info1098Vli"), "1098-VLI");
  assert.equal(shadedLabel("household1LowIncome", 2026), "Row 1: Income under $5,300");
  assert.equal(shadedLabel("infoVin", 2026), "VIN", "another year's key keeps its own label");
});

// The fields of a 13614-C's shaded section, by where they sit in the form.
const SHADED_AREA = /^form1\[0\]\.(page1\[0\]\.namesOf\[0\]\.Row[1-4]\[0\]\.(qualifyingChildDependent|ownSupport|lessThanIncome|supportForPerson|costMaintainingHome)\[0\]|page2\[0\]\.(incomeIncluded|IncomeIncludedComment)\[0\]\.|page3\[0\]\.(stndardItemized|expensesToReport|expensesReportComments|informationToReport|informationReportComment))/;

test("every 2026 key names one field in each 2026 form, and every shaded field has a key", async () => {
  for (const year of [2025, 2026]) {
    const count = year === 2025 ? 106 : 103;
    for (const form of ["en", "zh-s", "zh-t"]) {
      const pdfForm = (await PDFDocument.load(await pdfBytes(year, form), { updateMetadata: false })).getForm();
      const names = shadedNames(form, year);
      assert.equal(names.length, count, `${year} ${form}`);
      assert.equal(new Set(names).size, count, `${year} ${form}`);
      for (const field of shadedFieldsFor(year)) {
        const name = shadedName(field.key, form, year);
        assert.equal(name, field[form]);
        const want = field.kind === "box" ? PDFCheckBox : PDFTextField;
        assert.ok(pdfForm.getField(name) instanceof want, `${year} ${form} ${field.key}`);
      }
      const inArea = pdfForm.getFields().map((f) => f.getName()).filter((name) => SHADED_AREA.test(name));
      assert.deepEqual([...inArea].sort(), [...names].sort(), `${year} ${form}: every shaded field has a key`);
    }
  }
});

// The printed text on a widget's row, right of the shaded column's left edge,
// read with pdf.js: the label the widget belongs to.
async function rowText(year, form, name) {
  const task = getDocument({ data: new Uint8Array(await pdfBytes(year, form)), verbosity: 0 });
  try {
    const doc = await task.promise;
    for (let p = 1; p <= doc.numPages; p++) {
      const page = await doc.getPage(p);
      const widget = (await page.getAnnotations()).find((a) => a.fieldName === name);
      if (!widget) continue;
      const [x1, y1, x2, y2] = widget.rect;
      const items = (await page.getTextContent()).items.filter((item) => {
        const [, , , , x, y] = item.transform;
        return item.str.trim() && x >= 330 && y >= y1 - 1 && y <= y2 + 1 && !(x >= x1 && x < x2 && x1 > 590);
      });
      return items.sort((a, b) => a.transform[4] - b.transform[4]).map((item) => item.str).join(" ");
    }
    throw new Error(`${name} is not in the ${year} ${form} form`);
  } finally {
    await task.destroy();
  }
}

test("zh-s 2026 W-2 count is formW2sNumber[1]", async () => {
  assert.ok(shadedName("incomeW2sCount", "zh-s", 2026).endsWith("incomeIncluded[0].formW2sNumber[1]"));
  assert.ok(shadedName("incomeQualifiedOvertimeCount", "zh-s", 2026).endsWith("incomeIncluded[0].formW2sNumber[0]"));
  const w2 = await rowText(2026, "zh-s", shadedName("incomeW2sCount", "zh-s", 2026));
  const overtime = await rowText(2026, "zh-s", shadedName("incomeQualifiedOvertimeCount", "zh-s", 2026));
  assert.match(w2, /W-2/);
  assert.doesNotMatch(w2, /加班/);
  assert.match(overtime, /加班/);
  assert.doesNotMatch(overtime, /W-2/);
});

test("each 2026 count and new box sits beside its own printed label in every form", async () => {
  const labels = {
    incomeW2s: { en: /W-2s/, "zh-s": /W-2/, "zh-t": /W-2s/ },
    incomeW2sCount: { en: /W-2s/, "zh-s": /W-2/, "zh-t": /W-2s/ },
    incomeQualifiedOvertime: { en: /Qualified over-time/, "zh-s": /加班/, "zh-t": /加班/ },
    incomeQualifiedOvertimeCount: { en: /Qualified over-time/, "zh-s": /加班/, "zh-t": /加班/ },
    info1098Vli: { en: /1098-VLI/, "zh-s": /1098-VLI/, "zh-t": /1098-VLI/ },
    incomeOther: { en: /1099-MISC/, "zh-s": /1099-MISC/, "zh-t": /1099-MISC/ },
  };
  for (const [key, byForm] of Object.entries(labels))
    for (const [form, label] of Object.entries(byForm)) {
      const text = await rowText(2026, form, shadedName(key, form, 2026));
      assert.match(text, label, `${key} ${form}: ${text}`);
      if (/W-2/.test(key)) assert.doesNotMatch(text, /over-time|加班/, `${key} ${form}`);
    }
  // 1098-VLI is a new key: never the 2025 vehicle credit's, even where the name is the same.
  assert.equal(shadedName("info1098Vli", "en", 2026), shadedName("infoVehicleCredit", "en", 2025));
  assert.notEqual("info1098Vli", "infoVehicleCredit");
  assert.ok(!keysOf(2026).includes("infoVehicleCredit"));
});

test("a key of the other year is refused", () => {
  const rules = { householdSize: 0, season: 2027 };
  const misc = checkShaded({ income1099MiscCount: 2 }, { taxYear: 2026, ...rules });
  assert.deepEqual(misc.map((e) => e.key), ["income1099MiscCount"]);
  assert.match(misc[0].message, /1099-MISC #/);
  const overtime = checkShaded({ incomeQualifiedOvertimeCount: 3 }, { taxYear: 2025, householdSize: 0, season: 2026 });
  assert.deepEqual(overtime.map((e) => e.key), ["incomeQualifiedOvertimeCount"]);
  assert.match(overtime[0].message, /Qualified overtime #/);
  assert.deepEqual(checkShaded({ incomeQualifiedOvertime: true, incomeQualifiedOvertimeCount: 3, info1098Vli: true }, { taxYear: 2026, ...rules }), []);
  assert.deepEqual(checkShaded({ income1099MiscCount: 2 }, { taxYear: 2025 }), []);
  assert.equal(checkShaded({ incomeQualifiedOvertimeCount: 120 }, { taxYear: 2026 }).length, 1, "the new count follows the count rule");
});

test("readShaded follows the tax year, and refuses another year's form by a field", () => {
  const name = (key, year, form = "en") => shadedName(key, form, year);
  const filled = { [name("incomeQualifiedOvertime", 2026)]: "Yes", [name("incomeQualifiedOvertimeCount", 2026)]: "3", [name("info1098Vli", 2026)]: "On" };
  assert.deepEqual(readShaded(filled, { form: "en", taxYear: 2026 }), {
    values: { incomeQualifiedOvertime: true, incomeQualifiedOvertimeCount: 3, info1098Vli: true }, errors: [],
  });
  // zh-s 2026: formW2sNumber[1] is the W-2 count, [0] the overtime count.
  assert.deepEqual(readShaded({ [`form1[0].page2[0].incomeIncluded[0].formW2sNumber[1]`]: "2", [`form1[0].page2[0].incomeIncluded[0].formW2sNumber[0]`]: "3" }, { form: "zh-s", taxYear: 2026 }).values,
    { incomeW2sCount: 2, incomeQualifiedOvertimeCount: 3 });
  // A 2025 copy, even with its 1099-MISC box blank, is refused on a 2026 case.
  const copy2025 = { [name("incomeW2s", 2025)]: "Yes", [name("income1099Misc", 2025)]: "Off", [name("infoVehicleCredit", 2025)]: "On" };
  const refused = readShaded(copy2025, { form: "en", taxYear: 2026 });
  assert.equal(refused.errors.length, 1);
  assert.equal(refused.errors[0].key, "income1099Misc");
  assert.match(refused.errors[0].message, /1099-MISC/);
  // And a 2026 copy on a 2025 case.
  const back = readShaded(filled, { form: "en", taxYear: 2025 });
  assert.equal(back.errors.length, 1);
  assert.match(back.errors[0].message, /Qualified overtime/);
});

test("reviewRows and the case's rules follow the tax year", () => {
  const rows = reviewRows({ incomeQualifiedOvertimeCount: 3, incomeW2s: true, household1LowIncome: "yes" }, 2026);
  assert.deepEqual(rows.map((r) => [r.key, r.label, r.value]), [
    ["household1LowIncome", "Row 1: Income under $5,300", "Yes"],
    ["incomeW2s", "W-2s", "ticked"],
    ["incomeQualifiedOvertimeCount", "Qualified overtime #", "3"],
  ]);
  assert.equal(shadedCaseRules({ season: 2027 }, null).taxYear, 2026);
  assert.equal(shadedCaseRules({ season: 2026 }, null).taxYear, 2025);
  assert.equal(shadedCaseRules({}, { currentSeason: 2027 }).taxYear, 2026);
});
