/**
 * Medication.jsx — Medication Log (staff)
 * ─────────────────────────────────────────────────────────────────────
 * Parents ask for a medicine in the parent app; this is where staff see each
 * dose as it falls due and record it as given or not given. One dose can be
 * recorded only once (the server refuses a second record). A record can be
 * taken back for a few seconds, and the parent is told only after that. Later
 * the same day it can still be withdrawn, with a reason, by whoever made it or
 * by the admin tier; the dose then shows what was withdrawn, so a withdrawn
 * "given" is never given again unknowingly.
 *
 * This page owns the data and actions. medication/DesktopMedication.jsx and,
 * on a phone, staffMobile/screens/PhoneMedication.jsx only draw them.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { Button, Input, Modal, useToast } from "../components/ui";
import { useAuth } from "../contexts/AuthContext";
import { useIsMobile } from "../hooks/useIsMobile";
import { useNow } from "../hooks/useNow";
import medicationService, { doseState, schoolNowHHMM } from "../services/medicationService";
import napService from "../services/napService";
import { classesOf } from "../staffMobile/components/PhoneUI";
import PhoneMedication from "../staffMobile/screens/PhoneMedication";
import { schoolToday } from "../utils/schoolDate";
import DesktopMedication from "./medication/DesktopMedication";
import { Outcome } from "./medication/MedicationParts";
import { doseClock, isCurrent, nextDose, nextText, standing } from "./medication/medTime";

const REFRESH_MS = 60_000;
const UNDO_MS = 10_000;   // the server allows a little longer (medicationService.undoWindow)

export default function Medication() {
  const isMobile = useIsMobile();
  const { canDo } = useAuth();
  const { show: toast } = useToast();
  const { t, i18n } = useTranslation("staff");
  const canRecord = canDo("medication", "mark");
  const canStop   = canDo("medication", "edit");
  const clock = useNow(15_000);
  const today = schoolToday(new Date(clock));
  const now   = schoolNowHHMM(new Date(clock));

  const [chosen, setChosen]     = useState(null);   // an earlier day; null is today, also after midnight
  const date = chosen || today;
  const [data, setData]         = useState(null);   // { date, rows, requests, allergies }
  const [failed, setFailed]     = useState("");     // the day that could not be loaded
  const [photos, setPhotos]     = useState({});

  const [cls, setCls]           = useState("All");
  const [search, setSearch]     = useState("");
  const [showOld, setShowOld]   = useState(false);
  const [givingId, setGivingId] = useState(null);
  const [viewingId, setViewingId] = useState(null);
  const [busy, setBusy]         = useState(false);
  const [undo, setUndo]         = useState(null);   // { doseId, name, status }
  const [photo, setPhoto]       = useState(null);   // { request, src: null while loading }
  const [stopping, setStopping] = useState(null);
  const [stopReason, setStopReason] = useState("");
  const [withdrawing, setWithdrawing] = useState(null);
  const [withdrawReason, setWithdrawReason] = useState("");

  // `asked` drops an answer for a day no longer shown. `changes` counts records
  // made here: a list asked for before one is out of date, so ask again.
  const asked = useRef(0);
  const changes = useRef(0);
  const load = useCallback(async () => {
    const ask = ++asked.current;
    try {
      let before, day, all;
      do {
        before = changes.current;
        [day, all] = await Promise.all([medicationService.getDay(date), medicationService.getRequests()]);
      } while (changes.current !== before && ask === asked.current);
      if (ask !== asked.current) return;
      setData({ date, rows: day.rows, requests: all.requests, allergies: { ...all.allergies, ...day.allergies } });
      setFailed("");
    } catch { if (ask === asked.current) setFailed(date); }
  }, [date]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);
  // Other phones record doses too, so keep the list fresh.
  useEffect(() => {
    const refresh = () => { if (document.visibilityState === "visible") load(); };
    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [load]);
  // Faces only; without them the initials show.
  useEffect(() => {
    napService.getStudents().then(list => setPhotos(Object.fromEntries(
      (Array.isArray(list) ? list : list?.students || []).map(s => [s.Student_ID || s.studentId, s.Profile_Image || ""]),
    )), () => {});
  }, []);
  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [undo]);

  // ── Derived lists ──────────────────────────────────────────────────────────
  const loaded  = data?.date === date;
  const error   = !loaded && failed === date;
  const loading = !loaded && !error;

  const { rows, medicines } = useMemo(() => {
    const child = r => ({ name: r.studentName, cls: r.class, photo: photos[r.studentId], allergy: data.allergies[r.studentId] });
    if (!loaded) return { rows: [], medicines: [] };
    return {
      rows: data.rows.map(r => {
        const row = { ...r, ...child(r.request), state: doseState(r, { today, now }) };
        return { ...row, standing: standing(t, row, { today, now }) };
      }),
      medicines: data.requests.map(r => ({ id: r.id, request: r, current: isCurrent(r, today), ...child(r) }))
        .sort((a, b) => b.current - a.current || a.name.localeCompare(b.name)),
    };
  }, [data, loaded, photos, today, now, t]);

  const classes = useMemo(() => classesOf([...rows, ...medicines].map(x => ({ class: x.cls }))), [rows, medicines]);
  const q = search.trim().toLowerCase();
  const filtering = !!q || cls !== "All";
  const shown  = x => (cls === "All" || x.cls === cls) && (!q || x.name.toLowerCase().includes(q));
  const toGive = rows.filter(r => !r.dose && shown(r));
  const done   = rows.filter(r => r.dose && shown(r));
  const current = medicines.filter(m => m.current && shown(m));
  const listed  = showOld ? medicines.filter(shown) : current;

  const nothingDue = loaded && rows.length === 0;
  const pending    = rows.some(r => !r.dose);
  const noMatch    = t("naps.noMatch");
  const emptyToGive = nothingDue ? t(date === today ? "meds.noneToday" : "meds.noneDay") : pending ? noMatch : t("meds.allRecorded");
  const emptyDone   = filtering && rows.some(r => r.dose) ? noMatch : t("meds.nothingYet");
  const emptyMedicines = filtering && medicines.some(m => m.current || showOld) ? noMatch : t("meds.noCurrent");
  const next = nothingDue && date === today ? nextDose(data.requests, today) : null;

  const giving  = toGive.find(r => r.doseId === givingId) || null;
  const viewing = medicines.find(m => m.id === viewingId) || null;

  // ── Actions ────────────────────────────────────────────────────────────────
  const setRow = (doseId, patch) => {
    changes.current++;
    setData(d => ({ ...d, rows: d.rows.map(r => (r.doseId === doseId ? { ...r, ...patch } : r)) }));
  };
  const failure = (e, key) => (["FUTURE_TIME", "BAD_TIME"].includes(e?.response?.data?.code) ? t("naps.future") : t(key));

  async function save(fields) {
    const row = giving;
    setBusy(true);
    try {
      const { dose } = await medicationService.recordDose({ requestId: row.request.id, date: row.date, time: row.time, ...fields });
      setRow(row.doseId, { dose, canUndo: row.date === today });
      setGivingId(null);
      setUndo({ doseId: row.doseId, name: row.name, status: dose.status });
    } catch (e) {
      const dose = e?.response?.data?.dose;
      if (dose) {
        // Someone else got there first: show their record, never a second one.
        setRow(row.doseId, { dose, canUndo: false });
        setGivingId(null);
        toast(t("meds.already", { name: row.name }), "info");
      } else {
        toast(failure(e, "meds.recordFailed"), "error");
        // Stopped by the parent or the office meanwhile.
        if ([400, 404].includes(e?.response?.status)) load();
      }
    } finally { setBusy(false); }
  }

  async function quickUndo() {
    const { doseId } = undo;
    setUndo(null);
    try {
      await medicationService.undoNow(doseId);
      setRow(doseId, { dose: null, canUndo: false });
      toast(t("meds.undone"), "success");
    } catch (e) {
      toast(t(e?.response?.status === 409 ? "meds.undoLate" : "naps.undoFailed"), "error");
      load();
    }
  }

  function askWithdraw(row) {
    if (undo?.doseId === row.doseId) { quickUndo(); return; }
    setWithdrawReason(""); setWithdrawing(row);
  }

  async function confirmWithdraw() {
    const row = withdrawing;
    setBusy(true);
    try {
      const { undo: record } = await medicationService.undoDose(row.doseId, withdrawReason);
      setRow(row.doseId, { dose: null, canUndo: false, undos: [record, ...(row.undos || [])] });
      setWithdrawing(null);
      toast(t("meds.withdrawnOk"), "success");
    } catch (e) {
      toast(t("meds.withdrawFailed"), "error");
      if (e?.response?.status === 404) { setWithdrawing(null); load(); }
    } finally { setBusy(false); }
  }

  async function openPhoto(request, src) {
    setPhoto({ request, src: src || null });
    if (src) return;
    const got = await medicationService.getPrescription(request.id).then(r => r.photo || "", () => "");
    setPhoto(p => (p?.request.id === request.id ? { request, src: got } : p));
  }

  function askStop(request) { setViewingId(null); setStopReason(""); setStopping(request); }

  async function confirmStop() {
    setBusy(true);
    try {
      const { request } = await medicationService.cancelRequest(stopping.id, stopReason);
      changes.current++;
      setData(d => ({ ...d, requests: d.requests.map(r => (r.id === request.id ? request : r)) }));
      setStopping(null);
      toast(t("meds.stoppedOk"), "success");
      load();
    } catch { toast(t("meds.stopFailed"), "error"); }
    finally { setBusy(false); }
  }

  const Layout = isMobile ? PhoneMedication : DesktopMedication;
  return (
    <>
      <Layout
        loading={loading} error={error} onRetry={() => { setFailed(""); load(); }}
        classes={classes} cls={cls} onClass={setCls} search={search} onSearch={setSearch}
        date={date} today={today} onDate={d => { setGivingId(null); setChosen(d >= today ? null : d); }}
        toGive={toGive} done={done} nothingDue={nothingDue} emptyToGive={emptyToGive} emptyDone={emptyDone}
        nextLine={next && nextText(t, i18n.language, next, today)}
        canRecord={canRecord} giving={giving} onGive={id => { if (!busy && !photo) setGivingId(id); }} saving={busy} onSave={save} onUndo={askWithdraw}
        medicines={listed} emptyMedicines={emptyMedicines} currentCount={current.length} showOld={showOld} onShowOld={() => setShowOld(!showOld)}
        viewing={viewing} onView={id => { if (!photo) setViewingId(id); }} canStop={canStop} onStop={askStop} onPhoto={openPhoto}
        undo={undo} onQuickUndo={quickUndo}
      />

      <Modal
        isOpen={!!withdrawing} onClose={() => !busy && setWithdrawing(null)} title={t("meds.withdrawTitle")}
        footer={
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, width: "100%" }}>
            <Button variant="outline" size="md" onClick={() => setWithdrawing(null)} disabled={busy}>{t("meds.keep")}</Button>
            <Button variant="danger" size="md" loading={busy} disabled={withdrawReason.trim().length < 3} onClick={confirmWithdraw}>{t("meds.withdraw")}</Button>
          </div>
        }
      >
        {withdrawing && (
          <div style={{ display: "grid", gap: 12, fontSize: 14 }}>
            <div>
              <b>{withdrawing.name}</b><br />
              {withdrawing.request.medicineName}, {withdrawing.request.dosage}, {t("meds.doseAt", { time: doseClock(withdrawing.time) })}<br />
              <Outcome dose={withdrawing.dose} />
            </div>
            <p style={{ margin: 0 }}>{t("meds.withdrawBody")}</p>
            {withdrawing.dose.status === "given" && <p className="md-allergy">{t("meds.doubleDose")}</p>}
            <Input label={t("meds.whatWrong")} placeholder={t("meds.wrongPh")} value={withdrawReason}
              onChange={e => setWithdrawReason(e.target.value)} maxLength={200} hint={t("meds.parentSees")} />
          </div>
        )}
      </Modal>

      <Modal
        isOpen={!!stopping} onClose={() => !busy && setStopping(null)} title={t("meds.stopTitle")}
        footer={
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, width: "100%" }}>
            <Button variant="outline" size="md" onClick={() => setStopping(null)} disabled={busy}>{t("meds.keep")}</Button>
            <Button variant="danger" size="md" loading={busy} disabled={!stopReason.trim()} onClick={confirmStop}>{t("meds.stopMedicine")}</Button>
          </div>
        }
      >
        {stopping && (
          <>
            <p style={{ marginTop: 0, fontSize: 14 }}>
              <Trans t={t} i18nKey="meds.stopBody" values={{ medicine: stopping.medicineName, name: stopping.studentName }} components={{ b: <strong /> }} />
            </p>
            <Input label={t("meds.reason")} placeholder={t("meds.reasonPh")} value={stopReason} onChange={e => setStopReason(e.target.value)} maxLength={200} />
          </>
        )}
      </Modal>

      <Modal isOpen={!!photo} onClose={() => setPhoto(null)} title={photo ? t("meds.prescriptionOf", { name: photo.request.studentName }) : ""} footer={null}>
        {photo && (photo.src === null ? <p>{t("meds.loadingPhoto")}</p>
          : photo.src ? <img src={photo.src} alt={t("meds.prescription")} style={{ width: "100%", borderRadius: 10 }} />
          : <p>{t("meds.photoFailed")}</p>)}
      </Modal>
    </>
  );
}
