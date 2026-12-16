/**
 * PhonePickupPeople.jsx — Pickup Authorization as two phone screens: the
 * children, then the adults allowed to collect one. Display only;
 * pages/PickupAuthorization.jsx owns the data, the form and the confirmation.
 */
import { useState } from "react";
import { ChevronRight, MoreVertical, Phone, Plus } from "lucide-react";
import { MobileBarActions } from "../components/MobileBar";
import { Avatar, BarButton, ClassSelect, Empty, GhostList, PhoneTools, Sheet, classesOf, useSearch } from "../components/PhoneUI";

const idOf   = s => s.Student_ID || s.id;
const nameOf = s => s.Student_Name || s.name || "";
const clsOf  = s => s.Class || s.class || "";

export function PhoneChildren({ loading, students, allStudents, search, onSearch, onOpen }) {
  const searchBox = useSearch(search, onSearch, "Student name or class");
  const [cls, setCls] = useState("");
  const classes = classesOf(allStudents);
  const rows = students.filter(s => !cls || clsOf(s) === cls);

  return (
    <div className="pu">
      <MobileBarActions>{searchBox.button}</MobileBarActions>
      {(classes.length > 1 || searchBox.field) && (
        <PhoneTools search={searchBox.field}><ClassSelect classes={classes} value={cls} onChange={setCls} /></PhoneTools>
      )}
      {loading ? <GhostList /> : rows.length === 0 ? <Empty>No students found.</Empty> : (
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

function noteFor(p) {
  if (p.status !== "Active") return <span className="pu-note pu-note--bad">Not allowed to collect (inactive)</span>;
  return [p.relation, p.emergency && "Emergency contact", p.mobile].filter(Boolean).join(" · ");
}

export function PhoneAdults({ child, loading, people, onAdd, onEdit, onRemove }) {
  const [menuFor, setMenuFor] = useState(null);

  function act(fn) {
    setMenuFor(null);
    fn(menuFor);
  }

  return (
    <div className="pu">
      <MobileBarActions>
        {onAdd && <BarButton icon={Plus} label="Add a person" onClick={onAdd} />}
      </MobileBarActions>

      <p className="pu-lead"><span className="pu-lead-main">Who can collect <b>{child.name}</b></span></p>

      {loading ? <GhostList /> : people.length === 0 ? (
        <Empty>
          <p>No one is authorised to collect {child.name} yet.</p>
          {onAdd && <button className="pu-act pu-act--out" onClick={onAdd}>Add Person</button>}
        </Empty>
      ) : (
        <ul className="pu-list">
          {people.map(p => (
            <li key={p.entryId} className="pu-row">
              <Avatar name={p.pickupName} photo={p.photoUrl} />
              <div className="pu-info"><div className="pu-name">{p.pickupName}</div><div className="pu-meta">{noteFor(p)}</div></div>
              {(p.mobile || onEdit || (onRemove && !p.isProtected)) && (
                <button className="pu-more" onClick={() => setMenuFor(p)} aria-label={`More for ${p.pickupName}`}><MoreVertical size={18} /></button>
              )}
            </li>
          ))}
        </ul>
      )}

      {menuFor && (
        <Sheet title={menuFor.pickupName} onClose={() => setMenuFor(null)}>
          {menuFor.mobile && <a className="pu-item" href={`tel:${menuFor.mobile}`}><Phone size={16} /> Call {menuFor.mobile}</a>}
          {onEdit && <button className="pu-item" onClick={() => act(onEdit)}>Edit</button>}
          {onRemove && (menuFor.isProtected
            ? <p className="pu-none">A parent cannot be removed. Edit and make them inactive instead.</p>
            : <button className="pu-item pu-item--danger" onClick={() => act(onRemove)}>Remove</button>)}
        </Sheet>
      )}
    </div>
  );
}
