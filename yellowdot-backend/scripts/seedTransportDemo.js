/**
 * seedTransportDemo.js — demo vans for Transport tracking
 * ─────────────────────────────────────────────────────────────────────
 * Called from seedEmulator.js (emulator only). Two routes around Seawoods
 * and Nerul with real map positions, six children on them (stu-001 is
 * parent@demo.local's child), and this morning's to-school trip on the
 * first route, completed: the parent app opens on "reached school", and the
 * afternoon trip is free to start from the staff phone.
 */

const BY = { updatedById: "demo-principal", updatedByName: "Priya Principal" };

const ROUTES = [
  {
    id: "route-nerul",
    name: "Nerul – Seawoods",
    vehicleNumber: "MH43 AB 1024",
    driverName: "Suresh Patil", driverPhone: "+91 98200 11111",
    attendantName: "Lata Shinde", attendantPhone: "+91 98200 22222",
    stops: [
      { id: "s-ner6",  name: "Nerul Sector 6",     landmark: "Near D Y Patil gate", lat: 19.0365, lng: 73.0145, pickupTime: "07:40", dropTime: "12:50" },
      { id: "s-ner19", name: "Nerul Sector 19",    landmark: "Wonders Park",        lat: 19.0330, lng: 73.0230, pickupTime: "07:50", dropTime: "12:40" },
      { id: "s-sw44",  name: "Seawoods Sector 44", landmark: "Bus stop",            lat: 19.0170, lng: 73.0240, pickupTime: "08:00", dropTime: "12:30" },
    ],
    riders: [
      { studentId: "stu-001", stopId: "s-ner6" },
      { studentId: "stu-004", stopId: "s-ner6" },
      { studentId: "stu-002", stopId: "s-ner19" },
      { studentId: "stu-003", stopId: "s-sw44" },
    ],
  },
  {
    id: "route-belapur",
    name: "Belapur – Karave",
    vehicleNumber: "MH43 CD 2048",
    driverName: "Ramesh Gaikwad", driverPhone: "+91 98200 33333",
    attendantName: "", attendantPhone: "",
    stops: [
      { id: "s-cbd15",  name: "CBD Belapur Sector 15", landmark: "", lat: 19.0180, lng: 73.0390, pickupTime: "07:45", dropTime: "12:45" },
      { id: "s-karave", name: "Karave Nagar",          landmark: "", lat: 19.0105, lng: 73.0215, pickupTime: "07:55", dropTime: "12:35" },
    ],
    riders: [
      { studentId: "stu-005", stopId: "s-cbd15" },
      { studentId: "stu-006", stopId: "s-karave" },
    ],
  },
];

async function seedTransport({ db, SCHOOL_ID, TODAY_ISO, students }) {
  const names = new Map(students.map(s => [s.studentId, s.studentName]));
  const at = new Date().toISOString();
  for (const r of ROUTES) {
    const { id, ...data } = r;
    await db.collection("transportRoutes").doc(id).set({ ...data, schoolId: SCHOOL_ID, createdAt: at, updatedAt: at, ...BY });
  }
  // The school, in Seawoods: drawn on the board and the parent's map.
  await db.collection("transportSettings").doc(SCHOOL_ID).set({ schoolId: SCHOOL_ID, school: { lat: 19.0125, lng: 73.0170 }, updatedAt: at, updatedByName: "Seed" });

  // This morning's trip on the first route, done. Times are IST (UTC+05:30).
  const r = ROUTES[0];
  const t = (hhmm) => new Date(`${TODAY_ISO}T${hhmm}:00+05:30`).toISOString();
  await db.collection("transportTrips").doc("trip-demo-morning").set({
    schoolId: SCHOOL_ID,
    routeId: r.id, routeName: r.name, vehicleNumber: r.vehicleNumber,
    direction: "to_school", date: TODAY_ISO, status: "completed",
    startedAt: t("07:30"), startedById: "demo-teacher", startedByName: "Tara Teacher",
    endedAt: t("08:12"), endedByName: "Tara Teacher",
    lastLocation: { lat: 19.0213, lng: 73.0190, accuracy: 12, at: t("08:12") },
    trail: [],
    stops: r.stops.map(s => ({ id: s.id, name: s.name, lat: s.lat, lng: s.lng, time: s.pickupTime })),
    riders: r.riders.map(x => x.studentId === "stu-004"
      ? { studentId: x.studentId, name: names.get(x.studentId) || x.studentId, stopId: x.stopId, status: "absent", at: t("07:42") }
      : { studentId: x.studentId, name: names.get(x.studentId) || x.studentId, stopId: x.stopId, status: "dropped", at: t("08:12") }),
    nearNotified: r.stops.map(s => s.id),
    updatedAt: t("08:12"),
  });
  return { routes: ROUTES.length, riders: ROUTES.reduce((n, x) => n + x.riders.length, 0), trips: 1 };
}

module.exports = { seedTransport };
