/**
 * staffService.js — Firestore-backed staff (employee) management
 * ──────────────────────────────────────────────────────────────────
 * Collection: staff/{staffId}
 * Tenant-safe: every document carries tenantId, schoolId, centerId (branch).
 * Timestamps: createdAt + updatedAt; soft-delete adds deletedAt + deletedBy.
 *
 * Employee Number: auto-generated EMP000001 — 6-digit zero-padded, never
 * changes after create (enforced — update() strips the field).
 *
 * Branch & Classroom: one branch per employee (`branch` / `centerId`),
 * multiple classrooms via `assignedClassrooms: string[]`. The legacy
 * single `assignedClassroom` field is auto-migrated when read.
 *
 * Employee Categories: not stored on staff directly. Derived from the
 * linked designation's `category` field at read/aggregate time.
 *
 * Login Account fields:
 *   linkedUserId   — Firebase Auth UID once invited / linked
 *   loginStatus    — not_linked | invitation_sent | active | disabled
 *   invitedAt      — ISO timestamp when invitation was sent
 *
 * Soft delete:
 *   remove() flips status to "inactive", clears active, sets deletedAt /
 *   deletedBy. List queries hide soft-deleted records by default; pass
 *   includeDeleted: true to see them.
 */

const { db }      = require("../firebaseAdmin");
const timelineSvc = require("./employeeTimelineService");
const { _resolveAssignableRole } = require("./userService");
const roleSvc     = require("./roleService");

/**
 * The role to store on an employee: a built-in assignable role, or a custom
 * role of this school that can be assigned (roleService.resolveAssignable).
 * Anything else — including developer / super_admin — is stored as "".
 */
async function _resolveStaffRole(role, schoolId) {
  const builtIn = _resolveAssignableRole(role, "");
  if (builtIn) return builtIn;
  const custom = await roleSvc.resolveAssignable(role, schoolId);
  return custom && custom.custom ? custom.roleId : "";
}

const SCHOOL_ID  = process.env.SCHOOL_ID || "yd-main";
const col        = () => db.collection("staff");
const nowISO     = () => new Date().toISOString();

// ── Enums (validated on write) ─────────────────────────────────────

const EMPLOYMENT_TYPES = new Set([
  "full_time", "part_time", "contract", "intern", "consultant",
]);

const EMPLOYMENT_STATUSES = new Set([
  "draft", "active", "inactive", "on_leave", "notice_period",
  "resigned", "terminated", "retired",
]);

const LOGIN_STATUSES = new Set([
  "not_linked", "invitation_sent", "active", "disabled",
]);

const GENDERS         = new Set(["male", "female", "other", "prefer_not_to_say"]);
// Background check before working with children.
const POLICE_VERIFICATION = new Set(["not_started", "applied", "verified", "not_required"]);
const MARITAL_STATUS  = new Set(["single", "married", "divorced", "widowed", "other"]);
const BLOOD_GROUPS    = new Set(["A+","A-","B+","B-","AB+","AB-","O+","O-","Unknown"]);

// ── Document mapper ────────────────────────────────────────────────

