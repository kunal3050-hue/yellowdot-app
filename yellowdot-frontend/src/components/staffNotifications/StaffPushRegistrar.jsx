/**
 * StaffPushRegistrar.jsx — lets urgent staff alerts reach this device
 *
 * Mounted once at the app root. When a staff member is signed in it gets this
 * browser's push token and stores it with the backend, which keeps it on the
 * ORIGINAL login (never a Google mirror). From then on an urgent alert (a dose
 * falling due, a refused pickup) also arrives as a phone push that opens the
 * alert's page when tapped, even with the app closed. Signing out removes it
 * again (authService.logout).
 *
 * Permission is never asked on load (services/pushDevice.js says why): with it
 * already granted the device is registered silently; otherwise the "Turn on
 * alerts" card asks from a tap.
 *
 * Registration runs once per person per page load, not per page: the layouts
 * that would otherwise host it are rebuilt on every navigation.
 */
import { useEffect } from "react";
import { useAuth } from "../../contexts/AuthContext";
import { obtainPushToken, onForegroundPush, saveDevice } from "../../services/pushDevice";
import { rememberStaffPushToken } from "../../services/authService";
import { registerDevice } from "../../services/staffNotificationService";
import { setStaffUnread } from "../../hooks/useStaffUnread";
import PushAlertsPrompt from "../PushAlertsPrompt";
import { useLocation } from "react-router-dom";
import { shouldAskLanguage } from "../../i18n/languages";

let registeredFor = null;   // whose device this page has registered
let stopListening = null;

/** Resolves to true once this device is stored for `me`. */
async function registerFor(me, { prompt = false } = {}) {
  const found = await obtainPushToken({ prompt });
  if (!found || registeredFor !== me) return false;
  try {
    const device = await saveDevice(found, async token => (await registerDevice(token)).data);
    if (!device) return false;
    rememberStaffPushToken(device.token);
    console.info("[StaffPushRegistrar] Device registered for staff alerts. ✅");
    // The app is open: the push is not shown, so let the bell catch up now
    // rather than at its next 30-second check.
    stopListening?.();
    stopListening = onForegroundPush(device.messaging, () => setStaffUnread(n => n + 1));
    return true;
  } catch (e) {
    registeredFor = null;   // try again on the next sign-in or reload
    console.warn("[StaffPushRegistrar] Could not register this device:", e?.message);
    return false;
  }
}

export default function StaffPushRegistrar() {
  const { user, realRole, language } = useAuth();
  const { pathname } = useLocation();
  // The profile carries no schoolId; the backend stores nothing for a login
  // without a school (a platform operator), so it is not checked here.
  const me = user?.userId && realRole && realRole !== "parent" && realRole !== "unknown"
    ? user.userId
    : null;

  useEffect(() => {
    if (!me) { registeredFor = null; return; }
    if (registeredFor === me) return;
    registeredFor = me;
    registerFor(me);   // silent: does nothing until permission is granted
  }, [me]);

  if (!me) return null;
  // The phone app asks "Choose your language" first; the alerts card waits for it.
  if (pathname.startsWith("/staff-mobile") && shouldAskLanguage(language)) return null;
  return (
    <PushAlertsPrompt
      subtitle="Medicine reminders"
      onEnable={() => { registeredFor = me; return registerFor(me, { prompt: true }); }}
    />
  );
}
