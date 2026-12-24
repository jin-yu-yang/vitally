import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { stat } from "node:fs/promises";
import { gzipSync } from "node:zlib";
import { FONT_CACHE, FORM_FONTS, createFontLoader, createPreloader, downloadMeter, preloadForm } from "../src/form-fonts.mjs";
import { t } from "../src/client-text.mjs";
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

// ---- the loader, with a fake site, browser store and clock ----------------

const FONT = new TextEncoder().encode("a fictional font ".repeat(64));
const ZIPPED = new Uint8Array(gzipSync(FONT));
const entry = (bytes = FONT, url = "src/fonts/Fiction.ttf.gz") => ({ url, sha256: sha256(bytes), bytes: bytes.length });
const resolve = (url) => `https://vitally.test/${url}`;
const digest = async (bytes) => sha256(bytes);
const tick = () => new Promise(setImmediate);

/** A fetch that answers each call with `answer()`, and records the URLs asked for. */
function fakeFetch(answer = () => new Response(ZIPPED)) {
  const requests = [];
  const fetch = async (url) => {
    requests.push(url);
    return answer();
  };
  return { fetch, requests };
}

function fakeCaches() {
  const entries = new Map();
  const cache = {
    match: async (key) => (entries.has(key) ? new Response(entries.get(key)) : undefined),
    put: async (key, response) => void entries.set(key, new Uint8Array(await response.arrayBuffer())),
    keys: async () => [...entries.keys()].map((url) => ({ url })),
    delete: async (request) => entries.delete(request.url ?? request),
  };
  const opened = [];
  return { entries, cache, opened, open: async (name) => (opened.push(name), cache) };
}

function fakeClock() {
  let now = 0;
  const timers = new Set();
  return {
    setTimer: (run, ms) => {
      const timer = { run, at: now + ms };
      timers.add(timer);
      return timer;
    },
    clearTimer: (timer) => timers.delete(timer),
    timers,
    async advance(ms) {
      now += ms;
      for (const timer of [...timers])
        if (timer.at <= now) {
          timers.delete(timer);
          timer.run();
        }
      await tick();
    },
  };
}

const loader = (options) => createFontLoader({ digest, resolve, ...options });

test("a gzip'd font is decompressed and checked", async () => {
  const site = fakeFetch();
  const checked = [];
  const { load } = loader({ fetch: site.fetch, digest: async (bytes) => (checked.push(bytes.length), sha256(bytes)) });
  assert.deepEqual(await load(entry()), FONT);
  assert.deepEqual(checked, [FONT.length], "the hash is of the decompressed font");
  assert.deepEqual(site.requests, ["https://vitally.test/src/fonts/Fiction.ttf.gz"]);
});

test("a font already decompressed is used as it is", async () => {
  const site = fakeFetch(() => new Response(FONT));
  assert.deepEqual(await loader({ fetch: site.fetch }).load(entry()), FONT);
});

test("wrong bytes are refused and not kept", async () => {
  const caches = fakeCaches();
  const site = fakeFetch(() => new Response(gzipSync("another font")));
  await assert.rejects(loader({ fetch: site.fetch, caches }).load(entry()), (error) => error.draftFont === true);
  assert.equal(caches.entries.size, 0);
});

test("a damaged download that doesn't decompress is refused like wrong bytes", async () => {
  const flipped = ZIPPED.slice();
  flipped[12] ^= 0xff;
  for (const [what, bytes] of [["cut short", ZIPPED.slice(0, 20)], ["a changed byte", flipped]]) {
    const caches = fakeCaches();
    const site = fakeFetch(() => new Response(bytes));
    await assert.rejects(
      loader({ fetch: site.fetch, caches }).load(entry()),
      (error) => error.draftFont === true && error.message === t("draft.font_unchecked"),
      what,
    );
    assert.equal(caches.entries.size, 0, what);
  }
});

test("a bad status is an ordinary failure", async () => {
  const site = fakeFetch(() => new Response("", { status: 404 }));
  await assert.rejects(loader({ fetch: site.fetch }).load(entry()), (error) => error instanceof Error && !error.draftFont);
});

test("the second load makes no request", async () => {
  const caches = fakeCaches();
  const site = fakeFetch();
  const first = loader({ fetch: site.fetch, caches });
  const downloads = [];
  const onDownload = (file) => downloads.push(file);
  const file = entry();
  await first.load(file, { onDownload });
  assert.deepEqual(await first.load(file, { onDownload }), FONT);
  assert.deepEqual(await loader({ fetch: site.fetch, caches }).load(file, { onDownload }), FONT);
  assert.equal(site.requests.length, 1);
  assert.deepEqual(downloads, [file], "only the download is announced");
  assert.equal(caches.opened[0], FONT_CACHE);
  assert.equal(FONT_CACHE, "vitally-fonts");
  const key = `${resolve(file.url)}?sha256=${file.sha256}`;
  assert.deepEqual([...caches.entries], [[key, ZIPPED]], "kept as downloaded, under its hash");
});

