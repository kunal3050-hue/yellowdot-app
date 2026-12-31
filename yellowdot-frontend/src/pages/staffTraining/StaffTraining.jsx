/**
 * StaffTraining.jsx — Staff Training
 * ─────────────────────────────────────────────────────────────────────
 * Training & Reviews › Courses & sessions (one row per person is on the
 * Everyone tab, pages/staff/development/StaffDevelopment.jsx).
 * Tabs: My training (everyone) · Who is missing what · Records · Sessions ·
 * Trainings (managers: holders of staff-training-manage). Expiry and session
 * reminders are sent by the server (staffDevelopmentReminders.js).
 *
 * On a phone this page renders staffMobile/screens/PhoneTraining.jsx.
 */
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useIsMobile } from "../../hooks/useIsMobile";
import { PageShell, PageHeader, Tabs, Button, useToast } from "../../components/ui";
import trainingService, { trainingError } from "../../services/trainingService";
import PhoneTraining from "../../staffMobile/screens/PhoneTraining";
import MyTraining from "./MyTraining";
import ComplianceTab from "./ComplianceTab";
import RecordsTab from "./RecordsTab";
import SessionsTab from "./SessionsTab";
import TrainingsTab from "./TrainingsTab";
import { errorBox, muted } from "./trainingMeta";

export default function StaffTraining() {
  return useIsMobile() ? <PhoneTraining /> : <TrainingDesktop />;
}

const MANAGE_TABS = [
  { id: "compliance", label: "Who is missing what", Tab: ComplianceTab },
  { id: "records",    label: "Records",             Tab: RecordsTab },
  { id: "sessions",   label: "Sessions",            Tab: SessionsTab },
  { id: "trainings",  label: "Trainings and courses", Tab: TrainingsTab },
];

function TrainingDesktop() {
  const { show: toast } = useToast();
  const [params, setParams] = useSearchParams();
  const [meta, setMeta] = useState(null);
  const [options, setOptions] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try {
      const m = await trainingService.meta();
      if (m.can.manage) setOptions(await trainingService.options());
      setMeta(m);
    } catch (e) { setError(trainingError(e, "Could not open training.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const picked = meta?.can.manage ? MANAGE_TABS.find(t => t.id === params.get("tab")) : null;
  const Tab = picked?.Tab;
  return (
    <PageShell header={<PageHeader title="Training" tag="Staff" subtitle={meta?.can.manage ? "Sessions, records and short courses" : "Certificates, sessions and short courses"} />}>
      {error && <div style={errorBox}>{error} <Button size="xs" variant="ghost" onClick={load}>Try again</Button></div>}
      {meta?.can.manage && (
        <div style={{ marginBottom: 16 }}>
          <Tabs variant="pill" tabs={[{ id: "mine", label: "My training" }, ...MANAGE_TABS.map(({ id, label }) => ({ id, label }))]} activeTab={picked?.id || "mine"}
            onChange={t => setParams(t === "mine" ? {} : { tab: t }, { replace: true })} />
        </div>
      )}
      {!meta ? !error && <p style={muted}>Loading…</p> : Tab ? <Tab meta={meta} options={options} toast={toast} /> : <MyTraining toast={toast} />}
    </PageShell>
  );
}
