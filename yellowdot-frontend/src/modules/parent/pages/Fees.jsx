/**
 * Fees.jsx — Parent Module · what we owe, and what we've paid
 * ──────────────────────────────────────────────────────────────────────
 * The screen that exists so a parent never has to ask a human "how much do I
 * owe" or "did you get my payment" — the PRD's fourth principle, and the one
 * the deleted implementation served least well.
 *
 * It answers in this order, because that is the order a parent cares about:
 *   1. One number: what is outstanding right now.
 *   2. How to pay it: the school's UPI QR, if they have set one up.
 *   3. Each bill, itemised, so "what is this ₹8,800 for?" is answerable
 *      without ringing the school.
 *   4. Every receipt, so "did you get it?" is answerable too.
 *
 * Each bill opens as the school's own printed invoice, and each payment as its
 * receipt (FeeDocument.jsx), both downloadable as a PDF to keep or forward.
 *
 * Reads GET /api/parent/billing. Void invoices and reversed payments are
 * filtered out server-side: a withdrawn bill would raise a question about
 * money the family never owed.
 *
 * Theme tokens only, per the Parent Module rule — no hardcoded colours.
 */

import { useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { QRCodeSVG } from "qrcode.react";
import useBilling from "../hooks/useBilling";
import { colors, spacing, radius, shadows, typography } from "../theme";
import { formatNumber, formatDate } from "../../../i18n/format";
import i18n from "../../../i18n";
import { useTranslation } from "react-i18next";

/** Rupees, grouped the Indian way. */
function inr(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return "₹0";
  return `₹${formatNumber(n, {
    minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
    maximumFractionDigits: 2,
  })}`;
}

function prettyDate(iso) {
  if (typeof iso !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return "";
  const [y, m, d] = iso.split("-").map(Number);
  return formatDate(new Date(y, m - 1, d), { day: "numeric", month: "short", year: "numeric" });
}

function prettyPeriod(period) {
  if (typeof period !== "string" || !/^\d{4}-\d{2}$/.test(period)) return "";
  const [y, m] = period.split("-").map(Number);
  return formatDate(new Date(y, m - 1, 1), { month: "long", year: "numeric" });
}

const modeLabel = mode => i18n.t(`parent:fees.mode.${mode}`, { defaultValue: mode });

/** A status chip whose colour says how urgent the bill is. */
function statusMeta(status) {
  switch (status) {
    case "Paid":    return { label: i18n.t("parent:fees.paid"),    fg: colors.successStrong, bg: colors.successSoft, bd: colors.successBorder };
    case "Overdue": return { label: i18n.t("parent:fees.overdue"), fg: colors.dangerStrong,  bg: colors.dangerSoft,  bd: colors.dangerBorder };
    case "Partial": return { label: i18n.t("parent:fees.partPaid"), fg: colors.warningStrong, bg: colors.warningSoft, bd: colors.warningBorder };
    default:        return { label: i18n.t("parent:fees.due"),     fg: colors.yellow700,     bg: colors.yellow100,   bd: colors.yellow200 };
  }
}

/** The `upi://pay` link the QR encodes. Empty when the school has set no VPA. */
function upiLink({ upiId, upiName, amount, note }) {
  if (!upiId) return "";
  const params = new URLSearchParams({ pa: upiId, cu: "INR" });
  if (upiName) params.set("pn", upiName);
  const n = Number(amount);
  if (Number.isFinite(n) && n > 0) params.set("am", n.toFixed(2));
  if (note) params.set("tn", String(note).slice(0, 50));
  return `upi://pay?${params.toString()}`;
}

const card = {
  background: colors.surface.card,
  border: `1px solid ${colors.surface.border}`,
  borderRadius: radius.card,
  boxShadow: shadows.card,
  padding: spacing.lg,
};

/** A small outlined action under a bill. 44px tall: a thumb, not a cursor. */
function Action({ children, onClick, primary = false, label }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      style={{
        flex: 1, minHeight: 44, padding: `0 ${spacing.md}px`,
        background: primary ? colors.yellow50 : colors.surface.card,
        border: `1px solid ${primary ? colors.yellow200 : colors.surface.border}`,
        borderRadius: radius.pill, cursor: "pointer", font: "inherit",
        fontSize: typography.size.sm, fontWeight: typography.weight.semibold,
        color: colors.text.primary, whiteSpace: "nowrap",
      }}
    >
      {children}
    </button>
  );
}

function Bill({ invoice, receipts = [] }) {
  const { t } = useTranslation("parent");
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const meta = statusMeta(invoice.status);
  const docPath = `/parent-fees/invoice/${encodeURIComponent(invoice.invoiceId)}`;

  return (
    <li style={{ ...card, padding: 0, overflow: "hidden", listStyle: "none" }}>
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        aria-expanded={open}
        style={{
          width: "100%", display: "flex", alignItems: "center", gap: spacing.md,
          padding: spacing.lg, background: "none", border: "none", cursor: "pointer",
          textAlign: "left", font: "inherit", minHeight: 52,
        }}
      >
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{
            display: "block", fontSize: typography.size.base,
            fontWeight: typography.weight.semibold, color: colors.text.primary,
          }}>
            {prettyPeriod(invoice.period) || invoice.invoiceNumber}
          </span>
          <span style={{
            display: "block", fontSize: typography.size.xs, color: colors.text.muted,
            marginTop: 2,
          }}>
            {invoice.invoiceNumber}
            {invoice.dueDate ? ` · ${t("fees.dueOn", { date: prettyDate(invoice.dueDate) })}` : ""}
          </span>
        </span>

        <span style={{ textAlign: "right", flexShrink: 0 }}>
          <span style={{
            display: "block", fontSize: typography.size.md,
            fontWeight: typography.weight.bold, color: colors.text.primary,
          }}>
            {inr(invoice.balance > 0 ? invoice.balance : invoice.totalAmount)}
          </span>
          <span style={{
            display: "inline-block", marginTop: 4, padding: "2px 8px",
            fontSize: typography.size.xs, fontWeight: typography.weight.semibold,
            color: meta.fg, background: meta.bg,
            border: `1px solid ${meta.bd}`, borderRadius: radius.pill,
          }}>
            {meta.label}
          </span>
        </span>

        <span aria-hidden="true" style={{
          color: colors.text.faint, fontSize: typography.size.sm,
          transform: open ? "rotate(180deg)" : "none", transition: "transform .18s",
        }}>
          ▾
        </span>
      </button>

      {open && (
        <div style={{
          padding: `0 ${spacing.lg}px ${spacing.lg}px`,
          borderTop: `1px solid ${colors.surface.border}`, paddingTop: spacing.md,
        }}>
          {invoice.lines.map(line => (
            <div key={line.lineId} style={{
              display: "flex", justifyContent: "space-between", gap: spacing.md,
              fontSize: typography.size.sm,
              color: line.kind === "discount" ? colors.successStrong : colors.text.secondary,
              padding: "5px 0",
            }}>
              {/* A fee can be due before the rest of the bill, so the family
                  reads its date on the line rather than only the one date at
                  the top of the invoice. */}
              <span>
                {line.label}
                {line.dueDate && (
                  <span style={{ color: colors.text.muted }}>
                    {" "}· {t("fees.dueOn", { date: prettyDate(line.dueDate) })}
                  </span>
                )}
              </span>
              <span style={{ fontVariantNumeric: "tabular-nums" }}>{inr(line.amount)}</span>
            </div>
          ))}

          {(invoice.taxRows || []).map(tr => (
            <div key={`gst${tr.feeType}`} style={{
              display: "flex", justifyContent: "space-between", gap: spacing.md,
              fontSize: typography.size.sm, color: colors.text.secondary, padding: "5px 0",
            }}>
              <span>{t("fees.gst")} {tr.rate}%</span>
              <span style={{ fontVariantNumeric: "tabular-nums" }}>{inr(tr.cgst + tr.sgst)}</span>
            </div>
          ))}

          {invoice.adjustments.map(adj => (
            <div key={adj.adjustmentId} style={{
              display: "flex", justifyContent: "space-between", gap: spacing.md,
              fontSize: typography.size.sm, color: colors.successStrong, padding: "5px 0",
            }}>
              <span>{adj.reason || t("fees.discount")}</span>
              <span style={{ fontVariantNumeric: "tabular-nums" }}>{inr(adj.amount)}</span>
            </div>
          ))}

          <div style={{
            display: "flex", justifyContent: "space-between", gap: spacing.md,
            marginTop: spacing.sm, paddingTop: spacing.sm,
            borderTop: `1px solid ${colors.surface.border}`,
            fontSize: typography.size.sm, fontWeight: typography.weight.semibold,
            color: colors.text.primary,
          }}>
            <span>{t("fees.total")}</span>
            <span style={{ fontVariantNumeric: "tabular-nums" }}>{inr(invoice.totalAmount)}</span>
          </div>

          {invoice.paidAmount > 0 && (
            <div style={{
              display: "flex", justifyContent: "space-between", gap: spacing.md,
              fontSize: typography.size.sm, color: colors.successStrong, padding: "4px 0",
            }}>
              <span>{t("fees.alreadyPaid")}</span>
              <span style={{ fontVariantNumeric: "tabular-nums" }}>−{inr(invoice.paidAmount)}</span>
            </div>
          )}

          {invoice.notes && (
            <p style={{
              marginTop: spacing.md, marginBottom: 0,
              fontSize: typography.size.xs, color: colors.text.muted,
            }}>
              {invoice.notes}
            </p>
          )}
        </div>
      )}

      {/* The bill as a document, always in reach — not only once expanded. */}
      <div style={{
        display: "flex", gap: spacing.sm,
        padding: `${spacing.md}px ${spacing.lg}px`,
        borderTop: `1px solid ${colors.surface.border}`,
      }}>
        <Action primary onClick={() => navigate(docPath)}
                label={t("fees.viewInvoiceAria", { number: invoice.invoiceNumber })}>
          {t("fees.viewInvoice")}
        </Action>
        <Action onClick={() => navigate(`${docPath}?download=1`)}
                label={t("fees.downloadInvoiceAria", { number: invoice.invoiceNumber })}>
          ↓ {t("fees.download")}
        </Action>
      </div>

      {/* Paid or part paid: the receipt for each payment against this bill. */}
      {receipts.length > 0 && (
        <ul style={{
          margin: 0, padding: `0 ${spacing.lg}px ${spacing.sm}px`, listStyle: "none",
        }}>
          {receipts.map(p => {
            const path = `/parent-fees/receipt/${encodeURIComponent(p.paymentId)}`;
            return (
              <li key={p.paymentId} style={{
                display: "flex", alignItems: "center", gap: spacing.sm,
                padding: `${spacing.sm}px 0`,
                borderTop: `1px dashed ${colors.surface.border}`,
              }}>
                <span aria-hidden="true" style={{
                  width: 26, height: 26, flexShrink: 0, display: "grid",
                  placeItems: "center", borderRadius: radius.pill,
                  background: colors.successSoft, color: colors.successStrong,
                  fontSize: typography.size.xs,
                }}>✓</span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{
                    display: "block", fontSize: typography.size.sm,
                    fontWeight: typography.weight.semibold, color: colors.text.primary,
                  }}>
                    {t("fees.receipt")} · {inr(p.amount)}
                  </span>
                  <span style={{
                    display: "block", fontSize: typography.size.xs, color: colors.text.muted,
                    overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap",
                  }}>
                    {prettyDate(p.paymentDate)} · {p.receiptNumber}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => navigate(path)}
                  aria-label={t("fees.viewReceiptAria", { number: p.receiptNumber })}
                  style={linkButton}
                >
                  {t("fees.view")}
                </button>
                <button
                  type="button"
                  onClick={() => navigate(`${path}?download=1`)}
                  aria-label={t("fees.downloadReceiptAria", { number: p.receiptNumber })}
                  style={linkButton}
                >
                  ↓ PDF
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </li>
  );
}

const linkButton = {
  minHeight: 44, minWidth: 44, padding: `0 ${spacing.sm}px`,
  background: "none", border: "none", cursor: "pointer", font: "inherit",
  fontSize: typography.size.sm, fontWeight: typography.weight.semibold,
  color: colors.yellow700,
};

export default function Fees() {
  const { t } = useTranslation("parent");
  const { data, loading, error, reload } = useBilling();
  const navigate = useNavigate();

  const summary  = data?.summary;
  const invoices = data?.invoices || [];
  const payments = data?.payments || [];
  const payee    = data?.payee;

  const outstanding = summary?.outstanding ?? 0;

  const qr = useMemo(() => upiLink({
    upiId:   payee?.upiId,
    upiName: payee?.upiName || payee?.schoolName,
    amount:  outstanding,
    note:    "School fees", // UPI note travels to the bank; kept in English
  }), [payee, outstanding]);

  if (loading) {
    return (
      <div style={{ padding: spacing.lg }}>
        {[0, 1, 2].map(i => (
          <div key={i} style={{
            ...card, height: 88, marginBottom: spacing.md,
            background: colors.gray100, border: "none", boxShadow: "none",
          }} />
        ))}
      </div>
    );
  }

  if (error) {
    return (
      <div style={{ padding: spacing.lg, textAlign: "center" }}>
        <div style={{ fontSize: 40, marginBottom: spacing.md }} aria-hidden="true">💳</div>
        <p style={{ color: colors.text.secondary, fontSize: typography.size.base }}>{error}</p>
        <button
          type="button"
          onClick={reload}
          style={{
            marginTop: spacing.md, minHeight: 44, padding: `0 ${spacing.xl}px`,
            background: colors.brand.primary, color: colors.brand.onPrimary,
            border: "none", borderRadius: radius.pill,
            fontSize: typography.size.base, fontWeight: typography.weight.semibold,
            cursor: "pointer",
          }}
        >
          {t("common:actions.retry")}
        </button>
      </div>
    );
  }

  const settled = outstanding <= 0;

  return (
    <div style={{ padding: spacing.lg, display: "grid", gap: spacing.lg }}>
      {/* ── The one number ──────────────────────────────────────────── */}
      <section
        style={{
          ...card,
          background: settled ? colors.successSoft : colors.yellow50,
          border: `1px solid ${settled ? colors.successBorder : colors.yellow200}`,
          textAlign: "center",
        }}
      >
        <div style={{
          fontSize: typography.size.sm, color: colors.text.muted,
          fontWeight: typography.weight.medium,
        }}>
          {settled ? t("fees.allPaid") : t("fees.outstanding")}
        </div>
        <div style={{
          fontSize: 34, lineHeight: 1.1, marginTop: spacing.xs,
          fontWeight: typography.weight.extra,
          color: settled ? colors.successStrong : colors.text.primary,
          letterSpacing: typography.tracking.tighter,
        }}>
          {settled ? "🎉" : inr(outstanding)}
        </div>

        {!settled && (
          <div style={{
            marginTop: spacing.sm, fontSize: typography.size.sm,
            color: summary.overdueCount > 0 ? colors.dangerStrong : colors.text.secondary,
          }}>
            {summary.overdueCount > 0
              ? t("fees.pastDue", { count: summary.overdueCount })
              : summary.nextDueDate
                ? t("fees.dueBy", { date: prettyDate(summary.nextDueDate) })
                : t("fees.unpaid", { count: summary.unpaidCount })}
          </div>
        )}

        {settled && summary.paidToDate > 0 && (
          <div style={{
            marginTop: spacing.sm, fontSize: typography.size.sm, color: colors.text.secondary,
          }}>
            {t("fees.paidSoFar", { amount: inr(summary.paidToDate) })}
          </div>
        )}
      </section>

      {/* ── How to pay it ───────────────────────────────────────────── */}
      {!settled && qr && (
        <section style={{ ...card, textAlign: "center" }}>
          <h2 style={{
            margin: 0, fontSize: typography.size.lg,
            fontWeight: typography.weight.bold, color: colors.text.primary,
          }}>
            {t("fees.payUpi")}
          </h2>
          <p style={{
            margin: `${spacing.xs}px 0 ${spacing.md}px`,
            fontSize: typography.size.sm, color: colors.text.muted,
          }}>
            {t("fees.scan")}
          </p>

          <div style={{
            display: "inline-block", padding: spacing.md,
            background: colors.white, borderRadius: radius.lg,
            border: `1px solid ${colors.surface.border}`,
          }}>
            <QRCodeSVG value={qr} size={180} level="M" marginSize={0} />
          </div>

          <p style={{
            margin: `${spacing.md}px 0 0`, fontSize: typography.size.sm,
            color: colors.text.secondary,
          }}>
            {t("fees.amountTo", { amount: inr(outstanding) })}{" "}
            <strong style={{ color: colors.text.primary }}>
              {payee.upiName || payee.schoolName || payee.upiId}
            </strong>
          </p>
          <p style={{
            margin: `${spacing.xs}px 0 0`, fontSize: typography.size.xs,
            color: colors.text.faint,
          }}>
            {t("fees.receiptDelay")}
          </p>
        </section>
      )}

      {/* ── Each bill ───────────────────────────────────────────────── */}
      <section>
        <h2 style={{
          margin: `0 0 ${spacing.md}px`, fontSize: typography.size.lg,
          fontWeight: typography.weight.bold, color: colors.text.primary,
        }}>
          {t("fees.yourBills")}
        </h2>

        {invoices.length === 0 ? (
          <div style={{ ...card, textAlign: "center", color: colors.text.muted }}>
            <div style={{ fontSize: 32, marginBottom: spacing.sm }} aria-hidden="true">🧾</div>
            <p style={{ margin: 0, fontSize: typography.size.base }}>
              {t("fees.noBills")}
            </p>
          </div>
        ) : (
          <ul style={{ display: "grid", gap: spacing.md, margin: 0, padding: 0 }}>
            {invoices.map(inv => (
              <Bill
                key={inv.invoiceId}
                invoice={inv}
                receipts={payments.filter(p => p.invoiceId === inv.invoiceId)}
              />
            ))}
          </ul>
        )}
      </section>

      {/* ── Every receipt ───────────────────────────────────────────── */}
      {payments.length > 0 && (
        <section>
          <h2 style={{
            margin: `0 0 ${spacing.md}px`, fontSize: typography.size.lg,
            fontWeight: typography.weight.bold, color: colors.text.primary,
          }}>
            {t("fees.yourReceipts")}
          </h2>

          <ul style={{ ...card, margin: 0, padding: 0, listStyle: "none" }}>
            {payments.map((p, i) => (
              <li
                key={p.paymentId}
                style={{
                  borderTop: i === 0 ? "none" : `1px solid ${colors.surface.border}`,
                }}
              >
               <button
                type="button"
                onClick={() => navigate(`/parent-fees/receipt/${encodeURIComponent(p.paymentId)}`)}
                aria-label={t("fees.viewReceiptAria", { number: p.receiptNumber })}
                style={{
                  width: "100%", display: "flex", alignItems: "center", gap: spacing.md,
                  padding: spacing.lg, background: "none", border: "none",
                  cursor: "pointer", font: "inherit", textAlign: "left",
                }}
              >
                <span aria-hidden="true" style={{
                  width: 34, height: 34, flexShrink: 0, display: "grid",
                  placeItems: "center", borderRadius: radius.pill,
                  background: colors.successSoft, color: colors.successStrong,
                  fontSize: typography.size.sm,
                }}>
                  ✓
                </span>
                <span style={{ flex: 1, minWidth: 0 }}>
                  <span style={{
                    display: "block", fontSize: typography.size.base,
                    fontWeight: typography.weight.semibold, color: colors.text.primary,
                  }}>
                    {inr(p.amount)}
                  </span>
                  <span style={{
                    display: "block", fontSize: typography.size.xs,
                    color: colors.text.muted, marginTop: 2,
                  }}>
                    {prettyDate(p.paymentDate)} · {modeLabel(p.paymentMode)}
                    {" · "}{p.receiptNumber}
                  </span>
                </span>
                <span aria-hidden="true" style={{
                  color: colors.text.faint, fontSize: typography.size.lg, flexShrink: 0,
                }}>›</span>
               </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
