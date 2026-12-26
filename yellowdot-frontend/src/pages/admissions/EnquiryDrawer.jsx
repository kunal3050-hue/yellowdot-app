/**
 * EnquiryDrawer.jsx — one enquiry: who, where it stands, what happened.
 * Log a call or a note (and the next follow-up), move the stage, admit,
 * mark lost or reopen. The parent page owns the dialogs for Admit and Lost
 * (the board uses them too) and is told of every change through onChanged.
 */
import { useCallback, useEffect, useState } from "react";
import { Phone, Mail, Pencil, UserCheck, XCircle, RotateCcw, MessageSquare, PhoneCall, Footprints, ArrowRight, Sparkles } from "lucide-react";
import { Drawer, Button, Badge, Select, Input, useToast } from "../../components/ui";
import enquiryService, { enquiryError } from "../../services/enquiryService";
import { STAGE_STYLE, ACTIVITY_LABEL, labelOf, fmtDate, fmtMonth, followUpText, muted, errorBox } from "./admissionsMeta";

const ICON = { call: PhoneCall, note: MessageSquare, tour: Footprints, stage_change: ArrowRight, admitted: UserCheck, created: Sparkles };

export default function EnquiryDrawer({ id, meta, onClose, onChanged, onEdit, onAdmit, onLose }) {
  const { show: toast } = useToast();
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [entry, setEntry] = useState({ type: "call", text: "", nextFollowUpAt: "" });

  const load = useCallback(async () => {
    if (!id) return;
    setError("");
    try { setData(await enquiryService.get(id)); }
    catch (e) { setError(enquiryError(e, "Could not load this enquiry.")); }
  }, [id]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { setData(null); setEntry({ type: "call", text: "", nextFollowUpAt: "" }); load(); }, [load]);

  const e = data?.enquiry;
  const can = meta.can;
  const open = e && meta.openStages.includes(e.stage);

  async function run(key, fn, okText) {
    setBusy(key);
    try {
      const saved = await fn();
      onChanged(saved);
      await load();
      if (okText) toast(okText, "success");
      return true;
    } catch (err) { toast(enquiryError(err), "error"); return false; }
    finally { setBusy(""); }
  }

  const logEntry = () => run("log", async () => {
    const body = { type: entry.type, text: entry.text };
    if (entry.nextFollowUpAt) body.nextFollowUpAt = entry.nextFollowUpAt;
    const r = await enquiryService.log(e.id, body);
    setEntry({ type: entry.type, text: "", nextFollowUpAt: "" });
    return r.enquiry;
  }, "Saved.");

  const setFollowUp = date => run("follow", () => enquiryService.update(e.id, { nextFollowUpAt: date }), date ? `Follow-up set for ${fmtDate(date)}.` : "Follow-up cleared.");
  const move = stage => run("move", () => enquiryService.move(e.id, { stage }), `Moved to ${labelOf(meta.stages, stage)}.`);
  const reopen = () => run("reopen", () => enquiryService.reopen(e.id), "Reopened.");

  return (
    <Drawer
      isOpen={!!id} onClose={onClose} width={520}
      title={e ? e.childName : "Enquiry"}
    >
      {error && <div style={errorBox}>{error} <Button size="xs" variant="ghost" onClick={load}>Try again</Button></div>}
      {!e && !error && <p style={muted}>Loading…</p>}
      {e && (
        <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
              <Badge variant={STAGE_STYLE[e.stage]?.badge}>{labelOf(meta.stages, e.stage)}</Badge>
              {e.stage === "lost" && <span style={muted}>{labelOf(meta.lostReasons, e.lostReason)}{e.lostNote ? ` — ${e.lostNote}` : ""}</span>}
              {e.stage === "admitted" && e.studentId && <span style={muted}>Student {e.studentId}</span>}
              {e.followUp && e.followUp !== "later" && (
                <Badge variant={e.followUp === "overdue" ? "danger" : "warn"}>{followUpText(e)}</Badge>
              )}
            </div>
            <div style={{ marginTop: 10, fontWeight: 600, color: "var(--yd-charcoal)" }}>
              {e.parentName}{e.relation ? <span style={{ ...muted, fontWeight: 400 }}> · {e.relation}</span> : null}
            </div>
            <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginTop: 4, fontSize: 13 }}>
              <a href={`tel:${e.phone}`} style={link}><Phone size={13} /> {e.phone}</a>
              {e.email && <a href={`mailto:${e.email}`} style={link}><Mail size={13} /> {e.email}</a>}
            </div>
          </div>

          <dl style={facts}>
            <Fact k="Programme" v={e.classSought || "Not decided"} />
            <Fact k="Wants to start" v={fmtMonth(e.startMonth) || "—"} />
            <Fact k="Date of birth" v={e.childDob ? fmtDate(e.childDob) : "—"} />
            <Fact k="Source" v={labelOf(meta.sources, e.source) + (e.referredBy ? ` (${e.referredBy})` : "")} />
            <Fact k="Assigned to" v={e.assignedTo?.name || "Nobody"} />
            <Fact k="Logged" v={`${fmtDate(e.createdAt)}${e.createdByName ? ` by ${e.createdByName}` : ""}`} />
            {e.locality && <Fact k="Area" v={e.locality} />}
          </dl>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {can.edit && e.stage !== "admitted" && <Button size="sm" variant="ghost" leftIcon={<Pencil size={13} />} onClick={() => onEdit(e)}>Edit details</Button>}
            {can.approve && open && <Button size="sm" variant="primary" leftIcon={<UserCheck size={13} />} onClick={() => onAdmit(e)}>Admit</Button>}
            {can.approve && open && <Button size="sm" variant="outline" leftIcon={<XCircle size={13} />} onClick={() => onLose(e, load)}>Mark lost</Button>}
            {can.approve && e.stage === "lost" && <Button size="sm" variant="outline" leftIcon={<RotateCcw size={13} />} loading={busy === "reopen"} onClick={reopen}>Reopen</Button>}
          </div>

          {open && can.edit && (
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 12 }}>
              <Select label="Stage" value={e.stage} disabled={busy === "move"}
                options={meta.openStages.map(s => ({ value: s, label: labelOf(meta.stages, s) }))}
                onChange={ev => move(ev.target.value)} />
              <Input label="Next follow-up" type="date" value={e.nextFollowUpAt} disabled={busy === "follow"}
                onChange={ev => setFollowUp(ev.target.value)} />
            </div>
          )}

          {can.edit && e.stage !== "admitted" && (
            <div style={box}>
              <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
                {[["call", "Call"], ["note", "Note"], ["tour", "Visit"]].map(([t, l]) => (
                  <Button key={t} size="xs" variant={entry.type === t ? "primary" : "ghost"} onClick={() => setEntry(x => ({ ...x, type: t }))}>{l}</Button>
                ))}
              </div>
              <textarea className="yd-input" rows={3} maxLength={2000} style={{ resize: "vertical", height: "auto", width: "100%" }}
                aria-label="What happened"
                placeholder={entry.type === "call" ? "What was said on the call?" : entry.type === "tour" ? "How did the visit go?" : "Add a note"}
                value={entry.text} onChange={ev => setEntry(x => ({ ...x, text: ev.target.value }))} />
              <div style={{ display: "flex", alignItems: "flex-end", gap: 10, marginTop: 8, flexWrap: "wrap" }}>
                {open && (
                  <div style={{ width: 190 }}>
                    <Input label="Next follow-up (optional)" type="date" size="sm" value={entry.nextFollowUpAt}
                      onChange={ev => setEntry(x => ({ ...x, nextFollowUpAt: ev.target.value }))} />
                  </div>
                )}
                <Button size="sm" variant="primary" style={{ marginLeft: "auto" }} loading={busy === "log"} disabled={!entry.text.trim()} onClick={logEntry}>Save</Button>
              </div>
              {entry.type === "call" && e.stage === "new" && <div style={{ ...muted, fontSize: 12, marginTop: 6 }}>Logging a call moves the enquiry to Contacted.</div>}
            </div>
          )}

          <div>
            <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4, color: "var(--yd-text-muted)", marginBottom: 8 }}>History</div>
            <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "flex", flexDirection: "column", gap: 10 }}>
              {data.activity.map(a => {
                const Icon = ICON[a.type] || MessageSquare;
                const headline = a.type === "stage_change"
                  ? `${labelOf(meta.stages, a.fromStage)} → ${labelOf(meta.stages, a.toStage)}`
                  : ACTIVITY_LABEL[a.type] || a.type;
                return (
                  <li key={a.id} style={{ display: "flex", gap: 10 }}>
                    <span style={dot}><Icon size={13} aria-hidden="true" /></span>
                    <div style={{ flex: 1, minWidth: 0 }}>
                      <div style={{ fontSize: 13, fontWeight: 600, color: "var(--yd-charcoal)" }}>{headline}</div>
                      {a.text && <div style={{ fontSize: 13, color: "var(--yd-charcoal)", whiteSpace: "pre-wrap" }}>{a.text}</div>}
                      <div style={{ ...muted, fontSize: 12 }}>{fmtDate(a.at)}{a.byName ? ` · ${a.byName}` : ""}</div>
                    </div>
                  </li>
                );
              })}
            </ol>
          </div>
        </div>
      )}
    </Drawer>
  );
}

function Fact({ k, v }) {
  return (
    <div>
      <dt style={{ fontSize: 11, color: "var(--yd-text-muted)", textTransform: "uppercase", letterSpacing: 0.3 }}>{k}</dt>
      <dd style={{ margin: 0, fontSize: 13, color: "var(--yd-charcoal)" }}>{v}</dd>
    </div>
  );
}

const link = { display: "inline-flex", alignItems: "center", gap: 5, color: "var(--yd-info)", textDecoration: "none" };
const facts = { display: "grid", gridTemplateColumns: "1fr 1fr", gap: "10px 16px", margin: 0, padding: 14, background: "var(--yd-bg-sunken)", borderRadius: 10 };
const box = { border: "1px solid var(--yd-border)", borderRadius: 10, padding: 12 };
const dot = { flex: "none", width: 26, height: 26, borderRadius: 13, display: "inline-flex", alignItems: "center", justifyContent: "center", background: "var(--yd-bg-sunken)", color: "var(--yd-text-soft)" };
