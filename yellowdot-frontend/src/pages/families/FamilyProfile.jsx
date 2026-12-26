/**
 * FamilyProfile.jsx — one family (desktop only)
 * ─────────────────────────────────────────────────────────────────────
 * Children (eldest first, with the sibling discount each gets), fees across
 * all of them, documents, notes, parent details and an activity timeline.
 *
 * Sibling-discount percentages are shown here but set in Fee Adjustments,
 * their one home. The order is by date of birth: billing gives the eldest
 * active child full fee and discounts the rest, whatever order they were
 * linked in.
 *
 * URL: /families/:familyId
 */
import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { Pencil, Trash2, UserPlus, X } from "lucide-react";
import { PageShell, PageHeader, Button, Badge, Modal, useToast } from "../../components/ui";
import { useIsMobile } from "../../hooks/useIsMobile";
import { useAuth } from "../../contexts/AuthContext";
import familyService, { familyError } from "../../services/familyService";
import { getStudents } from "../../services/studentService";
import { ErrorLine } from "../reportCenter/reportKit";
import { inr } from "../reportCenter/reportUtils";
import { Section, Detail, UseAComputer } from "./familyKit";
import { familyName, muted, onDate, dobLabel } from "./familyFormat";
import FamilyFormModal from "./FamilyFormModal";
import LinkChildModal from "./LinkChildModal";
import FamilyDocuments from "./FamilyDocuments";
import FamilyFees from "./FamilyFees";

export default function FamilyProfile() {
  const isPhone = useIsMobile();
  if (isPhone) return <UseAComputer />;
  return <FamilyProfileDesktop />;
}

