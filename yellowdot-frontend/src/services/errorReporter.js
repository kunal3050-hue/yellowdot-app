/**
 * errorReporter.js — tells the server when a screen breaks on this device
 * ─────────────────────────────────────────────────────────────────────
 * Sent to POST /api/client-errors and listed at /platform/health. Never says
 * who was using the app: only the page's path, the error and the browser.
 *
 * Left out on purpose, because nothing in the app is broken:
 *   - the phone lost its connection, or a request was refused (the server
 *     already records its own failures)
 *   - a page file replaced by a newer release (reloadForNewRelease handles it)
 *   - noise from browser extensions and from scripts on other sites
 *
 * Live builds only. Uses fetch, not the axios client: it must work when the
 * rest of the app does not.
 */
import API_BASE_URL from "./api";

const MAX_REPORTS = 10;   // per page load: a broken loop must not flood the server
const NOISE = /ResizeObserver loop|^Script error\.?$|Network ?Error|network-request-failed|Failed to fetch$|Load failed$|NetworkError when|client is offline|AbortError|The operation was aborted|timeout of \d+ms|extension:\/\//i;
const OLD_FILE = /dynamically imported module|Importing a module script failed|Unable to preload CSS|error loading dynamically/i;
const RELOADED_KEY = "yd_release_reload";

const sent = new Set();

/** True when this page's files were replaced by a release while it was open. */
export const isOldFileError = err => OLD_FILE.test(String(err?.message || err || ""));

/** Loads the new release, at most once every five minutes. True if it is reloading. */
export function reloadForNewRelease() {
  try {
    if (Date.now() - Number(sessionStorage.getItem(RELOADED_KEY) || 0) < 5 * 60 * 1000) return false;
    sessionStorage.setItem(RELOADED_KEY, String(Date.now()));
  } catch { return false; }   // cannot remember it, so it could reload for ever
  window.location.reload();
  return true;
}

export function worthReporting(err) {
  if (!err || err.isAxiosError || err.name === "AbortError") return false;
  const text = `${err.message || err}`;
  return !!text.trim() && !NOISE.test(text) && !OLD_FILE.test(text) && !/extension:\/\//.test(err.stack || "");
}

export function reportError(err) {
  if (!import.meta.env.PROD || !worthReporting(err)) return;
  const message = String(err.message || err).slice(0, 500);
  if (sent.has(message) || sent.size >= MAX_REPORTS) return;
  sent.add(message);
  // text/plain needs no preflight; keepalive lets it finish if the page closes.
  fetch(`${API_BASE_URL}/api/client-errors`, {
    method: "POST", mode: "no-cors", keepalive: true, credentials: "omit",
    headers: { "content-type": "text/plain" },
    body: JSON.stringify({ message, stack: String(err.stack || "").slice(0, 3000), page: window.location.pathname }),
  }).catch(() => {});
}

export function installErrorReporter() {
  window.addEventListener("error", e => reportError(e.error || e.message));
  window.addEventListener("unhandledrejection", e => reportError(e.reason));
}
