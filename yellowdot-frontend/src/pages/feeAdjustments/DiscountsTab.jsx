/**
 * DiscountsTab.jsx — sibling discount and named concessions.
 *
 * Both are applied by Billing when a bill is raised (by the monthly run or by
 * hand), as "Discount" lines under the fees they reduce. Changing a rule here
 * never reprices a bill that already exists; a one-off discount on one bill is
 * added from that bill in Billing.
 */
import { useCallback, useEffect, useState } from "react";
import { Plus, Pencil, Save } from "lucide-react";
import { Button, Badge, Modal, Input, Select, Switch, useToast } from "../../components/ui";
import { schoolToday } from "../../utils/schoolDate";
import feeAdjustmentService, { feeAdjError } from "../../services/feeAdjustmentService";
import { ErrorLine } from "../reportCenter/reportKit";
import { muted, th, td, inr, fmtMonth, errorBox } from "../reportCenter/reportUtils";
import { Section, FeeTypeChecks } from "./kit";
import { feeTypesText, numInput, rowLabel } from "./kitStyles";

export default function DiscountsTab({ meta, settings, onSettings }) {
  const canEdit = meta.abilities?.edit;
  return (
    <div>
      <SiblingSection meta={meta} settings={settings} onSettings={onSettings} canEdit={canEdit} />
      <ConcessionsSection meta={meta} canEdit={canEdit} />
    </div>
  );
}

// ── Sibling discount ─────────────────────────────────────────────────────────

