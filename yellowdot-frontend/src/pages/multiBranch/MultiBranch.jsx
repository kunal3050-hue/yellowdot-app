/**
 * MultiBranch.jsx — Multi-branch Dashboard (owners, desktop only)
 * ─────────────────────────────────────────────────────────────────────
 * Every centre this owner runs, side by side, for one month: children and
 * occupancy, attendance, fees, profit, admissions, staff and compliance.
 * Read-only; each figure comes from that centre's own modules, so a column
 * always agrees with the centre's own pages.
 *
 * Each centre is its own school. Other centres appear only when KUE BOXS Care
 * has linked them in a centre group; until then the page shows this centre
 * alone and says how to link the rest.
 *
 * Desktop only. On a phone-sized screen this page asks for a computer. No
 * phone surface links here (no surfaces.care; Control Center hides it).
 *
 * URL: ?month=YYYY-MM
 */
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Monitor, Download, Link2 } from "lucide-react";
import { PageShell, PageHeader, Button, useToast } from "../../components/ui";
import { useIsMobile } from "../../hooks/useIsMobile";
import multiBranchService from "../../services/multiBranchService";
import { reportError } from "../../services/reportCenterService";
import { ErrorLine, MonthPicker } from "../reportCenter/reportKit";
import { muted, card, th, td, inr, pct, num, fmtMonth, fmtDate } from "../reportCenter/reportUtils";
import { schoolToday } from "../../utils/schoolDate";

export default function MultiBranch() {
  const isPhone = useIsMobile();
  if (isPhone) return <UseAComputer />;
  return <MultiBranchDesktop />;
}

function UseAComputer() {
  return (
    <div style={{ padding: "48px 24px", textAlign: "center", maxWidth: 420, margin: "0 auto" }}>
      <Monitor size={40} style={{ color: "var(--yd-text-muted)" }} aria-hidden />
      <h1 style={{ fontSize: 20, margin: "16px 0 8px", color: "var(--yd-charcoal)" }}>Open the Multi-branch Dashboard on a computer</h1>
      <p style={muted}>
        It compares every centre side by side in a wide table, so it is only available on a laptop or desktop.
        Sign in there with the same account.
      </p>
    </div>
  );
}

// ── Formatting ──────────────────────────────────────────────────────────────

const DASH = "—";
const has = v => typeof v === "number" && Number.isFinite(v);
const money = v => (has(v) ? (v < 0 ? `−${inr(-v)}` : inr(v)) : DASH);
const count = v => (has(v) ? num(v) : DASH);
const rate = v => (has(v) ? pct(v) : DASH);
const ofTotal = (part, whole) => (has(part) && has(whole) ? `${num(part)} / ${num(whole)}` : count(part));

const TONE = { bad: "var(--yd-danger)", good: "var(--yd-success, #15803d)" };

/**
 * The rows of the comparison table, grouped. Each row: label, value(centre),
 * total(totals) — omit total when a sum across centres means nothing — and
 * tone(value) for figures that need a second look.
 */
