/**
 * FamilyDocuments.jsx — the family's papers (address proof, agreements …).
 * Files are uploaded to private storage and opened through the API; older
 * entries that were a pasted link still open as that link.
 */
import { useRef, useState } from "react";
import { FileText, Download, Trash2, Upload, ExternalLink } from "lucide-react";
import { Button, Select } from "../../components/ui";
import familyService, { DOC_TYPES, DOC_ACCEPT, familyError } from "../../services/familyService";
import { saveBlob, fileSize } from "../../services/studentDocumentService";
import { Section } from "./familyKit";
import { muted, onDate } from "./familyFormat";

const isWebLink = url => /^https?:\/\//i.test(url || "");

export default function FamilyDocuments({ familyId, documents, onChange, toast, bare = false }) {
  const input = useRef(null);
  const [type, setType] = useState("Address Proof");
  const [busy, setBusy] = useState("");

  async function upload(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setBusy("upload");
    try {
      await familyService.uploadDocument(familyId, file, type);
      toast(`${type} saved.`, "success");
      onChange();
    } catch (err) {
      toast(familyError(err, "Could not save the document."), "error");
    } finally {
      setBusy("");
    }
  }
  async function open(d) {
    setBusy(d.docId);
    try {
      saveBlob(await familyService.documentFile(familyId, d.docId), d.name);
    } catch (err) {
      toast(familyError(err, "Could not open the document."), "error");
    } finally {
      setBusy("");
    }
  }
  async function remove(d) {
    if (!window.confirm(`Delete "${d.name}"? This cannot be undone.`)) return;
    setBusy(d.docId);
    try {
      await familyService.deleteDocument(familyId, d.docId);
      onChange();
    } catch (err) {
      toast(familyError(err, "Could not delete the document."), "error");
    } finally {
      setBusy("");
    }
  }

  const controls = (
    <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
      <Select aria-label="Document type" value={type} onChange={e => setType(e.target.value)} options={DOC_TYPES} />
      <Button size="sm" leftIcon={<Upload size={14} />} loading={busy === "upload"} onClick={() => input.current?.click()}>Upload</Button>
      <input ref={input} type="file" accept={DOC_ACCEPT} hidden onChange={upload} />
    </div>
  );
  const list = (
    <>
      {documents.length === 0 ? (
        <p style={muted}>No documents yet. PDF, Word or a photo, up to 10 MB.</p>
      ) : (
        <div style={{ display: "grid", gap: 6 }}>
          {documents.map(d => (
            <div key={d.docId} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 10px", border: "1px solid var(--yd-border)", borderRadius: 10 }}>
              <FileText size={18} aria-hidden style={{ color: "var(--yd-text-muted)", flexShrink: 0 }} />
              <div style={{ flex: 1, minWidth: 0 }}>
                <div style={{ fontWeight: 600, color: "var(--yd-charcoal)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{d.name}</div>
                <div style={muted}>{[d.type, d.size ? fileSize(d.size) : "", d.uploadedByName, onDate(d.createdAt)].filter(Boolean).join(" · ")}</div>
              </div>
              {d.hasFile ? (
                <Button size="sm" variant="ghost" icon aria-label={`Download ${d.name}`} loading={busy === d.docId} onClick={() => open(d)}><Download size={16} /></Button>
              ) : isWebLink(d.url) ? (
                <Button size="sm" variant="ghost" icon as="a" href={d.url} target="_blank" rel="noopener noreferrer" aria-label={`Open ${d.name}`}><ExternalLink size={16} /></Button>
              ) : null}
              <Button size="sm" variant="ghost" icon aria-label={`Delete ${d.name}`} disabled={Boolean(busy)} onClick={() => remove(d)}><Trash2 size={16} /></Button>
            </div>
          ))}
        </div>
      )}
    </>
  );

  if (bare) return <div style={{ display: "grid", gap: 12 }}>{list}{controls}</div>;
  return <Section title={`Documents (${documents.length})`} action={controls}>{list}</Section>;
}
