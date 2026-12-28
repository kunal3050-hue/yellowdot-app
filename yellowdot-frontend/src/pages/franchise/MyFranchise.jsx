/**
 * MyFranchise.jsx — a franchise owner's side: agreement, renewal, royalty
 * statements, brand audits, and exactly what head office can see. Read-only,
 * except for the proof an owner sends for a fix.
 */
import { useCallback, useEffect, useState } from "react";
import { PageShell, PageHeader, Button, Badge, Modal, useToast } from "../../components/ui";
import { mine } from "../../services/franchiseService";
import { reportError } from "../../services/reportCenterService";
import { ErrorLine } from "../reportCenter/reportKit";
import { card, muted, inr, fmtDate, fmtMonth } from "../reportCenter/reportUtils";
import StatementDetail from "./StatementDetail";
import MyAudits from "./MyAudits";
import { money, renewalText, RENEWAL_TONE, STATUS, termsText } from "./franchiseUtils";

const box = { ...card, padding: 16, marginBottom: 16 };
const h2 = { fontSize: 16, margin: "0 0 12px" };

export default function MyFranchise() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(null);
  const { show } = useToast();

  const load = useCallback(async () => {
    setError("");
    try { setData(await mine.get()); }
    catch (e) { setError(await reportError(e, "Could not load your franchise.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  async function download() {
    try { await mine.openAgreement(); }
    catch (e) { show(await reportError(e, "Could not open the agreement."), "error"); }
  }

  const a = data?.agreement;
  return (
    <PageShell header={<PageHeader title="My Franchise" subtitle={data?.linked ? `Head office: ${data.headOffice}` : "Your agreement and royalty statements"} />}>
      <ErrorLine error={error} onRetry={load} />
      {!data && !error && <p style={muted}>Loading…</p>}

      {data && !data.linked && (
        <div style={{ ...box, textAlign: "center", padding: 32 }}>
          <p style={{ margin: "0 0 4px", fontWeight: 600 }}>This school is not linked to a franchise head office</p>
          <p style={{ ...muted, margin: 0 }}>If it is a franchise, ask your head office or KUE BOXS Care to link it.</p>
        </div>
      )}

      {data?.linked && (
        <>
          <section style={box}>
            <div style={{ display: "flex", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
              <h2 style={h2}>Agreement</h2>
              {a && <div><Badge variant={RENEWAL_TONE[a.renewal.state]}>{renewalText(a.renewal)}</Badge></div>}
            </div>
            {!a ? <p style={{ ...muted, margin: 0 }}>Head office has not added your agreement yet.</p> : (
              <>
                <dl style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 14, margin: 0, fontSize: 14 }}>
                  <Fact label="Dates">{fmtDate(a.startDate)} to {fmtDate(a.endDate)}</Fact>
                  <Fact label="Royalty">{termsText(a.terms)}</Fact>
                  {a.territory && <Fact label="Territory">{a.territory}</Fact>}
                  {a.franchiseFee > 0 && <Fact label="Franchise fee">{inr(a.franchiseFee)}</Fact>}
                </dl>
                {["due", "expired"].includes(a.renewal.state) && <p style={{ margin: "12px 0 0", fontSize: 14 }}>Contact {data.headOffice} to renew your agreement.</p>}
                {a.file && <div style={{ marginTop: 12 }}><Button size="sm" onClick={download}>Download agreement</Button></div>}
              </>
            )}
          </section>

          <section style={box}>
            <h2 style={h2}>Royalty statements</h2>
            {data.statements.length === 0 && <p style={{ ...muted, margin: 0 }}>None issued yet.</p>}
            {data.statements.map((s, i) => (
              <button key={s.statementId} type="button" onClick={() => setOpen(s)} style={{
                display: "flex", width: "100%", gap: 12, alignItems: "center", padding: "10px 0", background: "none", border: "none",
                borderTop: i ? "1px solid var(--yd-border)" : "none", cursor: "pointer", textAlign: "left", font: "inherit", fontSize: 14, color: "inherit",
              }}>
                <span style={{ flex: 1 }}><strong>{fmtMonth(s.period)}</strong> <span style={muted}>{s.number}</span></span>
                <Badge variant={STATUS[s.status].tone}>{STATUS[s.status].label}</Badge>
                <strong style={{ fontVariantNumeric: "tabular-nums" }}>{money(s.total)}</strong>
              </button>
            ))}
          </section>

          <MyAudits box={box} h2={h2} />

          <section style={box}>
            <h2 style={h2}>What head office can see</h2>
            <p style={{ margin: "0 0 6px", fontSize: 14 }}>Monthly totals only: number of children and places, attendance rate, fees billed, collected, refunded and outstanding, enquiries and admissions. They also see their own audits and the proof you send for a fix, and which of their plans your school has used.</p>
            <p style={{ ...muted, margin: 0 }}>They cannot see any child's, parent's or staff member's name, salaries, expenses or your profit.</p>
          </section>
        </>
      )}

      {open && <Modal isOpen onClose={() => setOpen(null)} title={`${fmtMonth(open.period)} · ${open.number}`}><StatementDetail statement={open} /></Modal>}
    </PageShell>
  );
}

function Fact({ label, children }) {
  return <div><dt style={muted}>{label}</dt><dd style={{ margin: "2px 0 0" }}>{children}</dd></div>;
}
