import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { stat } from "node:fs/promises";
import { FORM_FONTS } from "../src/form-fonts.mjs";
import { fontBytes } from "./support/form-fonts.mjs";

const sha256 = (bytes) => createHash("sha256").update(bytes).digest("hex");

test("each committed font is the pinned one, at the size the waiting tab announces", async () => {
  assert.deepEqual(Object.keys(FORM_FONTS), ["sc", "tc", "latin", "latinBold"]);
  for (const file of Object.values(FORM_FONTS)) {
    assert.match(file.url, /^src\/fonts\/NotoSans(?:SC|TC)?-(?:Regular|Bold)\.ttf\.gz$/);
    assert.equal(sha256(await fontBytes(file)), file.sha256, file.url);
    assert.equal((await stat(new URL("../" + file.url, import.meta.url))).size, file.bytes, file.url);
  }
});
