/**
 * VanMap.jsx — a small Leaflet map for Transport: the route's stops, the van
 * where its attendant's phone last was, and the path it took.
 * ─────────────────────────────────────────────────────────────────────
 * Leaflet drives the DOM itself, so this wraps it imperatively: one map per
 * mount, layers redrawn when the props change. Markers are plain div icons
 * (no image files to resolve through the bundler).
 *
 * Tiles come from OpenStreetMap, which asks for the attribution shown in the
 * corner. Props:
 *   stops    [{ id, name, lat, lng, mine?, order? }]  stops without a position are skipped
 *   van      { lat, lng, accuracy } | null
 *   trail    [{ lat, lng, t }]
 *   onPick   (latlng) => void — when set, a click on the map reports where (placing a stop)
 *   picked   { lat, lng } | null — the position being placed
 *   fitKey   change it to fit the view to the stops and van again
 *   follow   keep the van in view as it moves
 *   school   { lat, lng } | null — drawn as a "School" tag
 */
import { useEffect, useRef } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";

// Navi Mumbai, until there is anything to show.
const DEFAULT_CENTER = [19.033, 73.0297];

const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const hasPoint = p => p && Number.isFinite(p.lat) && Number.isFinite(p.lng);

function stopIcon(label, mine) {
  const bg = mine ? "#F5B800" : "#ffffff";
  return L.divIcon({
    className: "",
    iconSize: [26, 26],
    iconAnchor: [13, 13],
    html: `<div style="width:26px;height:26px;border-radius:50%;background:${bg};border:2px solid #1f2937;display:flex;align-items:center;justify-content:center;font:700 12px system-ui;color:#1f2937;box-shadow:0 1px 4px rgba(0,0,0,.3)">${esc(label)}</div>`,
  });
}

const vanIcon = L.divIcon({
  className: "",
  iconSize: [38, 38],
  iconAnchor: [19, 19],
  html: '<div style="width:38px;height:38px;border-radius:50%;background:#1f2937;border:3px solid #F5B800;display:flex;align-items:center;justify-content:center;font-size:20px;box-shadow:0 2px 8px rgba(0,0,0,.35)">🚌</div>',
});

const schoolIcon = L.divIcon({
  className: "",
  iconSize: [92, 30],
  iconAnchor: [46, 15],
  html: '<div style="width:92px;height:30px;box-sizing:border-box;display:grid;place-items:center;background:#0F172A;color:#fff;border-radius:11px;font:700 12.5px system-ui;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,.3)">🏫 School</div>',
});

const pickIcon = L.divIcon({
  className: "",
  iconSize: [18, 18],
  iconAnchor: [9, 9],
  html: '<div style="width:18px;height:18px;border-radius:50%;background:#dc2626;border:3px solid #fff;box-shadow:0 1px 4px rgba(0,0,0,.4)"></div>',
});

export default function VanMap({ stops = [], van = null, trail = [], onPick, picked = null, fitKey = "", follow = false, school = null, height = 320, ariaLabel = "Map" }) {
  const box = useRef(null);
  const map = useRef(null);
  const layer = useRef(null);
  const pickRef = useRef(onPick);
  useEffect(() => { pickRef.current = onPick; }, [onPick]);

  // One map per mount.
  useEffect(() => {
    const m = L.map(box.current, { center: DEFAULT_CENTER, zoom: 13, zoomControl: true, attributionControl: true, scrollWheelZoom: false });
    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      maxZoom: 19,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>',
    }).addTo(m);
    m.on("click", e => pickRef.current?.({ lat: e.latlng.lat, lng: e.latlng.lng }));
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    // The box may get its size after mount (tabs, drawers).
    const ro = new ResizeObserver(() => m.invalidateSize());
    ro.observe(box.current);
    return () => { ro.disconnect(); m.remove(); map.current = null; };
  }, []);

  // Redraw the layers.
  useEffect(() => {
    const g = layer.current;
    if (!g) return;
    g.clearLayers();
    const points = trail.filter(hasPoint).map(p => [p.lat, p.lng]);
    if (points.length > 1) L.polyline(points, { color: "#2563eb", weight: 4, opacity: 0.6 }).addTo(g);
    stops.filter(hasPoint).forEach((s, i) => {
      L.marker([s.lat, s.lng], { icon: stopIcon(s.order ?? i + 1, s.mine), keyboard: false })
        .bindTooltip(esc(s.name), { direction: "top", offset: [0, -12] })
        .addTo(g);
    });
    if (hasPoint(van)) {
      if (Number.isFinite(van.accuracy) && van.accuracy > 30) {
        L.circle([van.lat, van.lng], { radius: van.accuracy, color: "#1f2937", weight: 1, fillOpacity: 0.08 }).addTo(g);
      }
      L.marker([van.lat, van.lng], { icon: vanIcon, zIndexOffset: 1000, keyboard: false }).addTo(g);
    }
    if (hasPoint(school)) L.marker([school.lat, school.lng], { icon: schoolIcon, keyboard: false, interactive: false }).addTo(g);
    if (hasPoint(picked)) L.marker([picked.lat, picked.lng], { icon: pickIcon, zIndexOffset: 900 }).addTo(g);
  }, [stops, van, trail, picked, school]);

  // Fit the view to what there is, when asked.
  useEffect(() => {
    const m = map.current;
    if (!m) return;
    const pts = [...stops.filter(hasPoint).map(s => [s.lat, s.lng]), ...(hasPoint(van) ? [[van.lat, van.lng]] : []), ...(hasPoint(picked) ? [[picked.lat, picked.lng]] : []), ...(hasPoint(school) ? [[school.lat, school.lng]] : [])];
    if (pts.length === 1) m.setView(pts[0], 15);
    else if (pts.length > 1) m.fitBounds(pts, { padding: [36, 36], maxZoom: 16 });
  }, [fitKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Keep the van in view.
  useEffect(() => {
    const m = map.current;
    if (!m || !follow || !hasPoint(van)) return;
    if (!m.getBounds().pad(-0.15).contains([van.lat, van.lng])) m.panTo([van.lat, van.lng]);
  }, [follow, van]);

  return (
    <div
      ref={box}
      role="region"
      aria-label={ariaLabel}
      style={{ height, width: "100%", borderRadius: 12, overflow: "hidden", border: "1px solid var(--yd-border, #e5e7eb)", cursor: onPick ? "crosshair" : undefined, zIndex: 0, position: "relative" }}
    />
  );
}
