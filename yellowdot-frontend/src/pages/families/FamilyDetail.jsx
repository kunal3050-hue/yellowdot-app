/**
 * FamilyDetail.jsx — one family: shown beside the list on /families, and on
 * its own at /families/:familyId (old links keep working).
 * ─────────────────────────────────────────────────────────────────────
 * Children (eldest first, with the sibling discount each gets), fees across
 * all of them, parent details, and documents / notes / activity as tabs.
 *
 * Sibling-discount percentages are shown here but set in Fee Adjustments,
 * their one home. The order is by date of birth: billing gives the eldest
 * active child full fee and discounts the rest, whatever order they were
 * linked in.
 */
import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { Pencil, Trash2, UserPlus, X } from "lucide-react";
import { Avatar, Button, Badge, Modal, Tabs, useToast } from "../../components/ui";
import { useAuth } from "../../contexts/AuthContext";
import familyService, { familyError } from "../../services/familyService";
import { getStudents } from "../../services/studentService";
import { ErrorLine } from "../reportCenter/reportKit";
import { inr } from "../reportCenter/reportUtils";
import { Section, Detail } from "./familyKit";
import { familyName, surname, sectionCard, muted, onDate, dobLabel, ordinal } from "./familyFormat";
import FamilyFormModal from "./FamilyFormModal";
import LinkChildModal from "./LinkChildModal";
import FamilyDocuments from "./FamilyDocuments";
import FamilyFees from "./FamilyFees";

const isActiveChild = c => String(c.status || "Active").toLowerCase() === "active";

/**
 * @prop {string}   familyId
 * @prop {Function} onChanged  the family changed (list should reload)
 * @prop {Function} onDeleted  the family was deleted
 */
