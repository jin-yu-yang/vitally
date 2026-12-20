// Builds the version-2 intake catalogue from the two drafts in
// `docs/intake-questions/` (spec docs/superpowers/specs/2026-09-29-intake-catalogue-design.md §2).
//
// The standard draft supplies every field's ID, type, options, required flag
// and show-if rule, plus the standard wording; the senior draft supplies only
// the senior wording, and its structure must equal the standard one's.
//
// Outputs:
//   - `src/intake-catalogue-data.mjs`, the catalogue as `export default {…}`
//     (a module, not JSON, because server.mjs serves only /src/<name>.mjs|css|svg|png);
//   - the next `supabase/migrations/NNN_intake_catalogue_<hash8>.sql`, only when
//     the hash of the catalogue and LOADER_VERSION differs from the newest
//     catalogue migration's and `015_intake_loader.sql` (which defines the
//     loader the migration calls) exists.
//
// Run with:
//   node tools/build-intake-catalogue.mjs        (npm run build:intake)
import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";

const FILES = {
  standard: "intake-questions.md",
  senior: "intake-questions-senior-v2.md",
};

// Draft type names (as written on the ID line) → catalogue types.
const TYPES = {
  Text: "text",
  "Long text": "longtext",
  Signature: "signature",
  Email: "email",
  Phone: "phone",
  ZIP: "zip",
  Date: "date",
  Year: "year",
  Number: "number",
  "Single choice": "choice",
  "Multi-select": "multi",
  "Who (multi-select)": "who",
  "Yes / No": "yesno",
  "Yes / No / Not sure": "yesno",
  Group: "group",
  "Hidden id": "id",
};

// The spouse rules (change add-widowed-spouse-rules, design D2), written once.
// A draft names one with the show-if clause rule `spouse_on_return`. IRS
// Publication 501: a survivor is considered married for the year the spouse
// died (a joint return is possible), and may be a qualifying surviving spouse
// for the two years after. Each group stops at the tax year, so a mistyped
// later year switches neither rule on. The years are offsets from the case's
// tax year, `{ taxYear: n }` (make-tax-year-follow-season, design D2).
const MARRIED = { field: "marital_status", op: "eq", value: "married" };
const WIDOWED = { field: "marital_status", op: "eq", value: "widowed" };
const TAX_YEAR_ITSELF = Object.freeze({ taxYear: 0 });
const diedFrom = (from) => [
  WIDOWED,
  { field: "spouse_death_year", op: "gte", value: from },
  { field: "spouse_death_year", op: "lte", value: { ...TAX_YEAR_ITSELF } },
];
export const RULES = Object.freeze({
  spouse_on_return: [{ op: "any", groups: [[MARRIED], diedFrom({ taxYear: -2 })] }],
  joint_possible: [{ op: "any", groups: [[MARRIED], diedFrom({ taxYear: 0 })] }],
});

// Fixed value sets of the types that carry no option lines.
const FIXED_OPTIONS = {
  "Who (multi-select)": ["me", "spouse", "none"],
  "Yes / No": ["yes", "no"],
  "Yes / No / Not sure": ["yes", "no", "not_sure"],
};

// The intake redesign (spec 2026-10-04 §2): the ten steps, the draft sections
// each one shows, and its sub-steps. A questions sub-step lists its question
// ids in catalogue order; a documents sub-step names its card group; a review
// sub-step is fixed. Step titles are `{ en, zh }`; sub-step titles and leads
// are `{ general: { en, zh }, senior: { en, zh } }`, the same text in both for
// now (the group adjusts the senior wording later), except the leads below. The
// Chinese titles are new wording for the group to review.
const both = (en, zh) => ({ general: { en, zh }, senior: { en, zh } });
// A lead line's married text (standard and senior) and its not-married text
// (design D6): the senior Chinese names the spouse 您爱人, as senior wording
// does everywhere else; the not-married text is the same in both versions.
const leads = (en, zh, seniorZh, singleEn, singleZh) => ({
  lead: { general: { en, zh }, senior: { en, zh: seniorZh } },
  leadUnmarried: both(singleEn, singleZh),
});
const questions = (id, title, ids, leadLines) => ({
  id,
  kind: "questions",
  title: both(...title),
  ...(leadLines ?? {}),
  questions: ids.split(/\s+/).filter(Boolean),
});
const documents = (id, title, cards) => ({ id, kind: "documents", title: both(...title), questions: [], cards });
const review = (id, title) => ({ id, kind: "review", title: both(...title), questions: [] });

const RECEIVED = leads(
  "Did you or your spouse receive any of these in {taxYear}?", "{taxYear} 年，您或配偶是否有以下收入？", "{taxYear} 年，您或您爱人是否有以下收入？",
  "Did you receive any of these in {taxYear}?", "{taxYear} 年，您是否有以下收入？",
);
const PAID = leads(
  "Did you or your spouse pay for any of these in {taxYear}?", "{taxYear} 年，您或配偶是否支付过以下费用？", "{taxYear} 年，您或您爱人是否支付过以下费用？",
  "Did you pay for any of these in {taxYear}?", "{taxYear} 年，您是否支付过以下费用？",
);
const HAPPENED = leads(
  "Did any of these happen to you or your spouse in {taxYear}?", "{taxYear} 年，您或配偶是否发生过以下事项？", "{taxYear} 年，您或您爱人是否发生过以下事项？",
  "Did any of these happen to you in {taxYear}?", "{taxYear} 年，您是否发生过以下事项？",
);

