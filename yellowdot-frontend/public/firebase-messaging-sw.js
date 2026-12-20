/**
 * firebase-messaging-sw.js — Combined Workbox + FCM Service Worker
 * ─────────────────────────────────────────────────────────────────
 * This single file handles BOTH:
 *   1. Workbox precaching (VitePWA injects self.__WB_MANIFEST at build time)
 *   2. Firebase Cloud Messaging background push notifications
 *
 * Why combined: Vite PWA's generated Workbox SW (/sw.js) and the Firebase
 * messaging SW (/firebase-messaging-sw.js) cannot both control scope "/" —
 * the first to skipWaiting wins and the other remains in "waiting" state,
 * causing getToken() to fail. Using one file eliminates the conflict.
 */

// ── 1. Lifecycle and caching ───────────────────────────────────────
// Take over immediately, without Workbox. workbox.core.skipWaiting() needs the
// CDN import below to have succeeded; these two listeners are plain service
// worker API and cannot fail. The distinction matters: if a new worker installs
// but does not claim the page, the worker already on the device keeps serving
// its cached shell and the deploy stays invisible. Claiming the page is the one
// thing that has to work even when everything else here does not.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

importScripts("https://storage.googleapis.com/workbox-cdn/releases/7.0.0/workbox-sw.js");

// ── Caching, which must never be able to kill this worker ─────────
// Everything Workbox does here is wrapped. A service worker is all-or-nothing:
// an exception at the top level fails `install`, the registration is rejected,
// and *every* feature in this file dies with it — including the FCM handlers
// four screens rely on. Worse, a worker already installed on a phone stays
// active and keeps serving its own cached copy of index.html, so the device is
// pinned to that build and no later deploy can ever replace it. That is not a
// hypothetical: it is what shipped, and what made a deployed change invisible
// on a real phone. Caching is a nicety; push and a reachable deploy are not.
try {
  // VitePWA replaces self.__WB_MANIFEST with the actual precache manifest at build time.
  workbox.precaching.precacheAndRoute(self.__WB_MANIFEST || []);
  workbox.precaching.cleanupOutdatedCaches();

  // ── SPA navigation: network first, cache only as a fallback ──────
  // Firebase Hosting rewrites every route to /index.html and serves it
  // `no-cache`, so one request resolves any route and the network is always
  // the source of truth. Asking for /index.html explicitly rather than the
  // navigated URL keeps one entry in the cache instead of one per route.
  //
  // This used to be createHandlerBoundToURL("/index.html"), which reads the
  // precache cache-first. That has two failure modes this does not: it throws
  // outright when index.html is missing from the manifest, and when it works
  // it serves whatever shell was precached, so a deploy stays invisible until
  // the worker itself happens to update. The shell is ~2 KB over the wire;
  // fetching it is not a cost worth a stale app for.
  const shell = new workbox.strategies.NetworkFirst({
    cacheName: "app-shell-v1",
    networkTimeoutSeconds: 4,
    plugins: [new workbox.cacheableResponse.CacheableResponsePlugin({ statuses: [200] })],
  });

  workbox.routing.registerRoute(
    new workbox.routing.NavigationRoute(
      ({ event }) => shell.handle({ event, request: new Request("/index.html") }),
      { denylist: [/^\/__/, /\/api\//] }
    )
  );
} catch (err) {
  // Left uncaught this would take push notifications down too.
  console.error("[firebase-messaging-sw] caching disabled:", err);
}

// Runtime: Firestore — network-first, 8s timeout
workbox.routing.registerRoute(
  /^https:\/\/firestore\.googleapis\.com\/.*/i,
  new workbox.strategies.NetworkFirst({
    cacheName: "firestore-cache-v2",
    networkTimeoutSeconds: 8,
    plugins: [new workbox.cacheableResponse.CacheableResponsePlugin({ statuses: [0, 200] })],
  })
);

// Runtime: Google Fonts — stale-while-revalidate
workbox.routing.registerRoute(
  /^https:\/\/fonts\.(googleapis|gstatic)\.com\/.*/i,
  new workbox.strategies.StaleWhileRevalidate({
    cacheName: "google-fonts-cache-v2",
    plugins: [new workbox.cacheableResponse.CacheableResponsePlugin({ statuses: [0, 200] })],
  })
);

// ── 2. Delivery receipts ──────────────────────────────────────────
// FCM only says it accepted a push. Each push carries data.pushId, and this
// worker posts a receipt for it to the backend (routes/pushReceiptRoutes.js,
// one log line each, nothing stored): reached the worker, shown, or failed.
// Registered before the Firebase scripts load, so a receipt still goes out if
// they fail. text/plain + no-cors is a simple request: no CORS preflight.
const RECEIPT_URL =
  (self.location.hostname.startsWith("app.")
    ? `https://api.${self.location.hostname.slice(4)}`   // app.kueboxs.com → api.kueboxs.com
    : self.location.origin) + "/api/push-receipt";

function sendReceipt(receipt) {
  return fetch(RECEIPT_URL, {
    method: "POST", mode: "no-cors", keepalive: true,
    headers: { "content-type": "text/plain" },
    body: JSON.stringify(receipt),
  }).catch(() => { /* diagnostics must never break a push */ });
}

self.addEventListener("push", (event) => {
  let id = "", type = "";
  try { const d = event.data?.json()?.data || {}; id = d.pushId || ""; type = d.type || ""; } catch { /* not ours */ }
  // How many app windows are on screen: with one, the SDK gives the push to
  // the page (a page-* receipt follows) and this worker shows nothing.
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true })
      .then(list => sendReceipt({ id, type, stage: "sw-push", visible: list.filter(c => c.visibilityState === "visible").length }))
  );
});