function docToStaff(snap) {
  const d  = snap.data ? snap.data() : snap;
  const id = snap.id   || d.staffId || "";

  // Migrate legacy single-classroom field on read
  const classrooms = Array.isArray(d.assignedClassrooms)
    ? d.assignedClassrooms
    : (d.assignedClassroom ? [d.assignedClassroom] : []);

  return {
    staffId:           d.staffId           || id,
    employeeCode:      d.employeeCode      || "",

    tenantId:          d.tenantId          || d.schoolId || SCHOOL_ID,
    schoolId:          d.schoolId          || SCHOOL_ID,
    centerId:          d.centerId          || "",
    branch:            d.branch            || d.centerId || "",

    firstName:         d.firstName         || "",
    lastName:          d.lastName          || "",
    displayName:       d.displayName       || `${d.firstName || ""} ${d.lastName || ""}`.trim(),
    gender:            d.gender            || "",
    dob:               d.dob               || "",
    bloodGroup:        d.bloodGroup        || "",
    maritalStatus:     d.maritalStatus     || "",
    photoUrl:          d.photoUrl          || "",
    photoStoragePath:  d.photoStoragePath  || "",

    mobile:            d.mobile            || d.phone || "",
    email:             d.email             || "",
    address:           d.address           || "",
    city:              d.city              || "",
    state:             d.state             || "",
    pincode:           d.pincode           || "",

    joiningDate:       d.joiningDate       || "",
    confirmationDate:  d.confirmationDate  || "",
    departmentId:      d.departmentId      || "",
    departmentName:    d.departmentName    || "",
    designationId:     d.designationId     || "",
    designationName:   d.designationName   || "",
    category:          d.category          || "",     // denormalised from designation
    role:              d.role              || "",
    reportingManagerId:d.reportingManagerId|| "",
    reportingManagerStaffId: d.reportingManagerStaffId || "",
    reportingManager:  d.reportingManager  || "",
    assignedClassrooms:classrooms,
    qualification:     d.qualification     || "",
    policeVerification: {
      status: d.policeVerification?.status || "not_started",
      date:   d.policeVerification?.date   || "",
    },
    employmentType:    d.employmentType    || "full_time",
    employmentStatus:  d.employmentStatus  || "draft",

    emergencyContact: {
      name:     d.emergencyContact?.name     || "",
      relation: d.emergencyContact?.relation || "",
      mobile:   d.emergencyContact?.mobile   || "",
    },

    salary: {
      monthlyCtc:       Number(d.salary?.monthlyCtc       || 0),
      currency:         d.salary?.currency                || "INR",
      paymentMode:      d.salary?.paymentMode             || "",
      bankAccountLast4: d.salary?.bankAccountLast4        || "",
    },

    // Login account linkage
    linkedUserId:      d.linkedUserId      || "",
    loginStatus:       d.loginStatus       || "not_linked",
    invitedAt:         d.invitedAt         || "",
    lastInviteEmail:   d.lastInviteEmail   || "",

    // Lifecycle
    active:            d.active !== false,
    deletedAt:         d.deletedAt         || "",
    deletedBy:         d.deletedBy         || "",
    createdAt:         d.createdAt         || "",
    updatedAt:         d.updatedAt         || "",
    createdBy:         d.createdBy         || "",
    updatedBy:         d.updatedBy         || "",
  };
}

// ── Atomic ID generation (6-digit, never reused) ───────────────────

async function _nextStaffId() {
  const counterRef = db.collection("_counters").doc("staff");
  let nextNum = 1;
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(counterRef);
    nextNum = snap.exists ? (snap.data().count || 0) + 1 : 1;
    tx.set(counterRef, { count: nextNum }, { merge: true });
  });
  const padded = String(nextNum).padStart(6, "0");
  return { staffId: `STF${padded}`, employeeCode: `EMP${padded}` };
}

// ── Field normalisation + validation ───────────────────────────────

function _norm(v) {
  return typeof v === "string" ? v.trim() : v;
}

function _validationError(msg) {
  const err = new Error(msg);
  err.code = "VALIDATION";
  return err;
}

/**
 * Email and mobile shape. Checked on create, and on update only for a value
 * that actually changed, so an older record with an odd number still saves.
 */
function _checkContact({ email, mobile }) {
  const errors = [];
  const e = (_norm(email) || "");
  if (e && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) errors.push("Enter a valid email address.");
  const m = (_norm(mobile) || "");
  if (m) {
    const digits = m.replace(/\D/g, "");
    if (/[^\d\s+()-]/.test(m) || digits.length < 10 || digits.length > 13) errors.push("Enter a valid mobile number.");
  }
  if (errors.length) throw _validationError(errors.join(" "));
}

/**
 * The reporting manager, picked by employee. The "my team" scope
 * (platform/scope/resolveScope.js) matches reportingManagerId against the
 * manager's login uid, so that is stored too; a manager with no login yet
 * has none and is still recorded by name and staff id.
 */
async function _resolveManager(managerStaffId, { schoolId, selfStaffId } = {}) {
  const id = _norm(managerStaffId) || "";
  if (!id) return { reportingManagerStaffId: "", reportingManagerId: "", reportingManager: "" };
  if (selfStaffId && id === selfStaffId) throw _validationError("An employee cannot report to themselves.");
  const snap = await col().doc(id).get();
  const m = snap.exists ? snap.data() : null;
  if (!m || m.deletedAt || m.schoolId !== schoolId) throw _validationError("Reporting manager not found.");
  return {
    reportingManagerStaffId: id,
    reportingManagerId: m.linkedUserId || "",
    reportingManager:   m.displayName || `${m.firstName || ""} ${m.lastName || ""}`.trim(),
  };
}

