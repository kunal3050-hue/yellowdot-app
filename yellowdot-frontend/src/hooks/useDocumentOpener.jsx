/**
 * useDocumentOpener — open one private document. Render `viewer` somewhere.
 * A photo is shown on screen; a PDF or Word file is saved to the device, which
 * works the same in a browser and in the installed app.
 */
import { useState } from "react";
import DocumentViewer from "../components/documents/DocumentViewer";
import { saveBlob } from "../services/studentDocumentService";

export default function useDocumentOpener(service, studentId, onError) {
  const [openingId, setOpeningId] = useState(null);
  const [shown, setShown] = useState(null);

  async function open(doc) {
    setOpeningId(doc.id);
    try {
      const blob = await service.file(studentId, doc.id);
      if (doc.contentType.startsWith("image/")) setShown({ doc, blob, url: URL.createObjectURL(blob) });
      else saveBlob(blob, doc.fileName);
    } catch (e) {
      // The reply to a file request is a file, so its message can't be read here.
      onError(e?.response?.status === 404 ? "This document is no longer available." : "Could not open the document. Please try again.");
    } finally { setOpeningId(null); }
  }

  function close() {
    URL.revokeObjectURL(shown.url);
    setShown(null);
  }

  const viewer = shown && <DocumentViewer {...shown} onClose={close} />;
  return { open, openingId, viewer };
}
