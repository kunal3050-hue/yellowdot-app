/**
 * WhatsappSms.jsx — WhatsApp & SMS to parents (desktop only)
 * ─────────────────────────────────────────────────────────────────────
 * Two tabs:
 *   Messages — what went to parents in a week, and whether it arrived.
 *   Settings — on/off, which kinds go out, a test message, numbers not to
 *              message, and children with no parent number.
 *
 * Messages are not written here: they go out by themselves when the school
 * raises a bill, posts a notice and so on (backend parentMessageService).
 *
 * URL: ?tab=messages|settings
 */
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Monitor } from "lucide-react";
import { PageShell, PageHeader, Tabs } from "../../components/ui";
import { useIsMobile } from "../../hooks/useIsMobile";
import parentMessageService, { messageError } from "../../services/parentMessageService";
import { ErrorLine } from "../reportCenter/reportKit";
import { muted, card, num, fmtMonth } from "../reportCenter/reportUtils";
import MessagesTab from "./MessagesTab";
import SettingsTab from "./SettingsTab";

const TABS = [
  { id: "messages", label: "Messages" },
  { id: "settings", label: "Settings" },
];

export default function WhatsappSms() {
  return useIsMobile() ? <UseAComputer /> : <Desktop />;
}

function UseAComputer() {
  return (
    <div style={{ padding: "48px 24px", textAlign: "center", maxWidth: 420, margin: "0 auto" }}>
      <Monitor size={40} style={{ color: "var(--yd-text-muted)" }} aria-hidden />
      <h1 style={{ fontSize: 20, margin: "16px 0 8px", color: "var(--yd-charcoal)" }}>Open WhatsApp &amp; SMS on a computer</h1>
      <p style={muted}>The message list is wide, so this page needs a laptop or desktop. Messages to parents keep going out by themselves.</p>
    </div>
  );
}

function Desktop() {
  const [params, setParams] = useSearchParams();
  const [meta, setMeta] = useState(null);
  const [error, setError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);

  const load = useCallback(async () => {
    setError("");
    try { setMeta(await parentMessageService.meta()); }
    catch (e) { setError(messageError(e, "Could not open WhatsApp & SMS.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const tab = TABS.find(t => t.id === params.get("tab"))?.id || "messages";
  const openTab = id => setParams(p => { const n = new URLSearchParams(p); n.set("tab", id); return n; }, { replace: true });

  return (
    <PageShell header={(
      <PageHeader
        title="WhatsApp & SMS"
        subtitle="Important messages to parents on WhatsApp, with an SMS when WhatsApp fails"
        onRefresh={() => { load(); setRefreshKey(k => k + 1); }}
      />
    )}>
      <ErrorLine error={error} onRetry={load} />
      {!meta && !error && <p style={muted}>Loading…</p>}
      {meta && (
        <>
          <StateLine meta={meta} onOpenSettings={tab === "settings" ? null : () => openTab("settings")} />
          <div style={{ marginBottom: 16 }}><Tabs tabs={TABS} activeTab={tab} onChange={openTab} /></div>
          {tab === "messages"
            ? <MessagesTab key={`m${refreshKey}`} />
            : <SettingsTab key={`s${refreshKey}`} meta={meta} onChanged={load} />}
        </>
      )}
    </PageShell>
  );
}

/** Whether parents are being messaged right now, and how much this month. */
function StateLine({ meta, onOpenSettings }) {
  const { settings, connection, usage } = meta;
  const working = settings.enabled && connection.ready;
  const text = !settings.enabled ? "Off. Parents get app alerts only."
    : !connection.ready ? `On, but nothing is being sent. ${connection.reason}`
      : "On. Messages go out by themselves.";
  return (
    <div style={{ ...card, display: "flex", alignItems: "center", gap: 12, padding: "12px 16px", marginBottom: 16 }}>
      <span aria-hidden style={{ width: 10, height: 10, borderRadius: "50%", flexShrink: 0, background: working ? "var(--yd-success)" : settings.enabled ? "var(--yd-warning)" : "var(--yd-text-muted)" }} />
      <span style={{ fontSize: 14, fontWeight: 600, color: "var(--yd-charcoal)" }}>{text}</span>
      {onOpenSettings && !settings.enabled && (
        <button type="button" onClick={onOpenSettings} style={{ all: "unset", cursor: "pointer", fontSize: 13, textDecoration: "underline", color: "var(--yd-charcoal)" }}>Open settings</button>
      )}
      <span style={{ ...muted, marginLeft: "auto", fontVariantNumeric: "tabular-nums" }}>
        {fmtMonth(usage.month)}: {num(usage.whatsapp)} WhatsApp, {num(usage.sms)} SMS of {num(usage.limit)} allowed
      </span>
    </div>
  );
}
