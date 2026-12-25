import test from "node:test";
import assert from "node:assert/strict";
import { caseLink, caseName } from "../src/case-names.mjs";

const named = (first, last) => ({ id: "c1", reference: "VT-AAAA-1111", clientNumber: 1044, answers: { tp_first_name: first, tp_last_name: last } });

test("caseName joins the primary taxpayer's names, or says there is none yet", () => {
  assert.equal(caseName(named("Wei", "Chen")), "Wei Chen");
  assert.equal(caseName(named(" Wei ", "Chen ")), "Wei Chen");
  assert.equal(caseName(named(undefined, "Chen")), "Chen");
  assert.equal(caseName(named("Wei", "")), "Wei");
  for (const record of [named("  ", " "), { id: "c1", answers: {} }, { id: "c1" }, { id: "c1", answers: null }, null])
    assert.equal(caseName(record), "No name yet");
});

test("caseLink is the client number, then the name as the link; the Application ID is only an attribute", () => {
  assert.equal(
    caseLink(named("Wei", "Chen")),
    '<span class="client-number">#1044</span><button class="board-reference" data-action="open-case" data-case-id="c1" data-reference="VT-AAAA-1111">Wei Chen</button>',
  );
  // A draft has no number yet, and may have no name.
  assert.match(caseLink({ id: "d", reference: "VT-D", clientNumber: null }), /No number yet<\/span><button[^>]*>No name yet<\/button>/);
});

test("caseLink escapes the name, the id and the reference", () => {
  const html = caseLink({ id: '"><img>', reference: '"><img>', answers: { tp_first_name: "<img>", tp_last_name: "Chen" } });
  assert.doesNotMatch(html, /<img>/);
  assert.match(html, />&lt;img&gt; Chen<\/button>/);
});
