/**
 * ExpenseProfit.jsx — Expense & Profit (desktop only)
 * ─────────────────────────────────────────────────────────────────────
 * One page about one month, with a switch to the last 12:
 *   Month     — fees − expenses − salaries = left over, then the month's
 *               expenses with the ones to approve first.
 *   12 months — the same sum for each month.
 *
 * It used to be two tabs, which hid the profit behind the expenses and opened
 * on three boxes of zeros. Approval rules and the arithmetic are the server's
 * and did not change.
 *
 * Desktop only, like Report Center: no phone surface links here (no
 * surfaces.care; the Control Center card is desktopOnly) and on a
 * phone-sized screen the page asks for a computer.
 *
 * URL: ?view=year&month=YYYY-MM (both optional; the default is this month)
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { ChevronLeft, ChevronRight, Download, Monitor, Plus } from "lucide-react";
import { Button, useToast } from "../../components/ui";
import { useIsMobile } from "../../hooks/useIsMobile";
import { schoolToday } from "../../utils/schoolDate";
import expenseService, { expenseError } from "../../services/expenseService";
import { ErrorLine } from "../reportCenter/reportKit";
import ExpenseForm from "./ExpenseForm";
import MonthView from "./MonthView";
import YearView from "./YearView";
import { dateIn, longMonth, shiftMonth, yearLabel } from "./expenseView";
import "./expenseProfit.css";

export default function ExpenseProfit() {
  const isPhone = useIsMobile();
  if (isPhone) return <UseAComputer />;
  return <ExpenseProfitDesktop />;
}

function UseAComputer() {
  return (
    <div className="ep-phone">
      <Monitor size={40} aria-hidden />
      <h1>Open Expense &amp; Profit on a computer</h1>
      <p>
        Expense &amp; Profit has wide tables, receipts and downloads, so it is only available on a laptop or
        desktop. Sign in there with the same account.
      </p>
    </div>
  );
}

function ExpenseProfitDesktop() {
  const { show: toast } = useToast();
  const [params, setParams] = useSearchParams();
  const [meta, setMeta] = useState(null);
  const [error, setError] = useState("");
  const [form, setForm] = useState(null);          // null | { expense } | { start }
  const [refreshKey, setRefreshKey] = useState(0);
  const monthInput = useRef(null);

  const thisMonth = schoolToday().slice(0, 7);
  const asked = params.get("month") || "";
  const month = /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) && asked <= thisMonth ? asked : thisMonth;
  const isYear = params.get("view") === "year";
  const can = meta?.can || {};

  const load = useCallback(async () => {
    setError("");
    try { setMeta(await expenseService.meta()); }
    catch (e) { setError(await expenseError(e, "Could not open Expense & Profit.")); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  function go(nextMonth, year = isYear) {
    const n = new URLSearchParams();
    if (year) n.set("view", "year");
    if (nextMonth !== thisMonth) n.set("month", nextMonth);
    setParams(n, { replace: true });
  }
  const step = isYear ? 12 : 1;
  const forward = () => { const n = shiftMonth(month, step); go(n > thisMonth ? thisMonth : n); };

  function onSaved(saved, wasNew) {
    toast(wasNew
      ? (saved.status === "approved" ? "Expense added." : "Expense added. It will count once an owner or admin approves it.")
      : "Expense saved.", "success");
    setRefreshKey(k => k + 1);
    if (saved.month && saved.month !== month) go(saved.month, false);
  }

  async function onDownload() {
    try { await (isYear ? expenseService.downloadProfit(month, 12) : expenseService.downloadExpenses(month)); }
    catch (e) { toast(await expenseError(e, "Could not download the file."), "error"); }
  }

  const label = isYear ? yearLabel(month) : longMonth(month);

  return (
    <div className="ep">
      <header className="ep-head">
        <h1>Expense &amp; Profit</h1>
        <div className="ep-month" role="group" aria-label={isYear ? "12 months ending" : "Month"}>
          <button type="button" aria-label={isYear ? "Earlier 12 months" : "Previous month"} onClick={() => go(shiftMonth(month, -step))}><ChevronLeft size={18} aria-hidden /></button>
          <button type="button" className="ep-month__name" title="Choose a month" aria-label={`${label}, choose a month`}
            onClick={() => { try { monthInput.current?.showPicker(); } catch { monthInput.current?.focus(); } }}>{label}</button>
          <input ref={monthInput} type="month" tabIndex={-1} aria-label="Choose a month" value={month} max={thisMonth}
            onChange={e => e.target.value && e.target.value <= thisMonth && go(e.target.value)} />
          <button type="button" aria-label={isYear ? "Later 12 months" : "Next month"} disabled={month >= thisMonth} onClick={forward}><ChevronRight size={18} aria-hidden /></button>
        </div>
        <div className="ep-seg" role="group" aria-label="Show">
          <button type="button" aria-pressed={!isYear} onClick={() => go(month, false)}>Month</button>
          <button type="button" aria-pressed={isYear} onClick={() => go(month, true)}>12 months</button>
        </div>
        <span className="ep-gap" />
        {can.export && <Button variant="outline" leftIcon={<Download size={15} aria-hidden />} onClick={onDownload}>Download</Button>}
        {can.create && <Button variant="primary" leftIcon={<Plus size={16} aria-hidden />} onClick={() => setForm({ start: { date: dateIn(month, schoolToday(), 31) } })}>Add expense</Button>}
      </header>

      <ErrorLine error={error} onRetry={load} />
      {!meta && !error && <p className="ep-quiet">Loading…</p>}
      {meta && (isYear
        ? <YearView key={month} month={month} refreshKey={refreshKey} onOpen={m => go(m, false)} />
        : (
          <MonthView key={month} month={month} meta={meta} refreshKey={refreshKey}
            isThisMonth={month === thisMonth}
            onAdd={start => setForm({ start })} onEdit={expense => setForm({ expense })} onMonth={go}
            onChanged={() => setRefreshKey(k => k + 1)} />
        ))}

      {form && <ExpenseForm meta={meta} expense={form.expense} start={form.start} onClose={() => setForm(null)} onSaved={onSaved} />}
    </div>
  );
}
