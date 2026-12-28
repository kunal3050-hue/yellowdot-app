/**
 * HqOverview.jsx — Franchise head office · every franchise's totals for a month
 * Counts and sums only; the API sends no names, salaries, expenses or profit.
 */
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { PageShell, PageHeader, Badge } from "../../components/ui";
import { hq } from "../../services/franchiseService";
import { reportError } from "../../services/reportCenterService";
import { ErrorLine, MonthPicker } from "../reportCenter/reportKit";
import { card, muted, th, td, num, pct, fmtMonth, fmtDate } from "../reportCenter/reportUtils";
import { schoolToday } from "../../utils/schoolDate";
import { money, renewalText, RENEWAL_TONE } from "./franchiseUtils";

const count = v => (typeof v === "number" ? num(v) : "—");
const rate = v => (typeof v === "number" ? pct(v) : "—");

const fixesText = a => `${num(a.openFixes)} to fix${a.overdueFixes ? `, ${num(a.overdueFixes)} late` : ""}`;

const COLUMNS = [
  { label: "Children",         value: c => count(c.children?.enrolled), total: t => count(t.enrolled) },
  { label: "Capacity",         value: c => count(c.children?.capacity) },
  { label: "Joined",           value: c => count(c.children?.joined), total: t => count(t.joined) },
  { label: "Attendance",       value: c => rate(c.attendance?.monthRate) },
  { label: "Fees billed",      value: c => money(c.fees?.billed), total: t => money(t.billed) },
  { label: "Fees collected",   value: c => money(c.fees?.collected), total: t => money(t.collected) },
  { label: "Outstanding now",  value: c => money(c.fees?.outstanding), total: t => money(t.outstanding) },
  { label: "Enquiries",        value: c => count(c.admissions?.enquiries), total: t => count(t.enquiries) },
  { label: "Admitted",         value: c => count(c.admissions?.admitted), total: t => count(t.admitted) },
  { label: "Last audit",       value: c => <>{rate(c.audits?.score)}{c.audits?.openFixes > 0 && <div style={{ ...muted, fontSize: 12 }}>{fixesText(c.audits)}</div>}</> },
];

export default function HqOverview() {
  const [month, setMonth] = useState(schoolToday().slice(0, 7));
  const [data, setData] = useState(null);
  const [register, setRegister] = useState(null);
  const [unpaid, setUnpaid] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [o, r, s] = await Promise.all([hq.overview(month), hq.register(), hq.statements(month)]);
      setData(o); setRegister(r); setUnpaid(s.unpaid);
    } catch (e) { setError(await reportError(e, "Could not load the overview.")); }
    finally { setLoading(false); }
  }, [month]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const t = data?.totals;
  const reminders = (register?.franchises || []).filter(f => ["due", "expired"].includes(f.renewal.state));
  const toCheck = (data?.centres || []).reduce((n, c) => n + (c.audits?.toCheck || 0), 0);
  const broken = (data?.centres || []).filter(c => c.errors.length);
  const cell = { ...td, textAlign: "right", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" };

  return (
    <PageShell header={
      <PageHeader title={register?.org.name || "Overview"} subtitle="Every franchise, side by side"
        actions={<MonthPicker value={month} onChange={setMonth} />} />
    }>
      <ErrorLine error={error} onRetry={load} />
      {loading && !data && <p style={muted}>Loading every franchise… this can take a few seconds.</p>}

      {reminders.length > 0 && (
        <section style={{ ...card, padding: "14px 16px", marginBottom: 16 }} aria-label="Agreement renewals">
          <h2 style={{ fontSize: 14, margin: "0 0 8px" }}>Agreements to renew</h2>
          {reminders.map(f => (
            <div key={f.franchiseId} style={{ display: "flex", gap: 10, alignItems: "center", padding: "4px 0", fontSize: 14 }}>
              <Badge variant={RENEWAL_TONE[f.renewal.state]}>{renewalText(f.renewal)}</Badge>
              <Link to="/franchise-hq/franchises" style={{ textDecoration: "underline" }}>{f.name}</Link>
              <span style={muted}>ends {fmtDate(f.endDate)}</span>
            </div>
          ))}
        </section>
      )}

      {toCheck > 0 && (
        <p style={{ ...card, padding: "12px 16px", margin: "0 0 16px", fontSize: 14 }}>
          {toCheck} {toCheck === 1 ? "fix has" : "fixes have"} new proof to check. <Link to="/franchise-hq/audits?tab=fixes" style={{ textDecoration: "underline" }}>Check now</Link>
        </p>
      )}

      {data && <Pipeline {...data.pipeline} />}

      {t && (
        <>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12, marginBottom: 20 }}>
            <Tile label="Franchises" value={num(t.centres)} />
            <Tile label="Children" value={count(t.enrolled)} sub={`${count(t.joined)} joined in ${fmtMonth(data.month)}`} />
            <Tile label="Fees collected" value={money(t.collected)} sub={`of ${money(t.billed)} billed`} />
            <Tile label="Royalty unpaid" value={money(unpaid?.total)} sub={`${num(unpaid?.count)} statements, all months`} />
          </div>
          {data.centres.length === 0 ? (
            <div style={{ ...card, padding: 32, textAlign: "center" }}>
              <p style={{ margin: "0 0 4px", fontWeight: 600 }}>No schools linked yet</p>
              <p style={{ ...muted, margin: 0 }}>Ask KUE BOXS Care to link your franchise schools to this account.</p>
            </div>
          ) : (
            <div style={{ ...card, overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead>
                  <tr>
                    <th scope="col" style={{ ...th, textAlign: "left" }}>Franchise</th>
                    {COLUMNS.map(c => <th key={c.label} scope="col" style={{ ...th, textAlign: "right" }}>{c.label}</th>)}
                  </tr>
                </thead>
                <tbody>
                  {data.centres.map(c => (
                    <tr key={c.schoolId} style={{ borderTop: "1px solid var(--yd-border)" }}>
                      <th scope="row" style={{ ...td, textAlign: "left", fontWeight: 600 }}>{c.name}{c.city && <div style={{ ...muted, fontSize: 12, fontWeight: 400 }}>{c.city}</div>}</th>
                      {COLUMNS.map(k => <td key={k.label} style={cell}>{k.value(c)}</td>)}
                    </tr>
                  ))}
                  <tr style={{ borderTop: "2px solid var(--yd-border)", fontWeight: 700 }}>
                    <th scope="row" style={{ ...td, textAlign: "left" }}>All franchises</th>
                    {COLUMNS.map(k => <td key={k.label} style={cell}>{k.total ? k.total(t) : ""}</td>)}
                  </tr>
                </tbody>
              </table>
            </div>
          )}
          <p style={{ ...muted, fontSize: 12, marginTop: 8 }}>
            {broken.length > 0
              ? `Could not load everything for ${broken.map(c => c.name).join(", ")}. A dash there may not mean zero.`
              : "A dash means nothing is recorded yet. Fees count only what each school has entered in the app."}
            {loading ? " Refreshing…" : ""}
          </p>
        </>
      )}
    </PageShell>
  );
}

