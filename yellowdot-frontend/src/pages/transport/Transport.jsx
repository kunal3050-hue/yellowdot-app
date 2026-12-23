/**
 * Transport.jsx — Transport tracking
 * ─────────────────────────────────────────────────────────────────────
 * Schools that run their own vans set up routes here (vehicle, driver and
 * attendant, the stops in order, which child gets on where) and watch the
 * day's trips: the van on the map where the attendant's phone last was, and
 * who is on board.
 *
 * Tabs: Today (trips, live) · Routes (set up). Owners, admins and centre
 * admins set routes up; teachers and reception see them and run trips.
 *
 * Saved on the server (/api/transport). On a phone this page renders
 * staffMobile/screens/PhoneTransport.jsx: the attendant's trip screen.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { Bus, Pencil, Plus, RefreshCw } from "lucide-react";
import { useIsMobile } from "../../hooks/useIsMobile";
import { PageShell, PageHeader, KpiRow, KpiCard, Tabs, Button, useToast } from "../../components/ui";
import transportService, { transportError } from "../../services/transportService";
import PhoneTransport from "../../staffMobile/screens/PhoneTransport";
import VanMap from "../../components/maps/VanMap";
import RouteEditor from "./RouteEditor";
import { DIRECTION, RIDER, ago, fmtClock, ridersByStop } from "./transportMeta";

const LIVE_EVERY_MS = 15_000;

export default function Transport() {
  const isMobile = useIsMobile();
  const { show: toast } = useToast();

  const [meta, setMeta]       = useState(null);
  const [routes, setRoutes]   = useState(null);
  const [day, setDay]         = useState(null);
  const [error, setError]     = useState("");
  const [tab, setTab]         = useState("today");
  const [editing, setEditing] = useState(null);     // a route, {} for a new one, or null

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

  // Keep the day's trips moving while one runs.
  useEffect(() => {
    if (isMobile || !running.length) return undefined;
    const id = setInterval(() => { transportService.trips().then(setDay).catch(() => {}); }, LIVE_EVERY_MS);
    return () => clearInterval(id);
  }, [isMobile, running.length]);

  if (isMobile) {
    return <PhoneTransport meta={meta} routes={routes} trips={day?.trips} error={error} onRetry={load} onChanged={load} />;
  }

  const header = <PageHeader title="Transport" tag="Daily Ops" subtitle="Van routes, and each trip live on the map for parents" onRefresh={load} />;
  if (error && !meta) {
    return <PageShell header={header}><div style={errorBox}>{error} <Button size="xs" variant="ghost" onClick={load}>Try again</Button></div></PageShell>;
  }

  const canEdit = !!meta?.can?.edit;
  const riders = (routes || []).reduce((n, r) => n + r.riders.length, 0);

  if (editing) {
    return (
      <PageShell header={header}>
        <RouteEditor
          route={editing} routes={routes || []} childList={meta?.children || []} canDelete={!!meta?.can?.delete} toast={toast}
          onClose={() => setEditing(null)}
          onSaved={() => { setEditing(null); load(); }}
        />
      </PageShell>
    );
  }

  return (
    <PageShell
      header={header}
      kpis={(
        <KpiRow maxWidth={760}>
          <KpiCard label="Routes" value={routes ? routes.length : "—"} loading={!routes} />
          <KpiCard label="Children riding" value={routes ? riders : "—"} loading={!routes} />
          <KpiCard label="Trips running now" value={day ? running.length : "—"} loading={!day} />
        </KpiRow>
      )}
    >
      <div style={{ marginBottom: 16 }}>
        <Tabs tabs={[{ id: "today", label: "Today" }, { id: "routes", label: "Routes" }]} activeTab={tab} onChange={setTab} />
      </div>

      {tab === "today"
        ? <TodayTrips day={day} routes={routes} onRefresh={load} />
        : <RouteList routes={routes} canEdit={canEdit} onEdit={setEditing} />}
    </PageShell>
  );
}

// ── Today ────────────────────────────────────────────────────────────────────

function TodayTrips({ day, routes, onRefresh }) {
  const [openId, setOpenId] = useState("");
  const [trip, setTrip] = useState(null);
  const trips = day?.trips || [];
  const shownId = openId || trips.find(t => t.status === "running")?.id || trips[0]?.id || "";
  const listed = trips.find(t => t.id === shownId);

  // The open trip with its trail; refreshed with the day while it runs.
  useEffect(() => {
    if (!shownId) return;
    transportService.trip(shownId).then(setTrip).catch(() => {});
  }, [shownId, listed?.lastLocation?.at, listed?.status]);

  if (!day) return <p style={muted}>Loading…</p>;
  if (!trips.length) {
    return (
      <div style={empty}>
        <Bus size={28} style={{ opacity: 0.6, marginBottom: 8 }} />
        <p style={{ margin: 0 }}>No trips today yet.</p>
        <p style={{ margin: "6px 0 0" }}>
          {routes?.length ? "The van's attendant starts a trip from Transport on the staff phone app." : "Set up a route under Routes first."}
        </p>
      </div>
    );
  }

  const shown = trip && trip.id === shownId ? trip : listed;
  return (
    <div style={{ display: "grid", gridTemplateColumns: "280px 1fr", gap: 16, alignItems: "start" }}>
      <div style={{ display: "grid", gap: 8 }}>
        {trips.map(t => {
          const on = t.riders.filter(r => r.status === "boarded").length;
          return (
            <button key={t.id} type="button" onClick={() => setOpenId(t.id)} style={{ ...tripCard, ...(t.id === shownId ? tripCardOn : null) }}>
              <span style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                <strong style={{ fontSize: 14 }}>{t.routeName}</strong>
                <span style={{ ...pill, ...(t.status === "running" ? (t.stale ? pillWarn : pillLive) : pillDone) }}>
                  {t.status === "running" ? (t.stale ? "Not updating" : "● Live") : "Done"}
                </span>
              </span>
              <span style={muted}>{DIRECTION[t.direction]?.emoji} {DIRECTION[t.direction]?.label} · started {fmtClock(t.startedAt)} by {t.startedByName || "—"}</span>
              <span style={muted}>
                {t.status === "running" ? `${on} on board · ${t.riders.filter(r => r.status === "dropped").length} dropped` : `Ended ${fmtClock(t.endedAt)}`}
                {t.date !== day.today ? ` · from ${t.date}` : ""}
              </span>
            </button>
          );
        })}
        <Button size="sm" variant="ghost" leftIcon={<RefreshCw size={14} />} onClick={onRefresh}>Refresh</Button>
      </div>

      {shown && <TripDetail trip={shown} />}
    </div>
  );
}

function TripDetail({ trip }) {
  const live = trip.status === "running";
  const groups = ridersByStop(trip.stops, trip.riders);
  return (
    <section style={panel}>
      <header style={{ display: "flex", alignItems: "baseline", gap: 10, marginBottom: 10, flexWrap: "wrap" }}>
        <strong style={{ fontSize: 16, color: "var(--yd-charcoal)" }}>{trip.routeName}</strong>
        <span style={muted}>{trip.vehicleNumber} · {DIRECTION[trip.direction]?.label}</span>
        <span style={{ flex: 1 }} />
        <span style={muted}>
          {live
            ? trip.lastLocation ? `Van position ${ago(trip.lastLocation.at)}${trip.stale ? " — the attendant's phone has stopped sending" : ""}` : "Waiting for the attendant's phone to send a position"
            : `Ended ${fmtClock(trip.endedAt)} by ${trip.endedByName || "—"}`}
        </span>
      </header>
      <VanMap
        stops={trip.stops} van={live ? trip.lastLocation : null} trail={trip.trail || []}
        fitKey={trip.id} follow={live} height={360} ariaLabel={`Map of ${trip.routeName}`}
      />
      <div style={{ display: "grid", gap: 10, marginTop: 14 }}>
        {groups.map(g => (
          <div key={g.stop.id || "none"}>
            <div style={{ fontSize: 13, fontWeight: 700, color: "var(--yd-charcoal)", marginBottom: 4 }}>
              {g.order ? `${g.order}. ` : ""}{g.stop.name}{g.stop.time ? <span style={muted}> · {g.stop.time}</span> : null}
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {g.riders.map(r => (
                <span key={r.studentId} style={{ ...riderChip, borderColor: RIDER[r.status]?.color, color: RIDER[r.status]?.color }}>
                  {r.name} · {RIDER[r.status]?.label}{r.at ? ` ${fmtClock(r.at)}` : ""}
                </span>
              ))}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

// ── Routes ───────────────────────────────────────────────────────────────────

function RouteList({ routes, canEdit, onEdit }) {
  if (!routes) return <p style={muted}>Loading…</p>;
  return (
    <>
      {canEdit && (
        <div style={{ display: "flex", justifyContent: "flex-end", marginBottom: 12 }}>
          <Button size="sm" variant="primary" leftIcon={<Plus size={14} />} onClick={() => onEdit({})}>New route</Button>
        </div>
      )}
      {!routes.length ? (
        <div style={empty}>
          <Bus size={28} style={{ opacity: 0.6, marginBottom: 8 }} />
          <p style={{ margin: 0 }}>No van routes yet.</p>
          <p style={{ margin: "6px 0 0" }}>{canEdit ? "Add a route with its stops and the children who ride it." : "An admin can add routes on a computer."}</p>
        </div>
      ) : (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(320px, 1fr))", gap: 12 }}>
          {routes.map(r => (
            <section key={r.id} style={panel}>
              <header style={{ display: "flex", alignItems: "flex-start", gap: 8 }}>
                <div style={{ flex: 1 }}>
                  <strong style={{ fontSize: 15, color: "var(--yd-charcoal)" }}>{r.name}</strong>
                  <div style={muted}>{[r.vehicleNumber, r.driverName && `Driver ${r.driverName}`, r.attendantName && `Attendant ${r.attendantName}`].filter(Boolean).join(" · ") || "No vehicle details"}</div>
                </div>
                {canEdit && <Button size="xs" variant="ghost" leftIcon={<Pencil size={13} />} onClick={() => onEdit(r)}>Edit</Button>}
              </header>
              <ol style={{ margin: "10px 0 0", paddingLeft: 20, fontSize: 13, color: "var(--yd-text)" }}>
                {r.stops.map(s => {
                  const kids = r.riders.filter(x => x.stopId === s.id);
                  return (
                    <li key={s.id} style={{ marginBottom: 4 }}>
                      <strong>{s.name}</strong>
                      <span style={muted}> · {s.pickupTime || "—"} / {s.dropTime || "—"}{s.lat == null ? " · no map position" : ""}</span>
                      {kids.length > 0 && <div style={muted}>{kids.map(k => k.name).join(", ")}</div>}
                    </li>
                  );
                })}
              </ol>
              <div style={{ ...muted, marginTop: 8 }}>{r.riders.length} {r.riders.length === 1 ? "child" : "children"} · {r.stops.length} {r.stops.length === 1 ? "stop" : "stops"}</div>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

const muted    = { color: "var(--yd-text-muted)", fontSize: 12 };
const errorBox = { background: "var(--yd-danger-soft)", color: "var(--yd-danger)", border: "1px solid var(--yd-danger-border)", borderRadius: 10, padding: "10px 14px", marginBottom: 16, fontSize: 13 };
const empty    = { textAlign: "center", padding: "48px 16px", color: "var(--yd-text-muted)", border: "1.5px dashed var(--yd-border)", borderRadius: 14, fontSize: 14 };
const panel    = { border: "1px solid var(--yd-border)", borderRadius: 12, padding: 14, background: "var(--yd-surface)" };
const tripCard = { display: "grid", gap: 3, textAlign: "left", padding: "10px 12px", borderRadius: 12, border: "1px solid var(--yd-border)", background: "var(--yd-surface)", cursor: "pointer", font: "inherit", color: "var(--yd-charcoal)" };
const tripCardOn = { borderColor: "var(--yd-yellow)", background: "var(--yd-yellow-50, #FFF9E6)" };
const pill     = { fontSize: 11, fontWeight: 700, padding: "2px 8px", borderRadius: 999, whiteSpace: "nowrap" };
const pillLive = { background: "var(--yd-success-soft, #dcfce7)", color: "var(--yd-success)" };
const pillWarn = { background: "var(--yd-warning-soft, #fef3c7)", color: "var(--yd-warning, #B45309)" };
const pillDone = { background: "var(--yd-soft)", color: "var(--yd-text-muted)" };
const riderChip = { fontSize: 12, fontWeight: 600, padding: "3px 10px", borderRadius: 999, border: "1.5px solid", background: "var(--yd-surface)" };
