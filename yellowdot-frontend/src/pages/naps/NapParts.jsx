/**
 * NapParts.jsx — what the desktop and phone Nap Tracker share: the wake-up
 * form, the Undo bar, the start button and the day's log.
 */
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { formatDuration, translateValue } from "../../i18n/values";
import { schoolToday } from "../../utils/schoolDate";
import { LONG_NAP_MINUTES, MOODS, clockField, clockText, dayText, minutesBetween, onDay } from "./napTime";
import "./naps.css";

/** How long the nap has run, or that nobody ended it. */
export function NapLength({ nap }) {
  const { t } = useTranslation("staff");
  if (nap.unfinished) return <span className="nt-len nt-len--long">{t("naps.notEnded")}</span>;
  const long = nap.minutes >= LONG_NAP_MINUTES;
  return (
    <span className={`nt-len${long ? " nt-len--long" : ""}`}>
      {nap.minutes < 1 ? t("naps.justNow") : formatDuration(nap.minutes)}
      {long && <small>{t("naps.longNap")}</small>}
    </span>
  );
}

export function SinceText({ nap }) {
  const { t, i18n } = useTranslation("staff");
  const time = clockText(nap.startTime, nap.date);
  return nap.unfinished ? t("naps.sinceDay", { date: dayText(nap.date, i18n.language), time }) : t("naps.since", { time });
}

/** `onSave({ mood, notes, startTime?, endTime? })`: a time is sent only if it was changed or has to be given. */
export function WakeForm({ nap, saving, onSave, onCancel }) {
  const { t } = useTranslation("staff");
  const [opened] = useState(() => ({ from: clockField(nap.startTime, nap.date), to: nap.unfinished ? "" : clockField(new Date().toISOString()) }));
  const [from, setFrom]   = useState(opened.from);
  const [to, setTo]       = useState(opened.to);
  const [mood, setMood]   = useState("");
  const [notes, setNotes] = useState("");

  const minutes = from && to ? minutesBetween(from, to) : null;
  const notYet  = !nap.unfinished && to > opened.to && onDay(nap.date, to) > new Date().toISOString();
  const problem = notYet ? t("naps.future") : minutes < 0 ? t("naps.badOrder") : "";

  function submit(e) {
    e.preventDefault();
    if (saving || problem || minutes === null) return;
    onSave({
      mood, notes: notes.trim(),
      ...(from !== opened.from && { startTime: onDay(nap.date, from) }),
      ...(to !== opened.to && { endTime: onDay(nap.date, to) }),
    });
  }

  return (
    <form className="nt-wake" onSubmit={submit}>
      <p className="nt-soft" aria-live="polite">{minutes >= 0 && minutes !== null ? t("naps.slept", { d: formatDuration(minutes) }) : <SinceText nap={nap} />}</p>
      <div className="nt-two">
        <label>{t("naps.fellAsleep")}<input type="time" required value={from} onChange={e => setFrom(e.target.value)} /></label>
        <label>{t("naps.wokeUp")}<input type="time" required value={to} onChange={e => setTo(e.target.value)} /></label>
      </div>
      {problem && <p className="nt-problem" role="alert">{problem}</p>}
      <div role="group" aria-labelledby="nt-mood">
        <span id="nt-mood" className="nt-q">{t("naps.howWoke")} <i>{t("naps.optional")}</i></span>
        <div className="nt-moods">
          {MOODS.map(m => (
            <button key={m.value} type="button" aria-pressed={mood === m.value} onClick={() => setMood(mood === m.value ? "" : m.value)}>
              <span aria-hidden="true">{m.emoji}</span>{translateValue("mood", m.value)}
            </button>
          ))}
        </div>
      </div>
      <label>
        <span>{t("naps.note")} <i>{t("naps.optional")}</i></span>
        <input type="text" value={notes} maxLength={300} placeholder={t("naps.notePh")} onChange={e => setNotes(e.target.value)} />
      </label>
      <div className="nt-acts">
        <button type="button" className="nt-btn" onClick={onCancel} disabled={saving}>{t("form.cancel")}</button>
        <button type="submit" className="nt-btn nt-btn--main" disabled={saving || !!problem || minutes === null}>{saving ? t("form.saving") : t("naps.save")}</button>
      </div>
    </form>
  );
}

