/**
 * DishForm.jsx — one meal's dish: a text box that offers dishes served before,
 * and what it is served in. In a desktop cell it saves when left; in the phone's
 * sheet (`sheet`) it has its own buttons.
 */
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { translateValue } from "../../i18n/values";
import { MAX_DISH, UNITS, matching } from "./menuPlan";

/**
 * value: { itemName, unitType } or undefined. dishes: served before for this meal.
 * onSave({ itemName, unitType }, byKey) — an empty itemName removes the dish;
 * byKey is true when the person pressed Enter or picked a dish.
 */
export default function DishForm({ meal, dayLabel, value, dishes, onSave, onCancel, sheet = false }) {
  const { t } = useTranslation("staff");
  const id = useId();
  const input = useRef(null);
  const closed = useRef(false);   // saving moves the focus, which must not save again
  const [text, setText] = useState(value?.itemName || "");
  const [typed, setTyped] = useState(false);
  const [unit, setUnit] = useState(value?.unitType || "");   // "" until chosen: follow the dish
  const [active, setActive] = useState(-1);

  const offered = matching(dishes, typed ? text : "").filter(d => d.itemName !== value?.itemName);
  const known = dishes.find(d => d.itemName.toLowerCase() === text.trim().toLowerCase());
  const usual = known?.unitType || meal.unit;
  const unitType = unit || (UNITS.includes(usual) ? usual : meal.unit);

  useEffect(() => {
    // A phone's sheet takes the focus as it opens, so this has to come after it.
    const frame = requestAnimationFrame(() => { input.current?.focus(); input.current?.select(); });
    return () => cancelAnimationFrame(frame);
  }, []);

  function finish(dish, byKey) {
    if (closed.current) return;
    closed.current = true;
    onSave({ itemName: dish.itemName.trim(), unitType: dish.unitType }, byKey);
  }
  function cancel() {
    closed.current = true;
    onCancel();
  }
  const pick = d => finish({ itemName: d.itemName, unitType: UNITS.includes(d.unitType) ? d.unitType : meal.unit }, true);

  function onKeyDown(e) {
    if (e.nativeEvent.isComposing) return;   // choosing a word in a Hindi keyboard
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!offered.length) return;
      e.preventDefault();
      const n = offered.length + 1;          // one stop for the typed text itself
      setActive(a => ((a + 1 + (e.key === "ArrowDown" ? 1 : -1) + n) % n) - 1);
    } else if (e.key === "Enter") {
      e.preventDefault();
      if (offered[active]) pick(offered[active]);
      else finish({ itemName: text, unitType }, true);
    }
  }

  function onBlur(e) {
    if (sheet || e.currentTarget.contains(e.relatedTarget)) return;
    if (e.currentTarget.contains(document.activeElement)) return;   // another window came to the front
    finish({ itemName: text, unitType }, false);
  }

  const label = translateValue("meal", meal.type);
  const unitSelect = (
    <label className="fw-unit">
      {t("menus.servedIn")}
      <select value={unitType} onChange={e => setUnit(e.target.value)}>
        {UNITS.map(u => <option key={u} value={u}>{t(`menuForm.units.${u}`)}</option>)}
      </select>
    </label>
  );

  return (
    <div className={sheet ? "fw-form fw-form--sheet" : "fw-form"} onBlur={onBlur}
      onKeyDown={e => { if (e.key === "Escape" && !sheet) { e.stopPropagation(); cancel(); } }}>
      <input
        ref={input} value={text} maxLength={MAX_DISH} autoComplete="off" enterKeyHint="done"
        onChange={e => { setText(e.target.value); setTyped(true); setActive(-1); }} onKeyDown={onKeyDown}
        placeholder={t("menus.dish")} aria-label={`${label}, ${dayLabel}`}
        role="combobox" aria-expanded={offered.length > 0} aria-autocomplete="list" aria-controls={`${id}-list`}
        aria-activedescendant={offered[active] ? `${id}-${active}` : undefined}
      />
      <div className="fw-pop">
        {sheet && unitSelect}
        <ul id={`${id}-list`} role="listbox" aria-label={t("menus.servedBefore")}>
          {offered.map((d, i) => (
            <li key={d.itemName} id={`${id}-${i}`} role="option" aria-selected={i === active}
              onMouseDown={e => e.preventDefault()} onClick={() => pick(d)}>{d.itemName}</li>
          ))}
        </ul>
        {!sheet && unitSelect}
      </div>
      {sheet && (
        <div className="fw-acts">
          {value && <button className="pu-act pu-act--plain" onClick={() => finish({ itemName: "", unitType }, true)}>{t("menus.remove")}</button>}
          <button className="pu-act pu-act--out" onClick={() => (text.trim() || value ? finish({ itemName: text, unitType }, true) : input.current.focus())}>{t("common:actions.save")}</button>
        </div>
      )}
    </div>
  );
}
