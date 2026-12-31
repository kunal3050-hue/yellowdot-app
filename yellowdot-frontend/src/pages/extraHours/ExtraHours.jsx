/**
 * ExtraHours.jsx — Daycare Extra Hours (desktop only)
 * ─────────────────────────────────────────────────────────────────────
 * Time a daycare child spends outside their hours, from the attendance
 * check-in and check-out, priced by the school's rule and reviewed here
 * before it is billed.
 *   Charges          — each child's extra time by day; the counts on top are
 *                      the views. Approve in one tap, change the amount or
 *                      waive with a reason, reopen. Approved ones
 *                      go on the child's next monthly invoice as one line.
 *   Children's hours — each child's own hours where they differ from the class.
 *                      Hours are set as a timing (9:00–18:00) or as total hours
 *                      a day, for the default, a class or one child.
 *   Rule             — on/off, classes, hours, grace, block, rate, early drop-off.
 *
 * Desktop only, like Discounts & GST. URL: ?tab=charges|hours|rule
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams, Link } from "react-router-dom";
import { Monitor, Check, RotateCcw, Download, RefreshCw, Save } from "lucide-react";
import { PageShell, PageHeader, Tabs, Button, Badge, Modal, Input, Select, Switch, useToast } from "../../components/ui";
import { useIsMobile } from "../../hooks/useIsMobile";
import extraHoursService, { extraHoursError, fmtMinutes, fmtHours, minutesBetween } from "../../services/extraHoursService";
import { ErrorLine, RangePicker } from "../reportCenter/reportKit";
import { muted, th, td, inr, num, fmtDate, rangeFor } from "../reportCenter/reportUtils";
import { Section } from "../feeAdjustments/kit";
import { numInput, rowLabel } from "../feeAdjustments/kitStyles";
import "../gateRegister/desktopRegister.css";

const TABS = [
  { id: "charges", label: "Charges" },
  { id: "hours",   label: "Children's hours" },
  { id: "rule",    label: "Rule" },
];

const SET_BY = [{ value: "timing", label: "Timing" }, { value: "total", label: "Total hours" }];
const selectStyle = {
  appearance: "none", width: 138, height: 36, padding: "0 30px 0 10px", fontSize: 14, cursor: "pointer",
  backgroundRepeat: "no-repeat", backgroundPosition: "right 10px center",
  backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%239CA3AF' stroke-width='2.5'%3E%3Cpath d='M6 9l6 6 6-6'/%3E%3C/svg%3E\")",
};
const timeInput = { ...numInput, width: 120 };

/** Switch hours between the two ways, carrying the length of the day across. */
function switchMode(h, mode, fallback) {
  if (mode === "total") return { ...h, mode, minutes: minutesBetween(h.start, h.end) || h.minutes || 540 };
  return { ...h, mode, start: h.start || fallback.defaultStart, end: h.end || fallback.defaultEnd };
}

/** Total hours a day, in half-hour steps (an odd length from a timing stays listed). */
function TotalHoursSelect({ value, onChange, disabled, label }) {
  const steps = Array.from({ length: 27 }, (_, i) => 60 + i * 30);
  const all = steps.includes(value) || !value ? steps : [...steps, value].sort((a, b) => a - b);
  return (
    <Select aria-label={label} value={String(value)} disabled={disabled} style={selectStyle} onChange={e => onChange(Number(e.target.value))}
      options={all.map(m => ({ value: String(m), label: fmtHours(m) }))} />
  );
}

/** One set of hours on the Rule tab: how it is set, then the times or the total. */
function HoursFields({ value, onChange, disabled, name, fallback }) {
  return (
    <>
      <Select aria-label={`${name} set by`} value={value.mode} disabled={disabled} options={SET_BY} style={selectStyle}
        onChange={e => onChange(switchMode(value, e.target.value, fallback))} />
      {value.mode === "total" ? (
        <>
          <TotalHoursSelect value={value.minutes} disabled={disabled} label={`${name} total hours a day`} onChange={minutes => onChange({ ...value, minutes })} />
          <span style={muted}>a day</span>
        </>
      ) : (
        <>
          <input type="time" style={timeInput} value={value.start} disabled={disabled} onChange={e => onChange({ ...value, start: e.target.value })} aria-label={`${name} from`} />
          <span>to</span>
          <input type="time" style={timeInput} value={value.end} disabled={disabled} onChange={e => onChange({ ...value, end: e.target.value })} aria-label={`${name} to`} />
          <span style={{ ...muted, whiteSpace: "nowrap" }}>{fmtHours(minutesBetween(value.start, value.end))}</span>
        </>
      )}
    </>
  );
}

