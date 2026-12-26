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
import { CATEGORY, ANSWER, isOverdue } from "../../pages/consentForms/consentMeta";
import { formatDay } from "../components/phoneFood";
import { formatDateTime } from "../../i18n/format";

// consentMeta's words and dates, in the reader's language.
const audienceText = (t, f) =>
  f.appliesTo === "selected" ? (f.classNames.length ? f.classNames.join(", ") : t("consent.noClasses")) : t("consent.wholeSchool");
function dueText(t, f) {
  if (!f.dueDate) return t("consent.noDue");
  const date = formatDay(f.dueDate, { day: "numeric", month: "short", year: "numeric" });
  return isOverdue(f) ? t("consent.overdueSince", { date }) : t("consent.due", { date });
}
const fmtWhen = iso => (iso ? formatDateTime(iso, { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "");
import PaperSlipDialog from "../../pages/consentForms/PaperSlipDialog";
import { Trans, useTranslation } from "react-i18next";

function Detail({ form, detail, loading, busy, onRemind, onClose, onChanged, toast }) {
  const { t } = useTranslation("staff");
  const [filter, setFilter] = useState("pending");
  const [slipRow, setSlipRow] = useState(null);
  const canRecord = r => form.status === "published" && !r.former && (!r.response || r.response.signedVia === "paper");
  const groups = useMemo(() => {
    const m = new Map();
    (detail?.rows || []).filter(r => filter === "all" || r.status === filter).forEach(r => {
      const k = r.className || t("consent.noClass");
      if (!m.has(k)) m.set(k, []);
      m.get(k).push(r);
    });
    return [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [detail, filter, t]);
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
        <p>{audienceText(t, form)} · {form.status === "closed" ? t("consent.closed") : dueText(t, form)}</p>
        {loading && !detail ? <p>{t("consent.loading")}</p> : counts && (
          <>
            <p><Trans t={t} i18nKey="consent.tally" values={counts} components={{ b: <b /> }} /></p>
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap", margin: "8px 0" }}>
              {["pending", "agreed", "declined", "all"].map(k => (
                <Chip key={k} label={k === "all" ? t("consent.everyone") : t(`consent.answers.${k}`, { defaultValue: ANSWER[k].label })} active={filter === k} onClick={() => setFilter(k)}
                  count={k === "all" ? counts.total : counts[k]} />
              ))}
            </div>
            {groups.length === 0 ? <p>{filter === "pending" ? t("consent.allAnswered") : t("consent.nobody")}</p>
              : groups.map(([cls, list]) => (
                <div key={cls}>
                  <h3>{cls} · {list.length}</h3>
                  {list.map(r => (
                    <p key={r.studentId} style={{ display: "flex", alignItems: "center", gap: 8 }}>
                      <span style={{ flex: 1 }}>
                        {r.studentName}
                        {r.response && <span style={{ color: "var(--yd-text-muted)" }}> · {r.response.signedName}{r.response.signedVia === "paper" ? t("consent.paper") : ""}, {fmtWhen(r.response.signedAt)}</span>}
                      </span>
                      {canRecord(r) && (
                        <button type="button" onClick={() => setSlipRow(r)} style={slipBtn}>{r.response ? t("consent.correctSlip") : t("consent.paperSlip")}</button>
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
          {busy === `remind-${form.id}` ? t("consent.sending") : t("consent.remind", { count: counts.pending })}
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
  const { t } = useTranslation("staff");
  const [view, setView] = useState("published");
  const shown = forms.filter(f => f.status === view);
  const open = openId && forms.find(f => f.id === openId);

  return (
    <div className="pu">
      <PhoneTools>
        <Chip label={t("consent.open")} count={loading ? null : forms.filter(f => f.status === "published").length} active={view === "published"} onClick={() => setView("published")} />
        <Chip label={t("consent.closed")} active={view === "closed"} onClick={() => setView("closed")} />
      </PhoneTools>

      {loading ? <GhostList /> : error ? <Problem text={error} onRetry={onRetry} /> : shown.length === 0 ? (
        <Empty><p>{view === "published" ? t("consent.noneOpen") : t("consent.noneClosed")}</p><p>{t("consent.onComputer")}</p></Empty>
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
                    <span className="pu-meta">{audienceText(t, f)}</span>
                    {f.counts && (late
                      ? <span className="pu-note pu-note--bad">{t("consent.lateCount", { count: f.counts.pending, due: dueText(t, f) })}</span>
                      : <span className="pu-meta">{t("consent.answered", { done: f.counts.agreed + f.counts.declined, total: f.counts.total })}{f.status === "published" ? ` · ${dueText(t, f)}` : ""}</span>)}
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
