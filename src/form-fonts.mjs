import { t } from "./client-text.mjs";

// The fonts the PDFs embed, served from our own site. Each is committed
// gzip-compressed (openspec change self-host-form-fonts, design D1): `sha256`
// is that of the decompressed font, `bytes` the committed file's size, which is
// what gets downloaded.
const font = (name, sha256, bytes) => Object.freeze({ url: `src/fonts/${name}.ttf.gz`, sha256, bytes });

export const FORM_FONTS = Object.freeze({
  sc: font("NotoSansSC-Regular", "d45f67f0a7c0ca3f256950777ce6a61cc7ce5f9696d02900cbbaac25f8aa7d16", 6289343),
  tc: font("NotoSansTC-Regular", "add35d53f70727657b4509531677c4e3712b67df3d54661efdee5d3a0c16d954", 4252148),
  latin: font("NotoSans-Regular", "fe8c022f48d8dd29f17b744d16f9346f4357e16f7d4f7be58b000ae7c291b614", 300819),
  latinBold: font("NotoSans-Bold", "13a813c49624ae3ba3c5c6e72c5ebffc4b9e1e6ea32f421c04069b037c6ad431", 310962),
});

// The only code that fetches, decompresses, checks and keeps a form font
// (design D2 and D3). Everything it reaches outside the module is passed in, so
// no browser global is read at import time.

/** The Cache Storage cache the downloaded fonts are kept in. */
export const FONT_CACHE = "vitally-fonts";

async function decompressed(bytes) {
  // Only what starts as gzip: a host may send Content-Encoding and the browser
  // will have decompressed it already.
  if (bytes[0] !== 0x1f || bytes[1] !== 0x8b) return bytes;
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

/**
 * `load(file)` resolves to the decompressed bytes of a FORM_FONTS entry, from
 * the browser's store or the site, always checked against `file.sha256`.
 * `resolve` is siteUrl, `digest` gives the hex SHA-256, `caches` may be
 * undefined. `onDownload(file)` says this caller is waiting for a download.
 */
export function createFontLoader({ fetch, caches, digest, resolve, stallMs = 30_000, setTimer = setTimeout, clearTimer = clearTimeout }) {
  // The loads under way, by cache key: callers of one file share one.
  const loading = new Map();

  // Bytes that don't decompress are refused like bytes with the wrong hash.
  async function checked(bytes, file) {
    const font = await decompressed(bytes).catch(() => null);
    if (!font || (await digest(font)) !== file.sha256) {
      const error = new Error(t("draft.font_unchecked"));
      error.draftFont = true;
      throw error;
    }
    return font;
  }

  // The bytes as the site sends them. No data for `stallMs` fails; the whole
  // download may take as long as it needs.
  async function download(url) {
    const abort = new AbortController();
    let reader;
    let timer;
    let restart;
    const stalled = new Promise((_, reject) => {
      restart = () => {
        clearTimer(timer);
        timer = setTimer(() => {
          reject(new Error(`${url}: no data for ${stallMs / 1000} seconds`));
          reader?.cancel().catch(() => {});
          abort.abort();
        }, stallMs);
      };
    });
    const read = async () => {
      const response = await fetch(url, { signal: abort.signal });
      if (!response.ok) throw new Error(`${url}: ${response.status}`);
      reader = response.body.getReader();
      const chunks = [];
      for (;;) {
        restart();
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
      }
      return new Uint8Array(await new Blob(chunks).arrayBuffer());
    };
    restart();
    try {
      return await Promise.race([read(), stalled]);
    } finally {
      clearTimer(timer);
    }
  }

  // Cache Storage may be missing, refused or full: every use of it is allowed
  // to fail, and the font is then downloaded or just not kept.
  async function openCache() {
    try {
      return await caches?.open(FONT_CACHE);
    } catch {
      return undefined;
    }
  }

  async function kept(cache, key, file) {
    try {
      const response = await cache?.match(key);
      if (!response) return undefined;
      try {
        return await checked(new Uint8Array(await response.arrayBuffer()), file);
      } catch {
        await cache.delete(key);
      }
    } catch {
      // A store that can't be read is the same as an empty one.
    }
    return undefined;
  }

  async function keep(cache, url, key, bytes) {
    try {
      if (!cache) return;
      // The same file under another hash is an older version of the font.
      for (const request of await cache.keys())
        if (request.url.split("?")[0] === url) await cache.delete(request);
      await cache.put(key, new Response(bytes));
    } catch {
      // Not kept: the next draft downloads it again.
    }
  }

  async function obtain(file, url, key, job) {
    const cache = await openCache();
    const stored = await kept(cache, key, file);
    if (stored) return stored;
    job.downloading = true;
    for (const tell of job.waiting.splice(0)) tell();
    const bytes = await download(url);
    const font = await checked(bytes, file);
    await keep(cache, url, key, bytes);
    return font;
  }

  function load(file, { onDownload } = {}) {
    const url = resolve(file.url);
    const key = `${url}?sha256=${file.sha256}`;
    let job = loading.get(key);
    if (!job) {
      job = { downloading: false, waiting: [] };
      loading.set(key, job);
      job.font = obtain(file, url, key, job).finally(() => loading.delete(key));
    }
    if (onDownload) {
      const tell = () => {
        try {
          onDownload(file);
        } catch {
          // Saying so must never stop the font, for this caller or another.
        }
      };
      if (job.downloading) tell();
      else job.waiting.push(tell);
    }
    return job.font;
  }

  return { load };
}

/**
 * An `onDownload` for one PDF: adds up the sizes of the files being downloaded,
 * each once, and from 1 MB calls `say(mb)` with the total in whole MB.
 */
export function downloadMeter(say) {
  const counted = new Set();
  let total = 0;
  return (file) => {
    if (counted.has(file.url)) return;
    counted.add(file.url);
    total += file.bytes;
    if (total >= 1_000_000) say(Math.round(total / 1_000_000));
  };
}

// ---- loading ahead (design D10) -----------------------------------------

const hasChinese = (value) =>
  typeof value === "string"
    ? /\p{Script=Han}/u.test(value)
    : Boolean(value) && typeof value === "object" && Object.values(value).some(hasChinese);

/**
 * The Chinese draft this client's answers make likely, or null: the preferred
 * language, else any answer with a Chinese character (household members too).
 * The script is a guess; a wrong one costs one background download.
 */
export function preloadForm(answers) {
  if (answers?.language === "cantonese") return "zh-t";
  if (answers?.language === "mandarin") return "zh-s";
  return hasChinese(answers) ? "zh-s" : null;
}

/**
 * `preload(key, job)` considers each key once per page load: `job` runs when
 * the browser is `idle`, unless `saveData()` then says to save data. A
 * failure is silent: the press that needs the font downloads it again.
 */
export function createPreloader({ idle, saveData }) {
  const considered = new Set();
  return (key, job) => {
    if (considered.has(key)) return;
    considered.add(key);
    idle(async () => {
      try {
        if (!saveData()) await job();
      } catch {
        // Nobody asked for this download, so nothing is said.
      }
    });
  };
}
