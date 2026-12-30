/**
 * transportService.js — Transport tracking (roadmap module 46)
 * ─────────────────────────────────────────────────────────────────────
 * Schools that run their own vans set up routes (a vehicle, its driver and
 * attendant, the stops in order and which child gets on where). Each run of a
 * route is a trip. The attendant runs it on the staff phone: their phone sends
 * its GPS position while the trip screen is open, and they mark each child
 * boarded or dropped. Parents get a push for each, one more when the van is
 * close to their stop, and see the van on a map while the trip runs.
 *
 * No GPS hardware: the location is the attendant's phone. The staff app is a
 * web app, so it only sends while the trip screen is open (it holds the screen
 * awake); `stale` tells parents when the last position is old.
 *
 * Collections (names never used before; see orphaned finance collections):
 *   transportRoutes/{id}
 *     schoolId, name, vehicleNumber, driverName, driverPhone, attendantName,
 *     attendantPhone, stops: [{ id, name, landmark, lat, lng, pickupTime, dropTime }],
 *     riders: [{ studentId, stopId }], createdAt, updatedAt, updatedById, updatedByName
 *   transportTrips/{id}
 *     schoolId, routeId, routeName, vehicleNumber, direction (to_school|to_home),
 *     date, status (running|completed), startedAt, startedById, startedByName,
 *     endedAt, endedByName, lastLocation { lat, lng, accuracy, at } | null,
 *     trail: [{ lat, lng, t }] (the last TRAIL_MAX points; t in ms — Firestore
 *     cannot store arrays inside arrays), stops (as at start),
 *     riders: [{ studentId, name, stopId, status, at }], nearNotified: [stopId]
 *
 * A child rides one route. A route runs one trip at a time.
 */

const { db }  = require("../firebaseAdmin");
const notif   = require("./notificationService");
const { text } = require("./notificationText");
const { schoolToday, SCHOOL_TIMEZONE } = require("../utils/schoolDate");

const ROUTES = "transportRoutes";
const TRIPS  = "transportTrips";
const SETTINGS = "transportSettings";   // {schoolId}: { school: { lat, lng } }

const DIRECTIONS = ["to_school", "to_home"];
const RIDER_STATUSES = ["waiting", "boarded", "dropped", "absent"];
const MAX_STOPS = 40;
const MAX_RIDERS = 80;
const TRAIL_MAX = 300;               // ~75 min at one point every 15 s
/** Straight-line distance at which parents are told the van is close: about
 *  five minutes at town speeds, a little early rather than late. */
const NEAR_STOP_METERS = 1500;
/** A position less accurate than this never triggers the near-stop alert. */
const NEAR_MAX_ACCURACY = 300;
/** A position older than this is shown to parents as not updating. */
const STALE_MS = 2 * 60 * 1000;

class TransportError extends Error {
  constructor(message, status = 400, code = "INVALID") {
    super(message);
    this.name = "TransportError";
    this.status = status;
    this.code = code;
  }
}

const nowISO = () => new Date().toISOString();
const str = (v, max = 120) => String(v ?? "").trim().slice(0, max);
const isTime = v => /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
const newId = () => Math.random().toString(36).slice(2, 10);

function clockAt(iso) {
  return new Date(iso).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit", hour12: true, timeZone: SCHOOL_TIMEZONE });
}

