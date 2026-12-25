import { clientNumberTag, esc } from "./ui.mjs";

// How the staff lists name a case: its client number, then the primary
// taxpayer's name. The Application ID is on the case page.

/** First and last name from a case's answers, trimmed; "" when there is neither. */
export const joinedName = (answers) =>
  [answers?.tp_first_name, answers?.tp_last_name]
    .map((part) => (typeof part === "string" ? part.trim() : ""))
    .filter(Boolean)
    .join(" ");

export const caseName = (record) => joinedName(record?.answers) || "No name yet";

// A list row's client cell. `data-reference` lets a test or the story find a
// case's row by its Application ID, which the row no longer shows.
export const caseLink = (record) =>
  `${clientNumberTag(record)}<button class="board-reference" data-action="open-case" data-case-id="${esc(record?.id)}" data-reference="${esc(record?.reference)}">${esc(caseName(record))}</button>`;
