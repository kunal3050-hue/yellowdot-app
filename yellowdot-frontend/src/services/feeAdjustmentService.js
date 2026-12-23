/**
 * feeAdjustmentService.js — Discounts, Late Fees, Refunds & GST API client (desktop only)
 * Uses the shared axios `api` instance so the Firebase token is attached.
 */
import { api } from "./authService";

const B = "/api/fee-adjustments";
const data = r => r.data.data;

const feeAdjustmentService = {
  /** { feeTypes, gstFeeTypes, gstRates, payoutModes, refundStatuses, abilities } */
  meta:          ()           => api.get(`${B}/meta`).then(r => r.data),
  settings:      ()           => api.get(`${B}/settings`).then(data),
  saveSettings:  body         => api.put(`${B}/settings`, body).then(data),
  siblingRules:  ()           => api.get(`${B}/sibling-rules`).then(data),
  saveSiblingRules: rules     => api.put(`${B}/sibling-rules`, { rules }).then(data),
  students:      ()           => api.get(`${B}/students`).then(data),

  concessions:   params       => api.get(`${B}/concessions`, { params }).then(data),
  addConcession: body         => api.post(`${B}/concessions`, body).then(data),
  saveConcession: (id, body)  => api.put(`${B}/concessions/${id}`, body).then(data),

  discountInvoice: (id, body) => api.post(`${B}/invoices/${id}/discount`, body).then(data),
  waiveLateFee:  (id, reason) => api.post(`${B}/invoices/${id}/waive-late-fee`, { reason }).then(data),
  lateFees:      ()           => api.get(`${B}/late-fees`).then(data),
  runLateFees:   ()           => api.post(`${B}/late-fees/run`).then(data),

  payments:      q            => api.get(`${B}/payments`, { params: { q } }).then(data),
  refundable:    paymentId    => api.get(`${B}/payments/${paymentId}/refundable`).then(data),
  refunds:       params       => api.get(`${B}/refunds`, { params }).then(r => ({ list: r.data.data, summary: r.data.summary })),
  requestRefund: body         => api.post(`${B}/refunds`, body).then(data),
  approveRefund: id           => api.post(`${B}/refunds/${id}/approve`).then(data),
  rejectRefund:  (id, reason) => api.post(`${B}/refunds/${id}/reject`, { reason }).then(data),
  payRefund:     (id, body)   => api.post(`${B}/refunds/${id}/pay`, body).then(data),

  gst:           month        => api.get(`${B}/gst`, { params: { month } }).then(data),
  async downloadGst(month) {
    const res = await api.get(`${B}/gst/export`, { params: { month }, responseType: "blob", timeout: 60_000 });
    const url = URL.createObjectURL(res.data);
    const a = document.createElement("a");
    a.href = url;
    a.download = `gst-${month}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  },
};

/** The server's reason, or a plain fallback (a failed download's body is a Blob). */
export async function feeAdjError(e, fallback = "Something went wrong. Try again.") {
  const d = e?.response?.data;
  if (d instanceof Blob) {
    try { return JSON.parse(await d.text()).error || fallback; } catch { return fallback; }
  }
  return d?.error || fallback;
}

/** Labels for the fee types, including the late fee. */
export const FEE_TYPE_LABELS = {
  tuition: "Tuition", admission: "Admission", daycare: "Daycare", transport: "Transport",
  activity: "Activity", meals: "Meals", other: "Other", late_fee: "Late fee",
};

export const PAYOUT_LABELS = { cash: "Cash", upi: "UPI", bank_transfer: "Bank transfer", cheque: "Cheque", other: "Other" };

export default feeAdjustmentService;
