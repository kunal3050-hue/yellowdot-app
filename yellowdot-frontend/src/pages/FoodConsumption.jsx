/**
 * FoodConsumption.jsx — /food-consumption, "Consumption Log"
 * ─────────────────────────────────────────────────────────────────────
 * One class, one day, one meal at a time: staff choose how much each child ate,
 * or log everyone left in one go. Every choice saves itself and can be undone
 * for a few seconds; the parent is told only after that (foodConsumptionController).
 *
 * This page owns the data and the saving. meals/MealLog.jsx draws it, on a
 * desktop and on a phone.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useToast } from "../components/ui";
import { useAuth } from "../contexts/AuthContext";
import { useIsMobile } from "../hooks/useIsMobile";
import foodConsumptionService from "../services/foodConsumptionService";
import foodMenuService from "../services/foodMenuService";
import { MEAL_ICONS } from "../staffMobile/components/phoneFood";
import { classesOf } from "../staffMobile/components/PhoneUI";
import { schoolToday } from "../utils/schoolDate";
import MealLog from "./meals/MealLog";

const REFRESH_MS = 60_000;
const UNDO_MS = 10_000;   // the server waits a little longer (foodConsumptionService.tellAfter)

/**
 * One slot per meal, in the order they are eaten; the server returns them in no
 * particular order. A day entered twice keeps the last, as Food Menu shows it.
 */
function mealSlots(rows) {
  const order = Object.keys(MEAL_ICONS);
  return [...new Map(rows.map(m => [m.mealType, m])).values()]
    .sort((a, b) => order.indexOf(a.mealType) - order.indexOf(b.mealType));
}

const cellId = (date, studentId, mealType) => `${date}__${studentId}__${mealType}`;
const without = (map, id) => { const next = { ...map }; delete next[id]; return next; };

/** What is recorded for a class on a day, and who came. */
async function fetchLog(date, cls) {
  const [list, came] = await Promise.all([
    foodConsumptionService.getConsumption({ date, class: cls }),
    foodConsumptionService.getPresent(date).then(r => new Set(r.studentIds), () => null),
  ]);
  if (!Array.isArray(list)) throw new Error("no entries in reply");
  const entries = {};
  for (const e of list) if (e.status) entries[cellId(date, e.studentId, e.mealType)] = Number(e.quantity) || 0;
  return { entries, came };
}

