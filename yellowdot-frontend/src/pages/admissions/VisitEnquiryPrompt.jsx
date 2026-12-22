/**
 * VisitEnquiryPrompt.jsx — after a prospective parent is signed in at the
 * desk (Visitors), offer to record the visit on their enquiry.
 *
 * Looks the phone number up in Admissions: attach the visit to a matching
 * enquiry (it moves to Toured), start a new enquiry from the visit, or skip.
 * Shown only to staff who can update enquiries; the visit itself is already
 * saved, so whatever happens here never undoes the sign-in.
 */
import { useEffect, useState } from "react";
import { Modal, Button, Input, Badge, useToast } from "../../components/ui";
import enquiryService, { enquiryError } from "../../services/enquiryService";
import { STAGE_STYLE, fmtDate } from "./admissionsMeta";

const STAGE_LABEL = { new: "New", contacted: "Contacted", tour_booked: "Tour booked", toured: "Toured", form_given: "Form given", lost: "Lost" };

export default function VisitEnquiryPrompt({ visit, canCreate, onClose }) {
  const { show: toast } = useToast();
  const [matches, setMatches] = useState(null);
  const [childName, setChildName] = useState("");
  const [busy, setBusy] = useState("");

  useEffect(() => {
    let alive = true;
    enquiryService.match(visit.phone).then(m => { if (alive) setMatches(m); }).catch(() => { if (alive) setMatches([]); });
    return () => { alive = false; };
  }, [visit.phone]);

  async function attach(e) {
    setBusy(e.id);
    try {
      await enquiryService.linkVisit(e.id, visit.id);
      toast(`Visit added to ${e.childName}'s enquiry.`, "success");
      onClose();
    } catch (err) { toast(enquiryError(err, "Could not add the visit to the enquiry."), "error"); }
    finally { setBusy(""); }
  }

  async function startNew() {
    setBusy("new");
    try {
      const e = await enquiryService.fromVisit({ visitorId: visit.id, childName });
      toast(`Enquiry for ${e.childName} started.`, "success");
      onClose();
    } catch (err) { toast(enquiryError(err, "Could not start the enquiry."), "error"); }
    finally { setBusy(""); }
  }

  return (
    <Modal
      isOpen onClose={() => !busy && onClose()} title="Add this visit to Admissions?"
      footer={<div style={{ display: "flex", justifyContent: "flex-end", width: "100%" }}><Button variant="outline" size="sm" onClick={onClose} disabled={!!busy}>Skip</Button></div>}
    >
      <p style={{ marginTop: 0, fontSize: 13, color: "var(--yd-charcoal)" }}>
        {visit.name} ({visit.phone}) is here as a prospective parent.
      </p>
      {matches === null && <p style={{ fontSize: 13, color: "var(--yd-text-muted)" }}>Looking for their enquiry…</p>}
      {matches && matches.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 8, marginBottom: 16 }}>
          {matches.map(e => (
            <div key={e.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", border: "1px solid var(--yd-border)", borderRadius: 10 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, fontSize: 13 }}>{e.childName} <span style={{ fontWeight: 400, color: "var(--yd-text-muted)" }}>· {e.parentName}</span></div>
                <div style={{ fontSize: 12, color: "var(--yd-text-muted)" }}>Enquired {fmtDate(e.createdAt)}{e.classSought ? ` · ${e.classSought}` : ""}</div>
              </div>
              <Badge variant={STAGE_STYLE[e.stage]?.badge}>{STAGE_LABEL[e.stage] || e.stage}</Badge>
              <Button size="sm" variant="primary" loading={busy === e.id} disabled={!!busy && busy !== e.id} onClick={() => attach(e)}>Add visit</Button>
            </div>
          ))}
        </div>
      )}
      {matches && canCreate && (
        <div>
          <div style={{ fontSize: 13, fontWeight: 600, marginBottom: 6 }}>
            {matches.length ? "Or start a new enquiry" : "No enquiry has this phone number yet. Start one:"}
          </div>
          <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
            <div style={{ flex: 1 }}>
              <Input label="Child's name" value={childName} maxLength={80} onChange={e => setChildName(e.target.value)} />
            </div>
            <Button size="sm" variant={matches.length ? "outline" : "primary"} loading={busy === "new"} disabled={!childName.trim() || (!!busy && busy !== "new")} onClick={startNew}>
              Start enquiry
            </Button>
          </div>
        </div>
      )}
      {matches && !matches.length && !canCreate && (
        <p style={{ fontSize: 13, color: "var(--yd-text-muted)" }}>No enquiry has this phone number.</p>
      )}
    </Modal>
  );
}