function _policeVerification(input = {}, existing = {}) {
  const status = input.status !== undefined ? input.status : (existing.status || "not_started");
  if (!POLICE_VERIFICATION.has(status)) throw _validationError("Invalid police verification status.");
  const date = input.date !== undefined ? (_norm(input.date) || "") : (existing.date || "");
  return { status, date };
}

function _validate(data, { partial = false } = {}) {
  const errors = [];
  if (!partial || data.firstName !== undefined) {
    if (!_norm(data.firstName)) errors.push("firstName is required.");
  }
  if (!partial || data.lastName !== undefined) {
    if (!_norm(data.lastName))  errors.push("lastName is required.");
  }
  if (data.gender           && !GENDERS.has(data.gender))                     errors.push("Invalid gender.");
  if (data.maritalStatus    && !MARITAL_STATUS.has(data.maritalStatus))       errors.push("Invalid maritalStatus.");
  if (data.bloodGroup       && !BLOOD_GROUPS.has(data.bloodGroup))            errors.push("Invalid bloodGroup.");
  if (data.employmentType   && !EMPLOYMENT_TYPES.has(data.employmentType))    errors.push("Invalid employmentType.");
  if (data.employmentStatus && !EMPLOYMENT_STATUSES.has(data.employmentStatus))errors.push("Invalid employmentStatus.");
  if (data.loginStatus      && !LOGIN_STATUSES.has(data.loginStatus))         errors.push("Invalid loginStatus.");

  if (errors.length) {
    const err = new Error(errors.join(" "));
    err.code  = "VALIDATION";
    throw err;
  }
}

// ── Duplicate-prevention helpers ───────────────────────────────────

async function _assertNoDuplicate({ schoolId, email, mobile, employeeCode, excludeStaffId }) {
  const checks = [
    { field: "email",        value: (email || "").toLowerCase(), message: "Email is already in use by another employee." },
    { field: "mobile",       value: mobile,                       message: "Mobile is already in use by another employee." },
    { field: "employeeCode", value: employeeCode,                 message: "Employee Code is already in use." },
  ].filter(c => c.value);

  for (const { field, value, message } of checks) {
    const q = await col()
      .where("schoolId", "==", schoolId)
      .where(field, "==", value)
      .limit(2).get();
    const hit = q.docs.find(d => d.id !== excludeStaffId && !d.data().deletedAt);
    if (hit) {
      const err = new Error(message);
      err.code  = "DUPLICATE";
      err.field = field;
      throw err;
    }
  }
}

// ── Read ───────────────────────────────────────────────────────────

async function getAll({
  schoolId  = SCHOOL_ID,
  centerId,
  departmentId,
  designationId,
  category,
  employmentStatus,
  employmentType,
  loginStatus,
  active,
  search,
  includeDeleted = false,
} = {}) {
  const snap = await col().where("schoolId", "==", schoolId).get();
  let rows   = snap.docs.map(docToStaff);

  if (!includeDeleted) rows = rows.filter(r => !r.deletedAt);

  if (centerId)         rows = rows.filter(r => r.centerId === centerId);
  if (departmentId)     rows = rows.filter(r => r.departmentId === departmentId);
  if (designationId)    rows = rows.filter(r => r.designationId === designationId);
  if (category)         rows = rows.filter(r => r.category     === category);
  if (employmentStatus) rows = rows.filter(r => r.employmentStatus === employmentStatus);
  if (employmentType)   rows = rows.filter(r => r.employmentType   === employmentType);
  if (loginStatus)      rows = rows.filter(r => r.loginStatus      === loginStatus);
  if (active !== undefined) {
    const want = active !== "false" && active !== false;
    rows = rows.filter(r => r.active === want);
  }

  if (search) {
    const q = search.toLowerCase().trim();
    rows = rows.filter(r =>
      r.firstName.toLowerCase().includes(q)        ||
      r.lastName.toLowerCase().includes(q)         ||
      r.displayName.toLowerCase().includes(q)      ||
      r.employeeCode.toLowerCase().includes(q)     ||
      r.email.toLowerCase().includes(q)            ||
      r.mobile.includes(q)                         ||
      r.departmentName.toLowerCase().includes(q)   ||
      r.designationName.toLowerCase().includes(q),
    );
  }

  rows.sort((a, b) => a.displayName.localeCompare(b.displayName));
  return rows;
}

async function getOne(staffId) {
  const ref  = col().doc(staffId);
  const snap = await ref.get();
  if (snap.exists) return docToStaff(snap);

  const q = await col().where("staffId", "==", staffId).limit(1).get();
  if (q.empty) return null;
  return docToStaff(q.docs[0]);
}