export default function FamilyDetail({ familyId, onChanged, onDeleted }) {
  const { can } = useAuth();
  const { show } = useToast();

  const [family, setFamily] = useState(null);
  const [children, setChildren] = useState([]);
  const [fees, setFees] = useState(null);           // null = not loaded or not allowed
  const [notes, setNotes] = useState([]);
  const [documents, setDocuments] = useState([]);
  const [timeline, setTimeline] = useState([]);
  const [tab, setTab] = useState("documents");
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

  // The list keys this component by familyId, so a new family starts fresh.
  useEffect(() => { load(); }, [load]);

  const changed = () => { load(); onChanged?.(); };

  if (error && !family) return <ErrorLine error={error} onRetry={load} />;
  if (!family) return <p style={muted}>Loading…</p>;

  // Eldest first, by the order billing uses; fees (when visible) carries the discount.
  const feeChild = new Map((fees?.children || []).map(c => [c.studentId, c]));
  const ordered = [...children].sort((a, b) => (Number(a.siblingOrder) || 99) - (Number(b.siblingOrder) || 99));
  const sib = fees?.siblingDiscount;
  const parents = [family.guardian1Name, family.guardian2Name].filter(Boolean).join(" & ");

  async function unlink(child) {
    try {
      await familyService.unlinkStudent(familyId, child.studentId);
      show(`${child.studentName} removed from the family.`, "success");
      setModal(null);
      changed();
    } catch (err) {
      show(familyError(err, "Could not remove the child."), "error");
    }
  }
  async function deleteFamily() {
    try {
      await familyService.remove(familyId);
      show("Family deleted. The children are no longer linked.", "success");
      setModal(null);
      onDeleted?.();
    } catch (err) {
      show(familyError(err, "Could not delete the family."), "error");
    }
  }

  return (
    <div className="fam-detail">
      <style>{`.fam-detail{container-type:inline-size}
        .fam-cards{display:flex;flex-direction:column}
        .fam-col{display:contents}
        .fam-o1{order:1}.fam-o2{order:2}.fam-o3{order:3}.fam-o4{order:4}
        @container (min-width: 700px){
          .fam-cards{display:grid;grid-template-columns:minmax(0,1.35fr) minmax(240px,1fr);gap:0 16px;align-items:start}
          .fam-col{display:block}
        }`}</style>

      <div style={{ display: "flex", alignItems: "flex-start", gap: 14, marginBottom: 18 }}>
        <Avatar name={surname(family)} size={52} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <h2 style={{ margin: 0, fontSize: 20, fontWeight: 700, color: "var(--yd-charcoal)" }}>{surname(family)} family</h2>
            <span style={{ fontFamily: "monospace", fontSize: 12, color: "var(--yd-text-muted)", background: "var(--yd-bg-sunken)", borderRadius: 6, padding: "2px 7px" }}>{family.familyCode}</span>
            {family.active === false && <Badge>Inactive</Badge>}
          </div>
          <div style={{ ...muted, fontSize: 13.5, marginTop: 2 }}>{[parents || familyName(family), family.primaryContact].filter(Boolean).join(" · ")}</div>
        </div>
        <Button size="sm" leftIcon={<Pencil size={14} />} onClick={() => setModal("edit")}>Edit</Button>
        <Button size="sm" variant="ghost" icon aria-label="Delete family" title="Delete family" onClick={() => setModal("delete")}><Trash2 size={16} /></Button>
      </div>

      {/* Two columns when the panel is wide; in one column Fees follows Children. */}
      <div className="fam-cards">
        <div className="fam-col">
          <div className="fam-o1"><Section
            title={children.length > 1 ? "Children · eldest first" : "Children"}
            action={<Button size="sm" leftIcon={<UserPlus size={14} />} onClick={() => setModal("link")}>Add child</Button>}
          >
            {ordered.length === 0 ? (
              <p style={{ ...muted, margin: 0 }}>No children linked yet. Add brothers and sisters so they get the sibling discount.</p>
            ) : ordered.map((c, i) => {
              const fc = feeChild.get(c.studentId);
              return (
                <div key={c.studentId} style={{ display: "flex", alignItems: "center", gap: 12, padding: "10px 0", borderTop: i ? "1px solid var(--yd-border)" : 0 }}>
                  {children.length > 1 && (
                    <span title={c.siblingOrder ? `${ordinal(c.siblingOrder)} child` : ""} style={{ width: 26, height: 26, borderRadius: 8, background: "var(--yd-bg-sunken)", display: "grid", placeItems: "center", fontWeight: 700, fontSize: 12.5, color: "var(--yd-text-muted)", flexShrink: 0 }}>
                      {c.siblingOrder || "–"}
                    </span>
                  )}
                  <Avatar name={c.studentName || ""} photoUrl={c.photoUrl || c.photo} size={34} />
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <Link to={`/student-profile/${c.studentId}`} style={{ fontWeight: 600, color: "var(--yd-charcoal)" }}>{c.studentName || c.studentId}</Link>
                    <div style={muted}>{[c.class, c.dob ? `born ${dobLabel(c.dob)}` : "no date of birth"].filter(Boolean).join(" · ")}</div>
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 4 }}>
                    {!isActiveChild(c) && <Badge>Left</Badge>}
                    {fc && sib?.enabled && isActiveChild(c) && children.length > 1 && (fc.discountPercent > 0
                      ? <Badge variant="success">{fc.discountPercent}% sibling discount</Badge>
                      : <Badge>Full fee</Badge>)}
                    {fc?.outstanding > 0 && <Badge variant="warn">{inr(fc.outstanding)} due</Badge>}
                  </div>
                  <Button size="sm" variant="ghost" icon aria-label={`Remove ${c.studentName} from family`} title="Remove from family" onClick={() => setModal({ unlink: c })}><X size={15} /></Button>
                </div>
              );
            })}
            {sib && children.length > 1 && can("fee-adjustments") && (
              <p style={{ ...muted, fontSize: 12.5, margin: "8px 0 0" }}>
                {sib.enabled
                  ? <>Percentages are set in <Link to="/fee-adjustments?tab=discounts">Discounts &amp; GST</Link>.</>
                  : <>Sibling discount is off for this school. Turn it on in <Link to="/fee-adjustments?tab=discounts">Discounts &amp; GST</Link>.</>}
              </p>
            )}
          </Section></div>

          <section className="fam-o3" style={{ ...sectionCard, paddingTop: 8 }}>
            <div>
              <Tabs
                tabs={[
                  { id: "documents", label: "Documents", count: documents.length },
                  { id: "notes", label: "Notes", count: notes.length },
                  { id: "activity", label: "Activity" },
                ]}
                activeTab={tab}
                onChange={setTab}
              />
            </div>
            <div style={{ marginTop: 12 }}>
              {tab === "documents" && <FamilyDocuments bare familyId={familyId} documents={documents} onChange={loadSections} toast={show} />}
              {tab === "notes" && <Notes familyId={familyId} notes={notes} onChange={loadSections} toast={show} />}
              {tab === "activity" && <Activity timeline={timeline} />}
            </div>
          </section>
        </div>

        <div className="fam-col">
          {fees && <div className="fam-o2"><FamilyFees fees={fees} /></div>}
          <div className="fam-o4"><Section title="Parents">
            <div style={{ display: "grid", gap: 10 }}>
              <Detail label="Parent / guardian 1" value={family.guardian1Name} />
              <Detail label="Parent / guardian 2" value={family.guardian2Name} />
              <Detail label="Phone" value={family.primaryContact} />
              {family.alternateContact && <Detail label="Second phone" value={family.alternateContact} />}
              <Detail label="Email" value={family.email} />
              <Detail label="Address" value={family.address} />
            </div>
          </Section></div>
        </div>
      </div>

      {modal === "edit" && (
        <FamilyFormModal initial={family} onClose={() => setModal(null)} onSaved={() => { setModal(null); show("Family saved.", "success"); changed(); }} />
      )}
      {modal === "link" && (
        <LinkChildModal family={family} onClose={() => setModal(null)} onLinked={name => { show(`${name} linked.`, "success"); setModal(null); changed(); }} />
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
    </div>
  );
}

function Activity({ timeline }) {
  if (timeline.length === 0) return <p style={{ ...muted, margin: 0 }}>Nothing yet.</p>;
  return (
    <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 10 }}>
      {timeline.map(ev => (
        <li key={ev.eventId} style={{ borderLeft: "2px solid var(--yd-yellow)", paddingLeft: 10 }}>
          <div style={{ fontSize: 13.5, color: "var(--yd-charcoal)" }}>{ev.description}</div>
          <div style={{ ...muted, fontSize: 12 }}>{onDate(ev.createdAt)}</div>
        </li>
      ))}
    </ol>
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
    <div>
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
      {notes.length === 0 ? <p style={{ ...muted, margin: 0 }}>No notes yet.</p> : (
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
    </div>
  );
}
