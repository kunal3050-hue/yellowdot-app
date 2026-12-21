/**
 * PhoneConsentForms.jsx — Digital Forms & Consent as a phone screen: each sent
 * form with how many parents have answered, and in a sheet the children still
 * to answer, class by class, with a button to remind their parents; tap a
 * child to record the paper slip their parent sent back. Forms are written on
 * the desktop. Display only; pages/consentForms/ConsentForms.jsx
 * owns the data and actions.
 */
import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { Chip, Empty, GhostList, PhoneTools, Problem, Sheet } from "../components/PhoneUI";
import { CATEGORY, ANSWER, audienceText, dueText, isOverdue, fmtWhen } from "../../pages/consentForms/consentMeta";
import PaperSlipDialog from "../../pages/consentForms/PaperSlipDialog";

function Detail({ form, detail, loading, busy, onRemind, onClose, onChanged, toast }) {
  const [filter, setFilter] = useState("pending");
  const [slipRow, setSlipRow] = useState(null);
  const canRecord = r => form.status === "published" && !r.former && (!r.response || r.response.signedVia === "paper");
  const groups = useMemo(() => {
    const m = new Map();
    (detail?.rows || []).filter(r => filter === "all" || r.status === filter).forEach(r => {
      const k = r.className || "No class";
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(r);
    });
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [detail, filter]);
  const counts = detail?.counts;

  // The shared dialog layers below a phone sheet, so it stands in for the sheet while open.
  if (slipRow) {
    return (
      <PaperSlipDialog form={form} row={slipRow} toast={toast}
        onClose={() => setSlipRow(null)} onSaved={() => { setSlipRow(null); onChanged(); }} />
    );
  }

  return (
    <Sheet title={form.title} onClose={onClose}>
      <div className="pu-body">
        <p>{audienceText(form)} · {form.status === "closed" ? "Closed" : dueText(form)}</p>
        {loading && !detail ? <p>Loading…</p> : counts && (
          <>
            <p><b>{counts.agreed}</b> agreed · <b>{counts.declined}</b> declined · <b>{counts.pending}</b> not answered</p>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "8px 0" }}>
              {["pending", "agreed", "declined", "all"].map(k => (
                <Chip key={k} label={k === "all" ? "Everyone" : ANSWER[k].label} active={filter === k} onClick={() => setFilter(k)}
                  count={k === "all" ? counts.total : counts[k]} />
              ))}
            </div>
            {groups.length === 0 ? <p>{filter === "pending" ? "Every parent has answered. 🎉" : "Nobody here."}</p>
              : groups.map(([cls, list]) => (
                <div key={cls}>
                  <h3>{cls} · {list.length}</h3>
                  {list.map(r => (
                    <p key={r.studentId} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ flex: 1 }}>
                        {r.studentName}
                        {r.response && <span style={{ color: "var(--yd-text-muted)" }}> · {r.response.signedName}{r.response.signedVia === "paper" ? " (paper)" : ""}, {fmtWhen(r.response.signedAt)}</span>}
                      </span>
                      {canRecord(r) && (
                        <button type="button" onClick={() => setSlipRow(r)} style={slipBtn}>{r.response ? "Correct slip" : "Paper slip"}</button>
                      )}
                    </p>
                  ))}
                </div>
              ))}
          </>
        )}
      </div>
      {form.status === "published" && counts?.pending > 0 && (
        <button className="pu-item pu-item--refresh" disabled={busy === `remind-${form.id}`} onClick={() => onRemind(form)}>
          {busy === `remind-${form.id}` ? "Sending…" : `Remind ${counts.pending} ${counts.pending === 1 ? "parent" : "parents"}`}
        </button>
      )}
    </Sheet>
  );
}

const slipBtn = {
  flexShrink: 0, padding: "4px 10px", borderRadius: 99, border: "1px solid var(--yd-border)", background: "var(--yd-bg)",
  fontSize: 12, fontWeight: 600, color: "var(--yd-charcoal)", cursor: "pointer",
};

export default function PhoneConsentForms({ forms, loading, error, onRetry, openId, onOpen, detail, detailLoading, busy, onRemind, onChanged, toast }) {
  const [view, setView] = useState("published");
  const shown = forms.filter(f => f.status === view);
  const open = openId && forms.find(f => f.id === openId);

  return (
    <div className="pu">
      <PhoneTools>
        <Chip label="Open" count={loading ? null : forms.filter(f => f.status === "published").length} active={view === "published"} onClick={() => setView("published")} />
        <Chip label="Closed" active={view === "closed"} onClick={() => setView("closed")} />
      </PhoneTools>

      {loading ? <GhostList /> : error ? <Problem text={error} onRetry={onRetry} /> : shown.length === 0 ? (
        <Empty><p>{view === "published" ? "No forms are waiting on parents." : "No closed forms yet."}</p><p>New forms are written on a computer.</p></Empty>
      ) : (
        <ul className="pu-list">
          {shown.map(f => {
            const late = isOverdue(f) && f.counts?.pending > 0;
            return (
              <li key={f.id} className="pu-row">
                <button className="pu-open" onClick={() => onOpen(f.id)}>
                  <span style={{ fontSize: 24, width: 40, textAlign: "center" }} aria-hidden="true">{CATEGORY[f.category]?.emoji}</span>
                  <span className="pu-info">
                    <span className="pu-name">{f.title}</span>
                    <span className="pu-meta">{audienceText(f)}</span>
                    {f.counts && (late
                      ? <span className="pu-note pu-note--bad">{f.counts.pending} not answered · {dueText(f)}</span>
                      : <span className="pu-meta">{f.counts.agreed + f.counts.declined} of {f.counts.total} answered{f.status === "published" ? ` · ${dueText(f)}` : ""}</span>)}
                  </span>
                  <ChevronRight size={18} className="pu-chev" aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {open && (
        <Detail form={open} detail={detail?.form.id === open.id ? detail : null} loading={detailLoading}
          busy={busy} onRemind={onRemind} onClose={() => onOpen(null)} onChanged={onChanged} toast={toast} />
      )}
    </div>
  );
}
