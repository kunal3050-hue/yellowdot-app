/**
 * FeePlans.jsx — the fee catalogue, and the payee details
 * ─────────────────────────────────────────────────────────────────────────────
 * What the school can charge for, defined once per class. This is the screen
 * that makes the monthly run possible: every active monthly plan whose classes
 * match a child becomes a LINE on that child's one invoice.
 *
 * Two things are deliberate here:
 *
 *   - A plan is deactivated, never deleted. Invoice lines carry the planId they
 *     were raised from, and a parent may reprint a bill years later. The row
 *     stays; it just stops being picked up.
 *   - Changing an amount does not touch invoices already raised. A fee revision
 *     applies to the next run, which is why a plan carries effective dates
 *     rather than retrospectively repricing bills a family may have paid.
 *
 * The payee panel is admin-tier and holds the school's own UPI ID. It is the
 * only configuration this module has, and it is two fields: the audit's
 * complaint about the deleted implementation was eleven collections and a
 * 577-line settings screen for one domain.
 */

import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Plus, Wallet } from "lucide-react";
import {
  PageShell, PageHeader, DataTable, Badge, Button, Modal, Input, Select,
  FormGrid, Field, Card, useToast,
} from "../../components/ui";
import { useAuth } from "../../contexts/AuthContext";
import billingService from "../../services/billingService";
import {
  inr, prettyDate, labelFor, ordinalDay,
  FEE_TYPES, CADENCES, DUE_DAY_OPTIONS,
} from "./billingMeta";

