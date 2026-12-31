/**
 * StudentQuickView.jsx — one child beside the Students list: what staff look up
 * most, with the full profile a click further.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { EllipsisVertical, MessageCircle, Phone, TriangleAlert, X } from "lucide-react";
import ChildFace from "../../components/ui/ChildFace";
import { telLink, whatsappLink } from "../../utils/phoneLinks";
import { avatarGradient, initials } from "../gateRegister/helpers";
import useClickOutside from "./hooks/useClickOutside";
import useStudentGlance from "./hooks/useStudentGlance";
import { calcAge, dayLabel } from "./shared";
import { allergyOf, idOf, isActive, missingOf, parentsOf, todayOf, todayText } from "./studentView";

export function ParentRow({ parent }) {
  const { t } = useTranslation("staff");
  const role = t(`studentForm.${parent.role}`);
  const chat = whatsappLink(parent.phone);
  const name = parent.name || role;
  return (
    <div className="st-parent">
      <div><b>{name}</b><span className="st-soft">{role} · {parent.phone || t("students.noPhone")}</span></div>
      {parent.phone && <a className="st-icon" href={telLink(parent.phone)} aria-label={t("students.callName", { name })}><Phone size={17} /></a>}
      {chat && <a className="st-icon st-chat" href={chat} target="_blank" rel="noreferrer" aria-label={t("students.whatsappName", { name })}><MessageCircle size={17} /></a>}
    </div>
  );
}

/** What is still to be asked for, and where to write it. */
export function MissingNote({ student, allergies, onAllergies, onEdit }) {
  const { t } = useTranslation("staff");
  const missing = missingOf(student, allergies);
  if (!missing.length || !isActive(student)) return null;
  return (
    <div className="st-missing">
      <p>{t("students.stillNeeded")} <b>{missing.map(m => t(`students.missing.${m}`)).join(", ")}</b></p>
      {onEdit && (
        <div>
          {missing.includes("allergies") && <button className="gd-act" onClick={onAllergies}>{t("students.addAllergies")}</button>}
          {missing.some(m => m !== "allergies") && <button className="gd-act" onClick={onEdit}>{t("students.addDetails")}</button>}
        </div>
      )}
    </div>
  );
}

export default function StudentQuickView({ student: s, label, allergies, register, onClose, onOpen, onEdit, onDelete, onMarkLeft, onBringBack }) {
  const { t } = useTranslation("staff");
  const { month, broughtBy, collectors } = useStudentGlance(idOf(s));
  const [menu, setMenu] = useState(false);
  const menuRef = useRef(null);
  useClickOutside(menuRef, () => setMenu(false));
  useEffect(() => {
    const onKey = e => { if (e.key === "Escape" && !document.querySelector(".yd-overlay")) onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const allergy = allergyOf(s, allergies);
  const today = isActive(s) ? todayOf(s, register) : null;
  const parents = parentsOf(s);
  const lines = [
    [t("students.birthday"), dayLabel(s.DOB)],
    [t("students.joined"), dayLabel(s.Admission_Date)],
    collectors && [t("students.canCollect"), collectors.map(p => p.pickupName).filter(Boolean).join(", ") || t("students.nobody")],
  ].filter(l => l && l[1]);

  return (
    <aside className="st-peek" aria-label={s.Student_Name}>
      <div className="st-peek-body">
        <header>
          <span className="gd-ava" style={{ background: avatarGradient(s.Student_Name) }} aria-hidden="true">
            <ChildFace photo={s.Profile_Image}>{initials(s.Student_Name)}</ChildFace>
          </span>
          <div><h2>{s.Student_Name}</h2><span className="st-soft">{[s.DOB && calcAge(s.DOB), s.Class, idOf(s)].filter(Boolean).join(" · ")}</span></div>
          <button className="gd-more" onClick={onClose} aria-label={t("common:actions.close")}><X size={19} /></button>
        </header>

        {allergy.state === "has" && <p className="st-alert"><TriangleAlert size={17} aria-hidden="true" /><span>{t("students.allergyTo", { text: allergy.text })}</span></p>}
        <MissingNote student={s} allergies={allergies} onAllergies={() => onOpen(idOf(s), "medical")} onEdit={onEdit && (() => onEdit(s))} />

        <section>
          <h3>{t("students.cols.parents")}</h3>
          {parents.length ? parents.map(p => <ParentRow key={p.role} parent={p} />) : <p className="st-soft">{t("students.noParents")}</p>}
        </section>

        {isActive(s) && (
          <section>
            <h3>{t("students.cols.today")}</h3>
            <dl>
              <div><dt>{t("students.atSchool")}</dt><dd className={`st-today--${today?.state || "none"}`}>{todayText(today, t)}</dd></div>
              {today?.state === "in" && broughtBy && <div><dt>{t("students.broughtBy")}</dt><dd>{broughtBy}</dd></div>}
              {month?.total > 0 && <div><dt>{t("students.thisMonth")}</dt><dd>{t("students.daysOf", month)}</dd></div>}
            </dl>
          </section>
        )}

        {lines.length > 0 && (
          <section>
            <h3>{t("students.about", { name: label })}</h3>
            <dl>{lines.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
          </section>
        )}
      </div>

      <footer>
        <button className="nt-btn nt-btn--main" onClick={() => onOpen(idOf(s))}>{t("students.openProfile")}</button>
        {onEdit && <button className="nt-btn" onClick={() => onEdit(s)}>{t("students.edit")}</button>}
        {(onEdit || onDelete) && (
          <div className="st-more" ref={menuRef}>
            <button className="nt-btn" onClick={() => setMenu(o => !o)} aria-expanded={menu} aria-label={t("students.moreActions")}><EllipsisVertical size={18} /></button>
            {menu && (
              <div className="gd-menu">
                {onEdit && (isActive(s)
                  ? <button onClick={() => { setMenu(false); onMarkLeft(s); }}>{t("students.markLeft")}</button>
                  : <button onClick={() => { setMenu(false); onBringBack(s); }}>{t("students.bringBack")}</button>)}
                {onDelete && <button className="st-danger" onClick={() => { setMenu(false); onDelete(s); }}>{t("students.delete")}</button>}
              </div>
            )}
          </div>
        )}
      </footer>
    </aside>
  );
}
