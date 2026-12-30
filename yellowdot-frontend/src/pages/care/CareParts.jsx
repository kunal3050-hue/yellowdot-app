/**
 * CareParts.jsx — what the desktop and phone Care & Hygiene share: the bar
 * that logs, the Undo message, the day's log and the form that corrects it.
 */
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown } from "lucide-react";
import { formatDuration, translateValue } from "../../i18n/values";
import { clockField, clockText, onDay } from "../naps/napTime";
import { CARE_TYPES, careEmoji, groupEntries } from "./careTypes";
import "../naps/naps.css";
import "./care.css";

const AGO = [5, 10, 15, 20, 30, 45, 60, 90, 120];
const NOTE_MAX = 300;

/** The last thing logged for a child today, and how long ago. */
export function LastCare({ child }) {
  const { t } = useTranslation("staff");
  if (!child.last) return t("hygiene.nothingToday");
  return (
    <>
      {careEmoji(child.last.type)} {translateValue("care", child.last.type)}
      {child.last.loggedAt && <> · {clockText(child.last.loggedAt, child.last.date)}<span className="ch-ago">{child.minutes < 1 ? t("naps.justNow") : t("naps.ago", { d: formatDuration(child.minutes) })}</span></>}
    </>
  );
}

/** Time and note come first, because tapping what happened saves at once. */
export function CareBar({ count, ago, onAgo, note, onNote, saving, onSave, onClear }) {
  const { t } = useTranslation("staff");
  return (
    <section className="ch-bar" aria-label={t("hygiene.whatHappened", { count })}>
      <div className="ch-bar-head">
        <h2>{t("hygiene.whatHappened", { count })}</h2>
        <button className="nt-link" onClick={onClear} disabled={!!saving}>{t("naps.clear")}</button>
      </div>
      <div className="ch-first">
        <select value={ago} onChange={e => onAgo(Number(e.target.value))} aria-label={t("hygiene.when")} disabled={!!saving}>
          <option value={0}>{t("naps.justNow")}</option>
          {AGO.map(m => <option key={m} value={m}>{t("naps.ago", { d: formatDuration(m) })}</option>)}
        </select>
        <input type="text" value={note} maxLength={NOTE_MAX} onChange={e => onNote(e.target.value)} placeholder={t("hygiene.note")} aria-label={t("hygiene.note")} disabled={!!saving} />
      </div>
      <div className="ch-types">
        {CARE_TYPES.map(c => (
          <button key={c.id} onClick={() => onSave(c.id)} disabled={!!saving} aria-busy={saving === c.id}>
            <span aria-hidden="true">{c.emoji}</span>{saving === c.id ? t("form.saving") : translateValue("care", c.id)}
          </button>
        ))}
      </div>
    </section>
  );
}

export function UndoBar({ text, onUndo }) {
  const { t } = useTranslation("staff");
  return <div className="nt-undo" role="status"><span>{text}</span><button onClick={onUndo}>{t("naps.undo")}</button></div>;
}

export function LogDate({ log, today, onLogDate }) {
  const { t } = useTranslation("staff");
  return <input className="ch-date" type="date" aria-label={t("naps.date")} value={log.date} max={today} onChange={e => e.target.value && onLogDate(e.target.value)} />;
}

