/**
 * PhoneMeals.jsx — Food Consumption as a phone screen: pick the meal, then one
 * tap per child. Display only; pages/FoodConsumption.jsx owns the data and the
 * autosave.
 */
import { useState } from "react";
import { MoreVertical } from "lucide-react";
import { MobileBarActions } from "../components/MobileBar";
import { Avatar, BarButton, Chip, ClassSelect, Empty, GhostList, PhoneTools, Problem, Sheet } from "../components/PhoneUI";

export default function PhoneMeals({
  loading, error, onRetry, noMenu, refreshing,
  date, today, onDate, classes, cls, onClass,
  meals, meal, mealInfo, onMeal, quantities, rows, onQuantity, summary,
}) {
  const [showSummary, setShowSummary] = useState(false);
  const noteFor = (r) => {
    if (r.saving) return "Saving…";
    if (!r.status) return "Not logged";
    return r.status === "Ate" ? `Ate ${r.quantity} ${mealInfo?.unitType || ""}`.trim() : "Did not eat";
  };

  return (
    <div className="pu">
      <MobileBarActions>
        <BarButton icon={MoreVertical} label="Latest entries" onClick={() => setShowSummary(true)} />
      </MobileBarActions>

      <PhoneTools search={(
        <div className="pu-pick">
          <input type="date" className="pu-field" aria-label="Date" value={date} max={today} onChange={e => e.target.value && onDate(e.target.value)} />
          <ClassSelect classes={classes} value={cls} onChange={onClass} all={null} />
        </div>
      )}>
        {meals.map(m => <Chip key={m} label={m} active={m === meal} onClick={() => onMeal(m)} />)}
      </PhoneTools>

      {loading ? <GhostList /> : error ? (
        <Problem text="Could not load the children. Check your connection." onRetry={onRetry} />
      ) : noMenu || (rows.length === 0 ? <Empty>No students in this class.</Empty> : (
        <div style={refreshing ? { opacity: 0.6, pointerEvents: "none" } : undefined}>
          <p className="pu-lead">
            <span className="pu-lead-main">{mealInfo?.itemName ? <><b>{mealInfo.itemName}</b>{mealInfo.unitType ? `, counted in ${mealInfo.unitType}` : ""}</> : "No dish is set for this meal."}</span>
            <span>{rows.filter(r => r.status).length} of {rows.length} logged</span>
          </p>
          <ul className="pu-list">
            {rows.map(r => (
              <li key={r.id} className="pu-row pu-row--tall">
                <div className="pu-open">
                  <Avatar name={r.name} photo={r.photo} />
                  <div className="pu-info">
                    <div className="pu-name">{r.name}</div>
                    <div className="pu-meta" aria-live="polite">{noteFor(r)}{r.saved && !r.saving ? ", saved" : ""}</div>
                  </div>
                </div>
                <div className="pu-qty" role="group" aria-label={`How much ${r.name} ate`}>
                  {quantities.map(q => (
                    <button key={q} disabled={!mealInfo?.itemName} aria-pressed={r.status !== "" && Number(r.quantity) === q} onClick={() => onQuantity(r.id, q)}>{q}</button>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        </div>
      ))}

      {showSummary && (
        <Sheet title="Latest entries" onClose={() => setShowSummary(false)}>
          {summary.length === 0 ? <p className="pu-none">Nothing logged yet.</p> : (
            <ul className="pu-feed">
              {summary.map(e => (
                <li key={e.key}>
                  <span><b>{e.studentName}</b> {e.mealType}</span>
                  <span>{e.status === "Ate" ? `${e.quantity} ${e.unit}` : "Did not eat"}</span>
                </li>
              ))}
            </ul>
          )}
        </Sheet>
      )}
    </div>
  );
}
