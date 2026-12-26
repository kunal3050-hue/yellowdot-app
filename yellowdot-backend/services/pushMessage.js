/**
 * pushMessage.js — the one shape of every web push this backend sends
 * ─────────────────────────────────────────────────────────────────────
 * Parents (notificationService.js) and staff (staffDeviceService.js) both
 * push to the web app, and its service worker (public/firebase-messaging-sw.js)
 * is the only thing that shows the notification.
 *
 * ── Why data-only ─────────────────────────────────────────────────────
 * A message with a `notification` block is shown by the Firebase SDK inside
 * the service worker on its own, and THEN handed to onBackgroundMessage, which
 * shows it again: two notifications per push, and the SDK's copy goes nowhere
 * when tapped because it has no link. Keeping title and body in `data` leaves
 * exactly one notification, the worker's, which opens data.deepLink.
 *
 * Every value in `data` must be a string (FCM rejects anything else).
 */

const crypto = require("crypto");

/** A short random id that follows one push from sender to device receipts. */
const newPushId = () => crypto.randomBytes(6).toString("hex");

function webPushMessage({ type, title, message, deepLink, pushId = newPushId() }) {
  return {
    data: {
      // The device posts it back with each receipt (routes/pushReceiptRoutes.js),
      // and the sender logs it, so the two can be matched in `docker logs`.
      pushId,
      type:      type || "",
      title:     title || "",
      body:      message || "",
      deepLink:  deepLink || "",
      createdAt: new Date().toISOString(),
    },
    // A data-only push is "normal" urgency by default, which a phone may hold
    // back while it saves battery. Every push here is something to see now.
    webpush: { headers: { Urgency: "high" } },
  };
}

// FCM's answer for a token that will never work again.
const DEAD_TOKEN = new Set([
  "messaging/registration-token-not-registered",
  "messaging/invalid-registration-token",
]);

/**
 * Whether FCM has already cancelled this token. A dry run: FCM checks the token
 * and delivers nothing. Browsers need telling, because the Firebase SDK keeps
 * its token for a week and hands it back without asking FCM, so a phone whose
 * token was cancelled registers the same dead one every time the app opens.
 * Any other failure is no verdict on the token, so it counts as alive.
 */
async function isDeadToken(messaging, token) {
  try {
    await messaging.send({ token, ...webPushMessage({ type: "check" }) }, true);
    return false;
  } catch (e) {
    return DEAD_TOKEN.has(e.code);
  }
}

module.exports = { webPushMessage, newPushId, isDeadToken, DEAD_TOKEN };
