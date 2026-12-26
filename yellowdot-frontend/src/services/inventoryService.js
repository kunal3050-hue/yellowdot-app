/**
 * inventoryService.js — Inventory & School Store API client (desktop only)
 * Uses the shared axios `api` instance so the Firebase token is attached.
 */
import { api } from "./authService";

const B = "/api/inventory";

async function download(url, params, fallbackName) {
  const res = await api.get(url, { params, responseType: "blob" });
  const named = /filename="([^"]+)"/.exec(res.headers?.["content-disposition"] || "");
  const href = URL.createObjectURL(res.data);
  const a = document.createElement("a");
  a.href = href;
  a.download = named ? named[1] : fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(href), 10_000);
}

const inventoryService = {
  /** { itemCategories, units, assetCategories, conditions, outReasons, paymentModes, can } */
  meta:     ()         => api.get(`${B}/meta`).then(r => r.data),
  overview: ()         => api.get(`${B}/overview`).then(r => r.data.overview),

  items:      ()         => api.get(`${B}/items`).then(r => r.data.items),
  createItem: data       => api.post(`${B}/items`, data).then(r => r.data.item),
  updateItem: (id, data) => api.put(`${B}/items/${id}`, data).then(r => r.data.item),
  removeItem: id         => api.delete(`${B}/items/${id}`).then(r => r.data),
  stockIn:    (id, data) => api.post(`${B}/items/${id}/stock-in`, data).then(r => r.data.item),
  stockOut:   (id, data) => api.post(`${B}/items/${id}/stock-out`, data).then(r => r.data.item),
  count:      (id, data) => api.post(`${B}/items/${id}/count`, data).then(r => r.data.item),

  movements:  params     => api.get(`${B}/movements`, { params }).then(r => r.data.movements),

  assets:      ()         => api.get(`${B}/assets`).then(r => r.data.assets),
  createAsset: data       => api.post(`${B}/assets`, data).then(r => r.data.asset),
  updateAsset: (id, data) => api.put(`${B}/assets/${id}`, data).then(r => r.data.asset),
  removeAsset: id         => api.delete(`${B}/assets/${id}`).then(r => r.data),

  orders:   status            => api.get(`${B}/orders`, { params: status ? { status } : {} }).then(r => r.data.orders),
  paid:     (id, paymentMode) => api.post(`${B}/orders/${id}/paid`, { paymentMode }).then(r => r.data.order),
  unpaid:   id                => api.post(`${B}/orders/${id}/unpaid`).then(r => r.data.order),
  handOver: id                => api.post(`${B}/orders/${id}/hand-over`).then(r => r.data.order),
  cancel:   (id, reason)      => api.post(`${B}/orders/${id}/cancel`, { reason }).then(r => r.data.order),

  downloadItems:     ()     => download(`${B}/items/export`, {}, "inventory-items.csv"),
  downloadMovements: params => download(`${B}/movements/export`, params, "stock-history.csv"),
  downloadAssets:    ()     => download(`${B}/assets/export`, {}, "asset-register.csv"),
};

export async function inventoryError(e, fallback = "Something went wrong. Try again.") {
  const data = e?.response?.data;
  if (data instanceof Blob) {
    try { return JSON.parse(await data.text()).error || fallback; } catch { return fallback; }
  }
  return data?.error || fallback;
}

export default inventoryService;
