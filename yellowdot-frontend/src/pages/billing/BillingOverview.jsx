/**
 * BillingOverview.jsx — "what do I have to do about money today"
 * ─────────────────────────────────────────────────────────────────────────────
 * The one screen Billing opens to, and the module's single dashboard.
 *
 * Every figure comes from GET /api/billing/summary and GET /api/billing/
 * outstanding, the module's only two aggregations, so no two surfaces can
 * disagree about what a family owes. This screen computes no money of its own;
 * it only groups and counts what those two return.
 *
 * ── What this screen replaced, and why ───────────────────────────────────────
 * The first version was four KPI cards, an aging chart and a twenty-row table
 * behind six toolbar controls. Looked at on a real school it had three faults:
 *
 *   1. **It called eighteen never-invoiced families "Clear".** The family
 *      rollup had no "never billed" case, so it fell through to Clear — green,
 *      settled — while the By child tab beside it called the very same children
 *      Not billed. The fix is in billingService.getOutstanding; this screen
 *      then leads with that number instead of hiding it, because a school that
 *      has not billed most of its families has one problem and it is not
 *      collection.
 *   2. **The four cards could not be reconciled by eye.** "Outstanding ₹32,000
 *      across 20 families" when two families owed anything, and "0% of ₹7,000
 *      billed" sitting beside a ₹32,000 balance — two denominators, no stated
 *      relationship. They are now one band, read left to right as one sentence:
 *      billed → collected → still owed → of that, overdue.
 *   3. **Nothing on it was a next step.** Twenty rows, no row action, and a
 *      family row that was not even clickable.
 *
 * ── Counts are the views ─────────────────────────────────────────────────────
 * Not billed / Overdue / Owing / Paid up are the filter, as on Gate Register,
 * Visitors, Students, Vaccination and Classes. There is no Filters menu, no
 * saved views and no column picker: with four states and one search box there
 * is nothing left for them to do.
 *
 * The page opens on Not billed whenever anything sits in it. Overdue money is
 * louder, but a bill nobody raised cannot be chased, and the setup gap is the
 * one a school cannot see from anywhere else in the product.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, ChevronRight, Download, Search, Wallet } from "lucide-react";
import { PageShell, PageHeader, PageError, Button } from "../../components/ui";
import { runExport } from "../../components/ui/DataTable/dataTableExport";
import billingService from "../../services/billingService";
import { AGING_BUCKETS, inr, prettyDate, prettyPeriod } from "./billingMeta";

/**
 * The four states a family or child can be in, in the order a school cares
 * about them. `key` matches the status string both rollups return, so the two
 * views can never drift apart — that drift is the bug this screen was rebuilt
 * around.
 */
const VIEWS = [
  { id: "Not billed",  label: "Not billed" },
  { id: "Overdue",     label: "Overdue", tone: "danger" },
  { id: "Outstanding", label: "Owing" },
  { id: "Clear",       label: "Paid up" },
];

/** Days between an ISO date and today, or null when there is no date. */
function daysSince(iso) {
  if (!iso) return null;
  const then = Date.parse(`${iso}T00:00:00`);
  if (Number.isNaN(then)) return null;
  const days = Math.floor((Date.now() - then) / 86400000);
  return days > 0 ? days : null;
}

/** "250 days over", "due 5 Dec", or "" — the one thing worth saying per row. */
function whenLine(row) {
  const over = daysSince(row.oldestDueDate);
  if (over) return `${over} days over`;
  if (row.oldestDueDate) return `due ${prettyDate(row.oldestDueDate)}`;
  return "";
}

/**
 * Billed → collected → still owed → of that, overdue. One row, read as a
 * sentence, with the collection bar under it so the percentage has something
 * to be a percentage of.
 */
function MoneyBand({ summary, loading }) {
  const billed    = summary?.billedThisMonth ?? 0;
  const collected = summary?.collectedThisMonth ?? 0;
  const rate      = summary?.collectionRate ?? 0;
  // The last non-empty bucket is the oldest money. AGING_BUCKETS is the same
  // ordered list the backend buckets by, so this cannot drift from it.
  const oldest = AGING_BUCKETS
    .filter(b => b.key !== "current" && (summary?.aging?.[b.key] || 0) > 0)
    .pop();

  return (
    <div className="bl-band" aria-busy={loading || undefined}>
      <div className="bl-band__figures">
        <div className="bl-fig">
          <span className="bl-fig__label">Billed this month</span>
          <span className="bl-fig__value">{inr(billed)}</span>
        </div>
        <div className="bl-fig">
          <span className="bl-fig__label">Collected</span>
          <span className="bl-fig__value">{inr(collected)}</span>
        </div>
        <div className="bl-fig">
          <span className="bl-fig__label">Still owed, all time</span>
          <span className="bl-fig__value">{inr(summary?.outstanding ?? 0)}</span>
        </div>
        <div className="bl-fig">
          <span className="bl-fig__label">Of that, overdue</span>
          <span className="bl-fig__value bl-fig__value--danger">
            {inr(summary?.overdueAmount ?? 0)}
          </span>
        </div>
      </div>

      <div className="bl-band__bar">
        {/* Never zero-width: a sliver says "almost nothing", an empty track
            says "this bar is broken". */}
        <span
          className="bl-band__fill"
          style={{ width: `${billed > 0 ? Math.max(1.5, Math.min(100, rate)) : 0}%` }}
        />
      </div>
      <p className="bl-band__note">
        {billed > 0
          ? `${rate}% of ${prettyPeriod(summary?.period)} collected`
          : `Nothing billed for ${prettyPeriod(summary?.period)} yet`}
        {oldest ? ` · oldest unpaid money is ${oldest.label.toLowerCase()} overdue` : ""}
      </p>
    </div>
  );
}

