/**
 * Transport.jsx — Parent Module · My child's van
 * ────────────────────────────────────────────────────────────────────────────
 * The school van the child rides: the route, the child's stop and its times,
 * the driver and attendant to call, and today's trip. While a trip runs the
 * van shows on a map where the attendant's phone last was, refreshed every
 * 15 seconds, with the child's status (waiting, on the van, dropped).
 *
 * Reads /api/parent/transport (ownership-scoped: never another child's name
 * or stop). Theme tokens only.
 */
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import useParentProfile from "../hooks/useParentProfile";
import { getTransport } from "../services/parentService";
import { colors, spacing, radius, shadows, typography } from "../theme";
import VanMap from "../../../components/maps/VanMap";
import { fmtClock } from "../../../pages/transport/transportMeta";
import { useTranslation } from "react-i18next";
import i18n from "../../../i18n";

const LIVE_EVERY_MS = 15_000;
const errorText = (e, fallback) => e?.response?.data?.error || e?.message || fallback;

function Card({ children, style }) {
  return (
    <div style={{
      background: colors.surface.card, borderRadius: radius.card, boxShadow: shadows.card,
      border: `1px solid ${colors.surface.border}`, padding: spacing.lg, ...style,
    }}>{children}</div>
  );
}

function Pill({ selected, onClick, children }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={selected} style={{
      padding: `${spacing.xs}px ${spacing.md}px`, borderRadius: radius.pill, cursor: "pointer", fontSize: 14, minHeight: 40,
      border: `1.5px solid ${selected ? colors.yellow500 : colors.surface.border}`,
      background: selected ? colors.yellow100 : colors.surface.card,
      color: selected ? colors.text.onYellow : colors.text.secondary, fontWeight: selected ? 700 : 500,
    }}>{children}</button>
  );
}

function Person({ role, name, phone }) {
  if (!name && !phone) return null;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: spacing.sm, padding: `${spacing.xs}px 0` }}>
      <div style={{ flex: 1, minWidth: 0 }}>
        <div style={{ ...typography.caption, color: colors.text.muted }}>{role}</div>
        <div style={{ fontWeight: 600, color: colors.text.primary }}>{name || "—"}</div>
      </div>
      {phone && (
        <a href={`tel:${phone.replace(/[^\d+]/g, "")}`} style={{
          padding: `${spacing.xs}px ${spacing.md}px`, borderRadius: radius.pill, background: colors.yellow100,
          color: colors.text.onYellow, fontWeight: 700, fontSize: 14, textDecoration: "none", minHeight: 36, display: "flex", alignItems: "center",
        }}>📞 {i18n.t("parent:transport.call")}</a>
      )}
    </div>
  );
}

