/**
 * VisitorForm.jsx — add a visitor, or change one. A new visitor is described
 * once, then either signed in or scheduled; only scheduling goes on to a second
 * page, for the date and time. Going back keeps everything typed.
 * The few fields the desk needs come first; the rest wait behind one button,
 * open from the start when any of them is already filled in.
 * The phone number comes first: it finds people who have come before.
 * A booking nobody came for opens on the date page alone, to move it to a new day.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown } from "lucide-react";
import { Button, Input, Modal, Select } from "../../components/ui";
import { useIsMobile } from "../../hooks/useIsMobile";
import ReturningVisitor from "./ReturningVisitor";
import { isMissed } from "./visitorMeta";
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
  const rebook = !!visit && isMissed(visit, today);
  const [fields, setFields] = useState(() => ({ ...BLANK, ...visit, ...(rebook ? { expectedDate: "", expectedTime: "" } : {}) }));
  const [dating, setDating] = useState(rebook);   // on the date and time page
  const [more, setMore] = useState(!!visit && !!(visit.company || visit.badgeNumber || visit.vehicleNumber || visit.notes || visit.partySize > 1));
  const [tried, setTried] = useState("");       // the button last pressed; its missing fields turn red
  const set = (k, v) => setFields(f => ({ ...f, [k]: v }));

  /** Someone who has come before. What this visit is for, and who for, is asked afresh. */
  function fillFrom({ name, visitorType, company, vehicleNumber }) {
    setFields(f => ({ ...f, name, visitorType, company: company || f.company, vehicleNumber: vehicleNumber || f.vehicleNumber }));
    if (company || vehicleNumber) setMore(true);
  }

  const booked = visit?.status === "expected";
  const missingFor = action => ({
    name: !fields.name.trim(),
    // A booking can be made without the number; signing in cannot.
    phone: (action === "walk_in" || (action === "edit" && !booked)) && !fields.phone.trim(),
    visitorType: !fields.visitorType,
    purpose: !fields.purpose.trim(),
    expectedDate: (action === "book" || (action === "edit" && booked)) && !fields.expectedDate,
  });
  const error = k => (tried && missingFor(tried)[k] ? t("visitorForm.fillIn") : undefined);
  /** `action` is "walk_in", "book" or "edit", or "schedule" to go on to the date page. */
  function press(action) {
    setTried(action);
    if (Object.values(missingFor(action)).some(Boolean)) return;
    if (action === "schedule") { setTried(""); setDating(true); }
    else if (action === "book") onSave({ ...fields, badgeNumber: "" }, "book");   // badges are given at the desk
    else if (action === "walk_in") onSave({ ...fields, expectedDate: "", expectedTime: "" }, "walk_in");
    else onSave(fields, "edit");
  }
  const button = (label, onClick, variant = "outline") => (
    <Button variant={variant} size={isMobile ? "lg" : "sm"} onClick={onClick} disabled={saving} loading={saving && variant === "primary"}>{label}</Button>
  );

  const dates = (
    <div className="vz-date vz-wide">
      <Input label={t("visitorForm.expectedOn")} type="date" min={today} value={fields.expectedDate} error={error("expectedDate")}
        onChange={e => set("expectedDate", e.target.value)} />
      <Input label={t("visitorForm.expectedAt")} type="time" value={fields.expectedTime}
        onChange={e => set("expectedTime", e.target.value)} hint={t("visitorForm.anyTimeHint")} />
    </div>
  );

  if (dating) {
    return (
      <Modal
        isOpen onClose={() => !saving && onClose()} title={t("visitorForm.whenTitle", { name: fields.name.trim() })} size="wide"
        footer={<>
          {button(t("visitorForm.back"), rebook ? onClose : () => { setTried(""); setDating(false); })}
          {button(t("visitorForm.bookBtn"), () => press(rebook ? "edit" : "book"), "primary")}
        </>}
      >
        <div className="vz-form">{dates}</div>
      </Modal>
    );
  }

  return (
    <Modal
      isOpen onClose={() => !saving && onClose()} size="wide"
      title={visit ? t("visitorForm.editTitle", { name: visit.name }) : t("visitors.add")}
      footer={visit ? <>
        {!isMobile && button(t("visitorForm.back"), onClose)}
        {button(t("visitorForm.saveChanges"), () => press("edit"), "primary")}
      </> : <>
        {button(t("visitorForm.scheduleBtn"), () => press("schedule"))}
        {button(t("visitorForm.signInBtn"), () => press("walk_in"), "primary")}
      </>}
    >
      <div className="vz-form">
        {booked && dates}
        <Input label={visit && !booked ? t("visitorForm.phoneReq") : t("visitorForm.phone")} value={fields.phone} maxLength={20} inputMode="tel" autoFocus={!visit} error={error("phone")}
          onChange={e => set("phone", e.target.value)} placeholder={t("visitorForm.phonePh")}
          hint={visit && !booked ? undefined : t("visitorForm.phoneHint")} />
        {!visit && <ReturningVisitor phone={fields.phone} name={fields.name} onUse={fillFrom} />}
        <Input label={t("visitorForm.name")} value={fields.name} maxLength={80} autoFocus={!!visit} error={error("name")}
          onChange={e => set("name", e.target.value)} placeholder={t("visitorForm.namePh")} />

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
          <ChevronDown size={16} aria-hidden="true" />{booked ? t("visitorForm.moreBooking") : t("visitorForm.more")}
        </button>
        {more && (
          <>
            <Input label={t("visitorForm.company")} value={fields.company} maxLength={80}
              onChange={e => set("company", e.target.value)} placeholder={t("visitorForm.optional")} />
            <Input label={t("visitorForm.party")} type="number" min={1} max={20} value={fields.partySize}
              onChange={e => set("partySize", e.target.value === "" ? "" : Number(e.target.value))} />
            {!booked && (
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