function sections(isCurrent) {
  const today = isCurrent ? [
    { label: "Attendance today", value: c => rate(c.attendance?.today?.rate), raw: c => c.attendance?.today?.rate, total: t => rate(t.todayRate), rawTotal: t => t.todayRate, tone: v => (has(v) && v < 75 ? "bad" : null) },
  ] : [];
  const staffToday = isCurrent ? [
    { label: "Staff present today", value: c => ofTotal(c.staff?.presentToday, c.staff?.onRoll), total: t => ofTotal(t.staffPresent, t.staffOnRoll) },
  ] : [];
  return [
    {
      title: "Children & attendance",
      rows: [
        { label: "Children enrolled", value: c => count(c.enrolment?.active), total: t => count(t.enrolled) },
        { label: "Capacity (active batches)", value: c => count(c.enrolment?.capacity), total: t => count(t.capacity) },
        { label: "Occupancy", value: c => rate(c.enrolment?.occupancy), raw: c => c.enrolment?.occupancy, total: t => rate(t.occupancy), rawTotal: t => t.occupancy, tone: v => (has(v) && v < 60 ? "bad" : null) },
        { label: "Joined this month", value: c => count(c.enrolment?.joined), total: t => count(t.joined) },
        ...today,
        { label: "Attendance this month", value: c => rate(c.attendance?.monthRate), raw: c => c.attendance?.monthRate, tone: v => (has(v) && v < 75 ? "bad" : null) },
        { label: "Children below minimum attendance", value: c => (has(c.attendance?.belowMinimum) ? `${count(c.attendance.belowMinimum)} (under ${c.attendance.minAttendance}%)` : count(null)) },
      ],
    },
    {
      title: "Fees & profit",
      rows: [
        { label: "Billed this month", value: c => money(c.fees?.billed), total: t => money(t.billed) },
        { label: "Collected this month", value: c => money(c.fees?.collected), total: t => money(t.collected) },
        { label: "Collected %", value: c => rate(c.fees?.collectionRate), raw: c => c.fees?.collectionRate, total: t => rate(t.collectionRate), rawTotal: t => t.collectionRate, tone: v => (has(v) && v < 80 ? "bad" : null) },
        { label: "Outstanding today", value: c => money(c.fees?.outstanding), total: t => money(t.outstanding) },
        { label: "Overdue today", value: c => money(c.fees?.overdueAmount), raw: c => c.fees?.overdueAmount, total: t => money(t.overdueAmount), rawTotal: t => t.overdueAmount, tone: v => (has(v) && v > 0 ? "bad" : null) },
        { label: "Fee income received", value: c => money(c.profit?.income), total: t => money(t.income) },
        { label: "Expenses (approved)", value: c => money(c.profit?.expenses), total: t => money(t.expenses) },
        { label: "Payroll", value: c => money(c.profit?.payroll), total: t => money(t.payroll) },
        { label: "Profit", strong: true, value: c => money(c.profit?.profit), raw: c => c.profit?.profit, total: t => money(t.profit), rawTotal: t => t.profit, tone: v => (has(v) && v !== 0 ? (v < 0 ? "bad" : "good") : null) },
        { label: "Margin", value: c => rate(c.profit?.margin), total: t => rate(t.margin) },
      ],
    },
    {
      title: "Admissions",
      rows: [
        { label: "Enquiries received", value: c => count(c.admissions?.received), total: t => count(t.enquiries) },
        { label: "Admitted", value: c => count(c.admissions?.admitted), total: t => count(t.admitted) },
        { label: "Conversion", value: c => rate(c.admissions?.conversion), total: t => rate(t.conversion) },
        { label: "Open enquiries", value: c => count(c.admissions?.open) },
        { label: "Follow-ups due", value: c => count(c.admissions?.followUpsDue), total: t => count(t.followUpsDue) },
      ],
    },
    {
      title: "Staff & compliance",
      rows: [
        ...staffToday,
        { label: "Checklists done", value: c => rate(c.staff?.checklistRate), raw: c => c.staff?.checklistRate, tone: v => (has(v) && v < 80 ? "bad" : null) },
        { label: "Checklists overdue", value: c => count(c.staff?.checklistsOverdue), raw: c => c.staff?.checklistsOverdue, total: t => count(t.checklistsOverdue), rawTotal: t => t.checklistsOverdue, tone: v => (has(v) && v > 0 ? "bad" : null) },
        { label: "Checklists missed", value: c => count(c.staff?.checklistsMissed) },
        { label: "Open incidents", value: c => count(c.staff?.openIncidents), raw: c => c.staff?.openIncidents, total: t => count(t.openIncidents), rawTotal: t => t.openIncidents, tone: v => (has(v) && v > 0 ? "bad" : null) },
      ],
    },
  ];
}

const SECTION_LABEL = { enrolment: "children", attendance: "attendance", fees: "fees", profit: "profit", admissions: "admissions", staff: "staff" };

// ── Page ────────────────────────────────────────────────────────────────────

