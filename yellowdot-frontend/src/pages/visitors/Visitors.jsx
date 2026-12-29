/**
 * Visitors.jsx — Visitor Management (the front desk's gate log)
 * ─────────────────────────────────────────────────────────────────────
 * Everyone on the premises who is not a parent collecting a child: vendors,
 * inspectors, prospective parents, service people, deliveries, guests.
 * Reception signs walk-ins in, books expected visitors ahead, signs bookings
 * in when they arrive, and signs everyone out. The person a visitor came to
 * see is told when they are signed in.
 *
 * Saved on the server (/api/visitors). A visit goes expected → on site →
 * signed out (or expected → cancelled); a finished visit is part of the log
 * and is never changed or deleted.
 *
 * Signing out never waits for anything, so "on site" stays true. Some visits
 * then need the host's remarks: they sit under Pending until written.
 *
 * The list refreshes itself every minute and whenever the app is opened again,
 * so two people at the desk see the same visitors.
 *
 * This page owns the data, every action and the dialogs. DesktopVisitors.jsx
 * and, on a phone, staffMobile/screens/PhoneVisitors.jsx only draw them.
 * /visitors?new=1 opens the sign-in form straight away (Gate Register's
 * "Visitor Entry" button).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useIsMobile } from "../../hooks/useIsMobile";
import { useNow } from "../../hooks/useNow";
import { schoolToday } from "../../utils/schoolDate";
import { Button, Modal, Input, useToast } from "../../components/ui";
import visitorService, { visitorError } from "../../services/visitorService";
import PhoneVisitors from "../../staffMobile/screens/PhoneVisitors";
import DesktopVisitors from "./DesktopVisitors";
import RemarksDialog from "./RemarksDialog";
import VisitorForm from "./VisitorForm";
import VisitEnquiryPrompt from "../admissions/VisitEnquiryPrompt";
import { usePermissions } from "../../platform/permissions/usePermissions";
import { addDays, isMissed, matches, sortVisits } from "./visitorMeta";
import { Trans, useTranslation } from "react-i18next";
import i18n from "../../i18n";
import { typeName, dayName, whenText as phoneWhen } from "../../staffMobile/visitorWords";

const REFRESH_MS = 60_000;

/** Back, and the button that does it. */
function Foot({ saving, onBack, label, onOk, ok = true, variant = "primary" }) {
  const { t } = useTranslation("staff");
  return (
    <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, width: "100%" }}>
      <Button variant="outline" size="sm" onClick={onBack} disabled={saving}>{t("visitorForm.back")}</Button>
      <Button variant={variant} size="sm" loading={saving} disabled={!ok} onClick={onOk}>{label}</Button>
    </div>
  );
}