/** One day's log. `form(entry)` draws the correction under its line, where it belongs there. */
export function CareLog({ log, canEdit, editing, onEdit, form }) {
  const { t } = useTranslation("staff");
  const [open, setOpen] = useState(null);   // the group whose children are listed

  if (log.loading) return <p className="nt-soft ch-pad">{t("naps.loading")}</p>;
  if (log.failed)  return <p className="nt-problem ch-pad" role="alert">{t("hygiene.logFailed")}</p>;
  if (!log.entries.length) return <p className="nt-soft ch-pad">{t("hygiene.logEmpty")}</p>;

  // A line is a button only for someone who may correct it.
  const line = (entry, content, cls = "ch-line") => (canEdit
    ? <button className={cls} aria-expanded={editing?.logId === entry.logId} aria-label={t("hygiene.fixFor", { name: entry.studentName, type: translateValue("care", entry.type) })} onClick={() => onEdit(editing?.logId === entry.logId ? null : entry)}>{content}</button>
    : <div className={cls}>{content}</div>);
  const formFor = entry => editing?.logId === entry.logId && form?.(entry);

  return (
    <ul className="ch-log">
      {groupEntries(log.entries).map(({ key, entries }) => {
        const [first] = entries;
        const many = entries.length > 1;
        const isOpen = open === key;
        const content = (
          <>
            <time>{clockText(first.loggedAt, first.date)}</time>
            <span className="ch-what">
              <b>{many ? t("hygiene.others", { name: first.studentName, count: entries.length - 1 }) : first.studentName}</b>
              <span>{careEmoji(first.type)} {translateValue("care", first.type)}{first.notes && <> · “{first.notes}”</>}</span>
            </span>
            {first.loggedByName && <span className="ch-by">{first.loggedByName.split(" ")[0]}</span>}
            {many && <ChevronDown size={16} className="ch-chev" aria-hidden="true" />}
          </>
        );
        return (
          <li key={key}>
            {many ? <button className="ch-line" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : key)}>{content}</button> : line(first, content)}
            {!many && formFor(first)}
            {many && isOpen && <ul className="ch-names">{entries.map(e => <li key={e.logId}>{line(e, e.studentName, "ch-name")}{formFor(e)}</li>)}</ul>}
          </li>
        );
      })}
    </ul>
  );
}

/** `onChange(fields)` saves only what was changed; `onChange(null)` removes the entry. */
export function CareForm({ entry, changing, onChange, onClose }) {
  const { t } = useTranslation("staff");
  const [was] = useState(() => ({ type: entry.type, time: clockField(entry.loggedAt, entry.date), notes: entry.notes || "" }));
  const [type, setType]   = useState(was.type);
  const [time, setTime]   = useState(was.time);
  const [notes, setNotes] = useState(was.notes);
  const [asking, setAsking] = useState(false);

  function submit(e) {
    e.preventDefault();
    const fields = {
      ...(type !== was.type && { type }),
      ...(time !== was.time && { loggedAt: onDay(entry.date, time) }),
      ...(notes.trim() !== was.notes && { notes: notes.trim() }),
    };
    if (Object.keys(fields).length) onChange(fields); else onClose();
  }

  return (
    <form className="nt-wake ch-form" onSubmit={submit}>
      <div className="ch-two">
        <label>{t("hygiene.what")}
          <select value={type} onChange={e => setType(e.target.value)}>
            {CARE_TYPES.map(c => <option key={c.id} value={c.id}>{c.emoji} {translateValue("care", c.id)}</option>)}
          </select>
        </label>
        <label>{t("hygiene.time")}<input type="time" required value={time} onChange={e => setTime(e.target.value)} /></label>
      </div>
      <label>{t("hygiene.note")}<input type="text" value={notes} maxLength={NOTE_MAX} onChange={e => setNotes(e.target.value)} /></label>
      {asking ? (
        <div role="alertdialog" aria-label={t("hygiene.removeAsk")}>
          <p className="ch-ask">{t("hygiene.removeAsk")}</p>
          <div className="nt-acts">
            <button type="button" className="nt-btn" onClick={() => setAsking(false)} disabled={changing}>{t("hygiene.keep")}</button>
            <button type="button" className="nt-btn ch-bad" autoFocus onClick={() => onChange(null)} disabled={changing}>{changing ? t("form.saving") : t("hygiene.remove")}</button>
          </div>
        </div>
      ) : (
        <div className="nt-acts">
          <button type="button" className="nt-btn ch-bad" onClick={() => setAsking(true)} disabled={changing}>{t("hygiene.remove")}</button>
          <button type="submit" className="nt-btn nt-btn--main" disabled={changing}>{changing ? t("form.saving") : t("hygiene.save")}</button>
        </div>
      )}
    </form>
  );
}
