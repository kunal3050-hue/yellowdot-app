/**
 * staffDeviceService.js — staff phones, for alerts that should not wait
 * ─────────────────────────────────────────────────────────────────────
 * The staff bell (staffNotificationService.js) is only seen while the app is
 * open. An urgent alert (a dose falling due, a pickup refused) also goes to the
 * person's devices as an FCM push, the way parents get theirs.
 *
 * Storage: staffDevices/{userId}
 *   tokens: [fcmToken, ...]   newest last, at most MAX_DEVICES
 *   updatedAt
 * userId is always the ORIGINAL login (accountId), never a Google mirror, so a
 * person gets the same pushes however they signed in on that phone.
 * firestore.rules has no rule for it, so browsers are refused: API only.
 *
 * A token belongs to one browser on one device, and a shared tablet changes
 * hands: saving a token takes it away from whoever had it before, and signing
 * out removes it, so the next person never sees the last one's alerts.
 */

const { db } = require("../firebaseAdmin");
const { FieldValue } = require("firebase-admin/firestore");
const { getMessaging } = require("firebase-admin/messaging");
const { webPushMessage, newPushId, isDeadToken, DEAD_TOKEN: DEAD } = require("./pushMessage");

const MAX_DEVICES = 5;
const MAX_TOKEN_LENGTH = 4096;
const FCM_BATCH = 500;          // sendEachForMulticast takes at most 500 tokens

const devices = () => db.collection("staffDevices");

// Replaced by tests, which must never reach FCM.
let messaging = () => getMessaging();
function setMessagingForTests(fn) { messaging = fn || (() => getMessaging()); }

const isToken = t => typeof t === "string" && t.length > 0 && t.length <= MAX_TOKEN_LENGTH;

/** This device now belongs to `userId`, and to nobody else. */
async function storeToken({ userId, token }) {
  if (!userId || !isToken(token)) return false;

  const holders = await devices().where("tokens", "array-contains", token).get();
  await Promise.all(holders.docs
    .filter(d => d.id !== userId)
    .map(d => d.ref.update({ tokens: FieldValue.arrayRemove(token) })));

  const ref = devices().doc(userId);
  await db.runTransaction(async tx => {
    const snap = await tx.get(ref);
    const kept = (snap.exists ? snap.data().tokens || [] : []).filter(t => t !== token);
    tx.set(ref, {
      tokens: [...kept, token].slice(-MAX_DEVICES),
      updatedAt: new Date().toISOString(),
    });
  });
  return true;
}

/** True, forgetting the device, when FCM has already cancelled its token. */
async function dropIfExpired({ userId, token }) {
  if (!userId || !isToken(token)) return false;
  if (!(await isDeadToken(messaging(), token))) return false;
  console.warn(`[push] expired registration refused to=staff owner=${userId}`);
  await removeToken({ userId, token });
  return true;
}

async function removeToken({ userId, token }) {
  if (!userId || !isToken(token)) return false;
  const ref = devices().doc(userId);
  if (!(await ref.get()).exists) return false;
  await ref.update({ tokens: FieldValue.arrayRemove(token) });
  return true;
}

/**
 * Push one alert to every device of `userIds`. Resolves to the number of
 * devices FCM accepted. Tokens FCM calls dead are forgotten. Throws only on a
 * failure of FCM itself; the caller decides that this must not matter.
 */
async function push(userIds, { type, title, message, deepLink }) {
  const snaps = await Promise.all([...new Set(userIds)].map(id => devices().doc(id).get()));
  const targets = snaps.flatMap(s => (s.exists ? s.data().tokens || [] : []).map(token => ({ owner: s.id, token })));
  if (!targets.length) return 0;

  let delivered = 0;
  const pushId = newPushId();
  for (let i = 0; i < targets.length; i += FCM_BATCH) {
    const batch = targets.slice(i, i + FCM_BATCH);
    const res = await messaging().sendEachForMulticast({
      tokens: batch.map(t => t.token),
      // Data-only: the service worker shows it once and opens data.deepLink.
      ...webPushMessage({ type, title, message, deepLink, pushId }),
    });
    delivered += res.successCount;
    const errors = [...new Set(res.responses.map(r => r.error?.code).filter(Boolean))];
    console.log(`[push] sent id=${pushId} to=staff type=${type || "-"} devices=${batch.length} accepted=${res.successCount}` +
      (errors.length ? ` errors=${errors.join(",")}` : ""));

    const dead = batch.filter((_, j) => DEAD.has(res.responses[j]?.error?.code));
    await Promise.all(dead.map(({ owner, token }) =>
      devices().doc(owner).update({ tokens: FieldValue.arrayRemove(token) })));
    if (dead.length) {
      console.warn(`[push] dropped id=${pushId} to=staff devices=${dead.length} owners=${[...new Set(dead.map(d => d.owner))].join(",")}`);
    }
  }
  return delivered;
}

module.exports = { storeToken, removeToken, dropIfExpired, push, setMessagingForTests, MAX_DEVICES };
