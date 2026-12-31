/**
 * foodAllergies.test.js — which children the Consumption Log warns about.
 */
const test   = require("node:test");
const assert = require("node:assert");

const db = require("../firebaseAdmin").db;
const { getAllergies } = require("../controllers/foodConsumptionController");
const medical = require("../services/studentMedicalService");
const { allergyAnswers } = medical;

const STUDENTS = {
  YD1: { schoolId: "school-a", centerId: "c1", allergies: " Peanuts, egg " },
  YD2: { schoolId: "school-a", centerId: "c1", allergies: "None" },
  YD3: { schoolId: "school-a", centerId: "c1" },
  YD4: { schoolId: "school-a", centerId: "c2", allergies: "Milk" },
  YD5: { schoolId: "school-b", centerId: "c1", allergies: "Fish" },
};

// The medical record is a subcollection, which the shared fake does not have.
function fakeCollection(name) {
  assert.equal(name, "students");
  return {
    where: (field, op, value) => ({ get: async () => ({
      docs: Object.entries(STUDENTS).filter(([, s]) => s[field] === value)
        .map(([id, s]) => ({ id, data: () => ({ studentId: id, studentName: id, ...s }) })),
    }) }),
    doc: (id) => ({ collection: () => ({ doc: () => ({ get: async () => {
      const allergies = STUDENTS[id].allergies;
      return { exists: allergies !== undefined, data: () => ({ allergies }) };
    } }) }) }),
  };
}

async function allergiesSeenBy(user) {
  const saved = db.collection;
  db.collection = fakeCollection;
  const res = { json(b) { this.body = b; return this; }, status(c) { this.code = c; return this; } };
  try { await getAllergies({ user, query: {} }, res); } finally { db.collection = saved; }
  return res.body.allergies;
}

test("a teacher sees allergies in their own centre, and 'None' is not one", async () => {
  assert.deepEqual(await allergiesSeenBy({ role: "teacher", schoolId: "school-a", centerId: "c1" }), { YD1: "Peanuts, egg" });
});

test("an admin sees every centre of their own school only", async () => {
  assert.deepEqual(await allergiesSeenBy({ role: "admin", schoolId: "school-a", centerId: "c1" }), { YD1: "Peanuts, egg", YD4: "Milk" });
});

test("ways of writing no allergy are not warnings, real ones are", async () => {
  const seen = async (text) => {
    STUDENTS.YD3.allergies = text;
    try { return (await allergiesSeenBy({ role: "admin", schoolId: "school-a" })).YD3; } finally { delete STUDENTS.YD3.allergies; }
  };
  for (const none of ["no", "No.", "NA", "N/A", "nil", "-", "", "No allergies", "no known allergies", "Not any allergy", "None known"]) {
    assert.equal(await seen(none), undefined, none);
  }
  for (const real of ["Nuts", "No nuts", "None except milk", "Nil by mouth: egg", "Natto"]) {
    assert.equal(await seen(real), real);
  }
});

test("the Students list tells 'no allergies' apart from 'nobody has answered'", async () => {
  const saved = db.collection;
  db.collection = fakeCollection;
  try {
    assert.deepEqual(await allergyAnswers(["YD1", "YD2", "YD3"]), { YD1: "Peanuts, egg", YD2: "" });
    assert.equal((await medical.get("YD2")).noAllergies, true);
    assert.equal((await medical.get("YD1")).noAllergies, false);
  } finally { db.collection = saved; }
});
