/** ComplianceTab.jsx — every employee against every training they must have. */
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Download } from "lucide-react";
import { Badge, Button, KpiCard, KpiRow, Select } from "../../components/ui";
import trainingService, { trainingError } from "../../services/trainingService";
import RecordForm from "./RecordForm";
import { STATE, STATE_ORDER, downloadCsv, empty, errorBox, fmtDay, localToday, muted, table, td, th, toolbar } from "./trainingMeta";

export default function ComplianceTab({ meta, options, toast }) {
  const [, setParams] = useSearchParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [show, setShow] = useState("attention");
  const [trainingId, setTrainingId] = useState("");
  const [adding, setAdding] = useState(null);

  const load = useCallback(async () => {
    setError("");
    try { setData(await trainingService.compliance()); }
    catch (e) { setError(trainingError(e, "Could not load this list.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  if (error) return <div style={errorBox}>{error} <Button size="xs" variant="ghost" onClick={load}>Try again</Button></div>;
  const t = data?.totals;
  const rows = (data?.rows || []).filter(r => (!trainingId || r.trainingId === trainingId)
    && (show === "all" || (show === "attention" ? r.state !== "valid" : r.state === show)));
  const csv = () => downloadCsv(`training-${localToday()}.csv`, ["Employee", "Designation", "Training", "Status", "Completed on", "Valid until"],
    rows.map(r => [r.staffName, r.designationName, r.trainingName, STATE[r.state].label, r.completedOn, r.expiresOn]));

  return (
    <>
      <KpiRow maxWidth={900}>
        <KpiCard label="In order" value={t ? `${t.valid + t.expiring} of ${t.total}` : "—"} loading={!data} />
        <KpiCard label="Missing or expired" value={t ? t.missing + t.expired : "—"} loading={!data} />
        <KpiCard label={`Expiring in ${meta.expiringDays} days`} value={t?.expiring ?? "—"} loading={!data} />
        <KpiCard label="Sent in, to be checked" value={t?.toCheck ?? "—"} loading={!data} />
      </KpiRow>
      {t?.toCheck > 0 && <p style={{ margin: "10px 0 0" }}><Button size="sm" variant="outline" onClick={() => setParams({ tab: "records" })}>Check what staff sent in</Button></p>}
      <div style={toolbar}>
        <div style={{ width: 190 }}>
          <Select label="Show" id="co-show" value={show} onChange={e => setShow(e.target.value)}
            options={[{ value: "attention", label: "Needs attention" }, { value: "all", label: "Everything" }, ...STATE_ORDER.map(s => ({ value: s, label: STATE[s].label }))]} />
        </div>
        <div style={{ width: 220 }}>
          <Select label="Training" id="co-training" value={trainingId} onChange={e => setTrainingId(e.target.value)}
            options={[{ value: "", label: "Every training" }, ...(data?.trainings || []).map(x => ({ value: x.id, label: x.name }))]} />
        </div>
        <div style={{ flex: 1 }} />
        <Button size="sm" variant="outline" leftIcon={<Download size={14} />} disabled={!rows.length} onClick={csv}>Download</Button>
      </div>
      {!data ? <p style={muted}>Loading…</p>
        : !data.trainings.length ? <div style={empty}>No training is required of anyone yet. Set who must have each one on the Trainings tab.</div>
        : !rows.length ? <div style={empty}>{show === "attention" ? "Everyone has what they need. 🎉" : "Nothing to show here."}</div>
        : (
          <div style={{ overflowX: "auto" }}>
            <table style={table}>
              <thead><tr>{["Employee", "Training", "Status", "Valid until", ""].map((h, i) => <th key={i} style={th}>{h}</th>)}</tr></thead>
              <tbody>
                {rows.map(r => (
                  <tr key={`${r.staffId}|${r.trainingId}`}>
                    <td style={td}><strong>{r.staffName}</strong>{r.designationName && <div style={{ ...muted, fontSize: 12 }}>{r.designationName}</div>}</td>
                    <td style={td}>{r.trainingName}</td>
                    <td style={td}><Badge variant={STATE[r.state].variant}>{STATE[r.state].label}</Badge>{r.waiting && r.state !== "waiting" && <span style={{ ...muted, fontSize: 12 }}> Renewal sent in</span>}</td>
                    <td style={td}>{r.completedOn ? fmtDay(r.expiresOn) || "Does not expire" : "—"}</td>
                    <td style={{ ...td, textAlign: "right" }}>{meta.can.create && r.state !== "valid" && !r.waiting && <Button size="xs" variant="ghost" onClick={() => setAdding(r)}>Add record</Button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      {adding && <RecordForm start={{ staffId: adding.staffId, trainingId: adding.trainingId }} trainings={data.trainings} options={options} toast={toast}
        onClose={() => setAdding(null)} onSaved={() => { setAdding(null); load(); }} />}
    </>
  );
}
