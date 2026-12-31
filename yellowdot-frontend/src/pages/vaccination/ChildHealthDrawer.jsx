/**
 * ChildHealthDrawer.jsx — one child's vaccines and growth, for staff.
 * Doses by age with their status; record a dose, verify or send back a
 * parent's report, see the card photo, remove a record. Growth: weight and
 * height against the WHO lines, every measurement with its percentiles and
 * the staff-only flag.
 */
import { useCallback, useEffect, useState } from "react";
import { Drawer, Badge, Button } from "../../components/ui";
import GrowthChart from "../../components/growth/GrowthChart";
import vaccinationService, { vaccinationError } from "../../services/vaccinationService";
import CardEntry from "./CardEntry";
import { cardDoses, DOSE_STATUS, FLAG_LABEL, byGroup, fmtAge, fmtDate, muted, errorBox, field, th, td } from "./vaccinationMeta";

export default function ChildHealthDrawer({ studentId, can, onClose, onChanged, toast }) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [recording, setRecording] = useState(null);   // { code, name, givenOn, note }
  const [busy, setBusy] = useState("");
  const [photo, setPhoto] = useState(null);           // { name, src }
  const [chart, setChart] = useState("weight");
  const [entering, setEntering] = useState(false);    // the whole-card list in place of the doses

  const load = useCallback(async () => {
    setError("");
    try { setData(await vaccinationService.child(studentId)); }
    catch (e) { setError(vaccinationError(e, "Could not load this child.")); }
  }, [studentId]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const act = async (key, fn, done) => {
    setBusy(key);
    try { await fn(); toast?.(done, "success"); await load(); onChanged?.(); }
    catch (e) { toast?.(vaccinationError(e), "error"); }
    finally { setBusy(""); }
  };

  const saveDose = () => act(`rec-${recording.code}`, async () => {
    await vaccinationService.recordDose(studentId, { code: recording.code, givenOn: recording.givenOn, note: recording.note });
    setRecording(null);
  }, can.approve ? "Dose recorded and verified" : "Dose recorded — waiting to be verified");

  const sendBack = rec => {
    const reason = window.prompt(`Why can't ${rec.name} be confirmed? The parent will see this.`);
    if (!reason || !reason.trim()) return;
    act(`rej-${rec.id}`, () => vaccinationService.reject(rec.id, reason.trim()), "Sent back to the parent");
  };

  const showPhoto = async rec => {
    setPhoto({ name: rec.name, src: null });
    try { setPhoto({ name: rec.name, src: (await vaccinationService.photo(rec.id)) || "" }); }
    catch { setPhoto({ name: rec.name, src: "" }); }
  };

  const child = data?.child;
  const growth = data?.growth;
  const points = growth?.points || [];
  const toVerify = (data?.vaccines || []).filter(v => v.status === "reported");
  const missing = cardDoses(data?.vaccines);

  return (
    <Drawer isOpen onClose={onClose} width={720} title={child ? child.studentName : "Child"}>
      {error && <div style={errorBox}>{error} <Button size="xs" variant="ghost" onClick={load}>Try again</Button></div>}
      {!data ? <p style={muted}>Loading…</p> : (
        <div style={{ display: "grid", gap: 20 }}>
          <div style={{ ...muted, fontSize: 13 }}>
            {child.className || "No class"} · {child.dob ? `Born ${fmtDate(child.dob)} (${fmtAge(child.dob, data.today)})` : "No date of birth on file — due dates cannot be worked out"}
            {!child.sex && " · No gender on file — WHO lines cannot be drawn"}
          </div>

          {/* ── Vaccines ── */}
          <section>
            <div style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8 }}>
              <h3 style={{ ...h3, flex: 1 }}>Vaccines</h3>
              {!entering && can.approve && toVerify.length > 0 && (
                <Button size="sm" variant="primary" disabled={!!busy}
                  onClick={() => act("verify-all", () => vaccinationService.verifyAll(studentId), `${toVerify.length} ${toVerify.length === 1 ? "dose" : "doses"} verified`)}>
                  Verify all ({toVerify.length})
                </Button>
              )}
              {!entering && can.mark && missing.length > 1 && (
                <Button size="sm" variant="outline" onClick={() => setEntering(true)}>Enter card ({missing.length})</Button>
              )}
            </div>
            {entering ? (
              <CardEntry vaccines={data.vaccines} dob={child.dob} today={data.today} saving={busy === "card"} onCancel={() => setEntering(false)}
                footNote={can.approve ? "saved as verified" : "waits to be verified"}
                onSave={(doses, skipped) => act("card", async () => { await vaccinationService.saveCard(studentId, doses, skipped); setEntering(false); },
                  can.approve ? "Card saved and verified" : "Card saved — waiting to be verified")} />
            ) : <>
            {byGroup(data.vaccines).map(g => (
              <div key={g.group} style={{ marginBottom: 12 }}>
                <div style={{ ...muted, fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.4, marginBottom: 4 }}>{g.group}</div>
                {g.doses.map(v => {
                  const st = DOSE_STATUS[v.status] || DOSE_STATUS.upcoming;
                  const rec = v.record;
                  const shownRec = rec && rec.status !== "rejected" ? rec : null;
                  return (
                    <div key={v.code} style={doseRow}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, fontSize: 13 }}>
                          {v.name}{v.optional && <span style={{ ...muted, fontWeight: 400 }}> · optional</span>}{v.custom && <span style={{ ...muted, fontWeight: 400 }}> · school</span>}
                        </div>
                        <div style={muted}>
                          {shownRec?.givenOn ? `Given ${fmtDate(shownRec.givenOn)}` : v.dueDate ? `Due ${fmtDate(v.dueDate)}` : ""}
                          {shownRec?.status === "declined" && `Parent skipped${shownRec.declineReason ? `: ${shownRec.declineReason}` : ""}`}
                          {shownRec && shownRec.status !== "declined" && ` · ${shownRec.side === "parent" ? "reported by parent" : "recorded by school"}${shownRec.verifiedByName ? `, verified by ${shownRec.verifiedByName}` : ""}`}
                          {rec?.status === "rejected" && ` · sent back: ${rec.rejectReason}`}
                        </div>
                      </div>
                      <div style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end" }}>
                        <Badge variant={st.variant}>{st.label}</Badge>
                        {shownRec?.hasPhoto && <Button size="xs" variant="ghost" onClick={() => showPhoto(shownRec)}>Card</Button>}
                        {shownRec?.status === "reported" && can.approve && (
                          <>
                            <Button size="xs" variant="success" disabled={!!busy} onClick={() => act(`v-${shownRec.id}`, () => vaccinationService.verify(shownRec.id), "Verified")}>Verify</Button>
                            <Button size="xs" variant="ghost" disabled={!!busy} onClick={() => sendBack(shownRec)}>Send back</Button>
                          </>
                        )}
                        {can.mark && v.status !== "verified" && v.status !== "unknown" && (
                          <Button size="xs" variant="outline" onClick={() => setRecording({ code: v.code, name: v.name, givenOn: shownRec?.givenOn || data.today, note: "" })}>Record</Button>
                        )}
                        {shownRec && can.delete && (
                          <Button size="xs" variant="ghost" disabled={!!busy}
                            onClick={() => window.confirm(`Remove the record for ${v.name}?`) && act(`d-${shownRec.id}`, () => vaccinationService.removeRecord(shownRec.id), "Record removed")}>
                            Remove
                          </Button>
                        )}
                      </div>
                      {recording?.code === v.code && (
                        <div style={{ gridColumn: "1 / -1", display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap", paddingTop: 8 }}>
                          <label style={muted}>Given on{" "}
                            <input type="date" style={field} value={recording.givenOn} max={data.today} onChange={e => setRecording({ ...recording, givenOn: e.target.value })} />
                          </label>
                          <input style={{ ...field, flex: 1, minWidth: 160 }} placeholder="Note (optional), e.g. batch or clinic" maxLength={200}
                            value={recording.note} onChange={e => setRecording({ ...recording, note: e.target.value })} />
                          <Button size="sm" variant="primary" disabled={!!busy || !recording.givenOn} onClick={saveDose}>Save</Button>
                          <Button size="sm" variant="ghost" onClick={() => setRecording(null)}>Cancel</Button>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            ))}
            <p style={muted}>Schedule based on the Indian Academy of Pediatrics (IAP). Parents should confirm timing with their paediatrician.</p>
            </>}
          </section>

          {/* ── Growth ── */}
          <section>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
              <h3 style={h3}>Growth</h3>
              <div style={{ display: "flex", gap: 6 }}>
                {["weight", "height"].map(k => (
                  <button key={k} type="button" onClick={() => setChart(k)} aria-pressed={chart === k} style={{ ...seg, ...(chart === k ? segOn : null) }}>
                    {k === "weight" ? "Weight" : "Height"}
                  </button>
                ))}
              </div>
            </div>
            {points.length ? (
              <>
                <GrowthChart indicator={chart} bands={growth.bands?.[chart]} points={points} />
                <table style={{ width: "100%", borderCollapse: "collapse", marginTop: 8 }}>
                  <thead><tr>
                    <th style={th}>Date</th><th style={th}>Age</th><th style={{ ...th, textAlign: "right" }}>Height</th>
                    <th style={{ ...th, textAlign: "right" }}>Weight</th><th style={{ ...th, textAlign: "right" }}>BMI</th>
                    <th style={{ ...th, textAlign: "right" }}>Weight %ile</th><th style={{ ...th, textAlign: "right" }}>Height %ile</th><th style={th} />
                  </tr></thead>
                  <tbody>
                    {[...points].reverse().map(p => (
                      <tr key={p.id}>
                        <td style={td}>{fmtDate(p.date)}</td>
                        <td style={td}>{p.ageMonths != null ? `${Math.floor(p.ageMonths)} m` : "—"}</td>
                        <td style={{ ...td, textAlign: "right" }}>{p.heightCm != null ? `${p.heightCm} cm` : "—"}</td>
                        <td style={{ ...td, textAlign: "right" }}>{p.weightKg != null ? `${p.weightKg} kg` : "—"}</td>
                        <td style={{ ...td, textAlign: "right" }}>{p.bmi ?? "—"}</td>
                        <td style={{ ...td, textAlign: "right" }}>{p.weightPercentile ?? "—"}</td>
                        <td style={{ ...td, textAlign: "right" }}>{p.heightPercentile ?? "—"}</td>
                        <td style={{ ...td, whiteSpace: "nowrap" }}>
                          {p.flag && <Badge variant="danger">{FLAG_LABEL[p.flag]}</Badge>}
                          {can.delete && (
                            <Button size="xs" variant="ghost" disabled={busy === `g-${p.id}`}
                              onClick={() => window.confirm(`Remove the measurement of ${fmtDate(p.date)}?`) && act(`g-${p.id}`, () => vaccinationService.removeGrowth(p.id), "Measurement removed")}>
                              Remove
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p style={{ ...muted, marginTop: 6 }}>Percentiles from the WHO growth standards. The flag is for staff only; parents see the chart without it.</p>
              </>
            ) : <p style={muted}>No height or weight recorded yet. Use the Measure tab.</p>}
          </section>

        </div>
      )}

      {photo && (
        <div role="dialog" aria-label={`${photo.name} card`} onClick={() => setPhoto(null)}
          style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.75)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 2000, padding: 24 }}>
          {photo.src === null ? <span style={{ color: "#fff" }}>Loading…</span>
            : photo.src ? <img src={photo.src} alt={`${photo.name} vaccination card`} style={{ maxWidth: "100%", maxHeight: "90vh", borderRadius: 12 }} />
            : <span style={{ color: "#fff" }}>No photo</span>}
        </div>
      )}
    </Drawer>
  );
}

const h3 = { margin: 0, fontSize: 15, fontWeight: 700, color: "var(--yd-charcoal)" };
const doseRow = { display: "grid", gridTemplateColumns: "1fr auto", gap: 8, alignItems: "center", padding: "8px 0", borderBottom: "1px solid var(--yd-border)" };
const seg = { padding: "4px 12px", borderRadius: 999, border: "1px solid var(--yd-border)", background: "var(--yd-surface)", cursor: "pointer", font: "inherit", fontSize: 12 };
const segOn = { borderColor: "var(--yd-yellow)", background: "var(--yd-yellow-50, #FFF9E6)", fontWeight: 700 };