export default function Visitors() {
  const isMobile = useIsMobile();
  const { show: toast } = useToast();
  // Admissions (module 37): after a prospective parent signs in, offer to put the visit on their enquiry.
  const { can } = usePermissions();
  const [prospect, setProspect] = useState(null);
  const offerEnquiry = v => { if (v.visitorType === "prospective_parent" && v.phone && can("admissions.edit")) setProspect(v); };
  const { t } = useTranslation("staff");
  // The server says whether it alerted the host (never someone about their own action).
  const toldText = (v, hostTold) => (hostTold ? t("visitorForm.told", { name: v.hostName }) : "");
  const now = useNow(60_000);
  const [params, setParams] = useSearchParams();

  const [today, setToday] = useState(schoolToday());
  const [visits, setVisits]   = useState([]);     // on site, booked, and recently missed
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState("");
  const [hosts, setHosts]     = useState([]);
  const [view, setView]       = useState("on_site");
  const [search, setSearch]   = useState("");

  const [histRange, setHistRange]     = useState(() => ({ from: addDays(schoolToday(), -6), to: schoolToday() }));
  const [history, setHistory]         = useState([]);
  const [histLoading, setHistLoading] = useState(false);
  const [histError, setHistError]     = useState("");

  // Dialogs: the visitor form ({ visit }, null to add one), signing a booking in, cancelling one.
  // Gate Register's "Visitor Entry" lands here with ?new=1: open the sign-in form.
  const [form, setForm]           = useState(() => (params.get("new") === "1" ? { visit: null } : null));
  const [arriving, setArriving]   = useState(null);
  const [arrival, setArrival]     = useState({ phone: "", badgeNumber: "", partySize: 1 });
  const [cancelling, setCancelling] = useState(null);
  const [leaving, setLeaving]     = useState(null);   // asked "Sign out?": it cannot be undone
  const [remarking, setRemarking] = useState(null);
  const [pending, setPending]     = useState([]);
  const [busyId, setBusyId]       = useState(null);
  const [saving, setSaving]       = useState(false);

  // Counts changes made here: a list asked for before one is out of date, so ask again.
  const changes = useRef(0);
  const fetchBoard = useCallback(async () => {
    let before, data;
    do {
      before = changes.current;
      data = await visitorService.board();
    } while (changes.current !== before);
    setPending(data.pending); setVisits(data.visits); setToday(data.today); setError("");
  }, []);
  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { await fetchBoard(); }
    catch (e) { setError(visitorError(e, i18n.t("staff:visitorForm.loadFailed"))); }
    finally { setLoading(false); }
  }, [fetchBoard]);
  /** In the background: the list stays up, and a failure waits for the next try. */
  const refresh = useCallback(() => {
    if (document.visibilityState === "visible") fetchBoard().catch(() => {});
  }, [fetchBoard]);

  const loadHistory = useCallback(async (range) => {
    setHistLoading(true); setHistError("");
    try { setHistory((await visitorService.list(range)).visits); }
    catch (e) { setHistError(visitorError(e, i18n.t("staff:visitorForm.logFailed"))); }
    finally { setHistLoading(false); }
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [refresh]);
  useEffect(() => { visitorService.hosts().then(setHosts).catch(() => setHosts([])); }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
    if (view === "history") loadHistory(histRange);
  }, [view, histRange, loadHistory]);

  // ── Derived lists ──────────────────────────────────────────────────────────
  const onSite   = useMemo(() => sortVisits(visits.filter(v => v.status === "on_site"), "on_site"), [visits]);
  const expected = useMemo(() => sortVisits(visits.filter(v => v.status === "expected" && !isMissed(v, today)), "expected"), [visits, today]);
  const missed   = useMemo(() => sortVisits(visits.filter(v => isMissed(v, today)), "expected").reverse(), [visits, today]);
  const counts = {
    onSite: onSite.length,
    people: onSite.reduce((n, v) => n + (v.partySize || 1), 0),
    upcoming: expected.length,
    pending: pending.length,
  };
  const shown = (view === "on_site" ? onSite : view === "expected" ? [...expected, ...missed] : view === "pending" ? pending : sortVisits(history, "history"))
    .filter(v => matches(v, search));

  // ── Actions ────────────────────────────────────────────────────────────────
  const replace = updated => {
    changes.current += 1;
    setVisits(list => (list.some(v => v.id === updated.id) ? list.map(v => (v.id === updated.id ? updated : v)) : [updated, ...list]));
    setHistory(list => list.map(v => (v.id === updated.id ? updated : v)));
    setPending(list => [...(updated.remarksState === "pending" ? [updated] : []), ...list.filter(v => v.id !== updated.id)]);
  };

  /** Say why it failed. If someone else changed the visit first, show it as it is now. */
  function failed(e, fallback) {
    toast(visitorError(e, fallback), "error");
    if (["BAD_STATE", "CLOSED", "NOT_FOUND"].includes(e?.response?.data?.code)) {
      setForm(null); setArriving(null); setCancelling(null);
      refresh();
    }
  }

  // Drop ?new=1 once read, so a reload does not open the form again.
  useEffect(() => {
    if (params.get("new") === "1") {
      params.delete("new");
      setParams(params, { replace: true });
    }
  }, [params, setParams]);

  const bookedText = v => t("visitorForm.booked", { name: v.name, day: v.expectedDate === today ? t("ui.today").toLowerCase() : dayName(v.expectedDate) });

  async function saveForm(fields, mode) {
    setSaving(true);
    try {
      const { visit } = form;
      if (mode === "edit") {
        const saved = await visitorService.update(visit.id, fields);
        replace(saved);
        toast(isMissed(visit, today) ? bookedText(saved) : t("visitorForm.updated", { name: saved.name }), "success");
      } else {
        const { visit: saved, hostTold } = await visitorService.create({ ...fields, mode });
        replace(saved);
        if (mode === "book") {
          toast(bookedText(saved), "success");
          setView("expected");
        } else {
          toast(t("visitorForm.signedIn", { name: saved.name, told: toldText(saved, hostTold) }), "success");
          setView("on_site");
          offerEnquiry(saved);
        }
      }
      setForm(null);
    } catch (e) { failed(e, t("visitorForm.saveFailed")); }
    finally { setSaving(false); }
  }

  function openArrival(v) {
    setArrival({ phone: v.phone, badgeNumber: "", partySize: v.partySize || 1 });
    setArriving(v);
  }

  async function confirmArrival() {
    setSaving(true);
    try {
      const { visit: saved, hostTold } = await visitorService.signIn(arriving.id, arrival);
      replace(saved);
      toast(t("visitorForm.signedIn", { name: saved.name, told: toldText(saved, hostTold) }), "success");
      setArriving(null);
      offerEnquiry(saved);
    } catch (e) { failed(e, t("visitorForm.signInFailed")); }
    finally { setSaving(false); }
  }

  async function signOut(v) {
    setBusyId(v.id);
    try {
      const { visit: saved, isHost } = await visitorService.signOut(v.id);
      replace(saved);
      // Nobody is alerted about their own action, so a host at the desk is asked here.
      if (isHost && saved.remarksState === "pending") setRemarking(saved);
      toast(t("visitorForm.signedOut", { name: saved.name }) + (saved.badgeNumber ? t("visitorForm.collectBadge", { badge: saved.badgeNumber }) : ""), "success");
    } catch (e) { failed(e, t("visitorForm.signOutFailed")); }
    finally { setBusyId(null); }
  }

  async function confirmCancel() {
    setSaving(true);
    try {
      const saved = await visitorService.cancel(cancelling.id);
      replace(saved);
      toast(t("visitorForm.cancelledOk", { name: saved.name }), "success");
      setCancelling(null);
    } catch (e) { failed(e, t("visitorForm.cancelFailed")); }
    finally { setSaving(false); }
  }

  // ── Dialogs (shared by both layouts) ───────────────────────────────────────
  const dialogs = (
    <>
      {form && (
        <VisitorForm {...form} hosts={hosts} today={today} saving={saving} onSave={saveForm} onClose={() => setForm(null)} />
      )}

      <Modal
        isOpen={!!arriving} onClose={() => !saving && setArriving(null)}
        title={arriving ? t("visitorForm.signInName", { name: arriving.name }) : ""}
        footer={<Foot saving={saving} onBack={() => setArriving(null)} label={t("visitorForm.signInBtn")} onOk={confirmArrival} ok={!!arrival.phone.trim()} />}
      >
        {arriving && (
          <>
            <p style={{ ...lead, marginBottom: 14 }}>
              {typeName(t, arriving.visitorType)} · {arriving.purpose}
              {arriving.hostName && <><br />{t("visitorForm.hereToSee", { name: arriving.hostName })}</>}
            </p>
            <div style={{ display: "grid", gap: 14 }}>
            <Input label={t("visitorForm.phoneReq")} value={arrival.phone} maxLength={20} inputMode="tel" autoFocus={!arrival.phone}
              onChange={e => setArrival(a => ({ ...a, phone: e.target.value }))} />
            <Input label={t("visitorForm.badge")} value={arrival.badgeNumber} maxLength={12} placeholder={t("visitorForm.badgePh")}
              onChange={e => setArrival(a => ({ ...a, badgeNumber: e.target.value }))} />
            <Input label={t("visitorForm.party")} type="number" min={1} max={20} value={arrival.partySize}
              onChange={e => setArrival(a => ({ ...a, partySize: e.target.value === "" ? "" : Number(e.target.value) }))} />
            </div>
          </>
        )}
      </Modal>

      <Modal
        isOpen={!!cancelling} onClose={() => !saving && setCancelling(null)} title={t("visitorForm.cancelTitle")}
        footer={<Foot saving={saving} onBack={() => setCancelling(null)} label={t("visitorForm.cancelBtn")} onOk={confirmCancel} variant="danger" />}
      >
        {cancelling && (
          <p style={{ ...lead, marginBottom: 0 }}>
            <Trans t={t} i18nKey="visitorForm.noLongerExpected" values={{ name: cancelling.name, when: phoneWhen(t, cancelling, today).toLowerCase() }} components={{ b: <strong /> }} />{" "}
            {t("visitorForm.staysInLog")}
          </p>
        )}
      </Modal>
      <Modal
        isOpen={!!leaving} onClose={() => setLeaving(null)} title={leaving ? t("visitorForm.signOutTitle", { name: leaving.name }) : ""}
        footer={<Foot saving={saving} onBack={() => setLeaving(null)} label={t("visitors.signOut")} onOk={() => { setLeaving(null); signOut(leaving); }} />}
      >
        {leaving && (
          <p style={{ ...lead, marginBottom: 0 }}>
            {t("visitorForm.signOutAsk")}{leaving.badgeNumber && t("visitorForm.collectBadge", { badge: leaving.badgeNumber })}
          </p>
        )}
      </Modal>
      {remarking && (
        <RemarksDialog key={remarking.id} visit={remarking} onClose={() => setRemarking(null)} onSaved={v => { replace(v); setRemarking(null); }} />
      )}
      {prospect && <VisitEnquiryPrompt visit={prospect} canCreate={can("admissions.create")} onClose={() => setProspect(null)} />}
    </>
  );

  const inLog = view === "history";
  const layout = {
    view, onView: setView, visits: shown, today, now, busyId,
    loading: inLog ? histLoading : loading, error: inLog ? histError : error,
    onRetry: () => { load(); if (inLog) loadHistory(histRange); },
    counts: loading || error ? null : counts,
    search, onSearch: setSearch, range: histRange, onRange: setHistRange,
    onAdd: () => setForm({ visit: null }),
    onSignOut: setLeaving, onArrive: openArrival, onEdit: visit => setForm({ visit }), onCancel: setCancelling, onRemark: setRemarking,
  };
  return (
    <>
      {isMobile ? <PhoneVisitors {...layout} /> : <DesktopVisitors {...layout} />}
      {dialogs}
    </>
  );
}

const lead = { marginTop: 0, fontSize: 13, color: "var(--yd-charcoal)" };
