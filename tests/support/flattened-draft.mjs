// Reading a flattened draft PDF against the blank form it was built from.
//
// The app's draft (src/draft-pdf.mjs) is flattened with pdf-lib: every field
// is gone, and each widget's appearance is drawn on its page as an XObject
// placed at the widget's rectangle (`q 1 0 0 1 x y cm … /FlatWidget-n Do Q`).
// So a box's state is read back by finding the XObject drawn where the blank
// form's widget sits: a ticked check box draws the form's own "on" appearance
// (the same object; pdf-lib keeps the loaded document's object numbers), and
// a filled text box draws an appearance whose text is its value.
import { Buffer } from "node:buffer";
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRawStream, PDFRef, decodePDFRawStream } from "pdf-lib";

const decode = (stream) => Buffer.from(decodePDFRawStream(stream).decode()).toString("latin1");

/** The decoded text of a page's content streams, in order. */
function pageContent(doc, page) {
  const contents = page.node.get(PDFName.of("Contents"));
  const resolved = contents instanceof PDFRef ? doc.context.lookup(contents) : contents;
  const streams = resolved instanceof PDFArray ? resolved.asArray().map((ref) => doc.context.lookup(ref)) : [resolved];
  return streams.filter((stream) => stream instanceof PDFRawStream).map(decode).join("\n");
}

/** The flattened widgets one page draws: [{ name, x, y, ref }]. */
function flattenedOn(doc, page) {
  const resources = page.node.Resources();
  const xObjects = resources?.lookupMaybe(PDFName.of("XObject"), PDFDict);
  const drawn = [];
  for (const match of pageContent(doc, page).matchAll(
    // The widget's own translation, then rotateInPlace's (none at rotation 0).
    /\bq\s+1 0 0 1 (-?[\d.]+) (-?[\d.]+) cm\s+(?:1 0 0 1 -?[\d.]+ -?[\d.]+ cm\s+)*\/(FlatWidget-\d+) Do\s+Q/g,
  )) {
    const ref = xObjects?.get(PDFName.of(match[3]));
    drawn.push({ name: match[3], x: Number(match[1]), y: Number(match[2]), ref });
  }
  return drawn;
}

/** The page index of a widget in the blank form. */
function widgetPageIndex(doc, widgetRef) {
  const pages = doc.getPages();
  for (let index = 0; index < pages.length; index += 1) {
    const annots = pages[index].node.Annots();
    if (annots?.asArray().some((entry) => entry instanceof PDFRef && entry === widgetRef)) return index;
  }
  return -1;
}

/**
 * The reader for one draft built from `templateBytes`. `checked(name)` is true
 * when the box named `name` is drawn in its "on" state; `texts(name)` are the
 * `<hex> Tj` strings drawn in the text box named `name` (Helvetica text only).
 * Both throw if the box isn't drawn exactly once where the form has it.
 */
export async function readFlattenedDraft(draftBytes, templateBytes) {
  const [draft, template] = await Promise.all([PDFDocument.load(draftBytes), PDFDocument.load(templateBytes)]);
  const form = template.getForm();
  const drawnByPage = new Map();
  const drawnOn = (index) => {
    if (!drawnByPage.has(index)) drawnByPage.set(index, flattenedOn(draft, draft.getPage(index)));
    return drawnByPage.get(index);
  };

  // The one XObject drawn at the named box's widget, and that widget.
  const locate = (name) => {
    const field = form.getField(name);
    const widgets = field.acroField.getWidgets();
    if (widgets.length !== 1) throw new Error(`${name} has ${widgets.length} widgets`);
    const widget = widgets[0];
    const widgetRef = template.context.getObjectRef(widget.dict);
    const index = widgetPageIndex(template, widgetRef);
    if (index < 0) throw new Error(`${name} is on no page of the blank form`);
    const { x, y } = widget.getRectangle();
    const here = drawnOn(index).filter((entry) => Math.abs(entry.x - x) < 0.01 && Math.abs(entry.y - y) < 0.01);
    if (here.length !== 1) throw new Error(`${name}: ${here.length} flattened widgets at (${x}, ${y}) on page ${index + 1}`);
    return { field, widget, drawn: here[0] };
  };

  return {
    pages: draft.getPageCount(),
    hasFields: draft.getForm().getFields().length > 0,
    checked(name) {
      const { field, widget, drawn } = locate(name);
      const normal = widget.dict.lookup(PDFName.of("AP"), PDFDict).lookup(PDFName.of("N"), PDFDict);
      const on = field.acroField.getOnValue();
      const onRef = on ? normal.get(on) : undefined;
      if (!(onRef instanceof PDFRef)) throw new Error(`${name} has no "on" appearance in the blank form`);
      return drawn.ref instanceof PDFRef && drawn.ref.toString() === onRef.toString();
    },
    texts(name) {
      const { drawn } = locate(name);
      const stream = draft.context.lookup(drawn.ref);
      if (!(stream instanceof PDFRawStream)) return [];
      return [...decode(stream).matchAll(/<([0-9A-Fa-f]*)>\s*Tj/g)].map((match) =>
        Buffer.from(match[1], "hex").toString("latin1"),
      );
    },
  };
}
