/**
 * VisitDetail.jsx — one visit in full: what it waits for, when they came and
 * went, and how to reach them. The body of the phone's sheet
 * (PhoneVisitors.jsx) and of the desktop's side panel (DesktopVisitors.jsx).
 */
import { useTranslation } from "react-i18next";
import { Clock, MessageCircle, Phone, TriangleAlert } from "lucide-react";
import { typeName, whenText, stayed, clock, dayName } from "../../staffMobile/visitorWords";
import { telLink, whatsappLink } from "../../utils/phoneLinks";
import { isMissed, isStale } from "./visitorMeta";
import "./visitors.css";

/** What this visit still needs from someone, if anything. */
function Alert({ v, today }) {
  const { t } = useTranslation("staff");
  if (isStale(v, today)) {
    return <p className="vz-alert vz-alert--bad"><TriangleAlert size={16} aria-hidden="true" />{t("visitors.neverOutHelp")}</p>;
  }
  if (v.remarksState === "pending") {
    return (
      <p className="vz-alert"><Clock size={16} aria-hidden="true" />
        {v.hostName ? t("visitors.waitingFor", { name: v.hostName }) : t("visitors.waiting")}
      </p>
    );
  }
  return null;
}

export default function VisitDetail({ v, today, now, onSignOut, onArrive, onEdit, onCancel, onRemark, busy }) {
  const { t } = useTranslation("staff");
  const tel = telLink(v.phone);
  const chat = whatsappLink(v.phone);
  const here = v.status === "on_site";
  const missed = isMissed(v, today);
  const facts = [
    [t("visitors.purpose"), v.purpose],
    [t("visitors.hereToSee"), v.hostName],
    [t("visitors.phone"), v.phone],
    [t("visitors.badge"), v.badgeNumber],
    [t("visitors.people"), v.partySize > 1 ? t("visitors.partySize", { count: v.partySize }) : ""],
    [t("visitors.vehicle"), v.vehicleNumber],
    [t("visitors.notes"), v.notes],
  ].filter(([, text]) => text);

  return (
    <div className="vz-detail">
      <p className="vz-kind">{[typeName(t, v.visitorType), v.company].filter(Boolean).join(" · ")}</p>
      <Alert v={v} today={today} />

      {v.remarks && (
        <div className="vz-remarks">
          <h3>{t("visitorRemarks.heading")}</h3>
          <p>{v.remarks}</p>
          <span>{v.remarksByName}</span>
        </div>
      )}

      {v.signedInAt ? (
        <ol className="vz-line">
          {v.day !== today && <li className="vz-line-day">{dayName(v.day)}</li>}
          <li><b>{clock(v.signedInAt)}</b> {t("visitors.inBy", { name: v.signedInByName })}</li>
          {v.signedOutAt && <li><b>{clock(v.signedOutAt)}</b> {t("visitors.outBy", { name: v.signedOutByName })}</li>}
          <li className="vz-line-total">{here ? t("visitors.here", { d: stayed(v, now) }) : t("visitors.stayed", { d: stayed(v, now) })}</li>
        </ol>
      ) : <p className="vz-when">{whenText(t, v, today)}</p>}

      <dl className="vz-facts">
        {facts.map(([title, text]) => <div key={title}><dt>{title}</dt><dd>{text}</dd></div>)}
      </dl>

      {(tel || chat) && (
        <div className="vz-pair">
          {tel && <a className="vz-btn" href={tel}><Phone size={16} aria-hidden="true" />{t("visitors.call")}</a>}
          {chat && <a className="vz-btn" href={chat} target="_blank" rel="noreferrer"><MessageCircle size={16} aria-hidden="true" />WhatsApp</a>}
        </div>
      )}

      {here && <button className="vz-btn vz-btn--main" disabled={busy} onClick={() => onSignOut(v)}>{busy ? t("visitors.signingOut") : t("visitors.signOut")}</button>}
      {v.status === "expected" && <button className="vz-btn vz-btn--main" onClick={() => onArrive(v)}>{t("visitors.arrived")}</button>}
      {v.canRemark && (
        <button className={`vz-btn${v.remarksState === "pending" ? " vz-btn--main" : ""}`} onClick={() => onRemark(v)}>{t("visitorRemarks.add")}</button>
      )}
      {(here || v.status === "expected") && (
        <button className="vz-btn" onClick={() => onEdit(v)}>{here ? t("visitors.editDetails") : missed ? t("visitors.rebook") : t("visitors.editBooking")}</button>
      )}
      {v.status === "expected" && !missed && <button className="vz-btn vz-btn--bad" onClick={() => onCancel(v)}>{t("visitors.cancelVisit")}</button>}
    </div>
  );
}