function SiblingSection({ meta, settings, onSettings, canEdit }) {
  const { show: toast } = useToast();
  const [enabled, setEnabled] = useState(settings.siblingDiscount.enabled);
  const [feeTypes, setFeeTypes] = useState(settings.siblingDiscount.feeTypes);
  const [rules, setRules] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try { setRules(await feeAdjustmentService.siblingRules()); }
    catch (e) { setError(await feeAdjError(e, "Could not load sibling rules.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const setRule = (i, k, v) => setRules(rs => rs.map((r, j) => (j === i ? { ...r, [k]: v } : r)));

  async function save() {
    setSaving(true);
    try {
      const savedRules = await feeAdjustmentService.saveSiblingRules(rules.map(r => ({
        siblingOrder: Number(r.siblingOrder), discountPercent: Number(r.discountPercent), label: r.label,
      })));
      setRules(savedRules);
      const s = await feeAdjustmentService.saveSettings({ siblingDiscount: { enabled, feeTypes } });
      onSettings(s);
      toast(enabled ? "Saved. New bills will include the sibling discount." : "Saved. Sibling discount is off.", "success");
    } catch (e) {
      toast(await feeAdjError(e, "Could not save."), "error");
    } finally { setSaving(false); }
  }

  return (
    <Section
      title="Sibling discount"
      subtitle="A percentage off for the second, third and later child of the same family. Position counts only children still enrolled."
      actions={canEdit && <Button variant="primary" leftIcon={<Save size={14} />} onClick={save} disabled={saving || !rules}>Save</Button>}
    >
      <ErrorLine error={error} onRetry={load} />
      <div style={{ display: "flex", alignItems: "center", gap: 10, marginBottom: 14 }}>
        <Switch checked={enabled} onChange={setEnabled} disabled={!canEdit} label="Apply sibling discount" />
        <span style={{ fontSize: 14, color: "var(--yd-charcoal)", fontWeight: 600 }}>
          {enabled ? "On — applied to new bills" : "Off — bills are raised without it"}
        </span>
      </div>
      <div style={{ display: "flex", gap: 24, flexWrap: "wrap", alignItems: "flex-start" }}>
        <div>
          <div style={{ ...rowLabel, marginBottom: 6 }}>On these fees</div>
          <FeeTypeChecks types={meta.feeTypes} value={feeTypes} onChange={setFeeTypes} disabled={!canEdit} />
        </div>
        <div>
          <div style={{ ...rowLabel, marginBottom: 6 }}>Discount by position</div>
          {!rules ? <p style={muted}>Loading…</p> : (
            <table style={{ borderCollapse: "collapse", fontSize: 13 }}>
              <thead><tr style={{ color: "var(--yd-text-muted)", fontSize: 12, textAlign: "left" }}>
                <th style={th}>Child</th><th style={th}>Discount %</th><th style={th}>Shown as</th>
              </tr></thead>
              <tbody>
                {rules.map((r, i) => (
                  <tr key={i}>
                    <td style={td}>
                      <input type="number" min={2} max={10} style={{ ...numInput, width: 70 }} value={r.siblingOrder} disabled={!canEdit}
                        onChange={e => setRule(i, "siblingOrder", e.target.value)} aria-label="Sibling position" />
                    </td>
                    <td style={td}>
                      <input type="number" min={0} max={100} step={0.5} style={{ ...numInput, width: 80 }} value={r.discountPercent} disabled={!canEdit}
                        onChange={e => setRule(i, "discountPercent", e.target.value)} aria-label="Discount percent" />
                    </td>
                    <td style={td}>
                      <input style={{ ...numInput, width: 140 }} value={r.label} disabled={!canEdit} maxLength={30}
                        onChange={e => setRule(i, "label", e.target.value)} aria-label="Label" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          <p style={{ ...muted, margin: "6px 0 0", maxWidth: 380 }}>
            The highest position not above the child's applies — a “4th child” rule also covers the 5th. These are the same
            rules shown on Family Profile.
          </p>
        </div>
      </div>
    </Section>
  );
}

// ── Concessions ──────────────────────────────────────────────────────────────

function ConcessionsSection({ meta, canEdit }) {
  const { show: toast } = useToast();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState("");
  const [editing, setEditing] = useState(null); // null | "new" | concession
  const [showEnded, setShowEnded] = useState(false);

  const load = useCallback(async () => {
    setError("");
    try { setRows(await feeAdjustmentService.concessions()); }
    catch (e) { setError(await feeAdjError(e, "Could not load concessions.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const month = schoolToday().slice(0, 7);
  const isCurrent = c => c.active && (!c.validTo || c.validTo >= month);
  const shown = (rows || []).filter(c => showEnded || isCurrent(c));

  return (
    <Section
      title="Concessions"
      subtitle="A named discount for one child — staff child, scholarship, a negotiated rate — for the months you choose."
      pad={false}
      actions={(
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          <label style={{ ...muted, display: "flex", gap: 6, alignItems: "center" }}>
            <input type="checkbox" checked={showEnded} onChange={e => setShowEnded(e.target.checked)} /> Show ended
          </label>
          {canEdit && <Button variant="primary" leftIcon={<Plus size={16} />} onClick={() => setEditing("new")}>Add concession</Button>}
        </div>
      )}
    >
      <div style={{ padding: "0 14px" }}><ErrorLine error={error} onRetry={load} /></div>
      {!rows ? <p style={{ ...muted, padding: 14, margin: 0 }}>{error ? "" : "Loading…"}</p>
        : !shown.length ? <p style={{ ...muted, padding: 14, margin: 0 }}>{rows.length ? "No current concessions." : "No concessions yet."}</p>
          : (
            <div style={{ overflow: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead><tr style={{ color: "var(--yd-text-muted)", fontSize: 12, textAlign: "left" }}>
                  <th style={th}>Child</th><th style={th}>Concession</th><th style={{ ...th, textAlign: "right" }}>Discount</th>
                  <th style={th}>On</th><th style={th}>Months</th><th style={th}>Status</th><th style={th} />
                </tr></thead>
                <tbody>
                  {shown.map(c => (
                    <tr key={c.concessionId} style={{ borderTop: "1px solid var(--yd-border)" }}>
                      <td style={td}>
                        <div style={{ fontWeight: 600, color: "var(--yd-charcoal)" }}>{c.studentName}</div>
                        <div style={muted}>{c.class}</div>
                      </td>
                      <td style={td}>
                        <div>{c.label}</div>
                        {c.reason && <div style={muted}>{c.reason}</div>}
                      </td>
                      <td style={{ ...td, textAlign: "right", fontVariantNumeric: "tabular-nums", fontWeight: 600 }}>
                        {c.kind === "percent" ? `${c.value}%` : `${inr(c.value)} / bill`}
                      </td>
                      <td style={td}>{feeTypesText(c.feeTypes)}</td>
                      <td style={{ ...td, whiteSpace: "nowrap" }}>{fmtMonth(c.validFrom)} – {c.validTo ? fmtMonth(c.validTo) : "ongoing"}</td>
                      <td style={td}>
                        {isCurrent(c) ? <Badge variant="success">Active</Badge> : <Badge variant="neutral">Ended</Badge>}
                      </td>
                      <td style={{ ...td, textAlign: "right", whiteSpace: "nowrap" }}>
                        {canEdit && <Button size="xs" variant="ghost" aria-label="Edit" title="Edit" onClick={() => setEditing(c)}><Pencil size={14} /></Button>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
      {editing && (
        <ConcessionForm meta={meta} concession={editing === "new" ? null : editing} onClose={() => setEditing(null)}
          onSaved={async (msg) => { setEditing(null); toast(msg, "success"); await load(); }} />
      )}
    </Section>
  );
}

function ConcessionForm({ meta, concession, onClose, onSaved }) {
  const isNew = !concession;
  const [students, setStudents] = useState(null);
  const [form, setForm] = useState(() => concession ? {
    studentId: concession.studentId, label: concession.label, kind: concession.kind, value: String(concession.value),
    feeTypes: concession.feeTypes, validFrom: concession.validFrom, validTo: concession.validTo, reason: concession.reason,
    active: concession.active,
  } : { studentId: "", label: "", kind: "percent", value: "", feeTypes: ["tuition"], validFrom: schoolToday().slice(0, 7), validTo: "", reason: "", active: true });
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const set = (k, v) => setForm(f => ({ ...f, [k]: v }));

  useEffect(() => {
    if (!isNew) return;
    feeAdjustmentService.students().then(setStudents).catch(async e => setError(await feeAdjError(e, "Could not load children.")));
  }, [isNew]);

  async function save(extra = {}) {
    setSaving(true);
    setError("");
    try {
      const body = { ...form, value: Number(form.value), ...extra };
      if (isNew) {
        await feeAdjustmentService.addConcession(body);
        onSaved("Concession added. It applies to bills raised from now on.");
      } else {
        delete body.studentId; // a concession stays with its child
        await feeAdjustmentService.saveConcession(concession.concessionId, body);
        onSaved(extra.active === false ? "Concession ended." : "Concession saved.");
      }
    } catch (e) {
      setError(await feeAdjError(e, "Could not save the concession."));
    } finally { setSaving(false); }
  }

  return (
    <Modal isOpen onClose={onClose} title={isNew ? "Add a concession" : `Concession — ${concession.studentName}`}
      footer={(
        <>
          {!isNew && concession.active && <Button variant="danger" onClick={() => save({ active: false })} disabled={saving} style={{ marginRight: "auto" }}>End now</Button>}
          {!isNew && !concession.active && <Button variant="outline" onClick={() => save({ active: true })} disabled={saving} style={{ marginRight: "auto" }}>Reactivate</Button>}
          <Button variant="ghost" onClick={onClose}>Cancel</Button>
          <Button variant="primary" onClick={() => save()} disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
        </>
      )}>
      {error && <div style={{ ...errorBox, marginBottom: 12 }}>{error}</div>}
      <div style={{ display: "grid", gap: 12 }}>
        {isNew && (
          <Select label="Child" value={form.studentId} onChange={e => set("studentId", e.target.value)}
            options={[{ value: "", label: students ? "Choose a child" : "Loading…" },
              ...(students || []).map(s => ({ value: s.studentId, label: `${s.studentName}${s.class ? ` — ${s.class}` : ""}` }))]} />
        )}
        <Input label="Name on the bill" value={form.label} maxLength={40} onChange={e => set("label", e.target.value)} placeholder="For example: Staff child" />
        <div style={{ display: "flex", gap: 12 }}>
          <Select label="Type" value={form.kind} onChange={e => set("kind", e.target.value)}
            options={[{ value: "percent", label: "Percent off" }, { value: "fixed", label: "Rupees off each bill" }]} />
          <Input label={form.kind === "percent" ? "Percent" : "Rupees"} type="number" min={0} value={form.value} onChange={e => set("value", e.target.value)} />
        </div>
        <div>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>On these fees</div>
          <FeeTypeChecks types={meta.feeTypes} value={form.feeTypes} onChange={v => set("feeTypes", v)} emptyMeansAll />
        </div>
        <div style={{ display: "flex", gap: 12 }}>
          <Input label="From month" type="month" value={form.validFrom} onChange={e => set("validFrom", e.target.value)} />
          <Input label="Until month (optional)" type="month" value={form.validTo} onChange={e => set("validTo", e.target.value)} />
        </div>
        <Input label="Note (optional)" value={form.reason} maxLength={300} onChange={e => set("reason", e.target.value)} placeholder="Why this child gets it" />
      </div>
    </Modal>
  );
}