const ordinal = n => `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;

function FamilyProfileDesktop() {
  const { familyId } = useParams();
  const { can } = useAuth();
  const navigate = useNavigate();
  const { show } = useToast();

  const [family, setFamily] = useState(null);
  const [children, setChildren] = useState([]);
  const [fees, setFees] = useState(null);           // null = not loaded or not allowed
  const [notes, setNotes] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [timeline, setTimeline] = useState([]);
  const [error, setError] = useState("");
  const [modal, setModal] = useState(null);         // "edit" | "link" | "delete" | { unlink }

  const loadSections = useCallback(async () => {
    const [n, d, t, f] = await Promise.allSettled([
      familyService.getNotes(familyId),
      familyService.getDocuments(familyId),
      familyService.getTimeline(familyId),
      familyService.fees(familyId),
    ]);
    if (n.status === "fulfilled") setNotes(n.value.notes || []);
    if (d.status === "fulfilled") setDocuments(d.value.documents || []);
    if (t.status === "fulfilled") setTimeline(t.value.events || []);
    setFees(f.status === "fulfilled" ? f.value : null);
  }, [familyId]);

  const load = useCallback(async () => {
    try {
      const { family: fam } = await familyService.getOne(familyId);
      setFamily(fam);
      setError("");
      if (fam.studentIds.length) {
        const all = await getStudents();
        const byId = new Map(all.map(s => [s.studentId || s.Student_ID, s]));
        setChildren(fam.studentIds.map(id => byId.get(id)).filter(Boolean));
      } else {
        setChildren([]);
      }
    } catch (err) {
      setError(err?.response?.status === 404 ? "This family does not exist, or belongs to another school." : familyError(err, "Could not load the family."));
    }
    loadSections();
  }, [familyId, loadSections]);
  useEffect(() => { load(); }, [load]);

  if (error && !family) {
    return (
      <PageShell header={<PageHeader title="Family" onBack={() => navigate("/families")} backLabel="Families" />}>
        <ErrorLine error={error} onRetry={load} />
      </PageShell>
    );
  }
  if (!family) return <PageShell header={<PageHeader title="Family" />}><p style={muted}>Loading…</p></PageShell>;

  // Eldest first, by the order billing uses; fees (when visible) carries the discount.
  const feeChild = new Map((fees?.children || []).map(c => [c.studentId, c]));
  const ordered = [...children].sort((a, b) => (Number(a.siblingOrder) || 99) - (Number(b.siblingOrder) || 99));
  const sib = fees?.siblingDiscount;

  async function unlink(child) {
    try {
      await familyService.unlinkStudent(familyId, child.studentId);
      show(`${child.studentName} removed from the family.`, "success");
      setModal(null);
      load();
    } catch (err) {
      show(familyError(err, "Could not remove the child."), "error");
    }
  }
  async function deleteFamily() {
    try {
      await familyService.remove(familyId);
      show("Family deleted. The children are no longer linked.", "success");
      navigate("/families");
    } catch (err) {
      show(familyError(err, "Could not delete the family."), "error");
    }
  }

  return (
    <PageShell
      header={(
        <PageHeader
          title={`${familyName(family)} family`}
          subtitle={[family.guardian1Name && family.guardian2Name ? `${family.guardian1Name} & ${family.guardian2Name}` : "", family.primaryContact].filter(Boolean).join(" · ")}
          tag={family.familyCode}
          onBack={() => navigate("/families")}
          backLabel="Families"
          actions={(
            <div style={{ display: "flex", gap: 8 }}>
              <Button leftIcon={<Pencil size={14} />} onClick={() => setModal("edit")}>Edit</Button>
              <Button variant="ghost" leftIcon={<Trash2 size={14} />} onClick={() => setModal("delete")}>Delete</Button>
            </div>
          )}
        />
      )}
    >
      {family.active === false && <p style={{ ...muted, marginTop: 0 }}><Badge>Inactive</Badge> This family is marked inactive.</p>}

      {/* Two columns on a wide screen; on a laptop the side column goes below. */}
      <style>{`.fam-grid{display:grid;grid-template-columns:minmax(0,2fr) minmax(280px,1fr);gap:16px;align-items:start}
        @media (max-width:1279px){.fam-grid{grid-template-columns:minmax(0,1fr)}}`}</style>
      <div className="fam-grid">
        <div>
          <Section
            title={`Children (${children.length})`}
            action={<Button size="sm" variant="primary" leftIcon={<UserPlus size={14} />} onClick={() => setModal("link")}>Link a child</Button>}
          >
            {ordered.length === 0 ? (
              <p style={muted}>No children linked yet. Link brothers and sisters so they get the sibling discount.</p>
            ) : (
              <div style={{ display: "grid", gap: 6 }}>
                {ordered.map(c => {
                  const fc = feeChild.get(c.studentId);
                  return (
                    <div key={c.studentId} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 12px", border: "1px solid var(--yd-border)", borderRadius: 10 }}>
                      <div style={{ flex: 1, minWidth: 0 }}>
                        <Link to={`/student-profile/${c.studentId}`} style={{ fontWeight: 600, color: "var(--yd-charcoal)" }}>{c.studentName || c.studentId}</Link>
                        <div style={muted}>
                          {[c.class, c.dob ? `born ${dobLabel(c.dob)}` : "no date of birth", c.siblingOrder ? `${ordinal(c.siblingOrder)} child` : ""].filter(Boolean).join(" · ")}
                        </div>
                        {(String(c.status || "Active").toLowerCase() !== "active" || fc?.discountPercent > 0 || fc?.outstanding > 0) && (
                          <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
                            {String(c.status || "Active").toLowerCase() !== "active" && <Badge>Left</Badge>}
                            {fc?.discountPercent > 0 && <Badge variant="success">{fc.discountPercent}% sibling discount</Badge>}
                            {fc?.outstanding > 0 && <Badge variant="warn">{inr(fc.outstanding)} due</Badge>}
                          </div>
                        )}
                      </div>
                      <Button size="sm" variant="ghost" icon aria-label={`Remove ${c.studentName} from family`} title="Remove from family" onClick={() => setModal({ unlink: c })}><X size={16} /></Button>
                    </div>
                  );
                })}
              </div>
            )}
            {sib && children.length > 1 && can("fee-adjustments") && (
              <p style={{ ...muted, margin: "10px 0 0" }}>
                {sib.enabled
                  ? <>Sibling discount is on. The eldest active child pays full fee; the percentages are set in <Link to="/fee-adjustments?tab=discounts">Discounts &amp; GST</Link>.</>
                  : <>Sibling discount is off for this school. Turn it on in <Link to="/fee-adjustments?tab=discounts">Discounts &amp; GST</Link>.</>}
              </p>
            )}
          </Section>

          {fees && <FamilyFees fees={fees} />}

          <FamilyDocuments familyId={familyId} documents={documents} onChange={loadSections} toast={show} />

          <Notes familyId={familyId} notes={notes} onChange={loadSections} toast={show} />
        </div>

        <div>
          <Section title="Parents">
            <div style={{ display: "grid", gap: 12 }}>
              <Detail label="Parent / guardian 1" value={family.guardian1Name} />
              <Detail label="Parent / guardian 2" value={family.guardian2Name} />
              <Detail label="Phone" value={family.primaryContact} />
              <Detail label="Second phone" value={family.alternateContact} />
              <Detail label="Email" value={family.email} />
              <Detail label="Address" value={family.address} />
            </div>
          </Section>

          <Section title="Activity">
            {timeline.length === 0 ? <p style={muted}>Nothing yet.</p> : (
              <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 10 }}>
                {timeline.map(ev => (
                  <li key={ev.eventId} style={{ borderLeft: "2px solid var(--yd-yellow)", paddingLeft: 10 }}>
                    <div style={{ fontSize: 13.5, color: "var(--yd-charcoal)" }}>{ev.description}</div>
                    <div style={{ ...muted, fontSize: 12 }}>{onDate(ev.createdAt)}</div>
                  </li>
                ))}
              </ol>
            )}
          </Section>
        </div>
      </div>

      {modal === "edit" && (
        <FamilyFormModal initial={family} onClose={() => setModal(null)} onSaved={() => { setModal(null); show("Family saved.", "success"); load(); }} />
      )}
      {modal === "link" && (
        <LinkChildModal family={family} onClose={() => setModal(null)} onLinked={name => { show(`${name} linked.`, "success"); setModal(null); load(); }} />
      )}
      {modal?.unlink && (
        <Modal
          isOpen
          onClose={() => setModal(null)}
          title="Remove from family?"
          footer={<><Button onClick={() => setModal(null)}>Cancel</Button><Button variant="danger" onClick={() => unlink(modal.unlink)}>Remove</Button></>}
        >
          <p style={{ margin: 0 }}>
            {modal.unlink.studentName} will no longer be linked to this family, and from the next bill will not count as a sibling.
            Their own records are not changed.
          </p>
        </Modal>
      )}
      {modal === "delete" && (
        <Modal
          isOpen
          onClose={() => setModal(null)}
          title="Delete this family?"
          footer={<><Button onClick={() => setModal(null)}>Cancel</Button><Button variant="danger" onClick={deleteFamily}>Delete family</Button></>}
        >
          <p style={{ margin: 0 }}>
            The {children.length} linked {children.length === 1 ? "child is" : "children are"} unlinked and its notes, documents and
            activity are deleted. This cannot be undone. Children's own records and bills are not changed.
          </p>
        </Modal>
      )}
    </PageShell>
  );
}

function Notes({ familyId, notes, onChange, toast }) {
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);

  async function add(e) {
    e.preventDefault();
    if (!text.trim()) return;
    setSaving(true);
    try {
      await familyService.addNote(familyId, text.trim());
      setText("");
      onChange();
    } catch (err) {
      toast(familyError(err, "Could not save the note."), "error");
    } finally {
      setSaving(false);
    }
  }
  async function remove(n) {
    if (!window.confirm("Delete this note?")) return;
    try {
      await familyService.deleteNote(familyId, n.noteId);
      onChange();
    } catch (err) {
      toast(familyError(err, "Could not delete the note."), "error");
    }
  }

  return (
    <Section title={`Notes (${notes.length})`}>
      <form onSubmit={add} style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        <textarea
          value={text}
          onChange={e => setText(e.target.value)}
          placeholder="Add a note for staff (not seen by parents)"
          rows={2}
          aria-label="New note"
          style={{ flex: 1, padding: "8px 10px", border: "1px solid var(--yd-border)", borderRadius: 8, fontSize: 14, resize: "vertical", background: "var(--yd-surface)", color: "var(--yd-charcoal)", fontFamily: "inherit" }}
        />
        <Button type="submit" variant="primary" loading={saving} disabled={!text.trim()}>Add</Button>
      </form>
      {notes.length === 0 ? <p style={muted}>No notes yet.</p> : (
        <div style={{ display: "grid", gap: 8 }}>
          {notes.map(n => (
            <div key={n.noteId} style={{ display: "flex", gap: 10, padding: "8px 10px", background: "var(--yd-bg-sunken)", borderRadius: 8 }}>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ whiteSpace: "pre-wrap", fontSize: 14, color: "var(--yd-charcoal)" }}>{n.content}</div>
                <div style={{ ...muted, fontSize: 12, marginTop: 2 }}>{n.authorName} · {onDate(n.createdAt)}</div>
              </div>
              <Button size="sm" variant="ghost" icon aria-label="Delete note" onClick={() => remove(n)}><Trash2 size={14} /></Button>
            </div>
          ))}
        </div>
      )}
    </Section>
  );
}
