/**
 * MyVisitors.jsx — the visitors who came to see me: who is here now, and
 * whose visit still needs my remarks. For any member of staff, since a teacher
 * can be a host without holding the Visitors page. Reached from the alert
 * and from Profile; ?open=<id> opens that visit's remarks straight away.
 */
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { PageHeader, PageShell } from "../../components/ui";
import { Avatar, Empty, GhostList, Problem } from "../../staffMobile/components/PhoneUI";
import { typeName, whenText, dayName } from "../../staffMobile/visitorWords";
import { useIsMobile } from "../../hooks/useIsMobile";
import { schoolToday } from "../../utils/schoolDate";
import visitorService from "../../services/visitorService";
import RemarksDialog from "./RemarksDialog";

const wrap = { whiteSpace: "normal", overflowWrap: "anywhere" };

export default function MyVisitors() {
  const { t } = useTranslation("staff");
  const isMobile = useIsMobile();
  const [params, setParams] = useSearchParams();
  const openId = params.get("open");
  const [visits, setVisits] = useState(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(() => visitorService.mine()
    .then(list => { setVisits(list); setFailed(false); })
    .catch(() => setFailed(true)), []);
  // Again when another alert is tapped while this page is open.
  useEffect(() => { load(); }, [load, openId]);

  useEffect(() => {
    const again = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [load]);

  const open = id => setParams(id ? { open: id } : {}, { replace: true });
  const writing = visits?.find(v => v.id === openId && v.canRemark);
  const today = schoolToday();

  const body = failed ? <Problem text={t("visitorForm.loadFailed")} onRetry={load} />
    : visits === null ? <GhostList />
    : visits.length === 0 ? <Empty><p>{t("visitorRemarks.empty")}</p></Empty>
    : (
      <ul className="pu-list">
        {visits.map(v => (
          <li key={v.id} className="pu-row" style={{ paddingRight: 16 }}>
            <Avatar name={v.name} />
            <div className="pu-info">
              <div className="pu-name" style={wrap}>{v.name}</div>
              <div className="pu-meta" style={wrap}>{v.purpose}</div>
              <div className="pu-meta" style={wrap}>
                {[typeName(t, v.visitorType), v.status === "signed_out" && v.day !== today && dayName(v.day), whenText(t, v, today)].filter(Boolean).join(" · ")}
              </div>
              {v.remarks && <div className="pu-meta" style={wrap}>{t("visitorRemarks.heading")}: {v.remarks}</div>}
            </div>
            {v.canRemark && (
              <button className={`pu-act ${v.remarksState === "pending" ? "pu-act--out" : "pu-act--plain"}`} onClick={() => open(v.id)}>
                {t("visitorRemarks.add")}
              </button>
            )}
          </li>
        ))}
      </ul>
    );

  return (
    <>
      {isMobile ? <div className="pu">{body}</div>
        : <PageShell header={<PageHeader title={t("modules.my_visitors")} subtitle={t("visitorRemarks.subtitle")} />}>{body}</PageShell>}
      {writing && (
        <RemarksDialog
          key={writing.id} visit={writing} onClose={() => open(null)}
          onSaved={() => { open(null); load(); }}
        />
      )}
    </>
  );
}