test("a damaged kept copy is downloaded again", async () => {
  const caches = fakeCaches();
  const site = fakeFetch();
  const key = `${resolve(entry().url)}?sha256=${entry().sha256}`;
  for (const damaged of [new Uint8Array(gzipSync("damaged")), ZIPPED.slice(0, 20)]) {
    caches.entries.set(key, damaged);
    site.requests.length = 0;
    assert.deepEqual(await loader({ fetch: site.fetch, caches }).load(entry()), FONT);
    assert.equal(site.requests.length, 1);
    assert.deepEqual([...caches.entries], [[key, ZIPPED]]);
  }
});

test("a new hash drops the old entry", async () => {
  const caches = fakeCaches();
  let font = FONT;
  const site = fakeFetch(() => new Response(font));
  const { load } = loader({ fetch: site.fetch, caches });
  await load(entry(font, "src/fonts/Other.ttf.gz"));
  await load(entry(font));
  font = new TextEncoder().encode("a newer fictional font");
  await load(entry(font));
  assert.deepEqual([...caches.entries.keys()].sort(), [
    `${resolve("src/fonts/Fiction.ttf.gz")}?sha256=${sha256(font)}`,
    `${resolve("src/fonts/Other.ttf.gz")}?sha256=${sha256(FONT)}`,
  ]);
});

test("two callers share one download", async () => {
  let answer;
  const site = fakeFetch(() => new Promise((done) => (answer = done)));
  const { load } = loader({ fetch: site.fetch });
  const announced = [];
  const first = load(entry(), { onDownload: () => announced.push("first") });
  const second = load(entry(), { onDownload: () => announced.push("second") });
  await tick();
  // One who joins once the request is out is told too.
  const third = load(entry(), { onDownload: () => announced.push("third") });
  assert.equal(site.requests.length, 1);
  assert.deepEqual(announced, ["first", "second", "third"]);
  answer(new Response(ZIPPED));
  assert.deepEqual(await Promise.all([first, second, third]), [FONT, FONT, FONT]);
});

test("a failed download can be tried again", async () => {
  let status = 500;
  const site = fakeFetch(() => new Response(ZIPPED, { status }));
  const { load } = loader({ fetch: site.fetch });
  const both = await Promise.allSettled([load(entry()), load(entry())]);
  assert.deepEqual(both.map((result) => result.status), ["rejected", "rejected"]);
  assert.equal(site.requests.length, 1);
  status = 200;
  assert.deepEqual(await load(entry()), FONT);
  assert.equal(site.requests.length, 2);
});

test("no data for 30 seconds fails; slow data doesn't", async () => {
  const stream = () => {
    const made = { cancelled: false };
    made.body = new ReadableStream({
      start: (controller) => (made.controller = controller),
      cancel: () => void (made.cancelled = true),
    });
    return made;
  };
  const start = (answer) => {
    const clock = fakeClock();
    const result = { clock };
    result.done = loader({ fetch: fakeFetch(answer).fetch, ...clock }).load(entry()).then(
      (bytes) => (result.bytes = bytes),
      (error) => (result.error = error),
    );
    return result;
  };

  // No answer at all.
  const silent = start(() => new Promise(() => {}));
  await tick();
  await silent.clock.advance(29_999);
  assert.equal(silent.error, undefined);
  await silent.clock.advance(1);
  assert.ok(silent.error instanceof Error && !silent.error.draftFont);

  // An answer, one chunk, then nothing: the reader is cancelled.
  const stalled = stream();
  const half = start(() => new Response(stalled.body));
  await tick();
  stalled.controller.enqueue(ZIPPED.slice(0, 10));
  await tick();
  await half.clock.advance(30_000);
  assert.ok(half.error instanceof Error && !half.error.draftFont);
  assert.equal(stalled.cancelled, true);

  // A chunk every 29 s for ten chunks.
  const moving = stream();
  const slow = start(() => new Response(moving.body));
  await tick();
  const size = Math.ceil(ZIPPED.length / 10);
  for (let i = 0; i < 10; i += 1) {
    await slow.clock.advance(29_000);
    moving.controller.enqueue(ZIPPED.slice(i * size, (i + 1) * size));
    await tick();
  }
  moving.controller.close();
  await slow.done;
  assert.equal(slow.error, undefined);
  assert.deepEqual(slow.bytes, FONT);
  assert.equal(slow.clock.timers.size, 0, "no timer is left running");
});

