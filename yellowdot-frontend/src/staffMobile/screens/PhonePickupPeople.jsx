/**
 * PhonePickupPeople.jsx — Pickup Authorization as two phone screens: the
 * children, then the adults allowed to collect one. Display only;
 * pages/PickupAuthorization.jsx owns the data, the form and the confirmation.
 */
import { useState } from "react";
import { ChevronRight, MoreVertical, Phone, Plus } from "lucide-react";
import { MobileBarActions } from "../components/MobileBar";
import { Avatar, BarButton, ClassSelect, Empty, GhostList, PhoneTools, Sheet, classesOf, useSearch } from "../components/PhoneUI";
import { Trans, useTranslation } from "react-i18next";
import { translateValue } from "../../i18n/values";

const idOf   = s => s.Student_ID || s.id;
const nameOf = s => s.Student_Name || s.name || "";
const clsOf  = s => s.Class || s.class || "";

export function PhoneChildren({ loading, failed, onRetry, students, allStudents, search, onSearch, onOpen }) {
  const { t } = useTranslation("staff");
  const searchBox = useSearch(search, onSearch, t("pickup.search"));
  const [cls, setCls] = useState("");
  const classes = classesOf(allStudents);
  const rows = students.filter(s => !cls || clsOf(s) === cls);

  return (
    <div className="pu">
      <MobileBarActions>{searchBox.button}</MobileBarActions>
      {(classes.length > 1 || searchBox.field) && (
        <PhoneTools search={searchBox.field}><ClassSelect classes={classes} value={cls} onChange={setCls} /></PhoneTools>
      )}
      {loading ? <GhostList /> : failed ? <Failed onRetry={onRetry}>{t("pickup.studentsFailed")}</Failed> : rows.length === 0 ? <Empty>{t("pickup.noStudents")}</Empty> : (
        <ul className="pu-list">
          {rows.map(s => (
            <li key={idOf(s)} className="pu-row">
              <button className="pu-open" onClick={() => onOpen(idOf(s))}>
                <Avatar name={nameOf(s)} photo={s.Profile_Image} />
                <span className="pu-info"><span className="pu-name">{nameOf(s)}</span><span className="pu-meta">{clsOf(s)}</span></span>
                <ChevronRight size={18} className="pu-chev" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function Failed({ children, onRetry }) {
  const { t } = useTranslation("staff");
  return <Empty><p role="alert">{children}</p><button className="pu-act pu-act--out" onClick={onRetry}>{t("pickup.retry")}</button></Empty>;
}

function noteFor(p, t) {
  if (p.status !== "Active") return <span className="pu-note pu-note--bad">{t("pickup.inactive")}</span>;
  return (<>
    {[translateValue("relation", p.relation), p.emergency && t("pickup.emergency")].filter(Boolean).join(" · ")}
    {!p.photoUrl && <span className="pu-note pu-note--bad">{t("pickup.noPhoto")}</span>}
  </>);
}

export function PhoneAdults({ child, loading, failed, onRetry, people, onAdd, onEdit, onToggle, onRemove }) {
  const { t } = useTranslation("staff");
  const [menuFor, setMenuFor] = useState(null);

  function act(fn) {
    setMenuFor(null);
    fn(menuFor);
  }

  return (
    <div className="pu">
      <MobileBarActions>
        {onAdd && <BarButton icon={Plus} label={t("pickup.addPerson")} onClick={onAdd} />}
      </MobileBarActions>

      <p className="pu-lead"><span className="pu-lead-main"><Trans t={t} i18nKey="pickup.whoCollects" values={{ name: child.name }} components={{ b: <b /> }} /></span></p>

      {loading ? <GhostList /> : failed ? <Failed onRetry={onRetry}>{t("pickup.peopleFailed")}</Failed> : people.length === 0 ? (
        <Empty>
          <p>{t("pickup.noOne", { name: child.name })}</p>
          {onAdd && <button className="pu-act pu-act--out" onClick={onAdd}>{t("pickup.addPersonBtn")}</button>}
        </Empty>
      ) : (
        <ul className="pu-list">
          {people.map(p => (
            <li key={p.entryId} className="pu-row">
              <Avatar name={p.pickupName} photo={p.photoUrl} />
              <div className="pu-info"><div className="pu-name">{p.pickupName}</div><div className="pu-meta">{noteFor(p, t)}</div></div>
              {(p.mobile || onEdit || (onRemove && !p.isProtected)) && (
                <button className="pu-more" onClick={() => setMenuFor(p)} aria-label={t("pickup.moreFor", { name: p.pickupName })}><MoreVertical size={18} /></button>
              )}
            </li>
          ))}
        </ul>
      )}

      {menuFor && (
        <Sheet title={menuFor.pickupName} onClose={() => setMenuFor(null)}>
          {menuFor.mobile && <a className="pu-item" href={`tel:${menuFor.mobile}`}><Phone size={16} /> {t("pickup.call", { number: menuFor.mobile })}</a>}
          {onEdit && <button className="pu-item" onClick={() => act(onEdit)}>{t("pickup.edit")}</button>}
          {onToggle && <button className={`pu-item${menuFor.status === "Active" ? " pu-item--danger" : ""}`} onClick={() => act(onToggle)}>{t(menuFor.status === "Active" ? "pickup.stop" : "pickup.allow")}</button>}
          {onRemove && (menuFor.isProtected
            ? <p className="pu-none">{t("pickup.protected")}</p>
            : <button className="pu-item pu-item--danger" onClick={() => act(onRemove)}>{t("pickup.remove")}</button>)}
        </Sheet>
      )}
    </div>
  );
}
