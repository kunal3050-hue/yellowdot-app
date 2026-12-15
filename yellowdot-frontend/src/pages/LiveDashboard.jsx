/**
 * LiveDashboard.jsx — what is happening at the school right now
 * ─────────────────────────────────────────────────────────────────
 * Today's figures refresh every 60 s. The six previous days load once,
 * because they do not change while the page is open.
 *
 *   Roll, birthdays           GET /students
 *   Attendance, occupancy,
 *   classrooms, arrivals      GET /api/attendance?date=today
 *   Last 7 days               GET /api/attendance/summary?date=…  (× 6)
 *   Staff in                  GET /api/staff-attendance/today   (managers only)
 *   Meals                     GET /api/food-consumption?date=today
 *   Pickups awaiting parent   GET /api/pickup-requests?status=pending
 *   Families                  GET /api/families/count
 *
 * Calculations live in liveDashboard/derive.js, graphics in
 * liveDashboard/charts.jsx, styling in styles/liveDashboard.css.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Cake, Car, ClipboardCheck, Clock, House, LogIn, LogOut, Megaphone,
  RefreshCw, TriangleAlert, UserCheck, Utensils,
} from "lucide-react";
import { api } from "../services/authService";
import staffAttendanceService from "../services/staffAttendanceService";
import { useAuth } from "../contexts/AuthContext";
import { EmptyState, QuickActionCard, Skeleton } from "../components/ui";
import useCanRoute from "../hooks/useCanRoute";
import { useNow } from "../hooks/useNow";
import { SCHOOL_TIMEZONE, schoolDaysAgo, schoolToday } from "../utils/schoolDate";
import { AttendanceRing, OccupancyChart, WeekChart } from "./liveDashboard/charts";
import {
  activity, birthdaysToday, childrenFed, classrooms, clock, occupancy, todayCounts,
} from "./liveDashboard/derive";

const REFRESH_MS = 60_000;
const MASCOT_SRC = "/icons/pwa-512x512.png";

const get = (url) => api.get(url).then((r) => r.data);

/** Rejects a `{ success: false }` body so it is reported like any other failure. */
const ok = (body) => {
  if (!body?.success) throw new Error(body?.error || "Request failed");
  return body;
};

/** Today's sources: [state key, label for the error note, loader]. */
const SOURCES = [
  ["students", "Students",   () => get("/students").then((v) => (Array.isArray(v) ? v : v?.students || []))],
  ["entries",  "Attendance", (d) => get(`/api/attendance?date=${d}`).then((v) => ok(v).entries)],
  ["food",     "Meals",      (d) => get(`/api/food-consumption?date=${d}`).then((v) => (Array.isArray(v) ? v : v?.entries || []))],
  ["pickups",  "Pickups",    () => get("/api/pickup-requests?status=pending").then((v) => ok(v).count ?? (v.requests || []).length)],
  ["families", "Families",   () => get("/api/families/count").then((v) => ok(v).total ?? null)],
];
const STAFF_SOURCE = ["staff", "Staff attendance", () => staffAttendanceService.today().then(ok)];

const dayName = (date, options) =>
  new Date(`${date}T12:00:00Z`).toLocaleDateString("en-IN", { timeZone: SCHOOL_TIMEZONE, ...options });

function greeting(now) {
  const h = Number(new Intl.DateTimeFormat("en-GB", { timeZone: SCHOOL_TIMEZONE, hour: "2-digit", hourCycle: "h23" }).format(now));
  if (h < 12) return "Good morning";
  if (h < 17) return "Good afternoon";
  return "Good evening";
}

function headline(counts) {
  if (!counts) return "Attendance isn't available right now.";
  if (!counts.attended) return "No children have checked in yet today.";
  if (!counts.inside) return "Everyone who came in today has gone home.";
  return `${counts.inside} ${counts.inside === 1 ? "child is" : "children are"} on site right now.`;
}

