/**
 * parentService.js — Parent Module API client (V1)
 * ──────────────────────────────────────────────────────────────────
 * Thin wrapper over the shared axios instance (Firebase token attached
 * automatically by the request interceptor in authService).
 *
 *   getParentProfile()  → { parent, children }
 *   getChildren()       → { children }
 *   getChild(studentId) → { child }
 */

import { api } from "../../../services/authService";
import { saveBlob } from "../../../services/studentDocumentService";

export async function getParentProfile() {
  const { data } = await api.get("/api/parent/me");
  return data;
}

export async function getChildren() {
  const { data } = await api.get("/api/parent/children");
  return data;
}

export async function getChild(studentId) {
  const { data } = await api.get(`/api/parent/child/${studentId}`);
  return data;
}

// Phase 2 — Home Feed
export async function getFeed() {
  const { data } = await api.get("/api/parent/feed");
  return data;
}

// Phase 3 — Attendance (read-only view for one linked child)
export async function getChildAttendance(studentId, month) {
  const { data } = await api.get(`/api/parent/child/${studentId}/attendance`, {
    params: month ? { month } : {},
  });
  return data;
}

// Phase 4 — Memories (photos/videos for linked children)
export async function getMemories(studentId) {
  const { data } = await api.get("/api/parent/memories", {
    params: studentId ? { studentId } : {},
  });
  return data;
}


// Daily Care · Food Menu (read-only)
export async function getFoodMenu(date) {
  const { data } = await api.get("/api/parent/food-menu", { params: date ? { date } : {} });
  return data;
}

// Daily Care · Consumption Log (read-only, one linked child)
export async function getConsumption(studentId, date) {
  const params = {};
  if (studentId) params.studentId = studentId;
  if (date) params.date = date;
  const { data } = await api.get("/api/parent/consumption", { params });
  return data;
}

// Daily Care · Nap Tracker (read-only, one linked child)
export async function getNaps(studentId, date) {
  const params = {};
  if (studentId) params.studentId = studentId;
  if (date) params.date = date;
  const { data } = await api.get("/api/parent/naps", { params });
  return data;
}

// Home — unified child-specific activity timeline (+ nearest upcoming holiday)
export async function getActivity(studentId) {
  const { data } = await api.get("/api/parent/activity", { params: studentId ? { studentId } : {} });
  return data;
}

// Daily Care · Holiday Calendar (read-only, class-filtered)
// Pass studentId so the backend can resolve the child's classId and filter
// class-specific holidays accordingly.
export async function getHolidays(year, studentId) {
  const params = {};
  if (year)      params.year      = year;
  if (studentId) params.studentId = studentId;
  const { data } = await api.get("/api/parent/holidays", { params });
  return data;
}

/**
 * Billing — what this family owes and what they have paid.
 *
 * Takes no studentId: the server resolves which child this is from the
 * parent's own link (requireOwnChild) and ignores anything in the query, so a
 * client-supplied id cannot pick another family's money. GET /api/parent/billing.
 */
export async function getBilling() {
  const { data } = await api.get("/api/parent/billing");
  return data;
}

/**
 * The printable invoice and receipt — the same payload the staff document
 * views render, served from parent-scoped routes that answer 404 unless the
 * record is this family's own linked child's.
 */
export async function getInvoiceDocument(invoiceId) {
  const { data } = await api.get(`/api/parent/billing/invoices/${encodeURIComponent(invoiceId)}/document`);
  return data;
}

export async function getReceipt(paymentId) {
  const { data } = await api.get(`/api/parent/billing/receipts/${encodeURIComponent(paymentId)}`);
  return data;
}

// Notices (read-only, filtered to child's class)
export async function getNotices(studentId) {
  const params = {};
  if (studentId) params.studentId = studentId;
  const { data } = await api.get("/api/parent/notices", { params });
  return data;
}

// Events (class-filtered, with RSVP status)
export async function getEvents(studentId) {
  const params = {};
  if (studentId) params.studentId = studentId;
  const { data } = await api.get("/api/parent/events", { params });
  return data;
}

export async function submitRsvp(eventId, studentId, response) {
  const { data } = await api.post(`/api/parent/events/${eventId}/rsvp`, { studentId, response });
  return data;
}

// Care & Hygiene (read-only, one linked child)
// PTM (Parent-Teacher Meetings)
export async function getPtms(studentId) {
  const params = {};
  if (studentId) params.studentId = studentId;
  const { data } = await api.get("/api/parent/ptm", { params });
  return data;
}

export async function bookPtmSlot(ptmId, studentId, slotId) {
  const { data } = await api.post(`/api/parent/ptm/${ptmId}/book`, { studentId, slotId });
  return data;
}

export async function reschedulePtmBooking(bookingId, newSlotId) {
  const { data } = await api.patch(`/api/parent/ptm/bookings/${bookingId}/reschedule`, { newSlotId });
  return data;
}

