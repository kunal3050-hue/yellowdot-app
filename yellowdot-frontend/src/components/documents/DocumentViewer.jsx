/** DocumentViewer — a photo of a document, on screen. See hooks/useDocumentOpener. */
import { Download } from "lucide-react";
import { Button, Modal } from "../ui";
import { saveBlob } from "../../services/studentDocumentService";

export default function DocumentViewer({ doc, blob, url, onClose }) {
  return (
    <Modal isOpen onClose={onClose} title={doc.type} size="wide" footer={
      <Button variant="primary" leftIcon={<Download size={14} strokeWidth={2} />} onClick={() => saveBlob(blob, doc.fileName)}>Download</Button>
    }>
      <img src={url} alt={doc.type} style={{ display: "block", maxWidth: "100%", maxHeight: "65vh", margin: "0 auto", objectFit: "contain" }} />
    </Modal>
  );
}