const chargeHours = c => (c.hoursMode === "total" ? `${fmtHours(c.scheduledMinutes)} a day` : `${c.scheduledStart}–${c.scheduledEnd}`);

export default function ExtraHours() {
  const isPhone = useIsMobile();
  if (isPhone) return <UseAComputer />;
  return <ExtraHoursDesktop />;
}

function UseAComputer() {
  return (
    <div style={{ padding: "48px 24px", textAlign: "center", maxWidth: 420, margin: "0 auto" }}>
      <Monitor size={40} style={{ color: "var(--yd-text-muted)" }} aria-hidden />
      <h1 style={{ fontSize: 20, margin: "16px 0 8px", color: "var(--yd-charcoal)" }}>Open Extra Hours on a computer</h1>
      <p style={muted}>
        Reviewing extra daycare hours needs a wide table, so it is only available on a laptop or desktop.
        Sign in there with the same account.
      </p>
    </div>
  );
}

function ExtraHoursDesktop() {
  const [params, setParams] = useSearchParams();
  const [meta, setMeta] = useState(null);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const load = useCallback(async () => {
    setError("");
    try { setMeta(await extraHoursService.meta()); }
    catch (e) { setError(await extraHoursError(e, "Could not open Extra Hours.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const tab = TABS.find(t => t.id === params.get("tab"))?.id || "charges";
  const header = (
    <PageHeader
      title="Daycare Extra Hours"
      subtitle="Time outside each child's daycare hours — reviewed here, then billed on the next invoice"
      onRefresh={() => { load(); setRefreshKey(k => k + 1); }}
    />
  );
  const onSettings = s => setMeta(m => ({ ...m, settings: s }));

  return (
    <PageShell header={header}>
      <ErrorLine error={error} onRetry={load} />
      {!meta && !error && <p style={muted}>Loading…</p>}
      {meta && (
        <>
          {!meta.settings.enabled && (
            <div role="status" style={{ padding: "10px 14px", borderRadius: 10, marginBottom: 16, background: "var(--yd-warning-soft, #FFF7E0)", border: "1px solid var(--yd-border)", fontSize: 14 }}>
              Extra hours are <b>off</b>. No charges are recorded until the rule is switched on in the <b>Rule</b> tab.
            </div>
          )}
          <div style={{ marginBottom: 16 }}>
            <Tabs
              tabs={TABS}
              activeTab={tab}
              onChange={id => setParams(p => { const n = new URLSearchParams(p); n.set("tab", id); return n; }, { replace: true })}
            />
          </div>
          {tab === "charges" && <ChargesTab key={`c${refreshKey}`} meta={meta} />}
          {tab === "hours"   && <HoursTab   key={`h${refreshKey}`} meta={meta} />}
          {tab === "rule"    && <RuleTab    key={`r${refreshKey}`} meta={meta} onSettings={onSettings} />}
        </>
      )}
    </PageShell>
  );
}

// ── Charges ──────────────────────────────────────────────────────────────────

const VIEWS = [
  { id: "pending",  label: "Waiting for review", empty: "Nothing is waiting for review in this period." },
  { id: "approved", label: "Approved, next invoice", empty: "No approved charges are waiting for an invoice." },
  { id: "billed",   label: "On an invoice", empty: "No extra hours have been billed in this period." },
  { id: "waived",   label: "Waived", empty: "Nothing was waived in this period." },
];

function ChargesTab({ meta }) {
  const { show: toast } = useToast();
  const canApprove = meta.abilities?.approve;
  const canEdit = meta.abilities?.edit;
  const [range, setRange] = useState(() => ({ preset: "month", ...rangeFor("month") }));
  const [status, setStatus] = useState("pending");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [picked, setPicked] = useState(() => new Set());
  const [dialog, setDialog] = useState(null); // { kind: "approve"|"waive", charge }

  const load = useCallback(async () => {
    setError("");
    try { setData(await extraHoursService.charges({ from: range.from, to: range.to })); setPicked(new Set()); }
    catch (e) { setError(await extraHoursError(e, "Could not load charges.")); }
  }, [range.from, range.to]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const rows = useMemo(() => (data?.rows || []).filter(r => r.status === status), [data, status]);
  const pendingIds = rows.filter(r => r.status === "pending").map(r => r.chargeId);
  const s = data?.summary;
  const view = VIEWS.find(v => v.id === status);

  async function act(fn, ok) {
    try { await fn(); toast(ok, "success"); await load(); }
    catch (e) { toast(await extraHoursError(e), "error"); }
  }
  async function approveSelected() {
    setBusy("many");
    await act(async () => {
      const r = await extraHoursService.approveMany([...picked]);
      if (r.skipped?.length) toast(`${r.skipped.length} had already been reviewed and were left as they are.`, "info");
    }, "Approved. They go on the next invoices.");
    setBusy("");
  }
  async function recalc() {
    setBusy("recalc");
    try {
      const r = await extraHoursService.recalculate(range.from, range.to);
      toast(`Recalculated ${r.days} day${r.days === 1 ? "" : "s"}: ${r.created} new, ${r.updated} updated${r.cleared ? `, ${r.cleared} cleared` : ""}. Reviewed charges were left as they are.`, "success");
      await load();
    } catch (e) { toast(await extraHoursError(e), "error"); }
    finally { setBusy(""); }
  }
  async function download() {
    try { await extraHoursService.download({ from: range.from, to: range.to, status }); }
    catch (e) { toast(await extraHoursError(e, "Could not download."), "error"); }
  }
  const toggle = id => setPicked(p => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allPicked = pendingIds.length > 0 && pendingIds.every(id => picked.has(id));

  return (
    <div>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 16 }}>
        <RangePicker value={range} onChange={setRange} />
      </div>

      <ErrorLine error={error} onRetry={load} />

      <div className="gd-stats" role="group" aria-label="Show">
        {VIEWS.map(v => (
          <button key={v.id} type="button" className="gd-stat" aria-pressed={status === v.id} onClick={() => { setStatus(v.id); setPicked(new Set()); }}>
            <b>{s ? num(s[v.id].count) : "–"}</b><span>{v.label}{s && s[v.id].count > 0 && <><br />{inr(s[v.id].amount)}</>}</span>
          </button>
        ))}
      </div>

      <Section
        title={view.label}
        subtitle="Worked out when a child is checked out, and re-checked every 30 minutes. Approved charges are added when the next monthly invoices are raised."
        pad={false}
        actions={(
          <div style={{ display: "flex", gap: 8 }}>
            {canApprove && picked.size > 0 && (
              <Button variant="primary" leftIcon={<Check size={14} />} onClick={approveSelected} disabled={busy === "many"}>Approve {picked.size}</Button>
            )}
            {canEdit && meta.settings.enabled && (
              <Button variant="outline" leftIcon={<RefreshCw size={14} />} onClick={recalc} disabled={busy === "recalc"}>Recalculate period</Button>
            )}
            {meta.abilities?.export && <Button variant="ghost" leftIcon={<Download size={14} />} onClick={download}>CSV</Button>}
          </div>
        )}
      >
        {!data ? <p style={{ ...muted, padding: 14, margin: 0 }}>{error ? "" : "Loading…"}</p>
          : !rows.length ? <p style={{ ...muted, padding: 14, margin: 0 }}>{view.empty}</p>
            : (
              <div style={{ overflow: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead><tr style={{ color: "var(--yd-text-muted)", fontSize: 12, textAlign: "left" }}>
                    {canApprove && status === "pending" && (
                      <th style={{ ...th, width: 32 }}>
                        <input type="checkbox" aria-label="Pick every charge waiting for review" checked={allPicked} disabled={!pendingIds.length}
                          onChange={() => setPicked(allPicked ? new Set() : new Set(pendingIds))} />
                      </th>
                    )}
                    <th style={th}>Date</th><th style={th}>Child</th><th style={th}>Hours</th><th style={th}>In – out</th>
                    <th style={th}>Extra</th><th style={{ ...th, textAlign: "right" }}>Amount</th>{status !== "pending" && <th style={th}>{status === "billed" ? "Invoice" : "Note"}</th>}<th style={th} />
                  </tr></thead>
                  <tbody>
                    {rows.map(r => (
                      <tr key={r.chargeId} style={{ borderTop: "1px solid var(--yd-border)" }}>
                        {canApprove && status === "pending" && (
                          <td style={td}>
                            <input type="checkbox" aria-label={`Pick ${r.studentName} on ${r.date}`} checked={picked.has(r.chargeId)} onChange={() => toggle(r.chargeId)} />
                          </td>
                        )}
                        <td style={{ ...td, whiteSpace: "nowrap" }}>{fmtDate(r.date)}</td>
                        <td style={{ ...td, whiteSpace: "nowrap" }}>{r.studentName}<div style={muted}>{r.class}</div></td>
                        <td style={{ ...td, whiteSpace: "nowrap" }}>{chargeHours(r)}</td>
                        <td style={{ ...td, whiteSpace: "nowrap" }}>{r.inTime} – {r.outTime}</td>
                        <td style={{ ...td, whiteSpace: "nowrap" }}>
                          {fmtMinutes(r.extraMinutes)}
                          <div style={muted}>
                            {[r.earlyMinutes ? `${r.earlyMinutes} min early` : "", r.lateMinutes ? `${r.lateMinutes} min late` : "", `${r.blocks} × ${inr(r.ratePerBlock)}`].filter(Boolean).join(" · ")}
                          </div>
                        </td>
                        <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                          {r.status === "waived" ? <s style={muted}>{inr(r.computedAmount)}</s> : inr(r.status === "pending" ? r.computedAmount : r.amount)}
                          {r.status !== "waived" && r.status !== "pending" && r.amount !== r.computedAmount && <div style={muted}>was {inr(r.computedAmount)}</div>}
                        </td>
                        {status !== "pending" && (
                          <td style={td}>
                            {r.status === "billed" && r.invoiceId && <Link to={`/billing/invoices/${r.invoiceId}`}>{r.invoiceNumber}</Link>}
                            {r.reviewNote && <div style={muted}>{r.reviewNote}</div>}
                          </td>
                        )}
                        <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>
                          {canApprove && r.status === "pending" && (
                            <div style={{ display: "inline-flex", gap: 6 }}>
                              <Button size="xs" variant="outline" leftIcon={<Check size={13} />} disabled={busy === r.chargeId}
                                onClick={async () => { setBusy(r.chargeId); await act(() => extraHoursService.approve(r.chargeId), `Approved ${inr(r.computedAmount)} for ${r.studentName}. It goes on the next invoice.`); setBusy(""); }}>Approve</Button>
                              <Button size="xs" variant="ghost" onClick={() => setDialog({ kind: "approve", charge: r })}>Change</Button>
                              <Button size="xs" variant="ghost" onClick={() => setDialog({ kind: "waive", charge: r })}>Waive</Button>
                            </div>
                          )}
                          {canApprove && (r.status === "approved" || r.status === "waived") && (
                            <Button size="xs" variant="ghost" leftIcon={<RotateCcw size={13} />}
                              onClick={() => act(() => extraHoursService.reopen(r.chargeId), "Back to waiting for review.")}>Reopen</Button>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
      </Section>

      {dialog && (
        <ReviewDialog {...dialog} onClose={() => setDialog(null)}
          onDone={async msg => { setDialog(null); toast(msg, "success"); await load(); }} />
      )}
    </div>
  );
}

function ReviewDialog({ kind, charge, onClose, onDone }) {
  const { show: toast } = useToast();
  const [amount, setAmount] = useState(String(charge.computedAmount));
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const changed = kind === "approve" && Number(amount) !== Number(charge.computedAmount);
  const ready = kind === "waive" ? note.trim() : (Number(amount) > 0 && Number(amount) <= charge.computedAmount && (!changed || note.trim()));

  async function go() {
    setBusy(true);
    try {
      if (kind === "waive") { await extraHoursService.waive(charge.chargeId, note.trim()); await onDone("Waived. Nothing is billed for this day."); }
      else {
        await extraHoursService.approve(charge.chargeId, changed ? { amount: Number(amount), note: note.trim() } : { note: note.trim() });
        await onDone("Approved. It goes on the next invoice.");
      }
    } catch (e) { toast(await extraHoursError(e), "error"); }
    finally { setBusy(false); }
  }
  return (
    <Modal isOpen onClose={onClose} title={kind === "waive" ? "Waive this charge" : "Change the amount"}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!ready || busy} onClick={go}>
            {kind === "waive" ? `Waive ${inr(charge.computedAmount)}` : `Approve ${inr(Number(amount) || 0)}`}
          </Button>
        </>
      )}>
      <p style={{ marginTop: 0 }}>
        {charge.studentName}, {fmtDate(charge.date)}: in {charge.inTime}, out {charge.outTime} against {charge.hoursMode === "total" ? "" : "hours "}{chargeHours(charge)}
        {" "}— {fmtMinutes(charge.extraMinutes)} extra, {charge.blocks} × {inr(charge.ratePerBlock)} = <b>{inr(charge.computedAmount)}</b>.
      </p>
      {kind === "approve" && (
        <div style={{ display: "flex", gap: 12, alignItems: "center", marginBottom: 12 }}>
          <span style={rowLabel}>Amount to bill (₹)</span>
          <input type="number" min={1} max={charge.computedAmount} style={numInput} value={amount} onChange={e => setAmount(e.target.value)} aria-label="Amount to bill" />
          <span style={muted}>Up to {inr(charge.computedAmount)}</span>
        </div>
      )}
      <Input label={kind === "waive" ? "Reason" : (changed ? "Why the amount changed" : "Note (optional)")}
        value={note} onChange={e => setNote(e.target.value)} maxLength={300} autoFocus={kind === "waive"}
        placeholder={kind === "waive" ? "For example: first time, parent called ahead" : "For example: traffic, half charged"} />
    </Modal>
  );
}

// ── Children's hours ─────────────────────────────────────────────────────────

function HoursTab({ meta }) {
  const { show: toast } = useToast();
  const canEdit = meta.abilities?.edit;
  const [list, setList] = useState(null);
  const [error, setError] = useState("");
  const [edits, setEdits] = useState({});
  const [saving, setSaving] = useState("");

  const load = useCallback(async () => {
    setError("");
    try { setList(await extraHoursService.children()); }
    catch (e) { setError(await extraHoursError(e, "Could not load children.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const hoursNow = c => edits[c.studentId] || { mode: c.mode, start: c.start, end: c.end, minutes: c.minutes };
  const set = (c, h) => setEdits(e => ({ ...e, [c.studentId]: h }));
  const cell = { ...td, verticalAlign: "middle" };
  const isDirty = c => {
    const h = hoursNow(c);
    return h.mode !== c.mode || (h.mode === "total" ? h.minutes !== c.minutes : h.start !== c.start || h.end !== c.end);
  };

  async function save(c, reset = false) {
    setSaving(c.studentId);
    try {
      await extraHoursService.setHours(c.studentId, reset ? { reset: true } : hoursNow(c));
      toast(reset ? `${c.studentName} is back on the class hours.` : `Saved ${c.studentName}'s hours.`, "success");
      await load();
      // Only this child: changes waiting on other rows stay.
      setEdits(e => { const n = { ...e }; delete n[c.studentId]; return n; });
    } catch (e) { toast(await extraHoursError(e), "error"); }
    finally { setSaving(""); }
  }

  const s = meta.settings;
  return (
    <div>
      <ErrorLine error={error} onRetry={load} />
      <Section
        title="Each child's daycare hours"
        subtitle="Each child follows their class's hours from the Rule tab. Set a child's own hours when their plan is different. Timing: time before or after the set times is extra. Total hours: they can come at any time, and only time past the total is extra."
        pad={false}
      >
        {!list ? <p style={{ ...muted, padding: 14, margin: 0 }}>{error ? "" : "Loading…"}</p>
          : !list.length ? <p style={{ ...muted, padding: 14, margin: 0 }}>No active children in {s.classes.join(", ")}. Check the classes in the Rule tab.</p>
            : (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead><tr style={{ color: "var(--yd-text-muted)", fontSize: 12, textAlign: "left" }}>
                  <th style={th}>Child</th><th style={th}>Set by</th><th style={th}>From</th><th style={th}>To</th><th style={th}>Total hours</th><th style={th} /><th style={th} />
                </tr></thead>
                <tbody>
                  {list.map(c => {
                    const h = hoursNow(c), dirty = isDirty(c), total = h.mode === "total";
                    return (
                      <tr key={c.studentId} style={{ borderTop: "1px solid var(--yd-border)" }}>
                        <td style={cell}>{c.studentName}<div style={muted}>{c.class}</div></td>
                        <td style={cell}>
                          <Select aria-label={`${c.studentName} hours set by`} value={h.mode} disabled={!canEdit} options={SET_BY} style={selectStyle}
                            onChange={e => set(c, switchMode(h, e.target.value, s))} />
                        </td>
                        {total ? <td style={{ ...cell, ...muted }} colSpan={2}>Any time</td> : (
                          <>
                            <td style={cell}><input type="time" style={timeInput} value={h.start} disabled={!canEdit} onChange={e => set(c, { ...h, start: e.target.value })} aria-label={`${c.studentName} from`} /></td>
                            <td style={cell}><input type="time" style={timeInput} value={h.end} disabled={!canEdit} onChange={e => set(c, { ...h, end: e.target.value })} aria-label={`${c.studentName} to`} /></td>
                          </>
                        )}
                        <td style={{ ...cell, whiteSpace: "nowrap" }}>
                          {total
                            ? <TotalHoursSelect value={h.minutes} disabled={!canEdit} label={`${c.studentName} total hours a day`} onChange={minutes => set(c, { ...h, minutes })} />
                            : fmtHours(minutesBetween(h.start, h.end))}
                        </td>
                        <td style={cell}>{c.custom ? <Badge variant="info">Own hours</Badge> : <span style={muted}>Class hours</span>}</td>
                        <td style={{ ...cell, textAlign: "right", whiteSpace: "nowrap" }}>
                          {canEdit && dirty && <Button size="xs" variant="primary" disabled={saving === c.studentId} onClick={() => save(c)}>Save</Button>}
                          {canEdit && c.custom && !dirty && <Button size="xs" variant="ghost" disabled={saving === c.studentId} onClick={() => save(c, true)}>Use class hours</Button>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
      </Section>
    </div>
  );
}

// ── Rule ─────────────────────────────────────────────────────────────────────

function RuleTab({ meta, onSettings }) {
  const { show: toast } = useToast();
  const canEdit = meta.abilities?.edit;
  const [form, setForm] = useState(() => ({ ...meta.settings }));
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));
  const classes = [...new Set([...(meta.classes || []), ...form.classes])];
  const hoursOf = c => (form.classHours || []).find(h => h.class === c);
  const setHours = (c, h) => set("classHours", [...(form.classHours || []).filter(x => x.class !== c), ...(h ? [{ ...h, class: c }] : [])]);
  const defaultHours = { mode: form.defaultMode, start: form.defaultStart, end: form.defaultEnd, minutes: form.defaultMinutes };

  async function save() {
    setSaving(true);
    try {
      const s = await extraHoursService.saveSettings({
        enabled: form.enabled, classes: form.classes, classHours: form.classHours || [],
        defaultMode: form.defaultMode,
        ...(form.defaultMode === "total" ? { defaultMinutes: form.defaultMinutes } : { defaultStart: form.defaultStart, defaultEnd: form.defaultEnd }),
        graceMinutes: Number(form.graceMinutes), blockMinutes: Number(form.blockMinutes),
        ratePerBlock: Number(form.ratePerBlock), chargeEarly: form.chargeEarly,
      });
      onSettings(s); setForm({ ...s });
      toast(s.enabled ? "Saved. Extra hours are worked out at every check-out." : "Saved. Extra hours are off.", "success");
    } catch (e) { toast(await extraHoursError(e, "Could not save."), "error"); }
    finally { setSaving(false); }
  }

  const g = Number(form.graceMinutes) || 0, b = Number(form.blockMinutes) || 30, r = Number(form.ratePerBlock) || 0;
  const ex = 45, blocks = Math.max(0, Math.ceil(Math.max(0, ex - g) / b));
  return (
    <Section
      title="Extra hours rule"
      subtitle="Applies to new days and to days not yet reviewed. Reviewed charges keep the amount they were approved at."
      actions={canEdit && <Button variant="primary" leftIcon={<Save size={14} />} onClick={save} disabled={saving}>Save</Button>}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
        <Switch checked={form.enabled} onChange={v => set("enabled", v)} disabled={!canEdit} label="Charge extra hours" />
        <span style={{ fontSize: 14, color: "var(--yd-charcoal)", fontWeight: 600 }}>
          {form.enabled ? `On — ${g} min grace, then ₹${r} per started ${b} min` : "Off — nothing is recorded"}
        </span>
      </div>
      <div style={{ display: "grid", gap: 12, maxWidth: 760 }}>
        <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
          <span style={rowLabel}>Classes</span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: "6px 16px" }}>
            {classes.map(c => (
              <label key={c} style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 13 }}>
                <input type="checkbox" disabled={!canEdit} checked={form.classes.includes(c)}
                  onChange={() => set("classes", form.classes.includes(c) ? form.classes.filter(x => x !== c) : [...form.classes, c])} />
                {c}
              </label>
            ))}
          </div>
        </div>
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <span style={rowLabel}>Default hours</span>
          <HoursFields name="Default" value={defaultHours} disabled={!canEdit} fallback={form}
            onChange={h => setForm(f => ({ ...f, defaultMode: h.mode, defaultStart: h.start, defaultEnd: h.end, defaultMinutes: h.minutes }))} />
        </div>
        {form.classes.length > 0 && (
          <div style={{ display: "flex", gap: 12, alignItems: "flex-start" }}>
            <span style={{ ...rowLabel, paddingTop: 6 }}>Hours by class</span>
            <div style={{ display: "grid", gap: 8 }}>
              {form.classes.map(c => {
                const h = hoursOf(c);
                return (
                  <div key={c} style={{ display: "flex", gap: 10, alignItems: "center", minHeight: 34, fontSize: 13 }}>
                    <span style={{ minWidth: 110 }}>{c}</span>
                    {h ? (
                      <>
                        <HoursFields name={c} value={h} disabled={!canEdit} fallback={form} onChange={next => setHours(c, next)} />
                        {canEdit && <Button size="xs" variant="ghost" onClick={() => setHours(c, null)}>Use default</Button>}
                      </>
                    ) : (
                      <>
                        <span style={muted}>Default hours</span>
                        {canEdit && <Button size="xs" variant="ghost" onClick={() => setHours(c, defaultHours)}>Set own hours</Button>}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <span style={rowLabel}>Grace (minutes)</span>
          <input type="number" min={0} max={120} style={numInput} value={form.graceMinutes} disabled={!canEdit} onChange={e => set("graceMinutes", e.target.value)} aria-label="Grace minutes" />
          <span style={muted}>Taken off the day's total extra time</span>
        </div>
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <span style={rowLabel}>Block (minutes)</span>
          <input type="number" min={5} max={240} style={numInput} value={form.blockMinutes} disabled={!canEdit} onChange={e => set("blockMinutes", e.target.value)} aria-label="Block minutes" />
          <span style={muted}>Every started block is charged</span>
        </div>
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <span style={rowLabel}>Rate per block (₹)</span>
          <input type="number" min={0} style={numInput} value={form.ratePerBlock} disabled={!canEdit} onChange={e => set("ratePerBlock", e.target.value)} aria-label="Rate per block" />
        </div>
        <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
          <span style={rowLabel}>Early drop-off</span>
          <Select aria-label="Early drop-off" value={form.chargeEarly ? "yes" : "no"} disabled={!canEdit} onChange={e => set("chargeEarly", e.target.value === "yes")}
            options={[{ value: "yes", label: "Counts as extra time" }, { value: "no", label: "Free — only late pick-up counts" }]} />
          <span style={muted}>For timings only. Total hours count the whole day, drop-off to pick-up.</span>
        </div>
        <p style={{ ...muted, margin: 0 }}>
          Example: 45 min extra → {Math.max(0, ex - g)} min after grace → {blocks} block{blocks === 1 ? "" : "s"} → <b>{inr(blocks * r)}</b>.
          Parents see each day on their phone and get a notification when it is recorded.
        </p>
      </div>
    </Section>
  );
}
