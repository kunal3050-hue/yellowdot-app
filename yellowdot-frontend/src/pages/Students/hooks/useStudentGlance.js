/**
 * useStudentGlance — the few facts the quick view and the phone profile show
 * for one child. A fact that cannot be loaded stays missing and is left out.
 * `register` and `allergies` have the shapes useStudentSignals gives the list.
 */
import { useEffect, useState } from "react";
import { get } from "../shared";
import { schoolToday } from "../../../utils/schoolDate";

export default function useStudentGlance(studentId, version = 0) {
  const [facts, setFacts] = useState({ id: studentId });

  useEffect(() => {
    let live = true;
    const id = encodeURIComponent(studentId);
    const today = schoolToday();
    const add = patch => { if (live) setFacts(f => ({ ...(f.id === studentId ? f : {}), id: studentId, ...patch })); };

    get(`/api/attendance?studentId=${id}&date=`).then(d => {
      const month = (d.entries || []).filter(e => e.date?.startsWith(today.slice(0, 7)));
      const came = month.filter(e => e.status === "Present" || e.status === "Late").length;
      const now = month.find(e => e.date === today);
      add({ month: { came, total: month.length }, register: now ? { [studentId]: now } : {} });
    }).catch(() => {});
    get(`/api/parent-attendance?studentId=${id}&date=${today}`).then(d => {
      // Newest first, so this is the latest arrival.
      add({ broughtBy: (d.entries || []).find(e => e.action === "Check_In")?.parentName || "" });
    }).catch(() => {});
    get(`/api/pickup-authorization?studentId=${id}`).then(d => {
      add({ collectors: (d.entries || []).filter(p => p.status === "Active") });
    }).catch(() => {});

    get(`/api/student-medical/${id}`).then(d => {
      const text = (d.entry?.allergies || "").trim();
      add({ allergies: text ? { [studentId]: d.entry.noAllergies ? "" : text } : {} });
    }).catch(() => {});

    return () => { live = false; };
  }, [studentId, version]);

  return facts.id === studentId ? facts : { id: studentId };
}
