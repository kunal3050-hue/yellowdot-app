/**
 * usePushNotifications.js — FCM push notification registration hook
 * ──────────────────────────────────────────────────────────────────
 * Call once from ParentLayout when a parent session starts.
 *
 * Gets this browser's push token (services/pushDevice.js: permission prompt,
 * service worker, getToken), stores it on the parent's Firestore doc through
 * the backend so the server can push to this device, and passes pushes that
 * arrive while the app is open to an optional callback.
 *
 * The hook is safe to call in environments where messaging isn't supported —
 * it exits early and never throws.
 */

import { useEffect, useRef } from "react";
import { obtainPushToken, onForegroundPush } from "../../../services/pushDevice";
import { registerFcmToken } from "../services/notificationService";

export default function usePushNotifications({ onForegroundMessage } = {}) {
  const initialized = useRef(false);

  useEffect(() => {
    // Run once per mount — re-registration on every render is wasteful
    if (initialized.current) return;
    initialized.current = true;

    (async () => {
      const device = await obtainPushToken();
      if (!device) return;
      try {
        await registerFcmToken(device.token);
        console.info("[usePushNotifications] FCM token registered. ✅");
        onForegroundPush(device.messaging, onForegroundMessage);
      } catch (e) {
        console.warn("[usePushNotifications] Setup error:", e?.message, e);
      }
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
}
