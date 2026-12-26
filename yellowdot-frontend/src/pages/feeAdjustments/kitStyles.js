/** kitStyles.js — constants shared by the Discounts, Late Fees, Refunds & GST tabs. */
import { FEE_TYPE_LABELS } from "../../services/feeAdjustmentService";

export const feeTypesText = (types) => (types && types.length ? types.map(t => FEE_TYPE_LABELS[t] || t).join(", ") : "All fees");

export const numInput = {
  padding: "7px 10px", border: "1px solid var(--yd-border)", borderRadius: 8,
  fontSize: 14, width: 110, background: "var(--yd-surface, #fff)", color: "var(--yd-charcoal)",
};

export const rowLabel = { fontSize: 13, fontWeight: 600, color: "var(--yd-charcoal)", minWidth: 150 };
