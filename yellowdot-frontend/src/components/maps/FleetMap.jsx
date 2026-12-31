/**
 * FleetMap.jsx — every van route on one Leaflet map: the staff Transport
 * board and the Routes & stops editor.
 * ─────────────────────────────────────────────────────────────────────
 * Each route is drawn in its own colour: its stops numbered in order, a dotted
 * line through them to the school, the path the van has taken (solid) and the
 * van itself with a label. The open route is drawn on top; the others fade.
 *
 * Props:
 *   lines     [{ key, color, stops: [{ id, name, lat, lng, order }], van, trail, label, warn }]
 *   school    { lat, lng } | null
 *   selected  key of the open route
 *   onSelect  (key) => void — a click on a route's van or stop
 *   onPick    ({ lat, lng }) => void — when set, a click on the map reports where
 *   hint      text shown over the map (placing a stop)
 *   fitKey    change it to fit the view to everything again
 *   children  overlays (legend), drawn over the map
 *
 * Leaflet drives the DOM itself, so it is wrapped imperatively: one map per
 * mount, layers redrawn when the props change. Tiles from OpenStreetMap.
 */
import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

const DEFAULT_CENTER = [19.033, 73.0297];   // Navi Mumbai, until there is anything to show
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const hasPoint = p => p && Number.isFinite(p.lat) && Number.isFinite(p.lng);

const stopIcon = (n, color, on) => L.divIcon({
  className: "",
  iconSize: [26, 26],
  iconAnchor: [13, 13],
  html: `<div style="width:26px;height:26px;box-sizing:border-box;border-radius:50%;background:${on ? color : "#fff"};border:3px solid ${color};display:grid;place-items:center;font:800 12px system-ui;color:${on ? "#fff" : color};box-shadow:0 1px 4px rgba(0,0,0,.25)">${esc(n)}</div>`,
});

const vanIcon = (color, label, warn) => L.divIcon({
  className: "",
  iconSize: [44, 44],
  iconAnchor: [22, 22],
  html: `<div style="position:relative;width:44px;height:44px">
    <div style="position:absolute;left:50%;bottom:50px;transform:translateX(-50%);white-space:nowrap;background:${warn ? "#FEF3C7" : "#fff"};color:${warn ? "#92400E" : "#0F172A"};border-radius:10px;padding:4px 9px;font:700 12px system-ui;box-shadow:0 4px 14px rgba(15,23,42,.18)">${esc(label)}</div>
    <div style="width:44px;height:44px;box-sizing:border-box;border-radius:50%;background:#F4C400;border:4px solid ${color};display:grid;place-items:center;font-size:20px;box-shadow:0 4px 14px rgba(15,23,42,.3)">🚌</div></div>`,
});

const schoolIcon = L.divIcon({
  className: "",
  iconSize: [92, 30],
  iconAnchor: [46, 15],
  html: '<div style="width:92px;height:30px;box-sizing:border-box;display:grid;place-items:center;background:#0F172A;color:#fff;border-radius:11px;font:700 12.5px system-ui;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,.3)">🏫 School</div>',
});

// Room at the top for the legend or the hint drawn over the map.
function fit(m, pts) {
  if (pts.length === 1) m.setView(pts[0], 15);
  else if (pts.length > 1) m.fitBounds(pts, { paddingTopLeft: [50, 120], paddingBottomRight: [60, 50], maxZoom: 16 });
}

