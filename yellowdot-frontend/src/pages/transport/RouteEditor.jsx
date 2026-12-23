/**
 * RouteEditor.jsx — set up one van route on a computer: the vehicle and its
 * people, the stops in order (each placed by clicking the map, or by pasting
 * "lat, lng" from Google Maps), and which child gets on at which stop.
 * A child rides one route: children already on another route are not offered.
 */
import { useMemo, useState } from "react";
import { ArrowDown, ArrowUp, Check, MapPin, Plus, Trash2, X } from "lucide-react";
import { Button, Input, Select } from "../../components/ui";
import VanMap from "../../components/maps/VanMap";
import transportService, { transportError } from "../../services/transportService";
import { fmtLatLng, parseLatLng } from "./transportMeta";

let seq = 0;
const tmpId = () => `n${Date.now().toString(36)}${(seq++).toString(36)}`;

const blankStop = () => ({ id: tmpId(), name: "", landmark: "", lat: null, lng: null, pickupTime: "", dropTime: "" });

export default function RouteEditor({ route, routes, childList, canDelete, toast, onClose, onSaved }) {
  const isNew = !route.id;
  const [form, setForm] = useState(() => ({
    name: route.name || "",
    vehicleNumber: route.vehicleNumber || "",
    driverName: route.driverName || "",
    driverPhone: route.driverPhone || "",
    attendantName: route.attendantName || "",
    attendantPhone: route.attendantPhone || "",
  }));
  const [stops, setStops]   = useState(() => (route.stops?.length ? route.stops.map(s => ({ ...s })) : [blankStop()]));
  const [riders, setRiders] = useState(() => (route.riders || []).map(r => ({ studentId: r.studentId, stopId: r.stopId })));
  const [placing, setPlacing] = useState(stops[0]?.id || "");
  const [addChild, setAddChild] = useState("");
  const [saving, setSaving] = useState(false);
  const [fitKey, setFitKey] = useState("open");

  const names = useMemo(() => new Map([
    ...(route.riders || []).map(r => [r.studentId, { name: r.name, className: r.className }]),
    ...childList.map(c => [c.studentId, c]),
  ]), [route, childList]);
  const elsewhere = useMemo(() => new Set(routes.filter(r => r.id !== route.id).flatMap(r => r.riders.map(x => x.studentId))), [routes, route.id]);
  const offered = childList.filter(c => !elsewhere.has(c.studentId) && !riders.some(r => r.studentId === c.studentId));

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const setStop = (id, patch) => setStops(list => list.map(s => (s.id === id ? { ...s, ...patch } : s)));
  const move = (i, d) => setStops(list => {
    const next = [...list];
    [next[i], next[i + d]] = [next[i + d], next[i]];
    return next;
  });
  const removeStop = id => {
    const used = riders.filter(r => r.stopId === id).length;
    if (used && !window.confirm(`${used} ${used === 1 ? "child gets" : "children get"} on at this stop. Remove it and take them off the route?`)) return;
    setStops(list => list.filter(s => s.id !== id));
    setRiders(list => list.filter(r => r.stopId !== id));
  };
  const addStop = () => { const s = blankStop(); setStops(list => [...list, s]); setPlacing(s.id); };

  const placeAt = p => {
    if (!placing) return;
    setStop(placing, { lat: Math.round(p.lat * 1e6) / 1e6, lng: Math.round(p.lng * 1e6) / 1e6 });
  };

  const pickedStop = stops.find(s => s.id === placing);
  const mapStops = stops.map((s, i) => ({ ...s, order: i + 1, mine: s.id === placing }));

  const save = async () => {
    setSaving(true);
    try {
      const body = { ...form, stops, riders };
      if (isNew) await transportService.createRoute(body);
      else await transportService.updateRoute(route.id, body);
      toast(isNew ? "Route added." : "Route saved.", "success");
      onSaved();
    } catch (e) { toast(transportError(e), "error"); }
    finally { setSaving(false); }
  };

  const remove = async () => {
    if (!window.confirm(`Remove ${route.name}? Its children will no longer be on a van route.`)) return;
    try { await transportService.removeRoute(route.id); toast("Route removed.", "success"); onSaved(); }
    catch (e) { toast(transportError(e), "error"); }
  };

  const problems = [
    !form.name.trim() && "Give the route a name.",
    stops.some(s => !s.name.trim()) && "Every stop needs a name.",
    !stops.length && "Add at least one stop.",
  ].filter(Boolean);

  return (
    <div style={{ display: "grid", gap: 14 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <h2 style={{ margin: 0, fontSize: 18, color: "var(--yd-charcoal)" }}>{isNew ? "New route" : `Edit ${route.name}`}</h2>
        <span style={{ flex: 1 }} />
        <Button size="sm" variant="ghost" leftIcon={<X size={14} />} onClick={onClose}>Close</Button>
      </div>

      <section style={panel}>
        <div style={grid3}>
          <Input label="Route name" value={form.name} onChange={e => set("name", e.target.value)} placeholder="Nerul – Seawoods" maxLength={60} />
          <Input label="Vehicle number" value={form.vehicleNumber} onChange={e => set("vehicleNumber", e.target.value)} placeholder="MH43 AB 1024" maxLength={20} />
          <Input label="Driver" value={form.driverName} onChange={e => set("driverName", e.target.value)} maxLength={60} />
          <Input label="Driver's phone" value={form.driverPhone} onChange={e => set("driverPhone", e.target.value)} inputMode="tel" maxLength={20} />
          <Input label="Attendant" value={form.attendantName} onChange={e => set("attendantName", e.target.value)} maxLength={60} hint="Usually the one who runs the trip on the staff phone" />
          <Input label="Attendant's phone" value={form.attendantPhone} onChange={e => set("attendantPhone", e.target.value)} inputMode="tel" maxLength={20} />
        </div>
        <p style={{ ...muted, margin: "8px 0 0" }}>Parents of children on this route see the driver's and attendant's names and phone numbers.</p>
      </section>

      <section style={{ ...panel, display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 440px), 1fr))", gap: 16 }}>
        <div style={{ minWidth: 0, order: 2 }}>
          <header style={{ display: "flex", alignItems: "center", marginBottom: 8 }}>
            <strong style={{ fontSize: 14, color: "var(--yd-charcoal)" }}>Stops, in the order the van reaches them going to school</strong>
          </header>
          <div style={{ display: "grid", gap: 8 }}>
            {stops.map((s, i) => (
              <div key={s.id} style={{ ...stopRow, ...(s.id === placing ? stopRowOn : null) }} onFocus={() => setPlacing(s.id)}>
                <span style={badge}>{i + 1}</span>
                <div style={{ display: "grid", gap: 6, flex: 1, minWidth: 0 }}>
                  <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                    <Input aria-label={`Stop ${i + 1} name`} size="sm" placeholder="Stop name" value={s.name} onChange={e => setStop(s.id, { name: e.target.value })} maxLength={80} />
                    <Input aria-label={`Stop ${i + 1} landmark`} size="sm" placeholder="Landmark (optional)" value={s.landmark} onChange={e => setStop(s.id, { landmark: e.target.value })} maxLength={120} />
                  </div>
                  <div style={{ display: "grid", gridTemplateColumns: "128px 128px minmax(0, 1fr)", gap: 6, alignItems: "center" }}>
                    <Input aria-label={`Stop ${i + 1} pickup time`} size="sm" type="time" title="Pickup time (to school)" value={s.pickupTime} onChange={e => setStop(s.id, { pickupTime: e.target.value })} />
                    <Input aria-label={`Stop ${i + 1} drop time`} size="sm" type="time" title="Drop time (to home)" value={s.dropTime} onChange={e => setStop(s.id, { dropTime: e.target.value })} />
                    <LatLngField stop={s} onChange={p => setStop(s.id, p)} onPlace={() => { setPlacing(s.id); }} placing={s.id === placing} />
                  </div>
                </div>
                <div style={{ display: "grid", gap: 2 }}>
                  <Button size="xs" variant="ghost" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}><ArrowUp size={14} /></Button>
                  <Button size="xs" variant="ghost" aria-label="Move down" disabled={i === stops.length - 1} onClick={() => move(i, 1)}><ArrowDown size={14} /></Button>
                  <Button size="xs" variant="ghost" aria-label="Remove stop" onClick={() => removeStop(s.id)}><Trash2 size={14} /></Button>
                </div>
              </div>
            ))}
          </div>
          <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
            <Button size="sm" variant="outline" leftIcon={<Plus size={14} />} onClick={addStop}>Add stop</Button>
            <span style={muted}>Times: pickup (to school) / drop (to home)</span>
          </div>
        </div>
        <div style={{ minWidth: 0, order: 1 }}>
          <p style={{ ...muted, margin: "0 0 6px" }}>
            {pickedStop ? <>Click the map to place <b>{pickedStop.name || `stop ${stops.indexOf(pickedStop) + 1}`}</b>. </> : "Pick a stop, then click the map to place it. "}
            Parents are told when the van is about 5 minutes away, so place stops where the children wait.
          </p>
          <VanMap stops={mapStops} onPick={placeAt} picked={null} fitKey={fitKey} height={360} ariaLabel="Route map: click to place the selected stop" />
          <Button size="xs" variant="ghost" style={{ marginTop: 6 }} onClick={() => setFitKey(k => `${k}+`)}>Fit map to stops</Button>
        </div>
      </section>

      <section style={panel}>
        <header style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 10, flexWrap: "wrap" }}>
          <strong style={{ fontSize: 14, color: "var(--yd-charcoal)" }}>Children on this route ({riders.length})</strong>
          <span style={{ flex: 1 }} />
          <div style={{ width: 260 }}>
            <Select aria-label="Add a child" value={addChild} placeholder={offered.length ? "Add a child…" : "No other children to add"}
              options={offered.map(c => ({ value: c.studentId, label: c.className ? `${c.name} (${c.className})` : c.name }))}
              onChange={e => setAddChild(e.target.value)} />
          </div>
          <Button size="sm" variant="outline" leftIcon={<Plus size={14} />} disabled={!addChild || !stops.length}
            onClick={() => { setRiders(list => [...list, { studentId: addChild, stopId: placing && stops.some(s => s.id === placing) ? placing : stops[0].id }]); setAddChild(""); }}>
            Add
          </Button>
        </header>
        {!riders.length ? <p style={muted}>No children yet. A child already on another route is not offered.</p> : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 8 }}>
            {riders.map(r => (
              <div key={r.studentId} style={{ display: "flex", alignItems: "center", gap: 8, padding: "6px 8px", border: "1px solid var(--yd-border)", borderRadius: 10 }}>
                <span style={{ flex: 1, fontSize: 13, fontWeight: 600, color: "var(--yd-charcoal)" }}>
                  {names.get(r.studentId)?.name || r.studentId}
                  {names.get(r.studentId)?.className ? <span style={muted}> · {names.get(r.studentId).className}</span> : null}
                </span>
                <div style={{ width: 150 }}>
                  <Select aria-label="Stop" value={r.stopId} options={stops.map((s, i) => ({ value: s.id, label: `${i + 1}. ${s.name || "Stop"}` }))}
                    onChange={e => setRiders(list => list.map(x => (x.studentId === r.studentId ? { ...x, stopId: e.target.value } : x)))} />
                </div>
                <Button size="xs" variant="ghost" aria-label="Take off route" onClick={() => setRiders(list => list.filter(x => x.studentId !== r.studentId))}><X size={14} /></Button>
              </div>
            ))}
          </div>
        )}
      </section>

      <div style={stickyBar}>
        <span style={{ ...muted, color: problems.length ? "var(--yd-danger)" : undefined }}>{problems[0] || `${stops.length} stops · ${riders.length} children`}</span>
        <span style={{ flex: 1 }} />
        {!isNew && canDelete && <Button variant="danger" leftIcon={<Trash2 size={14} />} onClick={remove}>Remove route</Button>}
        <Button variant="ghost" onClick={onClose}>Cancel</Button>
        <Button variant="primary" leftIcon={<Check size={14} />} loading={saving} disabled={problems.length > 0} onClick={save}>{isNew ? "Add route" : "Save route"}</Button>
      </div>
    </div>
  );
}

