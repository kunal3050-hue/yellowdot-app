/**
 * RoutesSetup.jsx — "Routes & stops": the second screen of Transport, for
 * owners, admins and centre admins on a computer.
 * ─────────────────────────────────────────────────────────────────────
 * Routes on the left; the open one in the middle in three tabs (Van & people,
 * Stops, Children) beside a large map. Stops are added and moved by clicking
 * the map (or pasting "lat, lng" from Google Maps) and reordered by dragging.
 * "School location" puts the school on the board and on parents' maps.
 * A child rides one route: children already on another route are not offered.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { GripVertical, MoreHorizontal, Plus, X } from "lucide-react";
import { Input, PageHeader, Select } from "../../components/ui";
import FleetMap from "../../components/maps/FleetMap";
import transportService, { transportError } from "../../services/transportService";
import { fmtLatLng, parseLatLng, routeColor } from "./transportMeta";

let seq = 0;
const tmpId = () => `n${Date.now().toString(36)}${(seq++).toString(36)}`;
const blankStop = (p = {}) => ({ id: tmpId(), name: "", landmark: "", lat: null, lng: null, pickupTime: "", dropTime: "", ...p });
const round6 = n => Math.round(n * 1e6) / 1e6;
const hasPoint = p => p && Number.isFinite(p.lat) && Number.isFinite(p.lng);
const SCHOOL = "school";

export default function RoutesSetup({ meta, routes, openId, toast, onBack, onChanged, onSchool }) {
  const [picked, setSel] = useState(openId || routes[0]?.id || "new");
  // A route removed elsewhere falls back to the first.
  const sel = picked === "new" || picked === SCHOOL || routes.some(r => r.id === picked) ? picked : routes[0]?.id || "new";
  const dirty = useRef(false);
  const colorOf = id => routeColor(Math.max(0, routes.findIndex(r => r.id === id)));

  const go = next => {
    if (next === sel) return;
    if (dirty.current && !window.confirm("Leave without saving your changes?")) return;
    dirty.current = false;
    setSel(next);
  };
  const back = () => {
    if (dirty.current && !window.confirm("Leave without saving your changes?")) return;
    onBack();
  };

  const route = sel === "new" ? {} : routes.find(r => r.id === sel);

  return (
    <div className="tr tr--setup">
      <PageHeader
        title="Routes & stops"
        onBack={back}
        actions={<button type="button" className="tr-btn tr-btn--main" onClick={() => go("new")}><Plus size={16} /> New route</button>}
      />
      <div className="trs">
        <nav className="trs-list" aria-label="Routes">
          {routes.map((r, i) => (
            <button key={r.id} type="button" className="trs-li" aria-current={sel === r.id} onClick={() => go(r.id)}>
              <span className="tr-bar" style={{ background: routeColor(i) }} />
              <span><b>{r.name}</b><small>{r.stops.length} {r.stops.length === 1 ? "stop" : "stops"} · {r.riders.length} {r.riders.length === 1 ? "child" : "children"}</small></span>
            </button>
          ))}
          {sel === "new" && <div className="trs-li" aria-current="true"><span className="tr-bar" style={{ background: routeColor(routes.length) }} /><span><b>New route</b><small>Not saved yet</small></span></div>}
          <button type="button" className="trs-li trs-li--school" aria-current={sel === SCHOOL} onClick={() => go(SCHOOL)}>
            <span className="trs-school">🏫</span>
            <span><b>School location</b><small>{meta.school ? "On the map" : "Not set yet"}</small></span>
          </button>
        </nav>
        {sel === SCHOOL
          ? <SchoolEditor key="school" school={meta.school} routes={routes} toast={toast} onSaved={onSchool} />
          : route && (
            <RouteEditor
              key={sel} route={route} routes={routes} childList={meta.children || []} school={meta.school}
              color={sel === "new" ? routeColor(routes.length) : colorOf(sel)} canDelete={!!meta.can?.delete} toast={toast}
              onDirty={d => { dirty.current = d; }}
              onSaved={async id => { dirty.current = false; await onChanged(); setSel(id); }}
              onRemoved={async () => { dirty.current = false; await onChanged(); setSel(routes.find(r => r.id !== sel)?.id || "new"); }}
              onCancel={() => { dirty.current = false; if (sel === "new") { if (routes.length) setSel(routes[0].id); else onBack(); } }}
            />
          )}
      </div>
    </div>
  );
}

// ── One route ────────────────────────────────────────────────────────────────

function RouteEditor({ route, routes, childList, school, color, canDelete, toast, onDirty, onSaved, onRemoved, onCancel }) {
  const isNew = !route.id;
  const start = useMemo(() => ({
    form: {
      name: route.name || "", vehicleNumber: route.vehicleNumber || "",
      driverName: route.driverName || "", driverPhone: route.driverPhone || "",
      attendantName: route.attendantName || "", attendantPhone: route.attendantPhone || "",
    },
    stops: (route.stops || []).map(s => ({ ...s })),
    riders: (route.riders || []).map(r => ({ studentId: r.studentId, stopId: r.stopId })),
  }), [route]);
  const [form, setForm]     = useState(start.form);
  const [stops, setStops]   = useState(start.stops);
  const [riders, setRiders] = useState(start.riders);
  const [tab, setTab]       = useState(isNew ? "van" : "stops");
  const [sel, setSel]       = useState("");
  const [menu, setMenu]     = useState("");
  const [grab, setGrab]     = useState("");
  const [saving, setSaving] = useState(false);
  const [add, setAdd]       = useState({ child: "", stop: "" });
  const [fitKey, setFitKey] = useState("open");
  const nameRef = useRef(null);

  const isDirty = JSON.stringify({ form, stops, riders }) !== JSON.stringify(start);
  useEffect(() => { onDirty(isDirty); }, [isDirty, onDirty]);

  const names = useMemo(() => new Map([
    ...(route.riders || []).map(r => [r.studentId, { name: r.name, className: r.className }]),
    ...childList.map(c => [c.studentId, c]),
  ]), [route, childList]);
  const elsewhere = useMemo(() => new Set(routes.filter(r => r.id !== route.id).flatMap(r => r.riders.map(x => x.studentId))), [routes, route.id]);
  const offered = childList.filter(c => !elsewhere.has(c.studentId) && !riders.some(r => r.studentId === c.studentId));

  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const setStop = (id, patch) => setStops(list => list.map(s => (s.id === id ? { ...s, ...patch } : s)));
  const moveStop = (from, to) => setStops(list => {
    if (to < 0 || to >= list.length || from === to) return list;
    const next = [...list];
    const [s] = next.splice(from, 1);
    next.splice(to, 0, s);
    return next;
  });
  const removeStop = id => {
    const used = riders.filter(r => r.stopId === id).length;
    if (used && !window.confirm(`${used} ${used === 1 ? "child gets" : "children get"} on at this stop. Remove it and take them off the route?`)) return;
    setStops(list => list.filter(s => s.id !== id));
    setRiders(list => list.filter(r => r.stopId !== id));
    if (sel === id) setSel("");
  };
  const newStop = p => {
    const s = blankStop(p);
    setStops(list => [...list, s]);
    setSel(s.id);
    setTab("stops");
    setTimeout(() => nameRef.current?.focus(), 30);
  };

  // A click on the map moves the open stop, or adds the next one there.
  const pick = p => {
    const at = { lat: round6(p.lat), lng: round6(p.lng) };
    if (sel && stops.some(s => s.id === sel)) setStop(sel, at);
    else newStop(at);
  };
  const open = stops.find(s => s.id === sel);
  const hint = tab !== "stops" ? "" : open
    ? `Click the map to ${hasPoint(open) ? "move" : "place"} ${open.name || `stop ${stops.indexOf(open) + 1}`}`
    : `Click the map to add stop ${stops.length + 1}`;

  const lines = [{ key: "r", color, stops: stops.map((s, i) => ({ ...s, order: i + 1, on: s.id === sel })) }];

  const problems = [
    !form.name.trim() && "Give the route a name (Van & people).",
    !stops.length && "Add at least one stop.",
    stops.some(s => !s.name.trim()) && "Every stop needs a name.",
  ].filter(Boolean);

  const save = async () => {
    setSaving(true);
    try {
      const body = { ...form, stops, riders };
      const saved = isNew ? await transportService.createRoute(body) : await transportService.updateRoute(route.id, body);
      toast(isNew ? "Route added." : "Route saved.", "success");
      await onSaved(saved?.id || route.id);
    } catch (e) { toast(transportError(e), "error"); }
    finally { setSaving(false); }
  };
  const remove = async () => {
    if (!window.confirm(`Remove ${route.name}? Its ${route.riders.length} ${route.riders.length === 1 ? "child" : "children"} will no longer be on a van route.`)) return;
    try { await transportService.removeRoute(route.id); toast("Route removed.", "success"); await onRemoved(); }
    catch (e) { toast(transportError(e), "error"); }
  };
  const cancel = () => {
    setForm(start.form); setStops(start.stops); setRiders(start.riders); setSel("");
    onCancel();
  };

  const stopOptions = stops.map((s, i) => ({ value: s.id, label: `${i + 1}. ${s.name || "Stop"}` }));

  return (
    <div className="trs-edit">
      <section className="trs-form">
        <div className="trs-title"><b>{form.name || (isNew ? "New route" : route.name)}</b>{form.vehicleNumber && <small>{form.vehicleNumber}</small>}</div>
        <div className="trs-tabs" role="tablist">
          {[["van", "Van & people", ""], ["stops", "Stops", stops.length], ["children", "Children", riders.length]].map(([id, label, n]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}{n !== "" && <span>{n}</span>}</button>
          ))}
        </div>

        <div className="trs-pane">
          {tab === "van" && (
            <>
              <div className="trs-grid2">
                <Input label="Route name" value={form.name} onChange={e => set("name", e.target.value)} placeholder="Nerul – Seawoods" maxLength={60} />
                <Input label="Vehicle number" value={form.vehicleNumber} onChange={e => set("vehicleNumber", e.target.value)} placeholder="MH43 AB 1024" maxLength={20} />
                <Input label="Driver" value={form.driverName} onChange={e => set("driverName", e.target.value)} maxLength={60} />
                <Input label="Driver's phone" value={form.driverPhone} onChange={e => set("driverPhone", e.target.value)} inputMode="tel" maxLength={20} />
                <Input label="Attendant" value={form.attendantName} onChange={e => set("attendantName", e.target.value)} maxLength={60} />
                <Input label="Attendant's phone" value={form.attendantPhone} onChange={e => set("attendantPhone", e.target.value)} inputMode="tel" maxLength={20} />
              </div>
              <p className="tr-soft">The attendant usually runs the trip from the staff app on their phone. Parents of children on this route see the driver’s and attendant’s names and phone numbers.</p>
              {isNew && <button type="button" className="tr-btn" onClick={() => setTab("stops")}>Next: stops</button>}
            </>
          )}

          {tab === "stops" && (
            <>
              {!!stops.length && <div className="trs-th"><span className="trs-th-stop">Stop</span><span>Pickup</span><span>Drop</span><span className="trs-th-x" /></div>}
              <ol className="trs-stops">
                {stops.map((s, i) => (
                  <li
                    key={s.id}
                    className={`trs-srow${s.id === sel ? " trs-srow--open" : ""}${s.id === grab ? " trs-srow--grab" : ""}`}
                    draggable={grab === s.id}
                    onDragStart={e => { e.dataTransfer.effectAllowed = "move"; }}
                    onDragOver={e => { e.preventDefault(); const from = stops.findIndex(x => x.id === grab); if (grab && from !== i) moveStop(from, i); }}
                    onDragEnd={() => setGrab("")}
                    onDrop={e => { e.preventDefault(); setGrab(""); }}
                  >
                    <div className="trs-srow-line">
                      <span className="trs-grip" title="Drag to change the order" onMouseDown={() => setGrab(s.id)} onMouseUp={() => setGrab("")}><GripVertical size={16} /></span>
                      <span className="trs-num" style={{ borderColor: color, color: s.id === sel ? "#fff" : color, background: s.id === sel ? color : "#fff" }}>{i + 1}</span>
                      <button type="button" className="trs-sname" onClick={() => setSel(sel === s.id ? "" : s.id)} aria-expanded={s.id === sel}>
                        <b>{s.name || <em>Name this stop</em>}</b>
                        <small>{[s.landmark, (n => `${n} ${n === 1 ? "child" : "children"}`)(riders.filter(r => r.stopId === s.id).length), !hasPoint(s) && "not on the map yet"].filter(Boolean).join(" · ")}</small>
                      </button>
                      <input className="trs-time" type="time" aria-label={`Stop ${i + 1} pickup time`} title="Pickup, going to school" value={s.pickupTime} onChange={e => setStop(s.id, { pickupTime: e.target.value })} />
                      <input className="trs-time" type="time" aria-label={`Stop ${i + 1} drop time`} title="Drop, going home" value={s.dropTime} onChange={e => setStop(s.id, { dropTime: e.target.value })} />
                      <span className="trs-more">
                        <button type="button" aria-label={`More for stop ${i + 1}`} aria-haspopup="menu" aria-expanded={menu === s.id} onClick={() => setMenu(menu === s.id ? "" : s.id)}><MoreHorizontal size={18} /></button>
                        {menu === s.id && (
                          <span className="trs-menu" role="menu" onMouseLeave={() => setMenu("")}>
                            <button type="button" role="menuitem" disabled={i === 0} onClick={() => { moveStop(i, i - 1); setMenu(""); }}>Move up</button>
                            <button type="button" role="menuitem" disabled={i === stops.length - 1} onClick={() => { moveStop(i, i + 1); setMenu(""); }}>Move down</button>
                            <button type="button" role="menuitem" className="trs-menu-bad" onClick={() => { setMenu(""); removeStop(s.id); }}>Remove stop</button>
                          </span>
                        )}
                      </span>
                    </div>
                    {s.id === sel && (
                      <div className="trs-srow-more">
                        <div className="trs-grid2">
                          <Input ref={nameRef} label="Stop name" value={s.name} onChange={e => setStop(s.id, { name: e.target.value })} placeholder="Nerul Sector 6" maxLength={80} />
                          <Input label="Landmark" value={s.landmark} onChange={e => setStop(s.id, { landmark: e.target.value })} placeholder="Near D-Mart (optional)" maxLength={120} />
                        </div>
                        <LatLngField stop={s} onChange={p => setStop(s.id, p)} />
                        <p className="tr-soft">Place the stop where the children wait: parents are told when the van is about 5 minutes away.</p>
                      </div>
                    )}
                  </li>
                ))}
              </ol>
              <button type="button" className="trs-add" onClick={() => newStop()}><Plus size={18} /> Add a stop: click the map, or paste a Google Maps location</button>
              {stops.length > 1 && <p className="tr-soft">Drag a stop by its handle on the left to change the order: the order the van reaches them going to school. Going home it runs them the other way.</p>}
            </>
          )}

          {tab === "children" && (
            <>
              <div className="trs-addkid">
                <Select aria-label="Add a child" value={add.child} placeholder={offered.length ? "Add a child…" : "No other children to add"}
                  options={offered.map(c => ({ value: c.studentId, label: c.className ? `${c.name} (${c.className})` : c.name }))}
                  onChange={e => setAdd(a => ({ ...a, child: e.target.value }))} />
                <Select aria-label="At stop" value={add.stop || stops[0]?.id || ""} placeholder={stops.length ? "Stop" : "Add a stop first"} options={stopOptions}
                  onChange={e => setAdd(a => ({ ...a, stop: e.target.value }))} />
                <button type="button" className="tr-btn tr-btn--main" disabled={!add.child || !stops.length}
                  onClick={() => { setRiders(list => [...list, { studentId: add.child, stopId: add.stop || stops[0].id }]); setAdd(a => ({ ...a, child: "" })); }}>Add</button>
              </div>
              {!stops.length && <p className="tr-soft">Add the stops first, then put each child at theirs.</p>}
              {!!stops.length && !riders.length && <p className="tr-soft">No children yet. A child already on another route is not offered.</p>}
              {stops.map((s, i) => {
                const kids = riders.filter(r => r.stopId === s.id);
                if (!kids.length) return null;
                return (
                  <div key={s.id} className="trs-kidgroup">
                    <h4><span className="trs-num trs-num--sm" style={{ borderColor: color, color }}>{i + 1}</span>{s.name || "Stop"} <span>{kids.length}</span></h4>
                    {kids.map(r => (
                      <div key={r.studentId} className="trs-kid">
                        <span className="trs-kid-name"><b>{names.get(r.studentId)?.name || r.studentId}</b>{names.get(r.studentId)?.className && <small>{names.get(r.studentId).className}</small>}</span>
                        <Select aria-label={`Stop for ${names.get(r.studentId)?.name || r.studentId}`} value={r.stopId} options={stopOptions}
                          onChange={e => setRiders(list => list.map(x => (x.studentId === r.studentId ? { ...x, stopId: e.target.value } : x)))} />
                        <button type="button" className="trs-x" aria-label="Take off the route" onClick={() => setRiders(list => list.filter(x => x.studentId !== r.studentId))}><X size={16} /></button>
                      </div>
                    ))}
                  </div>
                );
              })}
            </>
          )}
        </div>

        <div className="trs-foot">
          {problems.length ? <small className="trs-problem">{problems[0]}</small> : !isNew && canDelete ? <button type="button" className="tr-link tr-link--bad" onClick={remove}>Remove route</button> : <span />}
          <span className="trs-foot-btns">
            <button type="button" className="tr-btn" onClick={cancel} disabled={!isDirty && !isNew}>{isDirty || isNew ? "Cancel" : "Saved"}</button>
            <button type="button" className="tr-btn tr-btn--main" onClick={save} disabled={saving || problems.length > 0 || (!isDirty && !isNew)}>{saving ? "Saving…" : isNew ? "Add route" : "Save route"}</button>
          </span>
        </div>
      </section>
      <div className="trs-map">
        <FleetMap lines={lines} school={school} selected="r" onPick={tab === "stops" ? pick : undefined} hint={hint} fitKey={fitKey} ariaLabel="Route map" />
        <button type="button" className="tr-btn trs-fit" onClick={() => setFitKey(k => `${k}+`)}>Fit to stops</button>
      </div>
    </div>
  );
}

/** The stop's map position as text: paste "19.03, 73.01" or click the map. */
function LatLngField({ stop, onChange, label = "Map position" }) {
  const [text, setText] = useState(fmtLatLng(stop));
  const [shown, setShown] = useState(fmtLatLng(stop));
  const current = fmtLatLng(stop);
  if (current !== shown) { setShown(current); setText(current); }   // follow clicks on the map
  const bad = text.trim() && !parseLatLng(text);
  return (
    <Input label={label} placeholder="Click the map, or paste lat, lng from Google Maps" value={text} error={bad ? "Paste it as two numbers: 19.0365, 73.0145" : undefined}
      onChange={e => {
        setText(e.target.value);
        const p = parseLatLng(e.target.value);
        if (p) onChange(p);
        else if (!e.target.value.trim()) onChange({ lat: null, lng: null });
      }} />
  );
}

