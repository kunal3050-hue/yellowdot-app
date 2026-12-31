/**
 * publicImageStore.js — images anyone holding the address may load
 * ─────────────────────────────────────────────────────────────────────
 * For pictures that are printed and shown outside a login, such as a school's
 * logo on an invoice. The address carries a random download token, the way
 * Firebase's own upload links do, so it works in an <img>, a PDF and a reel.
 * Anything about a child belongs in privateFileStore.js instead.
 */
const crypto = require("node:crypto");
const { bucket } = require("./privateFileStore");

/** Same ceiling as loadLogo() in registerPdfKit.js: a larger logo would not print. */
const MAX_BYTES = 1_500_000;

/** Read a "data:image/…;base64," string. Returns { buffer, type, ext }, or null if it is not a PNG or JPEG. */
function readDataUrl(value) {
  const body = /^data:image\/[a-z+.-]+;base64,([A-Za-z0-9+/=]+)$/.exec(value || "")?.[1];
  if (!body) return null;
  const buffer = Buffer.from(body, "base64");
  // Believe the bytes, not the label.
  if (buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return { buffer, type: "image/png", ext: "png" };
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return { buffer, type: "image/jpeg", ext: "jpg" };
  return null;
}

async function save(folder, { buffer, type, ext }) {
  const path  = `${folder}/${crypto.randomUUID()}.${ext}`;
  const token = crypto.randomUUID();
  const b = bucket();
  await b.file(path).save(buffer, {
    resumable: false, contentType: type,
    metadata: { cacheControl: "public, max-age=31536000", metadata: { firebaseStorageDownloadTokens: token } },
  });
  const local = process.env.FIREBASE_STORAGE_EMULATOR_HOST;
  const host  = local ? `http://${local}` : "https://firebasestorage.googleapis.com";
  return { path, url: `${host}/v0/b/${b.name}/o/${encodeURIComponent(path)}?alt=media&token=${token}` };
}

/** A file that is already gone counts as removed. */
const remove = path => bucket().file(path).delete({ ignoreNotFound: true });

module.exports = { MAX_BYTES, readDataUrl, save, remove };