async function getByLinkedUserId(userId, schoolId = SCHOOL_ID) {
  const q = await col()
    .where("schoolId", "==", schoolId)
    .where("linkedUserId", "==", userId)
    .limit(1).get();
  if (q.empty) return null;
  return docToStaff(q.docs[0]);
}

/**
 * The staff record of the person making a request.
 *
 * A Google sign-in can arrive on a mirror login (users/{googleUid} with
 * aliasOf pointing at the original profile), while the staff record is linked
 * to the original. Looking up by req.user.userId alone therefore missed, and
 * every self-service page (my payslips, my reviews, my leave, check-in)
 * answered "no staff record linked". Match either id: accountId (the original)
 * and userId (in case a record was linked to the mirror itself).
 */
async function getForUser(user, schoolId = SCHOOL_ID) {
  if (!user) return null;
  const ids = [...new Set([user.accountId, user.userId].filter(Boolean))];
  if (!ids.length) return null;
  const q = await col()
    .where("schoolId", "==", schoolId)
    .where("linkedUserId", "in", ids)
    .limit(1).get();
  if (q.empty) return null;
  return docToStaff(q.docs[0]);
}

/** Whether a staff record is linked to this caller's login (or its mirror). */
function isLinkedTo(staff, user) {
  if (!staff || !staff.linkedUserId || !user) return false;
  return staff.linkedUserId === user.accountId || staff.linkedUserId === user.userId;
}

async function count(schoolId = SCHOOL_ID) {
  const all = await getAll({ schoolId });
  return all.length;
}

// ── Birthdays (minimal projection) ──────────────────────────────

/**
 * Every active staff member's birthday as { name, month, day } — nothing else.
 *
 * Deliberately NOT served off dashboardStats(): that returns headcounts, new
 * joinings and work anniversaries, which is why it sits behind the
 * "staff-dashboard" route key that teachers do not hold. A birthday card needs
 * two fields, so those two fields get their own read that any signed-in staff
 * member may call.
 *
 * The birth YEAR is never returned. Knowing a colleague turns 41 on Tuesday is
 * not needed to wish them, and age is exactly the kind of thing that should not
 * leak out of a permissioned staff record into a read open to everyone.
 */
async function upcomingBirthdays({ schoolId = SCHOOL_ID, centerId } = {}) {
  const all = await getAll({ schoolId, centerId });
  const out = [];

  for (const s of all) {
    // Same "active" test dashboardStats uses, so the two never disagree.
    if (!s.active || s.employmentStatus !== "active") continue;
    if (!s.dob) continue;

    // Stored as YYYY-MM-DD, exactly as dashboardStats already parses it.
    const parts = String(s.dob).split("-").map(Number);
    const month = parts[1], day = parts[2];
    if (!month || !day) continue;

    const name = s.displayName || `${s.firstName || ""} ${s.lastName || ""}`.trim();
    if (!name) continue;

    out.push({ staffId: s.staffId, name, month, day });
  }

  return out;
}

// ── Dashboard aggregates (category-driven) ─────────────────────────