// ── Where the school is ──────────────────────────────────────────────────────

function SchoolEditor({ school, routes, toast, onSaved }) {
  const [point, setPoint] = useState(school || { lat: null, lng: null });
  const [saving, setSaving] = useState(false);
  const changed = fmtLatLng(point) !== fmtLatLng(school);
  const lines = routes.map((r, i) => ({ key: r.id, color: routeColor(i), stops: r.stops.map((s, j) => ({ ...s, order: j + 1 })) }));

  const save = async p => {
    setSaving(true);
    try {
      const saved = await transportService.setSchool(p ? { lat: p.lat, lng: p.lng } : { lat: "", lng: "" });
      onSaved(saved);
      setPoint(saved || { lat: null, lng: null });
      toast(saved ? "School placed on the map." : "School taken off the map.", "success");
    } catch (e) { toast(transportError(e), "error"); }
    finally { setSaving(false); }
  };

  return (
    <div className="trs-edit">
      <section className="trs-form">
        <div className="trs-title"><b>School location</b></div>
        <div className="trs-pane">
          <p className="tr-soft" style={{ margin: "0 0 14px" }}>Where the vans start and finish. It is drawn on the live board and on parents’ van maps.</p>
          <LatLngField stop={point} onChange={setPoint} label="School gate" />
          <p className="tr-soft">Click the map at the school gate, or paste its location from Google Maps.</p>
        </div>
        <div className="trs-foot">
          {school ? <button type="button" className="tr-link tr-link--bad" onClick={() => save(null)} disabled={saving}>Take off the map</button> : <span />}
          <span className="trs-foot-btns">
            <button type="button" className="tr-btn tr-btn--main" onClick={() => save(point)} disabled={saving || !changed || !hasPoint(point)}>{saving ? "Saving…" : "Save location"}</button>
          </span>
        </div>
      </section>
      <div className="trs-map">
        <FleetMap lines={lines} school={hasPoint(point) ? point : null} onPick={p => setPoint({ lat: round6(p.lat), lng: round6(p.lng) })} hint="Click the map at the school gate" fitKey="school" ariaLabel="Map: click where the school is" />
      </div>
    </div>
  );
}
