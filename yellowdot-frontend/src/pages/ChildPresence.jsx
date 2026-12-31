/**
 * ChildPresence.jsx — Gate Register / Reception & Security Dashboard
 * Route:   /child-presence  (routeKey: "attendance")
 *
 * Owns the data, the filters and every action. What it looks like is in
 * gateRegister/: DesktopRegister.jsx and PhoneRegister.jsx, with the
 * "who is collecting?" dialog below shared by both.
 *
 * This is the school's attendance screen. Checking a child in here marks them
 * Present on the register the parent app reads, and "Mark Absent" records the
 * rest, so there is no separate roll call.
 *
 * Who may collect a child is decided by the server
 * (backend services/pickupReleaseService.js), not here: this screen sends the id
 * of the person or of the parent's approval and shows what comes back.
 */

import { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import { Html5Qrcode } from "html5-qrcode";
import { useAuth } from "../contexts/AuthContext";
import { api } from "../services/authService";
import parentAttendanceService    from "../services/parentAttendanceService";
import pickupAuthorizationService from "../services/pickupAuthorizationService";
import securityService            from "../services/securityService";
import attendanceService         from "../services/attendanceService";
import { schoolToday }           from "../utils/schoolDate";
import capturePhotoFrom          from "../utils/capturePhoto";
import { useIsMobile }           from "../hooks/useIsMobile";
import PhoneRegister             from "./gateRegister/PhoneRegister";
import DesktopRegister           from "./gateRegister/DesktopRegister";
import {
  initials, stuId, stuName, stuCls, stuPhone, stuParent, stuAdmNo,
} from "./gateRegister/helpers";

// ── Constants ─────────────────────────────────────────────────────────────────

// Present first — they're inside and need monitoring
const STATUS_ORDER = { CHECKED_IN: 0, NOT_ARRIVED: 1, CHECKED_OUT: 2 };

const FILTER_TABS = [
  { key: "ALL",              label: "All"             },
  { key: "CHECKED_IN",       label: "Present"         },
  { key: "NOT_ARRIVED",      label: "Not arrived"     },
  { key: "CHECKED_OUT",      label: "Picked up"       },
  { key: "PENDING_APPROVAL", label: "Pickup requests" },
];

const RELATION_OPTS = [
  "Unknown", "Father", "Mother", "Grandmother", "Grandfather",
  "Uncle", "Aunt", "Driver", "Guardian", "Other",
];

// Parents pick up most often; drivers/unknowns least
const RELATION_PRIORITY = {
  Father: 0, Mother: 0, Parent: 0,
  Grandmother: 1, Grandfather: 1, Aunt: 1, Uncle: 1, Guardian: 1,
  Driver: 2, Other: 3, Unknown: 4,
};

const SPRING = "cubic-bezier(0.22,1,0.36,1)";

// ── Helpers ───────────────────────────────────────────────────────────────────

const REFRESH_MS = 20_000;
const reqId = (r) => r.requestId || r.id;

/** What the server said, when it said something; it explains a refused release. */
function errText(e, fallback) {
  return e?.response?.data?.error || fallback;
}

/** Map<studentId, request[]>, newest first as the server sends them. */
function byStudent(requests) {
  const map = new Map();
  for (const r of requests) {
    if (!r.studentId) continue;
    if (!map.has(r.studentId)) map.set(r.studentId, []);
    map.get(r.studentId).push(r);
  }
  return map;
}

// Sort by relation priority; emergency contacts go last
function sortPersons(persons) {
  return [...persons].sort((a, b) => {
    if (a.emergency !== b.emergency) return a.emergency ? 1 : -1;
    const pa = RELATION_PRIORITY[a.relation] ?? 5;
    const pb = RELATION_PRIORITY[b.relation] ?? 5;
    if (pa !== pb) return pa - pb;
    return (a.pickupName || "").localeCompare(b.pickupName || "");
  });
}

// ── Main Component ────────────────────────────────────────────────────────────

export default function ChildPresence() {
  const { user, canDo, can } = useAuth();
  const canMark = canDo("attendance", "mark");
  const navigate  = useNavigate();
  const isMobile  = useIsMobile();
  const mountedRef = useRef(true);

  // ── Core data ──────────────────────────────────────────────────────────────
  const [students,         setStudents]         = useState([]);
  const [records,          setRecords]          = useState([]);   // today's parentAttendance records
  const [register,         setRegister]         = useState([]);   // today's attendance register
  const [approvedRequests, setApprovedRequests] = useState([]);   // pickup requests: approved by parent
  const [pendingRequests,  setPendingRequests]  = useState([]);   // pickup requests: awaiting parent
  const [rejectedRequests, setRejectedRequests] = useState([]);   // today's requests the parent refused
  const [loading,          setLoading]          = useState(true);
  const [dataError,        setDataError]        = useState(null);

  // ── Filters ────────────────────────────────────────────────────────────────
  const [search,       setSearch]       = useState("");
  const [classFilter,  setClassFilter]  = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const searchRef = useRef(null);

  // ── Per-row busy indicator (by studentId) ──────────────────────────────────
  const [busyIds, setBusyIds] = useState({});

  // ── Authorized-persons cache: Map<studentId, Person[]> ────────────────────
  const [authCache, setAuthCache] = useState(new Map());

  // ── Checkout modal state ───────────────────────────────────────────────────
  const [checkoutStu,      setCheckoutStu]      = useState(null);
  const [authPersons,      setAuthPersons]      = useState([]);
  const [authLoading,      setAuthLoading]      = useState(false);
  const [unknownStep,      setUnknownStep]      = useState("select"); // select|camera|preview|sent|approved|rejected
  const [capturedPhoto,    setCapturedPhoto]    = useState("");
  const [unknownName,      setUnknownName]      = useState("");
  const [unknownRelation,  setUnknownRelation]  = useState("Unknown");
  const [sending,          setSending]          = useState(false);
  const [pendingRequestId, setPendingRequestId] = useState(null);
  const [approvedRequest,  setApprovedRequest]  = useState(null); // the answer to pendingRequestId

  const videoRef        = useRef(null);
  const streamRef       = useRef(null);
  const approvalPollRef = useRef(null);

  // ── QR scanner ────────────────────────────────────────────────────────────
  const [scannerOpen, setScannerOpen] = useState(false);
  const [scanResult,  setScanResult]  = useState(null);
  const [scanErr,     setScanErr]     = useState(null);
  const html5QrRef    = useRef(null);
  const processingRef = useRef(false);

  // ── Toast ─────────────────────────────────────────────────────────────────
  const [toast,    setToast]    = useState(null);
  const toastTimer = useRef(null);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      stopCamera();
      stopQr();
    };
  }, []);

  // Keep the cursor in search for rapid morning arrivals. Not on a touch screen,
  // where it would throw the keyboard over the list after every check-in.
  function focusSearch() {
    if (window.matchMedia("(pointer: fine)").matches) searchRef.current?.focus();
  }
  useEffect(() => { focusSearch(); }, []);

  // "/" focuses search from anywhere on the page (skip while typing elsewhere)
  useEffect(() => {
    function onKey(e) {
      if (e.key !== "/") return;
      const tag = document.activeElement?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      e.preventDefault();
      searchRef.current?.focus();
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // ── Load ──────────────────────────────────────────────────────────────────
  // Everything that changes through the day. Reads only, so it is safe to repeat.
  const loadToday = useCallback(async () => {
    const date = schoolToday();
    const [recRes, reqRes, pendRes, rejRes, attRes] = await Promise.all([
      parentAttendanceService.getRecords({ date }),
      securityService.getPickupRequests({ status: "approved" }).catch(() => null),
      securityService.getPickupRequests({ status: "pending"  }).catch(() => null),
      securityService.getPickupRequests({ status: "rejected", date }).catch(() => null),
      // The register: a child marked by any other route still reads correctly here.
      attendanceService.getAttendance({ date }).catch(() => null),
    ]);
    if (!mountedRef.current) return;
    setRecords(Array.isArray(recRes) ? recRes : (recRes.records || recRes.entries || recRes.data || []));
    if (attRes)  setRegister(attRes.entries || []);
    if (reqRes)  setApprovedRequests(reqRes.requests || []);
    if (pendRes) setPendingRequests(pendRes.requests || []);
    if (rejRes)  setRejectedRequests(rejRes.requests || []);
  }, []);

  const loadData = useCallback(async () => {
    setLoading(true);
    setDataError(null);
    try {
      const [stuRes] = await Promise.all([api.get("/students"), loadToday()]);
      if (!mountedRef.current) return;
      const raw = Array.isArray(stuRes.data) ? stuRes.data : [];
      setStudents(raw.filter(s => (s.Status || s.status || "Active") === "Active"));
    } catch {
      if (mountedRef.current) setDataError("Could not load data. Check your connection and retry.");
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [loadToday]);

  useEffect(() => { loadData(); }, [loadData]);

  // A parent's answer, and a child handled at another gate, show up here without
  // anyone pressing Refresh. Skipped while the tab is hidden.
  useEffect(() => {
    const id = setInterval(() => {
      if (!document.hidden) loadToday().catch(() => { /* the next tick retries */ });
    }, REFRESH_MS);
    return () => clearInterval(id);
  }, [loadToday]);

  // ── Background preload of authorized persons (opens pickup modal instantly) ─
  useEffect(() => {
    if (students.length === 0) return;
    let cancelled = false;
    const CONCURRENCY = 4;
    const queue = [...students];
    let active = 0;
    function processNext() {
      while (active < CONCURRENCY && queue.length > 0) {
        const stu = queue.shift();
        const sid = stuId(stu);
        active++;
        pickupAuthorizationService.getPersons({ studentId: sid, status: "Active" })
          .then(res => {
            if (cancelled) return;
            const list = Array.isArray(res) ? res : (res.entries || res.data || []);
            setAuthCache(prev => { const next = new Map(prev); next.set(sid, list); return next; });
          })
          .catch(() => {})
          .finally(() => { if (!cancelled) { active--; processNext(); } });
      }
    }
    processNext();
    return () => { cancelled = true; };
  }, [students]);

  // ── Status derivation ─────────────────────────────────────────────────────
  const statusMap = useMemo(() => {
    const map = new Map();
    for (const r of records) {
      const sid = r.studentId;
      if (!map.has(sid)) map.set(sid, []);
      map.get(sid).push(r);
    }
    return map;
  }, [records]);

  const approvedMap = useMemo(() => byStudent(approvedRequests), [approvedRequests]);
  const pendingMap  = useMemo(() => byStudent(pendingRequests),  [pendingRequests]);
  const rejectedMap = useMemo(() => byStudent(rejectedRequests), [rejectedRequests]);

  /** Register rows by student, so a mark made anywhere else counts here. */
  const registerMap = useMemo(() => {
    const map = new Map();
    for (const e of register) { if (e.studentId) map.set(e.studentId, e); }
    return map;
  }, [register]);

  function getStatusDetail(sid) {
    const recs = statusMap.get(sid) || [];
    if (!recs.length) {
      // No gate event, but the register may still know.
      const reg = registerMap.get(sid);
      if (reg?.checkOut) return { status: "CHECKED_OUT", time: reg.checkOutAt || null, collector: null };
      if (reg?.status === "Present" || reg?.status === "Late" || reg?.checkIn) {
        return { status: "CHECKED_IN", time: reg.checkInAt || null, collector: null };
      }
      return { status: "NOT_ARRIVED", time: null, collector: null, absent: reg?.status === "Absent" };
    }
    const latest = recs.reduce((a, b) =>
      new Date(a.timestamp || a.createdAt || 0) >= new Date(b.timestamp || b.createdAt || 0) ? a : b
    );
    const time = latest.timestamp || latest.createdAt || null;
    if (latest.action === "Check_In") return { status: "CHECKED_IN",  time, collector: null };
    return { status: "CHECKED_OUT", time, collector: latest.parentName || null };
  }

  function getStatus(sid) { return getStatusDetail(sid).status; }

  /** An open pickup request only matters while the child is still here. */
  function hasOpenRequest(sid) {
    return (approvedMap.has(sid) || pendingMap.has(sid)) && getStatus(sid) === "CHECKED_IN";
  }

  // ── Counts ────────────────────────────────────────────────────────────────
  const counts = useMemo(() => {
    let notArrived = 0, present = 0, pickedUp = 0, pendingApproval = 0;
    for (const s of students) {
      const sid = stuId(s);
      const st  = getStatus(sid);
      if      (st === "NOT_ARRIVED") notArrived++;
      else if (st === "CHECKED_IN")  present++;
      else                           pickedUp++;
      if (hasOpenRequest(sid)) pendingApproval++;
    }
    return { notArrived, present, pickedUp, pendingApproval, total: students.length };
  }, [students, statusMap, registerMap, approvedMap, pendingMap]); // eslint-disable-line react-hooks/exhaustive-deps

  const countFor = (key) => ({
    ALL: counts.total, CHECKED_IN: counts.present, NOT_ARRIVED: counts.notArrived,
    CHECKED_OUT: counts.pickedUp, PENDING_APPROVAL: counts.pendingApproval,
  })[key] ?? null;

  // ── Classes ───────────────────────────────────────────────────────────────
  const classes = useMemo(() => {
    const set = new Set(students.map(s => stuCls(s)).filter(c => c !== "—"));
    return Array.from(set).sort();
  }, [students]);

  // ── Activity feed (derived from today's records, newest first) ────────────
  const activityFeed = useMemo(() => {
    return [...records]
      .sort((a, b) => new Date(b.timestamp || b.createdAt || 0) - new Date(a.timestamp || a.createdAt || 0))
      .slice(0, 20)
      .map(r => ({
        time:   r.timestamp || r.createdAt || "",
        name:   r.studentName || "Unknown",
        action: r.action === "Check_In"
          ? "checked in"
          : `checked out${r.parentName && r.parentName !== "Staff" ? ` · ${r.parentName}` : ""}`,
        isIn:   r.action === "Check_In",
      }));
  }, [records]);

  // ── Filtered + sorted list ─────────────────────────────────────────────────
  const filtered = useMemo(() => {
    const q = search.toLowerCase().trim();
    const result = students.filter(s => {
      const sid = stuId(s);
      // Status tab filter
      if (statusFilter === "CHECKED_IN"      && getStatus(sid) !== "CHECKED_IN")  return false;
      if (statusFilter === "NOT_ARRIVED"      && getStatus(sid) !== "NOT_ARRIVED") return false;
      if (statusFilter === "CHECKED_OUT"      && getStatus(sid) !== "CHECKED_OUT") return false;
      if (statusFilter === "PENDING_APPROVAL" && !hasOpenRequest(sid)) return false;
      // Class filter
      if (classFilter && stuCls(s) !== classFilter) return false;
      // Search: name, class, ID, parent name, phone, admission number
      if (!q) return true;
      return (
        stuName(s).toLowerCase().includes(q)  ||
        stuCls(s).toLowerCase().includes(q)   ||
        stuId(s).toLowerCase().includes(q)    ||
        stuParent(s).toLowerCase().includes(q)||
        stuPhone(s).toLowerCase().includes(q) ||
        stuAdmNo(s).toLowerCase().includes(q)
      );
    });
    return result.sort((a, b) => {
      const oa = STATUS_ORDER[getStatus(stuId(a))] ?? 99;
      const ob = STATUS_ORDER[getStatus(stuId(b))] ?? 99;
      if (oa !== ob) return oa - ob;
      return stuName(a).localeCompare(stuName(b));
    });
  }, [students, search, classFilter, statusFilter, statusMap, registerMap, approvedMap, pendingMap]); // eslint-disable-line react-hooks/exhaustive-deps

  // ── Toast ─────────────────────────────────────────────────────────────────
  function showToast(msg, type = "success", onUndo = null) {
    clearTimeout(toastTimer.current);
    setToast({ msg, type, onUndo });
    toastTimer.current = setTimeout(() => setToast(null), onUndo ? 7000 : 3500);
  }

  // ── Optimistic record push ─────────────────────────────────────────────────
  function pushRecord(sid, sname, action, extra = {}) {
    setRecords(prev => [...prev, {
      studentId: sid, studentName: sname, action,
      timestamp: new Date().toISOString(), ...extra,
    }]);
  }

  // ── Check In ──────────────────────────────────────────────────────────────
  async function handleCheckIn(stu) {
    const sid  = stuId(stu);
    const name = stuName(stu);
    setBusyIds(b => ({ ...b, [sid]: true }));
    try {
      const { entry } = await parentAttendanceService.create({
        studentId: sid, studentName: name,
        parentName: user?.displayName || user?.name || "Staff",
        relation: "Staff", action: "Check_In",
        gate: "", selfieImage: "staff-checkin", faceDetected: true, gps: "unavailable",
      });
      if (!mountedRef.current) return;
      pushRecord(sid, name, "Check_In", { entryId: entry?.entryId });
      showToast(`${name} checked in`, "success", entry?.entryId ? () => handleUndoCheckIn(stu, entry.entryId) : null);
    } catch (e) {
      showToast(errText(e, "Check-in failed. Try again."), "error");
    } finally {
      if (mountedRef.current) {
        setBusyIds(b => ({ ...b, [sid]: false }));
        setTimeout(focusSearch, 50);
      }
    }
  }

  async function handleUndoCheckIn(stu, entryId) {
    const sid  = stuId(stu);
    const name = stuName(stu);
    clearTimeout(toastTimer.current);
    setToast(null);
    setBusyIds(b => ({ ...b, [sid]: true }));
    try {
      await parentAttendanceService.undoCheckIn(entryId);
      if (!mountedRef.current) return;
      setRecords(prev => prev.filter(r => r.entryId !== entryId));
      // The register may hold an earlier mark again, such as an absence.
      await loadToday().catch(() => { /* the next refresh retries */ });
      showToast(`${name}'s check-in was undone`);
    } catch (e) {
      showToast(errText(e, "Could not undo. Try again."), "error");
    } finally {
      if (mountedRef.current) setBusyIds(b => ({ ...b, [sid]: false }));
    }
  }

  // ── Mark absent — the half of attendance the gate cannot see ───────────────
  async function handleMarkAbsent(stu) {
    const sid  = stuId(stu);
    const name = stuName(stu);
    setBusyIds(b => ({ ...b, [sid]: true }));
    try {
      const res = await attendanceService.markAttendance({
        studentId: sid, studentName: name, class: stuCls(stu) === "—" ? "" : stuCls(stu),
        status: "Absent", date: schoolToday(), attendanceMethod: "Gate",
      });
      if (!mountedRef.current) return;
      setRegister(prev => [...prev.filter(e => e.studentId !== sid), res.entry]);
      showToast(`${name} — marked absent`);
    } catch (e) {
      showToast(errText(e, "Could not mark absent. Try again."), "error");
    } finally {
      if (mountedRef.current) setBusyIds(b => ({ ...b, [sid]: false }));
    }
  }

  // ── Open checkout modal ────────────────────────────────────────────────────
  async function openCheckout(stu) {
    setCheckoutStu(stu);
    setUnknownStep("select");
    setCapturedPhoto(""); setUnknownName(""); setUnknownRelation("Unknown");
    const sid    = stuId(stu);
    const cached = authCache.get(sid);
    if (cached !== undefined) {
      setAuthPersons(sortPersons(cached));
      setAuthLoading(false);
    } else {
      setAuthPersons([]); setAuthLoading(true);
      try {
        const res = await pickupAuthorizationService.getPersons({ studentId: sid, status: "Active" });
        if (!mountedRef.current) return;
        const list = Array.isArray(res) ? res : (res.entries || res.data || []);
        setAuthPersons(sortPersons(list));
      } catch {
        if (mountedRef.current) setAuthPersons([]);
      } finally {
        if (mountedRef.current) setAuthLoading(false);
      }
    }
  }

  function closeCheckout() {
    setCheckoutStu(null); setUnknownStep("select");
    setCapturedPhoto(""); setPendingRequestId(null); setApprovedRequest(null); stopCamera();
  }

  // ── Release — one path for everyone who may collect ────────────────────────
  // `who` is { person } from the pickup list or { request } the parent approved.
  // The server checks it, spends the approval and writes Pickup History.
  async function releaseChild(stu, who) {
    const sid       = stuId(stu);
    const name      = stuName(stu);
    const collector = who.person ? who.person.pickupName : who.request.personName;
    setSending(true);
    setBusyIds(b => ({ ...b, [sid]: true }));
    try {
      await parentAttendanceService.create({
        studentId: sid, studentName: name, action: "Check_Out",
        pickupPersonId:  who.person  ? (who.person.entryId || who.person.id) : undefined,
        pickupRequestId: who.request ? reqId(who.request) : undefined,
        parentName: collector,
        relation: who.person ? who.person.relation : who.request.relation,
        gate: "", gps: "unavailable",
      });
      if (!mountedRef.current) return;
      if (who.request) {
        setApprovedRequests(prev => prev.filter(r => reqId(r) !== reqId(who.request)));
      }
      closeCheckout();
      pushRecord(sid, name, "Check_Out", { parentName: collector });
      showToast(`${name} — picked up by ${collector}`);
    } catch (e) {
      if (!mountedRef.current) return;
      showToast(errText(e, "Checkout failed. Try again."), "error");
      // A refusal means this screen is out of date, e.g. the approval was used
      // at another gate. Show the truth rather than the same button again.
      loadToday().catch(() => {});
    } finally {
      if (mountedRef.current) {
        setSending(false);
        setBusyIds(b => ({ ...b, [sid]: false }));
      }
    }
  }

  // ── Unknown person — camera ────────────────────────────────────────────────
  async function startCamera() {
    setUnknownStep("camera");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: "environment", width: 480, height: 360 },
      });
      streamRef.current = stream;
      if (videoRef.current) videoRef.current.srcObject = stream;
    } catch {
      showToast("Camera access denied.", "error");
      setUnknownStep("select");
    }
  }

  const videoRefCb = useCallback((el) => {
    videoRef.current = el;
    if (el && streamRef.current) el.srcObject = streamRef.current;
  }, []);

  function capturePhoto() {
    if (!videoRef.current) return;
    setCapturedPhoto(capturePhotoFrom(videoRef.current));
    stopCamera(); setUnknownStep("preview");
  }

  function stopCamera() {
    streamRef.current?.getTracks().forEach(t => t.stop());
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }

  // ── Unknown person — send pickup request ──────────────────────────────────
  async function sendPickupRequest() {
    if (!checkoutStu) return;
    const sid  = stuId(checkoutStu);
    const name = stuName(checkoutStu);
    setSending(true);
    try {
      const res = await securityService.createPickupRequest({
        studentId: sid, studentName: name,
        personName: unknownName || "Unknown",
        personPhoto: capturedPhoto, relation: unknownRelation,
        staffName: user?.displayName || user?.name || "Staff", gate: "",
      });
      if (!mountedRef.current) return;
      setPendingRequestId(res?.request?.requestId || res?.requestId || null);
      setUnknownStep("sent");
      loadToday().catch(() => {});
    } catch (e) {
      showToast(errText(e, "Could not send request. Try again."), "error");
    } finally {
      if (mountedRef.current) setSending(false);
    }
  }

  // ── Poll for parent approval while step === "sent" ─────────────────────────
  useEffect(() => {
    if (unknownStep !== "sent" || !pendingRequestId || !checkoutStu) return;
    const sid = stuId(checkoutStu);
    async function poll() {
      try {
        const res = await securityService.getPickupRequests({ studentId: sid });
        if (!mountedRef.current) return;
        const req = (res.requests || []).find(r => (r.requestId || r.id) === pendingRequestId);
        if (!req) return;
        if (req.status === "approved") { setApprovedRequest(req); setUnknownStep("approved"); }
        if (req.status === "rejected") setUnknownStep("rejected");
      } catch { /* keep polling */ }
    }
    const id = setInterval(poll, 4000);
    approvalPollRef.current = id;
    return () => clearInterval(id);
  }, [unknownStep, pendingRequestId, checkoutStu]);

  // ── QR Scanner ────────────────────────────────────────────────────────────
  // A badge checks a child in. For a child already here it only says who is
  // leaving, so it opens the "who is collecting?" list.
  async function handleQrText(text) {
    if (processingRef.current) return;
    processingRef.current = true;
    try {
      const res = await attendanceService.processQRScan(text);
      const { action, message, student } = res || {};
      if (!mountedRef.current) return;
      if (action === "choose_collector") {
        const stu = students.find(s => stuId(s) === student.studentId);
        if (stu) {
          await stopQr();
          setScannerOpen(false); setScanResult(null);
          openCheckout(stu);
          return;
        }
      }
      setScanResult({ action, message });
      if (action === "checkin") pushRecord(student.studentId, student.studentName, "Check_In");
    } catch (e) {
      if (mountedRef.current) setScanResult({ action: "error", message: errText(e, "Could not read that badge. Try again.") });
    } finally {
      setTimeout(() => { processingRef.current = false; }, 2000);
    }
  }

  // The camera keeps the first callback it is given, so hand it a ref that
  // always points at the current one.
  const qrHandlerRef = useRef(null);
  useEffect(() => { qrHandlerRef.current = handleQrText; });

  async function startQr() {
    setScanErr(null);
    try {
      const qr = new Html5Qrcode("cp-qr-viewport");
      html5QrRef.current = qr;
      await qr.start(
        { facingMode: "environment" },
        { fps: 10, qrbox: { width: 250, height: 250 } },
        text => qrHandlerRef.current?.(text), () => {}
      );
    } catch (e) {
      const m = String(e?.message || e || "");   // the library often rejects with a plain string
      setScanErr(/permission/i.test(m) || m.includes("NotAllowed")
        ? "Camera permission denied. Allow camera access and try again."
        : "The camera could not start. Close the scanner and try again.");
    }
  }

  async function stopQr() {
    if (html5QrRef.current) {
      try { await html5QrRef.current.stop(); } catch {}
      try { html5QrRef.current.clear(); }     catch {}
      html5QrRef.current = null;
    }
  }

  async function toggleScanner() {
    if (scannerOpen) {
      await stopQr(); setScannerOpen(false); setScanResult(null);
    } else {
      setScannerOpen(true); setScanResult(null); setTimeout(startQr, 120);
    }
  }

  // ── ⋮ menu actions ────────────────────────────────────────────────────────
  function handleMoreAction(stu, action) {
    const sid = stuId(stu);
    if      (action === "view")     navigate(`/student-profile/${sid}`);
    else if (action === "attHist")  navigate(`/student-profile/${sid}?tab=attendance`);
    else if (action === "absent")   handleMarkAbsent(stu);
    else if (action === "pickHist") navigate(`/pickup-history?studentId=${sid}`);
  }

  // ── Render ────────────────────────────────────────────────────────────────

  // Both layouts show the same register.
  const view = {
    loading, error: dataError, onRetry: loadData,
    total: students.length, arrived: counts.present + counts.pickedUp,
    rows: filtered.map(stu => {
      const sid = stuId(stu);
      return {
        stu, detail: getStatusDetail(sid), busy: !!busyIds[sid],
        approved: approvedMap.get(sid)?.[0], pending: pendingMap.get(sid)?.[0], rejected: rejectedMap.get(sid)?.[0],
      };
    }),
    filters: FILTER_TABS.map(t => ({ ...t, count: countFor(t.key) })),
    statusFilter, onStatusFilter: setStatusFilter,
    classes, classFilter, onClassFilter: setClassFilter,
    search, onSearch: setSearch,
    canMark, onCheckIn: handleCheckIn, onPickUp: openCheckout, onAction: handleMoreAction,
    activity: activityFeed,
    scanner: { open: scannerOpen, result: scanResult, error: scanErr, onToggle: toggleScanner },
  };

  return (
    <>
      <style>{`
        @keyframes cp-in  { from { opacity:0; transform:translateY(6px); }   to { opacity:1; transform:translateY(0); } }
        @keyframes cp-spn { to   { transform:rotate(360deg); } }
        @keyframes cp-fade { from { opacity:0; } to { opacity:1; } }

        .cp-btn       { transition:filter 0.15s ease, transform 0.15s ease, box-shadow 0.15s ease; }
        .cp-btn:hover:not(:disabled) { filter:brightness(0.94); box-shadow:0 3px 10px rgba(17,24,39,0.12); }
        .cp-btn:active:not(:disabled) { transform:translateY(1px); }
        .cp-btn:disabled { cursor:not-allowed; }

        .cp-closebtn  { transition:background 0.15s ease, color 0.15s ease; }
        .cp-closebtn:hover { background:var(--yd-border) !important; color:var(--yd-charcoal) !important; }

        .cp-btn:focus-visible, .cp-closebtn:focus-visible { outline:2px solid var(--yd-yellow); outline-offset:2px; }

        /* On a phone "who is collecting?" slides up from the bottom edge. */
        @media (max-width:768px) {
          .cp-overlay { align-items:flex-end !important; padding:0 !important; }
          .cp-modal   { max-width:none !important; border-radius:24px 24px 0 0 !important; padding-bottom:calc(24px + env(safe-area-inset-bottom, 0px)) !important; }
          .cp-modal .cp-closebtn { width:44px !important; height:44px !important; top:12px !important; right:12px !important; }
          .cp-modal h2 { padding-right:48px; }
        }

      `}</style>

      {isMobile
        ? <PhoneRegister {...view} here={counts.present} />
        : <DesktopRegister {...view} searchRef={searchRef} onVisitor={can("visitors") ? () => navigate("/visitors?new=1") : null} />}

      {/* ── Checkout modal ───────────────────────────────────────────────── */}
      {checkoutStu && (
        <CheckoutModal
          student={checkoutStu}
          persons={authPersons}
          approvedRequests={approvedMap.get(stuId(checkoutStu)) || []}
          authLoading={authLoading}
          step={unknownStep}
          capturedPhoto={capturedPhoto}
          unknownName={unknownName}
          unknownRelation={unknownRelation}
          sending={sending}
          videoRefCb={videoRefCb}
          onSelectPerson={person => releaseChild(checkoutStu, { person })}
          onSelectRequest={request => releaseChild(checkoutStu, { request })}
          onStartCamera={startCamera}
          onCapture={capturePhoto}
          onRetake={() => { setCapturedPhoto(""); startCamera(); }}
          onUnknownName={setUnknownName}
          onUnknownRelation={setUnknownRelation}
          onSend={sendPickupRequest}
          onRelease={() => releaseChild(checkoutStu, { request: approvedRequest })}
          capturedPhotoUrl={capturedPhoto}
          onClose={closeCheckout}
        />
      )}

      {/* ── Toast ────────────────────────────────────────────────────────── */}
      {toast && (
        <div style={{
          ...S.toast,
          ...(toast.onUndo && S.toastUndo),
          background: toast.onUndo ? "var(--yd-charcoal)"
                    : toast.type === "error" ? "var(--yd-danger)"
                    : toast.type === "warn"  ? "#F59E0B" : "var(--yd-success)",
        }}>
          {toast.msg}
          {toast.onUndo && <button style={S.toastBtn} onClick={toast.onUndo}>Undo</button>}
        </div>
      )}
    </>
  );
}

