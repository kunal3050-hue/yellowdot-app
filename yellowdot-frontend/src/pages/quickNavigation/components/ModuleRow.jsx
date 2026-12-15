/**
 * ModuleRow — one module inside a category panel: a link plus a pin toggle.
 *
 * The link is a real <a>, so it can be opened in a new tab; the star sits
 * beside it rather than inside it. Rows can be dragged onto the Pinned strip,
 * a mouse-only extra — the star does the same job for keyboard and touch.
 */
import { Link } from "react-router-dom";
import { Star } from "lucide-react";
import highlightText from "../highlightText";

export const DRAG_TYPE = "text/x-yd-module-id";

export default function ModuleRow({ module, pinned, onVisit, onTogglePin, query }) {
  const { id, icon: Icon, label, description, path } = module;

  function handleDragStart(e) {
    e.dataTransfer.setData(DRAG_TYPE, id);
    e.dataTransfer.effectAllowed = "copy";
  }

  return (
    <li className="qnd-module">
      <Link to={path} className="qnd-module-link" onClick={() => onVisit(id)} draggable onDragStart={handleDragStart}>
        <span className="qnd-icon" aria-hidden="true"><Icon size={18} strokeWidth={1.9} /></span>
        <span className="qnd-module-text">
          <b>{highlightText(label, query)}</b>
          <span>{highlightText(description, query)}</span>
        </span>
      </Link>
      <button
        type="button"
        className="qnd-pin"
        onClick={() => onTogglePin(id)}
        aria-label={pinned ? `Unpin ${label}` : `Pin ${label}`}
        aria-pressed={pinned}
      >
        <Star size={16} strokeWidth={2} fill={pinned ? "currentColor" : "none"} aria-hidden="true" />
      </button>
    </li>
  );
}