/** Metres between two { lat, lng } points (haversine). */
function distanceMeters(a, b) {
  const R = 6371000;
  const rad = d => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

const hasPoint = p => p && Number.isFinite(p.lat) && Number.isFinite(p.lng);

function coord(v, limit, label) {
  if (v === "" || v === null || v === undefined) return null;
  const n = Number(v);
  if (!Number.isFinite(n) || Math.abs(n) > limit) throw new TransportError(`${label} is not a valid map position.`);
  return Math.round(n * 1e6) / 1e6;
}

// ── School location ──────────────────────────────────────────────────
// Where the vans start and end: drawn on the staff board and the parent's map.

async function getSchoolPoint(schoolId) {
  const snap = await db.collection(SETTINGS).doc(schoolId).get();
  const p = snap.exists ? snap.data().school : null;
  return p && Number.isFinite(p.lat) && Number.isFinite(p.lng) ? { lat: p.lat, lng: p.lng } : null;
}

async function setSchoolPoint(schoolId, body, actor) {
  const lat = coord(body?.lat, 90, "The school's position");
  const lng = coord(body?.lng, 180, "The school's position");
  const school = lat === null || lng === null ? null : { lat, lng };
  await db.collection(SETTINGS).doc(schoolId).set({
    schoolId, school, updatedAt: nowISO(), updatedById: actor.id, updatedByName: actor.name,
  }, { merge: true });
  return school;
}

// ── Children ─────────────────────────────────────────────────────────

/** The school's active children: { studentId, name, className }. */
async function listChildren(schoolId) {
  const snap = await db.collection("students").where("schoolId", "==", schoolId).get();
  return snap.docs
    .map(d => ({ id: d.id, ...d.data() }))
    .filter(s => (s.status || "Active") === "Active")
    .map(s => ({ studentId: s.studentId || s.id, name: s.studentName || s.studentId || s.id, className: s.class || "" }))
    .sort((a, b) => a.name.localeCompare(b.name));
}

// ── Routes ───────────────────────────────────────────────────────────

function toRoute(doc) {
  const d = doc.data();
  return {
    id: doc.id,
    name: d.name || "",
    vehicleNumber: d.vehicleNumber || "",
    driverName: d.driverName || "",
    driverPhone: d.driverPhone || "",
    attendantName: d.attendantName || "",
    attendantPhone: d.attendantPhone || "",
    stops: d.stops || [],
    riders: d.riders || [],
    updatedAt: d.updatedAt || null,
    updatedByName: d.updatedByName || "",
  };
}

async function listRoutes(schoolId) {
  const snap = await db.collection(ROUTES).where("schoolId", "==", schoolId).get();
  return snap.docs.map(toRoute).sort((a, b) => a.name.localeCompare(b.name));
}

async function requireRoute(schoolId, id) {
  const doc = await db.collection(ROUTES).doc(String(id || "")).get();
  if (!doc.exists || doc.data().schoolId !== schoolId) throw new TransportError("That route was not found.", 404, "NOT_FOUND");
  return toRoute(doc);
}

/** Routes with each rider's name and class, for staff screens. */
async function routesWithNames(schoolId) {
  const [routes, children] = await Promise.all([listRoutes(schoolId), listChildren(schoolId)]);
  const byId = new Map(children.map(c => [c.studentId, c]));
  return routes.map(r => ({
    ...r,
    riders: r.riders.map(x => ({ ...x, name: byId.get(x.studentId)?.name || x.studentId, className: byId.get(x.studentId)?.className || "" })),
  }));
}

async function cleanRoute(schoolId, body, selfId) {
  const name = str(body.name, 60);
  if (!name) throw new TransportError("Give the route a name.");

  const rawStops = Array.isArray(body.stops) ? body.stops : [];
  if (rawStops.length > MAX_STOPS) throw new TransportError(`A route can have at most ${MAX_STOPS} stops.`);
  const seen = new Set();
  const stops = rawStops.map((s, i) => {
    const stopName = str(s?.name, 80);
    if (!stopName) throw new TransportError(`Stop ${i + 1} needs a name.`);
    const id = str(s?.id, 20) || newId();
    if (seen.has(id)) throw new TransportError("Two stops have the same id.");
    seen.add(id);
    const lat = coord(s?.lat, 90, stopName);
    const lng = coord(s?.lng, 180, stopName);
    if ((lat === null) !== (lng === null)) throw new TransportError(`${stopName} needs both latitude and longitude, or neither.`);
    const pickupTime = str(s?.pickupTime, 5);
    const dropTime = str(s?.dropTime, 5);
    if (pickupTime && !isTime(pickupTime)) throw new TransportError(`${stopName}: the pickup time must look like 07:45.`);
    if (dropTime && !isTime(dropTime)) throw new TransportError(`${stopName}: the drop time must look like 13:15.`);
    return { id, name: stopName, landmark: str(s?.landmark, 120), lat, lng, pickupTime, dropTime };
  });

  const rawRiders = Array.isArray(body.riders) ? body.riders : [];
  if (rawRiders.length > MAX_RIDERS) throw new TransportError(`A route can carry at most ${MAX_RIDERS} children.`);
  const children = new Map((await listChildren(schoolId)).map(c => [c.studentId, c]));
  const stopIds = new Set(stops.map(s => s.id));
  const riderIds = new Set();
  const riders = rawRiders.map(r => {
    const studentId = str(r?.studentId, 60);
    const child = children.get(studentId);
    if (!child) throw new TransportError("One of the children is not an active child of this school.");
    if (riderIds.has(studentId)) throw new TransportError(`${child.name} is on this route twice.`);
    riderIds.add(studentId);
    const stopId = str(r?.stopId, 20);
    if (!stopIds.has(stopId)) throw new TransportError(`Pick a stop for ${child.name}.`);
    return { studentId, stopId };
  });

  // A child rides one route.
  const others = (await listRoutes(schoolId)).filter(r => r.id !== selfId);
  for (const o of others) {
    const clash = o.riders.find(x => riderIds.has(x.studentId));
    if (clash) {
      throw new TransportError(`${children.get(clash.studentId)?.name || clash.studentId} already rides ${o.name}. Take them off that route first.`, 409, "ALREADY_ON_ROUTE");
    }
  }

  return {
    name,
    vehicleNumber: str(body.vehicleNumber, 20).toUpperCase(),
    driverName: str(body.driverName, 60),
    driverPhone: str(body.driverPhone, 20),
    attendantName: str(body.attendantName, 60),
    attendantPhone: str(body.attendantPhone, 20),
    stops,
    riders,
  };
}

async function createRoute(schoolId, body, actor) {
  const data = await cleanRoute(schoolId, body, null);
  const ref = db.collection(ROUTES).doc();
  const at = nowISO();
  await ref.set({ ...data, schoolId, createdAt: at, updatedAt: at, updatedById: actor.id, updatedByName: actor.name });
  return requireRoute(schoolId, ref.id);
}

async function updateRoute(schoolId, id, body, actor) {
  await requireRoute(schoolId, id);
  if (await runningTripOf(schoolId, id)) throw new TransportError("This route has a trip running. Change it once the trip has ended.", 409, "TRIP_RUNNING");
  const data = await cleanRoute(schoolId, body, id);
  await db.collection(ROUTES).doc(id).update({ ...data, updatedAt: nowISO(), updatedById: actor.id, updatedByName: actor.name });
  return requireRoute(schoolId, id);
}

async function removeRoute(schoolId, id) {
  await requireRoute(schoolId, id);
  if (await runningTripOf(schoolId, id)) throw new TransportError("This route has a trip running. End it first.", 409, "TRIP_RUNNING");
  await db.collection(ROUTES).doc(id).delete();
  return { ok: true };
}

// ── Trips ────────────────────────────────────────────────────────────

function toTrip(doc, { trail = false } = {}) {
  const d = doc.data();
  const out = {
    id: doc.id,
    routeId: d.routeId,
    routeName: d.routeName || "",
    vehicleNumber: d.vehicleNumber || "",
    direction: d.direction,
    date: d.date,
    status: d.status,
    startedAt: d.startedAt,
    startedByName: d.startedByName || "",
    endedAt: d.endedAt || null,
    endedByName: d.endedByName || "",
    lastLocation: d.lastLocation || null,
    stale: isStale(d),
    stops: d.stops || [],
    riders: d.riders || [],
  };
  if (trail) out.trail = d.trail || [];
  return out;
}

function isStale(d, now = Date.now()) {
  if (d.status !== "running") return false;
  const last = d.lastLocation?.at || d.startedAt;
  return !last || now - new Date(last).getTime() > STALE_MS;
}

async function tripsOfRoute(schoolId, routeId) {
  const snap = await db.collection(TRIPS).where("routeId", "==", routeId).get();
  return snap.docs.filter(d => d.data().schoolId === schoolId);
}

async function runningTripOf(schoolId, routeId) {
  return (await tripsOfRoute(schoolId, routeId)).find(d => d.data().status === "running") || null;
}

async function listTrips(schoolId, date) {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(date || "") ? date : schoolToday();
  const snap = await db.collection(TRIPS).where("schoolId", "==", schoolId).get();
  const docs = snap.docs.filter(d => d.data().date === day || d.data().status === "running");
  return { date: day, today: schoolToday(), trips: docs.map(d => toTrip(d)).sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt))) };
}

