/**
 * Medication.jsx — Parent Module · Daily Care · Medication
 * ────────────────────────────────────────────────────────────────────────────
 * Ask the school to give your child a medicine, see each dose as staff record
 * it (given, or not given and why), and stop a request. Requests that were
 * stopped (by the parent or the school, and why) or have run their course
 * stay listed under "Stopped and finished".
 *
 * Reads and writes /api/parent/medication* (ownership-scoped). Theme tokens only.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import useParentProfile from "../hooks/useParentProfile";
import { getMedication, requestMedication, cancelMedication, getMedicationPrescription } from "../services/parentService";
import { colors, spacing, radius, shadows, typography } from "../theme";
import { fmtClock, fmtDateRange, fmtDoseTime } from "../../../services/medicationService";
import { schoolToday } from "../../../utils/schoolDate";

const MAX_PHOTO_CHARS = 200_000;
const errorText = (e, fallback) => e?.response?.data?.error || e?.message || fallback;

/** Shrink a picked photo to a JPEG data URL small enough to store. */
function shrinkPhoto(file) {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const url = URL.createObjectURL(file);
    img.onload = () => {
      URL.revokeObjectURL(url);
      let max = 1280, quality = 0.7;
      for (let i = 0; i < 6; i++) {
        const scale = Math.min(1, max / Math.max(img.width, img.height));
        const c = document.createElement("canvas");
        c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
        c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        const out = c.toDataURL("image/jpeg", quality);
        if (out.length <= MAX_PHOTO_CHARS) return resolve(out);
        max = Math.round(max * 0.75); quality = Math.max(0.45, quality - 0.08);
      }
      reject(new Error("That photo is too large. Try a closer, simpler picture."));
    };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("Could not read that photo.")); };
    img.src = url;
  });
}

// ── Small pieces ────────────────────────────────────────────────────

function Card({ children, style }) {
  return (
    <div style={{
      background: colors.surface.card, borderRadius: radius.card, boxShadow: shadows.card,
      border: `1px solid ${colors.surface.border}`, padding: spacing.lg, ...style,
    }}>{children}</div>
  );
}

function SectionTitle({ children }) {
  return <h2 style={{ ...typography.title, color: colors.text.primary, margin: `0 0 ${spacing.sm}px` }}>{children}</h2>;
}

function PrimaryButton({ children, disabled, onClick, type = "button" }) {
  return (
    <button type={type} onClick={onClick} disabled={disabled} style={{
      width: "100%", minHeight: 52, borderRadius: radius.pill, border: "none",
      background: disabled ? colors.gray200 : colors.brand.primary,
      color: disabled ? colors.text.muted : colors.brand.onPrimary,
      fontWeight: 700, fontSize: 16, cursor: disabled ? "default" : "pointer",
      boxShadow: disabled ? "none" : shadows.primary,
    }}>{children}</button>
  );
}

function TextButton({ children, onClick, tone = "muted" }) {
  return (
    <button type="button" onClick={onClick} style={{
      background: "none", border: "none", padding: `${spacing.xs}px 0`, cursor: "pointer",
      color: tone === "danger" ? colors.dangerStrong : colors.text.secondary, fontWeight: 600, fontSize: 13,
    }}>{children}</button>
  );
}

const field = {
  width: "100%", boxSizing: "border-box", minHeight: 48, padding: `${spacing.sm}px ${spacing.md}px`,
  borderRadius: radius.sm, border: `1.5px solid ${colors.surface.border}`, background: colors.surface.card,
  fontSize: 16, color: colors.text.primary,
};

function Label({ children, hint }) {
  return (
    <span style={{ display: "block", fontSize: 13, fontWeight: 700, color: colors.text.secondary, marginBottom: spacing.xs }}>
      {children}{hint && <span style={{ fontWeight: 500, color: colors.text.muted }}> · {hint}</span>}
    </span>
  );
}

