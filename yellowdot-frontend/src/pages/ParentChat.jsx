/**
 * ParentChat.jsx — Parent Chat (staff)
 * ─────────────────────────────────────────────────────────────────────
 * Each child has one conversation with the centre. Everyone holding the
 * Parent Chat module (teachers and the admin tier) sees every conversation
 * in the school and can reply; each reply carries its writer's name, so the
 * parent knows who answered. Staff can also start a conversation.
 *
 * Desktop: inbox on the left, conversation on the right. Phone: one at a time.
 * Polls while open; a poll with nothing new costs the server one read.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ArrowLeft, Camera, MessageCircle, Plus, RefreshCw, Search, Send, X } from "lucide-react";
import { useIsMobile } from "../hooks/useIsMobile";
import { useMobileFrame } from "../staffMobile/mobileFrame";
import { setChatThreads } from "../hooks/useStaffChat";
import { markChatAlertsSeen } from "../hooks/useStaffNotifications";
import { PageShell, PageHeader, Button, Modal } from "../components/ui";
import chatService from "../services/chatService";
import { getStudents } from "../services/studentService";
import { shrinkPhoto } from "../utils/shrinkPhoto";
import { chatTime, chatWhen, fetchNewPhotos, mergeMessages, staffRoleLabel, withDayDividers } from "../utils/chatFormat";

/** Height left by the staff phone app's top bar and bottom dock (measured, Dec 2026). */
const FRAME_HEIGHT = "calc(100dvh - 150px)";

const INBOX_POLL_MS  = 20_000;
const THREAD_POLL_MS = 8_000;
const MAX_TEXT = 2000;
const errorText = (e, fallback) => e?.response?.data?.error || fallback;

