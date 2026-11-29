// The site-response guard's one decision (design D11), kept apart from the
// browser fixture so a unit test can reach it without Playwright, a server or
// a database.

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
