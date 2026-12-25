import test from "node:test";
import assert from "node:assert/strict";
import { clearFilters, filterMenu, findItem, menu, nextItem } from "../src/menu.mjs";

const languages = (over = {}) =>
  filterMenu({
    key: "language",
    value: "Cantonese",
    open: true,
    name: "Language",
    options: [["all", "Any language", 5], ["Cantonese", "Cantonese", 3], ["Mandarin", "Mandarin", 0]],
    ...over,
  });

test("a filter menu shows its choice, counts and tick", () => {
  const html = languages();
  assert.match(html, /id="menu-filter-language"[^>]*aria-expanded="true"/);
  assert.match(html, /data-value="Cantonese"[^>]*aria-checked="true"|aria-checked="true"[^>]*data-value="Cantonese"/);
  assert.match(html, /class="menu-item is-zero"[^>]*data-value="Mandarin"/);
  assert.match(html, /class="menu-button is-on"/);
  assert.equal([...html.matchAll(/aria-checked="true"/g)].length, 1);
  assert.match(html, /aria-label="Language: Cantonese"/);
  assert.match(html, /data-action="set-board-filter" data-filter="language" data-value="all"/);
  assert.match(html, /Mandarin<\/span><span class="menu-count">0<\/span>/);
});

test("a closed menu draws no choices", () => {
  const html = languages({ open: false });
  assert.doesNotMatch(html, /role="menu"/);
  assert.match(html, /aria-haspopup="menu" aria-expanded="false"/);
});

test("with no filter on, the button names every row and is not tinted", () => {
  const html = languages({ value: "all", open: false });
  assert.match(html, /class="menu-button"/);
  assert.match(html, />Any language</);
});

test("a filter with one real choice is hidden unless it is on", () => {
  const options = [["all", "Any service", 2], ["In person", "In person", 2]];
  assert.equal(filterMenu({ key: "service", value: "all", options }), "");
  assert.notEqual(filterMenu({ key: "service", value: "In person", options }), "");
});

test("an open menu stays drawn when a live update leaves it one real choice", () => {
  const options = [["all", "Any language", 1], ["English", "English", 1]];
  const html = languages({ value: "all", options });
  assert.match(html, /id="menu-filter-language-list" role="menu"/);
  assert.match(html, /data-value="English"/);
  assert.equal(languages({ value: "all", options, open: false }), "", "closed, there is nothing to choose between");
});

test("a filter can have its own default, and can always show", () => {
  const scope = (over) =>
    filterMenu({ key: "assignment", value: "anyone", defaultValue: "anyone", always: true, options: [["anyone", "Everyone", 4], ["mine", "Mine", 1]], ...over });
  assert.match(scope({}), /class="menu-button"/, "the default is not tinted");
  assert.match(scope({}), /<span>Everyone<\/span>/);
  assert.match(scope({ value: "mine" }), /class="menu-button is-on"/);
  assert.equal(scope({ always: false }), "");
});

test("a chosen value that no row has any more is still listed, ticked, at 0", () => {
  const html = languages({ value: "Other" });
  assert.match(html, /class="menu-item is-zero"[^>]*data-value="Other"[^>]*aria-checked="true"/);
  assert.match(html, /aria-label="Language: Other"/);
});

test("labels and values are escaped", () => {
  assert.match(menu({ id: "x", label: "<b>", items: [] }), /&lt;b&gt;/);
  const html = languages({ value: '"><i>', options: [["all", "Any", 1], ['"><i>', '"><i>', 1]] });
  assert.doesNotMatch(html, /<i>/);
});

test("items have ids in order and stay out of the Tab order; an indented one says so", () => {
  const html = languages({ options: [["all", "All", 2], ["a", "A", 1], ["b", "B", 1, true]], value: "a" });
  assert.deepEqual([...html.matchAll(/id="menu-filter-language-(\d)"/g)].map((m) => m[1]), ["0", "1", "2"]);
  assert.equal([...html.matchAll(/role="menuitemradio"[^>]*tabindex="-1"/g)].length, 3);
  assert.match(html, /class="menu-item is-indented"[^>]*data-value="b"/);
});

test("an item without a checked state is a plain action; a refused one says why and does nothing", () => {
  const html = menu({
    id: "doc-w2",
    label: "Received",
    open: true,
    items: [
      { label: "Undo", action: "undo-doc", attrs: 'data-slot="w2"' },
      { label: "Move", action: "move-doc", disabled: true, reason: "The case isn't yours <yet>." },
    ],
  });
  assert.match(html, /role="menuitem"[^>]*data-action="undo-doc" data-slot="w2"/);
  assert.doesNotMatch(html, /aria-checked|menu-count/);
  assert.doesNotMatch(html, /move-doc/);
  // Not `disabled`: the keyboard has to reach the reason.
  assert.match(html, /aria-disabled="true"[^>]*>.*Move.*The case isn&#39;t yours &lt;yet&gt;\./);
  assert.doesNotMatch(html, / disabled/);
});

test("Clear names the filters it turns off, and shows only when one is on", () => {
  assert.equal(clearFilters(["officeKind", "language"], false), "");
  assert.match(
    clearFilters(["officeKind", "language"], true),
    /id="clear-filters"[^>]*data-action="clear-filters" data-keys="officeKind,language"[^>]*>Clear<|data-action="clear-filters"[^>]*id="clear-filters" data-keys="officeKind,language"[^>]*>Clear</,
  );
});

// What app.mjs reads from an item before and after a redraw.
const action = (label, key = `{"action":"mark-card","status":"${label}"}`, id = "menu-doc-w2-0") => ({ id, radio: false, key, label });
const choice = (value, id) => ({ id, radio: true, key: `{"value":"${value}"}`, label: value });

test("an action is found again only as itself, never by its place", () => {
  const undo = action("Undo received");
  const verify = action("Mark verified", undefined, "menu-doc-w2-1");
  assert.equal(findItem(verify, [undo, verify]), 1);
  // A colleague's update took it away: what stands in its place does something else.
  assert.equal(findItem(action("Mark verified"), [undo]), -1);
  assert.equal(findItem(undo, [action("Undo verified")]), -1);
  // Off while an action runs, or refused, it carries no data: still the same words.
  assert.equal(findItem(action("Mark verified", "{}"), [undo]), -1);
  assert.equal(findItem(action("Mark verified", "{}"), [undo, verify]), 1);
  assert.equal(findItem(verify, [action("Mark verified", "{}")]), 0);
});

test("a choice is found again by what it chooses", () => {
  const [all, cantonese] = [choice("all", "a-0"), choice("Cantonese", "a-1")];
  assert.equal(findItem(cantonese, [all, choice("Mandarin", "a-1"), choice("Cantonese", "a-2")]), 2);
  assert.equal(findItem(cantonese, [all, choice("Mandarin", "a-1")]), -1);
});

test("nextItem wraps and knows Home and End", () => {
  assert.deepEqual(
    [nextItem("ArrowDown", 2, 3), nextItem("ArrowUp", 0, 3), nextItem("Home", 2, 3), nextItem("End", 0, 3), nextItem("a", 0, 3)],
    [0, 2, 0, 2, null],
  );
  assert.equal(nextItem("ArrowDown", 0, 0), null);
});
