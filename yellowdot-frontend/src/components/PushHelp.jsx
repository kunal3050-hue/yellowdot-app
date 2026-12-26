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
import { useTranslation } from "react-i18next";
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
  if (p === "granted")  return { tone: "good", key: "statusOn" };
  if (p === "denied")   return { tone: "bad",  key: "statusBlocked" };
  if (p === "default")  return { tone: "warn", key: "statusNotYet" };
  if (platform === "ios" && !isInstalled()) return { tone: "warn", key: "statusIos" };
  return { tone: "warn", key: "statusUnsupported" };
}

// Brand names stay as written; the steps are translated (phone menu names stay in English).
const BRANDS = [
  { name: "Oppo, OnePlus, Realme", steps: ["oppo1", "sameForApp", "oppo3"] },
  { name: "Samsung",               steps: ["samsung1", "samsung2"] },
  { name: "Xiaomi, Redmi, POCO",   steps: ["xiaomi1", "sameForApp"] },
  { name: "Vivo, iQOO",            steps: ["vivo1", "vivo2"] },
];

// A numbered step: a bold lead-in, then the detail.
function Step({ t, id, lead = true }) {
  return <li>{lead && <><b>{t(`pushHelp.${id}h`)}</b>{" "}</>}{t(`pushHelp.${id}`)}</li>;
}

function AndroidSteps({ t }) {
  return (
    <>
      <ol className="yd-ph-steps">
        {["a1", "a2", "a3", "a4"].map(id => <Step key={id} t={t} id={id} />)}
      </ol>
      <p className="yd-ph-note">{t("pushHelp.note")}</p>
      <p className="yd-ph-sub">{t("pushHelp.brands")}</p>
      {BRANDS.map(b => (
        <details key={b.name} className="yd-ph-brand">
          <summary>{b.name}</summary>
          <ul>{b.steps.map(s => <li key={s}>{t(`pushHelp.${s}`)}</li>)}</ul>
        </details>
      ))}
    </>
  );
}

function IosSteps({ t }) {
  return <ol className="yd-ph-steps">{["i1", "i2", "i3", "i4"].map(id => <Step key={id} t={t} id={id} />)}</ol>;
}

function ComputerSteps({ t }) {
  return (
    <ol className="yd-ph-steps">
      <Step t={t} id="c1" />
      <Step t={t} id="c2" />
      <Step t={t} id="c3" lead={false} />
    </ol>
  );
}

const TABS = [
  { key: "android",  label: "Android" },
  { key: "ios",      label: "iPhone" },
  { key: "computer", label: null },        // translated
];

export default function PushHelp({ className = "" }) {
  const { t } = useTranslation();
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
        <BellRing size={14} aria-hidden="true" /> {t("pushHelp.link")}
      </button>
      {open && (
        <div className="yd-ph-backdrop" onClick={() => setOpen(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="yd-ph-title" className="yd-ph-sheet" onClick={e => e.stopPropagation()}>
            <div className="yd-ph-head">
              <h2 id="yd-ph-title">{t("pushHelp.link")}</h2>
              <button type="button" className="yd-ph-close" onClick={() => setOpen(false)} aria-label={t("pushHelp.close")}><X size={18} /></button>
            </div>
            <p className={`yd-ph-status yd-ph-status--${status.tone}`}>{t(`pushHelp.${status.key}`)}</p>
            <div className="yd-ph-tabs" role="tablist">
              {TABS.map(tab => (
                <button key={tab.key} type="button" role="tab" aria-selected={platform === tab.key}
                  className={`yd-ph-tab${platform === tab.key ? " yd-ph-tab--on" : ""}`} onClick={() => setPlatform(tab.key)}>
                  {tab.label || t("pushHelp.tabComputer")}
                </button>
              ))}
            </div>
            {platform === "android" ? <AndroidSteps t={t} /> : platform === "ios" ? <IosSteps t={t} /> : <ComputerSteps t={t} />}
          </div>
        </div>
      )}
    </>
  );
}
