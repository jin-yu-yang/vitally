// The flattened-draft reader the tax-year-2026 browser acceptance uses
// (tests/support/flattened-draft.mjs), checked against drafts built here the
// way the app builds them: a ticked box reads as ticked and its partner not,
// and a text box reads back its value, in each 2026 form.
import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import * as PDFLib from "../src/vendor/pdf-lib.mjs";
import { FIELD_MAPS, FORM_FILES, draftFields } from "../src/draft-form.mjs";
import { DRAFT_FONT_FIXTURES, buildDraftPdf, draftFontsFor, fieldsNeedFont } from "../src/draft-pdf.mjs";
import { withTaxYear } from "../src/intake-catalogue.mjs";
import { makeSampleAnswers } from "../src/sample-data.mjs";
import { readFlattenedDraft } from "./support/flattened-draft.mjs";

const repo = (file) => new URL(`../${file}`, import.meta.url);
const PREFIX = "form1[0].";

async function draft2026(form, overrides) {
  const answers = {
    ...makeSampleAnswers({ taxYear: 2026 }),
    tp_first_name: "Avery", tp_last_name: "Testcase",
    inc_self_employed: "yes", inc_self_employed_prior_loss: "no", multi_state: "yes",
    payment_method: "other", payment_method_other: "Pay at the site",
    gcf_consent: "yes", gcf_tp_signature: "Avery Testcase", gcf_tp_date: "2026-12-01",
    ...overrides,
  };
  const fields = withTaxYear(2026, () => draftFields(answers, { form, taxYear: 2026, reference: "VT-TEST", today: "2026-12-01" }));
  const fontFiles = fieldsNeedFont(fields)
    ? await Promise.all(draftFontsFor(form).files.map((file) => readFile(repo(DRAFT_FONT_FIXTURES[file.url].path))))
    : [];
  const template = await readFile(repo(FORM_FILES[2026][form]));
  const bytes = await buildDraftPdf({
    PDFLib, fontkit: PDFLib.fontkit, formBytes: template, fontFiles, fields, stamp: fields.stamp, fileName: fields.fileName,
  });
  return readFlattenedDraft(bytes, template);
}

for (const form of ["en", "zh-s", "zh-t"]) {
  test(`the flattened-draft reader reads the ${form} 2026 draft's boxes`, async () => {
    const map = FIELD_MAPS[2026].forms[form];
    const name = (box) => PREFIX + box;
    for (const gig of ["yes", "no"]) {
      const draft = await draft2026(form, { inc_gig: gig });
      assert.equal(draft.hasFields, false, "the draft is not flattened");
      assert.deepEqual(
        {
          gigYes: draft.checked(name(map.yesNo.inc_gig[0])),
          gigNo: draft.checked(name(map.yesNo.inc_gig[1])),
          other: draft.checked(name(map.choice.payment_method.other)),
          bank: draft.checked(name(map.choice.payment_method.bank_account)),
          twoStatesYes: draft.checked(name(map.yesNo.multi_state[0])),
          twoStatesNo: draft.checked(name(map.yesNo.multi_state[1])),
          specify: draft.texts(name(map.text.payment_method_other[0])),
          signature: draft.texts(name(map.consent.gcf_tp_signature[0])),
        },
        {
          gigYes: gig === "yes", gigNo: gig === "no", other: true, bank: false, twoStatesYes: true, twoStatesNo: false,
          specify: ["Pay at the site"], signature: ["Avery Testcase"],
        },
        `${form}, inc_gig ${gig}`,
      );
    }
  });
}
