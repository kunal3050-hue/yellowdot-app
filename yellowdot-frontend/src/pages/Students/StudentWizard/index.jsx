/**
 * StudentWizard — unified Add/Edit Student flow
 * ─────────────────────────────────────────────────────────────────
 * Replaces three separate hand-rolled pages (NewAdmission.jsx,
 * AddStudent.jsx, EditStudent.jsx) with one Wizard-driven flow, reused
 * at all three routes (/students/new, /add-student render this in add
 * mode; /edit-student/:id renders it in edit mode). Same endpoints,
 * same payload shapes, same validation rules as the originals -- see
 * schema.js and the Phase 2.2b audit for the field-by-field mapping.
 *
 * Add mode: 6 steps (Student Info, Parent Details, Medical, Pickup,
 * Fees, Documents), matching NewAdmission.jsx. Documents are uploaded
 * once the student exists.
 * Edit mode: 2 steps (Student Info, Parent Details), matching
 * EditStudent.jsx's actual field set -- no photo/medical/pickup/fee/
 * document steps, since EditStudent.jsx never had them.
 * ─────────────────────────────────────────────────────────────────
 */
import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams, useSearchParams } from "react-router-dom";
import { CheckCircle2, ArrowLeft } from "lucide-react";
import { Wizard, ToastProvider, useToast } from "../../../components/ui";
import { api } from "../../../services/authService";
import familyService from "../../../services/familyService";
import enquiryService from "../../../services/enquiryService";
import { draftFromEnquiry } from "../../admissions/admissionsMeta";
import { staffDocuments } from "../../../services/studentDocumentService";
import { admissionSchema, editSchema, EMPTY_DRAFT, DOC_ROWS, CLASSES, GENDERS } from "./schema";
import { StepStudentInfo, StepParentDetails, EditParentDetails, StepMedical, StepPickup, StepDocuments } from "./steps";

function formatDateForInput(raw) {
  if (!raw) return "";
  // Stored as YYYY-MM-DD or DD/MM/YYYY; Date would read the second as month first.
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(raw);
  if (dmy) return `${dmy[3]}-${dmy[2].padStart(2, "0")}-${dmy[1].padStart(2, "0")}`;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  try { return new Date(raw).toISOString().slice(0, 10); } catch { return ""; }
}