export default function FoodConsumption() {
  const isMobile = useIsMobile();
  const canCreateMenu = useAuth().canDo("food_menu", "create");
  const { t } = useTranslation("staff");
  const { show: toast } = useToast();

  const [date, setDate]             = useState(() => schoolToday());
  const [pickedClass, setClass]     = useState("");
  const [pickedMeal, setMeal]       = useState("");
  const [showAway, setShowAway]     = useState(false);
  const [bulk, setBulk]             = useState(1);
  const [loggingAll, setLoggingAll] = useState(false);
  const [undo, setUndo]             = useState(null);   // { cells: [{ cell, before }], quantity }

  const [students, setStudents] = useState({});         // { list } or { failed }
  const [menu, setMenu]         = useState({});         // { date, slots } or { date, failed }
  const [log, setLog]           = useState({});         // { scope, entries, came } or { scope, failed }
  const [edits, setEdits]       = useState({});         // cellId → { quantity, failed }: chosen here, not saved yet
  // { studentId: "peanuts" }. A failed load must be said out loud: without
  // it, "no warning" would look like "no allergy".
  const [allergies, setAllergies]             = useState({});
  const [allergiesFailed, setAllergiesFailed] = useState(false);

  // The classes children are really in, not a fixed list.
  const classes = useMemo(() => classesOf(students.list || []), [students]);
  const cls     = pickedClass || classes[0] || "";
  const scope   = `${date}__${cls}`;

  // ── Loading ────────────────────────────────────────────────────────────────
  const wanted  = useRef("");             // the class and day on screen: answers for another are dropped
  const changes = useRef(0);              // saves started or finished: a list asked for before one is out of date
  const queue   = useRef(new Map());      // cellId → its last save, so two choices for one child arrive in order

  const loadStudents = useCallback(() => foodConsumptionService.getStudents().then(list => {
    if (!Array.isArray(list)) throw new Error("no students in reply");
    setStudents({ list: list.filter(s => !s.Status || s.Status === "Active").sort((a, b) => a.Student_Name.localeCompare(b.Student_Name)) });
  }).catch(() => setStudents({ failed: true })), []);
  const loadAllergies = useCallback(() => foodConsumptionService.getAllergies().then(found => {
    if (!found) throw new Error("no allergies in reply");
    setAllergies(found); setAllergiesFailed(false);
  }).catch(() => setAllergiesFailed(true)), []);
  const loadMenu = useCallback(day => foodMenuService.getMenus({ date: day }).then(
    rows => ({ date: day, slots: mealSlots(Array.isArray(rows) ? rows : []) }),
    () => ({ date: day, failed: true }),
  ).then(found => { if (wanted.current.startsWith(day)) setMenu(found); }), []);
  const loadLog = useCallback(async (day, inClass) => {
    const key = `${day}__${inClass}`;
    try {
      let before, found;
      do { before = changes.current; found = await fetchLog(day, inClass); } while (changes.current !== before && wanted.current === key);
      if (wanted.current === key) setLog({ scope: key, ...found });
    } catch { if (wanted.current === key) setLog({ scope: key, failed: true }); }
  }, []);

  useEffect(() => { loadStudents(); loadAllergies(); }, [loadStudents, loadAllergies]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { wanted.current = scope; if (cls) loadLog(date, cls); }, [scope, date, cls, loadLog]);
  useEffect(() => { loadMenu(date); }, [date, loadMenu]);
  // Other phones log meals too. In the background: a failure waits for the next try.
  useEffect(() => {
    if (!cls) return;
    const refresh = () => {
      if (document.visibilityState !== "visible") return;
      const before = changes.current;
      fetchLog(date, cls).then(found => {
        if (changes.current === before && wanted.current === scope) setLog({ scope, ...found });
      }, () => {});
    };
    const timer = setInterval(refresh, REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    return () => { clearInterval(timer); document.removeEventListener("visibilitychange", refresh); };
  }, [scope, date, cls]);
  useEffect(() => {
    if (!undo) return;
    const timer = setTimeout(() => setUndo(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [undo]);

  function retry() {
    if (students.failed) { setStudents({}); loadStudents(); }
    if (menu.failed) { setMenu({}); loadMenu(date); }
    if (log.failed) { setLog({}); loadLog(date, cls); }
  }

  // ── Derived ────────────────────────────────────────────────────────────────
  const failed  = students.failed || (menu.date === date && menu.failed) || (log.scope === scope && log.failed);
  const loading = !failed && (!students.list || menu.date !== date || (!!cls && log.scope !== scope));
  const ready   = !failed && !loading;
  const slots   = ready ? menu.slots : [];
  const slot    = slots.find(m => m.mealType === pickedMeal) || slots[0] || null;
  const entries = ready ? log.entries || {} : {};

  /** What is chosen for a child and meal: null when nothing is. */
  const chosen = (studentId, mealType) => {
    const id = cellId(date, studentId, mealType);
    return (id in edits ? edits[id].quantity : entries[id]) ?? null;
  };
  const hasFailed = (studentId, mealType) => !!edits[cellId(date, studentId, mealType)]?.failed;
  const isLogged  = (studentId, mealType) => chosen(studentId, mealType) !== null && !hasFailed(studentId, mealType);

  const children = (students.list || []).filter(s => s.Class === cls);
  // If nobody here is marked in, hiding those who "are not in" would hide them all.
  const unmarked = !children.some(s => log.came?.has(s.Student_ID));
  const isIn = s => unmarked || log.came.has(s.Student_ID) || slots.some(m => chosen(s.Student_ID, m.mealType) !== null);
  const inToday = children.filter(isIn);
  const left    = slot?.itemName ? inToday.filter(s => chosen(s.Student_ID, slot.mealType) === null) : [];

  const tabs = slots.map(m => ({ type: m.mealType, done: inToday.filter(s => isLogged(s.Student_ID, m.mealType)).length }));
  const rows = !slot ? [] : (showAway ? children : inToday).map(s => ({
    id: s.Student_ID, name: s.Student_Name, photo: s.Profile_Image, allergy: allergies[s.Student_ID],
    quantity: chosen(s.Student_ID, slot.mealType), failed: hasFailed(s.Student_ID, slot.mealType),
  }));

  // ── Saving ─────────────────────────────────────────────────────────────────
  /** Saves one amount, or clears it when `quantity` is null. Resolves to whether it went through. */
  function write(cell, quantity) {
    const { student, slot: meal, date: day } = cell;
    const id = cellId(day, student.Student_ID, meal.mealType);
    changes.current++;
    setEdits(old => ({ ...old, [id]: { quantity } }));
    const send = () => quantity === null
      ? foodConsumptionService.clearConsumption({ date: day, studentId: student.Student_ID, mealType: meal.mealType })
      : foodConsumptionService.saveConsumption({
        date: day, studentId: student.Student_ID, studentName: student.Student_Name, class: student.Class,
        mealType: meal.mealType, foodItem: meal.itemName || "", quantity: String(quantity), unit: meal.unitType || "pcs",
      });
    const saving = (queue.current.get(id) || Promise.resolve()).then(send).then(() => true, () => false).then(ok => {
      changes.current++;
      if (queue.current.get(id) !== saving) return ok;   // a later choice for this child decides what is shown
      queue.current.delete(id);
      if (ok) {
        setLog(old => old.entries ? { ...old, entries: quantity === null ? without(old.entries, id) : { ...old.entries, [id]: quantity } } : old);
        setEdits(old => without(old, id));
      } else setEdits(old => ({ ...old, [id]: { quantity, failed: true } }));
      return ok;
    });
    queue.current.set(id, saving);
    return saving;
  }

  const recorded = (map, cell) => map[cellId(cell.date, cell.student.Student_ID, cell.slot.mealType)] ?? null;

  async function choose(studentId, quantity) {
    const cell = { student: children.find(s => s.Student_ID === studentId), slot, date };
    const before = recorded(entries, cell);
    if (await write(cell, quantity)) setUndo({ cells: [{ cell, before }], quantity });
  }

  async function logAll() {
    if (loggingAll || !left.length) return;
    setLoggingAll(true);
    try {
      // Someone may have logged a child on another phone since the last refresh.
      const fresh = await fetchLog(date, cls);
      const cells = left.map(student => ({ student, slot, date })).filter(cell => recorded(fresh.entries, cell) === null);
      if (wanted.current === scope) setLog({ scope, ...fresh });
      const saved = await Promise.all(cells.map(cell => write(cell, bulk)));
      const done  = cells.filter((_, i) => saved[i]);
      if (done.length) setUndo({ cells: done.map(cell => ({ cell, before: null })), quantity: bulk });
      if (done.length < cells.length) toast(t("meals.someNotSaved", { count: cells.length - done.length }), "error");
    } catch { toast(t("meals.logAllFailed"), "error"); }
    finally { setLoggingAll(false); }
  }

  function undoLast() {
    undo.cells.forEach(({ cell, before }) => write(cell, before));
    setUndo(null);
  }

  return (
    <MealLog
      phone={isMobile} loading={loading} failed={failed} onRetry={retry} canCreateMenu={canCreateMenu}
      date={date} today={schoolToday()} onDate={setDate}
      classes={classes} cls={cls} onClass={next => { setClass(next); setShowAway(false); }}
      tabs={tabs} total={inToday.length} slot={slot} onMeal={setMeal}
      rows={rows} onChoose={choose} allergiesFailed={allergiesFailed} onRetryAllergies={loadAllergies}
      unmarked={ready && unmarked && !!log.came && children.length > 0}
      away={children.length - inToday.length} showAway={showAway} onShowAway={() => setShowAway(!showAway)}
      left={left.length} bulk={bulk} onBulk={setBulk} loggingAll={loggingAll} onLogAll={logAll}
      undo={undo && { name: undo.cells[0].cell.student.Student_Name, count: undo.cells.length, quantity: undo.quantity, unit: undo.cells[0].cell.slot.unitType }}
      onUndo={undoLast}
    />
  );
}
