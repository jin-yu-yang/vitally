// The Exit Form's fixed labels: all that src/fonts/exit-form-labels.ttf has
// glyphs for (openspec change self-host-form-fonts, design D4). After changing
// one, run `npm run build:fonts` and commit what it writes.
import { LOCAL_TYPES } from "./questionnaires.mjs";

export const EXIT_FORM_LABELS = Object.freeze({
  otherTaxZh: "其他稅",
  otherTaxEn: "Other Tax:",
  dollar: "$",
  owe: "補繳 Owe",
  refund: "退稅 Refund",
});

/** Every character the label font must draw: the labels and the Local tax codes. */
export const labelText = () =>
  [...Object.values(EXIT_FORM_LABELS), ...LOCAL_TYPES.map(([type]) => type)].join("");