async function dashboardStats({ schoolId = SCHOOL_ID, centerId } = {}) {
  const all = await getAll({ schoolId, centerId });

  const now            = new Date();
  const month          = now.getMonth();
  const year           = now.getFullYear();
  const startOfMonth   = new Date(year, month, 1).toISOString().slice(0, 10);

  let total = 0, active = 0, inactive = 0;
  const byCategory = {
    teaching: 0, non_teaching: 0, administration: 0, management: 0, support: 0, unassigned: 0,
  };
  let teachers = 0, nonTeaching = 0;
  let newJoiningsThisMonth = 0;
  const baseRoles = new Map();   // role -> built-in role it is based on
  const birthdaysThisMonth         = [];
  const workAnniversariesThisMonth = [];

  for (const s of all) {
    total++;
    if (s.active && s.employmentStatus === "active") active++;
    else if (!s.active
        || s.employmentStatus === "inactive"
        || s.employmentStatus === "terminated"
        || s.employmentStatus === "resigned"
        || s.employmentStatus === "retired") {
      inactive++;
    }

    const cat = (await _roleCategory(s.role, schoolId, baseRoles)) || s.category || "unassigned";
    if (byCategory[cat] !== undefined) byCategory[cat]++;
    else byCategory.unassigned++;

    if (cat === "teaching")     teachers++;
    else if (cat !== "unassigned") nonTeaching++;

    if (s.joiningDate && s.joiningDate >= startOfMonth) newJoiningsThisMonth++;

    if (s.dob) {
      const parts = s.dob.split("-").map(Number);
      const dobMonth = parts[1], dobDay = parts[2];
      if (dobMonth === month + 1) {
        birthdaysThisMonth.push({
          staffId: s.staffId, displayName: s.displayName, photoUrl: s.photoUrl, day: dobDay,
        });
      }
    }

    if (s.joiningDate) {
      const parts = s.joiningDate.split("-").map(Number);
      const joinYear = parts[0], joinMonth = parts[1], joinDay = parts[2];
      if (joinMonth === month + 1 && joinYear < year) {
        workAnniversariesThisMonth.push({
          staffId: s.staffId, displayName: s.displayName, photoUrl: s.photoUrl,
          day: joinDay, years: year - joinYear,
        });
      }
    }
  }

  birthdaysThisMonth.sort((a, b) => a.day - b.day);
  workAnniversariesThisMonth.sort((a, b) => a.day - b.day);

  return {
    total,
    active,
    inactive,
    teachers,
    nonTeaching,
    byCategory,
    newJoiningsThisMonth,
    birthdaysThisMonth,
    workAnniversariesThisMonth,
  };
}

/**
 * Teaching or non-teaching, from the employee's role: designations are gone,
 * so the role is what says who teaches. A custom role counts as its base role.
 * No role gives "" (the caller falls back to any stored category).
 */
async function _roleCategory(role, schoolId, cache) {
  if (!role) return "";
  if (!cache.has(role)) {
    let base = "";
    try {
      const r = await roleSvc.resolveAssignable(role, schoolId);
      base = (r && r.baseRole) || "";
    } catch { /* unknown role: counted as non-teaching below */ }
    cache.set(role, base || role);
  }
  return cache.get(role) === "teacher" ? "teaching" : "non_teaching";
}

// ── Helper: pull category off a designation (denormalised onto staff) ──

async function _resolveCategory(designationId) {
  if (!designationId) return "";
  try {
    const snap = await db.collection("designations").doc(designationId).get();
    if (snap.exists) return snap.data().category || "";
  } catch { /* ignore */ }
  return "";
}

// ── Write ──────────────────────────────────────────────────────────

async function create(data, { schoolId = SCHOOL_ID, tenantId, actorUserId = "system" } = {}) {
  _validate(data);
  _checkContact(data);
  await _assertNoDuplicate({
    schoolId,
    email:  (data.email || "").toLowerCase().trim(),
    mobile: (data.mobile || "").trim(),
  });

  const { staffId, employeeCode } = await _nextStaffId();

  const firstName   = _norm(data.firstName) || "";
  const lastName    = _norm(data.lastName)  || "";
  const displayName = _norm(data.displayName) || `${firstName} ${lastName}`.trim();

  // Normalise classrooms input — accept array or single-string
  const classrooms = Array.isArray(data.assignedClassrooms)
    ? data.assignedClassrooms.map(c => String(c).trim()).filter(Boolean)
    : (data.assignedClassroom ? [String(data.assignedClassroom).trim()].filter(Boolean) : []);

  const category = data.category || await _resolveCategory(data.designationId);
  const manager  = data.reportingManagerStaffId !== undefined
    ? await _resolveManager(data.reportingManagerStaffId, { schoolId })
    : { reportingManagerStaffId: "", reportingManagerId: "", reportingManager: _norm(data.reportingManager) || "" };

  const doc = {
    staffId,
    employeeCode,

    tenantId:  tenantId || schoolId,
    schoolId,
    centerId:  _norm(data.centerId) || "",
    branch:    _norm(data.branch)   || _norm(data.centerId) || "",

    firstName,
    lastName,
    displayName,
    gender:        data.gender         || "",
    dob:           _norm(data.dob)     || "",
    bloodGroup:    data.bloodGroup     || "",
    maritalStatus: data.maritalStatus  || "",
    photoUrl:         _norm(data.photoUrl)         || "",
    photoStoragePath: _norm(data.photoStoragePath) || "",

    mobile:    _norm(data.mobile) || "",
    email:     (_norm(data.email) || "").toLowerCase(),
    address:   _norm(data.address)|| "",
    city:      _norm(data.city)   || "",
    state:     _norm(data.state)  || "",
    pincode:   _norm(data.pincode)|| "",

    joiningDate:        _norm(data.joiningDate)       || "",
    confirmationDate:   _norm(data.confirmationDate)  || "",
    departmentId:       _norm(data.departmentId)      || "",
    departmentName:     _norm(data.departmentName)    || "",
    designationId:      _norm(data.designationId)     || "",
    designationName:    _norm(data.designationName)   || "",
    category,
    role:               await _resolveStaffRole(_norm(data.role), schoolId),
    ...manager,
    assignedClassrooms: classrooms,
    qualification:      _norm(data.qualification) || "",
    policeVerification: _policeVerification(data.policeVerification || {}),
    employmentType:     data.employmentType   || "full_time",
    employmentStatus:   data.employmentStatus || "draft",

    emergencyContact: {
      name:     _norm(data.emergencyContact?.name)     || "",
      relation: _norm(data.emergencyContact?.relation) || "",
      mobile:   _norm(data.emergencyContact?.mobile)   || "",
    },

    salary: {
      monthlyCtc:       Number(data.salary?.monthlyCtc || 0),
      currency:         data.salary?.currency || "INR",
      paymentMode:      data.salary?.paymentMode || "",
      bankAccountLast4: (data.salary?.bankAccountLast4 || "").toString().slice(-4),
    },

    // A login is attached only through link/invite (staffController), which
    // check the login is free and in this school; never from the form body.
    linkedUserId:    "",
    loginStatus:     "not_linked",
    invitedAt:       "",
    lastInviteEmail: "",

    active:    true,
    deletedAt: "",
    deletedBy: "",
    createdAt: nowISO(),
    updatedAt: nowISO(),
    createdBy: actorUserId,
    updatedBy: actorUserId,
  };

  await col().doc(staffId).set(doc);

  await timelineSvc.log(staffId, {
    type:        "STAFF_CREATED",
    description: `Employee ${employeeCode} (${displayName}) created`,
    actorUserId,
    schoolId,
  });

  return { success: true, staffId, employeeCode, staff: docToStaff(doc) };
}