const STATUS_LOOK = {
  given:    { bg: colors.successSoft, border: colors.successBorder, text: colors.successStrong, label: "Given" },
  skipped:  { bg: colors.dangerSoft,  border: colors.dangerBorder,  text: colors.dangerStrong,  label: "Not given" },
  waiting:  { bg: colors.surface.raised, border: colors.surface.border, text: colors.text.muted, label: "Scheduled" },
};

const PAST_SHOWN = 5;

/** "Stopped by you", "Stopped by the school (Priya Principal)" or "Finished". */
function endedLine(r) {
  if (r.status !== "cancelled") return `Finished ${fmtDateRange(r.endDate, r.endDate)}`;
  const by = r.cancelledBySide === "parent"
    ? `Stopped by ${r.cancelledByName ? r.cancelledByName.split(" ")[0] : "you"}`
    : `Stopped by the school${r.cancelledByName ? ` (${r.cancelledByName})` : ""}`;
  return `${by} · ${fmtDateRange(r.endedOn, r.endedOn)}`;
}

function PastRequest({ r, onPhoto }) {
  const stopped = r.status === "cancelled";
  return (
    <div style={{ padding: spacing.md, borderRadius: radius.lg, background: colors.surface.raised, border: `1px solid ${colors.surface.border}` }}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: spacing.sm, alignItems: "baseline" }}>
        <span style={{ fontWeight: 700, color: colors.text.secondary }}>{r.medicineName} · {r.dosage}</span>
        <span style={{ fontWeight: 700, fontSize: 12, color: stopped ? colors.dangerStrong : colors.text.muted, flexShrink: 0 }}>
          {stopped ? "Stopped" : "Finished"}
        </span>
      </div>
      <div style={{ fontSize: 13, color: colors.text.muted, marginTop: 2 }}>
        {r.times.map(fmtDoseTime).join(", ")} · {fmtDateRange(r.startDate, r.endDate)}
      </div>
      <div style={{ fontSize: 13, color: colors.text.secondary, marginTop: spacing.xs }}>
        {endedLine(r)}
        {stopped && r.cancelReason && r.cancelReason !== "Cancelled by parent" ? ` · ${r.cancelReason}` : ""}
      </div>
      {r.hasPrescription && <TextButton onClick={() => onPhoto(r)}>View photo</TextButton>}
    </div>
  );
}

/** A record the school withdrew, e.g. "given" tapped for the wrong child. */
function Correction({ c }) {
  return (
    <div style={{
      marginTop: spacing.xs, padding: `${spacing.xs}px ${spacing.sm}px`, borderRadius: radius.sm,
      background: colors.warningSoft, border: `1px solid ${colors.warningBorder}`, color: colors.warningStrong, fontSize: 12,
    }}>
      School corrected a “{c.previousStatus === "given" ? "Given" : "Not given"}” record{c.recordedAt ? ` from ${fmtClock(c.recordedAt)}` : ""}: {c.reason}
    </div>
  );
}

// ── Request form ────────────────────────────────────────────────────

