/**
 * useStudentSignals — what the list shows beyond the student records: each
 * child's allergy answer and today's register. Either stays null when it cannot
 * be loaded, so the list shows a dash rather than a wrong answer. The page calls
 * `reload` whenever it loads the children; the register also refreshes itself.
 */
import { useCallback, useEffect, useState } from "react";
import { get } from "../shared";
import { schoolToday } from "../../../utils/schoolDate";

const REFRESH_MS = 60_000;

export default function useStudentSignals() {
  const [allergies, setAllergies] = useState(null);
  const [register,  setRegister ] = useState(null);

  const loadRegister = useCallback(() => get(`/api/attendance?date=${schoolToday()}`)
    .then(d => setRegister(Object.fromEntries((d.entries || []).map(e => [e.studentId, e]))))
    .catch(() => {}), []);

  const reload = useCallback(() => {
    loadRegister();
    get("/api/student-allergies").then(d => setAllergies(d.allergies || {})).catch(() => {});
  }, [loadRegister]);

  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) loadRegister(); }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [loadRegister]);

  return { allergies, register, reload };
}
