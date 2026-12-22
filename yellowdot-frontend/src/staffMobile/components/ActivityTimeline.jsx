/**
 * ActivityTimeline.jsx — Staff Home "what just happened" list
 * ─────────────────────────────────────────────────────────────────────
 * Staff Home Phase 2 (2026-08-05).
 *
 * Parent-Home-style Today/Yesterday/Earlier grouped activity list, but
 * deliberately narrow in its data sources: only Attendance, Care &
 * Hygiene and Incidents — the three that already have a `history`/`list`
 * read reused elsewhere in this codebase (desktop Attendance/CareHygiene
 * pages, Incidents dashboard). No new backend route: each source calls
 * the exact same service method its own desktop page already calls.
 * Nap Tracker / Food Consumption / Child Journey have zero such reads
 * today and are deliberately left out rather than adding new wiring for
 * this pass — a future phase can add them once each has its own history
 * read.
 *
 * Per-source failures (missing capability, network error) simply drop
 * that source's rows — never an error state for the whole list, so one
 * role's narrower access never looks like a bug.
 */
import { useEffect, useState } from "react";
import { CalendarCheck, Heart, AlertTriangle } from "lucide-react";
import { colors, spacing, radius, typography } from "../../theme/staffMobile";
import { useAuth } from "../../contexts/AuthContext";
import attendanceService from "../../services/attendanceService";
import { getCareHistory } from "../../services/careService";
import { getIncidents } from "../../services/incidentService";
import { schoolToday, schoolDaysAgo } from "../../utils/schoolDate";
import { formatTime } from "../../i18n/format";
import { useTranslation } from "react-i18next";
import { translateValue } from "../../i18n/values";
import i18n from "../../i18n";

// The school's day. The UTC date names yesterday until 05:30 IST, which
// asked the server for the previous day's register.
const todayISO = () => schoolToday();
const yesterdayISO = () => schoolDaysAgo(1);

function fmtTime(iso) {
  const d = new Date(iso);
  // Pinned to the school's timezone rather than the device's, so a teacher
  // whose phone is set to another zone - or travelling - reads the same clock
  // as the office does on the desktop page.
  return isNaN(d.getTime())
    ? ""
    : formatTime(d, {
        timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: true,
      });
}

/**
 * When an attendance entry actually happened.
 *
 * attendanceService stores `checkIn` as a bare UTC time of day -
 * `timeStr() = new Date().toISOString().slice(11, 19)` - and the whole app is
 * expected to append "Z" when parsing it. This did not, so "09:59 IST" was
 * stitched into "2026-12-08T04:29:00", read as local, and shown as 04:29 am:
 * every time in the teacher's activity list was 5 hours 30 minutes early.
 *
 * `checkInAt` is the same instant as a full ISO timestamp, which cannot be
 * misread, so it is preferred where present; the stitched value is the
 * fallback for older rows that predate it.
 */
function attendanceInstant(e) {
  if (e.checkInAt) return e.checkInAt;
  if (!e.checkIn) return `${e.date}T00:00:00Z`;
  // Already a full timestamp on some rows - leave it alone.
  return /\d{4}-\d{2}-\d{2}T/.test(e.checkIn) ? e.checkIn : `${e.date}T${e.checkIn}Z`;
}

function dayBucket(iso) {
  // Converted, not sliced. Slicing takes the UTC date out of the timestamp,
  // which for anything logged before 05:30 IST is the day before - so a row
  // from this morning would file itself under "Yesterday".
  const d = new Date(iso);
  const day = isNaN(d.getTime()) ? (iso || "").slice(0, 10) : schoolToday(d);
  if (day === todayISO()) return "today";
  if (day === yesterdayISO()) return "yesterday";
  return "earlier";
}

async function loadAttendance(can) {
  if (!can("attendance")) return [];
  try {
    const res = await attendanceService.getAttendance({ date: todayISO() });
    return (res?.entries || []).map(e => ({
      id: `att-${e.studentId}-${e.checkIn || e.date}`,
      icon: CalendarCheck,
      tone: "good",
      // Titles are worded at render time, so they follow a language change.
      title: t => t("timeline.marked", { name: e.studentName, status: translateValue("status", e.status) }),
      subtitle: e.class,
      timestamp: attendanceInstant(e),
      // Absent: there is a day but no moment. Sort by the day, print
      // nothing - the old code printed midnight UTC as "05:30 am",
      // a time at which nothing happened.
      timeless: !e.checkIn && !e.checkInAt,
    }));
  } catch {
    return [];
  }
}