function RequestForm({ child, today, onDone, onCancel }) {
  const [medicineName, setMedicineName] = useState("");
  const [dosage, setDosage]             = useState("");
  const [times, setTimes]               = useState(["12:00"]);
  const [startDate, setStartDate]       = useState(today);
  const [endDate, setEndDate]           = useState(today);
  const [reason, setReason]             = useState("");
  const [instructions, setInstructions] = useState("");
  const [photo, setPhoto]               = useState("");
  const [consent, setConsent]           = useState(false);
  const [busy, setBusy]                 = useState(false);
  const [error, setError]               = useState("");

  const firstName = (child?.studentName || "your child").split(" ")[0];
  const ready = medicineName.trim() && dosage.trim() && times.some(Boolean) && consent && !busy;

  function setTime(i, v) { setTimes(ts => ts.map((t, j) => (j === i ? v : t))); }

  async function pickPhoto(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setError("");
    try { setPhoto(await shrinkPhoto(file)); } catch (err) { setError(err.message); }
  }

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      await requestMedication({
        studentId: child.studentId, medicineName, dosage, times: times.filter(Boolean),
        startDate, endDate: endDate < startDate ? startDate : endDate,
        reason, instructions, prescriptionPhoto: photo || undefined, consent,
      });
      onDone();
    } catch (err) {
      setError(errorText(err, "Could not send the request. Try again."));
      setBusy(false);
    }
  }

  return (
    <Card>
      <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: spacing.md }}>
        <SectionTitle>Medicine for {firstName}</SectionTitle>

        <label><Label>Medicine name</Label>
          <input style={field} value={medicineName} onChange={e => setMedicineName(e.target.value)} maxLength={80} placeholder="e.g. Calpol syrup" /></label>

        <label><Label>How much each time</Label>
          <input style={field} value={dosage} onChange={e => setDosage(e.target.value)} maxLength={40} placeholder="e.g. 5 ml, 1 tablet" /></label>

        <div>
          <Label hint="school time">When to give it</Label>
          <div style={{ display: "flex", flexDirection: "column", gap: spacing.sm }}>
            {times.map((t, i) => (
              <div key={i} style={{ display: "flex", gap: spacing.sm, alignItems: "center" }}>
                <input type="time" style={field} value={t} onChange={e => setTime(i, e.target.value)} aria-label={`Dose ${i + 1} time`} />
                {times.length > 1 && <TextButton tone="danger" onClick={() => setTimes(ts => ts.filter((_, j) => j !== i))}>Remove</TextButton>}
              </div>
            ))}
            {times.length < 6 && <TextButton onClick={() => setTimes(ts => [...ts, ""])}>+ Add another time</TextButton>}
          </div>
        </div>

        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: spacing.sm }}>
          <label><Label>From</Label>
            <input type="date" style={field} value={startDate} min={today} onChange={e => e.target.value && setStartDate(e.target.value)} /></label>
          <label><Label>Until</Label>
            <input type="date" style={field} value={endDate < startDate ? startDate : endDate} min={startDate} onChange={e => e.target.value && setEndDate(e.target.value)} /></label>
        </div>

        <label><Label hint="optional">What it is for</Label>
          <input style={field} value={reason} onChange={e => setReason(e.target.value)} maxLength={200} placeholder="e.g. cold, fever" /></label>

        <label><Label hint="optional">Instructions for the teacher</Label>
          <textarea style={{ ...field, minHeight: 72, resize: "none" }} value={instructions} onChange={e => setInstructions(e.target.value)} maxLength={300} placeholder="e.g. give after lunch, shake well" /></label>

        <div>
          <Label hint="optional">Prescription or label photo</Label>
          {photo ? (
            <div style={{ display: "flex", gap: spacing.md, alignItems: "center" }}>
              <img src={photo} alt="Prescription" style={{ width: 72, height: 72, objectFit: "cover", borderRadius: radius.sm, border: `1px solid ${colors.surface.border}` }} />
              <TextButton tone="danger" onClick={() => setPhoto("")}>Remove photo</TextButton>
            </div>
          ) : (
            <input type="file" accept="image/*" onChange={pickPhoto} style={{ fontSize: 14 }} />
          )}
        </div>

        <label style={{
          display: "flex", gap: spacing.sm, alignItems: "flex-start", padding: spacing.md,
          background: colors.warningSoft, border: `1px solid ${colors.warningBorder}`, borderRadius: radius.sm,
          fontSize: 14, color: colors.text.secondary, cursor: "pointer",
        }}>
          <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} style={{ width: 20, height: 20, marginTop: 1, flexShrink: 0 }} />
          <span>I authorise the school to give {firstName} this medicine as described above. I have sent it to school in its original labelled packaging.</span>
        </label>

        {error && <p role="alert" style={{ margin: 0, color: colors.dangerStrong, fontSize: 14 }}>{error}</p>}

        <PrimaryButton type="submit" disabled={!ready}>{busy ? "Sending…" : "Send to school"}</PrimaryButton>
        <div style={{ textAlign: "center" }}><TextButton onClick={onCancel}>Cancel</TextButton></div>
      </form>
    </Card>
  );
}

