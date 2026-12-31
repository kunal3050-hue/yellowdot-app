/**
 * PhoneStudentProfile.jsx — a child's profile on a phone: what staff look up
 * most, then everything else as a list. The open section is in the address
 * (?tab=), so the title bar's Back returns to the child.
 */
import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useTranslation } from "react-i18next";
import { ChevronRight, EllipsisVertical, Pencil, TriangleAlert } from "lucide-react";
import { MobileBarActions } from "../components/MobileBar";
import { Avatar, BarButton, Sheet } from "../components/PhoneUI";
import useStudentGlance from "../../pages/Students/hooks/useStudentGlance";
import { calcAge } from "../../pages/Students/shared";
import { allergyOf, firstName, idOf, isActive, parentsOf, todayOf, todayText } from "../../pages/Students/studentView";
import { MissingNote, ParentRow } from "../../pages/Students/StudentQuickView";
import { QRModal } from "../../pages/Students/QuickModals";
import PersonalInfo from "../../pages/Students/components/PersonalInfo";
import ParentCard from "../../pages/Students/components/ParentCard";
import AttendanceCard from "../../pages/Students/components/AttendanceCard";
import PickupCard from "../../pages/Students/components/PickupCard";
import MedicalCard from "../../pages/Students/components/MedicalCard";
import DocumentsCard from "../../pages/Students/components/DocumentsCard";
import JourneyTimeline from "../../pages/Students/components/JourneyTimeline";
import StudentNotes from "../../pages/Students/components/StudentNotes";
import FoodCard from "../../pages/Students/components/FoodCard";
import NapCard from "../../pages/Students/components/NapCard";
import "../../pages/naps/naps.css";
import "../../pages/Students/students.css";

const SECTIONS = ["attendance", "pickup", "medical", "documents", "food", "journey", "notes", "parents", "personal"];

export default function PhoneStudentProfile({ student: s, toast, version, onEdit, onDelete, onMarkLeft, onBringBack, onRefresh, onMedicalSaved }) {
  const { t } = useTranslation("staff");
  const [params, setParams] = useSearchParams();
  const [menu, setMenu] = useState(false);
  const [qr, setQr] = useState(false);
  const { month, collectors, allergies, register } = useStudentGlance(idOf(s), version);
  const asked = params.get("tab") === "naps" ? "food" : params.get("tab");

  function openSection(tab) {
    const next = new URLSearchParams(params);
    next.set("tab", tab);
    setParams(next);
  }

  if (SECTIONS.includes(asked)) {
    return (
      <div className="st-phone">
        <div className="st-phone-title">{s.Student_Name}<span className="st-soft">{t(`students.sections.${asked}`)}</span></div>
        {asked === "attendance" && <AttendanceCard student={s} />}
        {asked === "pickup"     && <PickupCard student={s} toast={toast} />}
        {asked === "medical"    && <MedicalCard student={s} toast={toast} onSaved={onMedicalSaved} />}
        {asked === "documents"  && <DocumentsCard key={idOf(s)} student={s} toast={toast} />}
        {asked === "food"       && <><FoodCard student={s} /><NapCard student={s} /></>}
        {asked === "journey"    && <JourneyTimeline student={s} />}
        {asked === "notes"      && <StudentNotes student={s} toast={toast} />}
        {asked === "parents"    && <ParentCard student={s} onSaved={onRefresh} toast={toast} />}
        {asked === "personal"   && <PersonalInfo student={s} />}
      </div>
    );
  }

  const allergy = allergyOf(s, allergies);
  const today = todayOf(s, register);
  const parents = parentsOf(s);
  const facts = {
    attendance: month?.total > 0 && t("students.daysThisMonth", month),
    pickup: collectors && String(collectors.length),
    medical: allergy.state === "none" && t("students.noAllergies"),
  };
  const act = fn => () => { setMenu(false); fn(s); };

  return (
    <div className="st-phone">
      <MobileBarActions>
        {onEdit && <BarButton icon={Pencil} label={t("students.edit")} onClick={onEdit} />}
        <BarButton icon={EllipsisVertical} label={t("students.moreActions")} onClick={() => setMenu(true)} />
      </MobileBarActions>

      <div className="st-phone-head">
        <Avatar name={s.Student_Name || ""} photo={s.Profile_Image} />
        <div>
          <h2>{s.Student_Name}</h2>
          <span className="st-line">{[s.DOB && calcAge(s.DOB), s.Class, idOf(s)].filter(Boolean).join(" · ")}</span>
          <span className="st-line">
            {isActive(s) ? <span className={`st-today--${today?.state || "none"}`}>{todayText(today, t)}</span> : t(`studentForm.statuses.${s.Status}`)}
          </span>
        </div>
      </div>

      {allergy.state === "has" && <p className="st-alert"><TriangleAlert size={17} aria-hidden="true" /><span>{t("students.allergyTo", { text: allergy.text })}</span></p>}
      <MissingNote student={s} allergies={allergies} onAllergies={() => openSection("medical")} onEdit={onEdit} />

      <section>
        <h3>{t("students.cols.parents")}</h3>
        {parents.length ? parents.map(p => <ParentRow key={p.role} parent={p} />) : <p className="st-soft">{t("students.noParents")}</p>}
      </section>

      <section>
        <h3>{t("students.moreAbout", { name: firstName(s) })}</h3>
        {SECTIONS.map(id => (
          <button key={id} className="st-link" onClick={() => openSection(id)}>
            <span>{t(`students.sections.${id}`)}</span>{facts[id] && <i>{facts[id]}</i>}<ChevronRight size={17} aria-hidden="true" />
          </button>
        ))}
      </section>

      {qr && <QRModal student={s} onClose={() => setQr(false)} />}
      {menu && (
        <Sheet title={s.Student_Name} onClose={() => setMenu(false)}>
          <button className="pu-item" onClick={act(() => setQr(true))}>{t("students.qr")}</button>
          {onMarkLeft && isActive(s) && <button className="pu-item" onClick={act(onMarkLeft)}>{t("students.markLeft")}</button>}
          {onBringBack && !isActive(s) && <button className="pu-item" onClick={act(onBringBack)}>{t("students.bringBack")}</button>}
          {onDelete && <button className="pu-item pu-item--danger" onClick={act(onDelete)}>{t("students.delete")}</button>}
        </Sheet>
      )}
    </div>
  );
}