export const STEPS = [
  {
    id: "before",
    n: 1,
    title: { en: "Before you start", zh: "开始之前" },
    sections: [0, 15],
    substeps: [
      questions("before.ready", ["Before you start", "开始之前"], "form_version"),
      questions("before.service", ["How you'd like help", "服务方式"], "service"),
      questions("before.language", ["Language", "语言"], "language language_other language_also language_also_other"),
      questions("before.virtual", ["Virtual VITA consent (Form 14446)", "虚拟 VITA 纳税人同意书"], "vc_agree"),
    ],
  },
  {
    id: "about",
    n: 2,
    title: { en: "About you", zh: "基本信息" },
    sections: [1, 2, 3, 4, 5, 8, 16],
    substeps: [
      questions(
        "about.you",
        ["About you", "个人信息"],
        "tp_first_name tp_middle_name tp_last_name tp_dob tp_job_title tp_phone email best_contact_time best_contact_note",
      ),
      questions("about.address", ["Mailing address", "邮寄地址"], "addr_street addr_apt addr_city addr_state addr_zip"),
      questions(
        "about.marital",
        ["Marital status", "婚姻状况"],
        "marital_status married_last_day lived_apart_last_6mo divorce_date separation_date spouse_death_year",
      ),
      {
        ...questions("about.spouse", ["Your spouse", "配偶信息"], "sp_first_name sp_middle_name sp_last_name sp_dob sp_job_title sp_phone"),
        // A widowed client's title (design D5); the same for both variants, as the title is.
        titleWidowed: both("Your late spouse", "已故配偶"),
      },
      questions(
        "about.sign",
        ["Sign Form 14446", "签署 14446 表"],
        "vc_review vc_tp_signature vc_tp_date vc_sp_signature vc_sp_date vc_sp_email",
      ),
      questions(
        "about.situation",
        ["Your {taxYear} situation", "{taxYear} 年基本情况"],
        "multi_state claimed_by_other us_citizen on_visa fulltime_student legally_blind disabled ippin digital_assets",
      ),
      questions("about.irs", ["IRS letters and election fund", "国税局信件与选举基金"], "irs_language_pref irs_language pecf"),
    ],
  },
  {
    id: "household",
    n: 3,
    title: { en: "Household", zh: "家庭成员" },
    sections: [6],
    substeps: [questions("household.members", ["Household members and dependents", "家庭成员及受抚养人"], "has_household_members hh")],
  },
  {
    id: "income",
    n: 4,
    title: { en: "Income", zh: "收入" },
    sections: [9],
    substeps: [
      questions("income.wages", ["Wages and tips", "工资与小费"], "inc_wages inc_wages_job_count inc_tips", RECEIVED),
      questions(
        "income.retirement",
        ["Retirement and government benefits", "退休金与政府福利"],
        "inc_retirement inc_disability inc_social_security inc_unemployment inc_state_refund",
        RECEIVED,
      ),
      questions(
        "income.investments",
        ["Investments and sales", "投资与出售"],
        "inc_interest_div inc_sale_assets inc_sale_assets_prior_loss",
        RECEIVED,
      ),
      questions("income.rental", ["Rental income", "租金收入"], "inc_rental_home inc_rental_home_under15 inc_rental_property", RECEIVED),
      questions("income.business", ["Business and self-employment", "经营与自雇"], "inc_self_employed inc_self_employed_prior_loss", RECEIVED),
      questions("income.other", ["Other income", "其他收入"], "inc_alimony inc_gambling inc_other inc_other_desc", RECEIVED),
    ],
  },
  {
    id: "expenses",
    n: 5,
    title: { en: "Expenses & life events", zh: "支出与生活事项" },
    sections: [10, 11],
    substeps: [
      questions(
        "expenses.deductible",
        ["Deductible expenses", "可扣除支出"],
        "exp_mortgage_interest exp_taxes exp_medical exp_charity",
        PAID,
      ),
      questions(
        "expenses.other",
        ["Other expenses", "其他支出"],
        "exp_student_loan exp_dependent_care exp_retirement_contrib exp_educator exp_alimony_paid",
        PAID,
      ),
      questions(
        "expenses.events",
        ["Things that happened in {taxYear}", "{taxYear} 年发生的事项"],
        "evt_education evt_sold_home evt_hsa evt_marketplace evt_energy evt_other evt_other_desc evt_debt_canceled evt_disaster evt_credit_disallowed evt_irs_letter evt_estimated_payments evt_brought_prior_return",
        HAPPENED,
      ),
    ],
  },
  {
    id: "refund",
    n: 6,
    title: { en: "Refund & permission", zh: "退税与授权" },
    sections: [7, 14],
    substeps: [
      questions("refund.payment", ["Refund or payment", "退税或补税"], "refund_method refund_method_other payment_method"),
      questions(
        "refund.consent",
        ["Sharing your return next year (Form 15080)", "明年共享报税信息（15080 表）"],
        "gcf_consent gcf_tp_signature gcf_tp_date gcf_sp_signature gcf_sp_date",
      ),
    ],
  },
  {
    id: "optional",
    n: 7,
    title: { en: "Optional questions", zh: "选填问题" },
    sections: [12],
    substeps: [
      questions(
        "optional.questions",
        ["Optional questions", "选填问题"],
        "opt_english_speak opt_english_read opt_household_disability opt_veteran opt_race_tp opt_race_sp",
      ),
    ],
  },
  {
    id: "documents",
    n: 8,
    title: { en: "Documents", zh: "上传文件" },
    sections: [],
    substeps: [
      documents("documents.bring", ["Bring these to your visit", "请携带以下文件"], "bring"),
      documents("documents.identity", ["Identity", "身份文件"], "identity"),
      documents("documents.income", ["Income forms", "收入税表"], "income"),
      documents("documents.expenses", ["Expenses", "支出凭证"], "expenses"),
      documents("documents.events", ["Health and other events", "医保及其他"], "events"),
      documents("documents.other", ["Other documents", "其他文件"], "other"),
    ],
  },
  {
    id: "notes",
    n: 9,
    title: { en: "Anything else", zh: "补充说明" },
    sections: [13],
    substeps: [questions("notes.anything", ["Anything else", "补充说明"], "additional_notes")],
  },
  {
    id: "review",
    n: 10,
    title: { en: "Review & submit", zh: "检查并提交" },
    sections: [],
    substeps: [
      review("review.check", ["Review your application", "检查您的申请"]),
      review("review.summary", ["Your application summary", "申请摘要"]),
      review("review.submit", ["Submit", "提交"]),
    ],
  },
];

const SUBSTEP_KINDS = ["questions", "documents", "review"];
const CARD_GROUPS = ["bring", "identity", "income", "expenses", "events", "other"];

/**
 * Checks the sub-steps of a built catalogue: every step has at least one, each
 * has a known kind, only `documents` sub-steps name a card group, and every
 * top-level question is listed in exactly one `questions` sub-step of its own
 * step. Throws on the first problem.
 */
