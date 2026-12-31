/**
 * ReportCenter.jsx — Report Center (desktop only)
 * ─────────────────────────────────────────────────────────────────────
 * The school's reports in one place, read-only, each table downloadable as
 * CSV: Student attendance · Fees & billing · Staff · Admissions & enrolment ·
 * Staff checklists · Tally export (owners and admins: accounting vouchers
 * as a Tally import file and a day-book CSV).
 *
 * Desktop only. On a phone-sized screen (the staff phone app, or a narrow
 * window) this page asks for a computer instead of rendering wide tables
 * into a phone. No phone surface links here: the Care tab lists only
 * modules with surfaces.care (this has none), and Control Center hides
 * cards marked desktopOnly.
 *
 * Tabs come from the server: a section shows when the role can open the
 * module it reports on and the school's plan includes it. Locked ones are
 * listed with the reason, so nobody wonders where Fees went.
 *
 * URL: ?tab=attendance|fees|staff|admissions|checklists|vaccination|tally
 */
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Monitor, Lock } from "lucide-react";
import { PageShell, PageHeader, Tabs } from "../../components/ui";
import { useIsMobile } from "../../hooks/useIsMobile";
import reportCenterService, { reportError } from "../../services/reportCenterService";
import { ErrorLine } from "./reportKit";
import { muted, card } from "./reportUtils";
import AttendanceReport from "./AttendanceReport";
import GateReport from "./GateReport";
import VisitorReport from "./VisitorReport";
import FeesReport from "./FeesReport";
import StaffReport from "./StaffReport";
import AdmissionsReport from "./AdmissionsReport";
import ChecklistsReport from "./ChecklistsReport";
import VaccinationReport from "./VaccinationReport";
import TallyReport from "./TallyReport";

const VIEWS = { attendance: AttendanceReport, gate: GateReport, visitors: VisitorReport, fees: FeesReport, staff: StaffReport, admissions: AdmissionsReport, checklists: ChecklistsReport, vaccination: VaccinationReport, tally: TallyReport };
const LOCK_TEXT = {
  plan: "Not included in your school's plan.",
  role: "Your role cannot open this module.",
};

export default function ReportCenter() {
  const isPhone = useIsMobile();
  if (isPhone) return <UseAComputer />;
  return <ReportCenterDesktop />;
}

function UseAComputer() {
  return (
    <div style={{ padding: "48px 24px", textAlign: "center", maxWidth: 420, margin: "0 auto" }}>
      <Monitor size={40} style={{ color: "var(--yd-text-muted)" }} aria-hidden />
      <h1 style={{ fontSize: 20, margin: "16px 0 8px", color: "var(--yd-charcoal)" }}>Open Report Center on a computer</h1>
      <p style={muted}>
        Report Center has wide tables and downloads, so it is only available on a laptop or desktop.
        Sign in there with the same account.
      </p>
    </div>
  );
}

function ReportCenterDesktop() {
  const [params, setParams] = useSearchParams();
  const [meta, setMeta] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try { setMeta(await reportCenterService.sections()); }
    catch (e) { setError(await reportError(e, "Could not open Report Center.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const open = (meta?.sections || []).filter(s => s.available);
  const locked = (meta?.sections || []).filter(s => !s.available);
  const asked = params.get("tab");
  const tab = open.find(s => s.id === asked)?.id || open[0]?.id || "";
  const View = VIEWS[tab];

  const header = (
    <PageHeader
      title="Report Center"
      subtitle="Attendance, the gate and visitor registers, fees, staff, admissions, checklists and vaccinations, with downloads for each table (the registers as PDFs too), and the Tally export"
      onRefresh={load}
    />
  );

  return (
    <PageShell header={header}>
      <ErrorLine error={error} onRetry={load} />
      {!meta && !error && <p style={muted}>Loading…</p>}

      {meta && open.length === 0 && (
        <div style={{ ...card, padding: 24 }}>
          <p style={{ margin: 0 }}>None of the reports are open to your role yet. Ask the school owner to give you access to the modules you need.</p>
        </div>
      )}

      {open.length > 0 && (
        <>
          <div style={{ marginBottom: 16 }}>
            <Tabs
              tabs={open.map(s => ({ id: s.id, label: s.label }))}
              activeTab={tab}
              onChange={id => setParams(p => { const n = new URLSearchParams(p); n.set("tab", id); return n; }, { replace: true })}
            />
          </div>
          {/* key: a new tab starts with its own default filters */}
          {View && <View key={tab} canExport={!!meta.can?.export} />}
        </>
      )}

      {locked.length > 0 && (
        <div style={{ ...muted, display: "flex", flexWrap: "wrap", gap: 16, marginTop: 24, paddingTop: 12, borderTop: "1px solid var(--yd-border)" }}>
          {locked.map(s => (
            <span key={s.id} style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <Lock size={12} aria-hidden /> {s.label}: {LOCK_TEXT[s.reason] || "Not available."}
            </span>
          ))}
        </div>
      )}
    </PageShell>
  );
}
