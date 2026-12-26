/**
 * PhoneTransport.jsx — Transport as a phone screen: the van attendant runs a
 * trip. Pick the route and the way (to school / home), start, and while the
 * screen is open the phone sends its position every 15 seconds and stays
 * awake. Each child is marked on or off the van; parents are told.
 *
 * A web app cannot send its position from a locked phone, so the screen says
 * so plainly and asks to stay open. pages/transport/Transport.jsx owns the
 * day's data; the open trip is loaded and changed here.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Bus, CheckCircle2, MapPin, Undo2 } from "lucide-react";
import { Chip, Empty, GhostList, PhoneTools, Problem } from "../components/PhoneUI";
import { useTranslation } from "react-i18next";
import transportService, { transportError } from "../../services/transportService";
import VanMap from "../../components/maps/VanMap";
import { fmtClock, ridersByStop } from "../../pages/transport/transportMeta";

const SEND_EVERY_MS = 15_000;

export default function PhoneTransport({ meta, routes, trips, error, onRetry, onChanged }) {
  const { t } = useTranslation("staff");
  const [openId, setOpenId] = useState("");

  if (error) return <div className="pu"><Problem text={error} onRetry={onRetry} /></div>;
  if (!meta || !routes || !trips) return <div className="pu"><GhostList /></div>;
  if (openId) return <TripScreen tripId={openId} onClose={() => { setOpenId(""); onChanged(); }} />;
  return <StartScreen meta={meta} routes={routes} trips={trips} onOpen={setOpenId} t={t} />;
}

// ── Pick a route and start ───────────────────────────────────────────────────

function StartScreen({ meta, routes, trips, onOpen, t }) {
  const running = trips.filter(x => x.status === "running");
  const free = routes.filter(r => r.riders.length && !running.some(x => x.routeId === r.id));
  const [routeId, setRouteId] = useState("");
  const [direction, setDirection] = useState(() => (new Date().getHours() < 11 ? "to_school" : "to_home"));
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const picked = free.find(r => r.id === routeId) || free[0];

  const start = async () => {
    if (!picked) return;
    setBusy(true); setProblem("");
    try { const trip = await transportService.startTrip(picked.id, direction); onOpen(trip.id); }
    catch (e) { setProblem(transportError(e, t("transport.startFailed"))); }
    finally { setBusy(false); }
  };

  return (
    <div className="pu">
      {running.length > 0 && (
        <>
          <p className="pu-group">{t("transport.running")}</p>
          <ul className="pu-list">
            {running.map(x => (
              <li key={x.id} className="pu-row">
                <button type="button" className="pu-open" onClick={() => onOpen(x.id)}>
                  <span className="pu-ava" aria-hidden="true" style={{ background: "var(--yd-yellow-light)" }}>🚌</span>
                  <span className="pu-info">
                    <span className="pu-name">{x.routeName}</span>
                    <span className="pu-meta">{t(`transport.dir.${x.direction}`)} · {t("transport.startedBy", { name: x.startedByName || "—", time: fmtClock(x.startedAt) })}</span>
                  </span>
                </button>
                <button type="button" className="pu-act pu-act--in pu-act--end" onClick={() => onOpen(x.id)}>{t("transport.open")}</button>
              </li>
            ))}
          </ul>
        </>
      )}

      {!routes.length ? (
        <Empty><Bus size={28} style={{ opacity: 0.6 }} /><p>{t("transport.noRoutes")}</p><p>{t("transport.setUpOnComputer")}</p></Empty>
      ) : !meta.can.run ? (
        <Empty><p>{t("transport.cannotRun")}</p></Empty>
      ) : !free.length ? (
        running.length ? null : <Empty><p>{t("transport.noFreeRoutes")}</p></Empty>
      ) : (
        <>
          <p className="pu-group">{t("transport.startTrip")}</p>
          <PhoneTools>
            {free.map(r => <Chip key={r.id} label={r.name} active={picked?.id === r.id} onClick={() => setRouteId(r.id)} />)}
          </PhoneTools>
          <div className="pu-body" style={{ display: "grid", gap: 12, paddingTop: 12 }}>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
              {["to_school", "to_home"].map(d => (
                <button key={d} type="button" aria-pressed={direction === d} onClick={() => setDirection(d)} style={{ ...dirBtn, ...(direction === d ? dirBtnOn : null) }}>
                  {d === "to_school" ? "🏫" : "🏠"} {t(`transport.dir.${d}`)}
                </button>
              ))}
            </div>
            {picked && (
              <p className="pu-meta" style={{ whiteSpace: "normal", margin: 0 }}>
                {t("transport.routeSummary", { stops: picked.stops.length, children: picked.riders.length })}
                {picked.vehicleNumber ? ` · ${picked.vehicleNumber}` : ""}
              </p>
            )}
            {problem && <p className="pu-note pu-note--bad" style={{ margin: 0 }}>{problem}</p>}
            <button type="button" className="pu-act pu-act--in" style={bigBtn} disabled={busy} onClick={start}>
              {busy ? "…" : t("transport.start")}
            </button>
            <p className="pu-meta" style={{ whiteSpace: "normal", margin: 0 }}>{t("transport.keepOpenHint")}</p>
          </div>
        </>
      )}
    </div>
  );
}

// ── The running trip ─────────────────────────────────────────────────────────

function TripScreen({ tripId, onClose }) {
  const { t } = useTranslation("staff");
  const [trip, setTrip] = useState(null);
  const [problem, setProblem] = useState("");
  const [busyId, setBusyId] = useState("");
  const [gps, setGps] = useState({ state: "starting", at: null, error: "" });
  const [now, setNow] = useState(() => Date.now());
  const lastSent = useRef(0);
  const sending = useRef(false);

  const load = useCallback(async () => {
    try { setTrip(await transportService.trip(tripId)); setProblem(""); }
    catch (e) { setProblem(transportError(e, t("transport.loadFailed"))); }
  }, [tripId, t]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const running = trip?.status === "running";

  // Send the phone's position while the trip runs and this screen is open.
  useEffect(() => {
    if (!running) return undefined;
    if (!("geolocation" in navigator)) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- reports a missing device feature once
      setGps({ state: "error", at: null, error: t("transport.gpsMissing") });
      return undefined;
    }
    const send = async pos => {
      const now = Date.now();
      // A little under the timer, so its own tick is never skipped as too soon.
      if (sending.current || now - lastSent.current < SEND_EVERY_MS - 3000) return;
      sending.current = true;
      lastSent.current = now;
      try {
        await transportService.sendLocation(tripId, { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy });
        setGps({ state: "ok", at: new Date().toISOString(), error: "", lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy });
      } catch (e) {
        if (e?.response?.data?.code === "TRIP_ENDED") load();
        setGps(g => ({ ...g, state: "offline", error: t("transport.sendFailed") }));
      } finally { sending.current = false; }
    };
    const watch = navigator.geolocation.watchPosition(send, err => {
      setGps(g => ({ ...g, state: "error", error: err.code === 1 ? t("transport.gpsDenied") : t("transport.gpsWaiting") }));
    }, { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 });
    // watchPosition only fires on movement; a van waiting at a stop still reports in.
    const again = setInterval(() => navigator.geolocation.getCurrentPosition(send, () => {}, { enableHighAccuracy: true, maximumAge: 10000, timeout: 20000 }), SEND_EVERY_MS);
    return () => { navigator.geolocation.clearWatch(watch); clearInterval(again); };
  }, [running, tripId, load, t]);

  // Keep the screen awake while the trip runs (the browser drops the lock when hidden).
  useEffect(() => {
    if (!running || !("wakeLock" in navigator)) return undefined;
    let lock = null;
    const take = () => { if (document.visibilityState === "visible") navigator.wakeLock.request("screen").then(l => { lock = l; }).catch(() => {}); };
    take();
    document.addEventListener("visibilitychange", take);
    return () => { document.removeEventListener("visibilitychange", take); lock?.release().catch(() => {}); };
  }, [running]);

  // "sent 12 s ago" keeps counting.
  useEffect(() => { const id = setInterval(() => setNow(Date.now()), 5000); return () => clearInterval(id); }, []);

  const mark = async (studentId, status) => {
    setBusyId(studentId);
    try { setTrip(await transportService.setRider(tripId, studentId, status)); }
    catch (e) { setProblem(transportError(e)); }
    finally { setBusyId(""); }
  };

  const end = async () => {
    if (!window.confirm(trip.direction === "to_school" ? t("transport.confirmEndSchool") : t("transport.confirmEndHome"))) return;
    try { setTrip(await transportService.endTrip(tripId)); }
    catch (e) {
      if (e?.response?.data?.code === "CHILDREN_ON_BOARD") {
        if (window.confirm(`${transportError(e)}\n\n${t("transport.endAnyway")}`)) {
          try { setTrip(await transportService.endTrip(tripId, true)); } catch (e2) { setProblem(transportError(e2)); }
        }
      } else setProblem(transportError(e));
    }
  };

  if (!trip) return <div className="pu">{problem ? <Problem text={problem} onRetry={load} /> : <GhostList />}</div>;

  const groups = ridersByStop(trip.stops, trip.riders);
  const counts = { boarded: 0, dropped: 0, waiting: 0, absent: 0 };
  trip.riders.forEach(r => { counts[r.status] += 1; });
  const toSchool = trip.direction === "to_school";
  const van = gps.lat != null ? { lat: gps.lat, lng: gps.lng, accuracy: gps.accuracy } : trip.lastLocation;

  return (
    <div className="pu">
      <div className="pu-body" style={{ paddingTop: 10 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <b style={{ flex: 1 }}>{trip.routeName} · {t(`transport.dir.${trip.direction}`)}</b>
          <button type="button" className="pu-more" onClick={onClose} aria-label={t("transport.back")}>{t("transport.back")}</button>
        </div>
        {running ? (
          <p className={`pu-note ${gps.state === "ok" ? "pu-note--good" : gps.state === "starting" ? "pu-note--wait" : "pu-note--bad"}`} style={{ margin: "6px 0 0" }}>
            <MapPin size={13} style={{ verticalAlign: -2 }} />{" "}
            {gps.state === "ok" ? t("transport.sharing", { sec: Math.max(0, Math.round((now - new Date(gps.at).getTime()) / 1000)) }) : gps.state === "starting" ? t("transport.gpsWaiting") : gps.error}
          </p>
        ) : (
          <p className="pu-note pu-note--good" style={{ margin: "6px 0 0" }}><CheckCircle2 size={13} style={{ verticalAlign: -2 }} /> {t("transport.ended", { time: fmtClock(trip.endedAt) })}</p>
        )}
        {running && <p className="pu-meta" style={{ whiteSpace: "normal", margin: "4px 0 0" }}>{t("transport.keepOpen")}</p>}
        <p className="pu-meta" style={{ margin: "4px 0 0" }}>
          {t("transport.counts", { onBoard: counts.boarded, dropped: counts.dropped, waiting: counts.waiting, absent: counts.absent })}
        </p>
      </div>

      <div style={{ padding: "0 16px 8px" }}>
        <VanMap stops={trip.stops} van={running ? van : null} fitKey={trip.id} follow={running} height={190} ariaLabel={trip.routeName} />
      </div>

      {problem && <p className="pu-note pu-note--bad" style={{ padding: "0 16px" }}>{problem}</p>}

      <ul className="pu-list">
        {groups.map(g => [
          <li key={`h-${g.stop.id}`} className="pu-group">{g.order ? `${g.order}. ` : ""}{g.stop.name}{g.stop.time ? ` · ${g.stop.time}` : ""}</li>,
          ...g.riders.map(r => (
            <li key={r.studentId} className="pu-row">
              <div className="pu-open" style={{ cursor: "default" }}>
                <span className="pu-info">
                  <span className="pu-name">{r.name}</span>
                  <span className={`pu-meta pu-note ${r.status === "dropped" ? "pu-note--good" : r.status === "boarded" ? "pu-note--wait" : r.status === "absent" ? "pu-note--bad" : ""}`}>
                    {t(`transport.status.${r.status}`)}{r.at ? ` · ${fmtClock(r.at)}` : ""}
                  </span>
                </span>
              </div>
              {running && (busyId === r.studentId ? <span className="pu-busy" /> : (
                <RiderActions rider={r} toSchool={toSchool} t={t} onMark={s => mark(r.studentId, s)} />
              ))}
            </li>
          )),
        ])}
      </ul>

      {running && (
        <div className="pu-body" style={{ paddingTop: 12, paddingBottom: 24 }}>
          <button type="button" className="pu-act pu-act--out" style={bigBtn} onClick={end}>
            {toSchool ? t("transport.endAtSchool") : t("transport.endTrip")}
          </button>
        </div>
      )}
    </div>
  );
}

function RiderActions({ rider, toSchool, t, onMark }) {
  const undo = (
    <button type="button" className="pu-more" aria-label={t("transport.undo")} title={t("transport.undo")} onClick={() => onMark("waiting")}><Undo2 size={16} /></button>
  );
  if (rider.status === "waiting") {
    return (
      <span style={{ display: "flex", gap: 6, marginRight: 12 }}>
        <button type="button" className="pu-act pu-act--plain" onClick={() => onMark("absent")}>{t("transport.absent")}</button>
        <button type="button" className="pu-act pu-act--in" onClick={() => onMark("boarded")}>{t("transport.boarded")}</button>
      </span>
    );
  }
  if (rider.status === "boarded" && !toSchool) {
    return (
      <span style={{ display: "flex", gap: 6, alignItems: "center", marginRight: 12 }}>
        {undo}
        <button type="button" className="pu-act pu-act--out" onClick={() => onMark("dropped")}>{t("transport.dropped")}</button>
      </span>
    );
  }
  return <span style={{ marginRight: 12 }}>{undo}</span>;
}

const bigBtn  = { width: "100%", height: 48, fontSize: 16, fontWeight: 700, borderRadius: 24, border: "none" };
const dirBtn  = { height: 48, borderRadius: 14, border: "1.5px solid var(--yd-border)", background: "var(--yd-surface)", font: "inherit", fontWeight: 600, color: "var(--yd-charcoal)", cursor: "pointer" };
const dirBtnOn = { borderColor: "var(--yd-yellow)", background: "var(--yd-yellow-light)" };
