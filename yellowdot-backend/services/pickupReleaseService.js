/**
 * pickupReleaseService.js — may this child leave with this person?
 * ─────────────────────────────────────────────────────────────────────────────
 * The one place a gate check-out is authorised. The screens used to decide and
 * the server recorded whatever it was told, so a request naming anyone at all
 * was accepted.
 *
 * A child can leave only with:
 *   1. an active person on that child's pickup list, or
 *   2. someone the parent approved today, whose approval has not been used.
 *
 * The collector's name, relation and photo come from the stored record, never
 * from the request, so the log says who was authorised and not who was claimed.
 */

const pickupAuthSvc = require("./pickupAuthorizationService");
const securitySvc   = require("./securityService");

class ReleaseDenied extends Error {
  constructor(message, status = 403) { super(message); this.status = status; }
}

const NOT_AUTHORISED =
  "This person is not authorised to collect this child. Choose someone from the pickup list, or send their photo to the parent for approval.";

function fromPerson(person) {
  return {
    name: person.pickupName, relation: person.relation, photo: person.photoUrl,
    approvalStatus: "Authorized",
    undo: async () => {},
  };
}

async function fromRequest(requestId, ctx) {
  const claimed = await securitySvc.claimPickupRequest(requestId, ctx);
  if (!claimed.ok) throw new ReleaseDenied(claimed.error, claimed.status);
  const r = claimed.request;
  return {
    name: r.personName, relation: r.relation, photo: r.personPhoto,
    approvalStatus: "Parent_Approved",
    // If the gate event then fails to save, the approval must not be lost.
    undo: () => securitySvc.releaseClaim(requestId),
  };
}

/**
 * Throws ReleaseDenied unless the collector is authorised.
 * @returns {{name, relation, photo, approvalStatus, undo}}
 */
async function authoriseRelease({
  studentId, pickupPersonId, pickupRequestId, claimedName, schoolId, actorUserId,
}) {
  const ctx = { studentId, schoolId, actorUserId };

  if (pickupRequestId) return fromRequest(pickupRequestId, ctx);

  const persons = (await pickupAuthSvc.getForStudent(studentId, { schoolId, actorUserId }))
    .filter(p => p.status === "Active");

  if (pickupPersonId) {
    const person = persons.find(p => p.entryId === pickupPersonId);
    if (!person) throw new ReleaseDenied(NOT_AUTHORISED);
    return fromPerson(person);
  }

  // Phones still running a build from before the ids were sent name the
  // collector only. Held to the same two rules, matched on that name.
  const person = persons.find(p => p.pickupName === claimedName);
  if (person) return fromPerson(person);

  const approved = await securitySvc.getPickupRequests({ studentId, status: "approved", schoolId });
  const request  = approved.find(r => r.personName === claimedName);
  if (request) return fromRequest(request.requestId, ctx);

  throw new ReleaseDenied(NOT_AUTHORISED);
}

module.exports = { authoriseRelease, ReleaseDenied };