/** Enquiries to follow up today, and centres on their way to opening. */
function Pipeline({ due, opening }) {
  if (!due.length && !opening.length) return null;
  const row = { display: "flex", gap: 10, alignItems: "center", flexWrap: "wrap", padding: "4px 0", fontSize: 14 };
  const link = e => <Link to={`/franchise-hq/enquiries/${e.enquiryId}`} style={{ textDecoration: "underline" }}>{e.name}</Link>;
  const today = schoolToday();
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(340px, 1fr))", gap: 16, marginBottom: 16 }}>
      {due.length > 0 && (
        <section style={{ ...card, padding: "14px 16px" }}>
          <h2 style={{ fontSize: 14, margin: "0 0 8px" }}>Enquiries to follow up</h2>
          {due.slice(0, 5).map(e => (
            <div key={e.enquiryId} style={row}>
              <Badge variant={e.nextDate < today ? "danger" : "warn"}>{e.nextDate < today ? `Since ${fmtDate(e.nextDate)}` : "Today"}</Badge>
              {link(e)}<span style={muted}>{e.nextNote}</span>
            </div>
          ))}
          {due.length > 5 && <Link to="/franchise-hq/enquiries" style={{ fontSize: 13, textDecoration: "underline" }}>See all {due.length}</Link>}
        </section>
      )}
      {opening.length > 0 && (
        <section style={{ ...card, padding: "14px 16px" }}>
          <h2 style={{ fontSize: 14, margin: "0 0 8px" }}>Centres opening</h2>
          {opening.map(e => (
            <div key={e.enquiryId} style={row}>
              {link(e)}<span style={muted}>{[e.city, `opens ${fmtDate(e.date)}`, `${e.done} of ${e.total} jobs done`].filter(Boolean).join(" · ")}</span>
              {e.late > 0 && <Badge variant="danger">{e.late} late</Badge>}
            </div>
          ))}
        </section>
      )}
    </div>
  );
}

function Tile({ label, value, sub }) {
  return (
    <div style={{ ...card, padding: "14px 16px" }}>
      <div style={muted}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, margin: "4px 0 2px", color: "var(--yd-charcoal)" }}>{value}</div>
      {sub && <div style={{ ...muted, fontSize: 12 }}>{sub}</div>}
    </div>
  );
}
