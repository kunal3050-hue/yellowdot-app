/**
 * expenseService.js — Expense & Profit API client (desktop only)
 * Uses the shared axios `api` instance so the Firebase token is attached.
 */
import { api } from "./authService";

const E = "/api/expenses";
const P = "/api/profit";

async function saveBlob(res, fallbackName) {
  const named = /filename="([^"]+)"/.exec(res.headers?.["content-disposition"] || "");
  const url = URL.createObjectURL(res.data);
  const a = document.createElement("a");
  a.href = url;
  a.download = named ? named[1] : fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

const expenseService = {
  /** { categories, paymentModes, statuses, maxReceiptBytes, can: {create,edit,delete,approve,export}, me } */
  meta:    ()            => api.get(`${E}/meta`).then(r => r.data),
  list:    params        => api.get(E, { params }).then(r => r.data.expenses),
  summary: month         => api.get(`${E}/summary`, { params: { month } }).then(r => r.data.summary),
  get:     id            => api.get(`${E}/${id}`).then(r => r.data),
  create:  data          => api.post(E, data).then(r => r.data.expense),
  update:  (id, data)    => api.put(`${E}/${id}`, data).then(r => r.data.expense),
  remove:  id            => api.delete(`${E}/${id}`).then(r => r.data),
  approve: id            => api.post(`${E}/${id}/approve`).then(r => r.data.expense),
  reject:  (id, reason)  => api.post(`${E}/${id}/reject`, { reason }).then(r => r.data.expense),

  uploadReceipt: (id, file) => api.put(`${E}/${id}/receipt`, file, {
    headers: { "Content-Type": file.type || "application/octet-stream", "X-File-Name": encodeURIComponent(file.name || "receipt") },
    timeout: 60_000,
  }).then(r => r.data.expense),
  removeReceipt: id => api.delete(`${E}/${id}/receipt`).then(r => r.data.expense),
  /** Opens the receipt in a new tab (the file is private, so it is fetched with the token). */
  async openReceipt(id) {
    const tab = window.open("", "_blank");
    const res = await api.get(`${E}/${id}/receipt`, { responseType: "blob", timeout: 60_000 });
    const url = URL.createObjectURL(res.data);
    if (tab) tab.location.href = url; else window.location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  },

  profit: month                 => api.get(P, { params: { month } }).then(r => r.data.profit),
  trend:  (end, months = 12)    => api.get(`${P}/trend`, { params: { end, months } }).then(r => r.data.trend),

  downloadExpenses: async month => saveBlob(await api.get(`${E}/export`, { params: { month }, responseType: "blob", timeout: 60_000 }), `expenses-${month}.csv`),
  downloadProfit:   async (end, months = 12) => saveBlob(await api.get(`${P}/export`, { params: { end, months }, responseType: "blob", timeout: 60_000 }), `profit-${end}.csv`),
};

/** The server's reason, or a plain fallback (a failed download's body is a Blob). */
export async function expenseError(e, fallback = "Something went wrong. Try again.") {
  const data = e?.response?.data;
  if (data instanceof Blob) {
    try { return JSON.parse(await data.text()).error || fallback; } catch { return fallback; }
  }
  return data?.error || fallback;
}

export default expenseService;
