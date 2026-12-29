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
 * This page owns the data and every action. On a phone it renders
 * staffMobile/screens/PhoneVisitors.jsx with the same state and dialogs.
 * /visitors?new=1 opens the sign-in form straight away (Gate Register's
 * "Visitor Entry" button).
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { CalendarPlus, IdCard, LogIn, LogOut, MessageSquareText, Pencil, Search, UserPlus, X } from "lucide-react";
import { useIsMobile } from "../../hooks/useIsMobile";
import { useNow } from "../../hooks/useNow";
import { schoolToday } from "../../utils/schoolDate";
import { PageShell, PageHeader, KpiRow, KpiCard, Tabs, Button, Modal, Input, Select, Badge, useToast } from "../../components/ui";
import visitorService, { visitorError } from "../../services/visitorService";
import PhoneVisitors from "../../staffMobile/screens/PhoneVisitors";
import RemarksDialog from "./RemarksDialog";
import VisitEnquiryPrompt from "../admissions/VisitEnquiryPrompt";
import { usePermissions } from "../../platform/permissions/usePermissions";
import {
  VISITOR_TYPES, STATUS, typeLabel, fmtSince, addDays, fmtDay, partyText, whenText, matches, sortVisits,
} from "./visitorMeta";
import { Trans, useTranslation } from "react-i18next";
import i18n from "../../i18n";
import { typeName, dayName, whenText as phoneWhen } from "../../staffMobile/visitorWords";

