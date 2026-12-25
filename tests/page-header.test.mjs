import test from "node:test";
import assert from "node:assert/strict";
import { pageHeader, checkInControl } from "../src/page-header.mjs";
import { cleared } from "./support/clearance.mjs";

// 9:52 am in New York on Saturday, February 6, 2027.
const NINE_FIFTY_TWO = "2027-02-06T14:52:00Z";
const stateOf = (checkIn = {}, principal = {}) => ({
  principal: { access: "staff", personId: "person-riley", clearance: cleared({ capabilities: ["prepare"] }), ...principal },
  checkIn: { loaded: true, canCheckIn: true, open: null, busy: false, today: "2027-02-06", shifts: [], ...checkIn },
});
const count = (html, pattern) => (html.match(pattern) ?? []).length;

test("the header is one block with one title, and nothing it was not given", () => {
  const html = pageHeader({ title: "Schedule" });
  assert.match(html, /^<div class="page-intro page-header">/);
  assert.equal(count(html, /<h1/g), 1);
  assert.match(html, /<h1>Schedule<\/h1>/);
  assert.doesNotMatch(html, /<p|<span|<button|page-actions|undefined|null/);
});

test("the header holds the line, intro, way back, check-in and actions it was given", () => {
  const html = pageHeader({
    line: "Office workspace",
    title: "Follow-ups",
    intro: "Most urgent first.",
    back: { label: "Back to Follow-ups", action: "open-board" },
    checkIn: '<div id="control"></div>',
    actions: '<button id="add"></button>',
  });
  assert.match(html, /<p class="page-line">Office workspace<\/p><h1>Follow-ups<\/h1>/);
  assert.match(html, /<p>Most urgent first\.<\/p>/);
  assert.match(html, /data-action="open-board"[^>]*>[^]*?Back to Follow-ups<\/button>/);
  // The control comes straight after the title block, then the actions.
  assert.match(html, /<\/div><div id="control"><\/div><div class="page-actions"><button id="add"><\/button><\/div><\/div>$/);
});

test("a way back marked above comes before the title", () => {
  const html = pageHeader({ title: "Case", back: { label: "All cases", action: "open-cases", id: "case-back", above: true } });
  assert.match(html, /<div class="page-heading"><button[^>]*class="btn text page-back" data-action="open-cases" id="case-back">[^]*?All cases<\/button><h1>Case<\/h1><\/div>/);
  assert.equal(count(html, /<button/g), 1);
});

test("the header keeps a capitals line for the pages that have one", () => {
  assert.match(pageHeader({ line: "ADD A CASE", capitals: true, title: "Add a case" }), /<span class="overline">ADD A CASE<\/span><h1>/);
});

test("the header escapes its texts, and takes a title as HTML and an id for it", () => {
  const html = pageHeader({ line: "<b>", title: "<img>", intro: "<i>", back: { label: "<u>", action: "open-board" } });
  assert.doesNotMatch(html, /<b>|<img>|<i>|<u>/);
  assert.match(html, /<h1>&lt;img&gt;<\/h1>/);
  assert.match(
    pageHeader({ titleId: "case-title", titleHtml: "<span>#1044</span> Wei Chen" }),
    /<h1 id="case-title" tabindex="-1"><span>#1044<\/span> Wei Chen<\/h1>/,
  );
});

test("check-in control: a cleared preparer sees Check in, and no shift text without a shift", () => {
  const html = checkInControl(stateOf());
  assert.match(html, /^<div class="check-in-control">/);
  assert.match(html, /data-action="check-in"[^>]*>Check in<\/button>/);
  assert.doesNotMatch(html, /Checked in since|Your shift|data-action="check-out"/);
});

test("check-in control: today's shift shows beside Check in, and not once checked in", () => {
  const shifts = [
    { date: "2027-02-05", startHour: 9, endHour: 12 },
    { date: "2027-02-06", startHour: 13, endHour: 17 },
  ];
  assert.match(checkInControl(stateOf({ shifts })), /Your shift: 1–5 pm<\/span><button/);
  const open = { checkInId: "ci-1", checkedInAt: NINE_FIFTY_TWO };
  assert.doesNotMatch(checkInControl(stateOf({ shifts, open })), /Your shift/);
});

test("check-in control: checked in shows since when, and Check out", () => {
  const html = checkInControl(stateOf({ open: { checkInId: "ci-1", checkedInAt: NINE_FIFTY_TWO } }));
  assert.match(html, /^<div class="check-in-control checked-in">/);
  assert.match(html, /Checked in since 9:52 am/);
  assert.match(html, /class="btn secondary" data-action="check-out"[^>]*>Check out<\/button>/);
  assert.doesNotMatch(html, /data-action="check-in"/);
});

test("check-in control: a busy button is disabled and says it is busy", () => {
  for (const open of [null, { checkInId: "ci-1", checkedInAt: NINE_FIFTY_TWO }]) {
    const html = checkInControl(stateOf({ busy: true, open }));
    assert.match(html, /<button[^>]*disabled/);
    assert.match(html, /<button[^>]*aria-busy="true"/);
  }
});

test("check-in control: both buttons have the same id, so the keyboard stays when one replaces the other", () => {
  for (const open of [null, { checkInId: "ci-1", checkedInAt: NINE_FIFTY_TWO }])
    assert.match(checkInControl(stateOf({ open })), /<button[^>]*id="check-in-button"/);
});

test("check-in control: absent when not cleared, for clients, and when canCheckIn is false or not read yet", () => {
  assert.equal(checkInControl(stateOf({}, { clearance: { cleared: false, missing: [{ kind: "form13615" }], capabilities: [] } })), "");
  assert.equal(checkInControl(stateOf({}, { access: "applicant" })), "");
  assert.equal(checkInControl(stateOf({ canCheckIn: false })), "");
  assert.equal(checkInControl({ ...stateOf(), checkIn: undefined }), "");
  assert.equal(checkInControl(null), "");
});