export default function FeePlans() {
  const navigate = useNavigate();
  const { canDo } = useAuth();
  const { show: toast } = useToast();

  const canEdit     = canDo("billing", "edit");
  const canEditPayee = canDo("billing", "delete");   // admin tier, as on the server

  const [plans,   setPlans]   = useState([]);
  const [loading, setLoading] = useState(true);
  const [error,   setError]   = useState("");

  const [settings, setSettings] = useState(null);
  const [payee, setPayee]       = useState(null);    // null | { upiId, upiName, ... }
  const [payeeBusy, setPayeeBusy]   = useState(false);
  const [payeeError, setPayeeError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [pl, set] = await Promise.all([
        billingService.listPlans(),
        billingService.getSettings().catch(() => null),
      ]);
      if (pl?.success)  setPlans(pl.plans || []);
      if (set?.success) setSettings(set.settings);
    } catch (err) {
      setError(err.response?.data?.error || err.message || "Could not load fee plans.");
    } finally {
      setLoading(false);
    }
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => { load(); }, [load]);

  // Add and edit live on their own routes rather than in a dialog — the form
  // has two sections and a four-field grid, which overflowed a modal.
  const openNew  = () => navigate("/billing/plans/new");
  const openEdit = (plan) => navigate(`/billing/plans/${plan.planId}/edit`);


  async function toggleActive(plan) {
    try {
      if (plan.active) {
        if (!window.confirm(
          `Stop using "${plan.name}"?\n\nIt will no longer be picked up by the monthly run. ` +
          "Invoices already raised from it are untouched, and it can be switched back on.",
        )) return;
        await billingService.deactivatePlan(plan.planId);
        toast(`"${plan.name}" will no longer be billed.`, "success");
      } else {
        await billingService.updatePlan(plan.planId, { active: true });
        toast(`"${plan.name}" is back in the monthly run.`, "success");
      }
      await load();
    } catch (err) {
      toast(err.response?.data?.error || err.message || "Could not change the plan.", "error");
    }
  }

  async function savePayee() {
    setPayeeBusy(true);
    setPayeeError("");
    try {
      const res = await billingService.updateSettings(payee);
      setSettings(res.settings);
      setPayee(null);
      toast("Billing settings saved.", "success");
    } catch (err) {
      setPayeeError(err.response?.data?.error || err.message || "Could not save the payee details.");
    } finally {
      setPayeeBusy(false);
    }
  }

  const classOptions = useMemo(
    () => [...new Set(plans.flatMap(p => p.classes || []))].map(c => ({ value: c, label: c })),
    [plans],
  );

  const columns = useMemo(() => [
    { key: "name", label: "Fee plan", width: 200, sortable: true, filterable: true },
    {
      key: "feeType", label: "Type", width: 130, sortable: true, filterable: true,
      filterType: "select", filterOptions: FEE_TYPES,
      render: (v) => <Badge variant="neutral">{labelFor(v)}</Badge>,
    },
    {
      key: "amount", label: "Amount", width: 120, sortable: true,
      render: (v) => <strong>{inr(v)}</strong>,
    },
    {
      key: "cadence", label: "Billed", width: 130, sortable: true, filterable: true,
      filterType: "select", filterOptions: CADENCES,
      render: (v) => labelFor(v),
    },
    {
      // A fee can be due before the rest of the bill. Worth a column rather
      // than only living on the edit form: "why is this family overdue?" is
      // answered by the catalogue, not by opening each plan.
      key: "dueDayOfMonth", label: "Due on", width: 120, sortable: true,
      render: (v) => (Number(v) > 0
        ? `${ordinalDay(v)} of the month`
        : <span style={{ color: "var(--yd-text-muted)" }}>With the invoice</span>),
    },
    {
      key: "classes", label: "Applies to", width: 200, sortable: false,
      filterable: true, filterType: "multiselect", filterOptions: classOptions,
      // Three states, not two: named children, specific classes, or everyone.
      // A plan that names children ignores its class list, so showing the
      // classes for one would say the opposite of what it does.
      render: (v, row) => {
        const named = row.studentIds?.length || 0;
        if (named > 0) {
          return (
            <Badge variant="yellow">
              {named === 1 ? "1 named child" : `${named} named children`}
            </Badge>
          );
        }
        if (!v?.length) return <span style={{ color: "var(--yd-text-muted)" }}>Every class</span>;
        return (
          <span style={{ display: "inline-flex", gap: 4, flexWrap: "wrap" }} title={v.join(", ")}>
            {v.slice(0, 2).map(c => <Badge key={c} variant="neutral">{c}</Badge>)}
            {v.length > 2 && (
              <span style={{ fontSize: 11, color: "var(--yd-text-muted)" }}>+{v.length - 2}</span>
            )}
          </span>
        );
      },
    },
    {
      key: "effectiveFrom", label: "From", width: 120, sortable: true,
      render: (v) => (v ? prettyDate(v) : "—"),
    },
    {
      key: "effectiveTo", hidden: true, label: "Until", width: 120, sortable: true,
      render: (v) => (v ? prettyDate(v) : "—"),
    },
    {
      key: "active", label: "Status", width: 110, sortable: true, filterable: true,
      filterType: "select",
      filterOptions: [{ value: true, label: "In use" }, { value: false, label: "Not in use" }],
      render: (v) => <Badge variant={v ? "success" : "neutral"}>{v ? "In use" : "Not in use"}</Badge>,
    },
    ...(canEdit ? [{
      key: "_actions", label: "", width: 160, sortable: false,
      render: (_v, row) => (
        <span style={{ display: "inline-flex", gap: 6 }}>
          <Button variant="outline" size="xs" onClick={(e) => { e.stopPropagation(); openEdit(row); }}>
            Edit
          </Button>
          <Button variant="ghost" size="xs" onClick={(e) => { e.stopPropagation(); toggleActive(row); }}>
            {row.active ? "Stop" : "Resume"}
          </Button>
        </span>
      ),
    }] : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ], [classOptions, canEdit]);

  return (
    <PageShell
      header={
        <PageHeader
          title="Fee Plans"
          tag="Billing & Payments"
          subtitle={`${plans.length} plan${plans.length === 1 ? "" : "s"} · ${plans.filter(p => p.active).length} in use`}
          backLabel="Billing"
          onBack={() => navigate("/billing")}
          onRefresh={load}
          primaryAction={canEdit ? {
            label: "Add a fee plan",
            icon: <Plus size={14} strokeWidth={2} />,
            onClick: openNew,
          } : undefined}
          secondaryActions={canEditPayee && settings ? [{
            key: "payee",
            label: "Billing settings",
            onClick: () => {
              setPayeeError("");
              setPayee({
                schoolName:    settings.schoolName || "",
                upiId:         settings.upiId || "",
                upiName:       settings.upiName || "",
                receiptFooter: settings.receiptFooter || "",
                dueDayOfMonth:   settings.dueDayOfMonth ?? 0,
                autoGenerateDay: settings.autoGenerateDay ?? 0,
                mailInvoices:    settings.mailInvoices === true,
                mailReceipts:    settings.mailReceipts === true,
              });
            },
          }] : undefined}
        />
      }
    >
      {error && <div className="yd-inline-error">{error}</div>}

      {canEditPayee && settings && !settings.upiId && !loading && (
        <Card className="yd-payee-nudge">
          <Wallet size={16} strokeWidth={2} aria-hidden="true" />
          <div>
            <strong>No UPI ID set.</strong> Families will not see a QR code to scan on
            their bills until the school's UPI ID is added.
          </div>
          <Button
            variant="primary" size="sm"
            onClick={() => {
              setPayeeError("");
              setPayee({
                schoolName: settings.schoolName || "", upiId: "",
                upiName: "", receiptFooter: settings.receiptFooter || "",
                dueDayOfMonth:   settings.dueDayOfMonth ?? 0,
                autoGenerateDay: settings.autoGenerateDay ?? 0,
                mailInvoices:    settings.mailInvoices === true,
                mailReceipts:    settings.mailReceipts === true,
              });
            }}
          >
            Add it
          </Button>
        </Card>
      )}

      <DataTable
        tableId="billing-fee-plans"
        columns={columns}
        data={plans}
        loading={loading}
        entityLabel="fee plans"
        searchPlaceholder="Search fee plans…"
        exportFilename="fee-plans"
        exportTitle="Fee plans"
        empty={{
          title: "No fee plans yet",
          description: canEdit
            ? "Add what the school charges — tuition, daycare, transport. The monthly run puts every plan a child matches onto one invoice."
            : "Fee plans set up by your administrator will appear here.",
          action: canEdit ? { label: "Add a fee plan", onClick: openNew } : undefined,
        }}
      />


      {/* ── Payee details ──────────────────────────────────────────────── */}
      <Modal
        isOpen={Boolean(payee)}
        onClose={() => setPayee(null)}
        title="Billing settings"
        size="default"
        footer={null}
      >
        {payee && (
          <>
            <p className="yd-modal-lede">
              The school's own UPI ID, used to build the QR code a family scans on their
              bill. They confirm the payment in their own app, and staff record it once
              it arrives — nothing here moves money, and no payment provider is involved.
            </p>

            <FormGrid>
              <Field label="School name" hint="Printed on receipts">
                <Input
                  value={payee.schoolName}
                  onChange={(e) => setPayee(p => ({ ...p, schoolName: e.target.value }))}
                  maxLength={120}
                />
              </Field>
              <Field label="UPI ID" hint="Looks like name@bank">
                <Input
                  value={payee.upiId}
                  onChange={(e) => setPayee(p => ({ ...p, upiId: e.target.value }))}
                  placeholder="school@bank"
                />
              </Field>
              <Field label="Payee name" hint="What the family sees in their UPI app">
                <Input
                  value={payee.upiName}
                  onChange={(e) => setPayee(p => ({ ...p, upiName: e.target.value }))}
                  maxLength={120}
                />
              </Field>
              <Field label="Receipt footer" hint="Optional line at the foot of a receipt">
                <Input
                  value={payee.receiptFooter}
                  onChange={(e) => setPayee(p => ({ ...p, receiptFooter: e.target.value }))}
                  maxLength={300}
                />
              </Field>
            </FormGrid>

            <div className="yd-setting-block">
              <Field
                label="Invoices are due on"
                hint={payee.dueDayOfMonth > 0
                  ? `Every invoice is due by the ${ordinalDay(payee.dueDayOfMonth)} of the month it covers. A fee plan can ask for its own amount earlier than this.`
                  : "The last day of the month the invoice covers. Pick a day to ask for payment sooner."}
              >
                <Select
                  value={String(payee.dueDayOfMonth ?? 0)}
                  onChange={(e) => setPayee(p => ({ ...p, dueDayOfMonth: Number(e.target.value) }))}
                  options={[
                    { value: "0", label: "The last day of the month" },
                    ...DUE_DAY_OPTIONS.slice(1),
                  ]}
                />
              </Field>
            </div>

            <div className="yd-setting-block">
              <Field
                label="Raise invoices automatically"
                hint={payee.autoGenerateDay > 0
                  ? `Every month on day ${payee.autoGenerateDay}, the month's invoices are raised without anyone clicking. Nobody is billed twice if it runs more than once.`
                  : "Off — somebody has to open Invoices and press Run this month."}
              >
                <Select
                  value={String(payee.autoGenerateDay ?? 0)}
                  onChange={(e) => setPayee(p => ({ ...p, autoGenerateDay: Number(e.target.value) }))}
                  options={[
                    { value: "0", label: "Off — I will run it by hand" },
                    // Capped at 28: a 29th, 30th or 31st never arrives in
                    // February, so that month would silently go unbilled.
                    ...Array.from({ length: 28 }, (_, i) => ({
                      value: String(i + 1),
                      label: `On day ${i + 1} of each month`,
                    })),
                  ]}
                />
              </Field>

              {payee.autoGenerateDay > 0 && (
                <p className="yd-setting-block__warn">
                  This charges every enrolled family on its own. Check the fee plans
                  are right first — a wrong amount goes out to everyone at once.
                </p>
              )}
            </div>

            <div className="yd-setting-block">
              <Field
                label="Email the bill to parents"
                hint={payee.mailInvoices
                  ? "When an invoice is raised, both parents on the child's record are emailed it with a PDF attached. A child with no email on file is skipped and flagged."
                  : "Off — a bill only reaches a family if they open the app."}
              >
                <Select
                  value={payee.mailInvoices ? "on" : "off"}
                  onChange={(e) => setPayee(p => ({ ...p, mailInvoices: e.target.value === "on" }))}
                  options={[
                    { value: "off", label: "Off — do not email invoices" },
                    { value: "on",  label: "Email both parents when a bill is raised" },
                  ]}
                />
              </Field>
            </div>

            <div className="yd-setting-block">
              <Field
                label="Email the receipt to parents"
                hint={payee.mailReceipts
                  ? "When a payment is recorded, both parents are emailed the receipt with a PDF to keep."
                  : "Off — a family has to ask for proof of payment."}
              >
                <Select
                  value={payee.mailReceipts ? "on" : "off"}
                  onChange={(e) => setPayee(p => ({ ...p, mailReceipts: e.target.value === "on" }))}
                  options={[
                    { value: "off", label: "Off — do not email receipts" },
                    { value: "on",  label: "Email both parents when a payment is recorded" },
                  ]}
                />
              </Field>

              {(payee.mailInvoices || payee.mailReceipts) && (
                <>
                  <p className="yd-setting-block__warn">
                    Nothing is sent until the server has mail credentials configured.
                    Switching this on with the monthly run also on emails every enrolled
                    family — send yourself one bill first and read it.
                  </p>
                  <p className="yd-setting-block__warn">
                    Mail goes out from KUE BOXS, with your school&rsquo;s contact email
                    in Cc and as the reply address, so a parent who replies reaches you
                    and not us. Set that address in Settings &rarr; School first — while
                    it is blank, replies have nowhere to go.
                  </p>
                </>
              )}
            </div>

            {payeeError && <div className="yd-inline-error">{payeeError}</div>}

            <div className="yd-modal-actions">
              <Button variant="ghost" onClick={() => setPayee(null)} disabled={payeeBusy}>
                Cancel
              </Button>
              <Button variant="primary" loading={payeeBusy} onClick={savePayee}>
                Save
              </Button>
            </div>
          </>
        )}
      </Modal>
    </PageShell>
  );
}