export default function Transport() {
  const { t } = useTranslation("parent");
  const { children, loading: profileLoading } = useParentProfile();
  const [params] = useSearchParams();
  const [activeId, setActiveId] = useState(params.get("child") || null);
  const [data, setData]         = useState(null);
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState("");
  const [now, setNow]           = useState(() => Date.now());

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- picks the first child once the profile has loaded
    if (!activeId && children.length) setActiveId(children[0].studentId);
  }, [children, activeId]);

  const load = useCallback(async (quiet = false) => {
    if (!activeId) return;
    if (!quiet) { setLoading(true); setError(""); }
    try { setData(await getTransport(activeId)); setError(""); }
    catch (e) { if (!quiet) setError(errorText(e, i18n.t("parent:transport.loadFailed"))); }
    finally { if (!quiet) setLoading(false); }
  }, [activeId]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  // While the van runs, follow it.
  const live = data?.trip?.status === "running";
  useEffect(() => {
    if (!live) return undefined;
    const id = setInterval(() => load(true), LIVE_EVERY_MS);
    const clock = setInterval(() => setNow(Date.now()), 5000);
    return () => { clearInterval(id); clearInterval(clock); };
  }, [live, load]);

  const child = children.find(c => c.studentId === activeId);
  const first = child?.studentName ? child.studentName.split(" ")[0] : t("medication.yourChild");
  const route = data?.route;
  const trip = data?.trip;
  const stop = route?.stop;

  return (
    <div style={{ padding: spacing.lg, display: "flex", flexDirection: "column", gap: spacing.lg }}>
      <header style={{ padding: `${spacing.xs}px ${spacing.xs}px 0` }}>
        <h1 style={{ ...typography.h1, color: colors.text.primary, margin: 0 }}>{t("transport.title")}</h1>
        <p style={{ ...typography.caption, color: colors.text.muted, margin: `${spacing.xs}px 0 0` }}>
          {t("transport.subtitle", { name: first })} 🚌
        </p>
      </header>

      {children.length > 1 && (
        <div style={{ display: "flex", gap: spacing.xs, flexWrap: "wrap" }}>
          {children.map(c => (
            <Pill key={c.studentId} selected={c.studentId === activeId} onClick={() => setActiveId(c.studentId)}>
              {(c.studentName || c.studentId).split(" ")[0]}
            </Pill>
          ))}
        </div>
      )}

      {error && (
        <div role="alert" style={{ padding: spacing.md, borderRadius: radius.lg, background: colors.dangerSoft, border: `1px solid ${colors.dangerBorder}`, color: colors.dangerStrong, fontSize: 14 }}>
          {error} <button onClick={() => load()} style={{ background: "none", border: "none", color: colors.text.secondary, fontWeight: 600, cursor: "pointer" }}>{t("common:actions.retry")}</button>
        </div>
      )}

      {!profileLoading && !children.length ? (
        <Card style={{ textAlign: "center" }}><p style={{ ...typography.body, color: colors.text.muted, margin: 0 }}>{t("transport.noChildren")}</p></Card>
      ) : loading && !data ? (
        <div style={{ height: 160, borderRadius: radius.card, background: colors.gray100 }} />
      ) : data && !route ? (
        <Card style={{ textAlign: "center" }}>
          <div style={{ fontSize: 32 }} aria-hidden="true">🚌</div>
          <p style={{ ...typography.body, color: colors.text.muted, margin: `${spacing.sm}px 0 0` }}>{t("transport.noRoute", { name: first })}</p>
        </Card>
      ) : data && (
        <>
          <TripCard trip={trip} stop={stop} first={first} t={t} />

          {live && (
            <Card style={{ padding: spacing.sm }}>
              <VanMap
                stops={stop && stop.lat != null ? [{ ...stop, mine: true, order: "★" }] : []}
                van={trip.lastLocation} school={data.school} fitKey={`${trip.id}-${trip.lastLocation ? "v" : "n"}`} follow height={300}
                ariaLabel={t("transport.mapLabel")}
              />
              <p style={{ ...typography.caption, color: trip.stale ? colors.warningStrong : colors.text.muted, margin: `${spacing.sm}px ${spacing.xs}px 0` }}>
                {!trip.lastLocation ? t("transport.noPosition")
                  : trip.stale ? t("transport.stale", { time: fmtClock(trip.lastLocation.at) })
                  : t("transport.updated", { sec: Math.max(0, Math.round((now - new Date(trip.lastLocation.at).getTime()) / 1000)) })}
              </p>
            </Card>
          )}

          <Card>
            <div style={{ fontWeight: 700, color: colors.text.primary, fontSize: 16 }}>{route.name}</div>
            {route.vehicleNumber && <div style={{ ...typography.caption, color: colors.text.muted }}>{route.vehicleNumber}</div>}
            {stop && (
              <div style={{ marginTop: spacing.md, padding: spacing.md, borderRadius: radius.lg, background: colors.yellow100 }}>
                <div style={{ ...typography.caption, color: colors.text.muted }}>{t("transport.yourStop")}</div>
                <div style={{ fontWeight: 700, color: colors.text.onYellow }}>{stop.name}</div>
                {stop.landmark && <div style={{ ...typography.caption, color: colors.text.secondary }}>{stop.landmark}</div>}
                <div style={{ display: "flex", gap: spacing.lg, marginTop: spacing.xs, fontSize: 14, color: colors.text.secondary }}>
                  {stop.pickupTime && <span>🏫 {t("transport.pickup", { time: stop.pickupTime })}</span>}
                  {stop.dropTime && <span>🏠 {t("transport.drop", { time: stop.dropTime })}</span>}
                </div>
              </div>
            )}
            <div style={{ marginTop: spacing.md }}>
              <Person role={t("transport.driver")} name={route.driverName} phone={route.driverPhone} />
              <Person role={t("transport.attendant")} name={route.attendantName} phone={route.attendantPhone} />
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

function TripCard({ trip, stop, first, t }) {
  if (!trip) {
    return (
      <Card style={{ display: "flex", alignItems: "center", gap: spacing.md }}>
        <div style={{ fontSize: 28 }} aria-hidden="true">🅿️</div>
        <div style={{ color: colors.text.muted }}>{t("transport.noTrip")}</div>
      </Card>
    );
  }
  const toSchool = trip.direction === "to_school";
  const running = trip.status === "running";
  const at = trip.childAt ? fmtClock(trip.childAt) : "";
  let emoji = "🚌";
  let line;
  let tone = { bg: colors.infoSoft, fg: colors.infoStrong };
  if (trip.childStatus === "absent") {
    emoji = "➖"; line = t("transport.state.absent", { name: first }); tone = { bg: colors.gray100, fg: colors.text.secondary };
  } else if (trip.childStatus === "dropped") {
    emoji = toSchool ? "🏫" : "🏠";
    line = toSchool ? t("transport.state.atSchool", { name: first, time: at }) : t("transport.state.droppedHome", { name: first, stop: stop?.name || "", time: at });
    tone = { bg: colors.successSoft, fg: colors.successStrong };
  } else if (trip.childStatus === "boarded") {
    line = toSchool ? t("transport.state.onWayToSchool", { name: first, time: at }) : t("transport.state.onWayHome", { name: first, time: at });
  } else if (running) {
    line = toSchool
      ? (trip.nearNotified ? t("transport.state.nearStop", { stop: stop?.name || "" }) : t("transport.state.comingToStop", { stop: stop?.name || "" }))
      : t("transport.state.waitingAtSchool", { name: first });
    tone = { bg: colors.yellow100, fg: colors.text.onYellow };
  } else {
    line = t("transport.state.tripEnded", { time: fmtClock(trip.endedAt) });
    tone = { bg: colors.gray100, fg: colors.text.secondary };
  }
  return (
    <Card style={{ display: "flex", alignItems: "center", gap: spacing.md, background: tone.bg, borderColor: "transparent" }}>
      <div style={{ fontSize: 30 }} aria-hidden="true">{emoji}</div>
      <div style={{ flex: 1 }}>
        <div style={{ fontWeight: 700, color: tone.fg, fontSize: 16 }}>{line}</div>
        <div style={{ ...typography.caption, color: colors.text.muted, marginTop: 2 }}>
          {running ? `● ${t("transport.live")} · ` : ""}{toSchool ? t("transport.dir.to_school") : t("transport.dir.to_home")}
        </div>
      </div>
    </Card>
  );
}
