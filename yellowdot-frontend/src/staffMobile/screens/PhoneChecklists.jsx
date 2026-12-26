/**
 * PhoneChecklists.jsx — My checklists as a phone screen: the lists assigned
 * to me that are due now, each opened in a sheet to tick items, add a note
 * or take a photo. Building checklists and compliance are on a computer
 * (pages/staffChecklists/StaffChecklists.jsx).
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { Camera, Check, MessageSquare } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Chip, Empty, GhostList, PhoneTools, Problem, Sheet } from "../components/PhoneUI";
import staffChecklistService, { checklistError } from "../../services/staffChecklistService";
import { KIND_EMOJI, MAX_PHOTO_BYTES, STATE, fmtDate, fmtTime, localToday } from "../../pages/staffChecklists/checklistMeta";
import { useToast } from "../../components/ui";

export default function PhoneChecklists() {
  const { t, i18n } = useTranslation("staff");
  const { show: toast } = useToast();
  const [runs, setRuns] = useState(null);
  const [error, setError] = useState("");
  const [filter, setFilter] = useState("todo");
  const [openId, setOpenId] = useState("");

  const load = useCallback(async () => {
    setError("");
    try { setRuns(await staffChecklistService.mine()); }
    catch (e) { setError(checklistError(e, t("checklists.loadFailed"))); }
  }, [t]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const replace = r => setRuns(list => list.map(x => (x.id === r.id ? r : x)));
  const todo = (runs || []).filter(r => r.status !== "done");
  const done = (runs || []).filter(r => r.status === "done");
  const shown = filter === "done" ? done : todo;
  const open = (runs || []).find(r => r.id === openId);
  const today = localToday();
  const due = r => {
    const time = r.dueTime ? fmtTime(r.dueTime) : "";
    if (r.dueDate === today) return time ? t("checklists.dueToday", { time }) : t("checklists.dueTodayNoTime");
    return t("checklists.dueOn", { date: fmtDate(r.dueDate, i18n.language) + (time ? `, ${time}` : "") });
  };

  return (
    <div className="pu">
      <PhoneTools>
        <Chip label={t("checklists.toDo")} count={todo.length} active={filter === "todo"} alert={todo.some(r => r.state === "overdue")} onClick={() => setFilter("todo")} />
        <Chip label={t("checklists.done")} count={done.length} active={filter === "done"} onClick={() => setFilter("done")} />
      </PhoneTools>

      {error ? <Problem text={error} onRetry={load} /> : !runs ? <GhostList /> : shown.length === 0 ? (
        <Empty><p>{filter === "done" ? t("checklists.noneDone") : runs.length ? t("checklists.allDone") : t("checklists.nothing")}</p></Empty>
      ) : (
        <ul className="pu-list">
          {shown.map(r => {
            const state = STATE[r.state] || STATE.open;
            return (
              <li key={r.id} className="pu-row">
                <button className="pu-open" onClick={() => setOpenId(r.id)}>
                  <span aria-hidden="true" style={{ fontSize: 22, width: 32, textAlign: "center" }}>{KIND_EMOJI[r.kind] || "📋"}</span>
                  <span className="pu-info">
                    <span className="pu-name" style={{ display: "block" }}>{r.title}</span>
                    <span className="pu-meta" style={{ color: r.state === "overdue" ? state.color : undefined }}>
                      {r.state === "overdue" ? t("checklists.overdue") + " · " : ""}{due(r)}
                    </span>
                    {r.subject && <span className="pu-meta">{t("checklists.forPerson", { name: r.subject.name })}</span>}
                  </span>
                  <span style={{ fontWeight: 700, fontSize: 13, color: state.color, whiteSpace: "nowrap" }}>{r.doneCount}/{r.total}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      {open && <RunSheet run={open} onChange={replace} onClose={() => setOpenId("")} toast={toast} due={due(open)} />}
    </div>
  );
}

function RunSheet({ run, onChange, onClose, toast, due }) {
  const { t } = useTranslation("staff");
  const [busy, setBusy] = useState("");
  const [noteFor, setNoteFor] = useState("");
  const [note, setNote] = useState("");
  const fileRef = useRef(null);
  const photoFor = useRef("");
  const locked = run.locked;

  const act = async (itemId, fn) => {
    setBusy(itemId);
    try { onChange(await fn()); }
    catch (e) { toast(checklistError(e, t("checklists.saveFailed")), "error"); }
    finally { setBusy(""); }
  };
  const pickPhoto = itemId => { photoFor.current = itemId; fileRef.current?.click(); };
  const toggle = it => {
    if (locked) return;
    if (!it.done && it.photoRequired && !it.photo) { pickPhoto(it.id); return; }
    act(it.id, () => staffChecklistService.setItem(run.id, it.id, { done: !it.done }));
  };
  const onFile = e => {
    const file = e.target.files?.[0];
    e.target.value = "";
    const itemId = photoFor.current;
    if (!file || !itemId) return;
    if (file.size > MAX_PHOTO_BYTES) { toast(t("checklists.photoTooBig"), "error"); return; }
    act(itemId, async () => {
      const r = await staffChecklistService.uploadPhoto(run.id, itemId, file);
      const it = r.items.find(i => i.id === itemId);
      return it && !it.done ? staffChecklistService.setItem(run.id, itemId, { done: true }) : r;
    });
  };
  const saveNote = itemId => act(itemId, async () => {
    const r = await staffChecklistService.setItem(run.id, itemId, { note });
    setNoteFor("");
    return r;
  });

  return (
    <Sheet title={run.title} onClose={onClose}>
      <div className="pu-body" style={{ paddingTop: 0 }}>
        <p className="pu-meta">
          {due} · {t("checklists.progress", { done: run.doneCount, total: run.total })}
          {run.className ? ` · ${run.className}` : ""}
          {run.subject ? ` · ${t("checklists.forPerson", { name: run.subject.name })}` : ""}
        </p>
        {run.status === "done" && <p className="pu-meta" style={{ color: "var(--yd-success)", fontWeight: 700 }}>{run.late ? t("checklists.finishedLate") : t("checklists.finished")}</p>}
        {locked && <p className="pu-meta" style={{ color: "var(--yd-danger)" }}>{t("checklists.locked")}</p>}
      </div>
      <ul className="pu-list">
        {run.items.map(it => (
          <li key={it.id} className="pu-row" style={{ alignItems: "flex-start", flexWrap: "wrap" }}>
            <button className="pu-open" onClick={() => toggle(it)} disabled={busy === it.id || locked} aria-pressed={it.done} style={{ alignItems: "flex-start", flex: 1, minWidth: 0 }}>
              <span aria-hidden="true" style={{
                width: 26, height: 26, flex: "0 0 auto", borderRadius: 7, display: "grid", placeItems: "center", color: "#fff",
                border: `2px solid ${it.done ? "var(--yd-success)" : "var(--yd-border-strong, #CBD5E1)"}`,
                background: it.done ? "var(--yd-success)" : "transparent",
              }}>{it.done && <Check size={16} strokeWidth={3} />}</span>
              <span className="pu-info">
                <span className="pu-name" style={{ display: "block", whiteSpace: "normal", textDecoration: it.done ? "line-through" : "none", opacity: it.done ? 0.75 : 1 }}>{it.text}</span>
                {it.photoRequired && !it.photo && <span className="pu-meta">📷 {t("checklists.photoNeeded")}</span>}
                {it.photo && <span className="pu-meta">📷 {t("checklists.photoAdded")}</span>}
                {it.done && <span className="pu-meta">{t("checklists.tickedBy", { name: it.doneByName })}</span>}
                {it.note && noteFor !== it.id && <span className="pu-meta pu-note" style={{ fontStyle: "italic", fontWeight: 400 }}>“{it.note}”</span>}
              </span>
            </button>
            {!locked && (
              <div style={{ display: "flex", gap: 0, paddingRight: 4 }}>
                <button className="pu-more" onClick={() => pickPhoto(it.id)} aria-label={t("checklists.addPhoto")}><Camera size={18} /></button>
                <button className="pu-more" onClick={() => { setNote(it.note || ""); setNoteFor(it.id); }} aria-label={t("checklists.addNote")}><MessageSquare size={18} /></button>
              </div>
            )}
            {noteFor === it.id && (
              <div style={{ display: "flex", gap: 6, padding: "0 12px 10px 48px", width: "100%" }}>
                <input className="yd-input" style={{ flex: 1, fontSize: 16 }} value={note} maxLength={200} autoFocus placeholder={t("checklists.notePlaceholder")}
                  onChange={e => setNote(e.target.value)} onKeyDown={e => { if (e.key === "Enter") saveNote(it.id); }} />
                <button className="pu-act pu-act--out" onClick={() => saveNote(it.id)} disabled={busy === it.id}>{t("checklists.save")}</button>
              </div>
            )}
          </li>
        ))}
      </ul>
      <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" hidden onChange={onFile} />
    </Sheet>
  );
}
