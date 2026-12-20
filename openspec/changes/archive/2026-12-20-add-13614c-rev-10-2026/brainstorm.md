# Brainstorm: Form 13614-C Rev. 10-2026 (EN / zh-s / zh-t), #42

Raw capture. The scope was decided by Hailey on Dec 1 and restated when this change was requested (Dec 19). The request said to propose and list open questions rather than hold a conversation first, so every choice below that Hailey did not make is marked **(my call)** and is listed again under "Open questions" at the end.

This file also carries the whole content of the comparison report `docs/superpowers/notes/13614c-rev-10-2026-diff.md` on the scratch branch `13614c-rev-10-2026-diff` (commit 227618f, prepared 2026-12-01), in Part B. That branch is never PR'd; it is deleted only after Hailey confirms the content is carried over.

---

## Part A: decision log

### Background

- #42 (Jinyu): the Rev. 10-2026 English 13614-C no longer matches our questions. ViTally stayed on Rev. 10-2025 for the demo.
- Hanlzheng's comment on #42: PCDC clients use ViTally in the 2027 filing season, which is tax year 2026, and the season opens **Feb 1**. So the move to Rev. 10-2026 must land before then. The year sweep ("2025" → the case's year) was split out and done by #250.
- #250 (`make-tax-year-follow-season`, PR #322, not merged) gave ViTally the mechanism this change builds on:
  - a case's tax year is its season − 1 (a draft: the workspace's current season − 1), in the browser (`caseTaxYear`) and the database (`case_tax_year`);
  - the catalogue stores years as `{taxYear}` / `{taxYear±n}`, and the build refuses a fixed year from 2000 to 2099 in loaded text;
  - `FORM_FILES`, `FORM_SHA256` and `FIELD_MAPS` are keyed by tax year, holding only 2025; a case with no form for its year gets "This year's Form 13614-C isn't in ViTally yet";
  - `FORM_TAX_YEARS = [2025]`; text with no case before sign-in uses the newest form year;
  - new workspaces start in season 2026 (tax year 2025).
  - Hailey's constraint (Dec 1), carried here: season 2026 (tax year 2025) must stay byte-for-byte and text-for-text as it is.
- So this change branches from `make-tax-year-follow-season`, not `main`.

### Q1. What is in scope? (Hailey, Dec 1)

