/**
 * PushAlertsPrompt.jsx — "Turn on alerts", asked from a tap
 * ─────────────────────────────────────────────────────────
 * Notification permission is only ever asked from here (services/pushDevice.js
 * explains why: Safari on iPhone ignores a question not asked from a tap).
 * Shown while this browser has never been asked; once the person allows or
 * blocks, or dismisses the card, it goes away. Dismissal lasts DISMISS_DAYS.
 *
 * `onEnable` must call obtainPushToken({ prompt: true }) before awaiting
 * anything else; it resolves to true when the device was registered.
 */
import { useEffect, useState } from "react";
import { Bell, X } from "lucide-react";
import { pushPermission } from "../services/pushDevice";
import { useTranslation } from "react-i18next";

const STORAGE_KEY  = "yd_push_prompt_dismissed_at";
const DISMISS_DAYS = 7;

function dismissedRecently() {
  try {
    const ts = Number(localStorage.getItem(STORAGE_KEY));
    return !!ts && (Date.now() - ts) / 86_400_000 < DISMISS_DAYS;
  } catch { return false; }
}

export default function PushAlertsPrompt({ onEnable, subtitle }) {
  const { t } = useTranslation();
  const [visible, setVisible] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (pushPermission() !== "default" || dismissedRecently()) return;
    // Not the instant the page loads.
    const timer = setTimeout(() => setVisible(true), 2000);
    return () => clearTimeout(timer);
  }, []);

  if (!visible) return null;

  function handleEnable() {
    setBusy(true);
    // Called synchronously from the tap, so the permission question counts as the tap's.
    Promise.resolve(onEnable()).finally(() => {
      setBusy(false);
      // Answered either way (or not supported after all): nothing left to offer.
      if (pushPermission() !== "default") setVisible(false);
    });
  }

  function handleDismiss() {
    try { localStorage.setItem(STORAGE_KEY, String(Date.now())); } catch { /* private mode */ }
    setVisible(false);
  }

  return (
    <div role="dialog" aria-label={t("alerts.title")} className="yd-install-prompt yd-push-prompt">
      <div className="yd-ip-left">
        <div className="yd-ip-icon yd-push-prompt-icon" aria-hidden="true">
          <Bell size={22} strokeWidth={2.2} />
        </div>
        <div className="yd-ip-text">
          <p className="yd-ip-title">{t("alerts.title")}</p>
          <p className="yd-ip-sub">{subtitle || t("alerts.urgent")}</p>
        </div>
      </div>
      <div className="yd-ip-actions">
        <button onClick={handleEnable} disabled={busy} className="yd-ip-btn-install">
          {busy ? "…" : t("alerts.turnOn")}
        </button>
        <button onClick={handleDismiss} className="yd-ip-btn-dismiss" aria-label={t("alerts.notNow")}>
          <X size={14} strokeWidth={2.5} />
        </button>
      </div>
    </div>
  );
}