function MultiBranchDesktop() {
  const [params, setParams] = useSearchParams();
  const thisMonth = schoolToday().slice(0, 7);
  const month = /^\d{4}-\d{2}$/.test(params.get("month") || "") ? params.get("month") : thisMonth;
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const { show } = useToast();

  const load = useCallback(async () => {
    setError("");
    setLoading(true);
    try { setData(await multiBranchService.dashboard(month)); }
    catch (e) { setError(await reportError(e, "Could not load the dashboard.")); }
    finally { setLoading(false); }
  }, [month]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const setMonth = m => setParams(p => { const n = new URLSearchParams(p); n.set("month", m); return n; }, { replace: true });

  async function download() {
    setDownloading(true);
    try { await multiBranchService.download(month); }
    catch (e) { show(await reportError(e, "Could not download the dashboard."), "error"); }
    finally { setDownloading(false); }
  }

  const centres = data?.centres || [];
  const many = centres.length > 1;
  const period = data ? (data.isCurrent ? `${fmtMonth(data.month)} so far (to ${fmtDate(data.to)})` : fmtMonth(data.month)) : "";

  const header = (
    <PageHeader
      title="Multi-branch Dashboard"
      subtitle={data?.groups?.length ? data.groups.map(g => g.name).join(" · ") : "Every centre you run, side by side"}
      onRefresh={load}
      actions={
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <MonthPicker value={month} onChange={setMonth} />
          {data?.can?.export && (
            <Button size="sm" variant="outline" onClick={download} disabled={downloading || loading}>
              <Download size={14} aria-hidden /> {downloading ? "Preparing…" : "Download CSV"}
            </Button>
          )}
        </div>
      }
    />
  );

  return (
    <PageShell header={header}>
      <ErrorLine error={error} onRetry={load} />
      {loading && !data && <p style={muted}>Loading every centre… this can take a few seconds.</p>}

      {data && (
        <>
          {!many && (
            <div style={{ ...card, padding: "12px 16px", marginBottom: 16, display: "flex", gap: 10, alignItems: "flex-start" }}>
              <Link2 size={16} style={{ color: "var(--yd-text-muted)", marginTop: 2 }} aria-hidden />
              <p style={{ margin: 0, fontSize: 13 }}>
                Only this centre is shown. To compare your other centres here, ask KUE BOXS Care to link them to
                your account — each centre needs to be set up as its own school first.
              </p>
            </div>
          )}

          <Tiles totals={data.totals} isCurrent={data.isCurrent} many={many} />

          <p style={{ ...muted, margin: "0 0 8px" }}>{period}{loading ? " · refreshing…" : ""}</p>
          <Comparison data={data} many={many} />
          <Problems centres={centres} />
        </>
      )}
    </PageShell>
  );
}

function Tile({ label, value, sub, tone }) {
  return (
    <div style={{ ...card, padding: "14px 16px" }}>
      <div style={muted}>{label}</div>
      <div style={{ fontSize: 22, fontWeight: 700, margin: "4px 0 2px", color: tone ? TONE[tone] : "var(--yd-charcoal)" }}>{value}</div>
      {sub && <div style={{ ...muted, fontSize: 12 }}>{sub}</div>}
    </div>
  );
}

function Tiles({ totals: t, isCurrent, many }) {
  const scope = many ? `across ${t.centres} centres` : "this centre";
  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 12, marginBottom: 20 }}>
      <Tile label="Children enrolled" value={count(t.enrolled)} sub={has(t.occupancy) ? `${pct(t.occupancy)} of ${num(t.capacity)} places` : scope} />
      {isCurrent && <Tile label="Attendance today" value={rate(t.todayRate)} sub={has(t.todayMarked) ? `${num(t.todayAttended)} of ${num(t.todayMarked)} marked` : "Not marked yet"} tone={has(t.todayRate) && t.todayRate < 75 ? "bad" : null} />}
      <Tile label="Fees collected" value={money(t.collected)} sub={has(t.billed) ? `${rate(t.collectionRate)} of ${money(t.billed)} billed` : scope} />
      <Tile label="Profit" value={money(t.profit)} sub={has(t.margin) ? `${pct(t.margin)} margin` : "Income less expenses and payroll"} tone={has(t.profit) && t.profit !== 0 ? (t.profit < 0 ? "bad" : "good") : null} />
      <Tile label="Enquiries" value={count(t.enquiries)} sub={has(t.admitted) ? `${num(t.admitted)} admitted${has(t.conversion) ? ` · ${pct(t.conversion)}` : ""}` : scope} />
      <Tile label="Open incidents" value={count(t.openIncidents)} sub={has(t.checklistsOverdue) ? `${num(t.checklistsOverdue)} checklists overdue` : scope} tone={has(t.openIncidents) && t.openIncidents > 0 ? "bad" : null} />
    </div>
  );
}

