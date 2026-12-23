/**
 * FeeAdjustments.jsx — Discounts, Late Fees, Refunds & GST (desktop only)
 * ─────────────────────────────────────────────────────────────────────
 * Four tabs, all working on Billing's invoices and payments:
 *   Discounts — sibling discount (on/off, which fees, % by position) and
 *               named concessions per child; applied when bills are raised.
 *   Late fees — the rule (fixed or per day, grace, cap), bills carrying a
 *               fee, and waivers.
 *   Refunds   — raise against a payment, approve, record the payout.
 *   GST       — GSTIN, rate per fee type, and the month's GST report.
 *
 * One-off discounts and late-fee waivers on a single bill are done from that
 * bill in Billing (InvoiceDetail), for anyone holding this page.
 *
 * Desktop only, like Expense & Profit. URL: ?tab=discounts|late-fees|refunds|gst
 */
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Monitor } from "lucide-react";
import { PageShell, PageHeader, Tabs } from "../../components/ui";
import { useIsMobile } from "../../hooks/useIsMobile";
import feeAdjustmentService, { feeAdjError } from "../../services/feeAdjustmentService";
import { ErrorLine } from "../reportCenter/reportKit";
import { muted } from "../reportCenter/reportUtils";
import DiscountsTab from "./DiscountsTab";
import LateFeesTab from "./LateFeesTab";
import RefundsTab from "./RefundsTab";
import GstTab from "./GstTab";

const TABS = [
  { id: "discounts", label: "Discounts" },
  { id: "late-fees", label: "Late fees" },
  { id: "refunds",   label: "Refunds" },
  { id: "gst",       label: "GST" },
];

export default function FeeAdjustments() {
  const isPhone = useIsMobile();
  if (isPhone) return <UseAComputer />;
  return <FeeAdjustmentsDesktop />;
}

function UseAComputer() {
  return (
    <div style={{ padding: "48px 24px", textAlign: "center", maxWidth: 420, margin: "0 auto" }}>
      <Monitor size={40} style={{ color: "var(--yd-text-muted)" }} aria-hidden />
      <h1 style={{ fontSize: 20, margin: "16px 0 8px", color: "var(--yd-charcoal)" }}>Open Discounts &amp; GST on a computer</h1>
      <p style={muted}>
        Discounts, late fees, refunds and GST have wide tables and settings, so they are only available on a laptop
        or desktop. Sign in there with the same account.
      </p>
    </div>
  );
}

function FeeAdjustmentsDesktop() {
  const [params, setParams] = useSearchParams();
  const [meta, setMeta] = useState(null);
  const [settings, setSettings] = useState(null);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const load = useCallback(async () => {
    setError("");
    try {
      const [m, s] = await Promise.all([feeAdjustmentService.meta(), feeAdjustmentService.settings()]);
      setMeta(m);
      setSettings(s);
    } catch (e) { setError(await feeAdjError(e, "Could not open Discounts & GST.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const tab = TABS.find(t => t.id === params.get("tab"))?.id || "discounts";
  const header = (
    <PageHeader
      title="Discounts, Late Fees, Refunds & GST"
      subtitle="Rules Billing applies to every bill, and money paid back to families"
      onRefresh={() => { load(); setRefreshKey(k => k + 1); }}
    />
  );

  const props = { meta, settings, onSettings: setSettings };
  return (
    <PageShell header={header}>
      <ErrorLine error={error} onRetry={load} />
      {!meta && !error && <p style={muted}>Loading…</p>}
      {meta && settings && (
        <>
          <div style={{ marginBottom: 16 }}>
            <Tabs
              tabs={TABS}
              activeTab={tab}
              onChange={id => setParams(p => { const n = new URLSearchParams(p); n.set("tab", id); return n; }, { replace: true })}
            />
          </div>
          {tab === "discounts" && <DiscountsTab key={`d${refreshKey}`} {...props} />}
          {tab === "late-fees" && <LateFeesTab key={`l${refreshKey}`} {...props} />}
          {tab === "refunds"   && <RefundsTab  key={`r${refreshKey}`} {...props} />}
          {tab === "gst"       && <GstTab      key={`g${refreshKey}`} {...props} />}
        </>
      )}
    </PageShell>
  );
}
