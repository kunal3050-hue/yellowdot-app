/**
 * useStaffChat.js — whether this person can open Parent Chat, and how many
 * conversations have a message from a parent they have not opened.
 *
 * The server reads every conversation to answer, so this asks less often than
 * the bell, and Parent Chat passes on the list it has already loaded.
 */
import { useAuth } from "../contexts/AuthContext";
import chatService from "../services/chatService";
import { createUnreadCounter } from "./unreadCounter";

const waiting = (threads = []) => threads.filter(t => t.unread && t.lastSide === "parent").length;

const counter = createUnreadCounter({
  fetchCount: () => chatService.getThreads().then(d => waiting(d.threads)),
  everyMs: 120_000,
});

/** Parent Chat's own list, so the dot clears as soon as a message is read. */
export const setChatThreads = threads => counter.set(waiting(threads));

export function useStaffChat() {
  const { user, role, can, planLocks } = useAuth();
  const hasChat = !!user?.userId && role !== "parent" && can("parent-chat")
    && !planLocks?.some(l => l.feature === "PARENT_CHAT");
  const unread = counter.use(hasChat ? `${user.schoolId}/${user.userId}` : null);
  return { hasChat, unread };
}
