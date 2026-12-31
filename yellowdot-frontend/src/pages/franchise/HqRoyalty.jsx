/**
 * HqRoyalty.jsx — Franchise head office · monthly royalty statements
 * Prepare a finished month → check each draft → issue → mark paid. Money moves
 * outside the app; this records it.
 */
import { useCallback, useEffect, useState } from "react";
import { PageShell, PageHeader, Button, Badge, Modal, Input, Select, useToast } from "../../components/ui";
import { hq } from "../../services/franchiseService";
import { reportError } from "../../services/reportCenterService";
import { ErrorLine } from "../reportCenter/reportKit";
import { card, muted, th, td, dateInput, fmtMonth, num } from "../reportCenter/reportUtils";
import { schoolToday } from "../../utils/schoolDate";
import StatementDetail from "./StatementDetail";
import { lastMonth, money, PAY_MODES, STATUS, termsText } from "./franchiseUtils";

export default function HqRoyalty() {
  const [period, setPeriod] = useState(lastMonth());
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [openId, setOpenId] = useState(null);
  const { show } = useToast();

  const load = useCallback(async () => {
    setError("");
    try { setData(await hq.statements(period)); }
    catch (e) { setError(await reportError(e, "Could not load the statements.")); }
  }, [period]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  async function prepare() {
    setBusy(true);
    try {
      const r = await hq.prepare(period);
      const failed = r.skipped.filter(s => s.reason === "failed").length;
      if (failed) show(`${failed} could not be worked out. Prepare the month again.`, "error");
      else if (r.drafts) show(`${r.drafts} ${r.drafts === 1 ? "draft" : "drafts"} ready to check.`, "success");
      else show("Nothing to prepare: no agreement covers this month, or every statement is already issued.", "info");
      await load();
    } catch (e) { show(await reportError(e, "Could not prepare the month."), "error"); }
    finally { setBusy(false); }
  }

  const list = data?.statements || [];
  const drafts = list.some(s => s.status === "draft");
  const current = list.find(s => s.statementId === openId);

  return (
    <PageShell header={
      <PageHeader title="Royalty" subtitle={data ? `${money(data.unpaid.total)} unpaid across ${num(data.unpaid.count)} statements, all months` : "Monthly statements for each franchise"}
        actions={
          <div style={{ display: "flex", gap: 12, alignItems: "center" }}>
            <label style={{ ...muted, display: "flex", alignItems: "center", gap: 6 }}>
              Month
              <input type="month" value={period} max={lastMonth()} style={dateInput}
                onChange={e => { if (e.target.value) { setData(null); setPeriod(e.target.value); } }} />
            </label>
            <Button size="sm" variant="primary" onClick={prepare} disabled={busy}>
              {busy ? "Working it out…" : drafts ? "Refresh drafts" : "Prepare statements"}
            </Button>
          </div>
        } />
    }>
      <ErrorLine error={error} onRetry={load} />
      {!data && !error && <p style={muted}>Loading…</p>}
      {data && list.length === 0 && (
        <div style={{ ...card, padding: 32, textAlign: "center" }}>
          <p style={{ margin: "0 0 4px", fontWeight: 600 }}>No statements for {fmtMonth(period)}</p>
          <p style={{ ...muted, margin: 0 }}>Prepare them to work out each franchise's royalty. Franchises see nothing until you issue one.</p>
        </div>
      )}
      {list.length > 0 && (
        <div style={{ ...card, overflowX: "auto" }}>
          <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ textAlign: "left" }}>
                <th scope="col" style={th}>Franchise</th><th scope="col" style={th}>Number</th><th scope="col" style={th}>Terms</th>
                <th scope="col" style={{ ...th, textAlign: "right" }}>Children</th>
                <th scope="col" style={{ ...th, textAlign: "right" }}>Fees received</th>
                <th scope="col" style={{ ...th, textAlign: "right" }}>Total due</th>
                <th scope="col" style={th}>Status</th><th scope="col" style={th}><span className="sr-only">Open</span></th>
              </tr>
            </thead>
            <tbody>
              {list.map(s => (
                <tr key={s.statementId} style={{ borderTop: "1px solid var(--yd-border)" }}>
                  <th scope="row" style={{ ...td, textAlign: "left", fontWeight: 600 }}>{s.name}</th>
                  <td style={td}>{s.number || "—"}</td>
                  <td style={td}>{termsText(s.terms)}</td>
                  <td style={{ ...td, textAlign: "right" }}>{num(s.children)}</td>
                  <td style={{ ...td, textAlign: "right" }}>{money(s.received.base)}</td>
                  <td style={{ ...td, textAlign: "right", fontWeight: 700 }}>{money(s.total)}</td>
                  <td style={td}><Badge variant={STATUS[s.status].tone}>{STATUS[s.status].label}</Badge></td>
                  <td style={{ ...td, textAlign: "right" }}><Button size="sm" onClick={() => setOpenId(s.statementId)}>{s.status === "draft" ? "Check" : "View"}</Button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p style={{ ...muted, fontSize: 12, marginTop: 8 }}>
        Fees received are after refunds and without GST, and count only what the school entered in the app.
        If they look low for the number of children, ask the school before issuing.
      </p>
      {current && <StatementModal statement={current} onClose={() => setOpenId(null)} onChanged={load} />}
    </PageShell>
  );
}

function StatementModal({ statement: s, onClose, onChanged }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pay, setPay] = useState({ paidOn: schoolToday(), paidMode: "bank_transfer", paidReference: "" });
  const { show } = useToast();
  const set = k => e => setPay(p => ({ ...p, [k]: e.target.value }));

  async function run(fn, done) {
    setBusy(true);
    setError("");
    try { await fn(); show(done, "success"); await onChanged(); onClose(); }
    catch (e) { setError(await reportError(e, "Could not save. Please try again.")); setBusy(false); }
  }
  const issue = () => {
    if (!window.confirm(`Issue ${s.name}'s statement for ${money(s.total)}? The franchise will see it, and its figures can no longer change.`)) return;
    run(() => hq.issue(s.statementId, s.preparedAt), "Statement issued.");
  };

  return (
    <Modal isOpen onClose={onClose} title={`${s.name} · ${fmtMonth(s.period)}${s.number ? ` · ${s.number}` : ""}`}
      footer={<>
        <Button size="sm" onClick={onClose} disabled={busy}>Close</Button>
        {s.status === "draft" && <Button size="sm" variant="primary" onClick={issue} disabled={busy}>Issue statement</Button>}
        {s.status === "issued" && <Button size="sm" variant="primary" disabled={busy} onClick={() => run(() => hq.markPaid(s.statementId, pay), "Marked paid.")}>Mark paid</Button>}
        {s.status === "paid" && <Button size="sm" disabled={busy} onClick={() => run(() => hq.undoPaid(s.statementId), "Marked unpaid.")}>Undo paid</Button>}
      </>}>
      <ErrorLine error={error} />
      <StatementDetail statement={s} />
      {s.status === "issued" && (
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 14, marginTop: 16 }}>
          <Input label="Paid on" type="date" max={schoolToday()} value={pay.paidOn} onChange={set("paidOn")} />
          <Select label="Paid by" value={pay.paidMode} onChange={set("paidMode")} options={PAY_MODES} />
          <Input label="Reference (optional)" value={pay.paidReference} maxLength={80} onChange={set("paidReference")} />
        </div>
      )}
    </Modal>
  );
}
