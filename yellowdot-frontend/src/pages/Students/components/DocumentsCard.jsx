/**
 * DocumentsCard — the child's papers, stored on the server so everyone allowed
 * sees the same list. Shared by /students and /student-profile/:id.
 */
import { useRef, useState } from "react";
import { Download, Eye, FileText, Image as ImageIcon, Trash2, Upload } from "lucide-react";
import { Button, EmptyState, Modal, Select, Skeleton, Switch } from "../../../components/ui";
import useDocumentOpener from "../../../hooks/useDocumentOpener";
import { ACCEPT, fileSize, onDate, staffDocuments } from "../../../services/studentDocumentService";
import useStudentDocuments from "../hooks/useStudentDocuments";
import { forget, moveStranded, strandedDocuments } from "../browserDocuments";

const muted = { fontSize: 11.5, color: "var(--yd-text-muted)" };
const box   = { border: "1px solid var(--yd-border)", borderRadius: "var(--yd-radius-card)", background: "var(--yd-surface)" };

export default function DocumentsCard({ student, toast }) {
  const studentId = student.Student_ID;
  const { data, error, busy, reload, upload, share, remove } = useStudentDocuments(studentId, toast);
  const { open, openingId, viewer } = useDocumentOpener(staffDocuments, studentId, m => toast?.error(m));
  const [docType,  setDocType ] = useState("");
  const [dragOver, setDragOver] = useState(false);
  const [doomed,   setDoomed  ] = useState(null);
  const fileRef = useRef(null);

  if (error) {
    return (
      <div style={{ padding: 20 }}>
        <EmptyState size="sm" title="Documents unavailable" description={error} />
        <div style={{ textAlign: "center" }}><Button size="sm" onClick={reload}>Try again</Button></div>
      </div>
    );
  }
  if (!data) {
    return <div style={{ padding: 20, display: "grid", gap: 10 }}>{[0, 1, 2].map(i => <Skeleton key={i} height={56} />)}</div>;
  }

  const { documents, missing, types, can } = data;
  const type = docType || missing[0] || types[0];

  async function add(file) {
    if (file && await upload(file, type)) setDocType("");
  }

  return (
    <div style={{ padding: 20, display: "flex", flexDirection: "column", gap: 14 }}>
      <h3 style={{ fontSize: 13, fontWeight: 800, color: "var(--yd-charcoal)" }}>Documents</h3>

      {can.upload && <StrandedNotice toast={toast} onMoved={reload} />}

      {missing.length > 0 && (
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
          <span style={{ fontSize: 12, fontWeight: 700, color: "var(--yd-text-soft)" }}>Missing:</span>
          {missing.map(t => can.upload
            ? <Button key={t} size="xs" variant={t === type ? "ghost" : "outline"} aria-pressed={t === type} onClick={() => setDocType(t)}>{t}</Button>
            : <span key={t} style={{ fontSize: 12 }}>{t}</span>)}
        </div>
      )}

      {can.upload && (
        <div
          onDragOver={e => { e.preventDefault(); setDragOver(true); }}
          onDragLeave={() => setDragOver(false)}
          onDrop={e => { e.preventDefault(); setDragOver(false); add(e.dataTransfer.files?.[0]); }}
          style={{
            border: `2px dashed ${dragOver ? "var(--yd-yellow)" : "var(--yd-border)"}`,
            borderRadius: "var(--yd-radius-card)", padding: 16, textAlign: "center",
            background: dragOver ? "var(--yd-yellow-pale)" : "var(--yd-soft)",
          }}
        >
          <div style={{ display: "flex", gap: 8, justifyContent: "center", alignItems: "center", flexWrap: "wrap" }}>
            <div style={{ minWidth: 190 }}>
              <Select aria-label="Kind of document" value={type} onChange={e => setDocType(e.target.value)} options={types} />
            </div>
            <Button size="sm" variant="primary" leftIcon={<Upload size={13} strokeWidth={2} />} loading={busy === "upload"} onClick={() => fileRef.current?.click()}>
              Choose file
            </Button>
            <input ref={fileRef} type="file" accept={ACCEPT} aria-label="Document file" style={{ display: "none" }}
              onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; add(f); }} />
          </div>
          <p style={{ ...muted, marginTop: 8 }}>Photo, PDF or Word file, up to 10 MB. You can also drop a file here.</p>
        </div>
      )}

      {documents.length === 0 ? (
        <EmptyState size="sm" title="No documents yet" description="Papers added here can be opened by staff on any device." />
      ) : (
        <ul style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gap: 8 }}>
          {documents.map(doc => {
            const isImage = doc.contentType.startsWith("image/");
            const Icon = isImage ? ImageIcon : FileText;
            return (
              <li key={doc.id} style={{ ...box, padding: "10px 12px", display: "flex", alignItems: "center", gap: "8px 12px", flexWrap: "wrap" }}>
                <Icon size={20} strokeWidth={1.6} color="var(--yd-text-muted)" style={{ flexShrink: 0 }} />
                <div style={{ flex: "1 1 180px", minWidth: 0 }}>
                  <p style={{ fontSize: 13, fontWeight: 700, color: "var(--yd-charcoal)" }}>{doc.type}</p>
                  <p style={{ ...muted, overflowWrap: "anywhere" }}>{doc.fileName} · {fileSize(doc.size)}</p>
                  <p style={muted}>{doc.fromParent ? "Sent by parent" : "Added by"} {doc.uploadedByName || "staff"}, {onDate(doc.createdAt)}</p>
                </div>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  {can.upload ? (
                    <span style={{ display: "flex", alignItems: "center", gap: 6, ...muted }}>
                      Parents can see
                      <Switch label={`Parents can see ${doc.type}`} checked={doc.sharedWithParents} disabled={busy === doc.id} onChange={on => share(doc, on)} />
                    </span>
                  ) : doc.sharedWithParents && <span style={muted}>Parents can see</span>}
                  <Button size="xs" loading={openingId === doc.id} leftIcon={isImage ? <Eye size={12} strokeWidth={2} /> : <Download size={12} strokeWidth={2} />} onClick={() => open(doc)}>
                    {isImage ? "View" : "Download"}
                  </Button>
                  {can.remove && (
                    <Button size="xs" variant="ghost" aria-label={`Remove ${doc.type}`} leftIcon={<Trash2 size={12} strokeWidth={2} />} onClick={() => setDoomed(doc)}>Remove</Button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {viewer}
      {doomed && (
        <Modal isOpen onClose={() => setDoomed(null)} title={`Remove ${doomed.type}?`} footer={
          <>
            <Button variant="outline" onClick={() => setDoomed(null)}>Cancel</Button>
            <Button variant="danger" loading={busy === doomed.id} onClick={async () => { if (await remove(doomed)) setDoomed(null); }}>Remove</Button>
          </>
        }>
          <p style={{ fontSize: 13, overflowWrap: "anywhere" }}>{doomed.fileName}</p>
          <p style={{ ...muted, marginTop: 6 }}>It will be removed for everyone, including parents.</p>
        </Modal>
      )}
    </div>
  );
}

/** Papers the old version kept only in this browser, for any child. */
function StrandedNotice({ toast, onMoved }) {
  const [items,  setItems ] = useState(strandedDocuments);
  const [moving, setMoving] = useState(false);
  if (!items.length) return null;

  const photos = items.filter(i => i.doc.dataUrl);
  const lost   = items.filter(i => !i.doc.dataUrl);

  async function move() {
    setMoving(true);
    const { moved, failed } = await moveStranded(photos);
    setItems(strandedDocuments());
    setMoving(false);
    if (moved) { toast?.success(`${moved} moved.`); onMoved(); }
    if (failed) toast?.error(`${failed} could not be moved and are still in this browser.`);
  }

  return (
    <div style={{ ...box, background: "var(--yd-yellow-pale)", padding: 14, display: "grid", gap: 10 }}>
      <p style={{ fontSize: 13, fontWeight: 800, color: "var(--yd-charcoal)" }}>Older documents found in this browser</p>
      {photos.length > 0 && (
        <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          <p style={{ fontSize: 12, flex: "1 1 240px" }}>
            {photos.length} {photos.length === 1 ? "photo is" : "photos are"} saved only on this device. Move {photos.length === 1 ? "it" : "them"} so other staff can see {photos.length === 1 ? "it" : "them"}. These are small copies, so check they are readable.
          </p>
          <Button size="sm" variant="primary" loading={moving} onClick={move}>Move {photos.length}</Button>
        </div>
      )}
      {lost.length > 0 && (
        <div>
          <p style={{ fontSize: 12 }}>For these, only the name was saved. Please add the file again:</p>
          <ul style={{ margin: "6px 0 0", padding: 0, listStyle: "none", display: "grid", gap: 4 }}>
            {lost.map(i => (
              <li key={`${i.studentId}-${i.doc.id}`} style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12 }}>
                <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }}>{i.studentId} · {i.doc.type} · {i.doc.name}</span>
                <Button size="xs" variant="ghost" onClick={() => { forget(i); setItems(strandedDocuments()); }}>Done</Button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}
