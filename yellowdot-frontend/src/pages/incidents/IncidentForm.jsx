/**
 * IncidentForm.jsx — file an incident report, or change one. Written for a
 * teacher with a child to look after: what can be tapped is tapped, and the
 * date, time and reporter are filled in already, behind "Change".
 * A High or Critical report asks the parent to acknowledge it unless the
 * person filing says otherwise.
 */
import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Camera, Users, X } from "lucide-react";
import { Button, Input, Modal, Switch } from "../../components/ui";
import { useAuth } from "../../contexts/AuthContext";
import { useIsMobile } from "../../hooks/useIsMobile";
import { translateValue } from "../../i18n/values";
import { uploadIncidentPhotos } from "../../services/storageService";
import { schoolToday } from "../../utils/schoolDate";
import { LOCATIONS, SEVERITIES, TYPES, isSerious, severityName, timeNow, whenText } from "./incidentMeta";
import "../visitors/visitors.css";
import "./incidents.css";

// GET /students returns { studentId, studentName, class, status }.
const isActive = s => (s.status || s.Status || "Active").toLowerCase() === "active";

function ChildPicker({ students, loadError, value, onChange, error }) {
  const { t } = useTranslation("staff");
  const ref = useRef(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  useEffect(() => {
    const away = e => { if (!ref.current?.contains(e.target)) setOpen(false); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, []);
  const chosen = students.find(s => s.studentId === value);
  const q = query.trim().toLowerCase();
  // Children who have left are hidden, except the one already on the report.
  const found = students.filter(s => (isActive(s) || s.studentId === value)
    && (!q || `${s.studentName} ${s.class || ""}`.toLowerCase().includes(q))).slice(0, 50);
  return (
    <div className="ir-pick" ref={ref} onBlur={e => { if (e.relatedTarget && !ref.current.contains(e.relatedTarget)) setOpen(false); }}>
      <Input id="ir-child" label={t("incidents.child")} autoComplete="off" placeholder={t("incidents.searchStudent")} error={error}
        value={open ? query : chosen?.studentName || ""}
        onFocus={() => { setQuery(""); setOpen(true); }} onChange={e => setQuery(e.target.value)} />
      {open && (
        <ul className="ir-options">
          {loadError ? <li><p>{loadError}</p></li>
            : found.length === 0 ? <li><p>{students.length ? t("incidents.noStudentMatch") : t("incidents.noStudents")}</p></li>
            : found.map(s => (
              <li key={s.studentId}>
                <button type="button" onClick={() => { onChange(s.studentId); setOpen(false); }}>{s.studentName}<span className="ir-soft">{s.class}</span></button>
              </li>
            ))}
        </ul>
      )}
    </div>
  );
}

/** The usual answers as buttons; the rest wait behind "More". */
function Choice({ id, label, options, first, category, value, onChange, error }) {
  const { t } = useTranslation("staff");
  const [more, setMore] = useState(() => options.indexOf(value) >= first);
  return (
    <div role="group" aria-labelledby={id}>
      <span id={id} className="yd-label">{label}</span>
      <div className="vz-chips">
        {(more ? options : options.slice(0, first)).map(o => (
          <button key={o} type="button" aria-pressed={value === o} onClick={() => onChange(o)}>{translateValue(category, o)}</button>
        ))}
        {!more && <button type="button" aria-expanded={false} onClick={() => setMore(true)}>{t("incidents.moreChoices")}</button>}
      </div>
      {error && <span className="yd-error-text">{error}</span>}
    </div>
  );
}

function Area({ id, label, error, ...rest }) {
  return (
    <div className="yd-field">
      <label className="yd-label" htmlFor={id}>{label}</label>
      <textarea id={id} className={`yd-input ir-area${error ? " error" : ""}`} aria-invalid={!!error} {...rest} />
      {error && <span className="yd-error-text">{error}</span>}
    </div>
  );
}

function Toggle({ label, hint, checked, onChange }) {
  return (
    <div className="ir-toggle">
      <div>{label}<small>{hint}</small></div>
      <Switch checked={checked} onChange={onChange} label={label} />
    </div>
  );
}

/** `incident` is the report being changed, or null to file one. onSave(fields) saves it, and throws if it could not. */
export default function IncidentForm({ incident, students, studentsError, staff, onSave, onClose }) {
  const { t } = useTranslation("staff");
  const isMobile = useIsMobile();
  const { user } = useAuth();
  const [fields, setFields] = useState(() => ({
    studentId: "", incidentType: "", severity: "", location: "", locationOther: "",
    description: "", actionTaken: "", immediateResponse: "",
    incidentDate: schoolToday(), incidentTime: timeNow(), reportedByName: user?.name || "",
    witnessStaffIds: [], witnessStaffNames: [], photoUrls: [],
    notifyParent: true, acknowledgementRequired: false,
    ...incident,
  }));
  const [files, setFiles] = useState([]);           // photos chosen and not yet uploaded: { file, url }
  const [ackChosen, setAckChosen] = useState(!!incident);   // once someone decides, severity no longer does
  const [details, setDetails] = useState(false);    // date, time and reporter are being changed
  const [seen, setSeen] = useState(fields.witnessStaffIds.length > 0);
  const [tried, setTried] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const photoInput = useRef(null);
  const body = useRef(null);
  const [misses, setMisses] = useState(0);          // presses of Save with something missing: go to the first
  useEffect(() => { if (misses) body.current?.querySelector(".yd-error-text")?.parentElement.scrollIntoView({ block: "center", behavior: "smooth" }); }, [misses]);
  const set = (k, v) => setFields(f => ({ ...f, [k]: v }));
  const pickSeverity = s => setFields(f => ({ ...f, severity: s, ...(ackChosen ? {} : { acknowledgementRequired: isSerious(s) }) }));

  const missing = {
    studentId: !fields.studentId && t("incidents.errStudent"),
    incidentType: !fields.incidentType && t("incidents.errType"),
    severity: !fields.severity && t("incidents.errSeverity"),
    location: !fields.location && t("incidents.errLocation"),
    locationOther: fields.location === "Other" && !fields.locationOther.trim() && t("incidents.errOther"),
    description: !fields.description.trim() && t("incidents.errDesc"),
    actionTaken: !fields.actionTaken.trim() && t("incidents.errAction"),
    incidentDate: !fields.incidentDate && t("incidents.errDate"),
    incidentTime: !fields.incidentTime && t("incidents.errTime"),
    reportedByName: !fields.reportedByName.trim() && t("incidents.errReporter"),
  };
  const err = k => (tried && missing[k]) || undefined;
  const showDetails = details || !!(missing.incidentDate || missing.incidentTime || missing.reportedByName);

  function toggleWitness({ userId, name }) {
    setFields(f => {
      const at = f.witnessStaffIds.indexOf(userId);
      const without = list => list.filter((_, i) => i !== at);
      return at >= 0
        ? { ...f, witnessStaffIds: without(f.witnessStaffIds), witnessStaffNames: without(f.witnessStaffNames) }
        : { ...f, witnessStaffIds: [...f.witnessStaffIds, userId], witnessStaffNames: [...f.witnessStaffNames, name] };
    });
  }

  function addFiles(e) {
    const added = Array.from(e.target.files).map(file => ({ file, url: URL.createObjectURL(file) }));
    setFiles(list => [...list, ...added]);
    e.target.value = "";   // so the same photo can be chosen again after removing it
  }

  async function save() {
    setTried(true); setError("");
    if (Object.values(missing).some(Boolean)) {
      setMisses(n => n + 1);
      return setError(t("incidents.errMissing"));
    }
    setSaving(true);
    try {
      let { photoUrls } = fields;
      if (files.length) {
        photoUrls = [...photoUrls, ...await uploadIncidentPhotos(files.map(f => f.file))];
        // Kept, so pressing Save again after a failure does not upload them twice.
        set("photoUrls", photoUrls); setFiles([]);
      }
      await onSave({ ...fields, photoUrls });
    } catch (e) {
      setError(e?.response?.data?.error || t("incidents.saveFailed"));
      setSaving(false);
    }
  }

  const size = isMobile ? "lg" : "md";
  const shots = [
    ...fields.photoUrls.map(url => ({ url, remove: () => set("photoUrls", fields.photoUrls.filter(u => u !== url)) })),
    ...files.map(({ url }) => ({ url, remove: () => setFiles(list => list.filter(f => f.url !== url)) })),
  ];

  return (
    <Modal
      isOpen onClose={() => !saving && onClose()} size="xl" closeOnBackdrop={false}
      title={incident ? t("incidents.editTitle") : t("incidents.newTitle")}
      footer={<>
        {!isMobile && <Button variant="outline" size={size} onClick={onClose} disabled={saving}>{t("form.cancel")}</Button>}
        <Button variant="primary" size={size} onClick={save} loading={saving}>{incident ? t("form.saveChanges") : t("incidents.file")}</Button>
      </>}
    >
      <div className="ir-form" ref={body}>
        <div className="ir-col">
          <ChildPicker students={students} loadError={studentsError} value={fields.studentId} onChange={v => set("studentId", v)} error={err("studentId")} />
          <Choice id="ir-type" label={t("incidents.kindQ")} options={TYPES} first={6} category="incidentType"
            value={fields.incidentType} onChange={v => set("incidentType", v)} error={err("incidentType")} />
          <div role="group" aria-labelledby="ir-severity">
            <span id="ir-severity" className="yd-label">{t("incidents.severityQ")}</span>
            <div className="ir-sevs">
              {SEVERITIES.map(s => (
                <button key={s} type="button" aria-pressed={fields.severity === s} onClick={() => pickSeverity(s)}>
                  {severityName(t, s)}<small>{t(`incidents.severityHints.${s}`)}</small>
                </button>
              ))}
            </div>
            {err("severity") && <span className="yd-error-text">{err("severity")}</span>}
          </div>
          <Choice id="ir-place" label={t("incidents.whereQ")} options={LOCATIONS} first={4} category="location"
            value={fields.location} onChange={v => set("location", v)} error={err("location")} />
          {fields.location === "Other" && (
            <Input id="ir-other" label={t("incidents.otherLabel")} placeholder={t("incidents.otherPh")} value={fields.locationOther} error={err("locationOther")}
              onChange={e => set("locationOther", e.target.value)} />
          )}
        </div>

        <div className="ir-col">
          <Area id="ir-what" label={t("incidents.whatQ")} rows={3} value={fields.description} error={err("description")}
            onChange={e => set("description", e.target.value)} />
          {/* Only on reports filed when this was asked separately. */}
          {incident?.immediateResponse && (
            <Area id="ir-response" label={t("incidents.response")} rows={2} value={fields.immediateResponse} onChange={e => set("immediateResponse", e.target.value)} />
          )}
          <Area id="ir-did" label={t("incidents.didQ")} rows={3} value={fields.actionTaken} error={err("actionTaken")} placeholder={t("incidents.didPh")}
            onChange={e => set("actionTaken", e.target.value)} />

          {showDetails ? (
            <>
              <div className="ir-two">
                <Input id="ir-date" label={t("incidents.dateLabel")} type="date" max={schoolToday()} value={fields.incidentDate} error={err("incidentDate")} onChange={e => { setDetails(true); set("incidentDate", e.target.value); }} />
                <Input id="ir-time" label={t("incidents.timeLabel")} type="time" value={fields.incidentTime} error={err("incidentTime")} onChange={e => { setDetails(true); set("incidentTime", e.target.value); }} />
              </div>
              <Input id="ir-reporter" label={t("incidents.reportedBy")} value={fields.reportedByName} error={err("reportedByName")} placeholder={t("incidents.reporterPh")}
                onChange={e => { setDetails(true); set("reportedByName", e.target.value); }} />
            </>
          ) : (
            <div className="ir-filled">
              <span>{whenText(t, fields.incidentDate, fields.incidentTime)} · {t("incidents.byName", { name: fields.reportedByName })}</span>
              <button type="button" onClick={() => setDetails(true)}>{t("incidents.change")}</button>
            </div>
          )}

          {shots.length > 0 && (
            <div className="ir-photos">
              {shots.map(({ url, remove }) => (
                <div key={url} className="ir-shot">
                  <img src={url} alt="" />
                  <button type="button" onClick={remove} disabled={saving} aria-label={t("incidents.removePhoto")}><X size={14} /></button>
                </div>
              ))}
            </div>
          )}
          <div className={staff.length && !seen ? "ir-two" : undefined}>
            <button type="button" className="vz-btn" onClick={() => photoInput.current.click()}><Camera size={17} aria-hidden="true" />{t("incidents.addPhotos")}</button>
            {staff.length > 0 && !seen && <button type="button" className="vz-btn" onClick={() => setSeen(true)}><Users size={17} aria-hidden="true" />{t("incidents.addWitnesses")}</button>}
          </div>
          <input ref={photoInput} type="file" accept="image/*" multiple hidden onChange={addFiles} />
          {seen && staff.length > 0 && (
            <div role="group" aria-labelledby="ir-seen">
              <span id="ir-seen" className="yd-label">{t("incidents.whoSaw")}</span>
              <div className="vz-chips">
                {staff.map(s => <button key={s.userId} type="button" aria-pressed={fields.witnessStaffIds.includes(s.userId)} onClick={() => toggleWitness(s)}>{s.name}</button>)}
              </div>
            </div>
          )}

          <Toggle label={incident ? t("incidents.tellEdit") : t("incidents.tell")} hint={t("incidents.tellHint")} checked={fields.notifyParent} onChange={v => set("notifyParent", v)} />
          <Toggle label={t("incidents.askAck")} hint={t("incidents.askAckHint")} checked={fields.acknowledgementRequired}
            onChange={v => { setAckChosen(true); set("acknowledgementRequired", v); }} />
          {error && <p className="ir-error" role="alert">{error}</p>}
        </div>
      </div>
    </Modal>
  );
}
