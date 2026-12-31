/**
 * Students/index.jsx — main page
 * ─────────────────────────────────────────────────────────────────
 * Owns the children, the filters and every action. A desktop shows the list
 * with a quick view beside it (StudentList); a phone shows PhoneStudents. Both
 * open the same full profile, under this one route.
 * ─────────────────────────────────────────────────────────────────
 */
import { useState, useEffect, useMemo, useRef, useCallback } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useLocation, useSearchParams } from "react-router-dom";
import { useIsMobile } from "../../hooks/useIsMobile";
import PhoneStudents from "../../staffMobile/screens/PhoneStudents";
import { ToastProvider, useToast } from "../../components/ui";
import { useAuth } from "../../contexts/AuthContext";
import { get, put, del } from "./shared";
import StudentList from "./StudentList";
import StudentProfile from "./StudentProfile";
import StudentModal from "./StudentModal";
import useStudentSignals from "./hooks/useStudentSignals";
import { classesOf } from "../../staffMobile/components/PhoneUI";
import { firstName, idOf, pick } from "./studentView";
import "../naps/naps.css";
import "./students.css";
import { Modal, Button } from "../../components/ui";

const UNDO_MS = 10_000;

function StudentsInner() {
  const { t } = useTranslation("staff");
  const rawToast = useToast();
  // Thin adapter: every tab component in this module calls the ergonomic
  // toast.success(msg)/toast.error(msg) shape. The shared useToast() only
  // exposes show(message, type)/dismiss(id) -- this bridges the two so
  // nothing downstream needs to change.
  const toast = {
    success: (m) => rawToast.show(m, "success"),
    error:   (m) => rawToast.show(m, "error"),
    info:    (m) => rawToast.show(m, "info"),
  };
  const navigate = useNavigate();
  const location = useLocation();
  const mountedRef = useRef(true);
  const { canDo } = useAuth();

  const perm = {
    create: canDo("students", "create"),
    edit:   canDo("students", "edit"),
    delete: canDo("students", "delete"),
  };

  const [students,   setStudents  ] = useState([]);
  const [loading,    setLoading   ] = useState(true);
  const [failed,     setFailed    ] = useState(false);
  const [deskId,     setDeskId    ] = useState(null);
  const [deskTab,    setDeskTab   ] = useState("");
  const [peekId,     setPeekId    ] = useState(null);
  // Kept here so the list is as it was left when a profile closes.
  const [filters,    setFilters   ] = useState({ view: "active", cls: "", search: "" });
  const { allergies, register, reload: reloadSignals } = useStudentSignals();

  // On a phone the open child is in the address (?student=…), so the title
  // bar's Back returns to the list instead of leaving Students.
  const isMobile = useIsMobile();
  const [params, setParams] = useSearchParams();
  const selectedId = isMobile ? params.get("student") : deskId;
  function setSelectedId(id) {
    if (isMobile) setParams(id ? { student: id } : {}, { replace: !id });
    else setDeskId(id);
  }
  function openProfile(id, tab = "") {
    if (isMobile) setParams(tab ? { student: id, tab } : { student: id });
    else { setDeskTab(tab); setDeskId(id); }
  }

  const [editStudent,   setEditStudent  ] = useState(null);
  const [deleteStudent, setDeleteStudent] = useState(null);
  const [undo, setUndo] = useState(null);   // { student, name } just marked as left
  const [saving,  setSaving ] = useState(false);
  const [deleting, setDeleting] = useState(false);

  useEffect(() => { mountedRef.current = true; return () => { mountedRef.current = false; }; }, []);

  useEffect(() => {
    if (location.state?.admissionSuccess) {
      toast.success(`${location.state.admissionSuccess} admitted successfully!`);
      window.history.replaceState({}, "", location.pathname);
    }
  }, []); // eslint-disable-line

  const loadStudents = useCallback(async () => {
    setLoading(true);
    reloadSignals();
    try {
      const data = await get("/students");
      if (!mountedRef.current) return;
      setStudents(Array.isArray(data) ? data : []);
      setFailed(false);
    } catch { setFailed(true); toast.error("Failed to load students."); }
    finally { if (mountedRef.current) setLoading(false); }
  }, []); // eslint-disable-line

  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [undo]);

  // Everything recorded stays; the child only leaves the day's lists.
  async function setStatus(student, status) {
    try {
      const res = await put(`/update-student/${idOf(student)}`, { status });
      if (!res.success) throw new Error(res.message);
      await loadStudents();
      return true;
    } catch { toast.error(t("students.notChanged")); return false; }
  }
  async function markLeft(student) {
    if (await setStatus(student, "Alumni")) { setPeekId(null); setUndo({ student, name: firstName(student) }); }
  }
  async function undoLeft() {
    setUndo(null);
    await setStatus(undo.student, "Active");
  }
  async function bringBack(student) {
    if (await setStatus(student, "Active")) { setPeekId(null); toast.success(t("students.isBack", { name: firstName(student) })); }
  }

  useEffect(() => { loadStudents(); }, []); // eslint-disable-line

  const handleEdit = async (formData) => {
    if (!editStudent) return;
    setSaving(true);
    try {
      const res = await put(`/update-student/${editStudent.Student_ID}`, formData);
      if (res.success) { toast.success("Updated!"); setEditStudent(null); await loadStudents(); }
      else toast.error(res.message || "Failed.");
    } catch (e) { toast.error(e.message || "Error."); }
    finally { if (mountedRef.current) setSaving(false); }
  };

  const handleDelete = async () => {
    if (!deleteStudent) return;
    setDeleting(true);
    try {
      const res = await del(`/delete-student/${deleteStudent.Student_ID}`);
      if (res.success) {
        toast.success(`${deleteStudent.Student_Name} removed.`);
        setDeleteStudent(null);
        if (selectedId === deleteStudent.Student_ID) setSelectedId(null);
        await loadStudents();
      } else toast.error(res.message || "Failed.");
    } catch (e) { toast.error(e.message || "Error."); }
    finally { if (mountedRef.current) setDeleting(false); }
  };

  const selectedStudentObj = students.find(s => idOf(s) === selectedId);
  const { rows, counts } = useMemo(() => pick(students, allergies, filters), [students, allergies, filters]);
  const changeFilters = patch => { setFilters(f => ({ ...f, ...patch })); setPeekId(null); };
  const list = {
    loading, failed, onRetry: loadStudents, rows, counts, classes: classesOf(students), filters, onFilters: changeFilters,
    allergies, register, onAdd: perm.create ? () => navigate("/students/new") : null,
  };
  const actions = {
    onEdit: perm.edit ? setEditStudent : null, onDelete: perm.delete ? setDeleteStudent : null,
    onMarkLeft: markLeft, onBringBack: bringBack,
  };

  return (
    <div style={isMobile || !selectedId ? undefined : { display: "flex", height: "100%", minHeight: 0, background: "var(--yd-bg-sunken)", overflow: "hidden" }}>

      {editStudent && (
        <StudentModal student={editStudent} onSave={handleEdit} onClose={() => setEditStudent(null)} saving={saving} />
      )}

      {deleteStudent && (
        <Modal
          isOpen
          onClose={() => setDeleteStudent(null)}
          title={t("students.deleteTitle", { name: deleteStudent.Student_Name })}
          size="default"
          footer={
            <>
              <Button variant="outline" onClick={() => setDeleteStudent(null)}>{t("common:actions.cancel")}</Button>
              <Button variant="danger" onClick={handleDelete} loading={deleting}>{t("students.deleteNow")}</Button>
            </>
          }
        >
          <p style={{ fontSize: 14, color: "var(--yd-text)" }}>{t("students.deleteWarning")}</p>
        </Modal>
      )}

      {undo && (
        <div className="nt-undo st-float" role="status">
          <span>{t("students.markedLeft", { name: undo.name })}</span>
          <button onClick={undoLeft}>{t("naps.undo")}</button>
        </div>
      )}

      <div className={isMobile && selectedStudentObj ? "pu" : undefined} style={isMobile || !selectedId ? undefined : { flex: 1, minWidth: 0, overflow: "hidden" }}>
        {isMobile && (!selectedId || !selectedStudentObj) ? (
          <PhoneStudents {...list} onOpen={openProfile} />
        ) : selectedId ? (
          <StudentProfile
            studentId={selectedId}
            students={students}
            onEdit={() => setEditStudent(selectedStudentObj)}
            onDelete={() => setDeleteStudent(selectedStudentObj)}
            onRefresh={loadStudents}
            toast={toast}
            canEdit={perm.edit}
            canDelete={perm.delete}
            onMarkLeft={perm.edit ? markLeft : null}
            onBringBack={perm.edit ? bringBack : null}
            initialTab={deskTab}
            onBack={isMobile ? null : () => setSelectedId(null)}
          />
        ) : (
          <StudentList
            {...list} {...actions}
            peek={students.find(s => idOf(s) === peekId) || null} onPeek={setPeekId} onOpen={openProfile}
          />
        )}
      </div>
    </div>
  );
}

export default function Students() {
  return (
    <ToastProvider>
      <StudentsInner />
    </ToastProvider>
  );
}