// Fields that are immutable after create (silently dropped from updates)
const IMMUTABLE_FIELDS = new Set([
  "staffId", "employeeCode", "createdAt", "createdBy", "schoolId", "tenantId",
]);

async function update(staffId, data, { actorUserId = "system" } = {}) {
  _validate(data, { partial: true });

  let ref  = col().doc(staffId);
  let snap = await ref.get();
  if (!snap.exists) {
    const q = await col().where("staffId", "==", staffId).limit(1).get();
    if (q.empty) return null;
    ref  = q.docs[0].ref;
    snap = q.docs[0];
  }

  const existing = snap.data();

  _checkContact({
    email:  data.email  !== undefined && (data.email  || "").toLowerCase().trim() !== (existing.email  || "") ? data.email  : "",
    mobile: data.mobile !== undefined && (data.mobile || "").trim()               !== (existing.mobile || "") ? data.mobile : "",
  });

  // Duplicate prevention for email / mobile changes
  if (data.email !== undefined || data.mobile !== undefined) {
    await _assertNoDuplicate({
      schoolId: existing.schoolId,
      email:    data.email  !== undefined ? (data.email  || "").toLowerCase().trim() : undefined,
      mobile:   data.mobile !== undefined ? (data.mobile || "").trim() : undefined,
      excludeStaffId: existing.staffId || ref.id,
    });
  }

  // Re-resolve category when designation changes
  let resolvedCategory;
  if (data.designationId !== undefined && data.designationId !== existing.designationId) {
    resolvedCategory = await _resolveCategory(data.designationId);
  }

  const updates = { updatedAt: nowISO(), updatedBy: actorUserId };

  const SCALAR_FIELDS = [
    "firstName","lastName","displayName","gender","dob","bloodGroup","maritalStatus",
    "photoUrl","photoStoragePath",
    "mobile","email","address","city","state","pincode",
    "joiningDate","confirmationDate","departmentId","departmentName","designationId","designationName",
    "role","qualification",
    "employmentType","employmentStatus","centerId","branch",
  ];
  // Not here on purpose: linkedUserId / loginStatus change only through the
  // link and invite endpoints, and the reporting manager only by employee
  // (below), so its login uid can't be typed in.

  for (const k of SCALAR_FIELDS) {
    if (data[k] !== undefined && !IMMUTABLE_FIELDS.has(k)) updates[k] = _norm(data[k]);
  }

  // Never let this field resolve to a bypass role (developer/super_admin) —
  // it's later read by staffController's invite() flow to set a real
  // users/{uid} Firestore role, so it must go through the same cap.
  if (updates.role !== undefined) updates.role = await _resolveStaffRole(updates.role, existing.schoolId);

  if (data.email !== undefined) updates.email = (_norm(data.email) || "").toLowerCase();
  if (data.active !== undefined) updates.active = Boolean(data.active);

  if (Array.isArray(data.assignedClassrooms)) {
    updates.assignedClassrooms = data.assignedClassrooms.map(c => String(c).trim()).filter(Boolean);
  } else if (data.assignedClassroom !== undefined) {
    // Legacy single-string write
    const single = String(data.assignedClassroom).trim();
    updates.assignedClassrooms = single ? [single] : [];
  }

  // Keep displayName in sync if first/last changed and displayName wasn't provided
  if ((data.firstName !== undefined || data.lastName !== undefined) && data.displayName === undefined) {
    const f = updates.firstName ?? existing.firstName ?? "";
    const l = updates.lastName  ?? existing.lastName  ?? "";
    updates.displayName = `${f} ${l}`.trim();
  }

  if (resolvedCategory !== undefined) updates.category = resolvedCategory;

  if (data.reportingManagerStaffId !== undefined && data.reportingManagerStaffId !== (existing.reportingManagerStaffId || "")) {
    Object.assign(updates, await _resolveManager(data.reportingManagerStaffId, {
      schoolId: existing.schoolId, selfStaffId: existing.staffId || ref.id,
    }));
  }
  if (data.policeVerification) {
    updates.policeVerification = _policeVerification(data.policeVerification, existing.policeVerification || {});
  }
  // Branch is the centre; keep the older field in step when only centre moves.
  if (data.centerId !== undefined && data.branch === undefined) updates.branch = _norm(data.centerId) || "";

  if (data.emergencyContact) {
    updates.emergencyContact = {
      ...existing.emergencyContact,
      ...(data.emergencyContact.name     !== undefined && { name:     _norm(data.emergencyContact.name) }),
      ...(data.emergencyContact.relation !== undefined && { relation: _norm(data.emergencyContact.relation) }),
      ...(data.emergencyContact.mobile   !== undefined && { mobile:   _norm(data.emergencyContact.mobile) }),
    };
  }

  if (data.salary) {
    updates.salary = {
      ...existing.salary,
      ...(data.salary.monthlyCtc       !== undefined && { monthlyCtc: Number(data.salary.monthlyCtc) || 0 }),
      ...(data.salary.currency         !== undefined && { currency:   data.salary.currency }),
      ...(data.salary.paymentMode      !== undefined && { paymentMode:data.salary.paymentMode }),
      ...(data.salary.bankAccountLast4 !== undefined && {
        bankAccountLast4: String(data.salary.bankAccountLast4).slice(-4),
      }),
    };
  }

  await ref.update(updates);

  // ── Granular timeline events ─────────────────────────────────
  const events = [];

  if (updates.departmentId !== undefined && updates.departmentId !== existing.departmentId) {
    events.push({
      type: "DEPARTMENT_CHANGED",
      description: `Department changed from ${existing.departmentName || "—"} to ${updates.departmentName || "—"}`,
      metadata: { from: existing.departmentName || "", to: updates.departmentName || "" },
    });
  }
  if (updates.designationId !== undefined && updates.designationId !== existing.designationId) {
    events.push({
      type: "DESIGNATION_CHANGED",
      description: `Designation changed from ${existing.designationName || "—"} to ${updates.designationName || "—"}`,
      metadata: { from: existing.designationName || "", to: updates.designationName || "" },
    });
  }
  if (updates.employmentStatus !== undefined && updates.employmentStatus !== existing.employmentStatus) {
    events.push({
      type: "STATUS_CHANGED",
      description: `Status changed from ${existing.employmentStatus} to ${updates.employmentStatus}`,
      metadata: { from: existing.employmentStatus, to: updates.employmentStatus },
    });
  }
  if (updates.photoUrl !== undefined && updates.photoUrl !== existing.photoUrl) {
    events.push({
      type: updates.photoUrl ? "PHOTO_UPDATED" : "PHOTO_REMOVED",
      description: updates.photoUrl ? "Profile photo updated" : "Profile photo removed",
    });
  }

  // Fallback: if no specific event matched but something else changed,
  // record a generic STAFF_UPDATED with the list of changed fields.
  const meaningful = Object.keys(updates).filter(k => !["updatedAt","updatedBy"].includes(k));
  if (events.length === 0 && meaningful.length > 0) {
    events.push({
      type: "STAFF_UPDATED",
      description: "Profile updated",
      metadata: { fields: meaningful },
    });
  }

  for (const ev of events) {
    await timelineSvc.log(staffId, { ...ev, actorUserId, schoolId: existing.schoolId });
  }

  return { success: true, message: "Staff updated successfully" };
}

