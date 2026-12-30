/** Turns a demo-school record into a Little Stars one. Used by seedDemoSchool.js. */
const SOURCE_ID = "demo-school";
const SCHOOL_ID = "little-stars";
const CENTER_ID = "little-stars-main";

const WORDS = [
  [/demo-school/g, SCHOOL_ID],
  [/demo-centre-north/g, CENTER_ID],
  [/@(?!littlestars\.demo)[A-Za-z0-9-]+(\.[A-Za-z0-9-]+)+/g, "@littlestars.demo"],   // no address a real person could have
  [/(?<![A-Za-z0-9])demo-/g, "ls-"],
  [/(?<![A-Za-z0-9])stu-(\d+)/g, "star-$1"],
  [/(?<![A-Za-z0-9])cls-/g, "room-"],
  [/\bMH ?\d\d ?[A-Z]{1,2} ?(\d{4})\b/g, "VAN $1"],            // no real number plates
  [/\bSeawoods\b/g, "Vashi"],                                // not an area a real customer is in
  [/KUE BOXS Demo Preschool/g, "Little Stars Preschool"],
  [/ on (her|his) own today/g, " without any help today"],
  // Staff and parents who sound like people, not test data.
  [/Omar Owner/g, "Anjali Mehta"], [/Priya Principal/g, "Farida Contractor"], [/Chandra Admin/g, "Rahul Sawant"],
  [/(Tara|Tina) Teacher/g, "Neha Kulkarni"], [/Rhea Reception/g, "Sunita More"], [/Anil Accounts/g, "Prakash Shetty"],
  [/Meera Parent/g, "Isha Joshi"], [/Demo Family/g, "Pallavi Rao"],
  [/\bSharma\b/g, "Joshi"], [/\bPatel\b/g, "Deshmukh"], [/\bIyer\b/g, "Rao"], [/\bNair\b/g, "Pillai"],
  [/\bReddy\b/g, "Chavan"], [/\bKapoor\b/g, "Arora"], [/\bMenon\b/g, "Thomas"], [/\bBose\b/g, "Sen"],
];
const FIRST_LAST = {
  "Omar": "Anjali", "Owner": "Mehta", "Priya": "Farida", "Principal": "Contractor", "Chandra": "Rahul", "Admin": "Sawant",
  "Tara": "Neha", "Teacher": "Kulkarni", "Rhea": "Sunita", "Reception": "More", "Anil": "Prakash", "Accounts": "Shetty",
};
/** An Indian mobile, however it is spaced. The result starts with 1, which none does. */
const MOBILE = /^(\+?91[ -]?)?[6-9]\d{4}[ -]?\d{5}$/;
const deadNumber = s => `10000${s.replace(/\D/g, "").slice(-5)}`;

const escape = s => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const words  = s => WORDS.reduce((v, [from, to]) => v.replace(from, to), s);

/**
 * `ids` are the ids of every record being copied. One the words above leave
 * unchanged gets an "ls-" prefix, in the record itself and wherever another
 * record points at it, alone or inside a joined id ("cf-photo__stu-002").
 */
function renamer(ids) {
  const plain = [...new Set(ids)].filter(id => words(id) === id).sort((a, b) => b.length - a.length);
  const known = plain.length
    ? new RegExp(`(?<![A-Za-z0-9-])(${plain.map(escape).join("|")})(?![A-Za-z0-9-])`, "g") : null;
  const text = s => {
    if (MOBILE.test(s)) return deadNumber(s);
    return words(known ? s.replace(known, "ls-$1") : s);
  };
  const deep = (v, key) => {
    if (typeof v === "string") {
      return (key === "firstName" || key === "lastName") && FIRST_LAST[v] ? FIRST_LAST[v] : text(v);
    }
    if (Array.isArray(v)) return v.map(x => deep(x, key));
    if (v && Object.getPrototypeOf(v) === Object.prototype) {
      return Object.fromEntries(Object.entries(v).map(([k, x]) => [text(k), deep(x, k)]));
    }
    return v;   // numbers, booleans, null, Firestore timestamps
  };
  return v => deep(v);
}

module.exports = { renamer, SOURCE_ID, SCHOOL_ID, CENTER_ID };