const BLANK = {
  name: "", phone: "", visitorType: "", company: "", purpose: "", hostUserId: "",
  partySize: 1, badgeNumber: "", vehicleNumber: "", notes: "", expectedDate: "", expectedTime: "",
};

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
  const [fields, setFields]       = useState(BLANK);
  const [arriving, setArriving]   = useState(null);
  const [arrival, setArrival]     = useState({ phone: "", badgeNumber: "", partySize: 1 });
  const [cancelling, setCancelling] = useState(null);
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
  const doneToday = useMemo(() => visits.filter(v => v.day === today && v.status === "signed_out"), [visits, today]);
  const counts = {
    onSite: onSite.length,
    people: onSite.reduce((n, v) => n + (v.partySize || 1), 0),
    expectedToday: expected.filter(v => v.expectedDate === today).length,
    upcoming: expected.length,
    doneToday: doneToday.length,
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

  function openForm(mode, visit = null) {
    setFields(visit ? { ...BLANK, ...visit } : { ...BLANK, expectedDate: mode === "book" ? schoolToday() : "" });
    setForm({ mode, visit });
  }

  // Drop ?new=1 once read, so a reload does not open the form again.
  useEffect(() => {
    if (params.get("new") === "1") {
      params.delete("new");
      setParams(params, { replace: true });
    }
  }, [params, setParams]);

  async function saveForm() {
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

  const actions = { onSignOut: signOut, onArrive: openArrival, onEdit: v => openForm("edit", v), onCancel: setCancelling, onRemark: setRemarking };

  // ── Dialogs (shared by both layouts) ───────────────────────────────────────
  const set = (k, v) => setFields(f => ({ ...f, [k]: v }));
  const mode = form?.mode === "edit" ? (form.visit.status === "expected" ? "book" : "walk_in") : form?.mode;
  const canSave = fields.name.trim() && fields.visitorType && fields.purpose.trim()
    && (mode === "book" ? !!fields.expectedDate : fields.phone.trim());
  const footer = (onCancel, label, onOk, ok = true, variant = "primary") => (
    <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, width: "100%" }}>
      <Button variant="outline" size="sm" onClick={onCancel} disabled={saving}>{t("visitorForm.back")}</Button>
      <Button variant={variant} size="sm" loading={saving} disabled={!ok} onClick={onOk}>{label}</Button>
    </div>
  );

  const dialogs = (
    <>
      <Modal
        isOpen={!!form} onClose={() => !saving && setForm(null)} size="wide"
        title={form?.mode === "edit" ? t("visitorForm.editTitle", { name: form.visit.name }) : form?.mode === "book" ? t("visitorForm.bookTitle") : t("visitorForm.walkInTitle")}
        footer={footer(() => setForm(null),
          form?.mode === "edit" ? t("visitorForm.saveChanges") : form?.mode === "book" ? t("visitorForm.bookBtn") : t("visitorForm.signInBtn"), saveForm, canSave)}
      >
        {form && (
          <div style={grid}>
            <Input label={t("visitorForm.name")} value={fields.name} maxLength={80} autoFocus
              onChange={e => set("name", e.target.value)} placeholder={t("visitorForm.namePh")} />
            <Input label={mode === "book" ? t("visitorForm.phone") : t("visitorForm.phoneReq")} value={fields.phone} maxLength={20} inputMode="tel"
              onChange={e => set("phone", e.target.value)} placeholder={t("visitorForm.phonePh")}
              hint={mode === "book" ? t("visitorForm.phoneHint") : undefined} />
            <Select label={t("visitorForm.type")} value={fields.visitorType} placeholder={t("visitorForm.choose")}
              options={VISITOR_TYPES.map(o => ({ ...o, label: typeName(t, o.value) }))} onChange={e => set("visitorType", e.target.value)} />
            <Input label={t("visitorForm.company")} value={fields.company} maxLength={80}
              onChange={e => set("company", e.target.value)} placeholder={t("visitorForm.optional")} />
            <div style={full}>
              <Input label={t("visitorForm.purpose")} value={fields.purpose} maxLength={200}
                onChange={e => set("purpose", e.target.value)} placeholder={t("visitorForm.purposePh")} />
            </div>
            <Select label={t("visitorForm.host")} value={fields.hostUserId}
              options={[{ value: "", label: t("visitorForm.noHost") }, ...hosts.map(h => ({ value: h.userId, label: h.name }))]}
              onChange={e => set("hostUserId", e.target.value)}
              hint={fields.hostUserId ? t("visitorForm.hostHint") : undefined} />
            <Input label={t("visitorForm.party")} type="number" min={1} max={20} value={fields.partySize}
              onChange={e => set("partySize", e.target.value === "" ? "" : Number(e.target.value))} />
            {mode === "book" ? (
              <>
                <Input label={t("visitorForm.expectedOn")} type="date" min={today} value={fields.expectedDate}
                  onChange={e => set("expectedDate", e.target.value)} />
                <Input label={t("visitorForm.expectedAt")} type="time" value={fields.expectedTime}
                  onChange={e => set("expectedTime", e.target.value)} hint={t("visitorForm.anyTimeHint")} />
              </>
            ) : (
              <Input label={t("visitorForm.badge")} value={fields.badgeNumber} maxLength={12}
                onChange={e => set("badgeNumber", e.target.value)} placeholder={t("visitorForm.badgePh")} />
            )}
            <Input label={t("visitorForm.vehicle")} value={fields.vehicleNumber} maxLength={20}
              onChange={e => set("vehicleNumber", e.target.value)} placeholder={t("visitorForm.optional")} />
            <div style={full}>
              <Input label={t("visitorForm.notes")} value={fields.notes} maxLength={300}
                onChange={e => set("notes", e.target.value)} placeholder={t("visitorForm.optional")} />
            </div>
          </div>
        )}
      </Modal>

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
      {remarking && (
        <RemarksDialog key={remarking.id} visit={remarking} onClose={() => setRemarking(null)} onSaved={v => { replace(v); setRemarking(null); }} />
      )}
      {prospect && <VisitEnquiryPrompt visit={prospect} canCreate={can("admissions.create")} onClose={() => setProspect(null)} />}
    </>
  );

  // ── Phone ──────────────────────────────────────────────────────────────────
  if (isMobile) {
    return (
      <>
        <PhoneVisitors
          view={view} onView={setView} loading={view === "history" ? histLoading : loading}
          error={view === "history" ? histError : error}
          onRetry={view === "history" ? () => loadHistory(histRange) : load}
          visits={shown} counts={counts} today={today} now={now} busyId={busyId}
          search={search} onSearch={setSearch}
          onWalkIn={() => openForm("walk_in")} onBook={() => openForm("book")} {...actions}
        />
        {dialogs}
      </>
    );
  }

  // ── Desktop ────────────────────────────────────────────────────────────────
  return (
    <PageShell
      header={
        <PageHeader
          title="Visitors"
          tag="Front desk"
          subtitle="Who is on the premises, who is expected, and who came and went"
          onRefresh={() => { load(); if (view === "history") loadHistory(histRange); }}
          actions={
            <div style={{ display: "flex", gap: 8 }}>
              <Button variant="outline" size="sm" leftIcon={<CalendarPlus size={14} />} onClick={() => openForm("book")}>Book a visit</Button>
              <Button variant="primary" size="sm" leftIcon={<UserPlus size={14} />} onClick={() => openForm("walk_in")}>Sign in visitor</Button>
            </div>
          }
        />
      }
      kpis={
        <KpiRow maxWidth={720}>
          <KpiCard label="On site now" value={counts.onSite} loading={loading}
            comparison={counts.people > counts.onSite ? `${counts.people} people` : undefined} onClick={() => setView("on_site")} />
          <KpiCard label="Expected today" value={counts.expectedToday} loading={loading} onClick={() => setView("expected")} />
          <KpiCard label="Signed out today" value={counts.doneToday} loading={loading} />
        </KpiRow>
      }
    >
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 16, flexWrap: "wrap" }}>
        <Tabs
          tabs={[
            { id: "on_site", label: "On site", count: counts.onSite || undefined },
            { id: "expected", label: "Expected", count: counts.upcoming || undefined },
            { id: "pending", label: "Pending", count: counts.pending || undefined },
            { id: "history", label: "Log" },
          ]}
          activeTab={view} onChange={setView}
        />
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {view === "history" && (
            <>
              <input type="date" className="yd-input" style={{ width: 160 }} aria-label="From" value={histRange.from} max={histRange.to}
                onChange={e => e.target.value && setHistRange(r => ({ ...r, from: e.target.value }))} />
              <span style={muted}>to</span>
              <input type="date" className="yd-input" style={{ width: 160 }} aria-label="To" value={histRange.to} min={histRange.from}
                onChange={e => e.target.value && setHistRange(r => ({ ...r, to: e.target.value }))} />
            </>
          )}
          <div style={{ position: "relative" }}>
            <Search size={14} style={{ position: "absolute", left: 10, top: "50%", transform: "translateY(-50%)", color: "var(--yd-text-muted)" }} />
            <input className="yd-input" style={{ paddingLeft: 30, width: 230 }} aria-label="Search visitors"
              placeholder="Name, phone, company, badge" value={search} onChange={e => setSearch(e.target.value)} />
          </div>
        </div>
      </div>

      {(view === "history" ? histError : error) && (
        <div style={errorBox}>
          {view === "history" ? histError : error}{" "}
          <Button size="xs" variant="ghost" onClick={view === "history" ? () => loadHistory(histRange) : load}>Try again</Button>
        </div>
      )}

      {(view === "history" ? histLoading : loading) ? <p style={muted}>Loading…</p>
        : shown.length === 0 ? <Empty text={emptyText(view, search)} />
        : (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            {shown.map(v => <VisitCard key={v.id} v={v} today={today} now={now} busy={busyId === v.id} {...actions} />)}
          </div>
        )}
      {dialogs}
    </PageShell>
  );
}