export default function ParentChat() {
  const isMobile = useIsMobile();
  // Inside the staff phone app, which already shows the title and a back button.
  const inFrame = !!useMobileFrame();
  const [params, setParams] = useSearchParams();
  const [threads, setThreads]   = useState([]);
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState("");
  const [filter, setFilter]     = useState("");
  const [unreadOnly, setUnreadOnly] = useState(false);
  const [picking, setPicking]   = useState(false);
  const openId = params.get("child") || "";

  const open = useCallback(id => {
    const next = new URLSearchParams(params);
    if (id) next.set("child", id); else next.delete("child");
    setParams(next, { replace: !id });
  }, [params, setParams]);

  const loadInbox = useCallback(async () => {
    try {
      const { threads: list = [] } = await chatService.getThreads();
      setThreads(list);
      setError("");
    } catch (e) {
      setError(errorText(e, "Could not load conversations."));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
    loadInbox();
    const id = setInterval(() => { if (document.visibilityState === "visible") loadInbox(); }, INBOX_POLL_MS);
    return () => clearInterval(id);
  }, [loadInbox]);

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return threads.filter(t =>
      (!unreadOnly || t.unread) &&
      (!q || `${t.studentName} ${t.class} ${t.lastSenderName}`.toLowerCase().includes(q)));
  }, [threads, filter, unreadOnly]);
  const unreadCount = threads.filter(t => t.unread).length;

  // Opening a conversation reads it: clear its dot here without waiting for the poll.
  const onRead = useCallback(studentId => {
    setThreads(list => list.map(t => (t.studentId === studentId ? { ...t, unread: false } : t)));
    markChatAlertsSeen(studentId);
  }, []);
  // The staff app's Chat button shows a dot from this same list.
  useEffect(() => { if (threads.length) setChatThreads(threads); }, [threads]);
  const onSent = useCallback(() => loadInbox(), [loadInbox]);

  const inbox = (
    <div style={{ display: "flex", flexDirection: "column", minHeight: 0, height: "100%" }}>
      <div style={{ display: "flex", gap: 8, padding: 12, borderBottom: "1px solid var(--yd-border)", alignItems: "center" }}>
        <div style={{ position: "relative", flex: 1 }}>
          <Search size={14} style={{ position: "absolute", left: 10, top: 11, color: "var(--yd-text-muted)" }} aria-hidden="true" />
          <input className="yd-input" placeholder="Search" value={filter} onChange={e => setFilter(e.target.value)}
            aria-label="Search conversations" style={{ paddingLeft: 30, width: "100%" }} />
        </div>
        {inFrame && (
          <button type="button" onClick={loadInbox} aria-label="Refresh" className="yd-close-btn" style={{ width: 34, height: 34, flexShrink: 0 }}>
            <RefreshCw size={15} aria-hidden="true" />
          </button>
        )}
        <Button size="sm" variant="primary" onClick={() => setPicking(true)} aria-label="New conversation"><Plus size={14} /> New</Button>
      </div>
      <label style={{ display: "flex", gap: 6, alignItems: "center", fontSize: 12, color: "var(--yd-text-soft)", padding: "8px 12px" }}>
        <input type="checkbox" checked={unreadOnly} onChange={e => setUnreadOnly(e.target.checked)} />
        Unread only{unreadCount ? ` (${unreadCount})` : ""}
      </label>
      <div style={{ overflowY: "auto", flex: 1 }}>
        {loading ? <p style={muted}>Loading…</p>
          : shown.length === 0 ? (
            <div style={{ ...muted, textAlign: "center", padding: 24 }}>
              {threads.length === 0 ? "No messages yet. When a parent writes, it appears here." : "No conversations match."}
            </div>
          )
          : shown.map(t => {
            const sel = t.studentId === openId;
            return (
              <button key={t.id} type="button" onClick={() => open(t.studentId)} style={{
                display: "flex", gap: 10, width: "100%", textAlign: "left", padding: "12px 14px", cursor: "pointer",
                border: "none", borderBottom: "1px solid var(--yd-border)",
                background: sel ? "var(--yd-yellow-pale)" : "transparent",
              }}>
                <Initial name={t.studentName} />
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8 }}>
                    <span style={{ fontWeight: t.unread ? 800 : 600, color: "var(--yd-charcoal)", fontSize: 14, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {t.studentName || t.studentId}
                      {t.class && <span style={{ fontWeight: 500, color: "var(--yd-text-muted)", fontSize: 12 }}> · {t.class}</span>}
                    </span>
                    <span style={{ fontSize: 11, color: t.unread ? "var(--yd-yellow-dark)" : "var(--yd-text-muted)", flexShrink: 0, fontWeight: t.unread ? 700 : 400 }}>
                      {chatWhen(t.lastMessageAt)}
                    </span>
                  </div>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, marginTop: 2 }}>
                    <span style={{ fontSize: 13, color: t.unread ? "var(--yd-charcoal)" : "var(--yd-text-soft)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {t.lastSide === "school" ? `${t.lastSenderName || "Centre"}: ` : ""}{t.lastText}
                    </span>
                    {t.unread && <span aria-label="Unread" style={{ width: 9, height: 9, borderRadius: 9, background: "var(--yd-yellow)", flexShrink: 0, marginTop: 4 }} />}
                  </div>
                </div>
              </button>
            );
          })}
      </div>
    </div>
  );

  const conversation = openId
    ? <Conversation key={openId} studentId={openId} onBack={isMobile ? () => open("") : null} onRead={onRead} onSent={onSent} />
    : (
      <div style={{ height: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8, color: "var(--yd-text-muted)" }}>
        <MessageCircle size={36} aria-hidden="true" />
        <span style={{ fontSize: 14 }}>Pick a conversation, or start a new one.</span>
      </div>
    );

  const errorLine = error && <div style={errorBox}>{error} <Button size="xs" variant="ghost" onClick={loadInbox}>Try again</Button></div>;
  const picker = picking && <StudentPicker onClose={() => setPicking(false)} onPick={id => { setPicking(false); open(id); }} />;

  // Staff phone app: no page header or card frame — the app bar already
  // titles the page, so the list and conversation fill the screen edge to edge.
  if (inFrame) {
    return (
      <div style={{ display: "flex", flexDirection: "column", height: FRAME_HEIGHT, background: "var(--yd-surface)" }}>
        {errorLine}
        <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>{openId ? conversation : inbox}</div>
        {picker}
      </div>
    );
  }

  return (
    <PageShell
      header={
        <PageHeader
          title="Parents Chat"
          tag="Communications"
          subtitle="Messages between parents and the centre"
          onRefresh={loadInbox}
        />
      }
    >
      {errorLine}
      <div style={{
        display: "grid", gridTemplateColumns: isMobile ? "1fr" : "minmax(280px, 360px) 1fr",
        height: isMobile ? "calc(100vh - 190px)" : "calc(100vh - 230px)", minHeight: 420,
        background: "var(--yd-surface)", border: "1px solid var(--yd-border)", borderRadius: 14, overflow: "hidden",
      }}>
        {(!isMobile || !openId) && <div style={{ borderRight: isMobile ? "none" : "1px solid var(--yd-border)", minHeight: 0 }}>{inbox}</div>}
        {(!isMobile || openId) && <div style={{ minHeight: 0, display: "flex", flexDirection: "column" }}>{conversation}</div>}
      </div>

      {picker}
    </PageShell>
  );
}

