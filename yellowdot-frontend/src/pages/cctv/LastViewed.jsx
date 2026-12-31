/** LastViewed.jsx — the latest person to watch, and the full viewing log. */
import { useCallback, useEffect, useState } from "react";
import { Button, Drawer } from "../../components/ui";
import cctvService from "../../services/cctvService";
import { cctvError, clock, DENY_REASONS, groupViews, roleWord, schoolDate } from "./cctvMeta";

const FILTERS = [["all", "Everyone"], ["parent", "Parents"], ["staff", "Staff"], ["refused", "Refused"]];
const time = v => (clock(v.until) === clock(v.from) ? clock(v.from) : `${clock(v.from)} to ${clock(v.until)}`);

export default function LastViewed({ myId }) {
  const [today]             = useState(() => schoolDate(Date.now()));
  const [open, setOpen]     = useState(false);
  const [date, setDate]     = useState(today);
  const [filter, setFilter] = useState("all");
  const [loaded, setLoaded] = useState({ date: null, views: [], error: "" });
  const [latest, setLatest] = useState(undefined);

  const load = useCallback(day => cctvService.getAuditLogs({ date: day })
    .then(r => {
      const views = groupViews(r.logs || []);
      setLoaded({ date: day, views, error: "" });
      // Opening this page is itself a view, so your own never counts as news.
      if (day === today) setLatest(views.find(v => !v.refused && v.userId !== myId) || null);
    })
    .catch(e => setLoaded({ date: day, views: [], error: cctvError(e, "Could not load the viewing log.") })), [today, myId]);
  useEffect(() => { load(date); }, [load, date]);

  const views = loaded.views.filter(v => filter === "all" || (filter === "refused" ? v.refused : (v.role === "parent") === (filter === "parent")));

  return (
    <section className="cv-card">
      <div>
        <b>Last viewed</b>
        <p>{latest === undefined ? (loaded.error || "Loading") : latest ? `${latest.name}, ${latest.places.join(", ")}, ${clock(latest.from)}` : "Nobody else has watched today"}</p>
      </div>
      <Button variant="outline" size="sm" onClick={() => { setOpen(true); load(date); }}>See all</Button>

      <Drawer isOpen={open} onClose={() => setOpen(false)} title="Who watched" width={560}>
        <div className="cv-log-tools">
          <input className="yd-input" type="date" aria-label="Day" value={date} max={today} onChange={e => e.target.value && setDate(e.target.value)} />
          <div className="cv-chips" role="group" aria-label="Show">
            {FILTERS.map(([id, label]) => <button key={id} aria-pressed={filter === id} onClick={() => setFilter(id)}>{label}</button>)}
          </div>
        </div>
        {loaded.date !== date ? <p className="cv-say">Loading</p>
          : loaded.error ? <p className="cv-bad" role="alert">{loaded.error}</p>
          : !views.length ? <p className="cv-say">{loaded.views.length ? "Nothing matches this filter." : "Nobody watched on this day."}</p>
          : (
            <ul className="cv-log">
              {views.map(v => (
                <li key={v.id}>
                  <div>
                    <b>{v.name}</b> <span>{roleWord(v.role)}</span>
                    <p>{v.places.join(", ") || "No camera"}</p>
                    {v.refused && <p className="cv-bad" title={v.reason}>Refused: {DENY_REASONS[v.reason] || v.reason || "reason not recorded"}</p>}
                    <small>{[v.email !== v.name && v.email, v.ip.replace("::ffff:", "")].filter(Boolean).join(" · ")}</small>
                  </div>
                  <time>{time(v)}</time>
                </li>
              ))}
            </ul>
          )}
      </Drawer>
    </section>
  );
}