// ── Soft delete ────────────────────────────────────────────────────

async function remove(staffId, { actorUserId = "system" } = {}) {
  const existing = await getOne(staffId);
  if (!existing) return false;

  await col().doc(existing.staffId).update({
    active:            false,
    employmentStatus:  "inactive",
    deletedAt:         nowISO(),
    deletedBy:         actorUserId,
    updatedAt:         nowISO(),
    updatedBy:         actorUserId,
  });

  await timelineSvc.log(existing.staffId, {
    type:        "STAFF_DELETED",
    description: `Employee ${existing.employeeCode} (${existing.displayName}) marked inactive`,
    actorUserId,
    schoolId:    existing.schoolId,
  });

  return true;
}

async function restore(staffId, { actorUserId = "system" } = {}) {
  const existing = await getOne(staffId);
  if (!existing) return false;

  await col().doc(existing.staffId).update({
    active:           true,
    employmentStatus: "active",
    deletedAt:        "",
    deletedBy:        "",
    updatedAt:        nowISO(),
    updatedBy:        actorUserId,
  });

  await timelineSvc.log(existing.staffId, {
    type:        "STAFF_RESTORED",
    description: `Employee restored`,
    actorUserId,
    schoolId:    existing.schoolId,
  });
  return true;
}

// ── Login account linkage ─────────────────────────────────────────
// These low-level writers are called from the controller after the
// Firebase Auth side-effects (createUser / disableUser / etc.) succeed.

