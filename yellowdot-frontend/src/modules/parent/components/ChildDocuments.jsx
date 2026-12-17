/**
 * ChildDocuments.jsx — papers the school shared, and sending new ones.
 * Data: /api/parent/child/:studentId/documents (ownership enforced server-side)
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronRight, FileText, Image as ImageIcon, Upload } from "lucide-react";
import useDocumentOpener from "../../../hooks/useDocumentOpener";
import { ACCEPT, fileSize, onDate, parentDocuments, reason } from "../../../services/studentDocumentService";
import { colors, spacing, radius, typography } from "../theme";

export default function ChildDocuments({ studentId }) {
  const [data, setData] = useState(null);
  const [type, setType] = useState("");
  const [sending, setSending] = useState(false);
  const [note, setNote] = useState(null);          // { text, bad }
  const fileRef = useRef(null);
  const { open, openingId, viewer } = useDocumentOpener(parentDocuments, studentId, text => setNote({ text, bad: true }));

  const load = useCallback(() => parentDocuments.list(studentId)
    .then(setData)
    .catch(e => setNote({ text: reason(e, "Could not load the documents. Check your connection."), bad: true })), [studentId]);
  useEffect(() => { load(); }, [load]);

  async function send(file) {
    if (!file) return;
    setSending(true); setNote(null);
    try {
      await parentDocuments.upload(studentId, file, type);
      setNote({ text: `${type} sent to the school.` });
      setType("");
      await load();
    } catch (e) {
      setNote({ text: reason(e, "The document was not sent. Please try again."), bad: true });
    } finally { setSending(false); }
  }

  const message = note && (
    <p role="status" style={{ ...typography.caption, margin: 0, color: note.bad ? colors.dangerStrong : colors.successStrong }}>{note.text}</p>
  );
  if (!data) {
    return message || <p style={{ ...typography.body, color: colors.text.muted, margin: 0 }}>Loading…</p>;
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: spacing.md }}>
      {data.missing.length > 0 && (
        <p style={{ ...typography.body, color: colors.text.secondary, margin: 0 }}>
          The school still needs: <strong>{data.missing.join(", ")}</strong>
        </p>
      )}

      {data.documents.map(doc => {
        const Icon = doc.contentType.startsWith("image/") ? ImageIcon : FileText;
        return (
          <button key={doc.id} type="button" onClick={() => open(doc)} disabled={openingId === doc.id} style={{
            display: "flex", alignItems: "center", gap: spacing.md, width: "100%", minHeight: 52, textAlign: "left",
            padding: spacing.md, borderRadius: radius.md, cursor: "pointer",
            border: `1px solid ${colors.surface.border}`, background: colors.surface.card,
            opacity: openingId === doc.id ? 0.6 : 1,
          }}>
            <Icon size={20} strokeWidth={1.8} color={colors.text.muted} style={{ flexShrink: 0 }} aria-hidden="true" />
            <span style={{ flex: 1, minWidth: 0 }}>
              <span style={{ ...typography.body, display: "block", color: colors.text.primary, fontWeight: typography.weight.semibold }}>{doc.type}</span>
              <span style={{ ...typography.caption, display: "block", color: colors.text.muted }}>
                {doc.fromParent ? "Sent" : "From the school"}, {onDate(doc.createdAt)} · {fileSize(doc.size)}
              </span>
            </span>
            <ChevronRight size={18} color={colors.text.muted} aria-hidden="true" />
          </button>
        );
      })}

      <div style={{ display: "flex", gap: spacing.sm, flexWrap: "wrap" }}>
        <select aria-label="Kind of document" value={type} onChange={e => setType(e.target.value)} style={{
          ...typography.body, flex: "1 1 170px", minHeight: 46, fontSize: 16, padding: `0 ${spacing.md}px`,
          borderRadius: radius.md, border: `1px solid ${colors.surface.border}`, background: colors.surface.card, color: colors.text.primary,
        }}>
          <option value="">Send a document…</option>
          {data.types.map(t => <option key={t}>{t}</option>)}
        </select>
        {type && (
          <button type="button" disabled={sending} onClick={() => fileRef.current?.click()} style={{
            ...typography.button, flex: "1 1 130px", minHeight: 46, border: "none", borderRadius: radius.md, cursor: "pointer",
            display: "flex", alignItems: "center", justifyContent: "center", gap: spacing.sm,
            background: colors.brand.gradient, color: colors.text.onYellow, opacity: sending ? 0.6 : 1,
          }}>
            <Upload size={16} aria-hidden="true" /> {sending ? "Sending…" : "Choose file"}
          </button>
        )}
        <input ref={fileRef} type="file" accept={ACCEPT} aria-label="Document file" style={{ display: "none" }}
          onChange={e => { const f = e.target.files?.[0]; e.target.value = ""; send(f); }} />
      </div>
      {message}
      {viewer}
    </div>
  );
}
