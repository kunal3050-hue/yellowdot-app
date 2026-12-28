/**
 * HqEnquiries.jsx — Franchise head office · people who want a franchise
 * Enquiries: one list, filtered by stage; what is due comes first.
 * Opening checklist: what every new centre has to get done before it opens.
 */
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { PageShell, PageHeader, Button, Badge, Input, Tabs } from "../../components/ui";
import { enquiries as api } from "../../services/franchiseService";
import { reportError } from "../../services/reportCenterService";
import { ErrorLine } from "../reportCenter/reportKit";
import { card, muted, th, td, fmtDate } from "../reportCenter/reportUtils";
import { schoolToday } from "../../utils/schoolDate";
import ChecklistEditor from "./ChecklistEditor";
import EnquiryForm from "./EnquiryForm";
import { STAGE, STAGES, SOURCES, REASONS, contactText, labelOf } from "./enquiryUtils";

const inFilter = {
  active: e => !e.closed && e.stage !== "live",
  closed: e => !!e.closed,
  ...Object.fromEntries(STAGES.map(s => [s.id, e => !e.closed && e.stage === s.id])),
};

export default function HqEnquiries() {
  const [params, setParams] = useSearchParams();
  const tab = params.get("tab") === "checklist" ? "checklist" : "enquiries";
  const [list, setList] = useState(null);
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const [dirty, setDirty] = useState(false);      // the checklist has unsaved changes
  const navigate = useNavigate();

  const load = useCallback(async () => {
    setError("");
    try { setList(await api.list()); }
    catch (e) { setError(await reportError(e, "Could not load the enquiries.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  function go(t) {
    if (dirty && !window.confirm("Leave without saving the checklist?")) return;
    setDirty(false);
    setParams(t === "enquiries" ? {} : { tab: t }, { replace: true });
  }
  return (
    <PageShell header={<PageHeader title="Enquiries" subtitle="From the first call to an open centre"
      actions={<Button size="sm" variant="primary" onClick={() => setAdding(true)}>Add an enquiry</Button>} />}>
      <div style={{ marginBottom: 16 }}>
        <Tabs activeTab={tab} onChange={go} tabs={[{ id: "enquiries", label: "Enquiries" }, { id: "checklist", label: "Opening checklist" }]} />
      </div>
      {tab === "checklist" ? <ChecklistEditor api={api} onDirty={setDirty} appliesTo="openings you start" withDays /> : (
        <>
          <ErrorLine error={error} onRetry={load} />
          {!list ? !error && <p style={muted}>Loading…</p> : <EnquiryList list={list} />}
        </>
      )}
      {adding && <EnquiryForm enquiry={null} onClose={() => setAdding(false)} onSaved={e => navigate(`/franchise-hq/enquiries/${e.enquiryId}`)} />}
    </PageShell>
  );
}

function EnquiryList({ list }) {
  const [filter, setFilter] = useState("active");
  const [search, setSearch] = useState("");
  const today = schoolToday();
  if (!list.length) {
    return (
      <div style={{ ...card, padding: 32, textAlign: "center" }}>
        <p style={{ margin: "0 0 4px", fontWeight: 600 }}>No enquiries yet</p>
        <p style={{ ...muted, margin: 0 }}>Add each person who asks about a franchise, and set what to do next so nobody is forgotten.</p>
      </div>
    );
  }
  const q = search.trim().toLowerCase();
  const shown = list.filter(inFilter[filter])
    .filter(e => !q || [e.name, e.city, e.phone, e.email].some(x => x.toLowerCase().includes(q)))
    // Due first, oldest date on top; the rest stay newest first.
    .sort((a, b) => b.due - a.due || (a.due ? a.nextDate.localeCompare(b.nextDate) : 0));
  const count = id => list.filter(inFilter[id]).length;
  return (
    <>
      <div style={{ display: "flex", gap: 12, alignItems: "center", justifyContent: "space-between", flexWrap: "wrap", marginBottom: 14 }}>
        <Tabs variant="pill" activeTab={filter} onChange={setFilter} tabs={[
          { id: "active", label: "In progress", count: count("active") }, ...STAGES.map(s => ({ id: s.id, label: s.label, count: count(s.id) })), { id: "closed", label: "Closed", count: count("closed") }]} />
        <div style={{ width: 220 }}><Input type="search" aria-label="Search enquiries" placeholder="Name, city or phone" value={search} onChange={e => setSearch(e.target.value)} /></div>
      </div>
      {shown.length === 0 ? <p style={muted}>{q ? "Nobody here matches that." : "Nobody is at this step."}</p> : (
        <div style={{ ...card, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead><tr style={{ textAlign: "left" }}>{["Name", "Contact", "Step", filter === "closed" ? "Why" : "Next", "Received"].map(h => <th key={h} scope="col" style={th}>{h}</th>)}</tr></thead>
            <tbody>
              {shown.map(e => (
                <tr key={e.enquiryId} style={{ borderTop: "1px solid var(--yd-border)" }}>
                  <th scope="row" style={{ ...td, textAlign: "left", fontWeight: 600 }}>
                    <Link to={`/franchise-hq/enquiries/${e.enquiryId}`} style={{ textDecoration: "underline" }}>{e.name}</Link>
                    {e.city && <div style={{ ...muted, fontWeight: 400 }}>{e.city}</div>}
                  </th>
                  <td style={td}>{contactText(e)}</td>
                  <td style={td}>
                    <Badge variant={e.closed ? "neutral" : STAGE[e.stage].tone}>{STAGE[e.stage].label}</Badge>
                    {e.opening && !e.closed && e.stage === "opening" && (
                      <div style={{ ...muted, marginTop: 4 }}>{e.opening.done} of {e.opening.total} done{e.opening.late > 0 && <span style={{ color: "var(--yd-danger)" }}>, {e.opening.late} late</span>}</div>
                    )}
                  </td>
                  <td style={td}>
                    {e.closed ? labelOf(REASONS, e.closed.reason) : e.nextDate ? (
                      <><span style={e.due ? { color: "var(--yd-danger)", fontWeight: 600 } : undefined}>{e.nextDate === today ? "Today" : fmtDate(e.nextDate)}</span><div style={muted}>{e.nextNote}</div></>
                    ) : e.stage === "live" ? "" : <span style={muted}>Nothing planned</span>}
                  </td>
                  <td style={td}>{fmtDate(e.receivedOn)}<div style={muted}>{labelOf(SOURCES, e.source)}</div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
