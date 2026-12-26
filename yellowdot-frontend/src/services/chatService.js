/**
 * chatService.js — Parent Chat API client (staff)
 * Uses the shared axios `api` instance so the Firebase token is attached.
 */
import { api } from "./authService";

const get  = (url, params) => api.get(url, { params }).then(r => r.data);
const post = (url, data)   => api.post(url, data).then(r => r.data);
const enc  = encodeURIComponent;

const chatService = {
  /** The school's conversations, newest first: { threads }. */
  getThreads: () => get("/api/chat/threads"),
  /**
   * One child's conversation: { thread, student, messages, hasMore }. Marks it read.
   * `before` pages back; `since` returns { unchanged: true } when nothing is new.
   */
  getThread:  (studentId, { before, since } = {}) =>
    get(`/api/chat/threads/${enc(studentId)}`, { ...(before ? { before } : {}), ...(since ? { since } : {}) }),
  /** Reply, or start a conversation: { text?, photo? } */
  send:       (studentId, payload) => post(`/api/chat/threads/${enc(studentId)}/messages`, payload),
  getPhoto:   (messageId) => get(`/api/chat/messages/${enc(messageId)}/photo`),
};

export default chatService;
