/**
 * StudentModal.jsx — Add / Edit student form
 * Same fields, validation, and submit contract as the original inline
 * modal in Students.jsx — rebuilt on the shared Modal/Input/Select/
 * FormGrid/Tabs primitives instead of ad-hoc Tailwind markup.
 */
import { useRef, useState } from "react";
import { Camera } from "lucide-react";
import { Modal, Button, Input, Select, FormGrid, Field } from "../../components/ui";
import { compressImage, initials, CLASSES, GENDERS, CENTERS, STATUSES } from "./shared";
import { useTranslation } from "react-i18next";

export default function StudentModal({ student, onSave, onClose, saving }) {
  const { t } = useTranslation("staff");
  const isEdit = !!student?.Student_ID;
  const photoRef = useRef(null);
  const [tab, setTab] = useState("basic");

  const [form, setForm] = useState({
    student_name:    student?.Student_Name    || "",
    dob:             student?.DOB             || "",
    class:           student?.Class           || "",
    gender:          student?.Gender          || "",
    center:          student?.Center          || "",
    join_date:       student?.Admission_Date  || "",
    status:          student?.Status          || "Active",
    father_name:     student?.Father_Name     || "",
    father_whatsapp: student?.Father_WhatsApp || "",
    father_email:    student?.Father_Email    || "",
    mother_name:     student?.Mother_Name     || "",
    mother_whatsapp: student?.Mother_WhatsApp || "",
    mother_email:    student?.Mother_Email    || "",
  });
  const [photoPreview, setPhotoPreview] = useState(student?.Profile_Image || "");
  const [photoBase64,  setPhotoBase64 ] = useState(null);
  const [photoLoading, setPhotoLoading] = useState(false);
  const [errors,       setErrors      ] = useState({});

  const set = (k, v) => { setForm(f => ({ ...f, [k]: v })); setErrors(e => ({ ...e, [k]: "" })); };

  async function handlePhoto(e) {
    const file = e.target.files?.[0];
    if (!file || !file.type.startsWith("image/")) return;
    setPhotoLoading(true);
    try {
      const b64 = await compressImage(file, 200, 200, 0.72);
      setPhotoPreview(b64);
      setPhotoBase64(b64);
    } finally { setPhotoLoading(false); }
  }

  function validate() {
    const e = {};
    if (!form.student_name.trim()) e.student_name = t("studentForm.errName");
    if (!form.class)               e.class = t("studentForm.errClass");
    if (!form.gender)              e.gender = t("studentForm.errGender");
    if (form.father_whatsapp && !/^\d{10}$/.test(form.father_whatsapp)) e.father_whatsapp = t("studentForm.err10");
    if (form.mother_whatsapp && !/^\d{10}$/.test(form.mother_whatsapp)) e.mother_whatsapp = t("studentForm.err10");
    setErrors(e);
    return !Object.keys(e).length;
  }

  function handleSubmit(ev) {
    ev?.preventDefault();
    if (!validate()) return;
    onSave({ ...form, student_name: form.student_name.trim(), ...(photoBase64 ? { profile_image: photoBase64 } : {}) });
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={isEdit ? t("studentForm.editTitle") : t("studentForm.addTitle")}
      size="wide"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>{t("form.cancel")}</Button>
          <Button variant="primary" onClick={handleSubmit} loading={saving}>
            {isEdit ? t("studentForm.update") : t("studentForm.add")}
          </Button>
        </>
      }
    >
      {isEdit && <p style={{ fontSize: 12, color: "var(--yd-text-muted)", marginTop: -8, marginBottom: 12 }}>ID: {student.Student_ID}</p>}

      {/* Photo + tabs */}
      <div style={{ display: "flex", alignItems: "center", gap: 16, paddingBottom: 16, marginBottom: 16, borderBottom: "1px solid var(--yd-border-light)" }}>
        <div style={{ position: "relative", flexShrink: 0 }}>
          {photoPreview
            ? <img src={photoPreview} alt="" style={{ width: 56, height: 56, borderRadius: 12, objectFit: "cover", border: "2px solid var(--yd-border)" }} />
            : <div style={{ width: 56, height: 56, borderRadius: 12, background: "var(--yd-yellow-light)", display: "flex", alignItems: "center", justifyContent: "center", fontSize: 20, fontWeight: 800, color: "var(--yd-charcoal)" }}>
                {initials(form.student_name)}
              </div>
          }
          {photoLoading && (
            <div style={{ position: "absolute", inset: 0, borderRadius: 12, background: "rgba(255,255,255,0.8)", display: "flex", alignItems: "center", justifyContent: "center" }}>
              <div className="yd-spinner" style={{ width: 16, height: 16 }} />
            </div>
          )}
        </div>
        <div style={{ flex: 1 }}>
          <Button type="button" size="xs" variant="outline" leftIcon={<Camera size={12} strokeWidth={2} />} onClick={() => photoRef.current?.click()} style={{ marginBottom: 8 }}>
            {photoPreview ? t("studentForm.changePhoto") : t("studentForm.uploadPhoto")}
          </Button>
          <input ref={photoRef} type="file" accept="image/*" capture="environment" style={{ display: "none" }} onChange={handlePhoto} />
          <div style={{ display: "flex", gap: 4 }}>
            {[{ k: "basic", label: t("studentForm.basic") }, { k: "parents", label: t("studentForm.parents") }].map(tb => (
              <Button key={tb.k} type="button" size="xs" variant={tab === tb.k ? "primary" : "ghost"} onClick={() => setTab(tb.k)}>
                {tb.label}
              </Button>
            ))}
          </div>
        </div>
      </div>

      <form onSubmit={handleSubmit}>
        {tab === "basic" && (
          <FormGrid cols={1} style={{ gap: 12 }}>
            <Field label={t("studentForm.fullName")} required error={errors.student_name}>
              <Input value={form.student_name} onChange={e => set("student_name", e.target.value)} placeholder={t("studentForm.namePh")} />
            </Field>
            <FormGrid cols={2}>
              <Field label={t("studentForm.dob")}>
                <Input type="date" value={form.dob} onChange={e => set("dob", e.target.value)} />
              </Field>
              <Field label={t("studentForm.joining")}>
                <Input type="date" value={form.join_date} onChange={e => set("join_date", e.target.value)} />
              </Field>
            </FormGrid>
            <FormGrid cols={2}>
              <Field label={t("studentForm.class")} required error={errors.class}>
                <Select value={form.class} onChange={e => set("class", e.target.value)} placeholder={t("studentForm.selectClass")} options={CLASSES} />
              </Field>
              <Field label={t("studentForm.gender")} required error={errors.gender}>
                <Select value={form.gender} onChange={e => set("gender", e.target.value)} placeholder={t("studentForm.select")} options={GENDERS.map(g => ({ value: g, label: t(`studentForm.genders.${g}`) }))} />
              </Field>
            </FormGrid>
            <FormGrid cols={2}>
              <Field label={t("studentForm.center")}>
                <Select value={form.center} onChange={e => set("center", e.target.value)} placeholder={t("studentForm.selectCenter")} options={CENTERS} />
              </Field>
              {isEdit && (
                <Field label={t("studentForm.status")}>
                  <Select value={form.status} onChange={e => set("status", e.target.value)} options={STATUSES.map(s => ({ value: s, label: t(`studentForm.statuses.${s}`) }))} />
                </Field>
              )}
            </FormGrid>
          </FormGrid>
        )}

        {tab === "parents" && (
          <FormGrid cols={1} style={{ gap: 12 }}>
            {[
              { role: "Father", prefix: "father" },
              { role: "Mother", prefix: "mother" },
            ].map(({ role, prefix }) => (
              <div key={role}>
                <p style={{ fontSize: 10, fontWeight: 800, color: "var(--yd-text-muted)", textTransform: "uppercase", letterSpacing: "0.08em", marginBottom: 6 }}>{t(`studentForm.${prefix}`)}</p>
                <Field label={t("studentForm.name")}>
                  <Input value={form[`${prefix}_name`]} onChange={e => set(`${prefix}_name`, e.target.value)} placeholder={t("studentForm.parentNamePh", { role: t(`studentForm.${prefix}`) })} />
                </Field>
                <FormGrid cols={2} style={{ marginTop: 8 }}>
                  <Field label={t("studentForm.whatsapp")} error={errors[`${prefix}_whatsapp`]}>
                    <Input value={form[`${prefix}_whatsapp`]} onChange={e => set(`${prefix}_whatsapp`, e.target.value.replace(/\D/g, "").slice(0, 10))} placeholder={t("studentForm.digitsPh")} />
                  </Field>
                  <Field label={t("studentForm.email")}>
                    <Input type="email" value={form[`${prefix}_email`]} onChange={e => set(`${prefix}_email`, e.target.value)} placeholder={t("studentForm.emailPh")} />
                  </Field>
                </FormGrid>
              </div>
            ))}
          </FormGrid>
        )}
      </form>
    </Modal>
  );
}
