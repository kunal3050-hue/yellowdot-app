/**
 * PhoneMenus.jsx — Food Menu as a phone screen: a block per day, listing only
 * the meals that are set. Display only; pages/FoodMenu.jsx owns the data and
 * the entry form.
 */
import { useState } from "react";
import { MoreVertical, Plus } from "lucide-react";
import { MobileBarActions } from "../components/MobileBar";
import { BarButton, Empty, GhostList, Problem, Sheet } from "../components/PhoneUI";

export default function PhoneMenus({ loading, error, onRetry, days, onAdd, onEdit, onDelete }) {
  const [menuFor, setMenuFor] = useState(null);

  function act(fn) {
    setMenuFor(null);
    fn(menuFor.row);
  }

  return (
    <div className="pu">
      <MobileBarActions>
        {onAdd && <BarButton icon={Plus} label="Enter menu" onClick={onAdd} />}
      </MobileBarActions>

      {loading ? <GhostList /> : error ? (
        <Problem text="Could not load the menus. Check your connection." onRetry={onRetry} />
      ) : days.length === 0 ? (
        <Empty>
          <p>No menus in the last 30 days.</p>
          {onAdd && <button className="pu-act pu-act--out" onClick={onAdd}>Enter Menu</button>}
        </Empty>
      ) : (
        <ul className="pu-list">
          {days.map(day => (
            <li key={day.row.date} className="pu-row pu-row--top">
              <div className="pu-info">
                <div className="pu-name">{day.label}</div>
                <dl className="pu-meals">
                  {day.meals.map(m => (
                    <div key={m.type}><dt>{m.type}</dt><dd>{m.item}</dd></div>
                  ))}
                </dl>
              </div>
              {(onEdit || onDelete) && (
                <button className="pu-more" onClick={() => setMenuFor(day)} aria-label={`Change the menu for ${day.label}`}><MoreVertical size={18} /></button>
              )}
            </li>
          ))}
        </ul>
      )}

      {menuFor && (
        <Sheet title={menuFor.label} onClose={() => setMenuFor(null)}>
          {onEdit && <button className="pu-item" onClick={() => act(onEdit)}>Edit menu</button>}
          {onDelete && <button className="pu-item pu-item--danger" onClick={() => act(onDelete)}>Delete menu</button>}
        </Sheet>
      )}
    </div>
  );
}
