/**
 * schoolSettingsStore.js — where one school's settings section is kept
 *
 * settings/{section}_{schoolId}, used by settingsService, billingService and
 * cctvParentSettingsService.
 *
 * Sections used to be one document each with no school on it (settings/school,
 * settings/billing, settings/cctv_parent, ...). Those documents belong to the
 * school this deployment was set up for, so only that school still falls back
 * to them. Every other school starts empty: a borrowed UPI ID would send its
 * parents' money to the wrong school.
 */
const { db } = require("../firebaseAdmin");

const LEGACY_SETTINGS_SCHOOL_ID = process.env.SCHOOL_ID || "ydseawoods";

const col = () => db.collection("settings");

function requireSchool(schoolId) {
  if (!schoolId) throw new Error("schoolId is required to read or save settings.");
}

function sectionRef(schoolId, section) {
  requireSchool(schoolId);
  return col().doc(`${section}_${schoolId}`);
}

/**
 * One school's section, or null when it has none.
 *
 * The legacy document is merged field by field under the school's own one: a
 * save writes only the fields it was given, so the rest must keep coming
 * through until they are saved too.
 */
async function readSection(schoolId, section) {
  const read = async ref => {
    const snap = await ref.get();
    return snap.exists ? (snap.data() || {}) : null;
  };
  const [own, legacy] = await Promise.all([
    read(sectionRef(schoolId, section)),
    schoolId === LEGACY_SETTINGS_SCHOOL_ID ? read(col().doc(section)) : null,
  ]);
  return own || legacy ? { ...legacy, ...own } : null;
}

module.exports = { requireSchool, sectionRef, readSection };
