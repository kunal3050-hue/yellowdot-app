/**
 * RunPanel.jsx — one checklist run on a computer: tick items, add a note or
 * a photo. Used by My checklists and, for managers, by Today and History.
 * Every change goes to the server and the run it returns replaces this one.
 */
import { useEffect, useRef, useState } from "react";
import { Camera, Check, Image as ImageIcon, MessageSquare } from "lucide-react";
import { Badge, Button } from "../../components/ui";
import staffChecklistService, { checklistError } from "../../services/staffChecklistService";
import { KIND_EMOJI, MAX_PHOTO_BYTES, STATE, dueText, fmtWhen, peopleText } from "./checklistMeta";

export default function RunPanel({ run, onChange, toast, readOnly = false, showPeople = false }) {
  const [busy, setBusy] = useState("");
  const [noteFor, setNoteFor] = useState("");
  const [note, setNote] = useState("");
  const [photo, setPhoto] = useState(null);      // { itemId, url }
  const fileRef = useRef(null);
  const photoFor = useRef("");

  useEffect(() => () => { if (photo?.url) URL.revokeObjectURL(photo.url); }, [photo]);

  const locked = readOnly || run.locked;
  const state = STATE[run.state] || STATE.open;

  const act = async (itemId, fn) => {
    setBusy(itemId);
    try { onChange(await fn()); }
    catch (e) { toast(checklistError(e), "error"); }
    finally { setBusy(""); }
  };

  const toggle = it => {
    if (!it.done && it.photoRequired && !it.photo) { pickPhoto(it.id); return; }
    act(it.id, () => staffChecklistService.setItem(run.id, it.id, { done: !it.done }));
  };

  const saveNote = itemId => act(itemId, async () => {
    const r = await staffChecklistService.setItem(run.id, itemId, { note });
    setNoteFor("");
    return r;
  });

  const pickPhoto = itemId => { photoFor.current = itemId; fileRef.current?.click(); };
  const onFile = e => {
    const file = e.target.files?.[0];
    e.target.value = "";
    const itemId = photoFor.current;
    if (!file || !itemId) return;
    if (file.size > MAX_PHOTO_BYTES) { toast("The photo is too large. The limit is 5 MB.", "error"); return; }
    act(itemId, async () => {
      const r = await staffChecklistService.uploadPhoto(run.id, itemId, file);
      const it = r.items.find(i => i.id === itemId);
      // A photo item is ticked as soon as its photo is in.
      return it && !it.done ? staffChecklistService.setItem(run.id, itemId, { done: true }) : r;
    });
  };

  const viewPhoto = async itemId => {
    try {
      const url = await staffChecklistService.photoUrl(run.id, itemId);
      setPhoto(p => { if (p?.url) URL.revokeObjectURL(p.url); return { itemId, url }; });
    } catch (e) { toast(checklistError(e, "Could not open the photo."), "error"); }
  };

  return (
    <section style={panel}>
      <header style={{ display: "flex", alignItems: "flex-start", gap: 10, marginBottom: 10 }}>
        <span aria-hidden="true" style={{ fontSize: 20, lineHeight: "24px" }}>{KIND_EMOJI[run.kind] || "📋"}</span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <strong style={{ fontSize: 15, color: "var(--yd-charcoal)" }}>{run.title}</strong>
            <Badge variant={state.variant} dot>{state.label}</Badge>
            {run.className && <span style={muted}>{run.className}</span>}
          </div>
          <div style={muted}>
            {dueText(run)} · {run.doneCount} of {run.total} done
            {(showPeople || run.subject) && <> · {peopleText(run)}</>}
            {run.completedAt && <> · finished {fmtWhen(run.completedAt)}</>}
          </div>
        </div>
      </header>

      <div style={bar}><div style={{ ...barFill, width: `${run.total ? (run.doneCount / run.total) * 100 : 0}%`, background: state.color }} /></div>

      <ul style={{ listStyle: "none", margin: 0, padding: 0 }}>
        {run.items.map(it => (
          <li key={it.id} style={row}>
            <button
              type="button" onClick={() => toggle(it)} disabled={locked || busy === it.id}
              aria-pressed={it.done} aria-label={`${it.done ? "Untick" : "Tick"} ${it.text}`}
              style={{ ...box, ...(it.done ? boxOn : {}), cursor: locked ? "default" : "pointer" }}
            >
              {it.done && <Check size={14} strokeWidth={3} />}
            </button>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 14, color: "var(--yd-charcoal)", textDecoration: it.done ? "line-through" : "none", opacity: it.done ? 0.75 : 1 }}>
                {it.text}
                {it.photoRequired && !it.photo && <span style={{ ...muted, marginLeft: 6 }}>· photo needed</span>}
              </div>
              {it.done && <div style={muted}>{it.doneByName} · {fmtWhen(it.doneAt)}</div>}
              {it.note && noteFor !== it.id && <div style={{ ...muted, fontStyle: "italic" }}>“{it.note}”</div>}
              {noteFor === it.id && (
                <div style={{ display: "flex", gap: 6, marginTop: 6 }}>
                  <input className="yd-input" style={{ flex: 1 }} value={note} maxLength={200} autoFocus
                    placeholder="Add a note" onChange={e => setNote(e.target.value)}
                    onKeyDown={e => { if (e.key === "Enter") saveNote(it.id); if (e.key === "Escape") setNoteFor(""); }} />
                  <Button size="sm" variant="primary" loading={busy === it.id} onClick={() => saveNote(it.id)}>Save</Button>
                  <Button size="sm" variant="ghost" onClick={() => setNoteFor("")}>Cancel</Button>
                </div>
              )}
              {photo?.itemId === it.id && (
                <img src={photo.url} alt={`Photo for ${it.text}`} style={{ marginTop: 8, maxWidth: 260, maxHeight: 200, borderRadius: 8, border: "1px solid var(--yd-border)" }} />
              )}
            </div>
            <div style={{ display: "flex", gap: 2 }}>
              {it.photo && (
                <Button size="xs" variant="ghost" aria-label="View photo" onClick={() => (photo?.itemId === it.id ? setPhoto(null) : viewPhoto(it.id))}>
                  <ImageIcon size={15} />
                </Button>
              )}
              {!locked && (
                <>
                  <Button size="xs" variant="ghost" aria-label={it.photo ? "Replace photo" : "Add photo"} onClick={() => pickPhoto(it.id)}><Camera size={15} /></Button>
                  <Button size="xs" variant="ghost" aria-label="Note" onClick={() => { setNote(it.note || ""); setNoteFor(it.id); }}><MessageSquare size={15} /></Button>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
      {run.locked && <p style={{ ...muted, marginTop: 8 }}>This list was missed and is now closed.</p>}
      <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" capture="environment" hidden onChange={onFile} />
    </section>
  );
}

const muted  = { color: "var(--yd-text-muted)", fontSize: 12 };
const panel  = { border: "1px solid var(--yd-border)", borderRadius: 12, padding: 14, background: "var(--yd-surface)" };
const bar    = { height: 4, borderRadius: 4, background: "var(--yd-border)", overflow: "hidden", marginBottom: 6 };
const barFill = { height: "100%", borderRadius: 4, transition: "width .2s" };
const row    = { display: "flex", alignItems: "flex-start", gap: 10, padding: "9px 0", borderTop: "1px solid var(--yd-border)" };
const box    = { width: 22, height: 22, flex: "0 0 auto", marginTop: 1, borderRadius: 6, border: "2px solid var(--yd-border-strong, #CBD5E1)",
  background: "var(--yd-surface)", display: "grid", placeItems: "center", color: "#fff", padding: 0 };
const boxOn  = { background: "var(--yd-success)", borderColor: "var(--yd-success)" };