export async function cancelPtmBooking(bookingId) {
  const { data } = await api.delete(`/api/parent/ptm/bookings/${bookingId}`);
  return data;
}

export async function getCareLog(studentId, date) {
  const params = {};
  if (studentId) params.studentId = studentId;
  if (date) params.date = date;
  const { data } = await api.get("/api/parent/care", { params });
  return data;
}

// Notifications
export async function getNotifications(params = {}) {
  const { data } = await api.get("/api/parent/notifications", { params });
  return data;
}

// Incident Reports (read-only, own children only)
export async function getIncidents() {
  const { data } = await api.get("/api/parent/incidents");
  return data;
}

export async function acknowledgeIncident(incidentId, notes = "") {
  const { data } = await api.post(`/api/parent/incidents/${incidentId}/acknowledge`, {
    acknowledgementNotes: notes,
  });
  return data;
}

export async function getUnreadNotificationCount() {
  const { data } = await api.get("/api/parent/notifications/unread-count");
  return data.count ?? 0;
}

export async function markNotificationRead(id) {
  const { data } = await api.patch(`/api/parent/notifications/${id}/read`);
  return data;
}

export async function markAllNotificationsRead() {
  const { data } = await api.patch("/api/parent/notifications/read-all");
  return data;
}

export default {
  getBilling, getInvoiceDocument, getReceipt, getParentProfile, getChildren, getChild, getFeed, getActivity, getChildAttendance, getMemories, getFoodMenu, getConsumption, getNaps, getHolidays, getNotices, getEvents, submitRsvp, getPtms, bookPtmSlot, reschedulePtmBooking, cancelPtmBooking, getNotifications, getUnreadNotificationCount, markNotificationRead, markAllNotificationsRead };

// ── Medication Log ──────────────────────────────────────────────────
/** { today, requests, doses } for one linked child (doses: last 14 days). */
export async function getMedication(studentId) {
  const { data } = await api.get("/api/parent/medication", { params: studentId ? { studentId } : {} });
  return data;
}

/** Ask the school to give a medicine. `consent: true` is required. */
export async function requestMedication(payload) {
  const { data } = await api.post("/api/parent/medication", payload);
  return data;
}

export async function cancelMedication(id) {
  const { data } = await api.post(`/api/parent/medication/${encodeURIComponent(id)}/cancel`);
  return data;
}

export async function getMedicationPrescription(id) {
  const { data } = await api.get(`/api/parent/medication/${encodeURIComponent(id)}/prescription`);
  return data;
}

// ── Parent Chat ─────────────────────────────────────────────────────
/** [{ studentId, unread, lastMessageAt, lastText }] for linked children with a conversation. */
export async function getChatSummary() {
  const { data } = await api.get("/api/parent/chat/summary");
  return data;
}
/**
 * One child's conversation: { thread, messages, hasMore }. Marks it read.
 * `before` pages back; `since` returns { unchanged: true } when nothing is new.
 */
export async function getChat(studentId, { before, since } = {}) {
  const params = { studentId };
  if (before) params.before = before;
  if (since) params.since = since;
  const { data } = await api.get("/api/parent/chat", { params });
  return data;
}
/** { studentId, text?, photo? } */
export async function sendChatMessage(payload) {
  const { data } = await api.post("/api/parent/chat", payload);
  return data;
}
export async function getChatPhoto(messageId) {
  const { data } = await api.get(`/api/parent/chat/photo/${encodeURIComponent(messageId)}`);
  return data;
}

// ── Digital Forms & Consent ─────────────────────────────────────────
/** { pending, children: [{ studentId, pending }] } — forms waiting on this parent. */
export async function getConsentSummary() {
  const { data } = await api.get("/api/parent/consent-forms/summary");
  return data;
}

/** { forms } that ask one linked child: open ones, and closed ones answered. */
export async function getConsentForms(studentId) {
  const { data } = await api.get("/api/parent/consent-forms", { params: studentId ? { studentId } : {} });
  return data;
}

/** { studentId, decision: "agreed"|"declined", answers, signedName, signature } → { form, response, changed } */
export async function signConsentForm(id, payload) {
  const { data } = await api.post(`/api/parent/consent-forms/${encodeURIComponent(id)}/sign`, payload);
  return data;
}

// ── Lesson Plans & Curriculum ───────────────────────────────────────
/** { week, prevWeek, nextWeek, today, monthTheme, monthGoals, plan: { className, theme, goals, days, counts } | null } */
export async function getLessonPlan(studentId, week) {
  const params = {};
  if (studentId) params.studentId = studentId;
  if (week) params.week = week;
  const { data } = await api.get("/api/parent/lesson-plans", { params });
  return data;
}

// ── Assessments & Progress Reports ──────────────────────────────────
/** { reports: [published report] } — newest term first */
export async function getProgressReports(studentId) {
  const { data } = await api.get("/api/parent/progress-reports", { params: studentId ? { studentId } : {} });
  return data;
}

