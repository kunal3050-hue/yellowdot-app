/**
 * PickupAuthorization.jsx — Authorized Pickup Persons Management
 * ─────────────────────────────────────────────────────────────────
 *
 * Layout: sidebar (student list) + main content (pickup persons)
 * Features: add, edit, delete authorized pickup persons per student
 * Photo: file upload → compressed 150×150 JPEG base64 (≤15KB)
 * ─────────────────────────────────────────────────────────────────
 */

import { useState, useEffect, useRef, useCallback } from "react";
import { useSearchParams } from "react-router-dom";
import { CameraOff, Pencil, Phone, Plus, Search, ShieldAlert, Trash2, UserX, X } from "lucide-react";
import pickupAuthorizationService, { pickupError } from "../services/pickupAuthorizationService";
import { api } from "../services/authService";
import { useAuth } from "../contexts/AuthContext";
import { useIsMobile } from "../hooks/useIsMobile";
import { classesOf } from "../staffMobile/components/PhoneUI";
import { PhoneAdults, PhoneChildren } from "../staffMobile/screens/PhonePickupPeople";
import ChildFace from "../components/ui/ChildFace";
import { Trans, useTranslation } from "react-i18next";

const GRID  = "grid grid-cols-[repeat(auto-fill,minmax(min(100%,320px),1fr))] gap-5";
const LABEL = "block text-xs font-bold text-gray-600 uppercase tracking-wider mb-1.5";
const RELATIONS = ["Father","Mother","Grandmother","Grandfather","Uncle","Aunt","Driver","Guardian","Other"];