// ── Main ────────────────────────────────────────────────────────────

export default function Medication() {
  const { children } = useParentProfile();
  const [activeId, setActiveId] = useState(null);
  const [data, setData]         = useState(null);
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState("");
  const [asking, setAsking]     = useState(false);
  const [notice, setNotice]     = useState("");
  const [photo, setPhoto]       = useState(null);
  const [showAllPast, setShowAllPast] = useState(false);

  // Pick the first child once the profile arrives (same as the other Daily Care screens).
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (!activeId && children.length) setActiveId(children[0].studentId);
  }, [children, activeId]);

  const load = useCallback(async () => {
    if (!activeId) return;
    setLoading(true); setError("");
    try { setData(await getMedication(activeId)); }
    catch (e) { setError(errorText(e, "Could not load medicines.")); }
    finally { setLoading(false); }
  }, [activeId]);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load]);

  const child    = children.find(c => c.studentId === activeId);
  const today    = data?.today || "";
  const doses    = useMemo(() => data?.doses || [], [data]);
  // Stopped, or past their last day: newest first, by when they ended.
  const past = useMemo(
    () => (data?.requests || [])
      .filter(r => r.status === "cancelled" || r.endDate < today)
      .map(r => ({ ...r, endedOn: r.status === "cancelled" ? (r.cancelledAt || "").slice(0, 10) || r.endDate : r.endDate }))
      .sort((a, b) => b.endedOn.localeCompare(a.endedOn) || b.createdAt.localeCompare(a.createdAt)),
    [data, today],
  );
  const shownPast = showAllPast ? past : past.slice(0, PAST_SHOWN);

  // Records the school withdrew as made by mistake, shown where they belong.
  const corrections = useMemo(() => data?.corrections || [], [data]);
  const correctionsFor = (requestId, date, time) =>
    corrections.filter(c => c.requestId === requestId && c.date === date && c.time === time);
  const active   = useMemo(
    () => (data?.requests || []).filter(r => r.status === "active" && r.endDate >= today),
    [data, today],
  );

  // Today's schedule: every time of every request covering today, with its record.
  const todays = useMemo(() => {
    const rows = [];
    for (const r of active.filter(r => r.startDate <= today)) {
      for (const time of r.times) {
        rows.push({
          key: `${r.id}-${time}`, time, request: r,
          dose: doses.find(d => d.requestId === r.id && d.date === today && d.time === time),
          corrections: correctionsFor(r.id, today, time),
        });
      }
    }
    // A dose recorded today on a request stopped since then still happened.
    for (const d of doses.filter(d => d.date === today && !rows.some(r => r.dose?.id === d.id))) {
      rows.push({ key: d.id, time: d.time, request: { medicineName: d.medicineName, dosage: d.dosage }, dose: d, corrections: correctionsFor(d.requestId, today, d.time) });
    }
    return rows.sort((a, b) => a.time.localeCompare(b.time));
    // eslint-disable-next-line react-hooks/exhaustive-deps -- correctionsFor reads `corrections`, listed
  }, [active, doses, corrections, today]);

  const history = useMemo(() => {
    const byDate = {};
    for (const d of doses.filter(d => d.date !== today)) (byDate[d.date] ||= []).push(d);
    for (const c of corrections.filter(c => c.date !== today)) (byDate[c.date] ||= []).push({ ...c, corrected: true });
    for (const list of Object.values(byDate)) list.sort((a, b) => a.time.localeCompare(b.time));
    return Object.entries(byDate).sort(([a], [b]) => b.localeCompare(a));
  }, [doses, corrections, today]);

  async function stop(r) {
    if (!window.confirm(`Stop ${r.medicineName}? The school will not give any more doses.`)) return;
    try { await cancelMedication(r.id); setNotice("Request stopped. The school has been told."); load(); }
    catch (e) { setError(errorText(e, "Could not stop the request.")); }
  }

  async function viewPhoto(r) {
    setPhoto({ r, src: null });
    try { const { photo: src } = await getMedicationPrescription(r.id); setPhoto({ r, src: src || "" }); }
    catch { setPhoto({ r, src: "" }); }
  }

  return (
    <div style={{ padding: spacing.lg, display: "flex", flexDirection: "column", gap: spacing.lg }}>
      <header style={{ padding: `${spacing.xs}px ${spacing.xs}px 0` }}>
        <h1 style={{ ...typography.h1, color: colors.text.primary, margin: 0 }}>Medication</h1>
        <p style={{ ...typography.caption, color: colors.text.muted, margin: `${spacing.xs}px 0 0` }}>
          Ask the school to give a medicine, and see every dose 💊
        </p>
      </header>

      {children.length > 1 && (
        <div style={{ display: "flex", gap: spacing.xs, flexWrap: "wrap" }}>
          {children.map(c => {
            const sel = c.studentId === activeId;
            return (
              <button key={c.studentId} onClick={() => { setActiveId(c.studentId); setAsking(false); }} style={{
                padding: `${spacing.xs}px ${spacing.md}px`, borderRadius: radius.pill, cursor: "pointer", fontSize: 14,
                border: `1.5px solid ${sel ? colors.yellow500 : colors.surface.border}`,
                background: sel ? colors.yellow100 : colors.surface.card,
                color: sel ? colors.text.onYellow : colors.text.secondary, fontWeight: sel ? 700 : 500,
              }}>{(c.studentName || c.studentId).split(" ")[0]}</button>
            );
          })}
        </div>
      )}

      {notice && (
        <div role="status" style={{ padding: spacing.md, borderRadius: radius.lg, background: colors.successSoft, border: `1px solid ${colors.successBorder}`, color: colors.successStrong, fontSize: 14 }}>
          {notice}
        </div>
      )}
      {error && (
        <div role="alert" style={{ padding: spacing.md, borderRadius: radius.lg, background: colors.dangerSoft, border: `1px solid ${colors.dangerBorder}`, color: colors.dangerStrong, fontSize: 14 }}>
          {error}
        </div>
      )}

      {asking ? (
        <RequestForm
          child={child} today={today || schoolToday()}
          onCancel={() => setAsking(false)}
          onDone={() => { setAsking(false); setNotice("Sent. The school will see your request right away."); load(); }}
        />
      ) : (
        <PrimaryButton disabled={!child} onClick={() => { setNotice(""); setAsking(true); }}>+ Ask school to give a medicine</PrimaryButton>
      )}

      {loading && !data ? (
        <div style={{ height: 96, borderRadius: radius.card, background: colors.gray100 }} />
      ) : (
        <>
          <section>
            <SectionTitle>Today</SectionTitle>
            {todays.length === 0 ? (
              <p style={{ ...typography.body, color: colors.text.muted, margin: 0 }}>No medicine is due at school today.</p>
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: spacing.sm }}>
                {todays.map(row => {
                  const look = STATUS_LOOK[row.dose?.status || "waiting"];
                  return (
                    <div key={row.key} style={{
                      display: "flex", gap: spacing.md, alignItems: "center", padding: spacing.md,
                      borderRadius: radius.lg, background: look.bg, border: `1.5px solid ${look.border}`,
                    }}>
                      <div style={{ width: 70, fontWeight: 700, color: colors.text.primary, fontSize: 14 }}>{fmtDoseTime(row.time)}</div>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <div style={{ fontWeight: 700, color: colors.text.primary, fontSize: 15 }}>{row.request.medicineName}</div>
                        <div style={{ fontSize: 13, color: colors.text.secondary }}>{row.request.dosage}</div>
                        {row.dose && (
                          <div style={{ fontSize: 12, color: colors.text.muted, marginTop: 2 }}>
                            {fmtClock(row.dose.recordedAt)}{row.dose.recordedByName ? ` · ${row.dose.recordedByName}` : ""}{row.dose.note ? ` · ${row.dose.note}` : ""}
                          </div>
                        )}
                        {row.corrections.map(c => <Correction key={c.id} c={c} />)}
                      </div>
                      <span style={{ fontWeight: 700, fontSize: 13, color: look.text }}>{look.label}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </section>

          {active.length > 0 && (
            <section>
              <SectionTitle>Current requests</SectionTitle>
              <div style={{ display: "flex", flexDirection: "column", gap: spacing.sm }}>
                {active.map(r => (
                  <Card key={r.id} style={{ padding: spacing.md }}>
                    <div style={{ fontWeight: 700, color: colors.text.primary }}>{r.medicineName} · {r.dosage}</div>
                    <div style={{ fontSize: 13, color: colors.text.secondary, marginTop: 2 }}>
                      {r.times.map(fmtDoseTime).join(", ")} · {fmtDateRange(r.startDate, r.endDate)}
                    </div>
                    {(r.reason || r.instructions) && (
                      <div style={{ fontSize: 13, color: colors.text.muted, marginTop: 2 }}>
                        {[r.reason && `For ${r.reason}`, r.instructions].filter(Boolean).join(" · ")}
                      </div>
                    )}
                    <div style={{ display: "flex", gap: spacing.lg, marginTop: spacing.xs }}>
                      {r.hasPrescription && <TextButton onClick={() => viewPhoto(r)}>View photo</TextButton>}
                      <TextButton tone="danger" onClick={() => stop(r)}>Stop medicine</TextButton>
                    </div>
                  </Card>
                ))}
              </div>
            </section>
          )}

          {past.length > 0 && (
            <section>
              <SectionTitle>Stopped and finished</SectionTitle>
              <div style={{ display: "flex", flexDirection: "column", gap: spacing.sm }}>
                {shownPast.map(r => <PastRequest key={r.id} r={r} onPhoto={viewPhoto} />)}
              </div>
              {past.length > PAST_SHOWN && (
                <TextButton onClick={() => setShowAllPast(v => !v)}>
                  {showAllPast ? "Show fewer" : `Show ${past.length - PAST_SHOWN} more`}
                </TextButton>
              )}
            </section>
          )}

          {history.length > 0 && (
            <section>
              <SectionTitle>Earlier doses</SectionTitle>
              <div style={{ display: "flex", flexDirection: "column", gap: spacing.md }}>
                {history.map(([date, list]) => (
                  <div key={date}>
                    <div style={{ fontSize: 13, fontWeight: 700, color: colors.text.muted, marginBottom: spacing.xs }}>{fmtDateRange(date, date)}</div>
                    {list.map(d => d.corrected ? (
                      <div key={d.id} style={{ padding: `${spacing.xs}px 0` }}>
                        <div style={{ fontSize: 14, color: colors.text.secondary }}>{fmtDoseTime(d.time)} · {d.medicineName}</div>
                        <Correction c={d} />
                      </div>
                    ) : (
                      <div key={d.id} style={{ display: "flex", justifyContent: "space-between", gap: spacing.sm, fontSize: 14, padding: `${spacing.xs}px 0`, color: colors.text.secondary }}>
                        <span>{fmtDoseTime(d.time)} · {d.medicineName} {d.dosage}{d.note ? ` · ${d.note}` : ""}</span>
                        <span style={{ fontWeight: 700, color: STATUS_LOOK[d.status].text }}>{STATUS_LOOK[d.status].label}</span>
                      </div>
                    ))}
                  </div>
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {photo && (
        <div onClick={() => setPhoto(null)} style={{ position: "fixed", inset: 0, background: colors.surface.scrim, zIndex: 1000, display: "flex", alignItems: "center", justifyContent: "center", padding: spacing.lg }}>
          {photo.src === null ? <span style={{ color: colors.text.onDark }}>Loading…</span>
            : photo.src ? <img src={photo.src} alt="Prescription" style={{ maxWidth: "100%", maxHeight: "90vh", borderRadius: radius.lg }} />
            : <span style={{ color: colors.text.onDark }}>No photo.</span>}
        </div>
      )}
    </div>
  );
}
