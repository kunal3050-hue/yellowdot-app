/**
 * PushHelp.jsx — "Not getting alerts?" and what to change on the phone
 * ─────────────────────────────────────────────────────────────────────
 * Pushes are sent at high priority and reach the phone, but many Android
 * phones (Oppo, OnePlus, Realme, Vivo, Xiaomi, Samsung) put Chrome to sleep a
 * few minutes after the app is closed, so alerts only appear when the app is
 * opened again. Nothing in the app can change that; the person has to allow
 * background activity for Chrome and for the installed app. On iPhone, alerts
 * need the app added to the Home Screen.
 *
 * A link that opens a sheet with this phone's current alert status and the
 * steps for its platform (detected, switchable). Used on the parent and staff
 * Notifications pages.
 */
import { useEffect, useState } from "react";
import { BellRing, X } from "lucide-react";
import { pushPermission } from "../services/pushDevice";
import "../styles/pushHelp.css";

function detectPlatform() {
  const ua = navigator.userAgent || "";
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return "ios";
  if (/Android/.test(ua)) return "android";
  return "computer";
}

function isInstalled() {
  return window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true;
}

function statusLine(platform) {
  const p = pushPermission();
  if (p === "granted")  return { tone: "good", text: "Alerts are turned on for this phone." };
  if (p === "denied")   return { tone: "bad",  text: "Alerts are blocked for this app. Allow notifications in the phone's settings (step 1 below)." };
  if (p === "default")  return { tone: "warn", text: "Alerts are not turned on yet. Tap \"Turn on\" on the \"Turn on alerts\" card, or follow the steps below." };
  if (platform === "ios" && !isInstalled()) return { tone: "warn", text: "On iPhone, alerts only work after the app is added to the Home Screen." };
  return { tone: "warn", text: "This browser cannot show alerts. Open the app in Chrome (Android) or from the Home Screen (iPhone)." };
}

const BRANDS = [
  { name: "Oppo, OnePlus, Realme", steps: [
    "Settings → Apps → App management → Chrome → Battery usage: turn on Allow background activity and Allow auto launch.",
    "Do the same for KUE BOXS Care.",
    "In Recent apps, press and hold the KUE BOXS Care card and tap the lock icon so clearing apps does not close it.",
  ] },
  { name: "Samsung", steps: [
    "Settings → Battery → Background usage limits: remove Chrome and KUE BOXS Care from Sleeping apps and Deep sleeping apps.",
    "Add both to Never sleeping apps.",
  ] },
  { name: "Xiaomi, Redmi, POCO", steps: [
    "Settings → Apps → Manage apps → Chrome: turn on Autostart, and set Battery saver to No restrictions.",
    "Do the same for KUE BOXS Care.",
  ] },
  { name: "Vivo, iQOO", steps: [
    "Settings → Battery → Background power consumption management: allow Chrome and KUE BOXS Care to run in the background.",
    "Settings → Apps → Autostart: turn on Chrome.",
  ] },
];

function AndroidSteps() {
  return (
    <>
      <ol className="yd-ph-steps">
        <li><b>Allow notifications.</b> Press and hold the KUE BOXS Care icon → App info → Notifications → turn on Allow notifications.</li>
        <li><b>Let it run in the background.</b> On the same App info page, open Battery usage (or Battery) and turn on <b>Allow background activity</b> and <b>Allow auto launch</b>. Choose Unrestricted if asked.</li>
        <li><b>Do step 2 for Chrome too.</b> Chrome receives the alert for the app, so it needs the same battery setting.</li>
        <li><b>Check Do Not Disturb</b> and Bedtime mode are off, or allow KUE BOXS Care in them.</li>
      </ol>
      <p className="yd-ph-note">If alerts only appear when you open the app, steps 2 and 3 are the fix.</p>
      <p className="yd-ph-sub">Phone brand settings</p>
      {BRANDS.map(b => (
        <details key={b.name} className="yd-ph-brand">
          <summary>{b.name}</summary>
          <ul>{b.steps.map(s => <li key={s}>{s}</li>)}</ul>
        </details>
      ))}
    </>
  );
}

function IosSteps() {
  return (
    <ol className="yd-ph-steps">
      <li><b>Add to Home Screen.</b> Open the app in Safari, tap Share → Add to Home Screen.</li>
      <li><b>Open it from that icon</b>, not from Safari, and tap "Turn on" on the "Turn on alerts" card.</li>
      <li><b>Allow notifications.</b> Settings → Notifications → KUE BOXS Care → turn on Allow Notifications, Lock Screen and Banners.</li>
      <li><b>Check Focus.</b> If a Focus (Sleep, Work) is on, allow KUE BOXS Care in it.</li>
    </ol>
  );
}

function ComputerSteps() {
  return (
    <ol className="yd-ph-steps">
      <li><b>Allow notifications for this site.</b> Click the icon left of the address bar → Site settings → Notifications → Allow.</li>
      <li><b>Allow them in the computer's settings</b> for your browser (Windows: Settings → System → Notifications; Mac: System Settings → Notifications).</li>
      <li>Alerts on a computer arrive only while the browser is running.</li>
    </ol>
  );
}

const TABS = [
  { key: "android",  label: "Android" },
  { key: "ios",      label: "iPhone" },
  { key: "computer", label: "Computer" },
];

export default function PushHelp({ className = "" }) {
  const [open, setOpen] = useState(false);
  const [platform, setPlatform] = useState(detectPlatform);

  useEffect(() => {
    if (!open) return;
    const onKey = e => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const status = open ? statusLine(detectPlatform()) : null;

  return (
    <>
      <button type="button" className={`yd-ph-link ${className}`} onClick={() => setOpen(true)}>
        <BellRing size={14} aria-hidden="true" /> Not getting alerts?
      </button>
      {open && (
        <div className="yd-ph-backdrop" onClick={() => setOpen(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="yd-ph-title" className="yd-ph-sheet" onClick={e => e.stopPropagation()}>
            <div className="yd-ph-head">
              <h2 id="yd-ph-title">Not getting alerts?</h2>
              <button type="button" className="yd-ph-close" onClick={() => setOpen(false)} aria-label="Close"><X size={18} /></button>
            </div>
            <p className={`yd-ph-status yd-ph-status--${status.tone}`}>{status.text}</p>
            <div className="yd-ph-tabs" role="tablist">
              {TABS.map(t => (
                <button key={t.key} type="button" role="tab" aria-selected={platform === t.key}
                  className={`yd-ph-tab${platform === t.key ? " yd-ph-tab--on" : ""}`} onClick={() => setPlatform(t.key)}>
                  {t.label}
                </button>
              ))}
            </div>
            {platform === "android" ? <AndroidSteps /> : platform === "ios" ? <IosSteps /> : <ComputerSteps />}
          </div>
        </div>
      )}
    </>
  );
}