function Comparison({ data, many }) {
  const { centres, totals, home } = data;
  const groups = sections(data.isCurrent);
  const cols = centres.length + (many ? 1 : 0);
  const cell = { ...td, textAlign: "right", whiteSpace: "nowrap", fontVariantNumeric: "tabular-nums" };

  const shade = (row, v) => {
    const tone = row.tone && row.tone(v);
    return tone ? { color: TONE[tone], fontWeight: 600 } : null;
  };

  return (
    <div style={{ ...card, overflowX: "auto", marginBottom: 16 }}>
      <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
        <thead>
          <tr style={{ background: "var(--yd-surface-muted, var(--yd-bg))", textAlign: "left" }}>
            <th style={{ ...th, position: "sticky", left: 0, background: "inherit", minWidth: 200 }} scope="col">&nbsp;</th>
            {centres.map(c => (
              <th key={c.schoolId} scope="col" style={{ ...th, textAlign: "right" }}>
                {c.name}
                {c.schoolId === home && many && <div style={{ ...muted, fontSize: 11, fontWeight: 400 }}>You are signed in here</div>}
                {c.status && c.status !== "active" && c.status !== "trial" && <div style={{ fontSize: 11, color: "var(--yd-danger)", fontWeight: 400 }}>{c.status}</div>}
              </th>
            ))}
            {many && <th scope="col" style={{ ...th, textAlign: "right", borderLeft: "1px solid var(--yd-border)" }}>All centres</th>}
          </tr>
        </thead>
        <tbody>
          {groups.map(g => (
            <SectionRows key={g.title} group={g} cols={cols}>
              {g.rows.map(row => (
                <tr key={row.label} style={{ borderTop: "1px solid var(--yd-border)" }}>
                  <th scope="row" style={{ ...td, textAlign: "left", fontWeight: row.strong ? 700 : 500, position: "sticky", left: 0, background: "var(--yd-surface)" }}>{row.label}</th>
                  {centres.map(c => (
                    <td key={c.schoolId} style={{ ...cell, fontWeight: row.strong ? 700 : 400, ...(row.raw ? shade(row, row.raw(c)) : null) }}>{row.value(c)}</td>
                  ))}
                  {many && (
                    <td style={{ ...cell, borderLeft: "1px solid var(--yd-border)", fontWeight: 600, ...(row.rawTotal ? shade(row, row.rawTotal(totals)) : null) }}>
                      {row.total ? row.total(totals) : DASH}
                    </td>
                  )}
                </tr>
              ))}
            </SectionRows>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function SectionRows({ group, cols, children }) {
  return (
    <>
      <tr style={{ borderTop: "1px solid var(--yd-border)" }}>
        <th colSpan={cols + 1} scope="colgroup" style={{ ...th, textAlign: "left", fontSize: 12, textTransform: "uppercase", letterSpacing: 0.4, color: "var(--yd-text-muted)", paddingTop: 16 }}>
          {group.title}
        </th>
      </tr>
      {children}
    </>
  );
}

/** Sections that could not be loaded for a centre, so a dash is never mistaken for zero. */
function Problems({ centres }) {
  const broken = centres.filter(c => c.errors?.length);
  if (!broken.length) return <p style={{ ...muted, fontSize: 12 }}>A dash means there is nothing recorded for that figure yet.</p>;
  return (
    <div style={{ ...muted, fontSize: 12 }}>
      A dash means nothing is recorded yet, except where a figure could not be loaded:{" "}
      {broken.map(c => `${c.name} (${[...new Set(c.errors)].map(e => SECTION_LABEL[e] || e).join(", ")})`).join("; ")}.
      Refresh to try again.
    </div>
  );
}
