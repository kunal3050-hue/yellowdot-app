/**
 * useDashboardStats.js — today's figures for the Control Center hero.
 * ─────────────────────────────────────────────────────────────────────
 * Three registry reads (§5A). The *Raw variants are used deliberately: the
 * envelope is what lets a failed request render "—" rather than a misleading
 * 0. Failures are independent (Promise.allSettled).
 *
 * Birthdays and new admissions are derived from the student list already in
 * hand, not fetched separately.
 */
import { useEffect, useState } from "react";
import { callRead } from "../../platform/services";
import { schoolDaysAgo, schoolToday } from "../../utils/schoolDate";
import { birthdaysToday } from "../liveDashboard/derive";

/** DD/MM/YYYY or ISO → "YYYY-MM-DD". Admission_Date has been seen as both. */
const toISODate = (value) =>
  (value || "").includes("/") ? value.split("/").reverse().join("-") : (value || "").slice(0, 10);

export default function useDashboardStats() {
  const [stats, setStats] = useState({ loading: true });

  useEffect(() => {
    let live = true;
    const today = schoolToday();
    const weekAgo = schoolDaysAgo(7);

    Promise.allSettled([
      callRead("students",    "listRaw"),
      callRead("attendance",  "summary",  { date: today }),
      callRead("pickup_auth", "requests", { status: "pending" }),
    ]).then(([stuRes, sumRes, pickupRes]) => {
      if (!live) return;

      const raw = stuRes.value;
      const students = stuRes.status === "fulfilled" ? (Array.isArray(raw) ? raw : raw?.students ?? null) : null;
      const summary = sumRes.value?.success ? sumRes.value.summary : null;
      const pickups = pickupRes.value?.success ? pickupRes.value : null;

      setStats({
        loading: false,
        enrolled: students?.length ?? null,
        // The summary counts Late separately from Present; both are here.
        attended: summary ? (summary.present || 0) + (summary.late || 0) : null,
        pendingPickups: pickups ? pickups.count ?? (pickups.requests || []).length : null,
        birthdays: students && birthdaysToday(students, today),
        admissionsThisWeek: students && students.filter((s) => {
          const admitted = toISODate(s.Admission_Date);
          return admitted > weekAgo && admitted <= today;
        }).length,
      });
    });

    return () => { live = false; };
  }, []);

  return stats;
}