// ── Image compression ─────────────────────────────────────────────
// Compress uploaded photo to 150×150 JPEG at 0.7 quality (≤15KB)
function compressPhoto(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      const img = new Image();
      img.onload = () => {
        const W = 150, H = 150;
        const canvas = document.createElement("canvas");
        canvas.width  = W;
        canvas.height = H;
        const ctx = canvas.getContext("2d");
        // Cover crop (center)
        const scale = Math.max(W / img.width, H / img.height);
        const sw    = W / scale;
        const sh    = H / scale;
        const sx    = (img.width  - sw) / 2;
        const sy    = (img.height - sh) / 2;
        ctx.drawImage(img, sx, sy, sw, sh, 0, 0, W, H);
        resolve(canvas.toDataURL("image/jpeg", 0.70));
      };
      img.onerror = reject;
      img.src = e.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

// ── Avatar initials ───────────────────────────────────────────────
function initials(name) {
  return (name || "?").split(" ").map(w => w[0]).slice(0, 2).join("").toUpperCase();
}

// ── useToast ──────────────────────────────────────────────────────
function useToast() {
  const [toasts, setToasts] = useState([]);
  const add = useCallback((type, msg) => {
    const id = Date.now() + Math.random();
    setToasts(t => [...t, { id, type, msg }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 4_500);
  }, []);
  return {
    toasts,
    success: useCallback(m => add("success", m), [add]),
    error:   useCallback(m => add("error",   m), [add]),
    info:    useCallback(m => add("info",    m), [add]),
    dismiss: useCallback(id => setToasts(t => t.filter(x => x.id !== id)), []),
  };
}

function ToastStack({ toasts, onDismiss }) {
  const bg   = { success:"bg-emerald-600", error:"bg-rose-600", info:"bg-sky-700" };
  const icon = { success:"✅", error:"❌", info:"ℹ️" };
  return (
    <div className="fixed bottom-5 right-5 z-[200] flex flex-col gap-2 w-80 pointer-events-none">
      {toasts.map(t => (
        <div key={t.id}
          className={`flex items-center gap-3 px-4 py-3 rounded-2xl shadow-2xl text-sm font-semibold
                      text-white pointer-events-auto ${bg[t.type]}`}>
          <span>{icon[t.type]}</span>
          <span className="flex-1 leading-snug">{t.msg}</span>
          <button onClick={() => onDismiss(t.id)}
            className="w-5 h-5 flex items-center justify-center rounded-full bg-white/20 font-bold shrink-0">×</button>
        </div>
      ))}
    </div>
  );
}

function useEscape(onClose) {
  useEffect(() => {
    const onKey = e => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
}

// ── Add / Edit Modal ──────────────────────────────────────────────
function PersonModal({ student, person, onSave, onClose, saving }) {
  const { t } = useTranslation("staff");
  useEscape(onClose);
  const isEdit = !!person?.entryId;
  const fileInputRef = useRef(null);
  // A parent's name and relation come from the child's record; the server
  // refuses anything else, so the form does not offer it.
  const locked     = isEdit && (person.isParent || person.isProtected);
  const recordName = (locked && { Father: student?.father, Mother: student?.mother }[person.relation] || "").trim();

  const [form, setForm] = useState({
    pickupName: person?.pickupName || "",
    relation:   person?.relation   || "Father",
    mobile:     person?.mobile     || "",
    photoUrl:   person?.photoUrl   || "",
    emergency:  person?.emergency  || false,
  });
  const [photoPreview,  setPhotoPreview ] = useState(person?.photoUrl || "");
  const [photoLoading,  setPhotoLoading ] = useState(false);
  const [errors,        setErrors       ] = useState({});

  function set(field, val) {
    setForm(f => ({ ...f, [field]: val }));
    setErrors(e => ({ ...e, [field]: "" }));
  }

  async function handleFileChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setErrors(er => ({ ...er, photo: t("pickup.imageOnly") }));
      return;
    }
    setPhotoLoading(true);
    try {
      const compressed = await compressPhoto(file);
      setPhotoPreview(compressed);
      setForm(f => ({ ...f, photoUrl: compressed }));
      setErrors(er => ({ ...er, photo:"" }));
    } catch {
      setErrors(er => ({ ...er, photo: t("pickup.imageFailed") }));
    } finally {
      setPhotoLoading(false);
    }
  }

  function validate() {
    const e = {};
    if (!form.pickupName.trim()) e.pickupName = t("pickup.errName");
    if (!form.relation)          e.relation   = t("pickup.errRelation");
    if (form.mobile && !/^\d{10}$/.test(form.mobile.replace(/\s/g,"")))
      e.mobile = t("pickup.errMobile");
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  function handleSubmit(e) {
    e.preventDefault();
    if (!validate()) return;
    onSave({ ...form, pickupName: form.pickupName.trim() });
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="pickup-form-title" className="yd-sheet-modal fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm px-4">
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md max-h-[95vh] overflow-y-auto">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-5 border-b border-gray-100">
          <div>
            <h2 id="pickup-form-title" className="text-xl font-black text-gray-900">
              {isEdit ? t("pickup.editTitle") : t("pickup.addTitle")}
            </h2>
            <p className="text-sm text-gray-500 mt-0.5">
              <Trans t={t} i18nKey="pickup.forChild" values={{ name: student?.name }} components={{ b: <span className="font-semibold text-yd-navy" /> }} />
            </p>
          </div>
          <button onClick={onClose} aria-label={t("form.cancel")} className="w-9 h-9 rounded-full bg-gray-100 flex items-center justify-center text-gray-600 hover:bg-gray-200 transition-colors"><X size={16}/></button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-5">
          {/* Photo upload */}
          <div className="flex flex-col items-center gap-3">
            <div className="relative">
              {photoPreview ? (
                <img src={photoPreview} alt={t("pickup.photoAlt")}
                  className="w-24 h-24 rounded-2xl object-cover border-4 border-yd-navy/20 shadow-lg"/>
              ) : (
                <div className="w-24 h-24 rounded-2xl bg-gradient-to-br from-blue-100 to-indigo-100
                                flex items-center justify-center border-4 border-yd-navy/10 shadow-inner">
                  <span className="text-3xl font-black text-yd-navy/40">
                    {initials(form.pickupName || "?")}
                  </span>
                </div>
              )}
              {photoLoading && (
                <div className="absolute inset-0 rounded-2xl bg-white/80 flex items-center justify-center">
                  <div className="w-6 h-6 border-3 border-yd-navy border-t-transparent rounded-full animate-spin"/>
                </div>
              )}
            </div>
            <button type="button" onClick={() => fileInputRef.current?.click()}
              className="flex items-center gap-1.5 px-4 py-2 text-sm font-semibold text-yd-navy
                         bg-blue-50 hover:bg-blue-100 rounded-xl transition-colors border border-blue-200">
              {photoPreview ? t("pickup.changePhoto") : t("pickup.uploadPhoto")}
            </button>
            <input ref={fileInputRef} type="file" accept="image/*"
              className="hidden" onChange={handleFileChange}/>
            {errors.photo && <p className="text-xs text-rose-500 font-medium">{errors.photo}</p>}
          </div>

          {locked ? (
            <div className="rounded-xl bg-gray-50 border border-gray-200 px-4 py-3">
              <p className="text-sm font-bold text-gray-900">{form.pickupName}</p>
              <p className="text-sm text-gray-600">{t(`pickup.relations.${person.relation}`, person.relation)}</p>
              <p className="text-xs text-gray-600 mt-2">{t("pickup.parentLocked")}</p>
              {recordName && recordName !== form.pickupName && (
                <button type="button" onClick={() => set("pickupName", recordName)}
                  className="mt-2 text-sm font-bold text-yd-navy underline underline-offset-2">
                  {t("pickup.useRecordName", { name: recordName })}
                </button>
              )}
            </div>
          ) : (<>
          {/* Name */}
          <div>
            <label htmlFor="pickup-name" className={LABEL}>{t("pickup.fullName")}</label>
            <input id="pickup-name" value={form.pickupName} onChange={e => set("pickupName", e.target.value)}
              placeholder={t("pickup.namePh")}
              className={`w-full border rounded-xl px-4 py-2.5 text-sm font-medium text-gray-800
                         focus:outline-none focus:ring-2 focus:ring-yd-navy/30 focus:border-yd-navy
                         ${errors.pickupName ? "border-rose-400 bg-rose-50" : "border-gray-200"}`}/>
            {errors.pickupName && <p className="text-xs text-rose-600 mt-1">{errors.pickupName}</p>}
          </div>

          {/* Relation */}
          <div role="group" aria-labelledby="pickup-relation">
            <p id="pickup-relation" className={LABEL}>{t("pickup.relation")}</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
              {RELATIONS.map(r => (
                <button key={r} type="button" onClick={() => set("relation", r)} aria-pressed={form.relation === r}
                  className={`py-2 rounded-xl text-xs font-bold border transition-all
                    ${form.relation === r
                      ? "bg-yd-yellow text-yd-navy border-yd-yellow shadow-md"
                      : "bg-gray-50 text-gray-700 border-gray-200 hover:border-gray-400"}`}>
                  {t(`pickup.relations.${r}`)}
                </button>
              ))}
            </div>
            {errors.relation && <p className="text-xs text-rose-600 mt-1">{errors.relation}</p>}
          </div>
          </>)}

          {/* Mobile */}
          <div>
            <label htmlFor="pickup-mobile" className={LABEL}>{t("pickup.mobileLabel")}</label>
            <input id="pickup-mobile" type="tel" inputMode="numeric" value={form.mobile} onChange={e => set("mobile", e.target.value.replace(/\D/g,"").slice(0,10))}
              placeholder={t("pickup.mobilePh")}
              className={`w-full border rounded-xl px-4 py-2.5 text-sm font-medium text-gray-800
                         focus:outline-none focus:ring-2 focus:ring-yd-navy/30 focus:border-yd-navy
                         ${errors.mobile ? "border-rose-400 bg-rose-50" : "border-gray-200"}`}/>
            {errors.mobile && <p className="text-xs text-rose-500 mt-1">{errors.mobile}</p>}
          </div>

          <label className="flex items-center gap-2.5 text-sm font-semibold text-gray-800 cursor-pointer">
            <input type="checkbox" checked={form.emergency} onChange={e => set("emergency", e.target.checked)}
              className="w-4 h-4 accent-yd-navy"/>
            {t("pickup.emergency")}
          </label>

          {/* Actions */}
          <div className="flex gap-3 pt-2">
            <button type="button" onClick={onClose}
              className="flex-1 py-3 rounded-xl border border-gray-200 text-gray-600 font-bold text-sm hover:bg-gray-50 transition-colors">
              {t("form.cancel")}
            </button>
            <button type="submit" disabled={saving || photoLoading}
              className="flex-1 py-3 rounded-xl bg-yd-yellow text-yd-navy font-black text-sm
                         hover:bg-yd-yellow-dark transition-colors disabled:opacity-60 disabled:cursor-not-allowed
                         shadow-yd flex items-center justify-center gap-2">
              {saving ? (
                <>
                  <div className="w-4 h-4 border-2 border-yd-navy/30 border-t-yd-navy rounded-full animate-spin"/>
                  {t("pickup.saving")}
                </>
              ) : (
                isEdit ? t("pickup.update") : t("pickup.addPersonBtn")
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

// ── Confirm (remove, stop pickup, allow pickup) ───────────────────
function ConfirmModal({ title, body, confirmLabel, danger, busy, onConfirm, onClose }) {
  const { t } = useTranslation("staff");
  useEscape(onClose);
  return (
    <div role="alertdialog" aria-modal="true" aria-labelledby="pickup-confirm-title"
      className="yd-sheet-modal fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm px-4">
      <div className="bg-white rounded-3xl shadow-2xl w-full max-w-sm p-7">
        <h2 id="pickup-confirm-title" className="text-lg font-black text-gray-900 mb-2">{title}</h2>
        <p className="text-gray-600 text-sm mb-6 leading-relaxed">{body}</p>
        <div className="flex gap-3">
          <button onClick={onClose} autoFocus
            className="flex-1 py-3 rounded-xl border border-gray-200 text-gray-700 font-bold text-sm hover:bg-gray-50">
            {t("form.cancel")}
          </button>
          <button onClick={onConfirm} disabled={busy}
            className={`flex-1 py-3 rounded-xl font-black text-sm transition-colors disabled:opacity-60
              ${danger ? "bg-rose-600 hover:bg-rose-700 text-white" : "bg-yd-yellow hover:bg-yd-yellow-dark text-yd-navy"}`}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

// ── Pickup Person Card (desktop) ──────────────────────────────────
function PersonCard({ person, onEdit, onToggle, onDelete }) {
  const allowed = person.status === "Active";
  const action  = "flex items-center justify-center gap-1.5 px-3 py-2 text-sm font-bold rounded-xl border border-gray-200 transition-colors";

  return (
    <div className={`flex flex-col rounded-2xl border shadow-sm p-5 ${allowed ? "bg-white border-gray-200" : "bg-gray-50 border-gray-300"}`}>
      <div className="flex items-start gap-4">
        {person.photoUrl ? (
          <img src={person.photoUrl} alt={person.pickupName}
            className={`w-20 h-20 flex-shrink-0 rounded-2xl object-cover border border-gray-200 ${allowed ? "" : "grayscale"}`}/>
        ) : (
          <div className="w-20 h-20 flex-shrink-0 rounded-2xl flex items-center justify-center bg-gray-100 border border-gray-200">
            <span className="text-xl font-black text-gray-500">{initials(person.pickupName)}</span>
          </div>
        )}

        <div className="flex-1 min-w-0">
          <h3 className="font-black text-gray-900 text-base leading-tight break-words">{person.pickupName}</h3>
          <p className="text-sm text-gray-600 mt-0.5">
            {person.relation}{person.emergency && " · Emergency contact"}
          </p>
          {person.mobile ? (
            <a href={`tel:${person.mobile}`}
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-yd-navy hover:underline mt-1">
              <Phone size={14} aria-hidden="true"/>{person.mobile}
            </a>
          ) : <p className="text-sm text-gray-600 mt-1">No mobile number</p>}
          {!allowed && (
            <p className="flex items-center gap-1.5 text-sm font-bold text-rose-700 mt-1.5">
              <ShieldAlert size={14} aria-hidden="true"/>Not allowed to collect
            </p>
          )}
          {allowed && !person.photoUrl && (
            <p className="flex items-center gap-1.5 text-sm font-semibold text-amber-800 mt-1.5">
              <CameraOff size={14} aria-hidden="true"/>No photo
            </p>
          )}
        </div>
      </div>

      {(onEdit || onDelete) && (
        <div className="flex gap-2 pt-4 mt-auto">
          {onEdit && (
            <button onClick={() => onEdit(person)} className={`${action} flex-1 text-gray-800 hover:bg-gray-100`}>
              <Pencil size={14} aria-hidden="true"/>Edit
            </button>
          )}
          {onToggle && (
            <button onClick={() => onToggle(person)}
              className={`${action} flex-1 whitespace-nowrap ${allowed ? "text-rose-700 hover:bg-rose-50" : "text-emerald-800 hover:bg-emerald-50"}`}>
              {allowed ? "Stop pickup" : "Allow pickup"}
            </button>
          )}
          {/* A parent is never removed, only stopped. */}
          {onDelete && !person.isProtected && (
            <button onClick={() => onDelete(person)} aria-label={`Remove ${person.pickupName}`} title="Remove"
              className={`${action} text-rose-700 hover:bg-rose-50`}>
              <Trash2 size={16} aria-hidden="true"/>
            </button>
          )}
        </div>
      )}
    </div>
  );
}

function LoadFailed({ children, onRetry }) {
  return (
    <div role="alert" className="flex flex-col items-center justify-center text-center py-16 px-4">
      <p className="text-base font-bold text-gray-900 mb-1">{children}</p>
      <p className="text-sm text-gray-600 mb-5">Check the internet connection and try again.</p>
      <button onClick={onRetry} className="px-5 py-2.5 rounded-xl bg-yd-yellow text-yd-navy font-bold text-sm hover:bg-yd-yellow-dark">
        Try again
      </button>
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════
// Main — PickupAuthorization Page
// ═══════════════════════════════════════════════════════════════════
export default function PickupAuthorization() {
  const toast     = useToast();
  const { t } = useTranslation("staff");
  const { canDo } = useAuth();
  const perm = {
    create:  canDo("pickup_auth", "create"),
    edit:    canDo("pickup_auth", "edit"),
    approve: canDo("pickup_auth", "approve"),
  };
  const mountedRef = useRef(true);

  // Students
  const [students,        setStudents       ] = useState([]);
  const [studentsLoading, setStudentsLoading] = useState(true);
  const [studentsFailed,  setStudentsFailed ] = useState(false);
  const [studentSearch,   setStudentSearch  ] = useState("");
  const [classFilter,     setClassFilter    ] = useState("");
  // Per child: { active, noPhoto }. Null until it loads, or if it fails.
  const [summary,         setSummary        ] = useState(null);
  const [deskId,          setDeskId         ] = useState(null);

  // On a phone the child is in the address (?student=…), so the list and one
  // child's people are two screens and Back goes from one to the other.
  const isMobile = useIsMobile();
  const [params, setParams] = useSearchParams();
  const chosenId = isMobile ? params.get("student") : deskId;
  const chosen   = students.find(s => String(s.Student_ID || s.id) === String(chosenId));
  const selectedStudent = !chosen ? null : {
    id:     chosen.Student_ID || chosen.id,
    name:   chosen.Student_Name || chosen.name,
    cls:    chosen.Class || chosen.class,
    father: chosen.Father_Name,
    mother: chosen.Mother_Name,
  };
  const selectedId = selectedStudent?.id;

  // Pickup persons
  const [persons,        setPersons       ] = useState([]);
  const [personsLoading, setPersonsLoading] = useState(false);
  const [personsFailed,  setPersonsFailed ] = useState(false);

  // Modal state
  const [modalOpen,   setModalOpen  ] = useState(false);
  const [editPerson,  setEditPerson ] = useState(null);
  const [deletePerson,setDeletePerson]= useState(null);
  const [togglePerson,setTogglePerson]= useState(null);
  const [toggling,    setToggling   ] = useState(false);
  const [saving,      setSaving     ] = useState(false);
  const [deleting,    setDeleting   ] = useState(false);

  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // ── Load students ───────────────────────────────────────────────
  const loadStudents = useCallback(() => {
    api.get("/students")
      .then(r => r.data)
      .then(data => {
        if (!mountedRef.current) return;
        const list = (Array.isArray(data) ? data : []).filter(
          s => (s.Status || s.status || "Active") === "Active"
        );
        setStudents(list);
        if (list.length > 0) setDeskId(id => id ?? (list[0].Student_ID || list[0].id));
      })
      .catch(() => { if (mountedRef.current) setStudentsFailed(true); })
      .finally(() => { if (mountedRef.current) setStudentsLoading(false); });
  }, []);

  useEffect(() => { loadStudents(); }, [loadStudents]);
  const retryStudents = () => { setStudentsLoading(true); setStudentsFailed(false); loadStudents(); };

  useEffect(() => {
    if (isMobile) return;
    pickupAuthorizationService.getSummary()
      .then(r => { if (mountedRef.current) setSummary(prev => ({ ...r.summary, ...prev })); })
      .catch(() => {});   // the list still works without the photo marks
  }, [isMobile]);

  // ── Load pickup persons for selected student ────────────────────
  const wantedRef = useRef(null);
  const loadPersons = useCallback(async (studentId) => {
    // Never leave one child's people on screen under another child's name.
    if (wantedRef.current !== studentId) setPersons([]);
    wantedRef.current = studentId;
    setPersonsFailed(false);
    if (!studentId) return;
    setPersonsLoading(true);
    try {
      const result = await pickupAuthorizationService.getPersons({ studentId });
      if (!mountedRef.current) return;
      const people = result.entries || [];
      const active = people.filter(p => p.status === "Active");
      setSummary(prev => ({ ...prev, [studentId]: { active: active.length, noPhoto: active.filter(p => !p.photoUrl).length } }));
      if (wantedRef.current === studentId) setPersons(people);
    } catch {
      // Must not look like an empty list: "nobody may collect" is a different fact.
      if (mountedRef.current && wantedRef.current === studentId) { setPersons([]); setPersonsFailed(true); }
    } finally {
      if (mountedRef.current && wantedRef.current === studentId) setPersonsLoading(false);
    }
  }, []);

  useEffect(() => {
    loadPersons(selectedId);
  }, [selectedId, loadPersons]);

  // ── Filtered student list ───────────────────────────────────────
  const filteredStudents = students.filter(s => {
    const q = studentSearch.trim().toLowerCase();
    if (!q) return true;
    const name = (s.Student_Name || s.name || "").toLowerCase();
    const id   = (s.Student_ID   || s.id   || "").toLowerCase();
    const cls  = (s.Class        || s.class|| "").toLowerCase();
    return name.includes(q) || id.includes(q) || cls.includes(q);
  });

  // ── Save (add/edit) ─────────────────────────────────────────────
  const handleSave = async (formData) => {
    if (!selectedStudent) return;
    setSaving(true);
    try {
      if (editPerson?.entryId) {
        // Update
        await pickupAuthorizationService.updatePerson(editPerson.entryId, formData);
        toast.success(t("pickup.updated", { name: formData.pickupName }));
      } else {
        // Create
        await pickupAuthorizationService.addPerson({
          studentId:   selectedStudent.id,
          studentName: selectedStudent.name,
          ...formData,
        });
        toast.success(t("pickup.added", { name: formData.pickupName }));
      }
      setModalOpen(false);
      setEditPerson(null);
      await loadPersons(selectedStudent.id);
    } catch (e) {
      toast.error(pickupError(e, t("pickup.saveFailed")));
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  };

  // ── Delete ──────────────────────────────────────────────────────
  const handleDelete = async () => {
    if (!deletePerson) return;
    // Guard: protected records cannot be deleted
    if (deletePerson.isProtected) {
      toast.error(t("pickup.protectedNote"));
      setDeletePerson(null);
      return;
    }
    setDeleting(true);
    try {
      await pickupAuthorizationService.deletePerson(deletePerson.entryId);
      toast.success(t("pickup.removed", { name: deletePerson.pickupName }));
      setDeletePerson(null);
      await loadPersons(selectedStudent?.id);
    } catch (e) {
      const code = e?.response?.data?.code || e?.code;
      if (code === "PROTECTED_RECORD") {
        toast.error(t("pickup.protectedErr"));
      } else {
        toast.error(pickupError(e, t("pickup.removeFailed")));
      }
    } finally {
      if (mountedRef.current) setDeleting(false);
    }
  };

  // ── Stop / allow pickup ─────────────────────────────────────────
  const handleToggle = async () => {
    const stopping = togglePerson.status === "Active";
    setToggling(true);
    try {
      await pickupAuthorizationService.updatePerson(togglePerson.entryId, { status: stopping ? "Inactive" : "Active" });
      toast.success(t(stopping ? "pickup.stopped" : "pickup.allowed", { name: togglePerson.pickupName }));
      setTogglePerson(null);
      await loadPersons(selectedStudent?.id);
    } catch (e) {
      toast.error(pickupError(e, t("pickup.saveFailed")));
    } finally {
      if (mountedRef.current) setToggling(false);
    }
  };

  const closeForm   = useCallback(() => { setModalOpen(false); setEditPerson(null); }, []);
  const closeDelete = useCallback(() => setDeletePerson(null), []);
  const closeToggle = useCallback(() => setTogglePerson(null), []);
  const openAdd     = perm.create ? () => { setEditPerson(null); setModalOpen(true); } : null;
  const openEdit    = perm.edit   ? p => { setEditPerson(p); setModalOpen(true); } : null;
  const openToggle  = perm.edit   ? setTogglePerson : null;
  const stopping    = togglePerson?.status === "Active";

  // ── Counts ──────────────────────────────────────────────────────
  const allowedCount = persons.filter(p => p.status === "Active").length;
  const noPhotoCount = persons.filter(p => p.status === "Active" && !p.photoUrl).length;
  const stoppedCount = persons.length - allowedCount;

  const deskRows = filteredStudents.filter(s => !classFilter || (s.Class || s.class) === classFilter);
  // A child not in the summary has never been opened: the parents named on their
  // record are added then, without photos.
  const markFor = (sid, s) => {
    if (!summary) return null;
    const { active, noPhoto } = summary[sid] || { active: +!!(s.Father_Name || s.Mother_Name), noPhoto: 1 };
    if (!active) return { Icon: UserX, text: "No one can collect", color: "text-rose-700" };
    return noPhoto ? { Icon: CameraOff, text: "Adult without a photo", color: "text-amber-700" } : null;
  };

  return (
    <div className={isMobile ? undefined : "flex h-full bg-gray-50 overflow-hidden"}>
      <ToastStack toasts={toast.toasts} onDismiss={toast.dismiss}/>

      {/* Modals */}
      {modalOpen && (
        <PersonModal
          student={selectedStudent}
          person={editPerson}
          onSave={handleSave}
          onClose={closeForm}
          saving={saving}
        />
      )}
      {deletePerson && (
        <ConfirmModal
          danger busy={deleting} onConfirm={handleDelete} onClose={closeDelete}
          title={t("pickup.removeTitle")} confirmLabel={t("pickup.removeBtn")}
          body={<Trans t={t} i18nKey="pickup.removeBody" values={{ name: deletePerson.pickupName }} components={{ b: <b /> }} />}
        />
      )}
      {togglePerson && (
        <ConfirmModal
          danger={stopping} busy={toggling} onConfirm={handleToggle} onClose={closeToggle}
          title={t(stopping ? "pickup.stopTitle" : "pickup.allowTitle", { name: togglePerson.pickupName })}
          body={t(stopping ? "pickup.stopBody" : "pickup.allowBody", { child: selectedStudent?.name })}
          confirmLabel={t(stopping ? "pickup.stop" : "pickup.allow")}
        />
      )}

      {isMobile ? (selectedStudent ? (
        <PhoneAdults
          child={selectedStudent} loading={personsLoading} people={persons}
          failed={personsFailed} onRetry={() => loadPersons(selectedId)}
          onAdd={openAdd} onEdit={openEdit} onToggle={openToggle}
          onRemove={perm.approve ? setDeletePerson : null}
        />
      ) : (
        <PhoneChildren
          loading={studentsLoading} failed={studentsFailed} onRetry={retryStudents} students={filteredStudents} allStudents={students}
          search={studentSearch} onSearch={setStudentSearch}
          onOpen={id => setParams({ student: id })}
        />
      )) : (<>
      {/* -- Children ------------------------------------------------ */}
      <div className="w-[264px] flex-shrink-0 bg-white border-r border-gray-200 flex flex-col h-full">
        <div className="p-3 border-b border-gray-200 flex-shrink-0 space-y-2">
          <div className="relative">
            <Search size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500" aria-hidden="true"/>
            <input
              value={studentSearch}
              onChange={e => setStudentSearch(e.target.value)}
              placeholder="Search name or ID" aria-label="Search children"
              className="w-full text-sm border border-gray-300 rounded-xl pl-9 pr-3 py-2 text-gray-800
                         focus:outline-none focus:ring-2 focus:ring-yd-navy/20 focus:border-yd-navy"/>
          </div>
          <select value={classFilter} onChange={e => setClassFilter(e.target.value)} aria-label="Class"
            className="w-full text-sm border border-gray-300 rounded-xl px-3 py-2 text-gray-800 bg-white
                       focus:outline-none focus:ring-2 focus:ring-yd-navy/20 focus:border-yd-navy">
            <option value="">All classes</option>
            {classesOf(students).map(cl => <option key={cl} value={cl}>{cl}</option>)}
          </select>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
          {studentsLoading ? (
            [...Array(5)].map((_, i) => (
              <div key={i} className="h-12 rounded-xl bg-gray-100 animate-pulse mx-1 mb-1"/>
            ))
          ) : studentsFailed ? (
            <LoadFailed onRetry={retryStudents}>Couldn't load the children</LoadFailed>
          ) : deskRows.length === 0 ? (
            <p className="text-center text-gray-600 text-sm py-8">No children found.</p>
          ) : deskRows.map(s => {
            const sid  = s.Student_ID || s.id;
            const name = s.Student_Name || s.name;
            const sel  = selectedId === sid;
            const mark = markFor(sid, s);
            return (
              <button key={sid} onClick={() => setDeskId(sid)} aria-current={sel || undefined}
                className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-xl text-left transition-colors
                  ${sel ? "bg-yd-yellow" : "hover:bg-gray-100"}`}>
                <div className={`w-9 h-9 rounded-lg flex items-center justify-center text-xs font-black flex-shrink-0 text-yd-navy
                  ${sel ? "bg-white/40" : "bg-gray-100"}`}>
                  <ChildFace photo={s.Profile_Image}>{initials(name)}</ChildFace>
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-bold truncate text-gray-900" title={name}>{name}</p>
                  <p className={`text-xs truncate ${sel ? "text-yd-navy" : "text-gray-600"}`}>{s.Class || s.class} · {sid}</p>
                </div>
                {mark && (
                  <span title={mark.text} className={`relative flex-shrink-0 ${sel ? "text-yd-navy" : mark.color}`}>
                    <mark.Icon size={15} aria-hidden="true"/><span className="sr-only">{mark.text}</span>
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      {/* ── Who can collect this child ───────────────────────────── */}
      <div className="flex-1 min-w-0 flex flex-col overflow-hidden">
        <div className="bg-white border-b border-gray-200 px-8 py-5 flex items-center justify-between gap-4 flex-shrink-0">
          <div className="min-w-0">
            <h2 className="text-2xl font-black text-gray-900 truncate">
              {selectedStudent ? `Who can collect ${selectedStudent.name}` : "Pickup Authorization"}
            </h2>
            {selectedStudent && (
              <p className="text-gray-600 text-sm mt-0.5">
                {selectedStudent.cls} · {selectedStudent.id}
                {!personsLoading && !personsFailed && persons.length > 0 && (<>
                  {" · "}<b className="text-gray-900">{allowedCount} can collect</b>
                  {noPhotoCount > 0 && <span className="font-semibold text-amber-800"> · {noPhotoCount} without a photo</span>}
                  {stoppedCount > 0 && <span className="font-semibold text-rose-700"> · {stoppedCount} not allowed</span>}
                </>)}
              </p>
            )}
          </div>
          {selectedStudent && openAdd && (
            <button onClick={openAdd}
              className="flex flex-shrink-0 items-center gap-2 px-5 py-2.5 bg-yd-yellow text-yd-navy font-bold text-sm
                         rounded-xl hover:bg-yd-yellow-dark transition-colors shadow-yd">
              <Plus size={16} aria-hidden="true"/>Add person
            </button>
          )}
        </div>

        <div className="flex-1 overflow-y-auto p-8">
          {!selectedStudent ? (
            !studentsLoading && !studentsFailed && <p className="text-center text-gray-600 text-sm py-16">Choose a child to see who can collect them.</p>
          ) : personsFailed ? (
            <LoadFailed onRetry={() => loadPersons(selectedId)}>{`Couldn't load who can collect ${selectedStudent.name}`}</LoadFailed>
          ) : personsLoading && persons.length === 0 ? (
            <div className={GRID}>
              {[...Array(2)].map((_, i) => (
                <div key={i} className="h-44 rounded-2xl bg-white border border-gray-200 animate-pulse"/>
              ))}
            </div>
          ) : persons.length === 0 ? (
            <div className="text-center py-16">
              <h3 className="text-lg font-black text-gray-900 mb-1">No one can collect {selectedStudent.name} yet</h3>
              <p className="text-gray-600 text-sm">
                {openAdd ? "Use Add person to list the adults who may collect them." : "Ask an admin to add the adults who may collect them."}
              </p>
            </div>
          ) : (
            <div className={GRID}>
              {persons.map(person => (
                <PersonCard key={person.entryId} person={person}
                  onEdit={openEdit} onToggle={openToggle} onDelete={perm.approve ? setDeletePerson : null}/>
              ))}
            </div>
          )}
        </div>
      </div>
      </>)}
    </div>
  );
}
