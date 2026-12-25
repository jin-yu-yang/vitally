import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderStaffBoard, renderStaffCase } from "../src/staff-views.mjs";
import { renderFollowups } from "../src/office-views.mjs";
import { renderAdminCase, taskContacts } from "../src/admin-views.mjs";
import { applicationsScreen, progressScreen } from "../src/client-views.mjs";
import { withTaxYear } from "../src/intake-catalogue.mjs";
import { STATES, SENTENCES } from "./empty-states.states.mjs";

// Moving the empty states onto emptyState / emptyLine must not change a
// character (change unify-empty-states, design D2). The case pool and the Log
// contact drawer change on purpose and are tested on their own. The case pages
// gained the Contacts tab, and the task's list became "Contacts so far", on
// purpose too (change add-contact-log). Follow-ups gained the Screening,
// Signing and E-filing filter chips (change add-screening-and-efiling-stages);
// the three queue states differ from the capture by those chips alone, and by
// the Filing result and Rejected chips (change add-post-efiling-stages), and by
// the Waiting for documents, Hold and Withdrawn chips (change add-hold-and-closing).
// Both case pages' Intake answers tab gained the 13614-C shaded-section panel
// on purpose (change add-preparer-13614c-fields). Both case headers read
// "Signed in as" instead of "Acting as" on purpose.
// Both case headers gained the label row ("+ Add a label") for staff who can
// label the case, on purpose (change add-case-labels).
// The office case page's Follow-up note changed on purpose (change let-follow-up-holders-work-any-follow-up).
// Both case headers' lifecycle gained its phone line and All steps (issue 147), on purpose.
// Follow-ups' filter chips became filter menus, and Close unsigned cases… left the
// states with nothing to close, on purpose (change streamline-work-lists-and-case-page).
// The same change redrew the work board on purpose: no second title, a find box with
// its magnifier inside, Unclaimed, filter menus, "Show all languages" where the empty
// state repeated Clear filters, and a new note. The queue's note changed with it.
// Both case pages were redrawn on purpose too: a header card with the progress summary,
// and Case details with only what has happened, holding the milestones and the review.
// Their Log contact form's button groups became dropdowns.
//
// The case pages print "Updated" with formatTime, in the machine's own time
// zone, and the fixture was captured in New York. Node re-reads TZ when it is
// assigned, and nothing is formatted before the tests run, so pinning it here
// gives the same strings on CI (UTC) and on every developer's machine.
process.env.TZ = "America/New_York";
// The client progress screen's "Tax year" row (progressNoHistory) reads 2026 on purpose: it has
// no case to take a year from, so it shows the newest form year (defaultTaxYear 2026, change #42).
// The fixture is JSON and takes no comments, so the reason is noted here.
const GOLDEN = JSON.parse(readFileSync(new URL("./fixtures/empty-states.json", import.meta.url), "utf8"));
const render = { renderStaffBoard, renderStaffCase, renderFollowups, renderAdminCase, taskContacts, applicationsScreen, progressScreen };

test("every list's empty state renders exactly as it did before the helpers", () => withTaxYear(2025, () => {
  assert.deepEqual(Object.keys(GOLDEN).sort(), Object.keys(STATES).sort());
  for (const [name, [fn, args]] of Object.entries(STATES)) assert.equal(render[fn](...args), GOLDEN[name], name);
}));

test("the golden states really are the empty ones", () => {
  const all = Object.values(GOLDEN).join("\n");
  for (const sentence of SENTENCES) assert.ok(all.includes(sentence), sentence);
});
