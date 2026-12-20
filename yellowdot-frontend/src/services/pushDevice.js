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
 *   • VITE_FCM_VAPID_KEY must be set in .env (Firebase Console → Project
 *     Settings → Cloud Messaging → Web Push certificates)
 *   • public/firebase-messaging-sw.js shows the push when the app is closed and
 *     opens its data.deepLink when tapped.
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

const VAPID_KEY = import.meta.env.VITE_FCM_VAPID_KEY;

const hasVapidKey = () => !!VAPID_KEY && VAPID_KEY !== "YOUR_VAPID_KEY_FROM_FIREBASE_CONSOLE";

/**
 * Where this browser stands, without asking anything:
 *   "unsupported"  no pushes here (no Notification API, which is also iPhone
 *                  Safari outside the installed app, no service worker, or no
 *                  VAPID key in this build)
 *   "default"      never asked: offer the tap-to-enable prompt
 *   "granted" | "denied"
 */
export function pushPermission() {
  if (typeof window === "undefined" || !("Notification" in window)) return "unsupported";
  if (!("serviceWorker" in navigator) || !hasVapidKey()) return "unsupported";
  return Notification.permission;
}

/**
 * Resolves to { token, messaging }, or null when this browser cannot get pushes.
 * With prompt: true it may ask for permission, so call it straight from a tap:
 * nothing is awaited before the question, or Safari would no longer count it
 * as coming from the tap.
 */
export async function obtainPushToken({ prompt = false } = {}) {
  try {
    // 1. Feature detection and VAPID key
    const state = pushPermission();
    if (state === "unsupported") {
      if (hasVapidKey()) console.warn("[pushDevice] Push not available in this browser.");
      else console.error("[FCM] ERROR — VAPID key missing or unset. Set VITE_FCM_VAPID_KEY in .env and restart Vite.");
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

    // 5. The token
    let token;
    try {
      token = await getToken(messaging, { vapidKey: VAPID_KEY, serviceWorkerRegistration: swRegistration });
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
      try { await deleteToken(messaging); } catch (e) { console.warn("[FCM] deleteToken cleanup:", e?.message); }
      try { await deleteInstallations(getInstallations(app)); } catch (e) { console.warn("[FCM] deleteInstallations cleanup:", e?.message); }
      try {
        token = await getToken(messaging, { vapidKey: VAPID_KEY, serviceWorkerRegistration: swRegistration });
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

/** Calls `handler(payload)` for pushes that arrive while the app is in front. */
export function onForegroundPush(messaging, handler) {
  return onMessage(messaging, (payload) => {
    console.info("[pushDevice] Foreground message received:", payload);
    handler?.(payload);
  });
}