- Form files, per-language field maps and shaded keys **keyed by tax year and pinned by SHA-256**, keeping the Rev. 10-2025 set for tax year 2025.
- Form 15080 field renames.
- New client questions `inc_gig` and `payment_method_other`.
- Removed options.
- Wording changes.
- Map fields from the **printed labels only**; several IRS tooltips are wrong (Part B §2.6).
- The Q9.2 tip names the fixed year 2025, as a stated exception to the placeholder rule (Hailey's comment on #42, from #250).

Out of scope: a client question about qualified overtime (Part B decision 4); the yearly form review itself; Form 14446.

### Q2. Q9.2 or Q9.14?

Checked in `docs/intake-questions/`: it is **Q9.2** (`inc_tips`). Its tip reads "Some tips may be deductible starting in {taxYear}" in the standard version and "Some tips may lower your tax starting in {taxYear}" in the senior version, with "自 {taxYear} 年起…" / "从 {taxYear} 年起…" in Chinese. Q9.14 (`inc_self_employed`) has the rideshare / delivery-app tip; that one changes for another reason (Q8 below), not for the fixed year.

For tax year 2025 the fixed "2025" reads exactly as `{taxYear}` does today, so season 2026 is unchanged.

### Q3. The 2025 forms stay for tax year 2025: then how do the questions differ by year? (my call)

This is the largest design question the scope leaves open. The catalogue is one version-2 catalogue resolved per tax year. The new questions, removed options and wording changes belong to tax year 2026 only; tax year 2025 must not change (Hailey's Dec 1 constraint), and its answers must still print on the 2025 forms (a `payment_method = other` has no box there; a `refund_method = check` has no box on the 2026 form).

Approaches considered:

1. **One catalogue for every year (switch everything).** Simplest. Breaks the Dec 1 constraint: tax-year-2025 cases on hosted today would be asked `inc_gig`, lose "Check by mail", and their drafts would have answers with no box. Rejected.
2. **A second catalogue per tax year** (a copy of both question documents for 2026). Every later wording fix has to be made twice; the builder, the loader (version 2 only) and the database's one `intake_fields` table per version all assume one catalogue. Rejected: large and error-prone.
3. **Tax-year ranges on catalogue items (recommended).** A question, an option, a tip, a page-text line or an alternative wording can be limited to tax years (`from` and/or `to`, inclusive). `catalogueFor(year)` (already per year since #250) drops what is out of range and picks the wording in range. The database evaluates the same ranges with `case_tax_year(p_case)`, which every caller already passes since 068. One catalogue, one set of IDs, every year's text in one place.

Choice: 3.

### Q4. What happens to an answer whose option isn't offered in the case's year? (my call)

Only a draft can meet this: past-season cases are read-only (055), and a leftover draft follows the current season (#250 D1). Example: a draft started in season 2026 chose "Check by mail"; Start next season moves it to tax year 2026.

Choice: the stored value is kept, but for that case it counts as **unanswered**: the form shows no choice, the question is missing before Submit, the draft ticks no box, and the database's submit check names it as missing. Nothing is rewritten in the database. Rejected: mapping old values to "Other" with text (silently answers for the client); clearing them in a migration (changes stored rows, and a wrong year rule would lose answers).

### Q5. "Live or work" in two or more states (Part B decision 1, PCDC; my call until they answer)

From tax year 2026 `multi_state` follows the form: "Did you live in two or more states in {taxYear}?" Its tip "you live in New York but work in New Jersey" contradicts that wording, so from 2026 it reads "For example, you moved from one state to another during the year." Tax year 2025 keeps both as they are. The draft ticks the form's two-states Yes/No. Open for PCDC: whether to keep asking about working in another state as a ViTally-only note.

### Q6. Refund and balance due (Hailey: removed options + `payment_method_other`)

From tax year 2026:
- `refund_method` offers Direct deposit, Split, Other (no `check`). The bank-details tip's show-if is unchanged.
- `payment_method` offers Bank account and **Other** (new `other` option). `direct_pay`, `installment` and `mail` are tax year 2025 only.
- New `payment_method_other` (Q7.2a, "Please specify", text, optional, shown if `payment_method = other`), like `refund_method_other`. It prints in the form's new "specify" box.

### Q7. Energy improvements and "Other" events (Part B decision 3, PCDC; my call until they answer)

- `evt_energy` (Q11.5) is asked for tax year 2025 only; its document card goes with it, because cards follow visible answers.
- `evt_other` (Q11.6) from tax year 2026 reads "Purchased a new vehicle" and ticks the form's "Purchased a new vehicle" box (the same field name, `otherPurchase[0]`). `evt_other_desc` stays ("Please describe"; its VIN tip still fits a vehicle loan). Its document card's reason follows the wording. A general "something else happened" goes in Additional notes (Q13), which already prints in Additional Comments.
- Open for PCDC: whether a ViTally-only "other event" question should survive.

### Q8. GIG income (Hailey: new `inc_gig`)

- New `inc_gig` (Q9.14b), Yes / No / Not sure, required, shown if `inc_self_employed = yes`, tax year 2026 on. Wording from the printed form: "Did you have gig income (rideshare, food or grocery delivery, etc.)?" Its tip tells the client to upload the app's yearly tax summary.
- From tax year 2026 Q9.14's tip drops its last sentence ("If you drive or deliver with an app, also upload the app's yearly tax summary"), which moves to `inc_gig`.
- **(my call)** From tax year 2026 the "app's yearly tax summary" document card is asked by `inc_gig` (yes or not sure) instead of `inc_self_employed`. Tax year 2025 keeps it on `inc_self_employed`.
- Draft: Yes / No boxes per form (EN `lossLastReturn[0].gigIncomeYes[0]` / `lossLastReturn[0].reportLossNo[1]`; zh `gigIncome[0].gigIncomeYes[0]` / `gigIncomeNo[0]`). The EN No box sits in the loss question's subform: a trap, pinned by rectangle in a test.

### Q9. Qualified overtime (Part B decision 4)

Not a client question in this change (Hailey's scope names only `inc_gig` and `payment_method_other`). It is a shaded field only. A client tip or question is a follow-up for PCDC.

### Q10. Wording changes (Hailey: wording changes)

From tax year 2026:
- `multi_state` and its tip (Q5).
- `evt_other` (Q7).
- Q9.14's tip (Q8).
- The Form 15080 consent date: "October 30, {taxYear+2}" (Rev. 10-2026 prints October 30, 2028). Tax year 2025 keeps "November 30, {taxYear+2}".
- Not changed: `tp_phone` / `sp_phone` already read "Phone number", neutral to the form's "Best contact number"; the "Who" questions are already phrased one by one.
- Appendix A and B of both question documents describe both revisions (staff reference, not loaded).
- Chinese: 简体 written with the English; 繁體 generated (`npm run build:hant`). New Chinese wording goes to the group's wording review.

### Q11. Field maps (Part B decision 7; my call)

- The 2026 map is **per form** (`en`, `zh-s`, `zh-t`), because zh-s and zh-t no longer share names (Part B §3). The 2025 map keeps its `en` / `zh` names, expressed per form, with identical output.
- `COMMENTS_FIELD` becomes per form and year.
- The builder takes each field's **page from its widget in the PDF**, not from `.pageN[0].` in its name; and which fields are Form 15080 comes from the map, not from `page6`. `page1[1].` (EN) and `page7[0].` (zh-s) break both name rules today.
- Every mapped 2026 name is checked against its printed label when the map is written. Tests pin the traps by widget rectangle: the EN two-states and GIG rows, the zh-s W-2 vs overtime count, the balance-due Other box in each language, and the 1098-VLI box.

### Q12. Shaded keys (Hailey: keyed by tax year)

- Tax year 2025 keeps the 106 keys.
- Tax year 2026: 103 keys. Retired: `income1099Misc`, `income1099MiscCount`, `incomeReportedElsewhere`, `infoEnergyImprovement`, `infoVehicleCredit`, `infoVin`. New: `incomeQualifiedOvertime` (box), `incomeQualifiedOvertimeCount` (count), `info1098Vli` (box). Checked Dec 19 against the downloaded files: 5 of the 106 names are gone in each language, and 2 overtime fields are new.
- **(my call)** `infoVehicleCredit` is retired rather than relabelled, because the 1098-VLI box means something else (a statement of vehicle-loan interest, not a vehicle credit). A stored value never changes meaning.
- Labels by year: "Income under $5,300" (household cells), "Other income (e.g. 1099-MISC)", "1098-VLI", "Qualified overtime", "Qualified overtime #".
- Database: `check_preparer_fields` (the table's shape check) accepts the union of both years' keys, so stored 2025 rows stay valid. The save action refuses a key outside the case's tax year's set (`VALIDATION`).

### Q13. Form files (Part B decision 8; my call)

- Commit `f13614c-2026.pdf`, `f13614cn-2026.pdf`, `f13614ct-2026.pdf` **as downloaded**, XFA included, as the 2025 files were. Pin their SHA-256 (Part B §1). Re-downloaded Dec 19: all three hashes match.
- `server.mjs` serves them (its allowlist names 2025 only).
- `FORM_TAX_YEARS = [2025, 2026]`. The newest form year becomes 2026, so the sign-in footnote and the page's static title read "tax year 2026" (#250 D6 foresaw this).

### Q14. Database and migrations (my call)

- `070_tax_year_ranges.sql` (hand-written): the loader stores tax-year ranges for fields and options; visibility, the value check and the missing check honour them; `check_preparer_fields` takes the union; `act_save_preparer_fields` refuses keys outside the case's year.
- `071_intake_catalogue_<hash8>.sql` (generated), with `LOADER_VERSION = 4`.
- Renumber if `main` takes 070/071 first. Hand-apply on hosted before merging, after #322's 068/069.

### Dependencies

- #250 / PR #322: **ready** (archived, CI green), but not merged. This branch stacks on it; it merges after #322.
- IRS Rev. 10-2026 files: **ready** (hashes match on Dec 19). If irs.gov reissues them before apply, the pin fails and apply stops.
- PCDC answers to decisions 1 and 3: **unknown**; the defaults above stand until they answer, and changing them is wording and ranges only.
- Group wording review of new Chinese text: **mockable** (the text ships; the review may change wording later as a direct PR).
- Hosted database: **ready** (at 069 once #322 lands).

### Rulings (Hailey, Dec 19): open questions decided

Hailey approved the proposal on Dec 19 with these rulings. Every "(my call)" above now stands as decided, as amended here.

1. **Q3 tax-year ranges in the catalogue:** approved.
2. **Q4 answers a tax-year-2026 draft no longer offers:** approved. They count as unanswered, stay stored, and are never sent.
3. **Q5 "live or work":** follow the 2026 form (lived-in states only). Goes on the PCDC question list; asking about work again later is a separate small change.
4. **Q7 a general "other event":** follow the 2026 form (no general "other event"). Goes on the PCDC question list; adding it back later is a separate small change.
5. **Q8 the app's yearly tax summary card follows `inc_gig` in 2026:** approved, with one amendment. The card must still show when `inc_self_employed` is "Not sure", because `inc_gig` is hidden then. A test covers it.
6. **Q12 new shaded key for 1098-VLI, retire `infoVehicleCredit`:** approved.
7. **Q13 commit the PDFs as downloaded, with XFA:** approved.
8. **New workspaces' default season stays 2026.** Added acceptance: a separate browser test, with its own workspace at season 2027, fills a tax-year-2026 intake and downloads the draft in English, Simplified and Traditional Chinese.
9. **Out of scope as listed** (qualified overtime client tip; Form 14446). The Chinese wording review happens before the January training (owner: Hailey).

Also confirmed: the scratch branch's report is carried over in Part B, so `13614c-rev-10-2026-diff` is deleted locally and on origin.

### Open questions

None open. The PCDC question list carries Q5 and Q7 (rulings 3 and 4); the Chinese wording review is Hailey's, before the January training.

---

## Part B: the comparison report (carried over in full)

Source: `docs/superpowers/notes/13614c-rev-10-2026-diff.md` on branch `13614c-rev-10-2026-diff`, prepared 2026-12-01. Reproduced below with its own section numbers; Part A cites them as "Part B §n".

### 1. Sources

| Form | Committed (Rev. 10-2025) | New download (Rev. 10-2026) | SHA-256 of the new file |
|---|---|---|---|
| English | `src/forms/f13614c-2025.pdf` | irs.gov/pub/irs-pdf/f13614c.pdf | `0cc9ebf282b7bc9e13ad21b7e9ea169d9a85b5e72e859d697720d7a7547b7fd4` |
| Simplified Chinese | `src/forms/f13614cn-2025.pdf` | irs.gov/pub/irs-pdf/f13614cn.pdf | `59c241587192122ee9219e52ea101aaa46f4cbf9ac0a0a273134016db2beaf3d` |
| Traditional Chinese | `src/forms/f13614ct-2025.pdf` | irs.gov/pub/irs-pdf/f13614ct.pdf | `7f9ec52f56899a9d8dd64ff5558a24449289fc1a6668f48a03991b6a9d2f6fa7` |

All three downloads print "Rev. 10-2026" on every page (6 of 6), and Form 15080 on page 6 says "Rev. 10-2026" too. The issue body lists the Chinese forms as 2025. That was true when it was written, but irs.gov now serves Rev. 10-2026 for all three. The downloads were kept outside the repo and aren't committed.

**Method.** Fields came from pdf-lib (`getForm().getFields()`: name, type, tooltip, widget page and rectangle). Text came from pdfjs-dist with its CJK CMaps, grouped into lines by position. pdftotext can't read the Chinese fonts without the Adobe-GB1/CNS1 CMaps. A field counts as "renamed" when a removed name and an added name have the same widget rectangle. Every finding about what a box *means* was checked against the printed label beside its widget, not against the tooltip, because several 2026 tooltips are wrong (§2.6). pdf-lib prints "Removing XFA form data" for the 2025 and 2026 files alike.

### 2. AcroForm fields

#### 2.1 Counts

| | Fields 2025 → 2026 | Removed | Added | Renamed (same box) | Type changes | Same name, **new meaning** |
|---|---|---|---|---|---|---|
| English | 297 → 293 | 11 | 7 | 5 | 0 | 3 |
| Simplified | 297 → 293 | 12 | 8 | 5 | 1 | 4 |
| Traditional | 297 → 293 | 9 | 5 | 1 | 0 | 3 |

"Same name, new meaning" is the dangerous column. The name still exists, so nothing fails, but the box now sits beside a different label.

#### 2.2 What changed on the form (the same in all three languages)

| Page / section | 2025 | 2026 |
|---|---|---|
| p1 Part I, contact | "Your telephone number", "Spouse's telephone number" | "Best contact number", "Spouse's best contact number" (same boxes) |
| p1 Part I | "Did you live **or work** in two or more states in 2025" (Yes/No, top right) | "Did you live in two or more states in 2026" (Yes/No, moved down one row, above the "Were you or your spouse" block) |
| p1 Part I | "Check if you or your spouse were in 2025:" | "Were you or your spouse in 2026:" |
| p1 refund | Direct deposit · **Check by mail** · Split · Other (+ explain) | Direct deposit · Split · Other (+ explain) |
| p1 balance due | Bank account · **IRS.gov Direct Pay** · **Set up installment agreement** · **Mail payment to IRS** | Bank account · **Other** (+ new "specify" text box) |
| p1 household (shaded) | "less than $5,200 of income" | "less than $5,300 of income" |
| p2 income, client side | (A) Payments for contract or self-employment work → "Did you report a loss on last year's return" | same, plus a **new follow-up: "Did you have GIG income (rideshare, food or grocery delivery, etc.)" Yes/No** |
| p2 income, shaded | W-2s # | W-2s #, plus a **new row: Qualified over-time ☐ #** |
| p2 income, shaded | 1099-MISC ☐ #; Other income reported elsewhere ☐ | both rows **removed**; "Other income (i.e. 1099-MISC; See Pub 4012 Tab D …)" |
| p3 events, client side | (A) Purchase and install energy-efficient home items | **removed** |
| p3 events, client side | (A) Other (example: purchased a new vehicle, etc.) | (A) **Purchased a new vehicle** (no general "Other" row any more) |
| p3 info, shaded | (A) Energy efficient home improvement credit (5695 Part II) ☐; vehicle ☐ + **VIN # text** | energy row **removed**; VIN text **removed**; **(A) 1098-VLI ☐** |
| shaded headings | "To be completed by certified volunteer" | "**Must** be completed by certified volunteer" |
| p1 header | "Complete pages 1-5 of this form" | "Complete pages 1-4 of this form" |
| p4 | (none) | NCMEC missing-children notice and QR code at the foot of the page |
| p5 | Additional Notes/Comments box 550 pt tall | box 377 pt (EN), 418 pt (zh-s), 410 pt (zh-t): about 25–30 % fewer lines |
| p6 Form 15080 | consent valid through **November 30, 2027** | valid through **October 30, 2028** |
| everywhere | 2025 | 2026 (tax year, "as of 12/31", "months lived in your home in …", estimated payments) |

**Not changed:** the marital-status block. The committed Rev. 10-2025 PDFs already ask "were you married on the last day of the year" and "did you and your spouse live apart all of the last 6 months of the year". Rev. 10-2026 asks the same in all three languages. The issue body's marital-status point compares the 2026 form with an older 2025 printing, not with our committed files. Optional page 4 (English ability, disability, veteran, race and ethnicity) and the household client columns are also unchanged apart from the year.

#### 2.3 Names in `src/draft-form.mjs` that no longer exist

The draft builder calls `form.getCheckBox(name)` / `getTextField(name)`, which **throw** on a missing name. Any application whose answers reach one of these boxes would fail to download its draft against a 2026 PDF.

| Answer (draft-form.mjs) | 2025 name (prefix `form1[0].` omitted) | EN 2026 | zh-s 2026 | zh-t 2026 |
|---|---|---|---|---|
| `multi_state` yes / no | `page1[0].liveWorkStates[0].liveWorkYes[0]` / `…liveWorkNo[0]` | gone → `page1[0].liveTwoStates[0].twoStatesYes[0]` / `twoStatesNo[0]` | gone → `page1[0].anyoneElseClaim[0].didYouLive[0].liveYes[0]` / `liveNo[0]` | **still exists** (moved to the new row) |
| `refund_method = check` | `page1[0].dueARefund[0].refundCheckMail[0]` | gone (no replacement) | gone | gone |
| `payment_method = direct_pay` | `page1[0].haveBlanceDue[0].blanceDirectPay[0]` | gone | **exists, now "Other"** (§2.4) | gone |
| `payment_method = installment` | `page1[0].haveBlanceDue[0].blanceInstallmentAgreement[0]` | gone | gone | gone |
| `payment_method = mail` | `page1[0].haveBlanceDue[0].blanceMailPayment[0]` | **exists, now "Other"** (§2.4) | gone | gone → renamed `otherOption[0]` ("Other") |
| `evt_energy` | `page3[0].followingHappenDuring[0].energyEfficientItems[0].energyEfficientItems[0]` | gone | gone | gone |
| `gcf_*` (Form 15080) | `page6[0].primaryTaxpayer[0]`, `primaryDateSigned[0]`, `secondaryTaxpayer[0]`, `secondaryDateSigned[0]` | renamed → `page1[1].…` | renamed → `page7[0].…` | unchanged |
| Additional Comments (`COMMENTS_FIELD`) | `page5[0].AdditionalComments[0].AdditionalNotesComments[0]` | unchanged | renamed → `page5[0].AdditionalNotesComments[0]` | unchanged |

Missing: EN 10 of 189 names, zh-s 11 of 189, zh-t 5 of 189 (`draftFieldNames(form)` checked against each 2026 PDF; all 189 exist in each 2025 PDF).

Two side effects of the Form 15080 renames in `src/draft-pdf.mjs`. `page6(name)` (`name.includes(".page6[0].")`) decides whether the consent page stays blank without consent. `pageOf(name)` reads the page number from `.pageN[0].`. With `page1[1].…` (EN) and `page7[0].…` (zh-s), consent gating stops working, and EN consent text would be placed on page 1. `COMMENTS_FIELD` is one constant for all three forms today. It has to become per form.

#### 2.4 Names that still exist but now mean something else (silent mis-fills)

These raise no error. The draft would tick or fill the wrong box.

| Name | Form(s) | 2025 meaning | 2026 meaning | Who writes it |
|---|---|---|---|---|
| `page1[0].haveBlanceDue[0].blanceMailPayment[0]` | EN | Mail payment to IRS | **Other** | draft: `payment_method = mail` |
| `page1[0].haveBlanceDue[0].blanceDirectPay[0]` | zh-s | IRS.gov Direct Pay | **Other** | draft: `payment_method = direct_pay` |
| `page3[0].followingHappenDuring[0].otherPurchase[0]` | all | Other (e.g. new vehicle) | **Purchased a new vehicle** | draft: `evt_other` |
| `page2[0].incomeIncluded[0].formW2sNumber[0]` | zh-s | W-2 count | **Qualified over-time count** (the W-2 count is now `formW2sNumber[1]`) | shaded: `incomeW2sCount` |
| `page3[0].informationToReport[0].vinNumber[0].numberVIN[0]` | EN, zh-t | vehicle-credit box | **1098-VLI** box | shaded: `infoVehicleCredit` |
| `page1[0].liveWorkStates[0].liveWorkYes/No[0]` | zh-t | live **or work** in 2+ states | live in 2+ states | draft: `multi_state` |

The zh-s W-2 swap is the worst of these: a preparer's W-2 count would print on the overtime line. In zh-t the order is the other way round: `formW2sNumber[0]` is still W-2 and `[1]` is overtime.

#### 2.5 Names in `src/shaded-fields.mjs` that no longer exist

These are 5 of 106 in every language. `readShaded` skips missing names, so uploads silently drop these values. The draft fill throws on them.

| Shaded key | 2025 name (EN / zh) | 2026 |
|---|---|---|
| `income1099Misc`, `income1099MiscCount` | `page2[0].incomeIncluded[0].form1099MISC[0]`, `form1099MISCNumber[0]` | removed: 1099-MISC now goes under Other income |
| `incomeReportedElsewhere` | `page2[0].incomeIncluded[0].otherInomceReported[0]` | removed |
| `infoEnergyImprovement` | EN `…efficientHomeImprovement[0].efficientHomeImprovement[0]`, zh `…efficientHomeImprovement[0]` | removed |
| `infoVin` (EN, zh-t) / `infoVehicleCredit` (zh-s) | EN/zh-t `…vinNumber[0].vinNumber[0]` (VIN text); zh-s `…vinNumber[0].numberVIN[0]` (box) | VIN text removed in all three. In zh-s, `vinNumber[0].vinNumber[0]` survives but is now a **checkbox** (1098-VLI): the one type change |

There are also new shaded fields that no key covers: **Qualified over-time ☐ and #** (EN `qualifiedOT[0]` / `qualifiedOTNumber[0]`; zh-s `formW2s[1]` / `formW2sNumber[0]`; zh-t `formW2s[1]` / `formW2sNumber[1]`). The label "Income under $5,200" (four household cells) is now $5,300. The shaded keys are repeated in the database, so adding or retiring keys is a schema/RPC change.

#### 2.6 Tooltip errors in the IRS files (ignore them)

Several 2026 tooltips don't match the printed labels. Only screen readers on a blank IRS form are affected, but don't build a map from the tooltips:

- EN: the two-states Yes/No tooltips read "Can anyone else claim you…". The Qualified over-time box's tooltip reads "(B) W-2s".
- zh-s: the GIG Yes/No tooltips read "您去年的报税表是否有申报亏损" (the loss question). The W-2 count tooltip reads "符合条件的加班费". The Additional Comments tooltip is in Korean ("5페이지. 추가 기록/코맨트").
- zh-t: the two-states tooltips still say "2025 … 生活或工作". The balance-due "specify" box says "…您希望如何退款" (refund).

### 3. Differences between the languages in the 2026 forms

Today's code handles three name differences between EN and zh (zh-s and zh-t share names): the four marital boxes, the rental-income nesting, and (in shaded-fields) the energy box. **In 2026 there are nine groups, and zh-s and zh-t no longer share names either.**

| Item | EN | zh-s | zh-t |
|---|---|---|---|
| Marital "last day" / "live apart" (4 boxes) | `maritalStatus[0].lastDay[0].lastDayYes/No[0]`, `liveApart[0].liveApartYes/No[0]` | `marriedForAll[0].forAllYes/No[0]`, `liveWithSpouse[0].liveWithYes/No[0]` | same as zh-s |
| Rent from your house | `receivedMoneyFrom[0].incomeRentingHouse[0]` | `…incomeRentingHouse[0].incomeRentingHouse[0]` | same as zh-s |
| Two states Yes/No | `liveTwoStates[0].twoStatesYes/No[0]` | `anyoneElseClaim[0].didYouLive[0].liveYes/No[0]` | `liveWorkStates[0].liveWorkYes/No[0]` |
| Balance due "Other" box | `haveBlanceDue[0].blanceMailPayment[0]` | `haveBlanceDue[0].blanceDirectPay[0]` | `haveBlanceDue[0].otherOption[0]` |
| Balance due "specify" text | `haveBlanceDue[0].TextField1[0]` | `haveBlanceDue[0].TextField1[0]` | `haveBlanceDue[0].otherSpecify[0]` |
| GIG income Yes / No | `lossLastReturn[0].gigIncomeYes[0]` / `lossLastReturn[0].reportLossNo[1]` | `gigIncome[0].gigIncomeYes[0]` / `gigIncomeNo[0]` | same as zh-s |
| Qualified over-time ☐ / # (shaded) | `incomeIncluded[0].qualifiedOT[0]` / `qualifiedOTNumber[0]` | `formW2s[1]` / `formW2sNumber[0]` | `formW2s[1]` / `formW2sNumber[1]` |
| W-2 # (shaded) | `formW2sNumber[0]` | **`formW2sNumber[1]`** | `formW2sNumber[0]` |
| 1098-VLI ☐ (shaded) | `vinNumber[0].numberVIN[0]` | `vinNumber[0].vinNumber[0]` | `vinNumber[0].numberVIN[0]` |
| Additional Comments | `page5[0].AdditionalComments[0].AdditionalNotesComments[0]` | `page5[0].AdditionalNotesComments[0]` | same as EN |
| Form 15080 signature/date (4) | `page1[1].…` | `page7[0].…` | `page6[0].…` |

The energy difference disappears because the row is gone. Two names in the EN GIG row are traps: the No box is `reportLossNo[1]`, inside the same `lossLastReturn` subform as the loss question's `reportLossYes[0]` / `reportLossNo[0]`. The map's "family" split (`en` vs `zh`) has to become per form (`en`, `zh-s`, `zh-t`). Box rectangles still line up across the three languages for the items checked (two-states row y = 366.8, Other box x = 586.8, GIG row x = 237.6/284.4).

The question content is the same in all three 2026 languages: every change in §2.2 appears in EN, zh-s and zh-t.

### 4. Question changes mapped to the intake catalogue

IDs are from `docs/intake-questions/intake-questions.md`. `intake-questions-senior-v2.md` uses the same IDs, so each row applies to both. Classes: **new question needed**, **wording change**, **removed**, **form-only** (paper form or shaded section only, no client question).

| # | Form change | Catalogue ID(s) | Class | Notes |
|---|---|---|---|---|
| 1 | Tax year 2025 → 2026 everywhere | all section titles and questions that say 2025 (35 lines in the general doc, 36 in senior), `src/client-text.mjs` (5: `frame.title`, `footer.note`, `print.return`, `signin.footnote`, `ref.tax_year`), `client-views.mjs` progress panel literal `"2025"`, and the year rules (`spouse_on_return`: death "from 2023 to the tax year") | wording change | The #42 comment says to do this now. The year rules are catalogue logic, not just text. Run `build:hant` after the 简体 changes. **Done by #250.** |
| 2 | "Live **or work** in two or more states" → "live in two or more states" | `multi_state` (Q5.1) | wording change | The tip "you live in New York but work in New Jersey" now contradicts the question. **Decision 1.** |
| 3 | "Your telephone number" → "Best contact number" | `tp_phone` (Q1.6), `sp_phone` (Q4.6) | wording change | Optional; meaning is the same. |
| 4 | "Check if you or your spouse were" → "Were you or your spouse" | Section 5 Who questions (`us_citizen` … `digital_assets`) | form-only | Our questions are already phrased individually. Update Appendix B's quote. |
| 5 | Refund "Check by mail" removed | `refund_method` option `check` (Q7.1) | removed (option) | The tip's show-if (`≠ check`) changes too. Existing `check` answers need a rule. **Decision 2.** |
| 6 | Balance due: Direct Pay, installment and mail removed; "Other" + specify added | `payment_method` options `direct_pay`, `installment`, `mail` (Q7.2); new option `other`; new `payment_method_other` text | removed (3 options) + **new question needed** (the specify text, like `refund_method_other`) | **Decision 2.** |
| 7 | Household "$5,200" → "$5,300" | Appendix A; `shaded-fields.mjs` label | form-only | Staff text only. |
| 8 | New "Did you have GIG income (rideshare, food or grocery delivery)" under self-employment | new ID, e.g. `inc_gig`, Yes/No/Not sure, shown if `inc_self_employed = yes` (form position: second follow-up of Q9.14) | **new question needed** | Q9.14's tip mentions rideshare and delivery apps today. Reword it once GIG has its own question. The document map may want the app's yearly tax summary tied to `inc_gig`. |
| 9 | Shaded "Qualified over-time ☐ #" added | none | form-only | New shaded keys and a DB change. **Decision 4** (whether to ask clients). |
| 10 | Shaded 1099-MISC count and "Other income reported elsewhere" removed; Other income now says "i.e. 1099-MISC" | `inc_other` (Q9.15) wording unchanged | form-only | Retire `income1099Misc*` and `incomeReportedElsewhere`. Appendix A's list changes. |
| 11 | "Purchase and install energy-efficient home items" removed (client and shaded) | `evt_energy` (Q11.5), plus its document-map entry | removed | **Decision 3.** |
| 12 | "Other (example: purchased a new vehicle)" → "Purchased a new vehicle"; VIN # → 1098-VLI | `evt_other` (Q11.6), `evt_other_desc` (Q11.6a) | wording change (meaning narrows) | The draft's `evt_other` box now means "new vehicle". The VIN tip still fits (a vehicle-loan question). A general "other event" has no box any more. **Decision 3.** |
| 13 | Form 15080 consent valid through Nov 30, 2027 → Oct 30, 2028 | Section 14 consent text (general line 648, senior line 658) | wording change | Client text; 简体 too. |
| 14 | "Complete pages 1-4"; NCMEC notice on p4; shaded "To be" → "Must be" | none | form-only | — |
| 15 | Additional Comments box about 25–30 % shorter | `additional_notes` (Q13) | form-only | Long notes continue on more "continued" pages. The builder reads the rectangle, so this is a layout effect, not a map change. |

Totals: **2 new client questions** (`inc_gig`, `payment_method_other`), **3 removals** (`refund_method` option `check`; `payment_method` options `direct_pay`, `installment` and `mail`; `evt_energy`), plus `evt_other` narrowing to "new vehicle" so the general "other event" loses its row; **6 wording changes** (year sweep, `multi_state`, phones, `evt_other`, consent date, the Q9.14 tip); **6 form-only items**.

### 5. Decisions needed (as the report listed them on Dec 1)

**For PCDC**

1. **Working in another state.** The form no longer asks about *working* in another state. For clients who live in NY and work in NJ (or the reverse), do we keep asking in ViTally as a volunteer-facing note, or follow the form and drop it?
2. **Refund and payment choices.** The form removes "check by mail", Direct Pay, installment agreement and mail payment. Do we remove these choices, or keep them as "Other" with the old wording pre-filled in the specify box? Either way, existing 2025-season answers need a rule: keep them on 2025 cases, map them to Other, or clear them.
3. **Energy-efficient improvements and "other" events.** Drop `evt_energy`, and its documents (receipts, QMID), for tax year 2026? Should "other event" survive as a ViTally-only question that prints in Additional Comments, now that the form's row is "Purchased a new vehicle"?
4. **Qualified overtime.** The new line is volunteer-only. Do we want a client question or tip ("overtime pay on your W-2") so the preparer knows to look?

**For Hailey (design and scope)**

5. **One form or two.** Do 2025-season cases keep printing on the Rev. 10-2025 PDFs while 2026-season cases use Rev. 10-2026 (per-season form files, maps and shaded keys)? Or does everything switch at once? This decides whether `FORM_FILES` / `FORM_SHA256` / `FORM_NAMES` become keyed by revision. It also decides what happens to stored shaded values for retired keys (`income1099Misc*`, `incomeReportedElsewhere`, `infoEnergyImprovement`, `infoVin`).
6. **Scope split.** #42's comment already splits this into a year sweep "now" and the field map "later". Steps 1, 3 and 13 of §4 can be one change (catalogue and client text, with a catalogue migration). The field map, shaded keys and new questions can be a second change (DB schema/RPC for shaded keys, a catalogue migration, form files, draft builder). Both need an OpenSpec change under CLAUDE.md §1 (catalogue values, a schema change, and what staff see).
7. **Map structure.** Move the name map from an `en` / `zh` family split to per form (`en`, `zh-s`, `zh-t`). Make `COMMENTS_FIELD` per form. Replace `draft-pdf.mjs`'s `page6()` / `pageOf()` name parsing with an explicit page per field, because `page1[1].` and `page7[0].` break both.
8. **XFA.** The 2026 files carry XFA like the committed ones. Strip it when committing them (as `tools/strip-xfa.mjs` does for Form 14446), or keep them as downloaded?

Where each stands now: 5 decided by Hailey (keyed by tax year, keep 2025); 6 settled (#250 did the year sweep; this change does the rest); 2 decided (remove options, add `payment_method_other`; existing answers: Part A Q4); 1, 3, 7, 8 are my calls in Part A Q5, Q7, Q11, Q13; 4 is out of scope (Part A Q9).
