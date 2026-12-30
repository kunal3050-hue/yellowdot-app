/**
 * demoSchool.js — the sample school shown to prospects sends nothing out
 * ─────────────────────────────────────────────────────────────────────────────
 * Little Stars runs on the live system beside real schools, and whoever is
 * being shown it can press every button. So a school whose tenants/{id} says
 * isDemo:
 *   - sends no email, WhatsApp, SMS or phone alert. Each sender asks
 *     isDemoSchool() first; the bell and the lists inside the app still work.
 *   - cannot be given a real email address. Sign-in finds a person's school and
 *     children by email, so a real parent's address typed into a sample child
 *     could attach that parent to the sample school.
 */
const { db } = require("../firebaseAdmin");

const DEMO_SCHOOL_ID = "little-stars";
const DEMO_REASON    = "This is a sample school, so nothing is sent.";
const EMAIL          = /[^\s@<>"',;:]+@[^\s@<>"',;:]+\.[^\s@<>"',;:]+/g;
const KEEP_MS        = 5 * 60 * 1000;
const cache          = new Map();

async function isDemoSchool(schoolId) {
  if (!schoolId) return false;
  if (schoolId === DEMO_SCHOOL_ID) return true;       // needs no lookup, so it cannot fail
  const hit = cache.get(schoolId);
  if (hit && Date.now() - hit.at < KEEP_MS) return hit.demo;
  try {
    const snap = await db.collection("tenants").doc(schoolId).get();
    const demo = snap.exists && snap.data().isDemo === true;
    cache.set(schoolId, { demo, at: Date.now() });
    return demo;
  } catch { return false; }                            // a real school's messages must not stop here
}

/** The first address in `body` that could belong to a real person. */
function realEmailIn(body) {
  const found = JSON.stringify(body || {}).match(EMAIL) || [];
  return found.find(e => !e.toLowerCase().endsWith(".demo")) || "";
}

/** Runs for every signed-in request, from authenticate(). */
async function demoSchoolGuard(req, res, next) {
  if (!["POST", "PUT", "PATCH"].includes(req.method) || !realEmailIn(req.body)) return next();
  if (!(await isDemoSchool(req.user?.schoolId))) return next();
  return res.status(400).json({
    success: false, code: "DEMO_SCHOOL",
    error: "This is a sample school. Please use a made-up email ending in .demo, like name@littlestars.demo.",
  });
}

module.exports = { isDemoSchool, realEmailIn, demoSchoolGuard, DEMO_SCHOOL_ID, DEMO_REASON };