/** The stop's map position as text: paste "19.03, 73.01" or use the map. */
function LatLngField({ stop, onChange, onPlace, placing }) {
  const [text, setText] = useState(fmtLatLng(stop));
  const [shown, setShown] = useState(fmtLatLng(stop));
  // Follow clicks on the map.
  const current = fmtLatLng(stop);
  if (current !== shown) { setShown(current); setText(current); }
  const bad = text.trim() && !parseLatLng(text);
  return (
    <div style={{ display: "flex", gap: 4, alignItems: "center", minWidth: 0 }}>
      <div style={{ flex: 1, minWidth: 0 }}><Input aria-label="Map position" size="sm" placeholder="Click the map, or paste lat, lng" value={text} error={bad ? " " : undefined}
        onChange={e => {
          setText(e.target.value);
          const p = parseLatLng(e.target.value);
          if (p) onChange(p);
          else if (!e.target.value.trim()) onChange({ lat: null, lng: null });
        }} /></div>
      <Button size="xs" variant={placing ? "primary" : "ghost"} aria-label="Place on the map" title="Place on the map" onClick={onPlace}><MapPin size={14} /></Button>
    </div>
  );
}

const muted     = { color: "var(--yd-text-muted)", fontSize: 12 };
const panel     = { border: "1px solid var(--yd-border)", borderRadius: 12, padding: 14, background: "var(--yd-surface)" };
const grid3     = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(200px, 1fr))", gap: 10 };
const stopRow   = { display: "flex", gap: 8, alignItems: "flex-start", padding: 8, border: "1px solid var(--yd-border)", borderRadius: 10 };
const stopRowOn = { borderColor: "var(--yd-yellow)", background: "var(--yd-yellow-50, #FFF9E6)" };
const badge     = { width: 24, height: 24, flex: "0 0 auto", borderRadius: "50%", background: "var(--yd-charcoal)", color: "#fff", fontSize: 12, fontWeight: 700, display: "flex", alignItems: "center", justifyContent: "center", marginTop: 4 };
const stickyBar = { position: "sticky", bottom: 0, display: "flex", alignItems: "center", gap: 8, padding: "12px 14px",
  background: "var(--yd-surface)", border: "1px solid var(--yd-border)", borderRadius: 12, boxShadow: "var(--yd-shadow-md, 0 4px 16px rgba(0,0,0,.08))" };