async function requireTrip(schoolId, id) {
  const doc = await db.collection(TRIPS).doc(String(id || "")).get();
  if (!doc.exists || doc.data().schoolId !== schoolId) throw new TransportError("That trip was not found.", 404, "NOT_FOUND");
  return doc;
}

async function getTrip(schoolId, id) {
  return toTrip(await requireTrip(schoolId, id), { trail: true });
}

async function startTrip(schoolId, body, actor) {
  const direction = String(body.direction || "");
  if (!DIRECTIONS.includes(direction)) throw new TransportError("Say whether the trip is to school or home.");
  const route = await requireRoute(schoolId, body.routeId);
  if (!route.riders.length) throw new TransportError("No children ride this route yet.");
  const running = await runningTripOf(schoolId, route.id);
  if (running) throw new TransportError(`${route.name} already has a trip running, started by ${running.data().startedByName || "someone"}.`, 409, "TRIP_RUNNING");

  const children = new Map((await listChildren(schoolId)).map(c => [c.studentId, c]));
  const at = nowISO();
  const ref = db.collection(TRIPS).doc();
  await ref.set({
    schoolId,
    routeId: route.id,
    routeName: route.name,
    vehicleNumber: route.vehicleNumber,
    direction,
    date: schoolToday(),
    status: "running",
    startedAt: at,
    startedById: actor.id,
    startedByName: actor.name,
    endedAt: null,
    endedByName: "",
    lastLocation: null,
    trail: [],
    stops: route.stops.map(s => ({ id: s.id, name: s.name, lat: s.lat, lng: s.lng, time: direction === "to_school" ? s.pickupTime : s.dropTime })),
    riders: route.riders
      .filter(r => children.has(r.studentId))
      .map(r => ({ studentId: r.studentId, name: children.get(r.studentId).name, stopId: r.stopId, status: "waiting", at: null })),
    nearNotified: [],
    updatedAt: at,
  });
  return getTrip(schoolId, ref.id);
}

