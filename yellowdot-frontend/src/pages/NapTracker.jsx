/**
 * NapTracker.jsx — who is awake, who is asleep, and for how long
 * ─────────────────────────────────────────────────────────────────────
 * Staff tick the children who have fallen asleep and start their naps together.
 * A start can be undone for a few seconds, and the parent is told only after
 * that (napController). A nap nobody ended on an earlier day stays at the top
 * of Sleeping until someone enters when the child woke.
 *
 * This page owns the data and the actions. naps/DesktopNaps.jsx and, on a
 * phone, staffMobile/screens/PhoneNaps.jsx only draw them.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useToast } from "../components/ui";
import { useAuth } from "../contexts/AuthContext";
import { useIsMobile } from "../hooks/useIsMobile";
import { useNow } from "../hooks/useNow";
import napService from "../services/napService";
import { classesOf } from "../staffMobile/components/PhoneUI";
import PhoneNaps from "../staffMobile/screens/PhoneNaps";
import { schoolToday } from "../utils/schoolDate";
import DesktopNaps from "./naps/DesktopNaps";
import { minutesSince } from "./naps/napTime";

const REFRESH_MS = 60_000;
const UNDO_MS = 10_000;   // the server allows a little longer (napService.undoWindow)

// A child in the student list, under either set of field names.
const toChild = s => ({
  id: s.Student_ID || s.studentId || "", name: s.Student_Name || s.studentName || "", cls: s.Class || s.class || "",
  photo: s.Profile_Image || "", active: (s.Status || s.status || "Active") === "Active",
});
const loadLog = date => napService.getNapHistory({ date, limit: 500 });
const REASONS = { ALREADY_AWAKE: "naps.alreadyAwake", BAD_ORDER: "naps.badOrder", FUTURE_TIME: "naps.future" };

export default function NapTracker() {
  const isMobile = useIsMobile();
  const canMark  = useAuth().canDo("nap_tracking", "mark");
  const { t } = useTranslation("staff");
  const { show: toast } = useToast();
  const now = useNow(15_000);

  const [students, setStudents] = useState([]);
  const [naps, setNaps]         = useState([]);
  const [present, setPresent]   = useState(null);   // ids in school now; null if that could not be read
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState(false);

  const [cls, setCls]           = useState("All");
  const [search, setSearch]     = useState("");
  const [showAway, setShowAway] = useState(false);
  const [ticks, setTicks]       = useState(() => new Set());
  const [ago, setAgo]           = useState(0);      // fell asleep this many minutes ago
  const [starting, setStarting] = useState(false);
  const [undo, setUndo]         = useState(null);   // { napIds, name }
  const [wakingId, setWakingId] = useState(null);
  const [savingWake, setSavingWake] = useState(false);

  // Counts changes made here: a list asked for before one is out of date, so ask again.
  const changes = useRef(0);
  const fetchNaps = useCallback(async () => {
    let before, active, inside;
    do {
      before = changes.current;
      [active, inside] = await Promise.all([
        napService.getActiveNaps(),
        napService.getPresent().then(r => new Set(r.studentIds), () => null),
      ]);
    } while (changes.current !== before);
    setNaps(active); setPresent(inside);
  }, []);
  const load = useCallback(async () => {
    setLoading(true); setError(false);
    try {
      const [list] = await Promise.all([napService.getStudents(), fetchNaps()]);
      setStudents((Array.isArray(list) ? list : list?.students || []).map(toChild).filter(s => s.id));
    } catch { setError(true); }
    finally { setLoading(false); }
  }, [fetchNaps]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);
  // Other phones start and end naps too. In the background: a failure waits for the next try.
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === "visible") fetchNaps().catch(() => {}); };
    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [fetchNaps]);
  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [undo]);

  // ── Derived lists ──────────────────────────────────────────────────────────
  const today    = schoolToday(new Date(now));
  const children = useMemo(() => students.filter(s => s.active), [students]);
  const classes  = useMemo(() => classesOf(children.map(s => ({ class: s.cls }))), [children]);
  const byId     = useMemo(() => new Map(students.map(s => [s.id, s])), [students]);
  const asleep   = useMemo(() => new Set(naps.filter(n => n.date >= today).map(n => n.studentId)), [naps, today]);

  const q = search.trim().toLowerCase();
  const shown = s => (cls === "All" || s.cls === cls) && (!q || s.name.toLowerCase().includes(q));

  // With nobody marked in yet, hiding the children who "are not in" would hide them all.
  const unmarked = !present?.size;
  const isIn     = s => unmarked || present.has(s.id);
  const allAwake = children.filter(s => !asleep.has(s.id));
  const matching = allAwake.filter(shown);
  const awake    = showAway ? matching : matching.filter(isIn);
  const away     = matching.filter(s => !isIn(s)).length;

  // A ticked child may have been started on another phone, or left, since.
  const picked    = new Set(allAwake.filter(s => ticks.has(s.id) && (showAway || isIn(s))).map(s => s.id));
  const allPicked = awake.length > 0 && awake.every(s => picked.has(s.id));

  const sleeping = naps.map(n => {
    const child = byId.get(n.studentId);
    return {
      id: n.napId, name: child?.name || n.studentName, cls: child?.cls || n.class, photo: child?.photo,
      date: n.date, startTime: n.startTime, unfinished: n.date < today, minutes: minutesSince(n.startTime, n.date, now),
    };
  }).filter(shown).sort((a, b) => a.date.localeCompare(b.date) || b.minutes - a.minutes || a.name.localeCompare(b.name));
  const waking = sleeping.find(n => n.id === wakingId) || null;

  const emptyAwake = q ? t("naps.noMatch") : !children.length ? t("naps.noStudents") : away ? t("naps.noneIn") : sleeping.length ? t("naps.allAsleep") : t("naps.noMatch");

  // ── Actions ────────────────────────────────────────────────────────────────
  function pick(id) {
    setTicks(old => {
      const next = new Set(old);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  }
  // Ticks do not follow into another class, where nobody would see them.
  function chooseClass(next) { setCls(next); setTicks(new Set()); }
  const pickAll = () => setTicks(allPicked ? new Set() : new Set([...picked, ...awake.map(s => s.id)]));

  async function start() {
    if (starting || !picked.size) return;
    setStarting(true);
    try {
      const startTime = ago ? new Date(Date.now() - ago * 60_000).toISOString() : undefined;
      const { naps: started, alreadyAsleep } = await napService.startNaps([...picked], startTime);
      changes.current++;
      setNaps(list => [...list, ...started]);
      setTicks(new Set()); setAgo(0);
      if (started.length) setUndo({ napIds: started.map(n => n.napId), name: started[0].studentName });
      if (alreadyAsleep) toast(t("naps.someAsleep"), "info");
      if (alreadyAsleep) fetchNaps().catch(() => {});
    } catch { toast(t("naps.startFailed"), "error"); }
    finally { setStarting(false); }
  }

  async function undoStart() {
    const { napIds } = undo;
    setUndo(null);
    try {
      await napService.undo(napIds);
      changes.current++;
      setNaps(list => list.filter(n => !napIds.includes(n.napId)));
      toast(t("naps.undone"), "success");
    } catch (e) {
      toast(t(e?.response?.status === 409 ? "naps.undoLate" : "naps.undoFailed"), "error");
      fetchNaps().catch(() => {});
    }
  }

  async function saveWake(fields) {
    const { id, name } = waking;
    setSavingWake(true);
    try {
      await napService.wakeUp({ napId: id, ...fields });
      changes.current++;
      setNaps(list => list.filter(n => n.napId !== id));
      setWakingId(null);
      toast(t("naps.isAwake", { name }), "success");
    } catch (e) {
      const code = e?.response?.data?.code;
      toast(t(REASONS[code] || "naps.wakeFailed"), "error");
      if (code === "ALREADY_AWAKE") { setWakingId(null); fetchNaps().catch(() => {}); }
    } finally { setSavingWake(false); }
  }

  const Layout = isMobile ? PhoneNaps : DesktopNaps;
  return (
    <Layout
      loading={loading} error={error} onRetry={load} canMark={canMark}
      classes={classes} cls={cls} onClass={chooseClass} search={search} onSearch={setSearch}
      awake={awake} emptyAwake={emptyAwake} sleeping={sleeping} emptySleeping={q || (cls !== "All" && naps.length) ? t("naps.noMatch") : t("naps.noneAsleep")}
      picked={picked} onPick={pick} allPicked={allPicked} onPickAll={pickAll}
      away={away} showAway={showAway} onShowAway={() => setShowAway(!showAway)} unmarked={unmarked && children.length > 0 && !loading}
      ago={ago} onAgo={setAgo} starting={starting} onStart={start} undo={undo} onUndo={undoStart}
      waking={waking} onWake={setWakingId} savingWake={savingWake} onSaveWake={saveWake} loadLog={loadLog}
    />
  );
}