export default function FleetMap({ lines = [], school = null, selected = "", onSelect, onPick, hint = "", fitKey = "", ariaLabel = "Map", children }) {
  const box = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  const pickRef = useRef(onPick);
  const selectRef = useRef(onSelect);
  const fitTo = useRef({ pts: [], until: 0 });   // what to fit, and until when a resize fits again
  useEffect(() => { pickRef.current = onPick; selectRef.current = onSelect; }, [onPick, onSelect]);

  useEffect(() => {
    const m = L.map(box.current, { center: DEFAULT_CENTER, zoom: 13, zoomControl: false, attributionControl: true, scrollWheelZoom: false });
    L.control.zoom({ position: "bottomright" }).addTo(m);
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
    }).addTo(m);
    m.on("click", e => pickRef.current?.({ lat: e.latlng.lat, lng: e.latlng.lng }));
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    // The box gets its final size after the first paint (grid, sidebar):
    // fit again then, but never after the person has started looking around.
    const ro = new ResizeObserver(() => {
      m.invalidateSize();
      if (Date.now() < fitTo.current.until) fit(m, fitTo.current.pts);
    });
    m.on("dragstart", () => { fitTo.current.until = 0; });
    ro.observe(box.current);
    return () => { ro.disconnect(); m.remove(); map.current = null; };
  }, []);

  useEffect(() => {
    const g = layer.current;
    if (!g) return;
    g.clearLayers();
    const anyOpen = lines.some(l => l.key === selected);
    // The open route last, so it sits on top.
    const order = [...lines].sort((a, b) => (a.key === selected) - (b.key === selected));
    for (const l of order) {
      const on = l.key === selected;
      const faded = anyOpen && !on;
      const pick = () => selectRef.current?.(l.key);
      const pts = l.stops.filter(hasPoint).map(s => [s.lat, s.lng]);
      const path = hasPoint(school) ? [...pts, [school.lat, school.lng]] : pts;
      if (path.length > 1) L.polyline(path, { color: l.color, weight: on ? 4 : 3, opacity: faded ? 0.3 : 0.7, dashArray: "2 9", lineCap: "round", interactive: false }).addTo(g);
      const trail = (l.trail || []).filter(hasPoint).map(p => [p.lat, p.lng]);
      if (hasPoint(l.van)) trail.push([l.van.lat, l.van.lng]);
      if (trail.length > 1) L.polyline(trail, { color: l.color, weight: 5, opacity: faded ? 0.35 : 0.9, lineCap: "round", lineJoin: "round", interactive: false }).addTo(g);
      l.stops.filter(hasPoint).forEach(s => {
        L.marker([s.lat, s.lng], { icon: stopIcon(s.order, l.color, s.on), opacity: faded ? 0.55 : 1, keyboard: false, zIndexOffset: on ? 500 : 0 })
          .bindTooltip(esc(s.name || `Stop ${s.order}`), { direction: "top", offset: [0, -12] })
          .on("click", pick)
          .addTo(g);
      });
      if (hasPoint(l.van)) {
        L.marker([l.van.lat, l.van.lng], { icon: vanIcon(l.color, l.label, l.warn), keyboard: false, zIndexOffset: on ? 2000 : 1000, opacity: faded ? 0.75 : 1 })
          .on("click", pick)
          .addTo(g);
      }
    }
    if (hasPoint(school)) L.marker([school.lat, school.lng], { icon: schoolIcon, keyboard: false, zIndexOffset: 400, interactive: false }).addTo(g);
  }, [lines, school, selected]);

  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const pts = [
      ...lines.flatMap(l => [...l.stops.filter(hasPoint).map(s => [s.lat, s.lng]), ...(hasPoint(l.van) ? [[l.van.lat, l.van.lng]] : [])]),
      ...(hasPoint(school) ? [[school.lat, school.lng]] : []),
    ];
    fitTo.current = { pts, until: Date.now() + 2000 };
    const id = requestAnimationFrame(() => { m.invalidateSize(); fit(m, pts); });
    return () => cancelAnimationFrame(id);
  }, [fitKey]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="fm" style={{ position: "relative", height: "100%", minHeight: 320, borderRadius: 20, overflow: "hidden", border: "1px solid var(--yd-border)" }}>
      <div ref={box} role="region" aria-label={ariaLabel} style={{ position: "absolute", inset: 0, zIndex: 0, cursor: onPick ? "crosshair" : undefined }} />
      {hint && (
        <div style={{ position: "absolute", left: "50%", top: 14, transform: "translateX(-50%)", zIndex: 500, background: "#0F172A", color: "#fff", borderRadius: 12, padding: "9px 14px", font: "600 13px var(--yd-font)", pointerEvents: "none", whiteSpace: "nowrap" }}>
          {hint}
        </div>
      )}
      {children}
    </div>
  );
}
