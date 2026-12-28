/** EnquiryForm.jsx — add or edit a person who wants a franchise. `enquiry` is null for a new one. */
import { useState } from "react";
import { Button, Input, Modal, Select } from "../../components/ui";
import { enquiries as api } from "../../services/franchiseService";
import { reportError } from "../../services/reportCenterService";
import { schoolToday } from "../../utils/schoolDate";
import { ErrorLine } from "../reportCenter/reportKit";
import { SOURCES } from "./enquiryUtils";

export default function EnquiryForm({ enquiry: e0, onClose, onSaved }) {
  const [v, setV] = useState(() => ({
    name: e0?.name || "", phone: e0?.phone || "", email: e0?.email || "", city: e0?.city || "",
    source: e0?.source || "phone", receivedOn: e0?.receivedOn || schoolToday(), details: e0?.details || "",
  }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [duplicate, setDuplicate] = useState(false);
  const set = k => e => { setV(x => ({ ...x, [k]: e.target.value })); setDuplicate(false); };

  async function save(e) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try { onSaved(e0 ? await api.save(e0.enquiryId, v) : await api.add({ ...v, allowDuplicate: duplicate })); }
    catch (err) {
      setDuplicate(err?.response?.data?.code === "DUPLICATE");
      setError(await reportError(err, "Could not save. Please try again."));
      setBusy(false);
    }
  }
  return (
    <Modal isOpen onClose={() => !busy && onClose()} title={e0 ? "Edit details" : "Add an enquiry"} size="wide" closeOnBackdrop={false}
      footer={<>
        <Button size="sm" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button size="sm" variant="primary" type="submit" form="enquiry-form" loading={busy}>{duplicate ? "Add anyway" : "Save"}</Button>
      </>}>
      <form id="enquiry-form" onSubmit={save}>
        <ErrorLine error={error} />
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginBottom: 14 }}>
          <Input label="Name" value={v.name} onChange={set("name")} required maxLength={100} />
          <Input label="City or area they want" value={v.city} onChange={set("city")} maxLength={120} placeholder="e.g. Kharghar" />
          <Input label="Phone" type="tel" value={v.phone} onChange={set("phone")} maxLength={20} />
          <Input label="Email" type="email" value={v.email} onChange={set("email")} maxLength={120} />
          <Select label="How they found you" value={v.source} onChange={set("source")} options={SOURCES} />
          <Input label="Got in touch on" type="date" value={v.receivedOn} max={schoolToday()} onChange={set("receivedOn")} required />
        </div>
        <label className="yd-label" htmlFor="enquiry-details">About them (budget, space, experience)</label>
        <textarea id="enquiry-details" className="yd-input" rows={4} maxLength={2000} value={v.details} onChange={set("details")} style={{ width: "100%", height: "auto" }} />
      </form>
    </Modal>
  );
}
