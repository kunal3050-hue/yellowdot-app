/**
 * ImportantAlerts.jsx — Home's important messages, until they are seen
 *
 * The same alerts as the bell, but only the ones someone must act on, and only
 * while unread. Opening one, or its ✕, marks it seen and it leaves Home; it
 * stays in the bell's list. Messages from one parent share a card.
 */
import { useNavigate } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { CheckCheck, X } from "lucide-react";
import { useStaffNotifications } from "../../hooks/useStaffNotifications";
import { alertAge, alertLook } from "../../components/staffNotifications/alertLook";
import "../../components/staffNotifications/staffNotifications.css";
import "./importantAlerts.css";

/** Always important, besides anything the server sent as high priority. */
const IMPORTANT = new Set(["chat_message", "incident_reported", "leave_requested"]);
const SHOWN = 3;

/** Newest first; each entry is one card, holding every alert it stands for. */
function cardsFrom(items) {
  const cards = [];
  const chats = new Map();
  for (const n of items) {
    if (n.read || !(n.priority === "high" || IMPORTANT.has(n.type))) continue;
    const chat = n.type === "chat_message" && chats.get(n.deepLink);
    if (chat) { chat.push(n); continue; }
    const card = [n];
    if (n.type === "chat_message") chats.set(n.deepLink, card);
    cards.push(card);
  }
  return cards;
}

export default function ImportantAlerts() {
  const { t } = useTranslation("staff");
  const navigate = useNavigate();
  const { items, failed, load, read } = useStaffNotifications(100);

  if (items === null) {
    return failed && (
      <div className="yd-sn-empty" role="alert">
        <p>{t("bell.loadFailed")}</p>
        <button type="button" className="yd-sn-link" onClick={load}>{t("bell.retry")}</button>
      </div>
    );
  }

  const cards = cardsFrom(items);
  if (!cards.length) {
    return (
      <p className="yd-ia-clear"><CheckCheck size={16} aria-hidden="true" /> {t("home.allSeen")}</p>
    );
  }

  const seen = card => card.forEach(read);
  const more = cards.length - SHOWN;

  return (
    <section aria-labelledby="yd-ia-title">
      <h2 id="yd-ia-title" className="yd-ia-title">{t("home.important")}</h2>
      <ul className="yd-ia-list">
        {cards.slice(0, SHOWN).map(card => {
          const n = card[0];
          const [Icon, tone] = alertLook(n);
          return (
            <li key={n.id} className="yd-ia-card">
              <button type="button" className="yd-ia-open" onClick={() => { seen(card); if (n.deepLink) navigate(n.deepLink); }}>
                <span className={`yd-sn-icon yd-sn-icon--${tone}`} aria-hidden="true"><Icon size={18} /></span>
                <span className="yd-sn-text">
                  <span className="yd-sn-title">{n.title}</span>
                  <span className="yd-sn-msg">{n.message}</span>
                  <span className="yd-sn-time">
                    <time dateTime={n.createdAt}>{alertAge(n.createdAt, t)}</time>
                    {card.length > 1 && ` · ${t("home.more", { count: card.length - 1 })}`}
                  </span>
                </span>
              </button>
              <button type="button" className="yd-ia-seen" aria-label={`${t("home.markSeen")}: ${n.title}`} onClick={() => seen(card)}>
                <X size={18} aria-hidden="true" />
              </button>
            </li>
          );
        })}
      </ul>
      {more > 0 && (
        <button type="button" className="yd-ia-more" onClick={() => navigate("/notifications")}>{t("home.more", { count: more })} ›</button>
      )}
    </section>
  );
}