async function loadCare(can) {
  if (!can("care-hygiene")) return [];
  try {
    const res = await getCareHistory({ date: todayISO(), limit: 20 });
    return (res?.records || []).map(r => ({
      id: `care-${r.logId}`,
      icon: Heart,
      tone: "neutral",
      title: t => t("timeline.care", { name: r.studentName, type: translateValue("care", r.type) }),
      subtitle: r.notes,
      timestamp: r.loggedAt,
    }));
  } catch {
    return [];
  }
}

async function loadIncidents(can) {
  if (!can("incidents")) return [];
  try {
    const res = await getIncidents({ limit: 20 });
    const list = Array.isArray(res) ? res : res?.incidents || [];
    return list.map(i => ({
      id: `inc-${i.id}`,
      icon: AlertTriangle,
      tone: "bad",
      title: i.title || (t => t("timeline.incident", { name: i.studentName || t("timeline.student") })),
      subtitle: i18n.t(`staff:incidents.statuses.${i.status}`, { defaultValue: i.status || "" }),
      timestamp: i.createdAt || i.date,
    }));
  } catch {
    return [];
  }
}

const TONE_COLOR = {
  good: colors.successStrong,
  bad: colors.dangerStrong,
  neutral: colors.yellow700,
};

function Row({ item }) {
  const { t } = useTranslation("staff");
  const Icon = item.icon;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: spacing.md, padding: `${spacing.sm}px 0` }}>
      <span style={{
        width: 32, height: 32, borderRadius: radius.md, flexShrink: 0,
        background: colors.surface.raised,
        display: "flex", alignItems: "center", justifyContent: "center",
        color: TONE_COLOR[item.tone] || TONE_COLOR.neutral,
      }}>
        <Icon size={15} strokeWidth={1.8} />
      </span>
      <div style={{ minWidth: 0, flex: 1 }}>
        <div style={{ ...typography.caption, fontWeight: typography.weight.semibold, color: colors.text.primary, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {typeof item.title === "function" ? item.title(t) : item.title}
        </div>
        {item.subtitle && (
          <div style={{ ...typography.meta, color: colors.text.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
            {item.subtitle}
          </div>
        )}
      </div>
      <span style={{ ...typography.meta, color: colors.text.faint, flexShrink: 0 }}>
        {item.timeless ? "" : fmtTime(item.timestamp)}
      </span>
    </div>
  );
}

export default function ActivityTimeline() {
  const { t } = useTranslation("staff");
  const { can } = useAuth();
  const [items, setItems] = useState(null);

  useEffect(() => {
    let cancelled = false;
    Promise.all([loadAttendance(can), loadCare(can), loadIncidents(can)])
      .then(([a, c, i]) => {
        if (cancelled) return;
        const merged = [...a, ...c, ...i]
          .filter(x => x.timestamp)
          .sort((x, y) => new Date(y.timestamp) - new Date(x.timestamp));
        setItems(merged);
      })
      .catch(() => { if (!cancelled) setItems([]); });
    return () => { cancelled = true; };
  }, [can]);

  if (items === null || items.length === 0) return null;

  const groups = new Map();
  for (const item of items) {
    const bucket = dayBucket(item.timestamp);
    if (!groups.has(bucket)) groups.set(bucket, []);
    groups.get(bucket).push(item);
  }

  return (
    <div style={{ marginTop: spacing.lg }}>
      <div style={{ ...typography.caption, fontWeight: typography.weight.semibold, color: colors.text.muted, marginBottom: spacing.sm }}>
        {t("timeline.recent")}
      </div>
      <div style={{ background: colors.surface.card, borderRadius: radius.card, padding: `0 ${spacing.lg}px`, boxShadow: "0 1px 3px rgba(31,29,24,0.06)" }}>
        {[...groups.entries()].map(([bucket, rows], gi) => (
          <div key={bucket}>
            {gi > 0 && <div style={{ height: 1, background: colors.surface.border, margin: `${spacing.xs}px 0` }} />}
            <div style={{ ...typography.meta, color: colors.text.faint, fontWeight: typography.weight.bold, paddingTop: spacing.sm }}>
              {t(`timeline.${bucket}`)}
            </div>
            {rows.map(item => <Row key={item.id} item={item} />)}
          </div>
        ))}
      </div>
    </div>
  );
}