// ── CheckoutModal ─────────────────────────────────────────────────
function CheckoutModal({
  student, persons, approvedRequests, authLoading, step, capturedPhoto, capturedPhotoUrl,
  unknownName, unknownRelation, sending, videoRefCb,
  onSelectPerson, onSelectRequest, onStartCamera, onCapture, onRetake,
  onUnknownName, onUnknownRelation, onSend, onRelease, onClose,
}) {
  const name  = stuName(student);
  const photo = capturedPhotoUrl || capturedPhoto;
  return (
    <div className="cp-overlay" style={S.overlay} onClick={step === "select" ? onClose : undefined}>
      <div className="cp-modal" role="dialog" aria-modal="true" aria-label={`Pickup for ${name}`} style={S.modal} onClick={e => e.stopPropagation()}>

        {!["sent", "approved", "rejected"].includes(step) && (
          <button className="cp-closebtn" style={S.closeBtn} onClick={onClose} aria-label="Close">✕</button>
        )}

        {/* ── select ── */}
        {step === "select" && (
          <>
            <h2 style={S.mTitle}>Who is collecting {name}?</h2>
            {authLoading ? (
              <div style={S.centered}><Spin /></div>
            ) : (
              <div style={S.pList}>
                {approvedRequests.map(r => (
                  <button
                    key={reqId(r)}
                    style={{ ...S.pRow, background: "var(--yd-success-soft)", borderColor: "var(--yd-success)" }}
                    onClick={() => onSelectRequest(r)}
                    disabled={sending}
                  >
                    {r.personPhoto
                      ? <img src={r.personPhoto} alt="" style={S.pPhoto} />
                      : <div style={S.pFallback}>{initials(r.personName)}</div>
                    }
                    <div style={S.pInfo}>
                      <span style={S.pName}>{r.personName || "Unknown"}</span>
                      <span style={S.pRel}>Parent approved today · match the photo</span>
                    </div>
                    <span style={S.chev}>›</span>
                  </button>
                ))}
                {persons.length === 0 && approvedRequests.length === 0 && (
                  <p style={{ ...S.muted, textAlign: "center", padding: "12px 0" }}>
                    No authorized persons on file.
                  </p>
                )}
                {persons.map(p => (
                  <button key={p.entryId || p.id} style={S.pRow} onClick={() => onSelectPerson(p)} disabled={sending}>
                    {p.photoUrl
                      ? <img src={p.photoUrl} alt="" style={S.pPhoto} />
                      : <div style={S.pFallback}>{initials(p.pickupName)}</div>
                    }
                    <div style={S.pInfo}>
                      <span style={S.pName}>{p.pickupName}</span>
                      <span style={S.pRel}>{p.relation}</span>
                    </div>
                    {p.emergency && <span style={S.emerTag}>Emergency</span>}
                    <span style={S.chev}>›</span>
                  </button>
                ))}
                <button style={{ ...S.pRow, background: "var(--yd-warning-soft)", borderColor: "var(--yd-warning-soft)" }} onClick={onStartCamera}>
                  <div style={{ ...S.pFallback, background: "var(--yd-warning-soft)", color: "#C2410C", fontSize: 20 }}>?</div>
                  <div style={S.pInfo}>
                    <span style={S.pName}>Unknown Person</span>
                    <span style={S.pRel}>Photograph &amp; send to parent for approval</span>
                  </div>
                  <span style={S.chev}>›</span>
                </button>
              </div>
            )}
          </>
        )}

        {/* ── camera ── */}
        {step === "camera" && (
          <>
            <h2 style={S.mTitle}>Photograph the person</h2>
            <p style={S.mSub}>Point the rear camera at the person&rsquo;s face</p>
            <div style={S.videoBox}>
              <video ref={videoRefCb} autoPlay playsInline muted style={S.video} />
            </div>
            <div style={{ display: "flex", gap: 10, marginTop: 4 }}>
              <button className="cp-btn" style={{ ...S.btn, ...S.btnGhost, flex: 1 }} onClick={onClose}>Cancel</button>
              <button className="cp-btn" style={{ ...S.btn, ...S.btnDark,  flex: 2 }} onClick={onCapture}>
                Capture Photo
              </button>
            </div>
          </>
        )}

        {/* ── preview ── */}
        {step === "preview" && (
          <>
            <h2 style={S.mTitle}>Confirm &amp; send</h2>
            <img src={capturedPhoto} alt="captured" style={S.capImg} />
            <label style={S.label}>Name (optional)</label>
            <input
              style={S.inp}
              value={unknownName}
              onChange={e => onUnknownName(e.target.value)}
              placeholder="Person's name"
            />
            <label style={S.label}>Relation</label>
            <select style={S.inp} value={unknownRelation} onChange={e => onUnknownRelation(e.target.value)}>
              {RELATION_OPTS.map(r => <option key={r}>{r}</option>)}
            </select>
            <div style={{ display: "flex", gap: 10 }}>
              <button className="cp-btn" style={{ ...S.btn, ...S.btnGhost, flex: 1 }} onClick={onRetake}>Retake</button>
              <button
                className="cp-btn"
                style={{ ...S.btn, ...S.btnDark, flex: 2, opacity: sending ? 0.6 : 1 }}
                onClick={onSend}
                disabled={sending}
              >
                {sending ? "Sending…" : "Send to Parent for Approval"}
              </button>
            </div>
          </>
        )}

        {/* ── sent ── */}
        {step === "sent" && (
          <div style={{ textAlign: "center", padding: "8px 0" }}>
            <div style={{ fontSize: 52, marginBottom: 10 }}>📲</div>
            <h2 style={S.mTitle}>Request Sent</h2>
            <p style={{ ...S.mSub, maxWidth: 320, margin: "8px auto 0" }}>
              The parent has been notified. Ask the person to wait.
            </p>
            <div style={{ display: "flex", alignItems: "center", justifyContent: "center", gap: 8, margin: "16px 0 4px", color: "var(--yd-text-soft)", fontSize: 13 }}>
              <Spin size={16} />
              <span>Waiting for parent response…</span>
            </div>
            <button className="cp-btn" style={{ ...S.btn, ...S.btnGhost, width: "100%", marginTop: 12 }} onClick={onClose}>
              Close (check back later)
            </button>
          </div>
        )}

        {/* ── approved ── */}
        {step === "approved" && (
          <div style={{ textAlign: "center", padding: "8px 0" }}>
            <div style={{ fontSize: 52, marginBottom: 10 }}>✅</div>
            <h2 style={{ ...S.mTitle, color: "var(--yd-success)" }}>Parent Approved</h2>
            <p style={{ ...S.mSub, maxWidth: 300, margin: "8px auto 16px" }}>
              The parent has approved this pickup. You may release {name}.
            </p>
            {photo && (
              <img src={photo} alt="Approved person" style={{ ...S.capImg, border: "2px solid #10B981" }} />
            )}
            <button
              className="cp-btn"
              style={{ ...S.btn, ...S.btnDark, width: "100%", marginTop: 16, background: "var(--yd-success)", boxShadow: "0 4px 14px rgba(16,185,129,0.35)", opacity: sending ? 0.6 : 1 }}
              onClick={onRelease}
              disabled={sending}
            >
              {sending ? "Releasing…" : "✓ Release Child"}
            </button>
          </div>
        )}

        {/* ── rejected ── */}
        {step === "rejected" && (
          <div style={{ textAlign: "center", padding: "8px 0" }}>
            <div style={{ fontSize: 52, marginBottom: 10 }}>🚫</div>
            <h2 style={{ ...S.mTitle, color: "var(--yd-danger)" }}>Parent Rejected</h2>
            <p style={{ ...S.mSub, maxWidth: 300, margin: "8px auto 16px" }}>
              The parent has rejected this pickup request. Do not release {name}.
            </p>
            {photo && (
              <img src={photo} alt="Rejected person" style={{ ...S.capImg, border: "2px solid #EF4444", opacity: 0.7 }} />
            )}
            <button className="cp-btn" style={{ ...S.btn, ...S.btnDark, width: "100%", marginTop: 16 }} onClick={onClose}>
              Dismiss
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

// ── Spinner ─────────────────────────────────────────────────────────────────────
function Spin({ size = 24 }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none"
      style={{ animation: "cp-spn 0.8s linear infinite", flexShrink: 0 }}>
      <circle cx="16" cy="16" r="12" stroke="var(--yd-border)" strokeWidth="3"/>
      <path d="M16 4a12 12 0 0 1 12 12" stroke="var(--yd-yellow)" strokeWidth="3" strokeLinecap="round"/>
    </svg>
  );
}

// ── Styles ────────────────────────────────────────────────────────────────────
const S = {
  // Buttons
  btn:        { display: "inline-flex", alignItems: "center", justifyContent: "center", padding: "9px 16px", borderRadius: 10, fontSize: 13, fontWeight: 700, cursor: "pointer", border: "none", userSelect: "none" },
  btnGhost:   { background: "var(--yd-soft)", color: "var(--yd-text)", border: "1.5px solid var(--yd-border)" },
  btnDark:    { background: "var(--yd-charcoal)", color: "var(--yd-surface)" },

  // Checkout modal
  overlay: { position: "fixed", inset: 0, background: "rgba(0,0,0,0.55)", display: "flex", alignItems: "center", justifyContent: "center", zIndex: 1000, padding: 20 },
  modal:   { background: "var(--yd-surface)", borderRadius: 20, padding: "28px 24px", width: "100%", maxWidth: 460, display: "flex", flexDirection: "column", gap: 14, maxHeight: "88vh", overflowY: "auto", position: "relative", animation: `cp-in 0.25s ${SPRING} both` },
  closeBtn:{ position: "absolute", top: 16, right: 16, background: "var(--yd-soft)", border: "none", borderRadius: "50%", width: 28, height: 28, cursor: "pointer", fontSize: 14, color: "var(--yd-text-soft)", display: "flex", alignItems: "center", justifyContent: "center" },
  mTitle:  { fontSize: 18, fontWeight: 800, color: "var(--yd-charcoal)", margin: 0 },
  mSub:    { fontSize: 13, color: "var(--yd-text-soft)", margin: 0, lineHeight: 1.55 },
  pList:   { display: "flex", flexDirection: "column", gap: 8 },
  pRow:    { display: "flex", alignItems: "center", gap: 12, padding: "12px 14px", background: "#F9FAFB", border: "1.5px solid var(--yd-border)", borderRadius: 12, cursor: "pointer", width: "100%", textAlign: "left" },
  pPhoto:  { width: 80, height: 80, borderRadius: 10, objectFit: "cover", flexShrink: 0 },
  pFallback:{ width: 80, height: 80, borderRadius: 10, background: "var(--yd-yellow-pale)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 24, fontWeight: 800, color: "var(--yd-warning)", flexShrink: 0 },
  pInfo:   { flex: 1, display: "flex", flexDirection: "column", gap: 2 },
  pName:   { fontSize: 14, fontWeight: 700, color: "var(--yd-charcoal)" },
  pRel:    { fontSize: 12, color: "var(--yd-text-muted)" },
  emerTag: { fontSize: 10, fontWeight: 700, padding: "2px 8px", borderRadius: 20, background: "var(--yd-warning-soft)", color: "var(--yd-warning)" },
  chev:    { fontSize: 22, color: "var(--yd-text-muted)", flexShrink: 0, lineHeight: 1 },
  videoBox:{ width: "100%", background: "#000", borderRadius: 12, overflow: "hidden", minHeight: 220 },
  video:   { width: "100%", display: "block" },
  capImg:  { width: "100%", borderRadius: 12, display: "block", maxHeight: 240, objectFit: "cover" },
  label:   { fontSize: 12, fontWeight: 700, color: "var(--yd-text)" },
  inp:     { width: "100%", padding: "10px 12px", border: "1.5px solid var(--yd-border)", borderRadius: 10, fontSize: 14, color: "var(--yd-charcoal)", outline: "none", background: "var(--yd-bg-sunken)", boxSizing: "border-box" },

  // States
  centered: { display: "flex", flexDirection: "column", alignItems: "center", gap: 12, padding: "48px 0" },
  muted:    { fontSize: 13, color: "var(--yd-text-muted)", margin: 0, textAlign: "center" },

  // Toast
  toastUndo: { display: "flex", alignItems: "center", gap: 14, padding: "0 6px 0 18px", borderRadius: 14, textAlign: "left" },
  toastBtn:  { flexShrink: 0, height: 48, padding: "0 14px", border: "none", background: "none", color: "var(--yd-yellow)", font: "inherit", fontWeight: 700, cursor: "pointer" },
  toast: { position: "fixed", bottom: "calc(36px + var(--yd-dock-space, 0px))", left: "50%", transform: "translateX(-50%)", padding: "10px 22px", borderRadius: 30, color: "var(--yd-surface)", fontSize: 14, fontWeight: 600, zIndex: 2000, boxShadow: "0 4px 20px rgba(0,0,0,0.15)", width: "max-content", maxWidth: "calc(100vw - 32px)", boxSizing: "border-box", textAlign: "center", animation: "cp-fade 0.2s ease both" },
};
