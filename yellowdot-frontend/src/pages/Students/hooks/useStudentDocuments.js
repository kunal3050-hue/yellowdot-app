/**
 * useStudentDocuments — one child's documents, from /api/students/:id/documents.
 * `can` is what the server lets this person do: { view, upload, remove }.
 */
import { useCallback, useEffect, useState } from "react";
import { staffDocuments, reason } from "../../../services/studentDocumentService";

export default function useStudentDocuments(studentId, toast) {
  const [data,   setData  ] = useState(null);
  const [error,  setError ] = useState("");
  const [busy,   setBusy  ] = useState("");   // "upload", or the id being changed

  const load = useCallback(() => staffDocuments.list(studentId)
    .then(d => { setData(d); setError(""); })
    .catch(e => setError(reason(e, "Could not load the documents. Check your connection."))), [studentId]);

  useEffect(() => { load(); }, [load]);

  async function run(key, action, done, failed) {
    setBusy(key);
    try { await action(); toast?.success(done); await load(); return true; }
    catch (e) { toast?.error(reason(e, failed)); return false; }
    finally { setBusy(""); }
  }

  return {
    data, error, busy, reload: load,
    upload: (file, type) => run("upload", () => staffDocuments.upload(studentId, file, type), `${type} saved.`, "The document was not saved. Please try again."),
    share:  (doc, on) => run(doc.id, () => staffDocuments.setShared(studentId, doc.id, on), on ? "Parents can now see this." : "Hidden from parents.", "That did not change. Please try again."),
    remove: doc => run(doc.id, () => staffDocuments.remove(studentId, doc.id), `${doc.type} removed.`, "The document was not removed. Please try again."),
  };
}
