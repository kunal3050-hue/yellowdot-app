/**
 * HqCurriculum.jsx — Franchise head office · shared curriculum
 * The Lesson Plans page working on head office's own plans, plus sending them
 * to schools. A school gets a copy; sending again replaces only a copy that
 * is waiting, never a plan a teacher already uses.
 */
import { useCallback, useEffect, useState } from "react";
import { Send } from "lucide-react";
import { Button, Badge, Modal, useToast } from "../../components/ui";
import { curriculum } from "../../services/franchiseService";
import { reportError } from "../../services/reportCenterService";
import { muted } from "../reportCenter/reportUtils";
import LessonPlans from "../lessonPlans/LessonPlans";
import { fmtWhen } from "../lessonPlans/lessonMeta";

export default function HqCurriculum() {
  const [data, setData] = useState(null);
  const [item, setItem] = useState(null);       // { kind, id, title } being sent
  const { show } = useToast();

  const load = useCallback(async () => {
    try { setData(await curriculum.sent()); }
    catch (e) { show(await reportError(e, "Could not load your schools."), "error"); }
  }, [show]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const renderSend = ({ unsaved, ...it }) => {
    const n = data?.sent[it.id]?.length || 0;
    return (
      <>
        {unsaved ? <span style={muted}>Save your changes before sending</span>
          : n > 0 && <span style={{ ...muted, alignSelf: "center" }}>Sent to {n} {n === 1 ? "school" : "schools"}</span>}
        <Button size="sm" variant="outline" leftIcon={<Send size={14} />} disabled={!data || !!unsaved} onClick={() => setItem(it)}>Send to schools</Button>
      </>
    );
  };

  return (
    <>
      <LessonPlans api={curriculum} renderSend={renderSend} />
      {item && <SendDialog key={item.id} item={item} data={data} onClose={() => setItem(null)}
        onSent={n => { setItem(null); show(`Sent to ${n} ${n === 1 ? "school" : "schools"}.`, "success"); load(); }} />}
    </>
  );
}

function SendDialog({ item, data, onClose, onSent }) {
  const before = Object.fromEntries((data.sent[item.id] || []).map(s => [s.schoolId, s]));
  const [picked, setPicked] = useState(() => data.schools.map(s => s.schoolId));
  const [busy, setBusy] = useState(false);
  const { show } = useToast();
  const all = picked.length === data.schools.length;

  async function send() {
    setBusy(true);
    try { onSent((await curriculum.send(item.kind, item.id, picked)).sent); }
    catch (e) { show(await reportError(e, "Could not send it."), "error"); setBusy(false); }
  }
  const row = { display: "flex", alignItems: "center", gap: 10, padding: "10px 0", borderTop: "1px solid var(--yd-border)", fontSize: 14 };

  return (
    <Modal isOpen onClose={() => !busy && onClose()} title="Send to schools"
      footer={<div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
        <Button variant="ghost" onClick={onClose} disabled={busy}>Cancel</Button>
        <Button variant="primary" loading={busy} disabled={!picked.length} onClick={send}>Send to {picked.length}</Button>
      </div>}>
      <p style={{ margin: "0 0 4px", fontWeight: 600 }}>{item.title}</p>
      <p style={{ ...muted, margin: "0 0 12px" }}>Each school gets its own copy in Lesson Plans. Plans their teachers already use do not change.</p>
      {data.schools.length === 0 && <p style={{ fontSize: 14 }}>No schools are linked to your head office yet.</p>}
      {data.schools.length > 1 && (
        <label style={{ ...row, borderTop: "none", fontWeight: 600 }}>
          <input type="checkbox" checked={all} onChange={() => setPicked(all ? [] : data.schools.map(s => s.schoolId))} /> All schools
        </label>
      )}
      {data.schools.map(s => {
        const b = before[s.schoolId];
        return (
          <label key={s.schoolId} style={row}>
            <input type="checkbox" checked={picked.includes(s.schoolId)}
              onChange={() => setPicked(l => (l.includes(s.schoolId) ? l.filter(x => x !== s.schoolId) : [...l, s.schoolId]))} />
            <span style={{ flex: 1 }}>{s.name}</span>
            {b && <><span style={muted}>sent {fmtWhen(b.sentAt)}</span><Badge variant={b.usedAt ? "success" : "neutral"}>{b.usedAt ? "Used" : "Not used yet"}</Badge></>}
          </label>
        );
      })}
    </Modal>
  );
}