/** One family or one child, with the single thing to do about them. */
function Row({ row, byChild, expanded, onToggle, onOpen, onPlans }) {
  const notBilled = row.status === "Not billed";
  const name = byChild
    ? row.studentName
    : row.children.map(c => c.studentName).join(", ");
  const sub = byChild
    ? [row.class, notBilled ? "no bill raised" : `${row.invoiceCount} bill${row.invoiceCount === 1 ? "" : "s"}`, whenLine(row)]
    : [`${row.childCount} child${row.childCount === 1 ? "" : "ren"}`,
       notBilled ? "no bill raised" : `${row.invoiceCount} bill${row.invoiceCount === 1 ? "" : "s"}`];

  const canExpand = !byChild && row.childCount > 1;

  return (
    <li className={`bl-row ${notBilled ? "bl-row--quiet" : ""}`}>
      <button
        type="button"
        className="bl-row__main"
        aria-expanded={canExpand ? expanded : undefined}
        onClick={() => (canExpand ? onToggle() : onOpen(byChild ? row.studentId : row.children[0]?.studentId))}
      >
        <span className="bl-row__who">
          <span className="bl-row__name">{name || "—"}</span>
          <span className="bl-row__sub">{sub.filter(Boolean).join(" · ")}</span>
        </span>
        <span className={`bl-row__amount ${row.status === "Overdue" ? "bl-row__amount--danger" : ""}`}>
          {row.balance > 0 ? inr(row.balance) : <span className="bl-row__dash">—</span>}
        </span>
        {canExpand && <ChevronRight size={16} className={`bl-row__chev ${expanded ? "bl-row__chev--open" : ""}`} />}
      </button>

      <Button
        variant="outline"
        size="sm"
        onClick={() => (notBilled ? onPlans() : onOpen(byChild ? row.studentId : row.children[0]?.studentId))}
      >
        {notBilled ? "Set up fees" : "Open bills"}
      </Button>

      {canExpand && expanded && (
        <ul className="bl-kids">
          {row.children.map(kid => (
            <li key={kid.studentId}>
              <button type="button" onClick={() => onOpen(kid.studentId)}>
                <span>{kid.studentName}</span>
                <span className="bl-kids__class">{kid.class}</span>
                <span className="bl-kids__amount">{kid.balance > 0 ? inr(kid.balance) : "—"}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export default function BillingOverview() {
  const navigate = useNavigate();

  const [summary,  setSummary]  = useState(null);
  const [students, setStudents] = useState([]);
  const [families, setFamilies] = useState([]);
  const [totals,   setTotals]   = useState(null);
  const [loading,  setLoading]  = useState(true);
  const [error,    setError]    = useState("");
  const [byChild,  setByChild]  = useState(false);
  const [view,     setView]     = useState(null);
  const [query,    setQuery]    = useState("");
  const [open,     setOpen]     = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [s, o] = await Promise.all([
        billingService.getSummary(),
        billingService.getOutstanding(),
      ]);
      if (s?.success) setSummary(s.summary || null);
      if (o?.success) {
        setStudents(o.students || []);
        setFamilies(o.families || []);
        setTotals(o.totals || null);
      }
    } catch (err) {
      setError(err.response?.data?.error || err.message || "Could not load billing.");
    } finally {
      setLoading(false);
    }
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load]);

  const rows = byChild ? students : families;

  const counts = useMemo(() => {
    const out = { "Not billed": 0, Overdue: 0, Outstanding: 0, Clear: 0 };
    for (const r of rows) if (r.status in out) out[r.status] += 1;
    return out;
  }, [rows]);

  // Opens on the setup gap when there is one — see the header for why that
  // beats opening on overdue money. Only until the user picks a view.
  const active = view ?? (VIEWS.find(v => counts[v.id] > 0)?.id || "Not billed");

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return rows
      .filter(r => r.status === active)
      .filter(r => !q || (byChild
        ? `${r.studentName} ${r.class}`.toLowerCase().includes(q)
        : r.children.some(c => c.studentName.toLowerCase().includes(q))));
  }, [rows, active, query, byChild]);

  const notBilledChildren = useMemo(
    () => students.filter(s => s.status === "Not billed").length,
    [students],
  );

  const download = () => runExport(
    "csv",
    visible,
    byChild
      ? [{ label: "Child", key: "studentName" }, { label: "Class", key: "class" },
         { label: "Bills", key: "invoiceCount" }, { label: "Billed", key: "billed" },
         { label: "Paid", key: "paid" }, { label: "Outstanding", key: "balance" },
         { label: "Status", key: "status" }]
      : [{ label: "Family", key: "children", exportValue: (v) => v.map(c => c.studentName).join(" / ") },
         { label: "Children", key: "childCount" }, { label: "Bills", key: "invoiceCount" },
         { label: "Billed", key: "billed" }, { label: "Paid", key: "paid" },
         { label: "Outstanding", key: "balance" }, { label: "Status", key: "status" }],
    { filename: `billing-${active.toLowerCase().replace(/\s+/g, "-")}` },
  );

  if (error && !summary) {
    return (
      <PageShell header={<PageHeader title="Billing" tag="Billing & Payments" />}>
        <PageError message={error} onRetry={load} />
      </PageShell>
    );
  }

  return (
    <PageShell
      className="bl"
      header={
        <PageHeader
          title="Billing"
          tag="Billing & Payments"
          subtitle={
            totals
              ? `${prettyPeriod(summary?.period)} · ${totals.students} child${totals.students === 1 ? "" : "ren"}`
              : "Fees, invoices and payments"
          }
          onRefresh={load}
          primaryAction={{
            label: "Invoices",
            icon: <Wallet size={14} strokeWidth={2} />,
            onClick: () => navigate("/billing/invoices"),
          }}
          secondaryActions={[
            { key: "plans", label: "Fee Plans", onClick: () => navigate("/billing/plans") },
          ]}
        />
      }
      kpis={<MoneyBand summary={summary} loading={loading} />}
    >
      {!loading && notBilledChildren > 0 && (
        <div className="bl-alert" role="status">
          <AlertTriangle size={18} strokeWidth={2} aria-hidden="true" />
          <div>
            <strong>
              {notBilledChildren} child{notBilledChildren === 1 ? " has" : "ren have"} never been billed
            </strong>
            <span>No invoice has ever been raised for them, so they are not &ldquo;paid up&rdquo;.</span>
          </div>
          <Button variant="outline" size="sm" onClick={() => navigate("/billing/plans")}>
            Set up fees
          </Button>
        </div>
      )}

      <div className="bl-views">
        <div className="bl-views__tabs">
        {VIEWS.map(v => (
          <button
            key={v.id}
            type="button"
            aria-pressed={active === v.id}
            onClick={() => { setView(v.id); setOpen(""); }}
          >
            {v.label}{" "}
            <b className={v.tone === "danger" && counts[v.id] ? "bl-warn" : undefined}>
              {loading ? "–" : counts[v.id]}
            </b>
          </button>
        ))}
        </div>

        <div className="bl-views__right">
          <label className="bl-search">
            <Search size={15} strokeWidth={2} aria-hidden="true" />
            <input
              type="search"
              value={query}
              placeholder={byChild ? "Search children…" : "Search families…"}
              aria-label={byChild ? "Search children" : "Search families"}
              onChange={e => setQuery(e.target.value)}
            />
          </label>
          <button
            type="button"
            className="bl-toggle"
            aria-pressed={byChild}
            onClick={() => { setByChild(b => !b); setOpen(""); }}
          >
            By child
          </button>
          <button
            type="button"
            className="bl-toggle"
            onClick={download}
            disabled={visible.length === 0}
            aria-label="Download this list"
          >
            <Download size={15} strokeWidth={2} aria-hidden="true" />
          </button>
        </div>
      </div>

      {loading ? (
        <p className="bl-empty">Loading…</p>
      ) : visible.length === 0 ? (
        <p className="bl-empty">
          {query
            ? "Nobody here matches that search."
            : `No ${byChild ? "child" : "family"} is ${VIEWS.find(v => v.id === active)?.label.toLowerCase()} right now.`}
        </p>
      ) : (
        <ul className="bl-list">
          {visible.map(row => {
            const id = byChild ? row.studentId : row.groupKey;
            return (
              <Row
                key={id}
                row={row}
                byChild={byChild}
                expanded={open === id}
                onToggle={() => setOpen(o => (o === id ? "" : id))}
                onOpen={(studentId) =>
                  studentId && navigate(`/billing/invoices?studentId=${encodeURIComponent(studentId)}`)}
                onPlans={() => navigate("/billing/plans")}
              />
            );
          })}
        </ul>
      )}
    </PageShell>
  );
}