const requireRunning = doc => {
  if (doc.data().status !== "running") throw new TransportError("This trip has ended.", 409, "TRIP_ENDED");
};

/** Which stops are still to come for the children on them, for the near-stop alert. */
function stopsAwaitingVan(trip) {
  const want = trip.direction === "to_school" ? "waiting" : "boarded";
  return new Set(trip.riders.filter(r => r.status === want).map(r => r.stopId));
}

async function recordLocation(schoolId, id, body) {
  const doc = await requireTrip(schoolId, id);
  requireRunning(doc);
  const lat = coord(body.lat, 90, "The position");
  const lng = coord(body.lng, 180, "The position");
  if (lat === null || lng === null) throw new TransportError("The position is missing.");
  const accuracy = Number.isFinite(Number(body.accuracy)) ? Math.round(Number(body.accuracy)) : null;
  const at = nowISO();
  const trip = doc.data();
  const trail = [...(trip.trail || []), { lat, lng, t: Date.parse(at) }].slice(-TRAIL_MAX);

  // Parents at a stop the van is now close to, told once per stop per trip.
  const near = [];
  if (accuracy === null || accuracy <= NEAR_MAX_ACCURACY) {
    const awaiting = stopsAwaitingVan(trip);
    const done = new Set(trip.nearNotified || []);
    for (const s of trip.stops || []) {
      if (!awaiting.has(s.id) || done.has(s.id) || !hasPoint(s)) continue;
      if (distanceMeters({ lat, lng }, s) <= NEAR_STOP_METERS) near.push(s);
    }
  }

  await db.collection(TRIPS).doc(doc.id).update({
    lastLocation: { lat, lng, accuracy, at },
    trail,
    nearNotified: [...(trip.nearNotified || []), ...near.map(s => s.id)],
    updatedAt: at,
  });

  if (near.length) {
    const want = trip.direction === "to_school" ? "waiting" : "boarded";
    notif.notifyAsync(async () => {
      for (const s of near) {
        for (const r of trip.riders.filter(x => x.stopId === s.id && x.status === want)) {
          await notif.fireForStudent(r.studentId, schoolId, {
            type: notif.TYPES.TRANSPORT_NEAR_STOP,
            childId: r.studentId,
            ...text("transportNear", { name: r.name.split(" ")[0], stop: s.name }),
            deepLink: `/parent-transport?child=${encodeURIComponent(r.studentId)}`,
          }).catch(() => {});
        }
      }
    });
  }
  return { ok: true, at, nearStops: near.map(s => s.id) };
}

/** The push for a child's new status on this trip, or null. */
function riderAlert(trip, rider, stop, at) {
  const name = rider.name.split(" ")[0];
  const time = clockAt(at);
  const stopName = stop?.name || "";
  if (trip.direction === "to_school") {
    if (rider.status === "boarded") return text("transportBoarded", { name, stop: stopName, time });
    if (rider.status === "dropped") return text("transportReachedSchool", { name, time });
  } else {
    if (rider.status === "boarded") return text("transportLeftSchool", { name, time });
    if (rider.status === "dropped") return text("transportDropped", { name, stop: stopName, time });
  }
  return null;
}

function tellParent(schoolId, trip, rider, at) {
  const stop = (trip.stops || []).find(s => s.id === rider.stopId);
  const words = riderAlert(trip, rider, stop, at);
  if (!words) return;
  notif.notifyAsync(() => notif.fireForStudent(rider.studentId, schoolId, {
    type: rider.status === "boarded" ? notif.TYPES.TRANSPORT_BOARDED : notif.TYPES.TRANSPORT_DROPPED,
    childId: rider.studentId,
    ...words,
    deepLink: `/parent-transport?child=${encodeURIComponent(rider.studentId)}`,
  }));
}