function WizardInner() {
  const navigate = useNavigate();
  const { id } = useParams();
  const isEdit = !!id;
  // Admissions → Admit: start from the enquiry, and link the student to it once saved.
  const [searchParams] = useSearchParams();
  const fromEnquiry = isEdit ? "" : searchParams.get("fromEnquiry") || "";
  const [enquiry, setEnquiry] = useState(null);
  const [linkFailed, setLinkFailed] = useState(false);
  const rawToast = useToast();
  const toast = { success: (m) => rawToast.show(m, "success"), error: (m) => rawToast.show(m, "error") };

  const [loading, setLoading] = useState(isEdit || !!fromEnquiry);
  const [defaultValues, setDefaultValues] = useState(isEdit || fromEnquiry ? null : EMPTY_DRAFT);
  const [completedName, setCompletedName] = useState("");
  const [pickedFiles] = useState(() => new Map());
  const [unsaved, setUnsaved] = useState([]);
  // One stable component: a new one each render would remount an open file picker.
  const DocumentsStep = useMemo(() => props => <StepDocuments {...props} pickedFiles={pickedFiles} />, [pickedFiles]);

  useEffect(() => {
    if (!isEdit) return;
    let mounted = true;
    api.get(`/students/${id}`).then(r => r.data).then(data => {
      if (!mounted) return;
      setDefaultValues({
        ...EMPTY_DRAFT,
        studentName: data.Student_Name || "",
        dob: formatDateForInput(data.DOB),
        gender: data.Gender || "",
        studentClass: data.Class || "",
        center: data.Center || "",
        joinDate: formatDateForInput(data.Admission_Date),
        studentPhoto: data.Profile_Image || null,
        fatherName: data.Father_Name || "",
        fatherWhatsapp: data.Father_WhatsApp || "",
        fatherEmail: data.Father_Email || "",
        motherName: data.Mother_Name || "",
        motherWhatsapp: data.Mother_WhatsApp || "",
        motherEmail: data.Mother_Email || "",
      });
    }).catch(() => { toast.error("Failed to load student."); })
      .finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [isEdit, id]); // eslint-disable-line

  useEffect(() => {
    if (!fromEnquiry) return;
    let mounted = true;
    enquiryService.get(fromEnquiry).then(({ enquiry: e }) => {
      if (!mounted) return;
      const d = draftFromEnquiry(e);
      // Only values the wizard's own lists offer; anything else is left for staff to pick.
      if (!CLASSES.includes(d.studentClass)) d.studentClass = "";
      if (!GENDERS.includes(d.gender)) d.gender = "";
      setEnquiry(e);
      setDefaultValues({ ...EMPTY_DRAFT, ...d });
    }).catch(() => {
      toast.error("Could not load the enquiry. Starting a blank admission.");
      if (mounted) setDefaultValues(EMPTY_DRAFT);
    }).finally(() => { if (mounted) setLoading(false); });
    return () => { mounted = false; };
  }, [fromEnquiry]); // eslint-disable-line

  if (loading || !defaultValues) {
    return <div style={{ padding: 40, textAlign: "center", color: "var(--yd-text-muted)" }}>Loading…</div>;
  }

  const addSteps = [
    { key: "student", label: "Student Info", fields: StepStudentInfo.fields, render: StepStudentInfo },
    { key: "parents", label: "Parent Details", fields: StepParentDetails.fields, render: StepParentDetails },
    { key: "medical", label: "Medical", optional: true, fields: StepMedical.fields, render: StepMedical },
    { key: "pickup", label: "Pickup Auth", optional: true, fields: StepPickup.fields, render: StepPickup },
    { key: "documents", label: "Documents", optional: true, fields: StepDocuments.fields, render: DocumentsStep },
  ];
  const editSteps = [
    { key: "student", label: "Student Info", fields: StepStudentInfo.fields, render: StepStudentInfo },
    { key: "parents", label: "Parent Details", fields: [], render: EditParentDetails },
  ];

  async function handleAddComplete(draft) {
    const res = await api.post("/add-student", {
      student_name: draft.studentName, dob: draft.dob, class: draft.studentClass, gender: draft.gender,
      center: draft.center, join_date: draft.joinDate || new Date().toISOString().slice(0, 10),
      father_name: draft.fatherName, father_whatsapp: draft.fatherWhatsapp, father_email: draft.fatherEmail, father_photo: draft.fatherPhoto || "",
      mother_name: draft.motherName, mother_whatsapp: draft.motherWhatsapp, mother_email: draft.motherEmail, mother_photo: draft.motherPhoto || "",
      profile_image: draft.studentPhoto || "",
      // A selected Fee Template automatically creates AND activates a
    });
    const studentId = res.data?.studentId || res.data?.student?.studentId;

    const hasMedical = draft.bloodGroup || draft.allergies || draft.medications || draft.doctorName;
    if (studentId && hasMedical) {
      await api.put(`/api/student-medical/${studentId}`, {
        bloodGroup: draft.bloodGroup, allergies: draft.allergies, medications: draft.medications,
        doctorName: draft.doctorName, doctorPhone: draft.doctorPhone, emergencyNotes: draft.emergencyNotes, notes: draft.medicalNotes,
      }).catch(() => {});
    }

    if (studentId && draft.pickupPersons?.length > 0) {
      await Promise.allSettled(draft.pickupPersons.map(p => api.post("/api/pickup-authorization", {
        studentId, studentName: draft.studentName, pickupName: p.name, relation: p.relation,
        mobile: p.mobile, photoUrl: p.photoUrl || "", emergency: p.emergency, isParent: false, isProtected: false,
      })));
    }

    if (studentId) {
      if (draft.familyMode === "existing" && draft.selectedFamilyId) {
        await familyService.linkStudent(draft.selectedFamilyId, studentId).catch(() => {});
      } else if (draft.familyMode === "new") {
        const { familyId } = await familyService.create({
          fatherName: draft.fatherName, motherName: draft.motherName,
          primaryContact: draft.fatherWhatsapp || draft.motherWhatsapp, email: draft.fatherEmail || draft.motherEmail,
        }).catch(() => ({ familyId: null }));
        if (familyId) await familyService.linkStudent(familyId, studentId).catch(() => {});
      }
    }

    // One at a time: a slow phone connection copes better. The student is
    // already saved, so a paper that fails is named instead of failing it all.
    const failed = [];
    for (const { key, type, label } of DOC_ROWS) {
      const file = pickedFiles.get(key);
      if (!file) continue;
      try { await staffDocuments.upload(studentId, file, type); }
      catch { failed.push(label); }
    }
    setUnsaved(failed);

    if (enquiry && studentId) {
      await enquiryService.admit(enquiry.id, studentId).catch(() => setLinkFailed(true));
    }
    return draft.studentName;
  }

  async function handleEditComplete(draft) {
    const res = await api.put(`/update-student/${id}`, {
      student_name: draft.studentName, class: draft.studentClass,
      // Left out when blank: a date this form could not read must not erase the saved one.
      ...(draft.dob && { dob: draft.dob }), ...(draft.joinDate && { join_date: draft.joinDate }),
      ...(draft.studentPhoto && { profile_image: draft.studentPhoto }),
      gender: draft.gender, center: draft.center,
      father_name: draft.fatherName, father_whatsapp: draft.fatherWhatsapp, father_email: draft.fatherEmail,
      mother_name: draft.motherName, mother_whatsapp: draft.motherWhatsapp, mother_email: draft.motherEmail,
    });
    if (!res.data?.success) throw new Error(res.data?.message || "Failed to update student.");
    return draft.studentName;
  }

  return (
    <div style={{ maxWidth: 900, margin: "0 auto", padding: "24px 20px 60px" }}>
      <div className="yd-page-heading" style={{ marginBottom: 20 }}>
        <button onClick={() => navigate("/students")} className="yd-back-link" style={{ marginLeft: -8, marginBottom: 6 }}>
          <ArrowLeft size={13} strokeWidth={2.5} /> Students
        </button>
        <h1 style={{ fontSize: 20, fontWeight: 800, color: "var(--yd-charcoal)" }}>{isEdit ? "Edit Student" : "New Admission"}</h1>
        <p style={{ fontSize: 13, color: "var(--yd-text-muted)", marginTop: 2 }}>
          {isEdit ? "Update this student's details."
            : enquiry ? `From ${enquiry.parentName}'s enquiry for ${enquiry.childName}. Check the details and add the rest.`
            : "Enroll a new student in a few guided steps."}
        </p>
      </div>

      <Wizard
        steps={isEdit ? editSteps : addSteps}
        schema={isEdit ? editSchema : admissionSchema}
        defaultValues={defaultValues}
        // No autosave from an enquiry: the enquiry already holds the details,
        // and a stale draft from another admission must not replace them.
        autosaveKey={isEdit || enquiry ? undefined : "yd_admission_draft"}
        onComplete={async (draft) => {
          try {
            const name = isEdit ? await handleEditComplete(draft) : await handleAddComplete(draft);
            setCompletedName(name);
          } catch (e) {
            toast.error(e?.response?.data?.message || e.message || "Failed to save. Please try again.");
            throw e;
          }
        }}
        successState={{
          icon: <CheckCircle2 size={28} strokeWidth={2} />,
          title: isEdit ? "Student updated!" : "Admission submitted!",
          description: isEdit ? "The student's details have been saved."
            : unsaved.length ? `The student is enrolled, but these documents were not saved: ${unsaved.join(", ")}. Add them from the student's Documents tab.`
            : enquiry ? (linkFailed
              ? "The new student has been enrolled, but the enquiry could not be marked Admitted. Open it in Admissions and admit it there."
              : "The new student has been enrolled and the enquiry is marked Admitted.")
            : "The new student has been enrolled successfully.",
          action: enquiry
            ? { label: "Back to Admissions", onClick: () => navigate(`/admissions?open=${encodeURIComponent(enquiry.id)}`) }
            : { label: "Back to Students", onClick: () => navigate("/students", isEdit ? undefined : { state: { admissionSuccess: completedName } }) },
        }}
      />
    </div>
  );
}

export default function StudentWizard() {
  return (
    <ToastProvider>
      <WizardInner />
    </ToastProvider>
  );
}