export function checkSubsteps(catalogue) {
  const owner = new Map(); // question id → sub-step id
  const seen = new Set();
  for (const step of catalogue.steps) {
    if (!Array.isArray(step.substeps) || step.substeps.length === 0)
      throw new Error(`step '${step.id}' needs at least one sub-step`);
    const own = new Set(step.sections.flatMap((section) => section.questions.map((q) => q.id)));
    for (const sub of step.substeps) {
      if (seen.has(sub.id)) throw new Error(`sub-step '${sub.id}' appears twice`);
      seen.add(sub.id);
      if (!SUBSTEP_KINDS.includes(sub.kind)) throw new Error(`sub-step '${sub.id}' has an unknown kind '${sub.kind}'`);
      if ((sub.kind === "documents") !== (sub.cards !== undefined))
        throw new Error(`sub-step '${sub.id}': only a documents sub-step names its cards`);
      if (sub.kind === "documents" && !CARD_GROUPS.includes(sub.cards))
        throw new Error(`sub-step '${sub.id}' names unknown cards '${sub.cards}'`);
      if (sub.kind !== "questions" && sub.questions.length > 0)
        throw new Error(`sub-step '${sub.id}' is a ${sub.kind} sub-step and lists questions`);
      for (const id of sub.questions) {
        if (!own.has(id)) {
          const elsewhere = catalogue.steps.some((s) =>
            s.sections.some((section) => section.questions.some((q) => q.id === id)),
          );
          throw new Error(
            elsewhere
              ? `sub-step '${sub.id}' lists '${id}', which belongs to another step`
              : `sub-step '${sub.id}' lists unknown question '${id}'`,
          );
        }
        if (owner.has(id))
          throw new Error(`question '${id}' is in two sub-steps: '${owner.get(id)}' and '${sub.id}'`);
        owner.set(id, sub.id);
      }
    }
  }
  for (const step of catalogue.steps)
    for (const section of step.sections)
      for (const q of section.questions)
        if (!owner.has(q.id)) throw new Error(`question '${q.id}' is in no sub-step`);
}

// Spec §3.5 / D9: the materials checklist, mirrored by vitally_private.materials_items().
const MATERIALS = [
  { id: "photo_id", label: { en: "Photo ID", zh: "带照片身份证件" } },
  { id: "ssn_itin", label: { en: "SSN / ITIN", zh: "社会安全号码 / ITIN" } },
  { id: "green_card", label: { en: "Green card", zh: "绿卡" } },
  { id: "birth_certificate", label: { en: "Birth certificate", zh: "出生证明" } },
  { id: "w2", label: { en: "W-2", zh: "W-2 表" } },
  { id: "1099nec", label: { en: "1099-NEC", zh: "1099-NEC 表" } },
  { id: "1099misc", label: { en: "1099-MISC", zh: "1099-MISC 表" } },
  { id: "1099int", label: { en: "1099-INT", zh: "1099-INT 表" } },
  { id: "1098t", label: { en: "1098-T", zh: "1098-T 表" } },
  { id: "1095a", label: { en: "1095-A", zh: "1095-A 表" } },
  { id: "prior_year_1040", label: { en: "Prior-year return (1040)", zh: "去年的报税表（1040）" } },
];

// Option values whose labels come from each draft's Design Conventions.
const CONVENTION_VALUES = ["me", "spouse", "none", "not_sure"];

// "Yes" and "No" have no Chinese in the conventions. Section 12's options use
// "Yes / 是" and "No / 否" (standard Q12.3); the build takes them from there
// and falls back to these, for both variants.
const YES_NO_FALLBACK = { yes: { en: "Yes", zh: "是" }, no: { en: "No", zh: "否" } };

const CJK = /[\p{Script=Han}　-〿＀-￯]/u;
const ID = "[a-z][a-z0-9_]*";
const VALUE = "[a-z0-9_]+";

// ---------------------------------------------------------------------------
// Parsing one draft.

// Loaded text names the tax year only as {taxYear}, {taxYear-n} or
// {taxYear+n}, filled in for each case (make-tax-year-follow-season, D2).
const TAX_YEAR_PLACEHOLDER = /^\{taxYear(?:[+-]\d+)?\}$/;
const FIXED_YEAR = /\b20\d\d\b/;
// The fixed years loaded text may name (design D4): each only in the tips of
// its question, in both drafts and both languages.
export const FIXED_YEAR_EXCEPTIONS = Object.freeze([
  Object.freeze({ id: "inc_tips", year: "2025", why: "the year the tips deduction started, not the return's year (#42)" }),
]);
// "{taxYear}" → { taxYear: 0 }, "{taxYear-2}" → { taxYear: -2 }.
const yearOffset = (placeholder) => ({ taxYear: Number(placeholder.slice(8, -1) || 0) });
// Why a loaded line can't be loaded, or null. `allowedYears` are the fixed
// years an exception allows on this line.
function loadedTextProblem(text, allowedYears = []) {
  for (const [braces] of text.matchAll(/\{[^}]*\}?/g))
    if (!TAX_YEAR_PLACEHOLDER.test(braces))
      return `unknown placeholder '${braces}'; a year is {taxYear}, {taxYear-n} or {taxYear+n}`;
  for (const [year] of text.replace(/\{[^}]*\}/g, "").matchAll(new RegExp(FIXED_YEAR.source, "g")))
    if (!allowedYears.includes(year))
      return `fixed year ${year} in loaded text; write {taxYear} (or {taxYear±n}) instead`;
  return null;
}

// Tax-year ranges (design D1): `**Tax years** from 2026` on a question, or a
// tag `[tax years to 2025]` at the start of an option, tip, wording or
// page-text line. A range is `from YYYY`, `to YYYY` or `YYYY to YYYY`,
// inclusive, and becomes `{ from?, to? }`. Its years are syntax, not loaded
// text, so the fixed-year guard doesn't see them.
const RANGE_LINE = /^\*\*Tax years\*\*(?: (.*))?$/;
const RANGE_TAG = /^\[tax years\b([^\]]*)(\]|$)\s*/;
// The line with its range syntax taken out, as the fixed-year guard reads it.
const withoutRange = (line) =>
  RANGE_LINE.test(line) ? "" : line.replace(/^(- |>\s?)?\[tax years\b[^\]]*(?:\]|$)\s*/, "$1");