// ── 3. Firebase Cloud Messaging ───────────────────────────────────
importScripts("https://www.gstatic.com/firebasejs/10.11.0/firebase-app-compat.js");
importScripts("https://www.gstatic.com/firebasejs/10.11.0/firebase-messaging-compat.js");

// FCM only needs apiKey/projectId/messagingSenderId/appId — authDomain is
// intentionally omitted here so this static SW file isn't tied to a specific
// public host. OAuth authDomain lives in src/firebase/firebase.js (env-driven).
firebase.initializeApp({
  apiKey:            "AIzaSyBwRMjTuDbOHMFdBtVV55kYoOcL-1L7tKM",
  projectId:         "yellowdot-app",
  storageBucket:     "yellowdot-app.firebasestorage.app",
  messagingSenderId: "230256365087",
  appId:             "1:230256365087:web:125297908a30fb5e28cf2a",
});

const messaging = firebase.messaging();

// Background message handler — app is closed or in background
//
// The backend sends data-only messages (yellowdot-backend/services/pushMessage.js):
// title and body are in payload.data, and this is the only place they are shown.
// A message that still carries a `notification` block (the Firebase console, an
// old server) has ALREADY been shown by the SDK before this runs, so showing it
// here as well would put two notifications on the phone.
messaging.onBackgroundMessage(function (payload) {
  console.log("[firebase-messaging-sw] Background message:", payload);
  if (payload.notification) return;

  const data     = payload.data || {};
  const title    = data.title    || "KUE BOXS Care";
  const body     = data.body     || "";
  const deepLink = data.deepLink || "/parent-notifications";

  return self.registration.showNotification(title, {
    body,
    icon:     "/icons/pwa-192x192.png",
    badge:    "/icons/pwa-192x192.png",
    tag:      data.type || "yd-notification",
    renotify: true,   // a newer alert of the same kind replaces the old one, and still buzzes
    data:     { ...data, deepLink },
    vibrate:  [200, 100, 200],
  }).then(
    () => sendReceipt({ id: data.pushId, type: data.type, stage: "sw-shown" }),
    (err) => sendReceipt({ id: data.pushId, type: data.type, stage: "sw-failed", error: String(err && err.message || err) }),
  );
});

// Notification click → deep-link into the app
self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  const deepLink = event.notification.data?.deepLink || "/parent-notifications";

  event.waitUntil(
    clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then(function (clientList) {
        for (const client of clientList) {
          if (client.url.includes(self.location.origin) && "focus" in client) {
            client.focus();
            return client.navigate(deepLink);
          }
        }
        if (clients.openWindow) return clients.openWindow(deepLink);
      })
  );
});
