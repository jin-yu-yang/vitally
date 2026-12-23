// The site guard's decisions (design D11), kept apart from the browser fixture
// so a unit test can reach them without Playwright, a server or a database.

/**
 * Records `{ url, status }` in `sink` when the response is a 4xx or 5xx from
 * `appOrigin` and its URL is not in `expected`. Anything else, including a
 * URL that does not parse, is ignored. Returns whether it recorded.
 */
export function recordSiteResponse(response, { appOrigin, expected, sink }) {
  const url = response.url();
  const status = response.status();
  if (status < 400 || expected.has(url)) return false;
  let origin = null;
  try {
    origin = new URL(url).origin;
  } catch {
    return false;
  }
  if (origin !== appOrigin) return false;
  sink.push({ url, status });
  return true;
}

const FONT_FILE = /\.(?:ttf|otf|ttc|woff2?)(?:\.gz)?$/i;

/**
 * Records `{ url, status }` in `sink` when a page asks another site for a font
 * (openspec change self-host-form-fonts: every font is the site's own). A
 * `blob:` or `data:` font is made in the page, so it is ignored. Returns
 * whether it recorded.
 */
export function recordStrayFont(request, { appOrigin, sink }) {
  const url = request.url();
  if (!/^https?:/i.test(url)) return false;
  const { origin, pathname } = new URL(url);
  if (origin === appOrigin || !(request.resourceType() === "font" || FONT_FILE.test(pathname))) return false;
  sink.push({ url, status: "a font from another site:" });
  return true;
}
