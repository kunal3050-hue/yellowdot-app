/**
 * My Classes — the signed-in teacher's classes and batches, from Teacher
 * Allocation, each with its hours, room and children. Mainly a staff-phone
 * screen (PhoneMyClasses); on a computer the same list shows as cards.
 * Read-only: allocations are changed on Teacher Allocation, children's
 * places on Student Enrollment.
 */
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useIsMobile } from "../../hooks/useIsMobile";
import studentAllocationService, { enrolError } from "../../services/studentAllocationService";
import PhoneMyClasses from "../../staffMobile/screens/PhoneMyClasses";
import { fmt12 } from "./allocationFormat";

export default function MyClasses() {
  const isMobile = useIsMobile();
  const navigate = useNavigate();
  const [classes, setClasses] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try { setClasses(await studentAllocationService.myClasses()); }
    catch (e) { setError(enrolError(e, "Could not load your classes.")); }
  }, []);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
    load();
  }, [load]);

  const openChild = id => navigate(`/student-profile/${encodeURIComponent(id)}`);

  if (isMobile) {
    return <PhoneMyClasses classes={classes || []} loading={!classes && !error} error={error} onRetry={load} onOpenChild={openChild} />;
  }

  return (
    <div style={{ padding: "32px 24px", maxWidth: 1100, margin: "0 auto" }}>
      <div className="yd-page-heading" style={{ marginBottom: 24 }}>
        <h1 style={{ fontSize: 22, fontWeight: 700, color: "#1C1917", letterSpacing: "-0.02em", margin: 0 }}>My Classes</h1>
        <p style={{ fontSize: 13, color: "#A8A29E", margin: "4px 0 0" }}>
          The classes and batches you are allocated to on <Link to="/academics/teacher-allocation">Teacher Allocation</Link>, and the children in each.
        </p>
      </div>
      {error && (
        <div className="yd-card" role="alert" style={{ padding: "14px 18px", display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <span style={{ fontSize: 13, color: "#B91C1C" }}>{error}</span>
          <button type="button" className="btn btn-soft btn-sm" onClick={load}>Retry</button>
        </div>
      )}
      {!classes && !error && <div style={{ fontSize: 13, color: "#A8A29E" }}>Loading…</div>}
      {classes && classes.length === 0 && (
        <div className="yd-card" style={{ padding: "24px", fontSize: 13, color: "#78716C" }}>
          You are not allocated to any class yet. Allocations are made on Teacher Allocation.
        </div>
      )}
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(300px, 1fr))", gap: 16 }}>
        {(classes || []).map(c => (
          <div key={c.id} className="yd-card" style={{ padding: "18px 20px" }}>
            <div style={{ fontSize: 15, fontWeight: 700, color: "#1C1917" }}>
              {c.className}{c.batchName ? ` · ${c.batchName}` : ""}
            </div>
            <div style={{ fontSize: 12, color: "#78716C", marginTop: 4 }}>
              {[c.classRole === "assistant" ? "Assistant" : "Lead",
                c.startTime && c.endTime ? `${fmt12(c.startTime)} – ${fmt12(c.endTime)}` : "",
                c.roomName ? `Room: ${c.roomName}` : ""].filter(Boolean).join(" · ")}
            </div>
            <div style={{ fontSize: 11, fontWeight: 700, color: "#A8A29E", textTransform: "uppercase", letterSpacing: "0.06em", margin: "14px 0 6px" }}>
              {c.children.length} {c.children.length === 1 ? "child" : "children"}
            </div>
            {c.children.map(k => (
              <Link key={k.id} to={`/student-profile/${encodeURIComponent(k.id)}`}
                style={{ display: "flex", justifyContent: "space-between", padding: "6px 0", borderBottom: "1px solid #F5F3EF", fontSize: 13, color: "#1C1917", textDecoration: "none" }}>
                <span>{k.name}</span>
                {!c.batchId && k.batchName && <span style={{ color: "#A8A29E", fontSize: 12 }}>{k.batchName}</span>}
              </Link>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
