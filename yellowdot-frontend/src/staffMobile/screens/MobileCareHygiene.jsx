/**
 * MobileCareHygiene.jsx — Care & Hygiene, mobile-native
 * ─────────────────────────────────────────────────────────────────────
 * Renders in place of the desktop pages/CareHygiene.jsx on a phone (see
 * App.jsx's viewport-aware /care-hygiene route). Calls the same careService
 * methods and the same event TYPES desktop uses, so the server-side
 * authorization is the same.
 *
 * A row per child with the last thing logged today; Log opens the event
 * picker, and the title bar's menu opens today's log.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { MoreVertical } from "lucide-react";
import { logCare, getCareHistory } from "../../services/careService";
import { getStudents } from "../../services/studentService";
import { useToast } from "../../components/ui";
import { MobileBarActions } from "../components/MobileBar";
import { Avatar, BarButton, ClassSelect, Empty, GhostList, PhoneTools, Problem, Sheet, classesOf, useSearch } from "../components/PhoneUI";
import { formatTime } from "../../i18n/format";
import { useTranslation } from "react-i18next";
import { translateValue } from "../../i18n/values";

const todayISO = () => new Date().toISOString().slice(0, 10);

const TYPES = [
  { id: "Urine",          emoji: "🟡", label: "Urine" },
  { id: "Motion",         emoji: "🟤", label: "Motion" },
  { id: "Both",           emoji: "🟢", label: "Both" },
  { id: "Diaper Change",  emoji: "🔵", label: "Diaper" },
  { id: "Toilet Visit",   emoji: "🚽", label: "Toilet" },
  { id: "Incident",       emoji: "⚠️", label: "Incident" },
  { id: "Water Refilled", emoji: "💧", label: "Water" },
];

const sid   = s => s.studentId   || s.Student_ID   || s.id;
const sname = s => s.studentName || s.Student_Name || s.name || "Unnamed";
const scls  = s => s.class       || s.Class        || "";

function fmtTime(iso) {
  const d = new Date(iso);
  return !iso || isNaN(d) ? "" : formatTime(d, { hour: "numeric", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" });
}

function LogSheet({ student, busyType, onLog, onClose }) {
  const { t } = useTranslation("staff");
  const [notes, setNotes] = useState("");
  return (
    <Sheet title={sname(student)} onClose={onClose}>
      <div className="pu-body">
        <div className="pu-grid">
          {TYPES.map(ty => (
            <button key={ty.id} disabled={!!busyType} onClick={() => onLog(ty.id, notes.trim())}>
              {busyType === ty.id
                ? <span className="pu-busy" role="status" aria-label={t("hygiene.saving")} />
                : <><span aria-hidden="true" style={{ fontSize: 18 }}>{ty.emoji}</span>{t(`hygiene.types.${ty.id}`, { defaultValue: ty.label })}</>}
            </button>
          ))}
        </div>
        <textarea
          className="pu-text" rows={2} aria-label={t("hygiene.note")} placeholder={t("hygiene.notePlaceholder")}
          value={notes} onChange={e => setNotes(e.target.value)} disabled={!!busyType}
        />
      </div>
    </Sheet>
  );
}

export default function MobileCareHygiene() {
  const { t } = useTranslation("staff");
  const toast = useToast();
  const mountedRef = useRef(true);
  const [students, setStudents] = useState([]);
  const [records, setRecords] = useState([]);          // today's, newest first
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const [cls, setCls] = useState("");
  const [search, setSearch] = useState("");
  const searchBox = useSearch(search, setSearch, t("hygiene.search"));
  const [logFor, setLogFor] = useState(null);
  const [busyType, setBusyType] = useState(null);
  const [showDay, setShowDay] = useState(false);

  const load = useCallback(async () => {
    try {
      const [studs, hist] = await Promise.all([
        getStudents(),
        getCareHistory({ date: todayISO(), limit: 500 }),
      ]);
      if (!mountedRef.current) return;
      setStudents(studs.filter(s => (s.status || s.Status) === "Active"));
      setRecords([...(hist.records || [])].sort((a, b) => (b.loggedAt || "").localeCompare(a.loggedAt || "")));
      setFailed(false);
    } catch {
      if (mountedRef.current) setFailed(true);
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- every setState here follows an await
    load();
    return () => { mountedRef.current = false; };
  }, [load]);

  function retry() { setLoading(true); load(); }

  async function handleLog(type, notes) {
    if (!logFor || busyType) return;
    setBusyType(type);
    const entry = { studentId: sid(logFor), studentName: sname(logFor), type, notes };
    try {
      await logCare({ ...entry, class: scls(logFor) });
      if (!mountedRef.current) return;
      setRecords(prev => [{ ...entry, loggedAt: new Date().toISOString() }, ...prev]);
      setLogFor(null);
      toast.show(t("hygiene.logged", { name: entry.studentName, type: translateValue("care", type) }), "success");
    } catch {
      toast.show(t("hygiene.notSaved", { name: entry.studentName }), "error");
    } finally {
      if (mountedRef.current) setBusyType(null);
    }
  }

  const lastFor = new Map();
  for (const r of records) if (!lastFor.has(r.studentId)) lastFor.set(r.studentId, r);

  const q = search.trim().toLowerCase();
  const classes = classesOf(students);
  const visible = students
    .filter(s => (!cls || scls(s) === cls) && (!q || sname(s).toLowerCase().includes(q)))
    .sort((a, b) => sname(a).localeCompare(sname(b)));

  return (
    <div className="pu">
      <MobileBarActions>
        {searchBox.button}
        <BarButton icon={MoreVertical} label={t("hygiene.todaysLog")} onClick={() => setShowDay(true)} />
      </MobileBarActions>

      {(classes.length > 1 || searchBox.field) && (
        <PhoneTools search={searchBox.field}>
          <ClassSelect classes={classes} value={cls} onChange={setCls} />
        </PhoneTools>
      )}

      {loading ? <GhostList /> : failed ? (
        <Problem text={t("hygiene.loadFailed")} onRetry={retry} />
      ) : visible.length === 0 ? (
        <Empty>{q || cls ? t("hygiene.noMatch") : t("hygiene.noStudents")}</Empty>
      ) : (
        <ul className="pu-list">
          {visible.map(s => {
            const last = lastFor.get(sid(s));
            return (
              <li key={sid(s)} className="pu-row">
                <Avatar name={sname(s)} photo={s.Profile_Image} />
                <div className="pu-info">
                  <div className="pu-name">{sname(s)}</div>
                  <div className="pu-meta">
                    {last ? [translateValue("care", last.type), fmtTime(last.loggedAt)].filter(Boolean).join(" · ") : t("hygiene.nothingToday")}
                  </div>
                </div>
                <button className="pu-act pu-act--out pu-act--end" onClick={() => setLogFor(s)} aria-label={t("hygiene.logFor", { name: sname(s) })}>{t("hygiene.log")}</button>
              </li>
            );
          })}
        </ul>
      )}

      {logFor && <LogSheet student={logFor} busyType={busyType} onLog={handleLog} onClose={() => !busyType && setLogFor(null)} />}

      {showDay && (
        <Sheet title={t("hygiene.todaysLog")} onClose={() => setShowDay(false)}>
          {records.length === 0 ? <p className="pu-none">{t("hygiene.nothingYetToday")}</p> : (
            <ul className="pu-feed">
              {records.map((r, i) => (
                <li key={r.logId || i}>
                  <span><b>{r.studentName}</b> {translateValue("care", r.type)}{r.notes ? <><br />{r.notes}</> : null}</span>
                  <time>{fmtTime(r.loggedAt)}</time>
                </li>
              ))}
            </ul>
          )}
        </Sheet>
      )}
    </div>
  );
}
