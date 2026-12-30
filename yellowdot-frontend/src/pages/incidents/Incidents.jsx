/**
 * Incidents.jsx — Incident / accident reports (Safety & Compliance)
 * ─────────────────────────────────────────────────────────────────────
 * A report goes open → under review → resolved → closed, and can be opened
 * again. It "needs action" until it is resolved, the same rule Care and the
 * dashboard use. A parent may also be asked to say they have read it.
 *
 * This page owns the data, every action and the dialogs. DesktopIncidents.jsx
 * and, on a phone, staffMobile/screens/PhoneIncidents.jsx only draw them.
 * /incidents?open=<id> (a notification's link) opens that report.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import i18n from "../../i18n";
import { Button, Modal, useToast } from "../../components/ui";
import { useIsMobile } from "../../hooks/useIsMobile";
import { api } from "../../services/authService";
import incidentService from "../../services/incidentService";
import PhoneIncidents from "../../staffMobile/screens/PhoneIncidents";
import DesktopIncidents from "./DesktopIncidents";
import IncidentForm from "./IncidentForm";
import { VIEWS, sortReports, statusName, typeName } from "./incidentMeta";

const errorText = (e, fallback) => e?.response?.data?.error || fallback;

export default function Incidents() {
  const isMobile = useIsMobile();
  const { t } = useTranslation("staff");
  const { show: toast } = useToast();
  const [params, setParams] = useSearchParams();
  const openId = params.get("open");

  const [incidents, setIncidents] = useState([]);
  const [loading, setLoading]     = useState(true);
  const [error, setError]         = useState("");
  const [students, setStudents]   = useState([]);
  const [studentsError, setStudentsError] = useState("");
  const [staff, setStaff]         = useState([]);

  const [view, setView]         = useState("action");
  const [search, setSearch]     = useState("");
  const [severity, setSeverity] = useState("all");
  const [form, setForm]         = useState(null);   // { incident }, null inside to file a new one
  const [deleting, setDeleting] = useState(null);   // asked "Delete?": it cannot be undone
  const [busyId, setBusyId]     = useState(null);

  const load = useCallback(async () => {
    setLoading(true); setError("");
    try { setIncidents((await incidentService.getIncidents()).incidents || []); }
    catch (e) { setError(errorText(e, i18n.t("staff:incidents.loadFailed"))); }
    finally { setLoading(false); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);
  useEffect(() => {
    api.get("/students").then(({ data }) => setStudents(Array.isArray(data) ? data : data?.students || []))
      .catch(e => setStudentsError(errorText(e, i18n.t("staff:incidents.studentsFailed"))));
    incidentService.getStaff().then(d => setStaff(d.staff || [])).catch(() => {});
  }, []);

  // A notification can name a report newer than the list on screen.
  const unknown = !!openId && !loading && !error && !incidents.some(i => i.id === openId);
  useEffect(() => {
    if (!unknown) return;
    let live = true;
    incidentService.getIncident(openId)
      .then(({ incident }) => live && setIncidents(list => [incident, ...list.filter(i => i.id !== incident.id)]))
      .catch(() => {
        if (!live) return;
        toast(i18n.t("staff:incidents.gone"), "error");
        setParams({}, { replace: true });
      });
    return () => { live = false; };
  }, [unknown, openId, setParams, toast]);

  // The child's name as it is now; the one saved on the report if they have left.
  const all = useMemo(() => {
    const names = new Map(students.map(s => [s.studentId, s.studentName]));
    return incidents.map(i => ({ ...i, child: names.get(i.studentId) || i.studentName || "" }));
  }, [incidents, students]);
  const counts = useMemo(() => Object.fromEntries(Object.entries(VIEWS).map(([k, has]) => [k, all.filter(has).length])), [all]);

  const q = search.trim().toLowerCase();
  const shown = sortReports(all.filter(i => VIEWS[view](i)
    && (severity === "all" || i.severity === severity)
    && (!q || `${i.child} ${i.incidentType} ${typeName(i)}`.toLowerCase().includes(q))), view);
  const open = all.find(i => i.id === openId);
  // In the address, so the phone's Back button closes the report.
  const setOpen = id => (id ? setParams({ open: id }) : setParams({}, { replace: true }));

  const replace = (id, changes) => setIncidents(list => list.map(i => (i.id === id ? { ...i, ...changes } : i)));

  async function changeStatus(inc, status) {
    setBusyId(inc.id);
    try {
      await incidentService.updateStatus(inc.id, status);
      replace(inc.id, { status, updatedAt: new Date().toISOString() });
      toast(t("incidents.moved", { name: inc.child, status: statusName(t, status) }), "success");
    } catch (e) { toast(errorText(e, t("incidents.statusFailed")), "error"); }
    finally { setBusyId(null); }
  }

  async function save(fields) {
    if (form.incident) {
      const { incident } = await incidentService.updateIncident(form.incident.id, fields);
      replace(incident.id, incident);
      toast(t("incidents.saved"), "success");
    } else {
      const { incident } = await incidentService.createIncident(fields);
      setIncidents(list => [incident, ...list]);
      setView("action"); setSearch(""); setSeverity("all");
      toast(t("incidents.filed"), "success");
    }
    setForm(null);
  }

  async function confirmDelete() {
    const { id } = deleting;
    setBusyId(id);
    try {
      await incidentService.deleteIncident(id);
      if (openId === id) setOpen(null);
      setIncidents(list => list.filter(i => i.id !== id));
      setDeleting(null);
      toast(t("incidents.deleted"), "success");
    } catch (e) { toast(errorText(e, t("incidents.deleteFailed")), "error"); }
    finally { setBusyId(null); }
  }

  const layout = {
    view, onView: setView, counts: loading || error ? null : counts,
    loading, error, onRetry: load, reports: shown, busyId,
    // The dialogs open in front of the list, not on top of the open report.
    open: form || deleting ? null : open, onOpen: setOpen,
    search, onSearch: setSearch, severity, onSeverity: setSeverity,
    onNew: () => setForm({ incident: null }), onEdit: incident => setForm({ incident }),
    onStatus: changeStatus, onDelete: setDeleting,
  };

  return (
    <>
      {isMobile ? <PhoneIncidents {...layout} /> : <DesktopIncidents {...layout} />}
      {form && (
        <IncidentForm incident={form.incident} students={students} studentsError={studentsError} staff={staff}
          onSave={save} onClose={() => setForm(null)} />
      )}
      <Modal isOpen={!!deleting} onClose={() => !busyId && setDeleting(null)} title={t("incidents.delete")}
        footer={<>
          <Button variant="outline" size="sm" onClick={() => setDeleting(null)} disabled={!!busyId}>{t("form.cancel")}</Button>
          <Button variant="danger" size="sm" onClick={confirmDelete} loading={!!busyId}>{t("form.delete")}</Button>
        </>}>
        {deleting && <p style={{ margin: 0 }}>{t("incidents.deleteConfirm", { type: typeName(deleting) })}</p>}
      </Modal>
    </>
  );
}