async function setRiderStatus(schoolId, id, studentId, body) {
  const doc = await requireTrip(schoolId, id);
  requireRunning(doc);
  const status = String(body.status || "");
  if (!RIDER_STATUSES.includes(status)) throw new TransportError("That is not a rider status.");
  const trip = doc.data();
  const idx = trip.riders.findIndex(r => r.studentId === studentId);
  if (idx < 0) throw new TransportError("That child is not on this trip.", 404, "NOT_FOUND");
  const before = trip.riders[idx];
  if (before.status === status) return toTrip(doc);
  const at = nowISO();
  const riders = trip.riders.map((r, i) => (i === idx ? { ...r, status, at: status === "waiting" ? null : at } : r));
  await db.collection(TRIPS).doc(doc.id).update({ riders, updatedAt: at });
  // A step forward tells the parents; a correction back to waiting does not.
  if (status === "boarded" || status === "dropped") tellParent(schoolId, trip, riders[idx], at);
  return getTrip(schoolId, id);
}

async function endTrip(schoolId, id, body, actor) {
  const doc = await requireTrip(schoolId, id);
  requireRunning(doc);
  const trip = doc.data();
  const onBoard = trip.riders.filter(r => r.status === "boarded");
  if (trip.direction === "to_home" && onBoard.length && !body.force) {
    throw new TransportError(
      `${onBoard.map(r => r.name).join(", ")} ${onBoard.length === 1 ? "is" : "are"} still marked on the van. Mark them dropped first.`,
      409, "CHILDREN_ON_BOARD",
    );
  }
  const at = nowISO();
  // Arriving at school drops everyone still on board there.
  const arrived = trip.direction === "to_school" ? onBoard : [];
  const riders = trip.riders.map(r => (arrived.includes(r) ? { ...r, status: "dropped", at } : r));
  await db.collection(TRIPS).doc(doc.id).update({ status: "completed", endedAt: at, endedByName: actor.name, riders, updatedAt: at });
  for (const r of riders.filter(x => arrived.some(a => a.studentId === x.studentId))) tellParent(schoolId, trip, r, at);
  return getTrip(schoolId, id);
}

// ── Parent view ──────────────────────────────────────────────────────

/**
 * A linked child's van, as their parent may see it: the route's details and
 * the child's own stop, and today's trip carrying them (the running one, else
 * the latest). Never another child's name or stop.
 */
async function parentView(schoolId, studentId) {
  const routes = await listRoutes(schoolId);
  const route = routes.find(r => r.riders.some(x => x.studentId === studentId));
  if (!route) return { studentId, route: null, trip: null, school: null, today: schoolToday() };
  const stopId = route.riders.find(x => x.studentId === studentId).stopId;
  const stop = route.stops.find(s => s.id === stopId) || null;

  const today = schoolToday();
  const docs = (await tripsOfRoute(schoolId, route.id))
    .filter(d => d.data().date === today || d.data().status === "running")
    .filter(d => (d.data().riders || []).some(r => r.studentId === studentId))
    .sort((a, b) => String(b.data().startedAt).localeCompare(String(a.data().startedAt)));
  const doc = docs.find(d => d.data().status === "running") || docs[0] || null;

  let trip = null;
  if (doc) {
    const d = doc.data();
    const mine = d.riders.find(r => r.studentId === studentId);
    const running = d.status === "running";
    trip = {
      id: doc.id,
      direction: d.direction,
      status: d.status,
      startedAt: d.startedAt,
      endedAt: d.endedAt || null,
      childStatus: mine.status,
      childAt: mine.at,
      // The van's position only while it runs.
      lastLocation: running ? d.lastLocation || null : null,
      stale: isStale(d),
      nearNotified: (d.nearNotified || []).includes(stopId),
    };
  }

  return {
    studentId,
    today,
    route: {
      id: route.id,
      name: route.name,
      vehicleNumber: route.vehicleNumber,
      driverName: route.driverName,
      driverPhone: route.driverPhone,
      attendantName: route.attendantName,
      attendantPhone: route.attendantPhone,
      stop,
    },
    trip,
    school: await getSchoolPoint(schoolId),
  };
}

module.exports = {
  TransportError,
  DIRECTIONS,
  RIDER_STATUSES,
  NEAR_STOP_METERS,
  STALE_MS,
  distanceMeters,
  listChildren,
  getSchoolPoint,
  setSchoolPoint,
  listRoutes,
  routesWithNames,
  requireRoute,
  createRoute,
  updateRoute,
  removeRoute,
  listTrips,
  getTrip,
  startTrip,
  recordLocation,
  setRiderStatus,
  endTrip,
  parentView,
};
