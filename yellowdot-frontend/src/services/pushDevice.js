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
 */

import { getToken, deleteToken, onMessage } from "firebase/messaging";
import { getInstallations, deleteInstallations } from "firebase/installations";
import app, { getMessagingInstance } from "../firebase/firebase";

const VAPID_KEY = import.meta.env.VITE_FCM_VAPID_KEY;

/** Resolves to { token, messaging }, or null when this browser cannot get pushes. */
export async function obtainPushToken() {
  try {
    // 1. Feature detection
    if (typeof window === "undefined" || !("Notification" in window)) {
      console.warn("[pushDevice] Notification API not available in this environment.");
      return null;
    }
    if (!("serviceWorker" in navigator)) {
      console.warn("[pushDevice] Service Worker not supported in this browser.");
      return null;
    }

    // 2. VAPID key
    if (!VAPID_KEY || VAPID_KEY === "YOUR_VAPID_KEY_FROM_FIREBASE_CONSOLE") {
      console.error("[FCM] ERROR — VAPID key missing or unset. Set VITE_FCM_VAPID_KEY in .env and restart Vite.");
      return null;
    }

    // 3. Permission. Calling requestPermission() when already granted/denied is a no-op.
    const permission = await Notification.requestPermission();
    console.info("[pushDevice] Notification permission:", permission);
    if (permission !== "granted") return null;

    // 4. Firebase Messaging instance (null on unsupported browsers)
    const messaging = await getMessagingInstance();
    if (!messaging) {
      console.warn("[pushDevice] Firebase Messaging not supported (isSupported() returned false).");
      return null;
    }

    // 5. The active service worker. VitePWA uses firebase-messaging-sw.js as the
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

    // 6. The token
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
