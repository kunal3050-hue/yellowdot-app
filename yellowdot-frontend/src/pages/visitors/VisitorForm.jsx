/**
 * VisitorForm.jsx — add a visitor, or change one. Adding asks first whether
 * they are here now (signed in) or coming later (booked), so the desk has one
 * button for both; switching keeps what is already typed.
 * The few fields the desk needs come first; the rest wait behind one button,
 * open from the start when any of them is already filled in.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown } from "lucide-react";
import { Button, Input, Modal, Select } from "../../components/ui";
import { useIsMobile } from "../../hooks/useIsMobile";
import { schoolToday } from "../../utils/schoolDate";
import "./visitors.css";

/** Most common at the gate first. Keys match services/visitorService.js on the server. */
const TYPES = ["prospective_parent", "vendor", "delivery", "service", "inspector", "guest", "other"];
const BLANK = {
  name: "", phone: "", visitorType: "", company: "", purpose: "", hostUserId: "",
  partySize: 1, badgeNumber: "", vehicleNumber: "", notes: "", expectedDate: "", expectedTime: "",
};

/** `visit` is the one being edited, or null to add one. onSave(fields, "walk_in" | "book" | "edit"). */
export default function VisitorForm({ visit, hosts, today, saving, onSave, onClose }) {
  const { t } = useTranslation("staff");
  const isMobile = useIsMobile();
  const [fields, setFields] = useState(() => (visit ? { ...BLANK, ...visit } : { ...BLANK, expectedDate: schoolToday() }));
  const [later, setLater] = useState(false);
  const [more, setMore] = useState(!!visit && !!(visit.company || visit.badgeNumber || visit.vehicleNumber || visit.notes || visit.partySize > 1));
  const [tried, setTried] = useState(false);
  const set = (k, v) => setFields(f => ({ ...f, [k]: v }));

  const booking = visit ? visit.status === "expected" : later;
  const missing = {
    name: !fields.name.trim(),
    phone: !booking && !fields.phone.trim(),
    visitorType: !fields.visitorType,
    purpose: !fields.purpose.trim(),
    expectedDate: booking && !fields.expectedDate,
  };
  const error = k => (tried && missing[k] ? t("visitorForm.fillIn") : undefined);
  function save() {
    setTried(true);
    if (Object.values(missing).some(Boolean)) return;
    if (visit) onSave(fields, "edit");
    // Leave out what was typed for the other choice before switching.
    else if (later) onSave({ ...fields, badgeNumber: "" }, "book");
    else onSave({ ...fields, expectedDate: "", expectedTime: "" }, "walk_in");
  }

  const title = visit ? t("visitorForm.editTitle", { name: visit.name }) : t("visitors.add");
  const action = visit ? t("visitorForm.saveChanges") : later ? t("visitorForm.bookBtn") : t("visitorForm.signInBtn");

  return (
    <Modal
      isOpen onClose={() => !saving && onClose()} title={title} size="wide"
      footer={<>
        {!isMobile && <Button variant="outline" size="sm" onClick={onClose} disabled={saving}>{t("visitorForm.back")}</Button>}
        <Button variant="primary" size={isMobile ? "lg" : "sm"} loading={saving} onClick={save}>{action}</Button>
      </>}
    >
      <div className="vz-form">
        {!visit && (
          <div className="vz-when-pick vz-wide" role="group" aria-label={t("visitorForm.when")}>
            <button type="button" aria-pressed={!later} onClick={() => setLater(false)}>{t("visitorForm.hereNow")}</button>
            <button type="button" aria-pressed={later} onClick={() => setLater(true)}>{t("visitorForm.comingLater")}</button>
          </div>
        )}
        {booking && (
          <div className="vz-date vz-wide">
            <Input label={t("visitorForm.expectedOn")} type="date" min={today} value={fields.expectedDate} error={error("expectedDate")}
              onChange={e => set("expectedDate", e.target.value)} />
            <Input label={t("visitorForm.expectedAt")} type="time" value={fields.expectedTime}
              onChange={e => set("expectedTime", e.target.value)} hint={t("visitorForm.anyTimeHint")} />
          </div>
        )}
        <Input label={t("visitorForm.name")} value={fields.name} maxLength={80} autoFocus error={error("name")}
          onChange={e => set("name", e.target.value)} placeholder={t("visitorForm.namePh")} />
        <Input label={booking ? t("visitorForm.phone") : t("visitorForm.phoneReq")} value={fields.phone} maxLength={20} inputMode="tel" error={error("phone")}
          onChange={e => set("phone", e.target.value)} placeholder={t("visitorForm.phonePh")}
          hint={booking ? t("visitorForm.phoneHint") : undefined} />

        <div className="vz-wide" role="group" aria-labelledby="visitor-kind">
          <span id="visitor-kind" className="yd-label">{t("visitorForm.who")}</span>
          <div className="vz-chips">
            {TYPES.map(k => (
              <button key={k} type="button" aria-pressed={fields.visitorType === k} onClick={() => set("visitorType", k)}>
                {t(`visitors.shortTypes.${k}`)}
              </button>
            ))}
          </div>
          {error("visitorType") && <span className="yd-error-text">{t("visitorForm.pickOne")}</span>}
        </div>

        <div className="vz-wide">
          <Input label={t("visitorForm.purpose")} value={fields.purpose} maxLength={200} error={error("purpose")}
            onChange={e => set("purpose", e.target.value)} placeholder={t("visitorForm.purposePh")} />
        </div>
        <div className="vz-wide">
          <Select label={t("visitorForm.host")} value={fields.hostUserId}
            options={[
              { value: "", label: t("visitorForm.noHost") },
              // The role tells two people with the same name apart.
              ...hosts.map(h => ({ value: h.userId, label: `${h.name}, ${t(`roles.${h.role}`, { defaultValue: h.role })}` })),
            ]}
            onChange={e => set("hostUserId", e.target.value)}
            hint={fields.hostUserId ? t("visitorForm.hostHint") : undefined} />
        </div>

        <button type="button" className="vz-more vz-wide" aria-expanded={more} onClick={() => setMore(m => !m)}>
          <ChevronDown size={16} aria-hidden="true" />{booking ? t("visitorForm.moreBooking") : t("visitorForm.more")}
        </button>
        {more && (
          <>
            <Input label={t("visitorForm.company")} value={fields.company} maxLength={80}
              onChange={e => set("company", e.target.value)} placeholder={t("visitorForm.optional")} />
            <Input label={t("visitorForm.party")} type="number" min={1} max={20} value={fields.partySize}
              onChange={e => set("partySize", e.target.value === "" ? "" : Number(e.target.value))} />
            {!booking && (
              <Input label={t("visitorForm.badge")} value={fields.badgeNumber} maxLength={12}
                onChange={e => set("badgeNumber", e.target.value)} placeholder={t("visitorForm.badgePh")} />
            )}
            <Input label={t("visitorForm.vehicle")} value={fields.vehicleNumber} maxLength={20}
              onChange={e => set("vehicleNumber", e.target.value)} placeholder={t("visitorForm.optional")} />
            <div className="vz-wide">
              <Input label={t("visitorForm.notes")} value={fields.notes} maxLength={300}
                onChange={e => set("notes", e.target.value)} placeholder={t("visitorForm.optional")} />
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}