/* ── Hero ──────────────────────────────────────────────────────────── */
function Hero({ name, now, today, counts, curve, birthdays, loading, refreshing, lastAt, onRefresh }) {
  const stats = [
    ["On site now", counts?.inside],
    ["Came in late", counts?.late],
    ["Gone home", counts?.left],
    ["Not in", counts?.notIn],
  ];
  return (
    <section className="ld-hero" aria-label="Today at a glance">
      <div className="ld-hero-bar">
        <span className="ld-live"><i aria-hidden="true" />Live</span>
        <span className="ld-hero-date">{dayName(today, { weekday: "long", day: "numeric", month: "long" })}</span>
        <span className="ld-hero-updated">{lastAt ? `Updated ${clock(lastAt)}` : ""}</span>
        <button type="button" className="ld-refresh" onClick={onRefresh} disabled={refreshing} aria-label="Refresh dashboard">
          <RefreshCw size={16} strokeWidth={2.2} className={refreshing ? "ld-spin" : undefined} />
        </button>
      </div>

      <div className="ld-hero-main">
        <div className="ld-hero-copy">
          <div className="ld-hero-greeting">
            <img src={MASCOT_SRC} alt="" width="84" height="84" />
            <div>
              <h1>{greeting(now)}{name ? `, ${name}` : ""}</h1>
              <p>{loading ? "Getting today's numbers…" : headline(counts)}</p>
            </div>
          </div>
          <dl className="ld-hero-stats">
            {stats.map(([label, value]) => (
              <div key={label}>
                <dt>{label}</dt>
                <dd>{loading ? "…" : value ?? "—"}</dd>
              </div>
            ))}
          </dl>
          {birthdays.length > 0 && (
            <p className="ld-birthday">
              <Cake size={16} strokeWidth={2} aria-hidden="true" />
              Birthday today: {birthdays.join(", ")}
            </p>
          )}
        </div>
        <AttendanceRing attended={counts?.attended} enrolled={counts?.enrolled} pct={counts?.pct ?? null} />
      </div>

      {curve.points.length > 0 && (
        <div className="ld-hero-curve">
          <div className="ld-hero-curve-head">
            <span>Children on site today</span>
            <span>Peak {curve.peak.count} at {clock(curve.peak.t)}</span>
          </div>
          <div className="ld-hero-curve-plot"><OccupancyChart points={curve.points} /></div>
        </div>
      )}
    </section>
  );
}

/* ── Number tile ───────────────────────────────────────────────────── */
function StatTile({ icon, tone, label, value, of, note, to, loading }) {
  const share = of && value != null ? Math.min(100, Math.round((value / of) * 100)) : null;
  const body = (
    <>
      <span className={`ld-tile-icon ld-tone-${tone}`} aria-hidden="true">{icon}</span>
      <span className="ld-tile-label">{label}</span>
      {loading
        ? <Skeleton height={30} width="45%" />
        : <span className="ld-tile-value">{value ?? "—"}{share != null && <small> / {of}</small>}</span>}
      <span className="ld-tile-note">{note}</span>
      {share != null && !loading && (
        <span className={`ld-meter ld-tone-${tone}`} aria-hidden="true"><i style={{ width: `${share}%` }} /></span>
      )}
    </>
  );
  return to ? <Link className="ld-tile ld-tile--link" to={to}>{body}</Link> : <div className="ld-tile">{body}</div>;
}

/* ── Panel ─────────────────────────────────────────────────────────── */
function Panel({ title, note, children, className = "" }) {
  return (
    <section className={`ld-panel ${className}`}>
      <header><h2>{title}</h2>{note && <span>{note}</span>}</header>
      {children}
    </section>
  );
}

const ACTIVITY = {
  in:   { icon: LogIn,    tone: "success", text: "checked in" },
  late: { icon: Clock,    tone: "warning", text: "came in late" },
  out:  { icon: LogOut,   tone: "neutral", text: "went home" },
  meal: { icon: Utensils, tone: "info",    text: "had a meal logged" },
};

