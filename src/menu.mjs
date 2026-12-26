import { button, esc, icon } from "./ui.mjs";

// The one menu of the staff screens: a text button with an arrow that opens a
// list of choices or actions. Pure strings, like the other view modules. Which
// menu is open is the controller's `openMenu`, so a live redraw keeps it open;
// the keyboard, the press outside and the list's place in the window are
// app.mjs's.

const each = (parts) => parts.filter(Boolean).join(" ");

function menuItem(item, id) {
  const { label, action, attrs = "", count, checked, indent = false, disabled = false, reason = "" } = item;
  const radio = typeof checked === "boolean";
  const classes = each(["menu-item", count === 0 && "is-zero", indent && "is-indented"]);
  // A refused item keeps the keyboard, so its reason can be reached, but
  // carries no action: `disabled` would hide it from the arrow keys.
  const does = disabled ? 'aria-disabled="true"' : each([`data-action="${esc(action)}"`, attrs]);
  return `<button type="button" class="${classes}" id="${id}" role="${radio ? "menuitemradio" : "menuitem"}" ${does}${
    radio ? ` aria-checked="${checked}"` : ""
  } tabindex="-1">${radio ? `<span class="menu-tick">${checked ? icon("check") : ""}</span>` : ""}<span class="menu-label">${esc(label)}${
    reason ? `<small>${esc(reason)}</small>` : ""
  }</span>${count === undefined ? "" : `<span class="menu-count">${esc(count)}</span>`}</button>`;
}

/**
 * @param {object}  args
 * @param {string}  args.id        the button is `menu-<id>`, its list `menu-<id>-list`
 * @param {string}  args.label     the button's words
 * @param {object[]} args.items    `{label, action, attrs, count, checked, indent, disabled, reason}`;
 *   `attrs` is HTML the caller has already escaped. With `checked` a boolean the
 *   item is one of a set; without it, a plain action.
 * @param {boolean} args.on        tints the button: something other than the default is chosen
 * @param {string}  args.name      what the menu chooses, read before the label ("Language: Cantonese")
 * @param {string}  args.className for the wrapper
 */
export function menu({ id, label, items, open = false, on = false, name = "", className = "" }) {
  const own = `menu-${esc(id)}`;
  const list = open
    ? `<div class="menu-list" id="${own}-list" role="menu" aria-label="${esc(name || label)}">${items
        .map((item, index) => menuItem(item, `${own}-${index}`))
        .join("")}</div>`
    : "";
  return `<div class="${each(["menu", esc(className)])}"><button type="button" id="${own}" class="${each([
    "menu-button",
    on && "is-on",
  ])}" data-action="toggle-menu" data-menu="${esc(id)}" aria-haspopup="menu" aria-expanded="${open}"${
    name ? ` aria-label="${esc(name)}: ${esc(label)}"` : ""
  }><span>${esc(label)}</span>${icon("expand")}</button>${list}</div>`;
}

/**
 * One filter of a list. `options` is `[[value, label, count, indent?], …]`, the
 * default first. Nothing to choose between draws nothing, unless the filter is
 * on, or a live update left an open menu that way: it goes once it is closed.
 *
 * @param {string}  args.defaultValue the choice that narrows nothing
 * @param {boolean} args.always       for a filter whose two choices are a real choice
 */
export function filterMenu({ key, value, options, open = false, name = "", defaultValue = "all", always = false }) {
  const on = value !== defaultValue;
  if (!on && !open && !always && options.length < 3) return "";
  // A saved choice that no row has any more: still shown and ticked, at 0.
  const listed = options.some(([option]) => option === value) ? options : [...options, [value, value, 0]];
  return menu({
    id: `filter-${key}`,
    label: listed.find(([option]) => option === value)[1],
    name,
    open,
    on,
    items: listed.map(([option, label, count, indent = false]) => ({
      label,
      action: "set-board-filter",
      attrs: `data-filter="${esc(key)}" data-value="${esc(option)}"`,
      count,
      checked: option === value,
      indent,
    })),
  });
}

// Turns off one list's filters (`keys`), and nobody else's.
export const clearFilters = (keys, on) =>
  on ? button("Clear", "clear-filters", "text", `id="clear-filters" data-keys="${esc(keys.join(","))}"`) : "";

// Which of `items` is `was` after a redraw, or -1. Each is `{id, radio, key,
// label}`, `key` the item's data. A choice is what it chooses. An action is its
// words, which it keeps while it is off and carries no data: never its place,
// where a live update may have put an action that does something else.
export function findItem(was, items) {
  if (!was.radio) return items.findIndex((item) => !item.radio && item.label === was.label);
  return items.findIndex((item) => (was.key === "{}" ? item.id === was.id : item.key === was.key));
}

// Where a key moves to among `count` items; null when it is not a menu key.
export function nextItem(key, at, count) {
  if (!count) return null;
  if (key === "ArrowDown") return (at + 1) % count;
  if (key === "ArrowUp") return (at - 1 + count) % count;
  if (key === "Home") return 0;
  if (key === "End") return count - 1;
  return null;
}
