// Site files (config, forms, logo) are resolved against the site root, the
// folder above src/, so they load from /app/ and from a sub-path alike.
// An absolute URL, such as a CDN font, passes through unchanged.
const SITE_ROOT = new URL("../", import.meta.url);

export function siteUrl(path) {
  return new URL(path, SITE_ROOT).href;
}
