/**
 * helpers.js — reading and labelling a child on the Gate Register.
 * Shared by DesktopRegister.jsx and PhoneRegister.jsx.
 */

export function initials(name = "") {
  return (name || "?").trim().split(" ").map(w => w[0]).slice(0, 2).join("").toUpperCase();
}

// Curated soft gradient pairs for photo-less avatars — a child always gets
// the same one (deterministic hash of their name), so colors stay
// consistent across visits rather than looking random.
const AVATAR_GRADIENTS = [
  ["var(--yd-yellow-light)", "#FBBF24"], // warm yellow
  ["#BFDBFE", "#60A5FA"], // sky blue
  ["#FBCFE8", "#F472B6"], // pink
  ["#C7D2FE", "#818CF8"], // indigo
  ["#BBF7D0", "#34D399"], // mint
  ["var(--yd-warning-soft)", "#FB923C"], // peach
  ["#DDD6FE", "var(--yd-info)"], // lavender
  ["#99F6E4", "#2DD4BF"], // teal
];
function hashStr(s) {
  let h = 0;
  for (let i = 0; i < s.length; i++) { h = (h << 5) - h + s.charCodeAt(i); h |= 0; }
  return Math.abs(h);
}
export function avatarGradient(name) {
  const [from, to] = AVATAR_GRADIENTS[hashStr(name || "?") % AVATAR_GRADIENTS.length];
  return `linear-gradient(135deg, ${from}, ${to})`;
}

// Contextual "nothing to show" copy per active filter, so an empty grid
// reads as good news ("everyone's arrived!") rather than a dead end.
export function emptyStateFor(statusFilter, search, classFilter) {
  if (search || classFilter) return { text: "No students match your search." };
  switch (statusFilter) {
    case "NOT_ARRIVED":      return { text: "Everyone has checked in!" };
    case "CHECKED_IN":       return { text: "No one has arrived yet." };
    case "CHECKED_OUT":      return { text: "No pickups yet today." };
    case "PENDING_APPROVAL": return { text: "No pickup requests waiting." };
    default:                 return { text: "No students found." };
  }
}

export function fmtTime(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true });
}

/** What the row says under the name, and how loudly. The parent's answer wins. */
export function noteFor({ detail, approved, pending, rejected }) {
  const { status, time, collector, absent } = detail;
  if (status === "CHECKED_IN") {
    if (approved) return { tone: "good", text: `Parent approved ${approved.personName || "Unknown"}` };
    if (pending)  return { tone: "wait", text: "Waiting on parent" };
    if (rejected) return { tone: "bad",  text: `Parent said no to ${rejected.personName || "Unknown"}` };
    return { good: true, text: time ? `In at ${fmtTime(time)}` : "Present" };
  }
  if (status === "CHECKED_OUT") {
    const by = collector && collector !== "Staff" ? ` by ${collector}` : "";
    return { text: `Picked up${by}${time ? ` · ${fmtTime(time)}` : ""}` };
  }
  return absent ? { tone: "bad", text: "Absent today" } : null;
}

export function stuId(s)     { return s.Student_ID  || s.id          || ""; }
export function stuName(s)   { return s.Student_Name || s.name        || "—"; }
export function stuCls(s)    { return s.Class        || s.class       || "—"; }
export function stuPhoto(s)  { return s.Profile_Image || s.profileImage || ""; }
export function stuPhone(s)  { return s.Phone        || s.phone       || s.Parent_Phone || s.Mobile || ""; }
export function stuParent(s) { return s.Parent_Name  || s.parentName  || s.Father_Name  || s.Mother_Name || ""; }
export function stuAdmNo(s)  { return s.Admission_No || s.admissionNo || stuId(s); }
