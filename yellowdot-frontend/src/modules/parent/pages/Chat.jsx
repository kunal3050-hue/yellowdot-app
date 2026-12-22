/**
 * Chat.jsx — Parent Module · Messages
 * ────────────────────────────────────────────────────────────────────────────
 * One conversation per child with the centre. Whoever answers (a teacher or
 * the principal) is named on each reply. Text and photos.
 *
 * Reads and writes /api/parent/chat* (ownership-scoped). Polls while open;
 * a poll with nothing new costs the server one read. Theme tokens only.
 */
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useActiveChild } from "../contexts/ActiveChildContext";
import { getChat, sendChatMessage, getChatPhoto } from "../services/parentService";
import { colors, spacing, radius, shadows, typography, layout } from "../theme";
import { shrinkPhoto } from "../../../utils/shrinkPhoto";
import { chatTime, fetchNewPhotos, mergeMessages, staffRoleLabel, withDayDividers } from "../../../utils/chatFormat";
import { useTranslation } from "react-i18next";
import i18n from "../../../i18n";
import { displayLocale } from "../../../i18n/format";
import { labelFor } from "../../../i18n/values";

const POLL_MS = 8000;
const DOCK_RAISE = 24;
const MAX_TEXT = 2000;
const errorText = (e, fallback) => e?.response?.data?.error || e?.message || fallback;

function Bubble({ m, mine, photo, onPhoto, seen }) {
  const { t } = useTranslation("parent");
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: mine ? "flex-end" : "flex-start" }}>
      {!mine && (
        <span style={{ fontSize: 12, color: colors.text.muted, margin: `0 ${spacing.sm}px 2px`, fontWeight: 600 }}>
          {m.senderName || i18n.t("parent:chat.centre")}{m.senderRole ? ` · ${labelFor("staffRole", m.senderRole, staffRoleLabel(m.senderRole))}` : ""}
        </span>
      )}
      <div style={{
        maxWidth: "82%", padding: m.hasPhoto && !m.text ? 4 : `${spacing.sm}px ${spacing.md}px`,
        borderRadius: 18, borderBottomRightRadius: mine ? 6 : 18, borderBottomLeftRadius: mine ? 18 : 6,
        background: mine ? colors.yellow100 : colors.surface.card,
        border: `1px solid ${mine ? colors.yellow300 : colors.surface.border}`,
        color: colors.text.primary, boxShadow: mine ? "none" : shadows.card,
      }}>
        {m.hasPhoto && (
          <button type="button" onClick={() => photo && onPhoto(photo)} aria-label={t("chat.openPhoto")} style={{
            display: "block", padding: 0, border: "none", background: colors.gray100, borderRadius: 14,
            cursor: photo ? "zoom-in" : "default", overflow: "hidden", marginBottom: m.text ? spacing.xs : 0,
          }}>
            {photo
              ? <img src={photo} alt={t("chat.photoAlt")} style={{ display: "block", maxWidth: 240, maxHeight: 240, objectFit: "cover" }} />
              : <div style={{ width: 200, height: 140, display: "flex", alignItems: "center", justifyContent: "center", color: colors.text.muted, fontSize: 13 }}>📷 {t("common:actions.loading")}</div>}
          </button>
        )}
        {m.text && <div style={{ fontSize: 15, lineHeight: 1.4, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{m.text}</div>}
      </div>
      <span style={{ fontSize: 11, color: colors.text.faint, margin: `2px ${spacing.sm}px 0` }}>
        {chatTime(m.createdAt, displayLocale())}{seen ? ` · ${t("chat.seen")}` : ""}
      </span>
    </div>
  );
}

// Keyed by child: switching child starts the conversation screen afresh.
export default function Chat() {
  const { activeId } = useActiveChild();
  return <ChildChat key={activeId || "none"} />;
}

