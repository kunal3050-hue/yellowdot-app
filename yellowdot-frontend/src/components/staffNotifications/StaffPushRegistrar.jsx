/**
 * StaffPushRegistrar.jsx — lets urgent staff alerts reach this device
 *
 * Mounted once at the app root; renders nothing. When a staff member is signed
 * in it asks for notification permission, gets this browser's push token and
 * stores it with the backend, which keeps it on the ORIGINAL login (never a
 * Google mirror). From then on an urgent alert (a dose falling due, a refused
 * pickup) also arrives as a phone push that opens the alert's page when tapped,
 * even with the app closed. Signing out removes it again (authService.logout).
 *
 * Registration runs once per person per page load, not per page: the layouts
 * that would otherwise host it are rebuilt on every navigation.
 */
import { useEffect } from "react";
import { useAuth } from "../../contexts/AuthContext";
import { obtainPushToken, onForegroundPush } from "../../services/pushDevice";
import { rememberStaffPushToken } from "../../services/authService";
import { registerDevice } from "../../services/staffNotificationService";
import { setStaffUnread } from "../../hooks/useStaffUnread";

let registeredFor = null;   // whose device this page has registered
let stopListening = null;

export default function StaffPushRegistrar() {
  const { user, realRole } = useAuth();
  // The profile carries no schoolId; the backend stores nothing for a login
  // without a school (a platform operator), so it is not checked here.
  const me = user?.userId && realRole && realRole !== "parent" && realRole !== "unknown"
    ? user.userId
    : null;

  useEffect(() => {
    if (!me) { registeredFor = null; return; }
    if (registeredFor === me) return;
    registeredFor = me;

    (async () => {
      const device = await obtainPushToken();
      if (!device || registeredFor !== me) return;
      try {
        await registerDevice(device.token);
        rememberStaffPushToken(device.token);
        console.info("[StaffPushRegistrar] Device registered for staff alerts. ✅");
        // The app is open: the push is not shown, so let the bell catch up now
        // rather than at its next 30-second check.
        stopListening?.();
        stopListening = onForegroundPush(device.messaging, () => setStaffUnread(n => n + 1));
      } catch (e) {
        registeredFor = null;   // try again on the next sign-in or reload
        console.warn("[StaffPushRegistrar] Could not register this device:", e?.message);
      }
    })();
  }, [me]);

  return null;
}