// "from 2026" → { from: 2026 }; a string saying what's wrong otherwise.
function parseRange(text) {
  const spec = text.trim();
  if (spec === "" || spec === "from" || spec === "to")
    return "a tax-year range needs a bound: 'from YYYY', 'to YYYY' or 'YYYY to YYYY'";
  let m = spec.match(/^(from|to) (\d{4})$/);
  if (m) return { [m[1]]: Number(m[2]) };
  m = spec.match(/^(\d{4}) to (\d{4})$/);
  if (!m) return `unreadable tax-year range '${spec}'; write 'from YYYY', 'to YYYY' or 'YYYY to YYYY'`;
  const [from, to] = [Number(m[1]), Number(m[2])];
  if (from > to) return `a tax-year range must run from the earlier year to the later, not ${from} to ${to}`;
  return { from, to };
}
const overlaps = (a, b) =>
  (a.from ?? -Infinity) <= (b.to ?? Infinity) && (b.from ?? -Infinity) <= (a.to ?? Infinity);
const rangeOf = ({ from, to }) => ({ ...(from !== undefined && { from }), ...(to !== undefined && { to }) });

// "English / 中文": split at the last " / " before the first Chinese character,
// so English that itself contains " / " ("Son / Daughter / 子女") stays whole.
function splitWording(text) {
  const first = text.search(CJK);
  if (first < 0) return null;
  const at = text.lastIndexOf(" / ", first);
  if (at <= 0) return null;
  const en = text.slice(0, at).trim();
  const zh = text.slice(at + 3).trim();
  if (!en || !zh || CJK.test(en)) return null;
  return { en, zh };
}

// One clause per " AND ": `field = value`, `field ≠ value`, `field` is filled,
// or rule `name`, which expands to that rule's conditions. An unknown rule
// reads as unreadable.
function parseCondition(text) {
  return text.split(" AND ").flatMap((clause) => {
    let m = clause.match(/^rule `([a-z_]+)`$/);
    if (m) return Object.hasOwn(RULES, m[1]) ? structuredClone(RULES[m[1]]) : [null];
    m = clause.match(new RegExp(`^\`(${ID}) (=|≠) (${VALUE})\`$`));
    if (m) return [{ field: m[1], op: m[2] === "=" ? "eq" : "ne", value: m[3] }];
    m = clause.match(new RegExp(`^\`(${ID})\` is filled$`));
    if (m) return [{ field: m[1], op: "filled" }];
    return [null];
  });
}

// Intro and footer text: blockquote or plain lines, each English or Chinese
// (or "English / 中文" on one line); a blank line is a paragraph break.
//
// Text with no ranged line is `{ en, zh }`, each language's lines joined with
// "\n" (no leading, trailing or repeated blank line). Text holding a line
// limited to tax years is instead the list of its lines, `{ text, taxYears? }`:
// `text` is `{ en }`, `{ zh }` or `{ en, zh }`, and a blank line is
// `{ en: "", zh: "" }` (none leads, trails or repeats). Keeping the lines in
// range and joining each language's as above gives that year's `{ en, zh }`.
function textBlock() {
  const lines = []; // { text: { en?, zh? }, taxYears? }
  const isBreak = (line) => line.text.en === "" && line.text.zh === "";
  return {
    add(line, taxYears) {
      const text = line.replace(/^>\s?/, "");
      if (text.trim() === "") return this.brk();
      const both = CJK.test(text) ? splitWording(text) : null;
      const entry = { text: both ?? (CJK.test(text) ? { zh: text } : { en: text }) };
      if (taxYears) entry.taxYears = taxYears;
      lines.push(entry);
    },
    brk() {
      lines.push({ text: { en: "", zh: "" } });
    },
    result() {
      const tidy = (texts) =>
        texts
          .filter((line, i) => line !== "" || (i > 0 && texts[i - 1] !== ""))
          .join("\n")
          .trim();
      const out = {
        en: tidy(lines.flatMap((line) => line.text.en ?? [])),
        zh: tidy(lines.flatMap((line) => line.text.zh ?? [])),
      };
      if (!out.en && !out.zh) return null;
      if (!lines.some((line) => line.taxYears)) return out;
      const kept = lines.filter((line, i) => !isBreak(line) || (i > 0 && !isBreak(lines[i - 1])));
      while (kept.length && isBreak(kept[0])) kept.shift();
      while (kept.length && isBreak(kept.at(-1))) kept.pop();
      return kept;
    },
  };
}

/**
 * Parses one draft into `{ sections }`, each question in one wording. Throws
 * `Error("<file>:<line>: <reason>")` on any line outside the grammar.
 */
