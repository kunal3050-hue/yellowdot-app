/**
 * parentIncidentService.js — Parent-facing incident view
 * ────────────────────────────────────────────────────────
 * Parents only see incidents for their own children.
 * Attaches acknowledgement status to each incident.
 */

const incSvc     = require("./incidentService");
const studentSvc = require("./studentService");

async function getIncidentsForParent({ schoolId, studentIds = [] } = {}) {
  if (studentIds.length === 0) return { incidents: [] };

  const incidents = [];
  for (const studentId of studentIds) {
    const list = await incSvc.getIncidents({ schoolId, studentId });
    // Reports filed before studentName was stored on the incident have none;
    // fill it from the child's own record so the parent app isn't blank.
    let fallbackName = "";
    if (list.some(inc => !inc.studentName)) {
      const student = await studentSvc.getOne(studentId).catch(() => null);
      fallbackName = student?.studentName || "";
    }
    for (const inc of list) {
      const ack = await incSvc.getAcknowledgement(inc.id);
      incidents.push({
        ...inc,
        studentName:     inc.studentName || fallbackName,
        acknowledged:    !!ack,
        acknowledgedAt:  ack?.acknowledgedAt  || null,
        acknowledgementNotes: ack?.acknowledgementNotes || "",
      });
    }
  }

  // Sort critical first, then date desc
  const ORDER = { critical: 0, high: 1, medium: 2, low: 3 };
  incidents.sort((a, b) => {
    const diff = (ORDER[a.severity] ?? 4) - (ORDER[b.severity] ?? 4);
    if (diff !== 0) return diff;
    return `${b.incidentDate || ""}${b.incidentTime || ""}`.localeCompare(`${a.incidentDate || ""}${a.incidentTime || ""}`);
  });

  return { incidents };
}

module.exports = { getIncidentsForParent };
