/**
 * directImageUrl — turn a share link into something an <img> can actually load
 * ─────────────────────────────────────────────────────────────────────────────
 * People paste the link they have, and the link they have is the one the
 * "Share" button gave them. For Google Drive that is
 *
 *   https://drive.google.com/file/d/<id>/view?usp=sharing
 *
 * which serves `text/html` — a viewer page, not an image. An <img> pointing at
 * it renders nothing, everywhere, silently. That is exactly how a school's
 * logo came to be missing from every printed receipt while the setting looked
 * correctly filled in.
 *
 * Verified against a real shared file: the /view link returns
 * `text/html`, while `lh3.googleusercontent.com/d/<id>` returns `image/png`.
 *
 * This is deliberately small. It normalises the two services people actually
 * paste from and leaves everything else alone — a URL this does not recognise
 * is returned unchanged, so a proper CDN link is never mangled.
 *
 * Twinned with yellowdot-backend/utils/directImageUrl.js. Two copies
 * rather than a shared package, because the tiers do not share one; they must
 * agree, so change both.
 */

/** Google Drive file id, from any of the shapes Drive hands out. */
function driveId(url) {
  return (
    url.match(/\/file\/d\/([A-Za-z0-9_-]{10,})/)?.[1] ||
    url.match(/[?&]id=([A-Za-z0-9_-]{10,})/)?.[1] ||
    url.match(/\/d\/([A-Za-z0-9_-]{10,})/)?.[1] ||
    ""
  );
}

/**
 * @param   {string} url  whatever is stored in settings
 * @returns {string}      a URL an <img> can load, or the input unchanged
 */
function directImageUrl(url) {
  const raw = (url || "").trim();
  if (!raw) return "";

  let host;
  try {
    host = new URL(raw).hostname.toLowerCase();
  } catch {
    // Not a URL at all — a storage path, say. Hand it back untouched rather
    // than guessing at it.
    return raw;
  }

  if (host === "drive.google.com" || host === "docs.google.com") {
    const id = driveId(raw);
    // lh3 serves the bytes with image headers and permissive CORS, which
    // matters because this is rendered and printed from the browser.
    return id ? `https://lh3.googleusercontent.com/d/${id}` : raw;
  }

  if (host === "www.dropbox.com" || host === "dropbox.com") {
    return raw.replace(/([?&])dl=0\b/, "$1raw=1");
  }

  return raw;
}

export { directImageUrl };
export default directImageUrl;
