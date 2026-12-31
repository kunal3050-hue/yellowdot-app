/**
 * CareHygiene.jsx — diaper changes, toilet visits and water, for many children at once
 * ─────────────────────────────────────────────────────────────────────
 * Staff tick children, then tap what happened. That can be undone for a few
 * seconds, and the parents are told only after that (careController). An entry
 * can be corrected or removed later from the log.
 *
 * This page owns the data and the actions. care/DesktopCare.jsx and, on a
 * phone, staffMobile/screens/PhoneCare.jsx only draw them.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useToast } from "../components/ui";
import { useAuth } from "../contexts/AuthContext";
import { useIsMobile } from "../hooks/useIsMobile";
import { useNow } from "../hooks/useNow";
import { translateValue } from "../i18n/values";
import * as careService from "../services/careService";
import { getStudents } from "../services/studentService";
import { classesOf } from "../staffMobile/components/PhoneUI";
import PhoneCare from "../staffMobile/screens/PhoneCare";
import { schoolToday } from "../utils/schoolDate";
import DesktopCare from "./care/DesktopCare";
import { minutesSince } from "./naps/napTime";

const REFRESH_MS = 60_000;
const UNDO_MS = 10_000;   // the server allows a little longer (careService.undoWindow)

// A child in the student list, under either set of field names.
const toChild = s => ({
  id: s.Student_ID || s.studentId || "", name: s.Student_Name || s.studentName || "", cls: s.Class || s.class || "",
  photo: s.Profile_Image || "", active: (s.Status || s.status || "Active") === "Active",
});
const newestFirst = list => [...list].sort((a, b) => (b.loggedAt || "").localeCompare(a.loggedAt || ""));
const loadDay = date => careService.getCareHistory({ date, limit: 2000 }).then(r => newestFirst(r.records || []));

export default function CareHygiene() {
  const isMobile = useIsMobile();
  const { canDo } = useAuth();
  const { t } = useTranslation("staff");
  const { show: toast } = useToast();
  const now = useNow(30_000);
  const today = schoolToday(new Date(now));

  const [children, setChildren] = useState([]);
  const [records, setRecords]   = useState([]);      // today's, newest first
  const [present, setPresent]   = useState(null);    // ids in school now; null if that could not be read
  const [everyoneCorrects, setEveryoneCorrects] = useState(false); // the school's choice in Settings
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState(false);

  const [cls, setCls]           = useState("All");
  const [search, setSearch]     = useState("");
  const [view, setView]         = useState("all");   // "all" | "none" (nothing logged yet)
  const [showAway, setShowAway] = useState(false);
  const [ticks, setTicks]       = useState(() => new Set());
  const [ago, setAgo]           = useState(0);       // it happened this many minutes ago
  const [note, setNote]         = useState("");
  const [saving, setSaving]     = useState(null);    // the type being saved
  const [undo, setUndo]         = useState(null);    // { logIds, name, type }

  const [pickedDate, setPickedDate] = useState(null); // an earlier day's log, or null for today's
  const [pastDay, setPastDay]   = useState(null);    // { date, records } or { date, failed }
  const [editing, setEditing]   = useState(null);    // the log entry being corrected
  const [changing, setChanging] = useState(false);

  // Counts changes made here: a list asked for before one is out of date, so ask again.
  const changes = useRef(0);
  const refresh = useCallback(async () => {
    let before, list, inside;
    do {
      before = changes.current;
      [list, inside] = await Promise.all([
        loadDay(schoolToday()),
        careService.getCarePresent().catch(() => null),
      ]);
    } while (changes.current !== before);
    setRecords(list); setPresent(inside && new Set(inside.studentIds));
    if (inside) setEveryoneCorrects(inside.everyoneCanCorrect === true);
  }, []);
  const load = useCallback(async () => {
    setLoading(true); setError(false);
    try {
      const [list] = await Promise.all([getStudents(), refresh()]);
      setChildren(list.map(toChild).filter(s => s.id && s.active).sort((a, b) => a.name.localeCompare(b.name)));
    } catch { setError(true); }
    finally { setLoading(false); }
  }, [refresh]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);
  // Other phones log too. In the background: a failure waits for the next try.
  useEffect(() => {
    const again = () => { if (document.visibilityState === "visible") refresh().catch(() => {}); };
    const timer = setInterval(again, REFRESH_MS);
    document.addEventListener("visibilitychange", again);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", again); };
  }, [refresh]);
  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [undo]);

  const logDate = pickedDate || today;
  useEffect(() => {
    if (!pickedDate) return;
    let live = true;
    loadDay(pickedDate).then(list => live && setPastDay({ date: pickedDate, records: list }), () => live && setPastDay({ date: pickedDate, failed: true }));
    return () => { live = false; };
  }, [pickedDate]);

  // ── Derived lists ──────────────────────────────────────────────────────────
  const classes = useMemo(() => classesOf(children.map(s => ({ class: s.cls }))), [children]);
  const lastOf = useMemo(() => {
    const last = new Map();
    for (const r of records) if (r.date === today && !last.has(r.studentId)) last.set(r.studentId, r);
    return last;
  }, [records, today]);

  const q = search.trim().toLowerCase();
  // With nobody marked in yet, hiding the children who "are not in" would hide them all.
  const unmarked = !present?.size;
  const isIn     = s => unmarked || present.has(s.id);
  const inClass  = children.filter(s => cls === "All" || s.cls === cls);
  const here     = inClass.filter(s => showAway || isIn(s));
  const without  = here.filter(s => !lastOf.has(s.id));
  const shown    = (view === "none" ? without : here).filter(s => !q || s.name.toLowerCase().includes(q)).map(s => {
    const last = lastOf.get(s.id);
    return { ...s, last, minutes: last ? minutesSince(last.loggedAt, last.date, now) : 0 };
  });
  const away = inClass.filter(s => !isIn(s)).length;

  // A ticked child may have left, or been logged on another phone, since.
  const picked    = new Set((view === "none" ? without : here).filter(s => ticks.has(s.id)).map(s => s.id));
  const allPicked = shown.length > 0 && shown.every(s => picked.has(s.id));

  const ofClass = list => list.filter(r => cls === "All" || r.class === cls);
  const past = pastDay?.date === pickedDate ? pastDay : null;
  const log = !pickedDate
    ? { date: logDate, entries: ofClass(records.filter(r => r.date === today)) }
    : { date: logDate, loading: !past, failed: past?.failed, entries: ofClass(past?.records || []) };

  const empty = !children.length ? t("naps.noStudents") : q ? t("naps.noMatch") : view === "none" && here.length ? t("hygiene.allLogged") : t("hygiene.noneIn");

  // ── Actions ────────────────────────────────────────────────────────────────
  function pick(id) {
    setTicks(old => {
      const next = new Set(old);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }
  function clear() { setTicks(new Set()); setAgo(0); setNote(""); }
  // Ticks do not follow into another list, where nobody would see them.
  function chooseClass(next) { setCls(next); setTicks(new Set()); }
  function chooseView(next)  { setView(next); setTicks(new Set()); }
  const pickAll = () => setTicks(allPicked ? new Set() : new Set([...picked, ...shown.map(s => s.id)]));

  async function save(type) {
    if (saving || !picked.size) return;
    setSaving(type);
    try {
      const loggedAt = ago ? new Date(Date.now() - ago * 60_000).toISOString() : undefined;
      const { entries } = await careService.logCare({ studentIds: [...picked], type, notes: note.trim(), loggedAt });
      changes.current++;
      setRecords(list => newestFirst([...entries, ...list]));
      clear();
      setUndo({ logIds: entries.map(e => e.logId), name: entries[0].studentName, type });
    } catch (e) {
      toast(t(e?.response?.data?.code === "BAD_TIME" ? "hygiene.notToday" : "hygiene.saveFailed"), "error");
    } finally { setSaving(null); }
  }

  async function undoSave() {
    const { logIds } = undo;
    setUndo(null);
    try {
      await careService.undoCare(logIds);
      changes.current++;
      setRecords(list => list.filter(r => !logIds.includes(r.logId)));
      toast(t("hygiene.removed"), "success");
    } catch (e) {
      toast(t(e?.response?.status === 409 ? "hygiene.undoLate" : "naps.undoFailed"), "error");
      refresh().catch(() => {});
    }
  }

  /** Save a correction, or remove the entry when `fields` is null. */
  async function change(fields) {
    const { logId } = editing;
    setChanging(true);
    const put = (list, entry) => newestFirst(list.flatMap(r => (r.logId !== logId ? [r] : entry ? [entry] : [])));
    try {
      const entry = fields ? (await careService.updateCare(logId, fields)).entry : (await careService.removeCare(logId), null);
      changes.current++;
      setRecords(list => put(list, entry));
      setPastDay(day => (day?.records ? { ...day, records: put(day.records, entry) } : day));
      setUndo(null);
      setEditing(null);
      toast(t(fields ? "hygiene.changed" : "hygiene.removed"), "success");
    } catch (e) {
      const code = e?.response?.data?.code;
      toast(t(code === "NOT_FOUND" ? "hygiene.gone" : code === "FUTURE_TIME" ? "naps.future" : "hygiene.changeFailed"), "error");
      if (code === "NOT_FOUND" || code === "FORBIDDEN") { setEditing(null); refresh().catch(() => {}); }
    } finally { setChanging(false); }
  }

  const undoText = undo && (undo.logIds.length === 1
    ? t("hygiene.savedOne", { type: translateValue("care", undo.type), name: undo.name })
    : t("hygiene.savedMany", { type: translateValue("care", undo.type), count: undo.logIds.length }));

  const Layout = isMobile ? PhoneCare : DesktopCare;
  return (
    <Layout
      loading={loading} error={error} onRetry={load}
      /* Whoever may open the page may log: older role documents hold only "view". */
      canEdit={canDo("care_hygiene", "edit") || (everyoneCorrects && canDo("care_hygiene", "view"))}
      classes={classes} cls={cls} onClass={chooseClass} search={search} onSearch={setSearch}
      view={view} onView={chooseView} hereCount={here.length} noneCount={without.length} unmarked={unmarked && children.length > 0 && !loading}
      shown={shown} empty={empty} picked={picked} onPick={pick} allPicked={allPicked} onPickAll={pickAll}
      away={unmarked ? 0 : away} showAway={showAway} onShowAway={() => setShowAway(!showAway)}
      bar={{ count: picked.size, ago, onAgo: setAgo, note, onNote: setNote, saving, onSave: save, onClear: clear }}
      undoText={undoText} onUndo={undoSave}
      log={log} today={today} onLogDate={d => { setEditing(null); setPickedDate(d === today ? null : d); }}
      editing={editing} onEdit={setEditing} changing={changing} onChange={change}
    />
  );
}
