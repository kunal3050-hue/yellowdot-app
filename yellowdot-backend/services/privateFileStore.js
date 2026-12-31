/**
 * privateFileStore.js — files only this API can read
 * ─────────────────────────────────────────────────────────────────────
 * Same bucket as the app's photos, but under paths storage.rules refuses to
 * every browser and without a download token, so no link to a file exists.
 * The only way in is through a route that has checked who is asking.
 */
const { getStorage } = require("firebase-admin/storage");
const { isEmulator, emulatorStatus } = require("../platform/devEnv/emulatorGuard");

function bucket() {
  if (isEmulator()) {
    // Without this the SDK would look for a real bucket from a local session.
    if (!process.env.FIREBASE_STORAGE_EMULATOR_HOST) {
      throw new Error("FIREBASE_STORAGE_EMULATOR_HOST is not set; refusing to reach real storage from a local session.");
    }
    return getStorage().bucket(`${emulatorStatus().projectId}.appspot.com`);
  }
  return getStorage().bucket(process.env.FIREBASE_STORAGE_BUCKET || "yellowdot-app.firebasestorage.app");
}

async function save(path, buffer, contentType) {
  await bucket().file(path).save(buffer, {
    resumable: false, contentType, metadata: { cacheControl: "private, no-store" },
  });
}

async function read(path) {
  const [buffer] = await bucket().file(path).download();
  return buffer;
}

/** A file that is already gone counts as removed. */
async function remove(path) {
  await bucket().file(path).delete({ ignoreNotFound: true });
}

module.exports = { bucket, save, read, remove };
