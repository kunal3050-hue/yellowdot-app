/** useStaffDay.js — the message bar with Undo, the page refresh, and checking people in and out from a list. */
import { useCallback, useEffect, useRef, useState } from "react";
import staffAttendanceService from "../../../services/staffAttendanceService";
import { errorText, firstName } from "./overviewFormat";

const UNDO_MS = 10_000;
const REFRESH_MS = 60_000;

/** `load({quiet})` once, then every minute while the page is looked at. */
export function useRefreshing(load) {
  useEffect(() => {
    load();
    const timer = setInterval(() => { if (!document.hidden) load({ quiet: true }); }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [load]);
}

export function useNotice(load) {
  const [notice, setNotice] = useState(null);   // { msg, bad, undo }
  const timer = useRef(null);
  useEffect(() => () => clearTimeout(timer.current), []);

  const show = useCallback((msg, { bad = false, undo = null } = {}) => {
    clearTimeout(timer.current);
    setNotice({ msg, bad, undo });
    timer.current = setTimeout(() => setNotice(null), undo ? UNDO_MS : 4000);
  }, []);
  const undoable = fn => async () => {
    setNotice(null);
    try { await fn(); await load({ quiet: true }); show("Undone."); }
    catch (e) { show(errorText(e, "Could not undo that."), { bad: true }); }
  };
  return { notice, show, undoable };
}

const idOf = r => r.attendance.attendanceId || r.attendance.id;

/** { busyId, run: {checkIn, checkOut, mark}, dayAction } for people as the server lists them (`person.today`). */
export function useStaffDay({ load, show, undoable }) {
  const [busyId, setBusyId] = useState("");
  const act = async (person, call, message, undoCall) => {
    setBusyId(person.staffId);
    try {
      const id = idOf(await call());
      await load({ quiet: true });
      show(message, { undo: undoable(() => undoCall(id)) });
    } catch (e) {
      show(errorText(e), { bad: true });
    } finally { setBusyId(""); }
  };
  /** Back to how the day stood: no entry, or the entry it had. */
  const restore = p => id => (p.today.attendanceId
    ? staffAttendanceService.update(id, { checkIn: p.today.checkIn, checkOut: p.today.checkOut, status: p.today.status })
    : staffAttendanceService.remove(id));
  const run = {
    checkIn:  p => act(p, () => staffAttendanceService.checkIn({ staffId: p.staffId }), `${firstName(p.name)} is checked in.`, restore(p)),
    checkOut: p => act(p, () => staffAttendanceService.checkOut({ staffId: p.staffId }), `${firstName(p.name)} is checked out.`, restore(p)),
    mark:     (p, status, words) => act(p, () => staffAttendanceService.markStatus({ staffId: p.staffId, status }), `${firstName(p.name)} is marked ${words}.`, restore(p)),
  };
  /** The one button for a person's day, or null when there is nothing to do. */
  const dayAction = p => {
    if (p.today?.state === "not_in") return { label: "Check in", does: "checkIn" };
    if (p.today?.state === "in" && p.today.checkIn) return { label: "Check out", does: "checkOut" };
    return null;
  };
  return { busyId, run, dayAction };
}
