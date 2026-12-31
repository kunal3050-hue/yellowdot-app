/**
 * studentView.js — what the Students list says about a child, worked out in one
 * place for the desktop and the phone.
 */
import { arrivedAt, clock, leftAt } from "../liveDashboard/derive";

export const VIEWS = ["active", "missing", "left"];

export const idOf = s => s.Student_ID || s.id;
export const isActive = s => (s.Status || "Active") === "Active";
export const firstName = s => (s.Student_Name || "").trim().split(/\s+/)[0] || "";

export function parentsOf(s) {
  return [
    { role: "father", name: s.Father_Name, phone: s.Father_WhatsApp },
    { role: "mother", name: s.Mother_Name, phone: s.Mother_WhatsApp },
  ].filter(p => p.name || p.phone);
}

/** "Rohit & Kavya", or the one parent's full name; the quick view has the rest. */
export function parentNames(s) {
  const names = parentsOf(s).map(p => (p.name || "").trim()).filter(Boolean);
  if (names.length < 2) return names[0] || "–";
  // First names alone would leave "Dr." or an initial, so those stay whole.
  return names.map(n => { const first = n.split(/\s+/)[0]; return first.length > 2 && !first.endsWith(".") ? first : n; }).join(" & ");
}

/**
 * `allergies` maps the children whose record answers the question to their
 * allergy, "" meaning none; null while it is not known.
 */
export function allergyOf(s, allergies) {
  if (!allergies) return { state: "unknown" };
  const text = allergies[idOf(s)];
  if (text === undefined) return { state: "unanswered" };
  return text ? { state: "has", text } : { state: "none" };
}

/** What the school still has to ask for: "allergies", "phone", "birthday". */
export function missingOf(s, allergies) {
  return [
    allergyOf(s, allergies).state === "unanswered" && "allergies",
    !parentsOf(s).some(p => p.phone) && "phone",
    !s.DOB && "birthday",
  ].filter(Boolean);
}

/** Today at school, from today's register; null while it is not known. */
export function todayOf(s, register) {
  if (!register) return null;
  const e = register[idOf(s)];
  if (!e) return { state: "notIn" };
  if (e.status === "Absent") return { state: "absent" };
  const left = !!(e.checkOut || e.checkOutAt);
  const at = left ? leftAt(e) : arrivedAt(e);
  return { state: left ? "home" : "in", time: at ? clock(at) : "" };
}

/** The translation key and values for todayOf(). */
export function todayText(today, t) {
  if (!today) return "–";
  const timed = today.time && (today.state === "in" || today.state === "home");
  return t(`students.today.${today.state}${timed ? "At" : ""}`, { time: today.time });
}

const inView = {
  active:  s => isActive(s),
  missing: (s, allergies) => isActive(s) && missingOf(s, allergies).length > 0,
  left:    s => !isActive(s),
};

/** The children to list, and how many each view holds for the chosen class. */
export function pick(students, allergies, { view, cls, search }) {
  const inClass = students.filter(s => !cls || s.Class === cls);
  const counts = Object.fromEntries(VIEWS.map(v => [v, inClass.filter(s => inView[v](s, allergies)).length]));
  const q = search.trim().toLowerCase();
  const digits = /^[\d\s+-]+$/.test(q) ? q.replace(/\D/g, "") : "";
  const rows = inClass
    .filter(s => inView[view](s, allergies))
    .filter(s => !q
      || [s.Student_Name, idOf(s), s.Father_Name, s.Mother_Name].some(v => String(v || "").toLowerCase().includes(q))
      || (digits && [s.Father_WhatsApp, s.Mother_WhatsApp].some(v => String(v || "").replace(/\D/g, "").includes(digits))))
    .sort((a, b) => (a.Student_Name || "").localeCompare(b.Student_Name || ""));
  return { rows, counts };
}