/** The published report as a PDF Blob. */
export async function getProgressReportPdf(id, studentId) {
  const { data } = await api.get(`/api/parent/progress-reports/${encodeURIComponent(id)}/pdf`, {
    params: { studentId }, responseType: "blob", timeout: 60_000,
  });
  return data;
}

// ── Timetable ───────────────────────────────────────────────────────
/** { classId, className, week, prevWeek, nextWeek, today, hasTemplate, days: [{ day, date, closed, change, slots, otherLessons }] } */
export async function getTimetable(studentId, week) {
  const params = {};
  if (studentId) params.studentId = studentId;
  if (week) params.week = week;
  const { data } = await api.get("/api/parent/timetable", { params });
  return data;
}

// ── Transport ───────────────────────────────────────────────────────
/** { studentId, today, route: { name, vehicleNumber, driverName, driverPhone, attendantName, attendantPhone, stop } | null,
 *    trip: { id, direction, status, childStatus, childAt, lastLocation, stale, nearNotified, endedAt } | null } */
export async function getExtraHours(studentId) {
  const { data } = await api.get("/api/parent/extra-hours", { params: studentId ? { studentId } : {} });
  return data;
}

export async function getTransport(studentId) {
  const { data } = await api.get("/api/parent/transport", { params: studentId ? { studentId } : {} });
  return data;
}

// ── Vaccination & growth ────────────────────────────────────────────
/** { today, child: { dob, sex }, vaccines: [{ code, name, group, optional, dueDate, status, record }], counts,
 *    growth: { points: [{ date, heightCm, weightKg, bmi, ageMonths }], bands: { weight, height } | null } } */
export async function getHealth(studentId) {
  const { data } = await api.get("/api/parent/health", { params: studentId ? { studentId } : {} });
  return data;
}
/** Mark a dose given: { code, givenOn, note, photo } — the school then verifies it. */
export async function reportVaccine(studentId, body) {
  const { data } = await api.post("/api/parent/health/doses", { studentId, ...body });
  return data.record;
}
/** Several doses from the card at once: [{ code, givenOn }] → { saved, skipped }. The school checks them. */
export async function addVaccineCard(studentId, doses, skipped = []) {
  const { data } = await api.post("/api/parent/health/card", { studentId, doses, skipped });
  return data;
}
/** Choose not to give an optional dose; its reminders stop. */
export async function skipVaccine(studentId, code, reason) {
  const { data } = await api.post(`/api/parent/health/doses/${encodeURIComponent(code)}/skip`, { studentId, reason });
  return data.record;
}
/** Take back their own report or skip, until the school verifies it. */
export async function withdrawVaccine(studentId, code) {
  const { data } = await api.delete(`/api/parent/health/doses/${encodeURIComponent(code)}`, { params: { studentId } });
  return data;
}

// ── Home activities ─────────────────────────────────────────────────
/** { today, week, prevWeek, nextWeek, className, activities: [{ id, title, …, files, response | null }] } */
export async function getHomeActivities(studentId, week) {
  const { data } = await api.get("/api/parent/home-activities", { params: { studentId, ...(week ? { week } : {}) } });
  return data;
}
/** { note, photo } — photo undefined keeps the one there, "" removes it. */
export async function markHomeActivity(studentId, id, body) {
  const { data } = await api.post(`/api/parent/home-activities/${encodeURIComponent(id)}/done`, { studentId, ...body });
  return data.response;
}
export async function undoHomeActivity(studentId, id) {
  await api.delete(`/api/parent/home-activities/${encodeURIComponent(id)}/done`, { params: { studentId } });
}
export async function getHomeActivityPhoto(studentId, id) {
  const { data } = await api.get(`/api/parent/home-activities/${encodeURIComponent(id)}/photo`, { params: { studentId } });
  return data.photo;
}
/** Worksheets are private, so one is fetched with the parent's own sign-in and then saved. */
export async function openHomeActivityFile(studentId, id, file) {
  const { data } = await api.get(`/api/parent/home-activities/${encodeURIComponent(id)}/files/${encodeURIComponent(file.id)}`,
    { params: { studentId }, responseType: "blob", timeout: 120_000 });
  saveBlob(data, file.fileName);
}

// ── School store ────────────────────────────────────────────────────
// Parents order; they pay and collect at the school office.
/** [{ name, category, categoryLabel, note, variants: [{ itemId, label, price, unit, available }] }] */
export async function getStore() {
  const { data } = await api.get("/api/parent/store");
  return data.groups || [];
}
export async function getStoreOrders() {
  const { data } = await api.get("/api/parent/store/orders");
  return data.orders || [];
}
/** { studentId, lines: [{ itemId, qty }], note } → the order */
export async function placeStoreOrder(body) {
  const { data } = await api.post("/api/parent/store/orders", body);
  return data.order;
}
export async function cancelStoreOrder(id) {
  const { data } = await api.post(`/api/parent/store/orders/${encodeURIComponent(id)}/cancel`);
  return data.order;
}