test("a cache that throws doesn't stop the font", async () => {
  const refuse = async () => {
    throw new Error("QuotaExceededError");
  };
  const full = fakeCaches();
  full.cache.put = refuse;
  for (const [name, caches] of [["no caches", undefined], ["open", { open: refuse }], ["put", full]]) {
    const site = fakeFetch();
    const { load } = loader({ fetch: site.fetch, caches });
    assert.deepEqual(await load(entry()), FONT, name);
    assert.deepEqual(await load(entry()), FONT, name);
    assert.equal(site.requests.length, 2, `${name}: the next one downloads again`);
  }
});

test("an onDownload that throws stops nobody's font", async () => {
  let answer;
  const site = fakeFetch(() => new Promise((done) => (answer = done)));
  const { load } = loader({ fetch: site.fetch });
  const told = [];
  const closedTab = (who) => () => {
    told.push(who);
    throw new Error("the tab is closed");
  };
  // Before the download starts, and after it has.
  const first = load(entry(), { onDownload: closedTab("first") });
  const second = load(entry(), { onDownload: () => told.push("second") });
  await tick();
  const third = load(entry(), { onDownload: closedTab("third") });
  assert.deepEqual(told, ["first", "second", "third"]);
  answer(new Response(ZIPPED));
  assert.deepEqual(await Promise.all([first, second, third]), [FONT, FONT, FONT]);
  assert.equal(site.requests.length, 1);
});

test("the meter speaks from 1 MB, with the sizes added up", () => {
  const { sc, latin } = FORM_FONTS;
  const said = [];
  const small = downloadMeter((mb) => said.push(mb));
  small(latin);
  assert.deepEqual(said, [], "a small font says nothing");
  const draft = downloadMeter((mb) => said.push(mb));
  draft(sc);
  draft(latin);
  assert.deepEqual(said, [6, 7]);
  const twice = downloadMeter((mb) => said.push(mb));
  twice(sc);
  twice(sc);
  twice(latin);
  assert.deepEqual(said.slice(2), [6, 7], "the same file counts once");
  const exact = downloadMeter((mb) => said.push(mb));
  exact({ url: "a", bytes: 999_999 });
  assert.equal(said.length, 4);
  exact({ url: "b", bytes: 1 });
  assert.equal(said.at(-1), 1, "1,000,000 bytes is enough");
});

// ---- loading ahead (design D10) -----------------------------------------

test("the preferred language, or else any Chinese answer, picks the font loaded ahead", () => {
  assert.equal(preloadForm({ language: "cantonese" }), "zh-t");
  assert.equal(preloadForm({ language: "cantonese", tp_first_name: "美" }), "zh-t");
  assert.equal(preloadForm({ language: "mandarin" }), "zh-s");
  assert.equal(preloadForm({ language: "english", tp_first_name: "美" }), "zh-s");
  assert.equal(preloadForm({ language: "english", household_members: [{ id: "m1", first_name: "明" }] }), "zh-s");
  assert.equal(preloadForm({ language: "english", tp_first_name: "Nguyễn" }), null);
  assert.equal(preloadForm({ tp_first_name: "Robin", has_household_members: null, count: 2 }), null);
  assert.equal(preloadForm({}), null);
  assert.equal(preloadForm(null), null);
  assert.equal(preloadForm(undefined), null);
});

function preloader({ saving = false } = {}) {
  const idle = [];
  const saveData = { on: saving };
  const preload = createPreloader({ idle: (fn) => idle.push(fn), saveData: () => saveData.on });
  const flush = () => Promise.all(idle.splice(0).map((fn) => fn()));
  return { preload, idle, flush, saveData };
}

test("each key's job runs once, when idle", async () => {
  const { preload, flush } = preloader();
  const ran = [];
  preload("case-1|intake", () => ran.push("first"));
  preload("case-1|intake", () => ran.push("again"));
  assert.deepEqual(ran, [], "not before the browser is idle");
  preload("case-1|review-1", () => ran.push("review"));
  await flush();
  assert.deepEqual(ran, ["first", "review"]);
  preload("case-1|intake", () => ran.push("later"));
  await flush();
  assert.deepEqual(ran, ["first", "review"]);
});

test("nothing is loaded ahead when the browser asks to save data", async () => {
  const { preload, flush, saveData } = preloader();
  const ran = [];
  // Read when the job would run, not when the preloader was made.
  saveData.on = true;
  preload("case-1|intake", () => ran.push("saved"));
  await flush();
  assert.deepEqual(ran, []);
});

test("a job that fails raises nothing", async () => {
  const { preload, flush } = preloader();
  preload("rejects", () => Promise.reject(new Error("offline")));
  preload("throws", () => {
    throw new Error("broken");
  });
  await flush();
});
