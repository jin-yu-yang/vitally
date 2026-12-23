// The committed form fonts, read from the repository and decompressed: what the
// tests use instead of a download. No test reaches the network.
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";

const read = new Map();

/** The font's bytes for a FORM_FONTS entry, read once per URL. */
export async function fontBytes(file) {
  if (!read.has(file.url))
    read.set(file.url, readFile(new URL(`../../${file.url}`, import.meta.url)).then((bytes) => new Uint8Array(gunzipSync(bytes))));
  return read.get(file.url);
}
