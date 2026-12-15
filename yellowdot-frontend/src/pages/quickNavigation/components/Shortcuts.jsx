/**
 * Shortcuts — the user's pinned modules, then the ones they opened last.
 * A pinned module is left out of Recent so nothing is listed twice.
 * The whole strip is a drop target for pinning (see ModuleRow).
 */
import { useState } from "react";
import { Link } from "react-router-dom";
import { Star } from "lucide-react";
import { DRAG_TYPE } from "./ModuleRow";

function Chips({ modules, onVisit }) {
  return (
    <ul className="qnd-chips">
      {modules.map(({ id, icon: Icon, label, path, accent }) => (
        <li key={id}>
          <Link to={path} className="qnd-chip" style={{ "--accent": accent.icon }} onClick={() => onVisit(id)}>
            <Icon size={16} strokeWidth={2} aria-hidden="true" />{label}
          </Link>
        </li>
      ))}
    </ul>
  );
}

export default function Shortcuts({ pinned, recent, onVisit, onPin }) {
  const [dragOver, setDragOver] = useState(false);

  function handleDrop(e) {
    e.preventDefault();
    setDragOver(false);
    const id = e.dataTransfer.getData(DRAG_TYPE);
    if (id) onPin(id);
  }

  return (
    <div
      className={`qnd-shortcuts${dragOver ? " qnd-shortcuts--over" : ""}`}
      onDragOver={(e) => { e.preventDefault(); setDragOver(true); }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setDragOver(false); }}
      onDrop={handleDrop}
    >
      <section>
        <h2>Pinned</h2>
        {pinned.length > 0
          ? <Chips modules={pinned} onVisit={onVisit} />
          : <p>Tap the <Star size={14} strokeWidth={2} role="img" aria-label="star" /> next to any page to keep it here.</p>}
      </section>
      {recent.length > 0 && (
        <section>
          <h2>Recent</h2>
          <Chips modules={recent} onVisit={onVisit} />
        </section>
      )}
    </div>
  );
}
