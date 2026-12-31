/**
 * FoodMenu.jsx — the school's food menu, planned a week at a time
 * ─────────────────────────────────────────────────────────────────────
 * One dish per meal, saved as soon as it is entered. A dish shows at once and is
 * marked "Not saved" if the server refuses it, so nothing typed is lost.
 *
 * This page owns the data and the actions. foodMenu/DesktopMenus.jsx and, on a
 * phone, staffMobile/screens/PhoneMenus.jsx only draw them.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { useTranslation } from "react-i18next";
import DeleteConfirmModal from "../components/food/DeleteConfirmModal";
import { useToast } from "../components/ui";
import { useAuth } from "../contexts/AuthContext";
import { useIsMobile } from "../hooks/useIsMobile";
import foodMenuService from "../services/foodMenuService";
import { formatDay, weekOf } from "../staffMobile/components/phoneFood";
import PhoneMenus from "../staffMobile/screens/PhoneMenus";
import { schoolToday } from "../utils/schoolDate";
import DesktopMenus from "./foodMenu/DesktopMenus";
import { addDays, dishesByMeal, planOf, slotKey } from "./foodMenu/menuPlan";
import "./foodMenu/foodMenu.css";

const WEEKS_AHEAD = 4;
const without = (drafts, key) => { const rest = { ...drafts }; delete rest[key]; return rest; };

export default function FoodMenu() {
  const isMobile = useIsMobile();
  const { t } = useTranslation("staff");
  const { show: toast } = useToast();
  const { canDo } = useAuth();
  const can = { create: canDo("food_menu", "create"), edit: canDo("food_menu", "edit"), delete: canDo("food_menu", "delete") };

  const today = schoolToday();
  const maxDay = weekOf(addDays(today, 7 * WEEKS_AHEAD))[6];
  const location = useLocation();
  const [day, setDay] = useState(() => location.state?.day || today);   // on a desktop, any day of the week shown

  const [menus, setMenus]     = useState([]);
  const [drafts, setDrafts]   = useState({});     // { slotKey: { itemName, unitType, failed } } not yet saved
  const [loading, setLoading] = useState(true);
  const [error, setError]     = useState(false);
  const [copying, setCopying] = useState(false);
  const [clearing, setClearing] = useState(null); // the day being cleared

  // Counts changes made here: a list asked for before one is out of date, so ask again.
  const changes = useRef(0);
  const queues  = useRef({});                     // one save at a time for each meal
  const loaded  = useRef(false);

  const load = useCallback(async function read() {
    const seen = changes.current;
    try {
      const rows = await foodMenuService.getMenus();
      if (seen !== changes.current) return read();
      setMenus(Array.isArray(rows) ? rows : []);
      setError(false);
      loaded.current = true;
    } catch {
      if (!loaded.current) setError(true);        // a failed refresh keeps what is on screen
    }
    setLoading(false);
  }, []);
  useEffect(() => {
    load();
    const onShow = () => { if (document.visibilityState === "visible") load(); };
    document.addEventListener("visibilitychange", onShow);
    return () => document.removeEventListener("visibilitychange", onShow);
  }, [load]);

  const plan   = useMemo(() => planOf(menus, drafts), [menus, drafts]);
  const dishes = useMemo(() => dishesByMeal(menus), [menus]);

  function saveDish(date, mealType, { itemName, unitType }) {
    const now = plan[date]?.[mealType];
    if (!now?.failed && (now?.itemName || "") === itemName && (!itemName || now.unitType === unitType)) return;
    const key = slotKey(date, mealType);
    const draft = { itemName, unitType };
    setDrafts(d => ({ ...d, [key]: draft }));
    changes.current += 1;

    const send = async () => {
      try {
        const { menu } = await foodMenuService.setMeal(date, { mealType, itemName, unitType });
        setMenus(rows => [...rows.filter(m => m.date !== date || m.mealType !== mealType), ...(menu ? [menu] : [])]);
        setDrafts(d => (d[key] === draft ? without(d, key) : d));
      } catch {
        // A dish that could not be removed comes back; one that could not be saved stays, marked.
        setDrafts(d => (d[key] !== draft ? d : itemName ? { ...d, [key]: { ...draft, failed: true } } : without(d, key)));
        toast(t("menus.dishFailed"), "error");
      }
      changes.current += 1;
    };
    queues.current[key] = (queues.current[key] || Promise.resolve()).then(send);
  }

  async function copyDays(days) {
    setCopying(true);
    changes.current += 1;
    try {
      await Promise.all(Object.values(queues.current));
      const { menus: added } = await foodMenuService.copyDays(days);
      setMenus(rows => [...rows, ...added]);
      toast(t("menus.copied", { count: added.length }), "success");
    } catch {
      toast(t("menus.copyFailed"), "error");
    }
    changes.current += 1;
    setCopying(false);
  }

  async function clearDay() {
    const date = clearing;
    changes.current += 1;
    try {
      await Promise.all(Object.values(queues.current));
      await foodMenuService.deleteMenu(date);
      setMenus(rows => rows.filter(m => m.date !== date));
      setDrafts(d => Object.fromEntries(Object.entries(d).filter(([key]) => !key.startsWith(date))));
      toast(t("menuForm.deleted", { date: formatDay(date, { weekday: "short", day: "numeric", month: "short" }) }), "success");
    } catch {
      toast(t("menuForm.deleteFailed"), "error");
    }
    changes.current += 1;
    setClearing(null);
  }

  const Screen = isMobile ? PhoneMenus : DesktopMenus;
  return (
    <>
      <Screen
        loading={loading} error={error} onRetry={() => { setLoading(true); setError(false); load(); }}
        plan={plan} dishes={dishes} today={today} day={day} maxDay={maxDay} onDay={setDay}
        can={can} copying={copying} onSave={saveDish} onCopy={copyDays} onClear={setClearing}
      />
      {clearing && (
        <DeleteConfirmModal
          date={clearing} mealCount={Object.keys(plan[clearing] || {}).length}
          onConfirm={clearDay} onClose={() => setClearing(null)}
        />
      )}
    </>
  );
}