// ── One conversation ──────────────────────────────────────────────────

function Conversation({ studentId, onBack, onRead, onSent }) {
  const [student, setStudent]   = useState(null);
  const [thread, setThread]     = useState(null);
  const [messages, setMessages] = useState([]);
  const [hasMore, setHasMore]   = useState(false);
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState("");
  const [text, setText]         = useState("");
  const [photo, setPhoto]       = useState("");
  const [sending, setSending]   = useState(false);
  const [photos, setPhotos]     = useState({});
  const [viewing, setViewing]   = useState("");
  const lastAt = useRef("");
  const scroller = useRef(null);
  const stick = useRef(true);
  const fileRef = useRef(null);

  const load = useCallback(async ({ poll = false } = {}) => {
    try {
      const data = await chatService.getThread(studentId, poll && lastAt.current ? { since: lastAt.current } : {});
      if (data.student) setStudent(data.student);
      if (data.unchanged) { if (data.thread) setThread(data.thread); return; }
      setThread(data.thread);
      lastAt.current = data.thread?.lastMessageAt || "";
      setMessages(prev => (poll ? mergeMessages(prev, data.messages) : data.messages));
      if (!poll) setHasMore(!!data.hasMore);
      onRead(studentId);
      setError("");
    } catch (e) {
      if (!poll) setError(errorText(e, "Could not load this conversation."));
    } finally {
      if (!poll) setLoading(false);
    }
  }, [studentId, onRead]);

  useEffect(() => {
    load();
    const id = setInterval(() => { if (document.visibilityState === "visible") load({ poll: true }); }, THREAD_POLL_MS);
    return () => clearInterval(id);
  }, [load]);

  const requested = useRef(new Set());
  useEffect(() => {
    fetchNewPhotos(messages, requested.current, chatService.getPhoto, (id, src) => setPhotos(p => ({ ...p, [id]: src })));
  }, [messages]);

  useLayoutEffect(() => {
    const el = scroller.current;
    if (el && stick.current) el.scrollTop = el.scrollHeight;
  }, [messages, photos]);

  async function loadOlder() {
    const el = scroller.current;
    const height = el?.scrollHeight || 0;
    try {
      const data = await chatService.getThread(studentId, { before: messages[0].createdAt });
      stick.current = false;
      setMessages(prev => mergeMessages(data.messages, prev));
      setHasMore(!!data.hasMore);
      requestAnimationFrame(() => { if (el) el.scrollTop = el.scrollHeight - height; });
    } catch (e) { setError(errorText(e, "Could not load older messages.")); }
  }

  async function pickPhoto(e) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    try { setPhoto(await shrinkPhoto(file)); } catch (err) { setError(err.message); }
  }

  async function send(e) {
    e?.preventDefault();
    const body = text.trim();
    if ((!body && !photo) || sending) return;
    setSending(true); setError("");
    try {
      const { message } = await chatService.send(studentId, { text: body, photo: photo || undefined });
      if (photo) setPhotos(p => ({ ...p, [message.id]: photo }));
      stick.current = true;
      setMessages(prev => mergeMessages(prev, [message]));
      lastAt.current = message.createdAt;
      setText(""); setPhoto("");
      onSent();
    } catch (err) {
      setError(errorText(err, "Could not send. Please try again."));
    } finally {
      setSending(false);
    }
  }

  const parentReadAt = thread?.parentReadAt || "";
  const lastSchoolId = [...messages].reverse().find(m => m.side === "school")?.id;

  return (
    <>
      <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "12px 16px", borderBottom: "1px solid var(--yd-border)" }}>
        {onBack && <Button size="xs" variant="ghost" onClick={onBack} aria-label="Back to conversations"><ArrowLeft size={16} /></Button>}
        <Initial name={student?.studentName} />
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 700, color: "var(--yd-charcoal)" }}>{student?.studentName || studentId}</div>
          <div style={{ fontSize: 12, color: "var(--yd-text-muted)" }}>
            {student?.class ? `${student.class} · ` : ""}Parents and the centre
          </div>
        </div>
      </div>

      <div ref={scroller} onScroll={e => { const el = e.currentTarget; stick.current = el.scrollHeight - el.clientHeight - el.scrollTop < 120; }}
        style={{ flex: 1, overflowY: "auto", padding: 16, display: "flex", flexDirection: "column", gap: 8, background: "var(--yd-bg-sunken)" }}>
        {error && <div style={errorBox}>{error}</div>}
        {loading ? <p style={muted}>Loading…</p>
          : messages.length === 0 ? (
            <p style={{ ...muted, textAlign: "center", marginTop: 40 }}>
              No messages yet. Anything you send here goes to {student?.studentName ? `${student.studentName.split(" ")[0]}'s` : "the child's"} parents.
            </p>
          )
          : (
            <>
              {hasMore && <div style={{ textAlign: "center" }}><Button size="xs" variant="ghost" onClick={loadOlder}>Show earlier messages</Button></div>}
              {withDayDividers(messages).map(({ m, divider }) => {
                const ours = m.side === "school";
                const src = photos[m.id];
                return (
                  <div key={m.id}>
                    {divider && <div style={{ textAlign: "center", fontSize: 12, color: "var(--yd-text-muted)", fontWeight: 600, margin: "8px 0" }}>{divider}</div>}
                    <div style={{ display: "flex", flexDirection: "column", alignItems: ours ? "flex-end" : "flex-start" }}>
                      <span style={{ fontSize: 11, color: "var(--yd-text-muted)", margin: "0 6px 2px", fontWeight: 600 }}>
                        {ours ? `${m.senderName || "Staff"} · ${staffRoleLabel(m.senderRole)}` : `${m.senderName || "Parent"} · Parent`}
                      </span>
                      <div style={{
                        maxWidth: "75%", padding: m.hasPhoto && !m.text ? 4 : "8px 12px", borderRadius: 14,
                        borderBottomRightRadius: ours ? 4 : 14, borderBottomLeftRadius: ours ? 14 : 4,
                        background: ours ? "var(--yd-yellow-light)" : "var(--yd-surface)",
                        border: `1px solid ${ours ? "var(--yd-yellow-border)" : "var(--yd-border)"}`,
                        color: "var(--yd-charcoal)", fontSize: 14, lineHeight: 1.45,
                      }}>
                        {m.hasPhoto && (
                          <button type="button" onClick={() => src && setViewing(src)} aria-label="Open photo" style={{
                            display: "block", padding: 0, border: "none", borderRadius: 10, overflow: "hidden",
                            background: "var(--yd-bg-sunken)", cursor: src ? "zoom-in" : "default", marginBottom: m.text ? 6 : 0,
                          }}>
                            {src ? <img src={src} alt="Photo in the conversation" style={{ display: "block", maxWidth: 260, maxHeight: 260, objectFit: "cover" }} />
                              : <div style={{ width: 200, height: 130, display: "flex", alignItems: "center", justifyContent: "center", fontSize: 12, color: "var(--yd-text-muted)" }}>Loading photo…</div>}
                          </button>
                        )}
                        {m.text && <div style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{m.text}</div>}
                      </div>
                      <span style={{ fontSize: 11, color: "var(--yd-text-muted)", margin: "2px 6px 0" }}>
                        {chatTime(m.createdAt)}{ours && m.id === lastSchoolId && parentReadAt >= m.createdAt ? " · Seen by parent" : ""}
                      </span>
                    </div>
                  </div>
                );
              })}
            </>
          )}
      </div>

      <form onSubmit={send} style={{ borderTop: "1px solid var(--yd-border)", padding: 10, background: "var(--yd-surface)" }}>
        {photo && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 8 }}>
            <img src={photo} alt="Photo to send" style={{ width: 48, height: 48, objectFit: "cover", borderRadius: 8 }} />
            <Button type="button" size="xs" variant="ghost" onClick={() => setPhoto("")}><X size={12} /> Remove</Button>
          </div>
        )}
        <div style={{ display: "flex", gap: 8, alignItems: "flex-end" }}>
          <input ref={fileRef} type="file" accept="image/*" onChange={pickPhoto} style={{ display: "none" }} />
          <Button type="button" variant="ghost" onClick={() => fileRef.current?.click()} aria-label="Add a photo"><Camera size={16} /></Button>
          <textarea className="yd-input" rows={1} value={text} placeholder="Write a reply…" aria-label="Reply"
            onChange={e => setText(e.target.value.slice(0, MAX_TEXT))}
            onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey) send(e); }}
            style={{ flex: 1, resize: "none", minHeight: 40, maxHeight: 140, fontFamily: "inherit" }} />
          <Button type="submit" variant="primary" disabled={sending || (!text.trim() && !photo)} aria-label="Send">
            <Send size={14} /> {sending ? "Sending…" : "Send"}
          </Button>
        </div>
        <div style={{ fontSize: 11, color: "var(--yd-text-muted)", marginTop: 4 }}>
          Parents see your name on every reply. Enter to send, Shift+Enter for a new line.
        </div>
      </form>

      {viewing && (
        <Modal isOpen onClose={() => setViewing("")} title="Photo" size="wide">
          <img src={viewing} alt="Photo in the conversation" style={{ display: "block", maxWidth: "100%", margin: "0 auto", borderRadius: 8 }} />
        </Modal>
      )}
    </>
  );
}

