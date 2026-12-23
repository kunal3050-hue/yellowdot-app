/**
 * ExtraHours.jsx — Daycare Extra Hours (desktop only)
 * ─────────────────────────────────────────────────────────────────────
 * Time a daycare child spends outside their hours, from the attendance
 * check-in and check-out, priced by the school's rule and reviewed here
 * before it is billed.
 *   Charges          — each child's extra time by day: approve (or lower with
 *                      a reason), waive with a reason, reopen. Approved ones
 *                      go on the child's next monthly invoice as one line.
 *   Children's hours — the default hours, and each child's own where different.
 *   Rule             — on/off, classes, hours, grace, block, rate, early drop-off.
 *
 * Desktop only, like Discounts & GST. URL: ?tab=charges|hours|rule
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams, Link } from "react-router-dom";
import { Monitor, Check, Undo2, RotateCcw, Download, RefreshCw, Save } from "lucide-react";
import { PageShell, PageHeader, Tabs, Button, Badge, Modal, Input, Select, Switch, KpiRow, KpiCard, useToast } from "../../components/ui";
import { useIsMobile } from "../../hooks/useIsMobile";
import extraHoursService, { extraHoursError, STATUS_LABELS, STATUS_BADGE, fmtMinutes } from "../../services/extraHoursService";
import { ErrorLine, RangePicker } from "../reportCenter/reportKit";
import { muted, th, td, inr, num, fmtDate, rangeFor } from "../reportCenter/reportUtils";
import { Section } from "../feeAdjustments/kit";
import { numInput, rowLabel } from "../feeAdjustments/kitStyles";

const TABS = [
  { id: "charges", label: "Charges" },
  { id: "hours",   label: "Children's hours" },
  { id: "rule",    label: "Rule" },
];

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

const STATUS_FILTERS = [
  { value: "", label: "All" },
  { value: "pending", label: "Waiting for review" },
  { value: "approved", label: "Approved (next invoice)" },
  { value: "billed", label: "On invoice" },
  { value: "waived", label: "Waived" },
];

function ChargesTab({ meta }) {
  const { show: toast } = useToast();
  const canApprove = meta.abilities?.approve;
  const canEdit = meta.abilities?.edit;
  const [range, setRange] = useState(() => ({ preset: "month", ...rangeFor("month") }));
  const [status, setStatus] = useState("");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [picked, setPicked] = useState(() => new Set());
  const [dialog, setDialog] = useState(null); // { kind: "approve"|"waive", charge }

  const load = useCallback(async () => {
    setError("");
    try { setData(await extraHoursService.charges({ from: range.from, to: range.to, status: status || undefined })); setPicked(new Set()); }
    catch (e) { setError(await extraHoursError(e, "Could not load charges.")); }
  }, [range.from, range.to, status]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const rows = useMemo(() => data?.rows || [], [data]);
  const pendingIds = rows.filter(r => r.status === "pending").map(r => r.chargeId);
  const s = data?.summary;

  async function act(fn, ok) {
    try { await fn(); toast(ok, "success"); await load(); }
    catch (e) { toast(await extraHoursError(e), "error"); }
  }
  async function approveSelected() {
    setBusy("many");
    await act(async () => {
      const r = await extraHoursService.approveMany([...picked]);
      if (r.skipped?.length) toast(`${r.skipped.length} could not be approved (already reviewed).`, "info");
    }, `Approved ${picked.size} charge${picked.size === 1 ? "" : "s"}.`);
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
    try { await extraHoursService.download({ from: range.from, to: range.to, status: status || undefined }); }
    catch (e) { toast(await extraHoursError(e, "Could not download."), "error"); }
  }
  const toggle = id => setPicked(p => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const allPicked = pendingIds.length > 0 && pendingIds.every(id => picked.has(id));

  return (
    <div>
      <div style={{ display: "flex", gap: 12, alignItems: "center", flexWrap: "wrap", marginBottom: 16 }}>
        <RangePicker value={range} onChange={setRange} />
        <Select aria-label="Status" value={status} onChange={e => setStatus(e.target.value)} options={STATUS_FILTERS} />
      </div>

      <ErrorLine error={error} onRetry={load} />

      <KpiRow maxWidth={1100}>
        <KpiCard label="Waiting for review" value={s ? num(s.pending.count) : "—"} loading={!data && !error} comparison={s ? inr(s.pending.amount) : undefined} />
        <KpiCard label="Approved · next invoice" value={s ? num(s.approved.count) : "—"} loading={!data && !error} comparison={s ? inr(s.approved.amount) : undefined} />
        <KpiCard label="Billed" value={s ? num(s.billed.count) : "—"} loading={!data && !error} comparison={s ? inr(s.billed.amount) : undefined} />
        <KpiCard label="Waived" value={s ? num(s.waived.count) : "—"} loading={!data && !error} comparison={s ? `${inr(s.waived.amount)} not charged` : undefined} />
      </KpiRow>

      <Section
        title="Extra time by day"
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
          : !rows.length ? <p style={{ ...muted, padding: 14, margin: 0 }}>No extra hours in this period.</p>
            : (
              <div style={{ overflow: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                  <thead><tr style={{ color: "var(--yd-text-muted)", fontSize: 12, textAlign: "left" }}>
                    {canApprove && (
                      <th style={{ ...th, width: 32 }}>
                        <input type="checkbox" aria-label="Pick every charge waiting for review" checked={allPicked} disabled={!pendingIds.length}
                          onChange={() => setPicked(allPicked ? new Set() : new Set(pendingIds))} />
                      </th>
                    )}
                    <th style={th}>Date</th><th style={th}>Child</th><th style={th}>Hours</th><th style={th}>In – out</th>
                    <th style={th}>Extra</th><th style={{ ...th, textAlign: "right" }}>Amount</th><th style={th}>Status</th><th style={th} />
                  </tr></thead>
                  <tbody>
                    {rows.map(r => (
                      <tr key={r.chargeId} style={{ borderTop: "1px solid var(--yd-border)" }}>
                        {canApprove && (
                          <td style={td}>
                            {r.status === "pending" && <input type="checkbox" aria-label={`Pick ${r.studentName} on ${r.date}`} checked={picked.has(r.chargeId)} onChange={() => toggle(r.chargeId)} />}
                          </td>
                        )}
                        <td style={{ ...td, whiteSpace: "nowrap" }}>{fmtDate(r.date)}</td>
                        <td style={td}>{r.studentName}<div style={muted}>{r.class}</div></td>
                        <td style={{ ...td, whiteSpace: "nowrap" }}>{r.scheduledStart}–{r.scheduledEnd}</td>
                        <td style={{ ...td, whiteSpace: "nowrap" }}>{r.inTime} – {r.outTime}</td>
                        <td style={{ ...td, whiteSpace: "nowrap" }}>
                          {fmtMinutes(r.extraMinutes)}
                          <div style={muted}>
                            {[r.earlyMinutes ? `${r.earlyMinutes} min early` : "", r.lateMinutes ? `${r.lateMinutes} min late` : ""].filter(Boolean).join(" · ")}
                          </div>
                          <div style={muted}>{r.blocks} × {inr(r.ratePerBlock)}</div>
                        </td>
                        <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>
                          {r.status === "waived" ? <s style={muted}>{inr(r.computedAmount)}</s> : inr(r.status === "pending" ? r.computedAmount : r.amount)}
                          {r.status !== "waived" && r.status !== "pending" && r.amount !== r.computedAmount && <div style={muted}>was {inr(r.computedAmount)}</div>}
                        </td>
                        <td style={{ ...td, minWidth: 150 }}>
                          <Badge variant={STATUS_BADGE[r.status]}>{STATUS_LABELS[r.status]}</Badge>
                          {r.status === "billed" && r.invoiceId && <div style={{ marginTop: 4 }}><Link to={`/billing/invoices/${r.invoiceId}`}>{r.invoiceNumber}</Link></div>}
                          {r.reviewNote && <div style={{ ...muted, marginTop: 4 }}>{r.reviewNote}</div>}
                        </td>
                        <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>
                          {canApprove && r.status === "pending" && (
                            <>
                              <Button size="xs" variant="ghost" leftIcon={<Check size={13} />} onClick={() => setDialog({ kind: "approve", charge: r })}>Approve</Button>
                              <Button size="xs" variant="ghost" leftIcon={<Undo2 size={13} />} onClick={() => setDialog({ kind: "waive", charge: r })}>Waive</Button>
                            </>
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
    <Modal isOpen onClose={onClose} title={kind === "waive" ? "Waive this charge" : "Approve this charge"}
      footer={(
        <>
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" disabled={!ready || busy} onClick={go}>
            {kind === "waive" ? `Waive ${inr(charge.computedAmount)}` : `Approve ${inr(Number(amount) || 0)}`}
          </Button>
        </>
      )}>
      <p style={{ marginTop: 0 }}>
        {charge.studentName}, {fmtDate(charge.date)}: in {charge.inTime}, out {charge.outTime} against hours {charge.scheduledStart}–{charge.scheduledEnd}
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
    try { setList(await extraHoursService.children()); setEdits({}); }
    catch (e) { setError(await extraHoursError(e, "Could not load children.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const val = (c, k) => edits[c.studentId]?.[k] ?? c[k];
  const set = (c, k, v) => setEdits(e => ({ ...e, [c.studentId]: { ...e[c.studentId], [k]: v } }));

  async function save(c, reset = false) {
    setSaving(c.studentId);
    try {
      await extraHoursService.setHours(c.studentId, reset ? { reset: true } : { start: val(c, "start"), end: val(c, "end") });
      toast(reset ? `${c.studentName} is back on the default hours.` : `Saved ${c.studentName}'s hours.`, "success");
      await load();
    } catch (e) { toast(await extraHoursError(e), "error"); }
    finally { setSaving(""); }
  }

  const s = meta.settings;
  return (
    <div>
      <ErrorLine error={error} onRetry={load} />
      <Section
        title="Each child's daycare hours"
        subtitle={`Default ${s.defaultStart}–${s.defaultEnd} for ${s.classes.join(", ")}. Set a child's own hours when their plan is different (half day, late shift). Changes apply to days not yet reviewed.`}
        pad={false}
      >
        {!list ? <p style={{ ...muted, padding: 14, margin: 0 }}>{error ? "" : "Loading…"}</p>
          : !list.length ? <p style={{ ...muted, padding: 14, margin: 0 }}>No active children in {s.classes.join(", ")}. Check the classes in the Rule tab.</p>
            : (
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead><tr style={{ color: "var(--yd-text-muted)", fontSize: 12, textAlign: "left" }}>
                  <th style={th}>Child</th><th style={th}>From</th><th style={th}>To</th><th style={th} /><th style={th} />
                </tr></thead>
                <tbody>
                  {list.map(c => {
                    const dirty = edits[c.studentId] && (val(c, "start") !== c.start || val(c, "end") !== c.end);
                    return (
                      <tr key={c.studentId} style={{ borderTop: "1px solid var(--yd-border)" }}>
                        <td style={td}>{c.studentName}<div style={muted}>{c.class}</div></td>
                        <td style={td}><input type="time" style={{ ...numInput, width: 120 }} value={val(c, "start")} disabled={!canEdit} onChange={e => set(c, "start", e.target.value)} aria-label={`${c.studentName} from`} /></td>
                        <td style={td}><input type="time" style={{ ...numInput, width: 120 }} value={val(c, "end")} disabled={!canEdit} onChange={e => set(c, "end", e.target.value)} aria-label={`${c.studentName} to`} /></td>
                        <td style={td}>{c.custom ? <Badge variant="info">Own hours</Badge> : <span style={muted}>Default</span>}</td>
                        <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>
                          {canEdit && dirty && <Button size="xs" variant="primary" disabled={saving === c.studentId} onClick={() => save(c)}>Save</Button>}
                          {canEdit && c.custom && !dirty && <Button size="xs" variant="ghost" disabled={saving === c.studentId} onClick={() => save(c, true)}>Use default</Button>}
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

  async function save() {
    setSaving(true);
    try {
      const s = await extraHoursService.saveSettings({
        enabled: form.enabled, classes: form.classes, defaultStart: form.defaultStart, defaultEnd: form.defaultEnd,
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
      <div style={{ display: "grid", gap: 12, maxWidth: 640 }}>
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
          <input type="time" style={{ ...numInput, width: 120 }} value={form.defaultStart} disabled={!canEdit} onChange={e => set("defaultStart", e.target.value)} aria-label="Default from" />
          <span>to</span>
          <input type="time" style={{ ...numInput, width: 120 }} value={form.defaultEnd} disabled={!canEdit} onChange={e => set("defaultEnd", e.target.value)} aria-label="Default to" />
        </div>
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
        </div>
        <p style={{ ...muted, margin: 0 }}>
          Example: picked up 45 min late → {Math.max(0, ex - g)} min after grace → {blocks} block{blocks === 1 ? "" : "s"} → <b>{inr(blocks * r)}</b>.
          Parents see each day on their phone and get a notification when it is recorded.
        </p>
      </div>
    </Section>
  );
}
