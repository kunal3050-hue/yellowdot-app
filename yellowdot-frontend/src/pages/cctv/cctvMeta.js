/**
 * cctvMeta.js — reading cameras, their class times and the viewing log.
 * Pure functions only.
 */

export const CONFIGURE_ROLES = new Set(["super_admin", "developer", "admin"]);                              // add, edit, delete
export const TEST_ROLES      = new Set([...CONFIGURE_ROLES, "center_admin", "center_owner"]);
export const LOG_ROLES       = new Set(["super_admin", "developer"]);
// Each mirrors cctvRoutes.js on the server.

export const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const BRANDS = ["Hikvision", "Dahua", "CP Plus", "TP-Link", "Other"];
// Used only until the school has set up its own classes.
export const FALLBACK_CLASSES = ["Daycare", "Playgroup", "Nursery", "LKG", "UKG"];

const key = s => String(s || "").trim().toLowerCase();
export const toMin = t => { const [h, m] = String(t || "0:0").split(":").map(Number); return h * 60 + (m || 0); };

/** Class times are written in school time, whatever the device is set to (as cctvAccessResolver.js). */
export function schoolNow(ms) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Kolkata", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(new Date(ms));
  const get = type => parts.find(p => p.type === type).value;
  return { day: DAYS.indexOf(get("weekday")), mins: Number(get("hour")) * 60 + Number(get("minute")) };
}
export const schoolDate = ms => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata" }).format(new Date(ms));

const span = e => toMin(e.endTime) - toMin(e.startTime);

/**
 * The class in the room now. An all-day Daycare entry often runs underneath a
 * shorter class, and the shorter one is what is really on, so it wins.
 */
export function classNow(cam, { day, mins }) {
  return (cam.timeline || [])
    .filter(e => (e.days || []).includes(day) && mins >= toMin(e.startTime) && mins < toMin(e.endTime))
    .sort((a, b) => span(a) - span(b))[0] || null;
}

/** What to call a camera on the wall: { title, detail }. */
export function tileName(cam, now) {
  const on = classNow(cam, now);
  if (on) return { title: on.classroom, detail: `${cam.cameraName}, until ${on.endTime}` };
  if (cam.timeline?.length) return { title: cam.cameraName, detail: "No class now" };
  return { title: cam.classroom || cam.cameraName, detail: cam.classroom ? cam.cameraName : "" };
}

/** One day's entries, stacked so that overlapping ones never cover each other. */
export function dayLanes(cam, day) {
  const lanes = [];
  (cam.timeline || [])
    .filter(e => (e.days || []).includes(day))
    .sort((a, b) => toMin(a.startTime) - toMin(b.startTime) || span(b) - span(a))
    .forEach(e => {
      const free = lanes.find(l => toMin(l[l.length - 1].endTime) <= toMin(e.startTime));
      if (free) free.push(e); else lanes.push([e]);
    });
  return lanes;
}

/** The hours the board shows, in whole hours: 08 to 18, wider if a class needs it. */
export function boardHours(cameras) {
  const all = cameras.flatMap(c => c.timeline || []);
  return {
    from: Math.min(8,  ...all.map(e => Math.floor(toMin(e.startTime) / 60))),
    to:   Math.max(18, ...all.map(e => Math.ceil(toMin(e.endTime) / 60))),
  };
}

export const classTone = name => (key(name) === "daycare" ? "care" : "class");

// ── Recorder address ────────────────────────────────────────────────────────
const dahua = ({ ip, port, channel }) => `rtsp://${ip}:${port}/cam/realmonitor?channel=${channel}&subtype=0`;
const ADDRESS = {
  Hikvision: ({ ip, port, channel }) => `rtsp://${ip}:${port}/Streaming/Channels/${channel}01`,
  Dahua: dahua,
  "CP Plus": dahua,
};
export const hasAddress = brand => !!ADDRESS[brand];
/** The stored address, never with the login in it. "" when it cannot be made. */
export function recorderAddress({ brand, ip, port, channel }) {
  const host = String(ip || "").trim();
  if (!ADDRESS[brand] || !host) return "";
  return ADDRESS[brand]({ ip: host, port: String(port || "").trim() || "554", channel: String(channel || "").trim() || "1" });
}

/** What a camera test found, and what to do about it. */
export function testWords(r) {
  if (r.ok) return "The recorder answers and the login works.";
  return {
    config:      "The recorder address is missing.",
    reachable:   "The recorder cannot be reached. Check that it is switched on and that the school's internet is working.",
    credentials: "The recorder refused the username or password.",
    channel:     "The recorder answers, but there is no camera on this number. Check the camera number.",
  }[r.failedStage] || r.message || "The camera could not be tested.";
}

// ── Who watched ─────────────────────────────────────────────────────────────
// The raw code stays in the tooltip: it is what to look for in cctvController.js.
export const DENY_REASONS = {
  "parent-cctv-disabled":   "Parent viewing is off",
  "master-switch-off":      "Parent viewing is off",
  "outside-school-hours":   "Outside viewing hours",
  "not-school-hours":       "Outside viewing hours",
  "child-not-present":      "Child has not checked in",
  "child-checked-out":      "Child has checked out",
  "no-camera":              "No camera for the child's class",
  "no-camera-in-classroom": "No camera for the child's class",
  "no-active-slot":         "No class on this camera at that time",
  "not-child-classroom":    "Another class was in the room",
  "different-center":       "Camera is at another centre",
  "different-school":       "Camera is at another school",
  "camera-unavailable":     "Camera has been deleted",
  "camera-off":             "Camera is switched off",
  "not-linked":             "No child linked to this parent",
  "child-missing":          "The child's record was not found",
  "not-parent":             "Not a parent account",
  "classroom-not-assigned": "Not this teacher's class",
  "role-not-permitted":     "Role cannot watch cameras",
  "engine-not-provisioned": "Live video is not set up",
  "server-error":           "Server error",
};

const JOIN_MS = 3 * 60_000;

/**
 * One line per sitting. Opening the wall starts every camera at once, and a
 * parent's phone starts a new entry every 90 seconds, so entries by the same
 * person less than three minutes apart are one visit. Newest first, as given.
 */
export function groupViews(logs) {
  const groups = [];
  const latest = {};
  [...logs].reverse().forEach(l => {
    if (l.event !== "LIVE_VIEW_STARTED" && l.event !== "LIVE_VIEW_DENIED") return;
    const refused = l.event === "LIVE_VIEW_DENIED";
    const at = Date.parse(l.ts);
    const until = at + (l.durationSec || 0) * 1000;
    const who = `${l.userId}|${refused ? l.reason : ""}`;
    let g = latest[who];
    if (!g || at - g.until > JOIN_MS) {
      g = latest[who] = {
        id: l.id, refused, from: at, until, places: [],
        name: l.userName || l.userEmail || "Unknown", email: l.userEmail || "",
        userId: l.userId, role: l.role, reason: l.reason || "", ip: l.ip || "",
      };
      groups.push(g);
    }
    g.until = Math.max(g.until, until);
    const place = l.kind === "parent" ? l.classroom || l.cameraName : l.cameraName || l.classroom;
    if (place && !g.places.includes(place)) g.places.push(place);
  });
  return groups.reverse();
}

export const clock = ms => new Date(ms).toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
export const roleWord = r => ({ super_admin: "Super admin", center_admin: "Centre admin", center_owner: "Centre owner" }[r]
  || (r ? r[0].toUpperCase() + r.slice(1).replace(/_/g, " ") : ""));

export const cctvError = (e, fallback) => e?.response?.data?.error || e?.response?.data?.message || fallback;
