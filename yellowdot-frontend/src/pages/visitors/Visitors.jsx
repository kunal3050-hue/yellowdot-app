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
 * This page owns the data, every action and the dialogs. DesktopVisitors.jsx
 * and, on a phone, staffMobile/screens/PhoneVisitors.jsx only draw them.
 * /visitors?new=1 opens the sign-in form straight away (Gate Register's
 * "Visitor Entry" button).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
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
import { addDays, matches, sortVisits } from "./visitorMeta";
import { Trans, useTranslation } from "react-i18next";
import i18n from "../../i18n";
import { typeName, dayName, whenText as phoneWhen } from "../../staffMobile/visitorWords";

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
  const [visits, setVisits]   = useState([]);     // today .. today+30, plus anyone still on site
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState("");
  const [hosts, setHosts]     = useState([]);
  const [view, setView]       = useState("on_site");
  const [search, setSearch]   = useState("");

  const [histRange, setHistRange]     = useState(() => ({ from: addDays(schoolToday(), -6), to: schoolToday() }));
  const [history, setHistory]         = useState([]);
  const [histLoading, setHistLoading] = useState(false);
  const [histError, setHistError]     = useState("");

  // Dialogs: the visitor form ({ mode, visit? }), signing a booking in, cancelling one.
  // Gate Register's "Visitor Entry" lands here with ?new=1: open the sign-in form.
  const [form, setForm]           = useState(() => (params.get("new") === "1" ? { mode: "walk_in", visit: null } : null));
  const [arriving, setArriving]   = useState(null);
  const [arrival, setArrival]     = useState({ phone: "", badgeNumber: "", partySize: 1 });
  const [cancelling, setCancelling] = useState(null);
  const [leaving, setLeaving]     = useState(null);   // asked "Sign out?": it cannot be undone
  const [remarking, setRemarking] = useState(null);
  const [pending, setPending]     = useState([]);
  const [busyId, setBusyId]       = useState(null);
  const [saving, setSaving]       = useState(false);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try {
      const t = schoolToday();
      const [data, waiting] = await Promise.all([visitorService.list({ from: t, to: addDays(t, 30) }), visitorService.pending()]);
      setPending(waiting); setVisits(data.visits); setToday(data.today);
    } catch (e) { setError(visitorError(e, i18n.t("staff:visitorForm.loadFailed"))); }
    finally { setLoading(false); }
  }, []);

  const loadHistory = useCallback(async (range) => {
    setHistLoading(true); setHistError("");
    try { setHistory((await visitorService.list(range)).visits); }
    catch (e) { setHistError(visitorError(e, i18n.t("staff:visitorForm.logFailed"))); }
    finally { setHistLoading(false); }
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);
  useEffect(() => { visitorService.hosts().then(setHosts).catch(() => setHosts([])); }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
    if (view === "history") loadHistory(histRange);
  }, [view, histRange, loadHistory]);

  // ── Derived lists ──────────────────────────────────────────────────────────
  const onSite   = useMemo(() => sortVisits(visits.filter(v => v.status === "on_site"), "on_site"), [visits]);
  const expected = useMemo(() => sortVisits(visits.filter(v => v.status === "expected"), "expected"), [visits]);
  const counts = {
    onSite: onSite.length,
    people: onSite.reduce((n, v) => n + (v.partySize || 1), 0),
    upcoming: expected.length,
    pending: pending.length,
  };
  const shown = (view === "on_site" ? onSite : view === "expected" ? expected : view === "pending" ? pending : sortVisits(history, "history"))
    .filter(v => matches(v, search));

  // ── Actions ────────────────────────────────────────────────────────────────
  const replace = updated => {
    setVisits(list => (list.some(v => v.id === updated.id) ? list.map(v => (v.id === updated.id ? updated : v)) : [updated, ...list]));
    setHistory(list => list.map(v => (v.id === updated.id ? updated : v)));
    setPending(list => [...(updated.remarksState === "pending" ? [updated] : []), ...list.filter(v => v.id !== updated.id)]);
  };

  const openForm = (mode, visit = null) => setForm({ mode, visit });

  // Drop ?new=1 once read, so a reload does not open the form again.
  useEffect(() => {
    if (params.get("new") === "1") {
      params.delete("new");
      setParams(params, { replace: true });
    }
  }, [params, setParams]);

  async function saveForm(fields) {
    setSaving(true);
    try {
      const { mode, visit } = form;
      if (mode === "edit") {
        const saved = await visitorService.update(visit.id, fields);
        replace(saved);
        toast(t("visitorForm.updated", { name: saved.name }), "success");
      } else {
        const { visit: saved, hostTold } = await visitorService.create({ ...fields, mode });
        replace(saved);
        if (mode === "book") {
          toast(t("visitorForm.booked", { name: saved.name, day: saved.expectedDate === today ? t("ui.today").toLowerCase() : dayName(saved.expectedDate) }), "success");
          setView("expected");
        } else {
          toast(t("visitorForm.signedIn", { name: saved.name, told: toldText(saved, hostTold) }), "success");
          setView("on_site");
          offerEnquiry(saved);
        }
      }
      setForm(null);
    } catch (e) { toast(visitorError(e, t("visitorForm.saveFailed")), "error"); }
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
    } catch (e) { toast(visitorError(e, t("visitorForm.signInFailed")), "error"); }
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
    } catch (e) { toast(visitorError(e, t("visitorForm.signOutFailed")), "error"); }
    finally { setBusyId(null); }
  }

  async function confirmCancel() {
    setSaving(true);
    try {
      const saved = await visitorService.cancel(cancelling.id);
      replace(saved);
      toast(t("visitorForm.cancelledOk", { name: saved.name }), "success");
      setCancelling(null);
    } catch (e) { toast(visitorError(e, t("visitorForm.cancelFailed")), "error"); }
    finally { setSaving(false); }
  }

  // ── Dialogs (shared by both layouts) ───────────────────────────────────────
  const footer = (onCancel, label, onOk, ok = true, variant = "primary") => (
    <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, width: "100%" }}>
      <Button variant="outline" size="sm" onClick={onCancel} disabled={saving}>{t("visitorForm.back")}</Button>
      <Button variant={variant} size="sm" loading={saving} disabled={!ok} onClick={onOk}>{label}</Button>
    </div>
  );

  const dialogs = (
    <>
      {form && (
        <VisitorForm {...form} hosts={hosts} today={today} saving={saving} onSave={saveForm} onClose={() => setForm(null)} />
      )}

      <Modal
        isOpen={!!arriving} onClose={() => !saving && setArriving(null)}
        title={arriving ? t("visitorForm.signInName", { name: arriving.name }) : ""}
        footer={footer(() => setArriving(null), t("visitorForm.signInBtn"), confirmArrival, !!arrival.phone.trim())}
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
        footer={footer(() => setCancelling(null), t("visitorForm.cancelBtn"), confirmCancel, true, "danger")}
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
        footer={footer(() => setLeaving(null), t("visitors.signOut"), () => { setLeaving(null); signOut(leaving); })}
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
    search, onSearch: setSearch,
    onWalkIn: () => openForm("walk_in"), onBook: () => openForm("book"),
    onSignOut: setLeaving, onArrive: openArrival, onEdit: v => openForm("edit", v), onCancel: setCancelling, onRemark: setRemarking,
  };
  return (
    <>
      {isMobile ? <PhoneVisitors {...layout} /> : <DesktopVisitors {...layout} range={histRange} onRange={setHistRange} />}
      {dialogs}
    </>
  );
}

const lead = { marginTop: 0, fontSize: 13, color: "var(--yd-charcoal)" };
