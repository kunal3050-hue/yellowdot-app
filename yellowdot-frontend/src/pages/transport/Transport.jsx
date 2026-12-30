/**
 * Transport.jsx — Transport tracking on a computer
 * ─────────────────────────────────────────────────────────────────────
 * Opens on the live board: every route on one map (each in its colour, the
 * vans where their attendant's phone last was) and, beside it, the day's
 * trips grouped as Out now / Not out yet / Finished today. The open one shows
 * its stops in the order the van reaches them, with each child's status.
 *
 * Before any route exists it opens on the three steps to set one up.
 * "Routes & stops" (owners, admins, centre admins) is a second screen:
 * RoutesSetup.jsx. On a phone this page renders the attendant's trip screen,
 * staffMobile/screens/PhoneTransport.jsx.
 *
 * Saved on the server (/api/transport).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Phone } from "lucide-react";
import { useIsMobile } from "../../hooks/useIsMobile";
import { useNow } from "../../hooks/useNow";
import { Button, PageHeader, useToast } from "../../components/ui";
import FleetMap from "../../components/maps/FleetMap";
import transportService, { transportError } from "../../services/transportService";
import PhoneTransport from "../../staffMobile/screens/PhoneTransport";
import { avatarGradient, initials } from "../gateRegister/helpers";
import RoutesSetup from "./RoutesSetup";
import { DIRECTION, ago, distanceMeters, fmtClock, fmtDistance, fmtHM, riderLine, routeColor, tripProgress } from "./transportMeta";
import "./transport.css";

const LIVE_EVERY_MS = 15_000;
const QUIET_EVERY_MS = 45_000;

export default function Transport() {
  const isMobile = useIsMobile();
  const { show: toast } = useToast();

  const [meta, setMeta]     = useState(null);
  const [routes, setRoutes] = useState(null);
  const [day, setDay]       = useState(null);
  const [error, setError]   = useState("");
  const [setup, setSetup]   = useState(null);   // null = the board; { routeId } | { routeId: "new" } = Routes & stops

  const load = useCallback(async () => {
    setError("");
    try {
      const [m, r, d] = await Promise.all([transportService.meta(), transportService.routes(), transportService.trips()]);
      setMeta(m); setRoutes(r); setDay(d);
    } catch (e) { setError(transportError(e, "Could not open Transport.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const running = useMemo(() => (day?.trips || []).filter(t => t.status === "running"), [day]);

  // Keep the board moving: often while a van is out, now and then otherwise
  // (an attendant may start a trip at any time).
  useEffect(() => {
    if (isMobile || setup) return undefined;
    const id = setInterval(() => { transportService.trips().then(setDay).catch(() => {}); }, running.length ? LIVE_EVERY_MS : QUIET_EVERY_MS);
    return () => clearInterval(id);
  }, [isMobile, setup, running.length]);

  if (isMobile) {
    return <PhoneTransport meta={meta} routes={routes} trips={day?.trips} error={error} onRetry={load} onChanged={load} />;
  }

  const canEdit = !!meta?.can?.edit;

  if (setup && meta && routes) {
    return (
      <RoutesSetup
        meta={meta} routes={routes} openId={setup.routeId} toast={toast}
        onBack={() => { setSetup(null); load(); }}
        onChanged={load}
        onSchool={school => setMeta(m => ({ ...m, school }))}
      />
    );
  }

  if (error && !meta) {
    return (
      <div className="tr">
        <PageHeader title="Transport" />
        <div className="tr-error">{error} <Button size="xs" variant="ghost" onClick={load}>Try again</Button></div>
      </div>
    );
  }
  if (!meta || !routes || !day) {
    return <div className="tr"><PageHeader title="Transport" /><p className="tr-soft">Loading…</p></div>;
  }

  if (!routes.length) return <FirstTime canEdit={canEdit} onStart={() => setSetup({ routeId: "new" })} />;

  return <Board meta={meta} routes={routes} day={day} canEdit={canEdit} onSetup={() => setSetup({ routeId: routes[0]?.id || "new" })} onRefresh={load} />;
}

// ── Before any route exists ──────────────────────────────────────────────────

function FirstTime({ canEdit, onStart }) {
  const steps = [
    ["Name the van", "Vehicle number, driver and attendant with their phone numbers"],
    ["Place its stops on the map", "Click the map, or paste a location from Google Maps. Add pickup and drop times."],
    ["Put each child at their stop", "Their parents get the van's alerts from the first trip"],
  ];
  return (
    <div className="tr">
      <PageHeader title="Transport" />
      <section className="tr-hero">
        <div className="tr-hero-text">
          <h2>See every school van live,<br />and tell parents when it’s near.</h2>
          <p>Add each van’s route once. After that the attendant starts the trip on their phone, and parents follow it.</p>
          <ol className="tr-steps">
            {steps.map(([title, sub], i) => (
              <li key={title}><i>{i + 1}</i><div><b>{title}</b><small>{sub}</small></div></li>
            ))}
          </ol>
          {canEdit
            ? <button type="button" className="tr-btn tr-btn--main tr-hero-go" onClick={onStart}>Add your first route</button>
            : <p className="tr-soft">An owner or admin sets up the routes. Ask them to add your school’s vans.</p>}
        </div>
        <div className="tr-hero-art" aria-hidden="true">
          <svg viewBox="0 0 600 520" preserveAspectRatio="xMidYMid slice">
            <rect width="600" height="520" fill="#EEF2E6" />
            <path d="M420 0 C 395 160, 500 290, 470 520" stroke="#C9DDF0" strokeWidth="34" fill="none" />
            {Array.from({ length: 10 }, (_, i) => <line key={`h${i}`} x1="0" y1={i * 64 + 20} x2="600" y2={i * 64 - 30} stroke="#fff" strokeWidth={i % 4 ? 6 : 12} />)}
            {Array.from({ length: 9 }, (_, i) => <line key={`v${i}`} x1={i * 80 - 20} y1="0" x2={i * 80 + 40} y2="520" stroke="#fff" strokeWidth={i % 4 ? 6 : 12} />)}
            <polyline points="80,430 210,360 340,300 470,190 530,110" fill="none" stroke="#2563EB" strokeWidth="5" strokeLinecap="round" />
            {[[80, 430, 1], [210, 360, 2], [340, 300, 3]].map(([x, y, n]) => (
              <g key={n}><circle cx={x} cy={y} r="13" fill="#fff" stroke="#2563EB" strokeWidth="3" /><text x={x} y={y + 4.5} textAnchor="middle" fontSize="13" fontWeight="800" fill="#2563EB">{n}</text></g>
            ))}
            <rect x="482" y="88" width="96" height="30" rx="10" fill="#0F172A" /><text x="530" y="108" textAnchor="middle" fontSize="13" fontWeight="700" fill="#fff">🏫 School</text>
            <circle cx="340" cy="300" r="22" fill="#F4C400" stroke="#2563EB" strokeWidth="4" /><text x="340" y="307" textAnchor="middle" fontSize="19">🚌</text>
          </svg>
        </div>
      </section>
      <p className="tr-notes"><span>📱 Trips run from the staff app on the attendant’s phone</span><span>🔔 Parents are told: on the van · dropped · van about 5 min away</span></p>
    </div>
  );
}

// ── The live board ───────────────────────────────────────────────────────────

function Board({ meta, routes, day, canEdit, onSetup, onRefresh }) {
  const now = useNow(5_000);
  const [openKey, setOpenKey] = useState("");
  const [trails, setTrails] = useState({});

  const color = useMemo(() => new Map(routes.map((r, i) => [r.id, routeColor(i)])), [routes]);
  const routeById = useMemo(() => new Map(routes.map(r => [r.id, r])), [routes]);

  const trips = useMemo(() => day.trips || [], [day]);
  const out = useMemo(() => trips.filter(t => t.status === "running").sort((a, b) => String(a.startedAt).localeCompare(String(b.startedAt))), [trips]);
  const finished = useMemo(() => trips.filter(t => t.status !== "running" && t.date === day.today).sort((a, b) => String(b.endedAt).localeCompare(String(a.endedAt))), [trips, day.today]);
  const notOut = useMemo(() => routes
    .filter(r => !trips.some(t => t.routeId === r.id && (t.status === "running" || t.date === day.today)))
    .sort((a, b) => String(a.stops[0]?.pickupTime || "99").localeCompare(String(b.stops[0]?.pickupTime || "99"))), [routes, trips, day.today]);

  const items = useMemo(() => [
    ...out.map(t => ({ key: `trip:${t.id}`, trip: t, routeId: t.routeId })),
    ...notOut.map(r => ({ key: `route:${r.id}`, route: r, routeId: r.id })),
    ...finished.map(t => ({ key: `trip:${t.id}`, trip: t, routeId: t.routeId })),
  ], [out, notOut, finished]);
  const open = items.find(i => i.key === openKey) || items[0] || null;

  // The path each running van has taken, fetched again as it moves.
  const moving = out.map(t => `${t.id}@${t.lastLocation?.at || ""}`).join(",");
  useEffect(() => {
    out.forEach(t => {
      transportService.trip(t.id).then(full => setTrails(m => ({ ...m, [t.id]: full.trail || [] }))).catch(() => {});
    });
  }, [moving]); // eslint-disable-line react-hooks/exhaustive-deps

  const lines = useMemo(() => routes.map(r => {
    const trip = out.find(t => t.routeId === r.id);
    const order = new Map(r.stops.map((s, i) => [s.id, i + 1]));
    const done = trip ? new Set(tripProgress(trip).stops.filter(s => s.state === "past").map(s => s.stop.id)) : new Set();
    return {
      key: r.id,
      color: color.get(r.id),
      stops: r.stops.map(s => ({ ...s, order: order.get(s.id), on: done.has(s.id) })),
      van: trip?.lastLocation || null,
      trail: trip ? trails[trip.id] || [] : [],
      label: trip?.lastLocation ? `${r.name} · ${trip.stale ? `⚠ ${ago(trip.lastLocation.at, now)}` : ago(trip.lastLocation.at, now)}` : "",
      warn: !!trip?.stale,
    };
  }), [routes, out, trails, color, now]);

  const children = routes.reduce((n, r) => n + r.riders.length, 0);
  const today = new Date().toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });
  const fitKey = `${routes.map(r => r.id).join()}|${out.map(t => t.id).join()}|${meta.school ? "s" : ""}`;

  const group = (title, list, none) => (
    <>
      <h3 className="tr-group">{title} <span>{list.length}</span></h3>
      {!list.length && none && <p className="tr-soft tr-none">{none}</p>}
      {list.map(item => (
        <TripCard
          key={item.key} item={item} route={routeById.get(item.routeId)} color={color.get(item.routeId)} now={now}
          open={open?.key === item.key} onOpen={() => setOpenKey(item.key)} nearMeters={meta.nearStopMeters}
        />
      ))}
    </>
  );

  return (
    <div className="tr tr--board">
      <PageHeader
        title="Transport"
        subtitle={`${today} · ${routes.length} ${routes.length === 1 ? "route" : "routes"} · ${children} ${children === 1 ? "child" : "children"}`}
        onRefresh={onRefresh}
        actions={canEdit ? <button type="button" className="tr-btn" onClick={onSetup}>Routes &amp; stops</button> : undefined}
      />
      <div className="tr-board">
        <FleetMap lines={lines} school={meta.school} selected={open?.routeId || ""} onSelect={key => {
          const it = items.find(i => i.routeId === key);
          if (it) setOpenKey(it.key);
        }} fitKey={fitKey} ariaLabel="Map of the school vans">
          <div className="tr-legend">
            <b>{out.length ? `${out.length} ${out.length === 1 ? "van" : "vans"} out now` : "No van out right now"}</b>
            {routes.map(r => (
              <span key={r.id}><i style={{ background: color.get(r.id) }} />{r.name}{!out.some(t => t.routeId === r.id) ? <em> (not out)</em> : null}</span>
            ))}
            {!meta.school && canEdit && <button type="button" className="tr-link" onClick={onSetup}>Add the school to the map</button>}
          </div>
        </FleetMap>
        <aside className="tr-side" aria-label="Today's trips">
          {group("Out now", out.map(t => items.find(i => i.key === `trip:${t.id}`)), "No van is out. The attendant starts each trip on their phone.")}
          {group("Not out yet", notOut.map(r => items.find(i => i.key === `route:${r.id}`)))}
          {group("Finished today", finished.map(t => items.find(i => i.key === `trip:${t.id}`)))}
        </aside>
      </div>
    </div>
  );
}

function Face({ name }) {
  return <span className="tr-ava" style={{ background: avatarGradient(name) }} aria-hidden="true">{initials(name)}</span>;
}

function TripCard({ item, route, color, now, open, onOpen, nearMeters }) {
  const { trip } = item;
  const r = route || item.route || {};
  const name = trip?.routeName || r.name;

  let pill;
  let sub;
  let progress = null;
  if (trip) {
    progress = tripProgress(trip);
    const dir = DIRECTION[trip.direction]?.label || "";
    if (trip.status === "running") {
      pill = trip.stale
        ? <span className="tr-pill tr-pill--warn">Phone stopped · {trip.lastLocation ? ago(trip.lastLocation.at, now).replace(" ago", "") : "no position"}</span>
        : trip.lastLocation ? <span className="tr-pill tr-pill--live">Live · {ago(trip.lastLocation.at, now)}</span> : <span className="tr-pill tr-pill--wait">Waiting for position</span>;
      sub = `${[trip.vehicleNumber, dir].filter(Boolean).join(" · ")} · started ${fmtClock(trip.startedAt)}${trip.startedByName ? ` by ${trip.startedByName}` : ""}`;
    } else {
      pill = <span className="tr-pill tr-pill--done">Ended {fmtClock(trip.endedAt)}</span>;
      sub = `${[trip.vehicleNumber, dir].filter(Boolean).join(" · ")} · ${fmtClock(trip.startedAt)} – ${fmtClock(trip.endedAt)}`;
    }
  } else {
    const first = fmtHM(r.stops?.[0]?.pickupTime);
    pill = <span className="tr-pill tr-pill--wait">Not started</span>;
    sub = [r.vehicleNumber, first && `first pickup ${first}`, `${r.riders?.length || 0} ${r.riders?.length === 1 ? "child" : "children"}`].filter(Boolean).join(" · ");
  }

  const running = trip?.status === "running";
  const count = progress && (
    running
      ? trip.direction === "to_home"
        ? <><b>{progress.dropped} of {progress.total - progress.absent}</b> dropped home · {progress.onVan} on the van</>
        : <><b>{progress.onVan} of {progress.total - progress.absent}</b> on the van{progress.absent ? ` · ${progress.absent} not travelling` : ""}</>
      : <>{progress.dropped} dropped{progress.absent ? ` · ${progress.absent} not travelling` : ""}</>
  );
  const share = progress && progress.total - progress.absent > 0
    ? (trip.direction === "to_home" ? progress.dropped : progress.onVan + progress.dropped) / (progress.total - progress.absent)
    : 0;

  return (
    <article className={`tr-card${open ? " tr-card--open" : ""}`} style={{ "--tr-c": color }}>
      <button type="button" className="tr-card-head" onClick={onOpen} aria-expanded={open}>
        <span className="tr-bar" style={{ background: color }} />
        <span className="tr-card-main">
          <span className="tr-card-title"><b>{name}</b>{pill}</span>
          <small>{sub}</small>
          {running && <span className="tr-meter"><i style={{ width: `${Math.round(share * 100)}%` }} /></span>}
          {count && <small className="tr-count">{count}</small>}
        </span>
      </button>
      {open && (
        <div className="tr-card-body">
          {trip ? <TripStops trip={trip} progress={progress} nearMeters={nearMeters} /> : <RouteStops route={r} />}
          {(r.attendantPhone || r.driverPhone) && (
            <div className="tr-calls">
              {r.attendantPhone && <a className="tr-btn tr-call" href={`tel:${r.attendantPhone}`}><Phone size={16} /><span><small>Call attendant</small><b>{r.attendantName || r.attendantPhone}</b></span></a>}
              {r.driverPhone && <a className="tr-btn tr-call" href={`tel:${r.driverPhone}`}><Phone size={16} /><span><small>Call driver</small><b>{r.driverName || r.driverPhone}</b></span></a>}
            </div>
          )}
        </div>
      )}
    </article>
  );
}

function TripStops({ trip, progress, nearMeters }) {
  const home = trip.direction === "to_home";
  return (
    <ol className="tr-stops">
      {home && <li className="tr-stop tr-stop--past"><span className="tr-dot">🏫</span><div className="tr-stop-main"><div className="tr-stop-head"><b>School</b><small>left {fmtClock(trip.startedAt)}</small></div></div></li>}
      {progress.stops.map(g => {
        const d = g.state === "next" ? distanceMeters(trip.lastLocation, g.stop) : null;
        return (
          <li key={g.stop.id} className={`tr-stop tr-stop--${g.state}`}>
            <span className="tr-dot">{g.state === "past" ? "✓" : g.order}</span>
            <div className="tr-stop-main">
              <div className="tr-stop-head">
                <b>{g.stop.name}</b>
                {g.stop.time && <small>{home ? "Drop" : "Pickup"} {fmtHM(g.stop.time)}</small>}
                {g.state === "next" && d != null && (
                  <span className={`tr-pill ${d <= nearMeters ? "tr-pill--live" : "tr-pill--wait"}`}>{d <= nearMeters ? "Van is near" : "Next stop"} · {fmtDistance(d)}</span>
                )}
              </div>
              {!!g.riders.length && (
                <ul className="tr-kids">
                  {g.riders.map(k => {
                    const line = riderLine(k);
                    return <li key={k.studentId}><Face name={k.name} /><span><b>{k.name}</b><small className={`tr-tone--${line.tone}`}>{line.text}</small></span></li>;
                  })}
                </ul>
              )}
            </div>
          </li>
        );
      })}
      {!home && <li className={`tr-stop ${trip.status === "running" ? "tr-stop--upcoming" : "tr-stop--past"}`}><span className="tr-dot">🏫</span><div className="tr-stop-main"><div className="tr-stop-head"><b>School</b>{trip.status !== "running" && <small>reached {fmtClock(trip.endedAt)}</small>}</div></div></li>}
    </ol>
  );
}

function RouteStops({ route }) {
  return (
    <ol className="tr-stops">
      {(route.stops || []).map((s, i) => {
        const kids = (route.riders || []).filter(r => r.stopId === s.id);
        return (
          <li key={s.id} className="tr-stop tr-stop--upcoming">
            <span className="tr-dot">{i + 1}</span>
            <div className="tr-stop-main">
              <div className="tr-stop-head"><b>{s.name}</b>{(s.pickupTime || s.dropTime) && <small>{[s.pickupTime && `Pickup ${fmtHM(s.pickupTime)}`, s.dropTime && `drop ${fmtHM(s.dropTime)}`].filter(Boolean).join(" · ")}</small>}</div>
              {!!kids.length && (
                <ul className="tr-kids">
                  {kids.map(k => <li key={k.studentId}><Face name={k.name || k.studentId} /><span><b>{k.name || k.studentId}</b>{k.className && <small>{k.className}</small>}</span></li>)}
                </ul>
              )}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
