/**
 * RemarksDialog.jsx — what came of a visit, written once by the person the
 * visitor came to see (or a leader for them). Saving closes the visit.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button, Modal, useToast } from "../../components/ui";
import visitorService, { visitorError } from "../../services/visitorService";
import { typeName } from "../../staffMobile/visitorWords";

const MAX = 500;   // visitorService.js on the server

export default function RemarksDialog({ visit, onSaved, onClose }) {
  const { t } = useTranslation("staff");
  const { show: toast } = useToast();
  const [text, setText] = useState("");
  const [saving, setSaving] = useState(false);

  async function save() {
    setSaving(true);
    try {
      const saved = await visitorService.addRemarks(visit.id, text.trim());
      toast(t("visitorRemarks.saved", { name: saved.name }), "success");
      onSaved(saved);
    } catch (e) {
      toast(visitorError(e, t("visitorRemarks.saveFailed")), "error");
      setSaving(false);
    }
  }

  return (
    <Modal
      isOpen onClose={() => !saving && onClose()} title={t("visitorRemarks.title", { name: visit.name })}
      footer={
        <div style={{ display: "flex", justifyContent: "flex-end", gap: 8, width: "100%" }}>
          <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>{t("visitorRemarks.later")}</Button>
          <Button variant="primary" size="sm" loading={saving} disabled={!text.trim()} onClick={save}>{t("visitorRemarks.save")}</Button>
        </div>
      }
    >
      <p style={{ margin: "0 0 12px", fontSize: 13, color: "var(--yd-charcoal)" }}>
        {typeName(t, visit.visitorType)} · {visit.purpose}
      </p>
      <label htmlFor="visit-remarks" className="yd-label">{t("visitorRemarks.label")}</label>
      <textarea
        id="visit-remarks" className="yd-input" rows={4} maxLength={MAX} autoFocus
        style={{ resize: "vertical", height: "auto", width: "100%" }}
        placeholder={t("visitorRemarks.placeholder")} value={text} onChange={e => setText(e.target.value)}
      />
      <p style={{ margin: "8px 0 0", fontSize: 12, color: "var(--yd-text-muted)" }}>{t("visitorRemarks.once")}</p>
    </Modal>
  );
}
