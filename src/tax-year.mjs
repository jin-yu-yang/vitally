// The tax year a case is about. The season is the year the return is filed, so
// the tax year is one earlier. A case without a season uses the workspace's
// current season; with neither, null.
export function caseTaxYear(record, workspace) {
  if (Number.isInteger(record?.season)) return record.season - 1;
  if (Number.isInteger(workspace?.currentSeason)) return workspace.currentSeason - 1;
  return null;
}

// The tax years ViTally has a Form 13614-C for. Before sign-in, or with no
// state, screens use the newest.
export const FORM_TAX_YEARS = Object.freeze([2025, 2026]);
export const defaultTaxYear = Math.max(...FORM_TAX_YEARS);

// The tax year a screen shows: the open case's, else the workspace's, else the default.
export const screenTaxYear = (state) =>
  caseTaxYear(state?.savedCase, state?.workspace) ?? defaultTaxYear;