function emptyText(view, search) {
  if (search) return "No visitors match your search.";
  return {
    on_site: "Nobody is signed in right now.",
    expected: "No visits are booked for the next 30 days.",
    pending: "No visits are waiting for remarks.",
    history: "No visitors on these days.",
  }[view];
}

function VisitCard({ v, today, now, busy, onSignOut, onArrive, onEdit, onCancel, onRemark }) {
  const stale = v.status === "on_site" && v.day && v.day < today;
  const details = [typeLabel(v.visitorType), v.hostName && `To see ${v.hostName}`, partyText(v), v.vehicleNumber && `Vehicle ${v.vehicleNumber}`]
    .filter(Boolean).join(" · ");
  return (
    <div style={card(v.status, stale)}>
      <div style={{ flex: 1, minWidth: 220 }}>
        <div style={{ fontWeight: 700, color: "var(--yd-charcoal)", display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          {v.name}
          {v.company && <span style={{ fontWeight: 500, color: "var(--yd-text-muted)", fontSize: 12 }}>{v.company}</span>}
          {v.badgeNumber && (
            <span style={badge}><IdCard size={12} aria-hidden="true" /> {v.badgeNumber}</span>
          )}
        </div>
        <div style={{ fontSize: 14, color: "var(--yd-charcoal)", marginTop: 2 }}>{v.purpose}</div>
        <div style={{ fontSize: 12, color: "var(--yd-text-soft)", marginTop: 2 }}>{details}</div>
        <div style={{ fontSize: 12, color: stale ? "var(--yd-danger)" : "var(--yd-text-muted)", marginTop: 4 }}>
          {v.status === "signed_out" && v.day !== today && `${fmtDay(v.day)}, `}{whenText(v, today)}
          {v.status === "on_site" && ` · here ${fmtSince(v.signedInAt, now)}`}
          {stale && " · never signed out. Check they have left, then sign them out."}
          {v.phone && ` · ${v.phone}`}
          {v.notes && ` · ${v.notes}`}
        </div>
        {v.remarks && <div style={remarksBox}><strong>Remarks</strong> by {v.remarksByName}: {v.remarks}</div>}
      </div>
      {v.status !== "on_site" && v.status !== "expected" && (
        v.remarksState === "pending"
          ? <Badge variant="warn">{v.hostName ? `Waiting for ${v.hostName}'s remarks` : "Remarks pending"}</Badge>
          : <Badge variant={STATUS[v.status].badge}>{STATUS[v.status].label}</Badge>
      )}
      {v.canRemark && v.status === "signed_out" && (
        <Button size="sm" variant={v.remarksState === "pending" ? "primary" : "ghost"} leftIcon={<MessageSquareText size={13} />} onClick={() => onRemark(v)}>Add remarks</Button>
      )}
      {v.status === "on_site" && (
        <div style={{ display: "flex", gap: 6 }}>
          {v.canRemark && <Button size="sm" variant="ghost" leftIcon={<MessageSquareText size={13} />} onClick={() => onRemark(v)}>Add remarks</Button>}
          <Button size="sm" variant="ghost" leftIcon={<Pencil size={13} />} onClick={() => onEdit(v)}>Edit</Button>
          <Button size="sm" variant="primary" leftIcon={<LogOut size={13} />} loading={busy} onClick={() => onSignOut(v)}>Sign out</Button>
        </div>
      )}
      {v.status === "expected" && (
        <div style={{ display: "flex", gap: 6 }}>
          <Button size="sm" variant="ghost" leftIcon={<X size={13} />} onClick={() => onCancel(v)}>Cancel</Button>
          <Button size="sm" variant="ghost" leftIcon={<Pencil size={13} />} onClick={() => onEdit(v)}>Edit</Button>
          <Button size="sm" variant={v.expectedDate === today ? "primary" : "outline"} leftIcon={<LogIn size={13} />} onClick={() => onArrive(v)}>Arrived</Button>
        </div>
      )}
    </div>
  );
}

function Empty({ text }) {
  return (
    <div style={{ textAlign: "center", padding: "48px 16px", color: "var(--yd-text-muted)", border: "1.5px dashed var(--yd-border)", borderRadius: 14 }}>
      <IdCard size={28} style={{ marginBottom: 8, opacity: 0.6 }} />
      <p style={{ margin: 0, fontSize: 14 }}>{text}</p>
    </div>
  );
}

const grid     = { display: "grid", gridTemplateColumns: "repeat(2, minmax(0, 1fr))", gap: "14px 16px" };
const full     = { gridColumn: "1 / -1" };
const lead     = { marginTop: 0, fontSize: 13, color: "var(--yd-charcoal)" };
const muted    = { color: "var(--yd-text-muted)", fontSize: 13 };
const errorBox = { background: "var(--yd-danger-soft)", color: "var(--yd-danger)", border: "1px solid var(--yd-danger-border)", borderRadius: 10, padding: "10px 14px", marginBottom: 16, fontSize: 13 };
const badge    = { display: "inline-flex", alignItems: "center", gap: 4, fontSize: 11, fontWeight: 600, padding: "1px 7px", borderRadius: 6, background: "var(--yd-bg-sunken)", color: "var(--yd-charcoal)", border: "1px solid var(--yd-border)" };
const remarksBox = { marginTop: 8, padding: "8px 10px", borderRadius: 8, background: "var(--yd-surface)", border: "1px solid var(--yd-border-light)", fontSize: 13, color: "var(--yd-charcoal)", whiteSpace: "pre-wrap", overflowWrap: "anywhere" };
const EDGE = { on_site: "var(--yd-success)", expected: "var(--yd-info)", signed_out: "var(--yd-border)", cancelled: "var(--yd-border)" };
const card = (status, stale) => ({
  display: "flex", alignItems: "center", gap: 14, padding: "12px 16px",
  background: status === "signed_out" || status === "cancelled" ? "var(--yd-bg-sunken)" : "var(--yd-surface)",
  border: "1px solid var(--yd-border)", borderLeft: `4px solid ${stale ? "var(--yd-danger)" : EDGE[status]}`,
  borderRadius: 12, boxShadow: "var(--yd-shadow-xs)", flexWrap: "wrap",
});