export function parseDraft(markdownText, { role = "standard", file = FILES[role] ?? role } = {}) {
  const lines = markdownText.split("\n");
  const fail = (lineNo, reason) => {
    throw new Error(`${file}:${lineNo}: ${reason}`);
  };
  const sections = [];
  let section = null; // the numbered section being read, or null while ignoring
  let mode = "skip"; // skip | intro | body | footer
  let block = null; // intro or footer text being collected
  let question = null; // the last question (or group sub-field) read
  let group = null; // the open group of this section
  let heading = null; // a pending "### " heading for the next question
  const conditions = []; // [{ lineNo, list }] checked once every field is known
  const conventions = {}; // value → {en, zh}, from the Design Conventions bullets

  // A range tag's `{ from?, to? }`, or the build fails naming the line.
  const rangeAt = (lineNo, spec, closed = true) => {
    if (!closed) fail(lineNo, "a tax-year range tag needs its closing ']'");
    const range = parseRange(spec);
    if (typeof range === "string") fail(lineNo, range);
    return range;
  };
  // A page-text line with its range tag taken off, and the range: [line, taxYears?].
  const pageText = (line, lineNo) => {
    // The fixed-year guard reads "- [tax years …]" as an option's tag; in page
    // text it would be stored word for word, so it is refused.
    if (/^- \[tax years\b/.test(line))
      fail(lineNo, "a tax-year range tag in page text goes at the start of the line or after '> ', not after '- '");
    const lead = line.match(/^>\s?/)?.[0] ?? "";
    const tag = line.slice(lead.length).match(RANGE_TAG);
    if (!tag) return [line, undefined];
    const rest = line.slice(lead.length + tag[0].length);
    const range = rangeAt(lineNo, tag[1], tag[2] === "]");
    if (rest.trim() === "") fail(lineNo, "a tax-year range tag on a line with no text");
    return [lead + rest, range];
  };
  // The fixed years this line may name: an exception's year in its question's tips.
  const exceptionYears = (line) =>
    mode === "body" && question && /^> Tip(?: \(show if .+?\))?: /.test(withoutRange(line))
      ? FIXED_YEAR_EXCEPTIONS.filter((e) => e.id === question.id).map((e) => e.year)
      : [];

  const closeBlock = () => {
    if (!block) return;
    const text = block.block.result();
    if (text) section[block.key] = text;
    block = null;
  };

  for (let i = 0; i < lines.length; i++) {
    const lineNo = i + 1;
    const line = lines[i].trimEnd();

    if (line.startsWith("## ")) {
      closeBlock();
      const m = line.match(/^## Section (\d+): (.+)$/);
      if (!m) {
        section = null;
        mode = /^## Design Conventions\b/.test(line) ? "conventions" : "skip";
        continue;
      }
      const titleProblem = loadedTextProblem(m[2]);
      if (titleProblem) fail(lineNo, titleProblem);
      const title = splitWording(m[2]);
      if (!title) fail(lineNo, "a section title must be 'English / 中文'");
      section = { n: Number(m[1]), title, questions: [] };
      sections.push(section);
      mode = "intro";
      block = { key: "intro", block: textBlock() };
      question = null;
      group = null;
      heading = null;
      continue;
    }
    if (mode === "skip") continue;
    if (!/^> Note for developers:/.test(line)) {
      const problem = loadedTextProblem(withoutRange(line), exceptionYears(line));
      if (problem) fail(lineNo, problem);
    }
    if (mode === "conventions") {
      // The labels of the fixed option sets: "`me` (Me / 本人)", "`not_sure` (I'm not sure / 不确定)".
      for (const cm of line.matchAll(new RegExp(`\`(${VALUE})\` \\(([^)]*)\\)`, "g"))) {
        const label = splitWording(cm[2]);
        if (!label) fail(lineNo, `the conventions' label for '${cm[1]}' must be 'English / 中文'`);
        if (conventions[cm[1]]) fail(lineNo, `the conventions define '${cm[1]}' twice`);
        conventions[cm[1]] = label;
      }
      continue;
    }
    if (line === "---") continue;
    if (line.trim() === "") {
      if (block) block.block.brk();
      continue;
    }
    if (/^> Note for developers:/.test(line)) continue;

    if (line === "**Footer text:**") {
      if (mode === "footer") fail(lineNo, "a second footer");
      closeBlock();
      mode = "footer";
      block = { key: "footer", block: textBlock() };
      continue;
    }
    if (mode === "footer") {
      if (/^(\*\*Q|### |`)/.test(line)) fail(lineNo, "unexpected line after the footer");
      block.block.add(...pageText(line, lineNo));
      continue;
    }

    let m = line.match(/^### (.+)$/);
    if (m) {
      closeBlock();
      if (heading) fail(lineNo, "two headings in a row");
      heading = splitWording(m[1]);
      if (!heading) fail(lineNo, "a heading must be 'English / 中文'");
      mode = "body";
      question = null; // attribute lines may not follow a heading
      continue;
    }

    m = line.match(/^\*\*Q(\d+)\.([0-9A-Za-z]+)\*\* (.+)$/);
    if (m) {
      closeBlock();
      mode = "body";
      if (Number(m[1]) !== section.n)
        fail(lineNo, `question Q${m[1]}.${m[2]} is in Section ${section.n}`);
      const wording = splitWording(m[3]);
      if (!wording) fail(lineNo, "question wording must be 'English / 中文'");
      const idLineNo = lineNo + 1;
      const idLine = (lines[i + 1] ?? "").trimEnd();
      i += 1;
      const parts = idLine.split(" · ");
      const idMatch = (parts[0] ?? "").match(
        new RegExp(`^\`(?:(${ID})\\[i\\]\\.)?(${ID})\`$`),
      );
      if (!idMatch) fail(idLineNo, "expected '`field_id` · Type · Required|Optional' after the question");
      if (parts.length !== 3 || !/^(Required|Optional)$/.test(parts[2]))
        fail(idLineNo, "the ID line must end with Required or Optional");
      const [, groupId, id] = idMatch;
      let typeName = parts[1];
      let min;
      let max;
      // A bound is a number, or {taxYear} / {taxYear±n} kept as { taxYear: n }.
      const range = typeName.match(/^(Number|Year) (\d+)[–-](\d+|\{taxYear(?:[+-]\d+)?\})$/);
      if (range) {
        typeName = range[1];
        min = Number(range[2]);
        max = /^\d+$/.test(range[3]) ? Number(range[3]) : yearOffset(range[3]);
        if (typeof max === "number" && min > max)
          fail(idLineNo, `a ${range[1].toLowerCase()} range must run low to high`);
      }
      const type = TYPES[typeName];
      if (!type) fail(idLineNo, `unknown type '${parts[1]}'`);
      question = { id, type, required: parts[2] === "Required" };
      if (min !== undefined) Object.assign(question, { min, max });
      if (FIXED_OPTIONS[typeName])
        question.options = FIXED_OPTIONS[typeName].map((value) => ({ value }));
      if (type === "choice" || type === "multi") question.options = [];
      if (heading) question.heading = heading;
      heading = null;
      question.tips = [];
      question.wording = wording;
      question.line = lineNo;
      question.idLine = idLineNo;

      if (groupId) {
        if (!group || group.id !== groupId)
          fail(idLineNo, `'${groupId}[i].${id}' follows no '${groupId}' group in this section`);
        if (type === "group") fail(idLineNo, "a group cannot hold a group");
        if (group.fields.some((f) => f.id === id)) fail(idLineNo, `duplicate field '${groupId}[i].${id}'`);
        group.fields.push(question);
      } else {
        if (group) fail(idLineNo, `'${id}' follows the '${group.id}' group; only its fields may`);
        if (type === "id") fail(idLineNo, "a hidden id belongs inside a group");
        if (type === "group") {
          question.fields = [];
          group = question;
        }
        section.questions.push(question);
      }
      continue;
    }

    if (mode === "intro") {
      if (line === "**Intro text (not married):**") {
        if (block?.key === "introUnmarried" || section.introUnmarried)
          fail(lineNo, "a second 'Intro text (not married)' block");
        closeBlock();
        block = { key: "introUnmarried", block: textBlock() };
        continue;
      }
      if (/^\*\*(Page text|Intro text)[^*]*:\*\*$/.test(line)) continue;
      if (RANGE_LINE.test(line) || /^(- `|`|\*\*Show if\*\*|> Tip|> Wording:)/.test(withoutRange(line)))
        fail(lineNo, "an attribute line before any question");
      block.block.add(...pageText(line, lineNo));
      continue;
    }

    // Attribute lines of the current question.
    if (!question) fail(lineNo, "unexpected line");
    m = line.match(RANGE_LINE);
    if (m) {
      if (question.taxYears) fail(lineNo, "a second 'Tax years' line");
      question.taxYears = rangeAt(lineNo, m[1] ?? "");
      continue;
    }
    // An option, tip or wording line may start with a range tag: read the line
    // without it, and keep its range.
    let text = line;
    let taxYears;
    const tagAt = line.startsWith("- ") ? 2 : line.startsWith("> ") ? 2 : -1;
    const tag = tagAt < 0 ? null : line.slice(tagAt).match(RANGE_TAG);
    if (tag) {
      taxYears = rangeAt(lineNo, tag[1], tag[2] === "]");
      text = line.slice(0, tagAt) + line.slice(tagAt + tag[0].length);
    }
    if (text.startsWith("- ")) {
      if (question.type !== "choice" && question.type !== "multi")
        fail(lineNo, `a ${question.type} question takes no options`);
      for (const item of text.slice(2).split(" · ")) {
        const om = item.match(new RegExp(`^\`(${VALUE})\` (.+)$`));
        const label = om && splitWording(om[2]);
        if (!label) fail(lineNo, "an option must be '`value` English / 中文'");
        if (question.options.some((o) => o.value === om[1]))
          fail(lineNo, `duplicate option '${om[1]}'`);
        question.options.push(taxYears ? { value: om[1], label, taxYears: { ...taxYears } } : { value: om[1], label });
      }
      continue;
    }
    m = text.match(/^> Wording: (.+)$/);
    if (m) {
      if (!taxYears) fail(lineNo, "an alternative wording needs a tax-year range: '> [tax years from YYYY] Wording: …'");
      const wording = splitWording(m[1]);
      if (!wording) fail(lineNo, "a wording must be 'English / 中文'");
      question.wordingByYear ??= [];
      const clash = question.wordingByYear.find((w) => overlaps(w, taxYears));
      if (clash) fail(lineNo, `this wording's tax years overlap those of the wording on line ${clash.line}`);
      question.wordingByYear.push({ ...taxYears, wording, line: lineNo });
      continue;
    }
    if (taxYears && !/^> Tip\b/.test(text))
      fail(lineNo, "only an option, a tip, a wording or a page-text line takes a tax-year range tag");
    m = text.match(/^> Not married: (.+)$/);
    if (m) {
      if (group && group.fields.includes(question)) fail(lineNo, "a group field takes no 'Not married' line");
      if (question.wordingUnmarried) fail(lineNo, "a second 'Not married' line");
      const single = splitWording(m[1]);
      if (!single) fail(lineNo, "a 'Not married' line must be 'English / 中文'");
      question.wordingUnmarried = single;
      continue;
    }
    m = text.match(/^> Tip(?: \(show if (.+?)\))?: (.+)$/);
    if (m) {
      const tip = {};
      if (m[1]) {
        const list = parseCondition(m[1]);
        if (list.includes(null)) fail(lineNo, `unreadable condition '${m[1]}'`);
        tip.showIf = list;
        conditions.push({ lineNo, list });
      }
      const wording = splitWording(m[2]);
      if (!wording) fail(lineNo, "a tip must be 'English / 中文'");
      Object.assign(tip, wording);
      if (taxYears) tip.taxYears = taxYears;
      question.tips.push(tip);
      continue;
    }
    m = line.match(/^\*\*Show if\*\* (.+)$/);
    if (m) {
      if (question.showIf) fail(lineNo, "a second show-if line");
      const list = parseCondition(m[1]);
      if (list.includes(null)) fail(lineNo, `unreadable condition '${m[1]}'`);
      question.showIf = list;
      conditions.push({ lineNo, list });
      continue;
    }
    fail(lineNo, `unexpected line '${line.slice(0, 60)}'`);
  }
  closeBlock();

  // Whole-draft checks.
  const top = new Map();
  for (const s of sections)
    for (const q of s.questions) {
      if (top.has(q.id)) fail(q.idLine, `duplicate field '${q.id}'`);
      top.set(q.id, q);
      const all = [q, ...(q.fields ?? [])];
      for (const f of all)
        if ((f.type === "choice" || f.type === "multi") && f.options.length === 0)
          fail(f.idLine, `'${f.id}' needs options`);
      if (q.type === "group" && q.fields.length === 0) fail(q.idLine, `group '${q.id}' has no fields`);
    }
  const checkCondition = (lineNo, c) => {
    if (c.op === "any") {
      for (const group of c.groups) for (const inner of group) checkCondition(lineNo, inner);
      return;
    }
    const target = top.get(c.field);
    if (!target) fail(lineNo, `show-if names unknown field '${c.field}'`);
    if (c.op === "gte" || c.op === "lte") {
      if (target.type !== "year" && target.type !== "number")
        fail(lineNo, `show-if '${c.op}' needs a year or number field, not '${c.field}'`);
      // A bound is a number or a tax-year offset, { taxYear: n }.
      const offset = c.value && typeof c.value === "object" && Object.keys(c.value).join() === "taxYear" && Number.isInteger(c.value.taxYear);
      if (!Number.isInteger(c.value) && !offset)
        fail(lineNo, `show-if '${c.op}' needs a number or { taxYear: n }, not ${JSON.stringify(c.value)}`);
      return;
    }
    if (c.op !== "filled" && !(target.options ?? []).some((o) => o.value === c.value))
      fail(lineNo, `show-if value '${c.value}' is not an option of '${c.field}'`);
  };
  for (const { lineNo, list } of conditions) for (const c of list) checkCondition(lineNo, c);
  // A question's range is one more show-if condition, so everything that
  // follows visibility follows it (design D1).
  for (const s of sections)
    for (const q of s.questions)
      for (const f of [q, ...(q.fields ?? [])])
        if (f.taxYears) {
          f.showIf = [...(f.showIf ?? []), { op: "taxYear", ...f.taxYears }];
          delete f.taxYears;
        }
  for (const value of CONVENTION_VALUES)
    if (!conventions[value])
      throw new Error(`${file}: the Design Conventions don't give the label of \`${value}\``);
  return { sections, conventions };
}

// ---------------------------------------------------------------------------
// Merging the two drafts.

const skeleton = (q) => ({
  id: q.id,
  type: q.type,
  required: q.required,
  min: q.min,
  max: q.max,
  options: q.options?.map((o) => (o.taxYears ? [o.value, o.taxYears] : o.value)),
  showIf: q.showIf,
  heading: Boolean(q.heading),
  unmarried: Boolean(q.wordingUnmarried),
  wordings: q.wordingByYear?.map(rangeOf),
  fields: q.fields?.map(skeleton),
});

const variants = (general, senior) => ({ general, senior });

function mergeQuestion(g, s) {
  const out = { id: g.id, type: g.type, required: g.required };
  if (g.min !== undefined) Object.assign(out, { min: g.min, max: g.max });
  if (g.options)
    out.options = g.options.map((o, i) => {
      const option = o.label ? { value: o.value, label: variants(o.label, s.options[i].label) } : { value: o.value };
      if (o.taxYears) option.taxYears = o.taxYears;
      return option;
    });
  if (g.showIf) out.showIf = g.showIf;
  if (g.heading) out.heading = variants(g.heading, s.heading);
  if (g.tips.length || s.tips.length) out.tips = variants(g.tips, s.tips);
  if (g.fields) out.fields = g.fields.map((f, i) => mergeQuestion(f, s.fields[i]));
  out.wording = variants(g.wording, s.wording);
  if (g.wordingByYear)
    out.wordingByYear = g.wordingByYear.map((w, i) => ({
      ...rangeOf(w),
      wording: variants(w.wording, s.wordingByYear[i].wording),
    }));
  if (g.wordingUnmarried) out.wordingUnmarried = variants(g.wordingUnmarried, s.wordingUnmarried);
  return out;
}

// Labels of the `who` and `yesno` values, shared by every such question (a
// question's own `options` still lists which values it offers).
function fixedOptions(general, senior) {
  const section12 = general.sections.find((s) => s.n === 12)?.questions ?? [];
  const yesNo = (value) =>
    section12
      .flatMap((q) => q.options ?? [])
      .find((o) => o.value === value && o.label)?.label ?? YES_NO_FALLBACK[value];
  const label = (value) =>
    value === "yes" || value === "no"
      ? variants(yesNo(value), yesNo(value))
      : variants(general.conventions[value], senior.conventions[value]);
  const options = (values) => values.map((value) => ({ value, label: label(value) }));
  return {
    who: {
      options: options(FIXED_OPTIONS["Who (multi-select)"]),
      spouseShowIf: structuredClone(RULES.joint_possible),
    },
    yesno: { options: options(FIXED_OPTIONS["Yes / No / Not sure"]) },
  };
}

/**
 * Builds the catalogue (spec §2.4, version 2) from the two drafts' texts.
 * Throws if their IDs, types, options, required flags or show-if rules differ.
 */
export function buildCatalogue(standardText, seniorText, { steps = STEPS } = {}) {
  const general = parseDraft(standardText, { role: "standard" });
  const senior = parseDraft(seniorText, { role: "senior" });
  // The spouse rules stop at the tax year ({ taxYear: 0 }); the death year's range must too.
  const deathYear = general.sections.flatMap((s) => s.questions).find((q) => q.id === "spouse_death_year");
  if (deathYear && JSON.stringify(deathYear.max) !== JSON.stringify(TAX_YEAR_ITSELF))
    throw new Error("spouse_death_year's range must end at {taxYear}, the tax year, where the spouse rules stop");
  const sectionsNs = (d) => d.sections.map((s) => s.n).join(",");
  if (sectionsNs(general) !== sectionsNs(senior))
    throw new Error(`the drafts differ in their sections: ${sectionsNs(general)} / ${sectionsNs(senior)}`);

  const conventionValues = (d) => Object.keys(d.conventions).sort().join(",");
  if (conventionValues(general) !== conventionValues(senior))
    throw new Error(
      `the drafts differ in fixedOptions: ${conventionValues(general)} / ${conventionValues(senior)}`,
    );

  const byN = new Map();
  general.sections.forEach((g, index) => {
    const s = senior.sections[index];
    const count = Math.max(g.questions.length, s.questions.length);
    for (let i = 0; i < count; i++) {
      const a = g.questions[i];
      const b = s.questions[i];
      const left = JSON.stringify(a && skeleton(a));
      const right = JSON.stringify(b && skeleton(b));
      if (left !== right)
        throw new Error(
          `the drafts differ at '${a?.id ?? b?.id}' (Section ${g.n}): ${left} / ${right}`,
        );
    }
    for (const key of ["intro", "introUnmarried", "footer"])
      if (Boolean(g[key]) !== Boolean(s[key]))
        throw new Error(`the drafts differ in Section ${g.n}'s ${key}`);
    const out = { n: g.n, title: variants(g.title, s.title) };
    if (g.intro) out.intro = variants(g.intro, s.intro);
    if (g.introUnmarried) out.introUnmarried = variants(g.introUnmarried, s.introUnmarried);
    out.questions = g.questions.map((q, i) => mergeQuestion(q, s.questions[i]));
    if (g.footer) out.footer = variants(g.footer, s.footer);
    byN.set(g.n, out);
  });

  // A not-married text replaces wording that names a spouse; anything else is a
  // slip in the drafts (design D2).
  const SPOUSE = /spouse|配偶|爱人/i;
  // Page text is { en, zh }, or a list of lines when some are limited to tax years.
  const lines = (text) => (Array.isArray(text) ? text.map((line) => line.text) : text ? [text] : []);
  const namesSpouse = (text) =>
    ["general", "senior"].some((v) =>
      lines(text?.[v]).some((line) => SPOUSE.test(line.en ?? "") || SPOUSE.test(line.zh ?? "")),
    );
  for (const section of byN.values()) {
    if (section.introUnmarried && !namesSpouse(section.intro))
      throw new Error(`Section ${section.n}'s intro names no spouse, so it takes no 'not married' intro`);
    for (const q of section.questions)
      if (q.wordingUnmarried && !namesSpouse(q.wording))
        throw new Error(`'${q.id}' names no spouse, so it takes no 'Not married' line`);
  }

  const mapped = steps.flatMap((step) => step.sections);
  for (const n of byN.keys())
    if (!mapped.includes(n)) throw new Error(`Section ${n} belongs to no step`);

  const catalogue = {
    version: 2,
    steps: steps.map((step) => ({
      id: step.id,
      n: step.n,
      title: step.title,
      sections: step.sections.filter((n) => byN.has(n)).map((n) => byN.get(n)),
      substeps: structuredClone(step.substeps),
    })),
    fixedOptions: fixedOptions(general, senior),
    rules: structuredClone(RULES),
    materials: MATERIALS,
  };
  checkSubsteps(catalogue);
  return catalogue;
}

// ---------------------------------------------------------------------------
// Hash and migration.

const canonical = (value) =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === "object"
      ? Object.fromEntries(
          Object.keys(value)
            .sort()
            .map((key) => [key, canonical(value[key])]),
        )
      : value;

// Bump when the loader (011's load_intake_catalogue, redefined in 015) or the
// intake_fields columns change; 015 added the `id` type and the sub-step table.
// 3: min/max and show-if gte/lte values may be { taxYear: n } (068).
// 4: options may carry taxYears, and show-if a { op: "taxYear", from?, to? } (070).
// It is part of the hash, so a bump makes the build write a new catalogue
// migration even though the catalogue itself is unchanged.
export const LOADER_VERSION = 4;

/**
 * SHA-256 hex of the canonical JSON (keys sorted, no whitespace) of
 * `{ loaderVersion, catalogue }`, so the hash covers the loader too.
 */
export function catalogueHash(catalogue, loaderVersion = LOADER_VERSION) {
  return createHash("sha256")
    .update(JSON.stringify(canonical({ loaderVersion, catalogue })))
    .digest("hex");
}

const CATALOGUE_MIGRATION = /^(\d{3})_intake_catalogue_([0-9a-f]{8})\.sql$/;

/**
 * `migrationsDirEntries` lists the migration files, each a name or
 * `{ name, text }`. A catalogue migration given with its text is compared by
 * its `-- catalogue-hash:` line; given by name only, by the name's hash8.
 * Returns `null` if the newest catalogue migration records this catalogue's
 * hash (under `loaderVersion`, default LOADER_VERSION), otherwise the next
 * migration as `{ name, text }`.
 */
export function nextCatalogueMigration(catalogue, migrationsDirEntries, { loaderVersion = LOADER_VERSION } = {}) {
  const hash = catalogueHash(catalogue, loaderVersion);
  const entries = migrationsDirEntries
    .map((entry) => (typeof entry === "string" ? { name: entry } : entry))
    .filter((entry) => /^\d{3}_.*\.sql$/.test(entry.name))
    .sort((a, b) => a.name.localeCompare(b.name));
  const newest = entries.filter((entry) => CATALOGUE_MIGRATION.test(entry.name)).at(-1);
  if (newest) {
    const recorded =
      newest.text === undefined
        ? CATALOGUE_MIGRATION.exec(newest.name)[2]
        : newest.text.match(/^-- catalogue-hash: ([0-9a-f]{64})$/m)?.[1];
    if (recorded && hash.startsWith(recorded)) return null;
  }
  const highest = Math.max(0, ...entries.map((entry) => Number(entry.name.slice(0, 3))));
  const name = `${String(highest + 1).padStart(3, "0")}_intake_catalogue_${hash.slice(0, 8)}.sql`;
  const json = JSON.stringify(catalogue).replaceAll("'", "''");
  const text =
    "-- Generated by tools/build-intake-catalogue.mjs from docs/intake-questions — do not edit.\n" +
    "-- A later catalogue change ships as a new migration; never edit this one once applied.\n" +
    "-- Loads the catalogue into vitally_private.intake_fields. A catalogue change that touches only text the database doesn't store (step titles, wording) still needs a new migration: the hash covers the whole catalogue, and the newest catalogue migration must carry it.\n" +
    `-- catalogue-hash: ${hash}\n` +
    `select vitally_private.load_intake_catalogue(2::smallint, '${json}'::jsonb);\n`;
  return { name, text };
}

/** The migration directory's `.sql` files as `{ name, text }`. */
export function readMigrationEntries(dir) {
  return readdirSync(dir)
    .filter((name) => name.endsWith(".sql"))
    .map((name) => ({ name, text: readFileSync(path.join(dir, name), "utf8") }));
}

// ---------------------------------------------------------------------------
// CLI.

function main() {
  const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
  const drafts = path.join(root, "docs", "intake-questions");
  const catalogue = buildCatalogue(
    readFileSync(path.join(drafts, FILES.standard), "utf8"),
    readFileSync(path.join(drafts, FILES.senior), "utf8"),
  );
  const dataFile = path.join(root, "src", "intake-catalogue-data.mjs");
  writeFileSync(
    dataFile,
    "// Generated by tools/build-intake-catalogue.mjs from docs/intake-questions — do not edit.\n" +
      `export default ${JSON.stringify(catalogue, null, 2)};\n`,
  );
  console.log(`wrote ${path.relative(root, dataFile)} (catalogue ${catalogueHash(catalogue)})`);

  const migrations = path.join(root, "supabase", "migrations");
  const next = nextCatalogueMigration(catalogue, readMigrationEntries(migrations));
  if (!next) {
    console.log("the newest catalogue migration already records this catalogue");
    return;
  }
  if (!existsSync(path.join(migrations, "015_intake_loader.sql"))) {
    console.log(
      `would write supabase/migrations/${next.name} (${next.text.length} characters), ` +
        "but 015_intake_loader.sql, which defines the loader, doesn't exist yet",
    );
    return;
  }
  writeFileSync(path.join(migrations, next.name), next.text);
  console.log(`wrote supabase/migrations/${next.name}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
