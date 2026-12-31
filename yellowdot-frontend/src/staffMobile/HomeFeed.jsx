/**
 * HomeFeed.jsx — the staff phone app's Home tab
 *
 * Deliberately short, at the owner's request (2026-12-29): the greeting, the
 * next holiday, the important alerts this person has not seen yet
 * (ImportantAlerts), and what was done today (RecentActivity). The number cards
 * that used to fill it were removed; those pages open from Care, and the
 * numbers are still on the desktop Dashboard.
 */
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { colors, spacing, radius, shadows, typography } from "../theme/staffMobile";
import { useAuth } from "../contexts/AuthContext";
import communicationService from "../services/communicationService";
import ImportantAlerts from "./components/ImportantAlerts";
import RecentActivity from "./components/RecentActivity";
import { schoolToday } from "../utils/schoolDate";
import { formatDate } from "../i18n/format";
import { useTranslation } from "react-i18next";

const todayISO = () => schoolToday();

function greeting(t) {
  const h = new Date().getHours();
  if (h < 12) return t("home.morning");
  if (h < 17) return t("home.afternoon");
  return t("home.evening");
}

/** "15 Aug 2026" */
function fmtDate(iso) {
  const d = new Date(`${iso}T00:00:00`);
  return isNaN(d.getTime()) ? iso : formatDate(d, { day: "numeric", month: "short", year: "numeric" });
}

/** "15 days remaining" / "Tomorrow" / "Today" */
function countdown(startDate, t) {
  const today = new Date(`${todayISO()}T00:00:00`);
  const start = new Date(`${startDate}T00:00:00`);
  const days = Math.round((start - today) / 86400000);
  if (days > 1) return t("home.daysLeft", { count: days });
  if (days === 1) return t("common:time.tomorrow");
  return t("common:time.today");
}

function holidayTile(iso) {
  const d = new Date(`${iso}T00:00:00`);
  if (isNaN(d.getTime())) return { mon: "", day: "" };
  return { mon: formatDate(d, { month: "short" }).toUpperCase(), day: String(d.getDate()).padStart(2, "0") };
}

/** The single nearest upcoming holiday — never past, never more than one. */
function NextHoliday() {
  const navigate = useNavigate();
  const { t } = useTranslation("staff");
  const { can } = useAuth();
  // Gated the same way the desktop Holidays sidebar link/page actually is
  // (routeKey "holidays", sidebarConfig.js) — NOT the Holidays module's
  // declared "notifications.view" capability, which turned out to be
  // unfulfilled for Teacher in the real seeded role matrix even though
  // Teacher genuinely sees Holidays in their sidebar. That mismatch is a
  // pre-existing registry/role-matrix drift, not something to fix here
  // (fixing it would mean touching role permissions, out of scope for
  // this step) — matching real reachability is the correct, in-scope call.
  // Lazy initializer, not an effect setState, so a role without access
  // never triggers a synchronous setState-in-effect.
  const [holiday, setHoliday] = useState(() => (can("holidays") ? undefined : null));

  useEffect(() => {
    if (!can("holidays")) return;
    let cancelled = false;
    communicationService.getHolidays()
      .then(list => {
        if (cancelled) return;
        const today = todayISO();
        const upcoming = (list || [])
          .filter(h => h.startDate >= today)
          .sort((a, b) => a.startDate.localeCompare(b.startDate));
        setHoliday(upcoming[0] || null);
      })
      .catch(() => { if (!cancelled) setHoliday(null); });
    return () => { cancelled = true; };
  }, [can]);

  if (!holiday) return null;
  const tile = holidayTile(holiday.startDate);

  return (
    <div
      onClick={() => navigate("/holidays")}
      role="button" tabIndex={0}
      style={{
        cursor: "pointer", display: "flex", alignItems: "center", gap: spacing.md,
        background: colors.surface.card, borderRadius: radius.card, boxShadow: shadows.card,
        border: `1px solid ${colors.surface.border}`,
        padding: spacing.lg, marginBottom: spacing.lg,
      }}
    >
      <div style={{
        width: 46, height: 46, borderRadius: radius.md, flexShrink: 0,
        background: colors.yellow100, border: `1px solid ${colors.yellow200}`,
        display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", lineHeight: 1,
      }}>
        <span style={{ fontSize: 9, fontWeight: typography.weight.bold, color: colors.yellow700 }}>{tile.mon}</span>
        <span style={{ fontSize: 15, fontWeight: typography.weight.extra, color: colors.yellow700 }}>{tile.day}</span>
      </div>
      <div style={{ minWidth: 0 }}>
        <div style={{ ...typography.meta, fontWeight: typography.weight.bold, color: colors.yellow700, textTransform: "uppercase", letterSpacing: typography.tracking.wide }}>
          {t("home.holiday")}
        </div>
        <div style={{ ...typography.title, color: colors.text.primary, marginTop: 1 }}>{holiday.title}</div>
        <div style={{ ...typography.caption, color: colors.text.muted, marginTop: 1 }}>
          {fmtDate(holiday.startDate)} · {countdown(holiday.startDate, t)}
        </div>
      </div>
    </div>
  );
}

export default function HomeFeed() {
  const { user } = useAuth();
  const firstName = (user?.name || "").split(" ")[0];
  const { t } = useTranslation("staff");

  return (
    <div style={{ padding: `${spacing.lg}px ${spacing.lg}px 0` }}>
      <div style={{ marginBottom: spacing.lg }}>
        <div style={{ ...typography.caption, color: colors.text.muted }}>
          {greeting(t)}{firstName ? `, ${firstName}` : ""} 👋
        </div>
        <div style={{ ...typography.hero, color: colors.text.primary, marginTop: 2 }}>{t("home.yourDay")}</div>
      </div>

      <NextHoliday />
      <ImportantAlerts />
      <RecentActivity />
    </div>
  );
}
