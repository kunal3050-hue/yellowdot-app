/**
 * languageService.js — which language each person sees the app in (module 62).
 *
 * Two records:
 *
 *   schoolLanguages/{schoolId}   { enabled: ["en","hi",...], default: "en" }
 *     Which languages a school offers its families and staff, and the one a
 *     person sees before they choose. Starts as English only, so nothing
 *     changes for a school until an admin turns a language on.
 *
 *   languagePreferences/{uid}    { language: "hi", ... }
 *     The language one person picked. Keyed by Firebase uid rather than kept
 *     on users/{uid}, because parents are resolved from the students
 *     collection and often have no users doc at all (the same reason
 *     policyAcceptances is its own collection).
 *
 * The language a person actually sees is their own choice if their school
 * still offers it, else the school's default, else English. English is always
 * offered, so a person can always get back to it.
 */
const { db } = require("../firebaseAdmin");
const { BASE_LANGUAGE, isSupportedLanguage } = require("../config/languages");

const SCHOOL_COLLECTION = "schoolLanguages";
const PREF_COLLECTION   = "languagePreferences";

class LanguageError extends Error {
  constructor(message, status = 400, code = "INVALID_LANGUAGE") {
    super(message);
    this.name = "LanguageError";
    this.status = status;
    this.code = code;
  }
}

/**
 * Pure: a school's stored record → the languages it offers. Unknown codes are
 * dropped, English is always included and always first, and a default the
 * school no longer offers falls back to English.
 */
function schoolLanguagesFrom(record) {
  const stored = Array.isArray(record?.enabled) ? record.enabled : [];
  const enabled = [BASE_LANGUAGE, ...stored.filter(c => isSupportedLanguage(c) && c !== BASE_LANGUAGE)]
    .filter((c, i, all) => all.indexOf(c) === i);
  const def = enabled.includes(record?.default) ? record.default : BASE_LANGUAGE;
  return { enabled, default: def };
}

/** Pure: the language this person sees, given their choice and their school. */
function effectiveLanguage(preferred, school) {
  const s = school || schoolLanguagesFrom(null);
  if (preferred && s.enabled.includes(preferred)) return preferred;
  return s.default;
}

/**
 * Pure: checks an admin's change to the school's languages. Returns the clean
 * record to store, or throws LanguageError.
 */
function validateSchoolChange(body) {
  if (!body || !Array.isArray(body.enabled)) {
    throw new LanguageError("Choose which languages to offer.");
  }
  const unknown = body.enabled.filter(c => !isSupportedLanguage(c));
  if (unknown.length) throw new LanguageError(`Not a language the app supports: ${unknown.join(", ")}.`);

  const clean = schoolLanguagesFrom({ enabled: body.enabled, default: body.default });
  if (body.default !== undefined && body.default !== clean.default) {
    throw new LanguageError("The default language must be one of the languages you offer.");
  }
  return clean;
}

/** Pure: checks a person's own choice against what their school offers. */
function validatePreference(code, school) {
  if (!isSupportedLanguage(code)) throw new LanguageError("Not a language the app supports.");
  if (!school.enabled.includes(code)) {
    throw new LanguageError("Your school does not offer this language yet.", 409, "LANGUAGE_NOT_OFFERED");
  }
  return code;
}

async function getSchoolLanguages(schoolId) {
  if (!schoolId) return schoolLanguagesFrom(null);
  const snap = await db.collection(SCHOOL_COLLECTION).doc(schoolId).get();
  return schoolLanguagesFrom(snap.exists ? snap.data() : null);
}

async function saveSchoolLanguages(schoolId, body, actor = {}) {
  if (!schoolId) throw new LanguageError("Your account is not linked to a school.", 400, "NO_SCHOOL");
  const clean = validateSchoolChange(body);
  await db.collection(SCHOOL_COLLECTION).doc(schoolId).set({
    ...clean,
    updatedAt: new Date().toISOString(),
    updatedBy: actor.id || "system",
  });
  return clean;
}

async function getPreference(uid) {
  if (!uid) return null;
  const snap = await db.collection(PREF_COLLECTION).doc(uid).get();
  const code = snap.exists ? snap.data().language : null;
  return isSupportedLanguage(code) ? code : null;
}

/**
 * What /api/auth/me reports. Never allowed to break sign-in: if either record
 * cannot be read, the person simply sees English.
 */
async function statusForUser(user) {
  let school = schoolLanguagesFrom(null);
  let preferred = null;
  try {
    [school, preferred] = await Promise.all([
      getSchoolLanguages(user?.schoolId),
      getPreference(user?.userId).then(code => code || (user?.accountId && user.accountId !== user.userId ? getPreference(user.accountId) : null)),
    ]);
  } catch (err) {
    console.warn(`[language] read failed for ${user?.userId}: ${err.message}`);
  }
  return { preferred, effective: effectiveLanguage(preferred, school), school };
}

async function setPreference(user, code) {
  const school = await getSchoolLanguages(user.schoolId);
  validatePreference(code, school);
  const record = {
    language:  code,
    userId:    user.userId,
    // Kept so a later lookup by parent email (notifications) can find it.
    email:     (user.email || "").toLowerCase(),
    role:      user.role || "",
    schoolId:  user.schoolId || "",
    updatedAt: new Date().toISOString(),
  };
  // Staff alerts are addressed to the original login (accountId), so someone
  // signed in through a Google mirror has their choice kept under both ids.
  const ids = [...new Set([user.userId, user.accountId].filter(Boolean))];
  await Promise.all(ids.map(id => db.collection(PREF_COLLECTION).doc(id).set(record)));
  return { preferred: code, effective: code, school };
}

module.exports = {
  SCHOOL_COLLECTION, PREF_COLLECTION, LanguageError,
  schoolLanguagesFrom, effectiveLanguage, validateSchoolChange, validatePreference,
  getSchoolLanguages, saveSchoolLanguages, getPreference, statusForUser, setPreference,
};