const AGO = [5, 10, 15, 20, 30, 45, 60];

/** "Start nap for 4 children", and when they fell asleep. */
export function StartBar({ count, ago, onAgo, starting, onStart }) {
  const { t } = useTranslation("staff");
  return (
    <div className="nt-start">
      <button className="nt-btn nt-btn--main" disabled={!count || starting} onClick={onStart}>
        {starting ? t("form.saving") : count ? t("naps.start", { count }) : t("naps.pick")}
      </button>
      <select value={ago} onChange={e => onAgo(Number(e.target.value))} aria-label={t("naps.when")} disabled={starting}>
        <option value={0}>{t("naps.now")}</option>
        {AGO.map(m => <option key={m} value={m}>{t("naps.ago", { d: formatDuration(m) })}</option>)}
      </select>
    </div>
  );
}

export function UndoBar({ undo, onUndo }) {
  const { t } = useTranslation("staff");
  return (
    <div className="nt-undo" role="status">
      <span>{undo.napIds.length === 1 ? t("naps.startedOne", { name: undo.name }) : t("naps.startedMany", { count: undo.napIds.length })}</span>
      <button onClick={onUndo}>{t("naps.undo")}</button>
    </div>
  );
}

/** One day's naps. `load(date)` resolves to them. */
export function NapLog({ load, cls }) {
  const { t } = useTranslation("staff");
  const today = schoolToday();
  const [date, setDate] = useState(today);
  const [day, setDay]   = useState(null);   // { date, naps } or { date, failed }

  useEffect(() => {
    let live = true;
    load(date).then(naps => live && setDay({ date, naps }), () => live && setDay({ date, failed: true }));
    return () => { live = false; };
  }, [date, load]);

  const ready = day?.date === date;
  const naps  = ready && !day.failed ? day.naps.filter(n => cls === "All" || n.class === cls) : [];
  const ended = naps.filter(n => n.endTime && n.duration > 0);
  const average = ended.length ? ended.reduce((sum, n) => sum + n.duration, 0) / ended.length : 0;

  return (
    <div className="nt-log">
      <div className="nt-log-head">
        <input type="date" aria-label={t("naps.date")} value={date} max={today} onChange={e => e.target.value && setDate(e.target.value)} />
        {average > 0 && <span>{t("naps.average", { d: formatDuration(average) })}</span>}
      </div>
      {!ready ? <p className="nt-soft">{t("naps.loading")}</p>
        : day.failed ? <p className="nt-problem" role="alert">{t("naps.loadFailed")}</p>
        : !naps.length ? <p className="nt-soft">{t("naps.noneOnDay")}</p> : (
          <ul>
            {naps.map(n => {
              const from = clockText(n.startTime, n.date);
              const mood = MOODS.find(m => m.value === n.mood);
              return (
                <li key={n.napId}>
                  <div>
                    <b>{n.studentName}</b>
                    <span>{n.endTime ? t("naps.fromTo", { from, to: clockText(n.endTime, n.date) }) : date === today ? t("naps.stillAsleep", { from }) : `${from}, ${t("naps.notEnded")}`}</span>
                    {(mood || n.notes) && <span>{[mood && `${mood.emoji} ${translateValue("mood", n.mood)}`, n.notes].filter(Boolean).join(" · ")}</span>}
                  </div>
                  {n.endTime && n.duration != null && <time>{formatDuration(n.duration)}</time>}
                </li>
              );
            })}
          </ul>
        )}
    </div>
  );
}
