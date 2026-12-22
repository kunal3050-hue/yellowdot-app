/**
 * PhoneAssessments.jsx — Assessments as a phone screen: a class's children
 * and where each report stands; tap a child to rate and write. Display only;
 * pages/assessments/Assessments.jsx owns the data and actions and passes the
 * open report's editor in. Setup and the school-wide review queue are on a computer.
 */
import { Chip, Empty, GhostList, PhoneTools, Problem } from "../components/PhoneUI";
import { STATUS, AGE } from "../../pages/assessments/assessmentMeta";
import { useTranslation } from "react-i18next";
import { labelFor } from "../../i18n/values";

export default function PhoneAssessments({ meta, classes, classId, onClass, termId, onTerm, overview, loading, error, onRetry, opening, onOpen, editor }) {
  const { t } = useTranslation("staff");
  if (editor) return <div className="pu"><div className="pu-body">{editor}</div></div>;
  const terms = meta?.terms || [];
  const c = overview?.counts;

  return (
    <div className="pu">
      <PhoneTools>
        {classes.length > 1 && (
          <select className="pu-chip pu-chip--class pu-chip--set" value={classId} onChange={e => onClass(e.target.value)} aria-label={t("assess.class")}>
            {classes.map(x => <option key={x.id} value={x.id}>{x.name}</option>)}
          </select>
        )}
        {terms.length > 0 && (
          <select className="pu-chip pu-chip--set" value={termId} onChange={e => onTerm(e.target.value)} aria-label={t("assess.term")}>
            {terms.map(x => <option key={x.id} value={x.id}>{x.label} {x.academicYear}</option>)}
          </select>
        )}
        {c && <Chip label={t("assess.waiting")} count={c.submitted || null} />}
      </PhoneTools>

      {loading ? <GhostList /> : error ? <Problem text={error} onRetry={onRetry} /> : !overview ? null : overview.rows.length === 0 ? (
        <Empty><p>{t("assess.noChildren", { name: overview.class.name })}</p></Empty>
      ) : (
        <>
          <p className="pu-meta" style={{ padding: "8px 16px 0" }}>
            {overview.ageGroup ? labelFor("ageGroup", overview.ageGroup, AGE[overview.ageGroup]?.label) : t("assess.noAge")} · {t("assess.published", { done: c.published, total: overview.rows.length })}
          </p>
          <ul className="pu-list">
            {overview.rows.map(row => {
              const st = STATUS[row.status];
              return (
                <li key={row.studentId} className="pu-row">
                  <button className="pu-open" disabled={opening === row.studentId || (!overview.ageGroup && row.status === "not_started")} onClick={() => onOpen(row.studentId)}>
                    <span className="pu-info">
                      <span className="pu-name">{row.studentName}</span>
                      <span className="pu-meta">
                        {opening === row.studentId ? t("assess.opening") : t(`assess.status.${row.status}`, { defaultValue: st.label })}
                        {row.progress ? ` · ${t("assess.rated", { rated: row.progress.rated, total: row.progress.total })}` : ""}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
