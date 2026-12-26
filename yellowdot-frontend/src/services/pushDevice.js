/**
 * pushDevice.js — this browser's FCM push token, for parents and staff alike
 * ──────────────────────────────────────────────────────────────────────────
 * obtainPushToken() does everything up to having a token: feature detection,
 * the permission prompt, the service worker, getToken() and its one retry.
 * What to do with the token (which backend route stores it) is the caller's:
 *   parents → modules/parent/hooks/usePushNotifications.js
 *   staff   → components/staffNotifications/StaffPushRegistrar.jsx
 *
 * Requirements:
 *   • public/firebase-messaging-sw.js shows the push when the app is closed and
 *     opens its data.deepLink when tapped.
 *
 * ── Which push key (VAPID) ─────────────────────────────────────────────
 * getToken() is given no vapidKey, so Firebase uses its own built-in key. The
 * key this app used to pass (VITE_FCM_VAPID_KEY) is not a Web Push certificate
 * of the yellowdot-app project: fcmregistrations.googleapis.com answered every
 * registration made with it with 401 UNAUTHENTICATED, so no parent or staff
 * device was ever registered. The same request with the built-in key succeeds.
 * To use a project key again, generate one under Firebase Console → Project
 * Settings → Cloud Messaging → Web Push certificates, pass it to getToken(),
 * and change PUSH_KEY below with it.
 *
 * A browser keeps one push subscription per service worker, tied to the key it
 * was made with, and the SDK reuses whatever subscription it finds. Every
 * device that tried the old key still holds one, which FCM can never deliver
 * to, so a subscription made with any other key is dropped before getToken().
 *
 * Never throws: on any failure it logs and resolves to null.
 *
 * ── Asking only from a tap ─────────────────────────────────────────────
 * Safari on iPhone and iPad shows the permission question only when it is
 * asked from a tap, and Chrome quiets (and in time auto-blocks) sites that ask
 * on page load. So nothing here ever asks on its own: obtainPushToken() goes
 * ahead silently once permission is granted, and only asks when called with
 * { prompt: true } from a click handler (components/PushAlertsPrompt.jsx).
 */

import { getToken, deleteToken, onMessage } from "firebase/messaging";
import { getInstallations, deleteInstallations } from "firebase/installations";
import app, { getMessagingInstance } from "../firebase/firebase";

// Firebase's built-in Web Push key: what getToken() uses when given no vapidKey.
const PUSH_KEY = "BDOU99-h67HcA6JeFXHbSNMu7e2yNNu3RzoMj8TM4W88jITfq7ZmPvIM1Iv-4_l2LxQcYwhqby2xGpWwzjfAnG4";

const base64Url = (buf) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** Drops this worker's push subscription if it was made with a key other than PUSH_KEY. */
async function dropForeignSubscription(swRegistration) {
  const sub = await swRegistration.pushManager?.getSubscription();
  const key = sub?.options?.applicationServerKey;
  // No subscription, or a browser that does not say which key: leave it, so a
  // working device is never re-subscribed (and given a new token) on every load.
  if (!key || base64Url(key) === PUSH_KEY) return;
  console.info("[pushDevice] Dropping a push subscription made with another key.");
  await sub.unsubscribe();
}

/**
 * Where this browser stands, without asking anything:
 *   "unsupported"  no pushes here (no Notification API, which is also iPhone
 *                  Safari outside the installed app, or no service worker)
 *   "default"      never asked: offer the tap-to-enable prompt
 *   "granted" | "denied"
 */
export function pushPermission() {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  if (!("serviceWorker" in navigator)) return "unsupported";
  return Notification.permission;
}

/**
 * Makes the next getToken() start from nothing: no push subscription, no cached
 * token, a new Firebase installation. Each step is best-effort. The subscription
 * is dropped first and on its own, because deleteToken() gives up before that
 * step when FCM no longer knows the token.
 */
async function forgetRegistration(messaging, swRegistration) {
  try { await (await swRegistration.pushManager.getSubscription())?.unsubscribe(); } catch (e) { console.warn("[FCM] unsubscribe cleanup:", e?.message); }
  try { await deleteToken(messaging); } catch (e) { console.warn("[FCM] deleteToken cleanup:", e?.message); }
  try { await deleteInstallations(getInstallations(app)); } catch (e) { console.warn("[FCM] deleteInstallations cleanup:", e?.message); }
}

/**
 * Stores a device from obtainPushToken() with the backend: `save(token)` posts
 * it and resolves to the reply. FCM can cancel a token while the SDK still has
 * it cached, and the SDK then returns that dead token for up to a week. The
 * backend checks, and answers { expired: true }; the device is then registered
 * from scratch and saved once more. Resolves to the device stored, or null.
 */
export async function saveDevice(device, save) {
  if (!(await save(device.token))?.expired) return device;
  console.warn("[pushDevice] This device's registration had expired; making a new one.");
  const swRegistration = await navigator.serviceWorker.ready;
  await forgetRegistration(device.messaging, swRegistration);
  const token = await getToken(device.messaging, { serviceWorkerRegistration: swRegistration });
  if (!token || (await save(token))?.expired) return null;
  return { ...device, token };
}

/**
 * Resolves to { token, messaging }, or null when this browser cannot get pushes.
 * With prompt: true it may ask for permission, so call it straight from a tap:
 * nothing is awaited before the question, or Safari would no longer count it
 * as coming from the tap.
 */
