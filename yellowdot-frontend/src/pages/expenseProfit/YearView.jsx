/**
 * YearView.jsx — twelve months ending with `month`: a sentence, fees against
 * costs, and the table. Read-only; every figure is /api/profit/trend's.
 * A month with money in it but no payroll run is named, because its "left
 * over" is too high.
 */
import { useCallback, useEffect, useState } from "react";
import expenseService, { expenseError } from "../../services/expenseService";
import { ErrorLine } from "../reportCenter/reportKit";
import { inr, num, pct } from "../reportCenter/reportUtils";
import { axisFor, longMonth, monthName, noSalaries, shortMoney, shortMonth, yearFacts } from "./expenseView";

const money = v => (v < 0 ? `−\u2060${inr(-v)}` : inr(v));
const share = v => (v === null ? "—" : pct(v).replace("-", "−"));

export default function YearView({ month, refreshKey, onOpen }) {
  const [trend, setTrend] = useState(null);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setError("");
    try { setTrend(await expenseService.trend(month, 12)); }
    catch (e) { setError(await expenseError(e, "Could not work out the 12 months.")); }
  }, [month]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load, refreshKey]);

  if (!trend) return error ? <ErrorLine error={error} onRetry={load} /> : <p className="ep-quiet">Loading…</p>;

  const { months, totals } = trend;
  const facts = yearFacts(months);
  const axis = axisFor(Math.max(...months.map(m => Math.max(m.income, m.costs))));
  const height = v => `${(Math.max(v, 0) / axis.top) * 100}%`;

  if (!facts.live) {
    return <div className="ep-start"><h2>Nothing in these 12 months yet</h2><p>Fees recorded in Billing, approved expenses and payroll will show here month by month.</p></div>;
  }

  return (
    <>
      <ErrorLine error={error} onRetry={load} />
      <div className="ep-say">
        <div>
          <h2>{totals.profit < 0 ? `${inr(-totals.profit)} short` : `${inr(totals.profit)} left over`} in 12 months</h2>
          <p>
            {num(facts.up)} {facts.up === 1 ? "month" : "months"} made money.
            {facts.lost.length === 1 && ` ${monthName(facts.lost[0].month)} lost ${inr(-facts.lost[0].profit)}.`}
            {facts.lost.length > 1 && ` ${num(facts.lost.length)} months lost money.`}
          </p>
          {facts.missing.length > 0 && (
            <p className="ep-warn">
              Payroll was not run for {facts.missing.length <= 3 ? facts.missing.map(m => shortMonth(m.month)).join(", ") : `${num(facts.missing.length)} of these months`}, so the real amount left is lower.
            </p>
          )}
        </div>
        <div className="ep-key"><span><i className="ep-in" />Fees received</span><span><i className="ep-out" />Expenses + salaries</span></div>
      </div>

      <div className="ep-chart" role="img" aria-label="Fees received against expenses and salaries for each month. The same figures are in the table below.">
        <div className="ep-axis">{[...axis.ticks].reverse().map(t => <span key={t}>{shortMoney(t)}</span>)}<b>Left over</b></div>
        <div className="ep-plot">
          <div className="ep-grid">{axis.ticks.map(t => <i key={t} />)}</div>
          {months.map(m => (
            <div key={m.month} className="ep-col">
              <div className="ep-bars">
                <i className="ep-in" style={{ height: height(m.income) }} />
                <i className="ep-out" style={{ height: height(m.costs) }} />
              </div>
              <div className="ep-tip"><b>{longMonth(m.month)}</b><span>Fees {money(m.income)}</span><span>Expenses {inr(m.expenses)}</span><span>Salaries {noSalaries(m) ? "not run" : inr(m.payroll)}</span></div>
              <span>{shortMonth(m.month)}</span>
              <b className={m.profit < 0 ? "ep-loss" : ""}>{facts.liveMonths.has(m.month) ? money(Math.round(m.profit)) : ""}</b>
            </div>
          ))}
        </div>
      </div>

      <table className="ep-table">
        <thead><tr>{["Month", "Fees received", "Expenses", "Salaries", "Left over", "Share of fees"].map(h => <th key={h} scope="col">{h}</th>)}</tr></thead>
        <tbody>
          <tr className="ep-table__sum"><th scope="row">12 months</th><td>{money(totals.income)}</td><td>{inr(totals.expenses)}</td><td>{inr(totals.payroll)}</td><td className={totals.profit < 0 ? "ep-loss" : ""}>{money(totals.profit)}</td><td>{share(totals.margin)}</td></tr>
          {[...months].reverse().map(m => (
            <tr key={m.month}>
              <th scope="row"><button type="button" onClick={() => onOpen(m.month)}>{longMonth(m.month)}</button></th>
              <td>{money(m.income)}</td><td>{inr(m.expenses)}</td>
              <td>{noSalaries(m) ? <span className="ep-warn">Not run</span> : inr(m.payroll)}</td>
              <td className={m.profit < 0 ? "ep-loss" : ""}><b>{money(m.profit)}</b></td><td>{share(m.margin)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}