/* ══════════════════════════════════════════════════════════════════ */
export default function LiveDashboard() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const now = useNow(REFRESH_MS);
  const today = schoolToday(new Date(now));

  const seesStaff      = useCanRoute("staff-attendance-manage");
  const seesAttendance = useCanRoute("attendance");
  const seesMeals      = useCanRoute("food-consumption");

  const [data, setData]             = useState({});
  const [errors, setErrors]         = useState([]);
  const [week, setWeek]             = useState(null);
  const [lastAt, setLastAt]         = useState(null);
  const [refreshing, setRefreshing] = useState(true);
  const mountedRef = useRef(true);

  const refresh = useCallback(async () => {
    const date = schoolToday();
    const sources = seesStaff ? [...SOURCES, STAFF_SOURCE] : SOURCES;
    const results = await Promise.allSettled(sources.map(([, , load]) => load(date)));
    if (!mountedRef.current) return;

    const loaded = {};
    const failed = [];
    const denied = [];
    results.forEach((r, i) => {
      const [key, label] = sources[i];
      if (r.status === "fulfilled") loaded[key] = r.value;
      // Not allowed is not a failure: the tile is hidden, nothing to retry.
      else if (r.reason?.response?.status === 403) denied.push(key);
      else failed.push(label);
    });
    // A failed source keeps its last good value, unless the day has rolled
    // over: yesterday's figures must never stand in for today's.
    setData((prev) => ({ ...(prev.date === date ? prev : {}), ...loaded, denied, date }));
    setErrors(failed);
    if (failed.length < sources.length) setLastAt(Date.now());
    setRefreshing(false);
  }, [seesStaff]);

  useEffect(() => {
    mountedRef.current = true;
    refresh();
    const timer = setInterval(refresh, REFRESH_MS);
    return () => { mountedRef.current = false; clearInterval(timer); };
  }, [refresh]);

  // Previous six days. Reloads only when the school day changes.
  useEffect(() => {
    let live = true;
    const base = new Date(`${today}T12:00:00Z`);
    const dates = [6, 5, 4, 3, 2, 1].map((n) => schoolDaysAgo(n, base));
    Promise.allSettled(dates.map((d) => get(`/api/attendance/summary?date=${d}`).then((v) => ok(v).summary)))
      .then((results) => {
        if (live) setWeek(results.map((r, i) => ({ date: dates[i], failed: r.status === "rejected", summary: r.value })));
      });
    return () => { live = false; };
  }, [today]);

  const { students, entries, food, staff, pickups, families, denied = [] } = data;
  const loading   = !data.date;
  const counts    = useMemo(() => todayCounts(students, entries), [students, entries]);
  const curve     = useMemo(() => occupancy(entries, now), [entries, now]);
  const rooms     = useMemo(() => classrooms(students, entries), [students, entries]);
  const feed      = useMemo(() => activity(entries, food), [entries, food]);
  const birthdays = useMemo(() => birthdaysToday(students, today), [students, today]);
  const fed       = useMemo(() => childrenFed(food), [food]);

  const days = useMemo(() => {
    const point = (date, summary, isToday = false) => ({
      date, isToday,
      label: isToday ? "Today" : dayName(date, { weekday: "short" }),
      full:  dayName(date, { weekday: "long", day: "numeric", month: "short" }),
      // A day with no register (a Sunday, a holiday) is a gap, not a zero.
      attended: summary?.total ? summary.present + summary.late : null,
      late:     summary?.late ?? null,
      absent:   summary?.absent ?? null,
    });
    const count = (status) => entries.filter((e) => e.status === status).length;
    const todaySummary = entries && {
      total: entries.length, present: count("Present"), late: count("Late"), absent: count("Absent"),
    };
    return [...(week || []).map((d) => point(d.date, d.summary)), point(today, todaySummary, true)];
  }, [week, entries, today]);
  const weekFailed = week?.some((d) => d.failed);

  const onRefresh = () => { setRefreshing(true); refresh(); };

  return (
    <div className="ld-page">
      <div className="ld-root">
        <Hero
          name={(user?.name || "").trim().split(/\s+/)[0]}
          now={now} today={today} counts={counts} curve={curve} birthdays={birthdays}
          loading={loading} refreshing={refreshing} lastAt={lastAt} onRefresh={onRefresh}
        />

        {errors.length > 0 && (
          <div className="ld-error" role="status">
            <TriangleAlert size={16} strokeWidth={2} aria-hidden="true" />
            <span>Couldn&apos;t load: {errors.join(", ")}. Trying again every minute.</span>
          </div>
        )}

        <div className="ld-tiles">
          {seesStaff && (
            <StatTile
              icon={<UserCheck size={18} />} tone="info" label="Staff in today" loading={loading}
              value={staff && staff.present + staff.halfDay} of={staff?.total}
              note={staff ? `${staff.leave} on leave, ${staff.late} late` : "Staff attendance"}
              to="/staff/attendance/today"
            />
          )}
          <StatTile
            icon={<Utensils size={18} />} tone="success" label="Children fed" loading={loading}
            value={fed} of={counts?.attended} note="Meals logged today"
            to={seesMeals ? "/food-consumption" : undefined}
          />
          <StatTile
            icon={<Car size={18} />} tone="warning" label="Pickup requests" loading={loading}
            value={pickups} note="Waiting for parent approval"
            to={seesAttendance ? "/child-presence" : undefined}
          />
          {!denied.includes("families") && (
            <StatTile
              icon={<House size={18} />} tone="brand" label="Families" loading={loading}
              value={families} note={students ? `${students.length} children enrolled` : "Registered"}
            />
          )}
        </div>

        <div className="ld-grid">
          <div className="ld-col">
            <Panel title="Last 7 days" note={weekFailed ? "Some days couldn't be loaded" : "Children who came in"}>
              <div className="ld-week">
                {week && !loading ? <WeekChart days={days} /> : <Skeleton height="100%" radius={12} />}
              </div>
            </Panel>

            <Panel title="Classrooms" note="In today / enrolled">
              {loading ? <Skeleton lines={4} height={18} />
                : !rooms?.length ? (
                  <EmptyState
                    size="sm" icon={<ClipboardCheck size={28} strokeWidth={1.5} />}
                    title={rooms ? "No classes yet" : "Classrooms aren't available"}
                    description={rooms ? "Classes appear once children are enrolled." : "They'll return when attendance loads."}
                  />
                ) : (
                  <ul className="ld-rooms">
                    {rooms.map((r) => (
                      <li key={r.name}>
                        <span className="ld-room-name">{r.name}</span>
                        <span className="ld-room-count"><b>{r.attended}</b> / {r.enrolled}</span>
                        <span className="ld-meter ld-tone-brand" aria-hidden="true">
                          <i style={{ width: `${(r.attended / r.enrolled) * 100}%` }} />
                        </span>
                        <span className="ld-room-note">{r.inside} on site now</span>
                      </li>
                    ))}
                  </ul>
                )}
            </Panel>
          </div>

          <div className="ld-col">
            <div className="ld-actions">
              <QuickActionCard
                icon={<ClipboardCheck size={18} />} title="Take attendance"
                permission={{ routeKey: "attendance" }} onClick={() => navigate("/attendance")}
              />
              <QuickActionCard
                icon={<Megaphone size={18} />} title="Send notice"
                permission={{ routeKey: "notices" }} onClick={() => navigate("/notices")}
              />
              <QuickActionCard
                icon={<Utensils size={18} />} title="Log a meal"
                permission={{ routeKey: "food-consumption" }} onClick={() => navigate("/food-consumption")}
              />
              <QuickActionCard
                icon={<Car size={18} />} title="Authorise pickup"
                permission={{ routeKey: "pickup-authorization" }} onClick={() => navigate("/pickup-authorization")}
              />
            </div>

            <Panel title="Latest activity" className="ld-feed-panel">
              {loading ? <Skeleton lines={6} height={18} />
                : !feed.length ? (
                  <EmptyState
                    size="sm" icon={<Clock size={28} strokeWidth={1.5} />} title="Nothing yet today"
                    description="Arrivals, departures and meals show up here as they're logged."
                  />
                ) : (
                  <ol className="ld-feed">
                    {feed.map((item) => {
                      const { icon: Icon, tone, text } = ACTIVITY[item.kind];
                      return (
                        <li key={item.id}>
                          <span className={`ld-feed-icon ld-tone-${tone}`} aria-hidden="true"><Icon size={15} strokeWidth={2.2} /></span>
                          <span className="ld-feed-text">
                            <span><b>{item.name}</b> {text}</span>
                            {item.note && <small>{item.note}</small>}
                          </span>
                          <time dateTime={new Date(item.t).toISOString()}>{clock(item.t)}</time>
                        </li>
                      );
                    })}
                  </ol>
                )}
            </Panel>
          </div>
        </div>
      </div>
    </div>
  );
}