// ── Start a conversation ──────────────────────────────────────────────

function StudentPicker({ onClose, onPick }) {
  const [students, setStudents] = useState(null);
  const [q, setQ] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    getStudents().then(list => setStudents(list || [])).catch(e => setError(errorText(e, "Could not load children.")));
  }, []);

  const shown = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (students || [])
      .filter(c => (c.status || "active") === "active")
      .filter(c => !s || `${c.studentName || c.name || ""} ${c.class || ""} ${c.studentId || ""}`.toLowerCase().includes(s))
      .slice(0, 50);
  }, [students, q]);

  return (
    <Modal isOpen onClose={onClose} title="Message a child's parents">
      <input className="yd-input" autoFocus placeholder="Search by name or class" value={q} onChange={e => setQ(e.target.value)}
        aria-label="Search children" style={{ width: "100%", marginBottom: 10 }} />
      {error && <div style={errorBox}>{error}</div>}
      {!students && !error ? <p style={muted}>Loading…</p> : (
        <div style={{ maxHeight: 360, overflowY: "auto", display: "flex", flexDirection: "column" }}>
          {shown.length === 0 && <p style={muted}>No children match.</p>}
          {shown.map(c => {
            const id = c.studentId || c.id;
            const name = c.studentName || c.name || id;
            return (
              <button key={id} type="button" onClick={() => onPick(id)} style={{
                display: "flex", alignItems: "center", gap: 10, padding: "8px 6px", border: "none",
                borderBottom: "1px solid var(--yd-border)", background: "transparent", cursor: "pointer", textAlign: "left",
              }}>
                <Initial name={name} />
                <span style={{ fontSize: 14, color: "var(--yd-charcoal)", fontWeight: 600 }}>
                  {name}{c.class && <span style={{ fontWeight: 400, color: "var(--yd-text-muted)", fontSize: 12 }}> · {c.class}</span>}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </Modal>
  );
}

function Initial({ name }) {
  return (
    <span aria-hidden="true" style={{
      width: 36, height: 36, borderRadius: 36, flexShrink: 0, display: "flex", alignItems: "center", justifyContent: "center",
      background: "var(--yd-yellow-light)", color: "var(--yd-yellow-dark)", fontWeight: 800, fontSize: 14,
    }}>{(name || "?").trim().charAt(0).toUpperCase()}</span>
  );
}

const muted = { fontSize: 13, color: "var(--yd-text-muted)", padding: "8px 12px", margin: 0 };
const errorBox = {
  background: "var(--yd-danger-soft)", border: "1px solid var(--yd-danger-border)", color: "var(--yd-danger)",
  borderRadius: 10, padding: "8px 12px", fontSize: 13, margin: "0 0 12px",
};