function ChildChat() {
  const { t } = useTranslation("parent");
  const { activeId, setActiveId, activeChild, children, loading: childrenLoading } = useActiveChild();
  const [params, setParams] = useSearchParams();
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
  const lastAt   = useRef("");
  const stickBottom = useRef(true);
  const fileRef  = useRef(null);

  // A push opens /parent-chat?child=YD001: show that child.
  useEffect(() => {
    const wanted = params.get("child");
    if (wanted && children.some(c => c.studentId === wanted) && wanted !== activeId) setActiveId(wanted);
    if (wanted) { params.delete("child"); setParams(params, { replace: true }); }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once children are known
  }, [children]);

  const load = useCallback(async ({ poll = false } = {}) => {
    if (!activeId) return;
    try {
      const data = await getChat(activeId, poll && lastAt.current ? { since: lastAt.current } : {});
      if (data.unchanged) { if (data.thread) setThread(data.thread); return; }
      setThread(data.thread);
      lastAt.current = data.thread?.lastMessageAt || "";
      setMessages(prev => (poll ? mergeMessages(prev, data.messages) : data.messages));
      if (!poll) setHasMore(!!data.hasMore);
      setError("");
    } catch (e) {
      if (!poll) setError(errorText(e, i18n.t("parent:chat.loadFailed")));
    } finally {
      if (!poll) setLoading(false);
    }
  }, [activeId]);

  useEffect(() => {
    load();
    const id = setInterval(() => { if (document.visibilityState === "visible") load({ poll: true }); }, POLL_MS);
    return () => clearInterval(id);
  }, [load]);

  // Fetch each photo once.
  const requested = useRef(new Set());
  useEffect(() => {
    fetchNewPhotos(messages, requested.current, getChatPhoto, (id, src) => setPhotos(p => ({ ...p, [id]: src })));
  }, [messages]);

  // Follow new messages, unless the parent has scrolled up to read older ones.
  useLayoutEffect(() => {
    if (stickBottom.current) window.scrollTo(0, document.documentElement.scrollHeight);
  }, [messages, photos]);
  useEffect(() => {
    const onScroll = () => {
      const fromBottom = document.documentElement.scrollHeight - window.innerHeight - window.scrollY;
      stickBottom.current = fromBottom < 160;
    };
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  async function loadOlder() {
    if (!messages.length) return;
    const before = messages[0].createdAt;
    const height = document.documentElement.scrollHeight;
    try {
      const data = await getChat(activeId, { before });
      stickBottom.current = false;
      setMessages(prev => mergeMessages(data.messages, prev));
      setHasMore(!!data.hasMore);
      // Keep the reader where they were.
      requestAnimationFrame(() => window.scrollTo(0, document.documentElement.scrollHeight - height + window.scrollY));
    } catch (e) { setError(errorText(e, t("chat.olderFailed"))); }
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
      const { message } = await sendChatMessage({ studentId: activeId, text: body, photo: photo || undefined });
      if (photo) setPhotos(p => ({ ...p, [message.id]: photo }));
      stickBottom.current = true;
      setMessages(prev => mergeMessages(prev, [message]));
      lastAt.current = message.createdAt;
      setThread(t => ({ ...(t || {}), lastMessageAt: message.createdAt }));
      setText(""); setPhoto("");
    } catch (err) {
      setError(errorText(err, t("chat.sendFailed")));
    } finally {
      setSending(false);
    }
  }

  const childName = activeChild?.studentName ? activeChild.studentName.split(" ")[0] : t("medication.yourChild");
  const myLastId = [...messages].reverse().find(m => m.side === "parent")?.id;
  const staffReadAt = thread?.staffReadAt || "";

  return (
    <div style={{ padding: spacing.lg, paddingBottom: 200, display: "flex", flexDirection: "column", gap: spacing.md }}>
      <header style={{ padding: `${spacing.xs}px ${spacing.xs}px 0` }}>
        <h1 style={{ ...typography.h1, color: colors.text.primary, margin: 0 }}>{t("chat.title")}</h1>
        <p style={{ ...typography.caption, color: colors.text.muted, margin: `${spacing.xs}px 0 0` }}>
          {t("chat.subtitle", { name: childName })} 💬
        </p>
      </header>

      {children.length > 1 && (
        <div style={{ display: "flex", gap: spacing.xs, flexWrap: "wrap" }}>
          {children.map(c => {
            const sel = c.studentId === activeId;
            return (
              <button key={c.studentId} onClick={() => setActiveId(c.studentId)} style={{
                padding: `${spacing.xs}px ${spacing.md}px`, borderRadius: radius.pill, cursor: "pointer", fontSize: 14,
                border: `1.5px solid ${sel ? colors.yellow500 : colors.surface.border}`,
                background: sel ? colors.yellow100 : colors.surface.card,
                color: sel ? colors.text.onYellow : colors.text.secondary, fontWeight: sel ? 700 : 500,
              }}>{(c.studentName || c.studentId).split(" ")[0]}</button>
            );
          })}
        </div>
      )}

      {error && (
        <div role="alert" style={{ padding: spacing.md, borderRadius: radius.lg, background: colors.dangerSoft, border: `1px solid ${colors.dangerBorder}`, color: colors.dangerStrong, fontSize: 14 }}>
          {error}
        </div>
      )}

      {(loading || childrenLoading) && !messages.length ? (
        <div style={{ height: 120, borderRadius: radius.card, background: colors.gray100 }} />
      ) : messages.length === 0 ? (
        <div style={{ textAlign: "center", padding: `${spacing.xl}px ${spacing.lg}px`, color: colors.text.muted }}>
          <div style={{ fontSize: 40 }}>👋</div>
          <p style={{ ...typography.body, margin: `${spacing.sm}px 0 0` }}>
            {t("chat.empty", { name: childName })}
          </p>
        </div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: spacing.sm }}>
          {hasMore && (
            <button type="button" onClick={loadOlder} style={{
              alignSelf: "center", background: colors.surface.raised, border: `1px solid ${colors.surface.border}`,
              borderRadius: radius.pill, padding: `${spacing.xs}px ${spacing.md}px`, fontSize: 13, color: colors.text.secondary, cursor: "pointer",
            }}>{t("chat.showEarlier")}</button>
          )}
          {withDayDividers(messages, new Date(), { locale: displayLocale(), today: t("common:time.today"), yesterday: t("common:time.yesterday") }).map(({ m, divider }) => {
            const mine = m.side === "parent";
            return (
              <div key={m.id}>
                {divider && (
                  <div style={{ textAlign: "center", margin: `${spacing.sm}px 0`, fontSize: 12, color: colors.text.muted, fontWeight: 600 }}>{divider}</div>
                )}
                <Bubble m={m} mine={mine} photo={photos[m.id]} onPhoto={setViewing}
                  seen={mine && m.id === myLastId && staffReadAt >= m.createdAt} />
              </div>
            );
          })}
        </div>
      )}

      {/* Composer: fixed above the dock */}
      <form onSubmit={send} style={{
        position: "fixed", left: 0, right: 0, zIndex: 40,
        // Clear the floating dock (ParentLayout): it sits spacing.md above the
        // bottom and its raised Daily Care button rises 24px above its top.
        bottom: `calc(${layout.safeBottom} + ${spacing.md + layout.dockHeight + DOCK_RAISE + spacing.xs}px)`,
        background: colors.surface.backgroundTranslucent, backdropFilter: "blur(12px)", WebkitBackdropFilter: "blur(12px)",
        borderTop: `1px solid ${colors.surface.border}`, padding: `${spacing.sm}px ${spacing.md}px`,
      }}>
        <div style={{ maxWidth: layout.contentMax, margin: "0 auto" }}>
          {photo && (
            <div style={{ display: "flex", alignItems: "center", gap: spacing.sm, marginBottom: spacing.xs }}>
              <img src={photo} alt={t("chat.photoToSend")} style={{ width: 52, height: 52, objectFit: "cover", borderRadius: radius.sm }} />
              <button type="button" onClick={() => setPhoto("")} style={{ background: "none", border: "none", color: colors.dangerStrong, fontWeight: 600, fontSize: 13, cursor: "pointer" }}>{t("medication.remove")}</button>
            </div>
          )}
          <div style={{ display: "flex", alignItems: "flex-end", gap: spacing.xs }}>
            <input ref={fileRef} type="file" accept="image/*" onChange={pickPhoto} style={{ display: "none" }} />
            <button type="button" onClick={() => fileRef.current?.click()} aria-label={t("chat.addPhoto")} disabled={!activeId} style={{
              width: 44, height: 44, flexShrink: 0, borderRadius: radius.pill, border: `1px solid ${colors.surface.border}`,
              background: colors.surface.card, fontSize: 18, cursor: "pointer",
            }}>📷</button>
            <textarea
              value={text} onChange={e => setText(e.target.value.slice(0, MAX_TEXT))} rows={1} placeholder={t("chat.placeholder")}
              aria-label={t("chat.message")}
              onKeyDown={e => { if (e.key === "Enter" && !e.shiftKey && window.matchMedia("(pointer: fine)").matches) send(e); }}
              style={{
                flex: 1, minHeight: 44, maxHeight: 120, resize: "none", padding: `10px ${spacing.md}px`,
                borderRadius: 22, border: `1px solid ${colors.surface.borderStrong}`, fontSize: 15, fontFamily: "inherit",
                background: colors.surface.card, color: colors.text.primary, outline: "none", boxSizing: "border-box",
              }}
            />
            <button type="submit" disabled={sending || (!text.trim() && !photo) || !activeId} aria-label={t("chat.send")} style={{
              height: 44, padding: `0 ${spacing.md}px`, flexShrink: 0, borderRadius: radius.pill, border: "none", fontWeight: 700, fontSize: 15,
              background: sending || (!text.trim() && !photo) ? colors.gray200 : colors.brand.primary,
              color: sending || (!text.trim() && !photo) ? colors.text.muted : colors.brand.onPrimary,
              cursor: sending ? "default" : "pointer",
            }}>{sending ? "…" : t("chat.send")}</button>
          </div>
        </div>
      </form>

      {viewing && (
        <div role="dialog" aria-label={t("chat.photo")} onClick={() => setViewing("")} style={{
          position: "fixed", inset: 0, zIndex: 100, background: colors.surface.scrim,
          display: "flex", alignItems: "center", justifyContent: "center", padding: spacing.lg, cursor: "zoom-out",
        }}>
          <img src={viewing} alt={t("chat.photoAlt")} style={{ maxWidth: "100%", maxHeight: "100%", borderRadius: radius.lg }} />
        </div>
      )}
    </div>
  );
}