async function setLoginLink(staffId, {
  linkedUserId,
  loginStatus,
  email,
  invitedAt,
  actorUserId = "system",
}) {
  const existing = await getOne(staffId);
  if (!existing) return null;

  const updates = { updatedAt: nowISO(), updatedBy: actorUserId };
  if (linkedUserId !== undefined) updates.linkedUserId = linkedUserId;
  if (loginStatus  !== undefined) {
    if (!LOGIN_STATUSES.has(loginStatus)) {
      const err = new Error("Invalid loginStatus.");
      err.code  = "VALIDATION";
      throw err;
    }
    updates.loginStatus = loginStatus;
  }
  if (invitedAt !== undefined) updates.invitedAt = invitedAt;
  if (email     !== undefined) updates.lastInviteEmail = email;

  await col().doc(existing.staffId).update(updates);

  const evMap = {
    invitation_sent: { type: "USER_INVITED",       description: `Invitation sent${email ? ` to ${email}` : ""}` },
    active:          { type: "USER_ACCOUNT_LINKED",description: `Login account linked${email ? ` (${email})` : ""}` },
    disabled:        { type: "USER_DISABLED",      description: `Login account disabled` },
    not_linked:      { type: "USER_UNLINKED",      description: `Login account unlinked` },
  };
  const ev = evMap[loginStatus];
  if (ev) {
    await timelineSvc.log(existing.staffId, {
      ...ev,
      actorUserId,
      schoolId: existing.schoolId,
      metadata: { linkedUserId: linkedUserId || existing.linkedUserId, email },
    });
  }

  return await getOne(existing.staffId);
}

// ── Search ─────────────────────────────────────────────────────────

async function search(q, { schoolId = SCHOOL_ID, centerId } = {}) {
  return getAll({ schoolId, centerId, search: q });
}

module.exports = {
  getAll,
  getOne,
  getByLinkedUserId,
  getForUser,
  isLinkedTo,
  count,
  dashboardStats,
  upcomingBirthdays,
  create,
  update,
  remove,
  restore,
  setLoginLink,
  search,
  EMPLOYMENT_TYPES:    [...EMPLOYMENT_TYPES],
  EMPLOYMENT_STATUSES: [...EMPLOYMENT_STATUSES],
  LOGIN_STATUSES:      [...LOGIN_STATUSES],
  GENDERS:             [...GENDERS],
  MARITAL_STATUS:      [...MARITAL_STATUS],
  BLOOD_GROUPS:        [...BLOOD_GROUPS],
};