export async function obtainPushToken({ prompt = false } = {}) {
  try {
    // 1. Feature detection
    const state = pushPermission();
    if (state === "unsupported") {
      console.warn("[pushDevice] Push not available in this browser.");
      return null;
    }

    // 2. Permission: asked only from a tap, never on load.
    if (state === "denied") return null;
    if (state === "default") {
      if (!prompt) return null;
      const permission = await Notification.requestPermission();
      console.info("[pushDevice] Notification permission:", permission);
      if (permission !== "granted") return null;
    }

    // 3. Firebase Messaging instance (null on unsupported browsers)
    const messaging = await getMessagingInstance();
    if (!messaging) {
      console.warn("[pushDevice] Firebase Messaging not supported (isSupported() returned false).");
      return null;
    }

    // 4. The active service worker. VitePWA uses firebase-messaging-sw.js as the
    //    single combined SW (Workbox precaching + FCM), so getToken() subscribes
    //    through it with no scope conflict.
    let swRegistration;
    try {
      swRegistration = await navigator.serviceWorker.ready;
      console.log("[FCM] Service Worker registration —", swRegistration.active?.scriptURL, "scope:", swRegistration.scope);
    } catch (swErr) {
      console.error("[FCM] ERROR — Service Worker not ready. code:", swErr?.code, "message:", swErr?.message);
      return null;
    }

    // 5. The token, through a subscription made with the right key
    try { await dropForeignSubscription(swRegistration); }
    catch (e) { console.warn("[pushDevice] Could not check the push subscription:", e?.message); }
    let token;
    try {
      token = await getToken(messaging, { serviceWorkerRegistration: swRegistration });
    } catch (tokenErr) {
      // Stale Firebase Installation auth tokens cached in IndexedDB can cause
      // fcmregistrations.googleapis.com to return 401 UNAUTHENTICATED. Delete the
      // cached FID + FCM token so the SDK fetches fresh credentials, then retry
      // getToken() exactly once.
      const isStaleAuth =
        tokenErr?.code === "messaging/token-subscribe-failed" ||
        /401|UNAUTHENTICATED|missing required authentication/i.test(tokenErr?.message || "");
      if (!isStaleAuth) {
        console.error("[FCM] ERROR — getToken() failed. Firebase error code:", tokenErr?.code, "name:", tokenErr?.name, "message:", tokenErr?.message);
        return null;
      }
      console.warn("[FCM] getToken() 401 — clearing stale Firebase Installation cache and retrying once.");
      await forgetRegistration(messaging, swRegistration);
      try {
        token = await getToken(messaging, { serviceWorkerRegistration: swRegistration });
        console.log("[FCM] Recovered after cache clear ✅");
      } catch (retryErr) {
        console.error("[FCM] ERROR — getToken() failed even after cache clear. Firebase error code:", retryErr?.code, "name:", retryErr?.name, "message:", retryErr?.message);
        return null;
      }
    }
    if (!token) {
      console.error("[FCM] ERROR — getToken() returned empty. Reload, check Site Settings → Notifications, and verify Cloud Messaging API is enabled in Firebase Console.");
      return null;
    }
    // Stash the full token on window so it can be copied from DevTools:
    //   copy(__yd_fcm_token)
    try { window.__yd_fcm_token = token; } catch { /* a locked-down window: the token is logged below anyway */ }
    console.log("[FCM] FCM token —", token);
    return { token, messaging };
  } catch (e) {
    // Never let push setup crash the app
    console.error("[FCM] ERROR — Uncaught. Firebase error code:", e?.code, "name:", e?.name, "message:", e?.message);
    return null;
  }
}

/**
 * Calls `handler(payload)` for pushes that arrive while the app is in front,
 * and shows the push as a phone notification anyway.
 *
 * While any window of the app is visible, the SDK hands a push to the page and
 * the service worker shows nothing, so a push that came in while someone had
 * the app open used to vanish (parents had no handler at all). Showing it
 * through the worker's registration gives the same notification as with the
 * app closed (lock screen, sound), and the worker's notificationclick opens
 * its deepLink. Keep the options in step with firebase-messaging-sw.js.
 */
export function onForegroundPush(messaging, handler) {
  return onMessage(messaging, (payload) => {
    console.info("[pushDevice] Foreground message received:", payload);
    const { pushId: id, type } = payload?.data || {};
    handler?.(payload);
    showPushNotification(payload).catch((e) => {
      console.warn("[pushDevice] Could not show the notification:", e?.message);
      sendReceipt({ id, type, stage: "page-failed", error: String(e?.message || e) });
    });
  });
}

// Failure receipt, as the service worker posts (see firebase-messaging-sw.js).
const RECEIPT_URL = `${import.meta.env.VITE_API_URL || ""}/api/push-receipt`;
function sendReceipt(receipt) {
  fetch(RECEIPT_URL, {
    method: "POST", mode: "no-cors", keepalive: true,
    headers: { "content-type": "text/plain" },
    body: JSON.stringify(receipt),
  }).catch(() => { /* diagnostics must never break a push */ });
}

async function showPushNotification(payload) {
  const data  = payload?.data || {};
  const title = data.title || payload?.notification?.title || "KUE BOXS Care";
  const body  = data.body  || payload?.notification?.body  || "";
  const deepLink = data.deepLink || "/";
  const registration = await navigator.serviceWorker.ready;
  await registration.showNotification(title, {
    body,
    icon:     "/icons/pwa-192x192.png",
    badge:    "/icons/pwa-192x192.png",
    tag:      data.type || "yd-notification",
    renotify: true,
    data:     { ...data, deepLink },
    vibrate:  [200, 100, 200],
  });
}
