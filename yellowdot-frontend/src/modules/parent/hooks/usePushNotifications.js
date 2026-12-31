/**
 * usePushNotifications.js — FCM push notification registration hook
 * ──────────────────────────────────────────────────────────────────
 * Call once from ParentLayout when a parent session starts.
 *
 * Gets this browser's push token (services/pushDevice.js: service worker,
 * getToken), stores it on the parent's Firestore doc through the backend so
 * the server can push to this device, and passes pushes that arrive while the
 * app is open to an optional callback.
 *
 * Permission is never asked on load: with it already granted the device is
 * registered silently, and `enable` (for the "Turn on alerts" card's tap) asks.
 *
 * The hook is safe to call in environments where messaging isn't supported —
 * it exits early and never throws.
 */

import { useCallback, useEffect, useRef } from "react";
import { obtainPushToken, onForegroundPush, saveDevice } from "../../../services/pushDevice";
import { registerFcmToken } from "../services/notificationService";
import { rememberParentPushToken } from "../../../services/authService";

// One foreground listener per page: the layout that calls this hook can mount
// more than once, and every listener left behind would show the push again.
let stopListening = null;

export default function usePushNotifications({ onForegroundMessage } = {}) {
  const initialized = useRef(false);
  const handler = useRef(onForegroundMessage);
  useEffect(() => { handler.current = onForegroundMessage; }, [onForegroundMessage]);

  const register = useCallback(async ({ prompt = false } = {}) => {
    const found = await obtainPushToken({ prompt });
    if (!found) return false;
    try {
      const device = await saveDevice(found, registerFcmToken);
      if (!device) return false;
      rememberParentPushToken(device.token);
      console.info("[usePushNotifications] FCM token registered. ✅");
      stopListening?.();
      stopListening = onForegroundPush(device.messaging, p => handler.current?.(p));
      return true;
    } catch (e) {
      console.warn("[usePushNotifications] Setup error:", e?.message, e);
      return false;
    }
  }, []);

  useEffect(() => {
    // Run once per mount — re-registration on every render is wasteful
    if (initialized.current) return;
    initialized.current = true;
    register();   // silent: does nothing until permission is granted
  }, [register]);

  /** For a click handler: may ask for permission. */
  const enable = useCallback(() => register({ prompt: true }), [register]);
  return { enable };
}
