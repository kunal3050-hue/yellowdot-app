/** staffNotificationService.js — the signed-in staff member's alerts. */
import { api } from "./authService";

const BASE = "/api/staff-notifications";

export const list        = async (limit) => (await api.get(BASE, { params: { limit } })).data.notifications || [];
export const unreadCount = async () => (await api.get(`${BASE}/unread-count`)).data.count ?? 0;
export const markRead    = (id) => api.patch(`${BASE}/${encodeURIComponent(id)}/read`);
export const markAllRead = () => api.patch(`${BASE}/read-all`);
/** This device gets urgent alerts as pushes (see StaffPushRegistrar). */
export const registerDevice = (token) => api.post(`${BASE}/fcm-token`, { token });

export default { list, unreadCount, markRead, markAllRead, registerDevice };
