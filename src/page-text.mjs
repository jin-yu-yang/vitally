// Page text (a section's intro and footer) as lines: shared by the catalogue
// builder (tools/build-intake-catalogue.mjs, textBlock) and the browser's
// resolveCatalogue, so a ranged block resolved for a year gives exactly the
// { en, zh } its unranged form would have (add-13614c-rev-10-2026, D1).

/** One language's lines ("" is a paragraph break) joined with "\n": no
 * leading, trailing or repeated blank line. */
export const tidyLines = (texts) =>
  texts
    .filter((line, i) => line !== "" || (i > 0 && texts[i - 1] !== ""))
    .join("\n")
    .trim();
