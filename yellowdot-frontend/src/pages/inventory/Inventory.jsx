/**
 * Inventory.jsx — Inventory & School Store (desktop only)
 * ─────────────────────────────────────────────────────────────────────
 * Four tabs:
 *   Stock         — consumables and store items: qty, low-stock, stock in/out, counts
 *   Store orders  — what parents ordered on the phone; mark paid (at the office)
 *                   and handed over, which takes the stock off the shelf
 *   Assets        — the fixed-asset register with condition and location
 *   Stock history — every stock change, downloadable
 *
 * Owners and admins only. Desktop only, like Expense & Profit: no surfaces.care,
 * desktopOnly sidebar and Control Center entries, and a phone-sized screen is
 * asked to use a computer. Parents reach the store from their own app.
 *
 * URL: ?tab=stock|orders|assets|history
 */
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Monitor } from "lucide-react";
import { PageShell, PageHeader, Tabs, KpiRow, KpiCard } from "../../components/ui";
import { useIsMobile } from "../../hooks/useIsMobile";
import inventoryService, { inventoryError } from "../../services/inventoryService";
import { ErrorLine } from "../reportCenter/reportKit";
import { muted, inr, num } from "../reportCenter/reportUtils";
import StockTab from "./StockTab";
import OrdersTab from "./OrdersTab";
import AssetsTab from "./AssetsTab";
import HistoryTab from "./HistoryTab";

export default function Inventory() {
  const isPhone = useIsMobile();
  if (isPhone) return <UseAComputer />;
  return <InventoryDesktop />;
}

function UseAComputer() {
  return (
    <div style={{ padding: "48px 24px", textAlign: "center", maxWidth: 420, margin: "0 auto" }}>
      <Monitor size={40} style={{ color: "var(--yd-text-muted)" }} aria-hidden />
      <h1 style={{ fontSize: 20, margin: "16px 0 8px", color: "var(--yd-charcoal)" }}>Open Inventory on a computer</h1>
      <p style={muted}>
        Inventory &amp; School Store has wide tables and downloads, so it is only available on a laptop or desktop.
        Sign in there with the same account.
      </p>
    </div>
  );
}

function InventoryDesktop() {
  const [params, setParams] = useSearchParams();
  const [meta, setMeta] = useState(null);
  const [overview, setOverview] = useState(null);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const load = useCallback(async () => {
    setError("");
    try {
      const [m, o] = await Promise.all([inventoryService.meta(), inventoryService.overview()]);
      setMeta(m);
      setOverview(o);
    } catch (e) { setError(await inventoryError(e, "Could not open Inventory.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const refreshOverview = useCallback(() => { inventoryService.overview().then(setOverview).catch(() => {}); }, []);

  const tabs = [
    { id: "stock",   label: "Stock" },
    { id: "orders",  label: overview?.openOrders ? `Store orders (${overview.openOrders})` : "Store orders" },
    { id: "assets",  label: "Assets" },
    { id: "history", label: "Stock history" },
  ];
  const tab = tabs.find(t => t.id === params.get("tab"))?.id || "stock";
  const go = id => setParams(p => { const n = new URLSearchParams(p); n.set("tab", id); return n; }, { replace: true });

  const header = (
    <PageHeader
      title="Inventory & School Store"
      subtitle="Stock, the asset register, and what parents order from the school store"
      onRefresh={() => { load(); setRefreshKey(k => k + 1); }}
    />
  );

  return (
    <PageShell header={header}>
      <ErrorLine error={error} onRetry={load} />
      {!meta && !error && <p style={muted}>Loading…</p>}
      {meta && (
        <>
          <KpiRow maxWidth={1100}>
            <KpiCard label="Stock items" value={overview ? num(overview.itemCount) : "—"} loading={!overview}
              comparison={overview ? `${num(overview.forSaleCount)} sold in the store` : undefined} />
            <KpiCard label="Low or out of stock" value={overview ? num(overview.attentionCount) : "—"} loading={!overview}
              comparison={overview ? `${num(overview.outCount)} out of stock` : undefined} onClick={() => go("stock")} />
            <KpiCard label="Store orders waiting" value={overview ? num(overview.openOrders) : "—"} loading={!overview}
              comparison={overview ? `${inr(overview.openUnpaidTotal)} still to collect` : undefined} onClick={() => go("orders")} />
            <KpiCard label="Assets" value={overview ? num(overview.assetCount) : "—"} loading={!overview}
              comparison={overview ? `${num(overview.assetsNeedingRepair)} need repair or are broken` : undefined} onClick={() => go("assets")} />
          </KpiRow>
          <div style={{ margin: "16px 0" }}>
            <Tabs tabs={tabs} activeTab={tab} onChange={go} />
          </div>
          {tab === "stock"   && <StockTab key={`s${refreshKey}`} meta={meta} onChanged={refreshOverview} />}
          {tab === "orders"  && <OrdersTab key={`o${refreshKey}`} meta={meta} onChanged={refreshOverview} />}
          {tab === "assets"  && <AssetsTab key={`a${refreshKey}`} meta={meta} onChanged={refreshOverview} />}
          {tab === "history" && <HistoryTab key={`h${refreshKey}`} meta={meta} />}
        </>
      )}
    </PageShell>
  );
}
