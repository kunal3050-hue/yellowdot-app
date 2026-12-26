/**
 * Store.jsx — Parent Module · School Store
 * ────────────────────────────────────────────────────────────────────────────
 * Uniforms, books and kits the school sells. The parent picks sizes and
 * quantities for one child and places an order; they pay at the school office
 * (cash or UPI) and collect it there. Nothing is charged in the app and
 * nothing is added to the fee bill. Their orders, with status, are below.
 *
 * Reads /api/parent/store and /api/parent/store/orders (ownership-scoped).
 * Theme tokens only.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import useParentProfile from "../hooks/useParentProfile";
import { getStore, getStoreOrders, placeStoreOrder, cancelStoreOrder } from "../services/parentService";
import { colors, spacing, radius, shadows, typography, layout } from "../theme";
import { formatNumber, formatDate } from "../../../i18n/format";
import i18n from "../../../i18n";

const rupees = v => `₹${formatNumber(v, { maximumFractionDigits: 2 })}`;
const errorText = (e, fallback) => e?.response?.data?.error || e?.message || fallback;

function Card({ children, style }) {
  return (
    <div style={{
      background: colors.surface.card, borderRadius: radius.card, boxShadow: shadows.card,
      border: `1px solid ${colors.surface.border}`, padding: spacing.lg, ...style,
    }}>{children}</div>
  );
}

function Pill({ selected, onClick, children, disabled }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={selected} disabled={disabled} style={{
      padding: `${spacing.xs}px ${spacing.md}px`, borderRadius: radius.pill, cursor: disabled ? "not-allowed" : "pointer", fontSize: 14, minHeight: 40,
      border: `1.5px solid ${selected ? colors.yellow500 : colors.surface.border}`,
      background: selected ? colors.yellow100 : disabled ? colors.gray100 : colors.surface.card,
      color: disabled ? colors.text.faint : selected ? colors.text.onYellow : colors.text.secondary, fontWeight: selected ? 700 : 500,
      textDecoration: disabled ? "line-through" : "none",
    }}>{children}</button>
  );
}

function Stepper({ value, max, onChange, label }) {
  const btn = {
    width: 40, height: 40, borderRadius: radius.pill, border: `1px solid ${colors.surface.border}`,
    background: colors.surface.card, fontSize: 20, color: colors.text.primary, cursor: "pointer",
  };
  return (
    <div style={{ display: "flex", alignItems: "center", gap: spacing.sm }} role="group" aria-label={label}>
      <button type="button" style={btn} onClick={() => onChange(Math.max(0, value - 1))} disabled={value === 0} aria-label="−">−</button>
      <span style={{ minWidth: 22, textAlign: "center", fontWeight: 700, color: colors.text.primary }}>{value}</span>
      <button type="button" style={{ ...btn, opacity: value >= max ? 0.4 : 1 }} onClick={() => onChange(Math.min(max, value + 1))} disabled={value >= max} aria-label="+">+</button>
    </div>
  );
}

const STATUS_STYLE = {
  placed:      { bg: colors.warningSoft, fg: colors.warningStrong },
  handed_over: { bg: colors.successSoft, fg: colors.successStrong },
  cancelled:   { bg: colors.gray100,     fg: colors.text.muted },
};

export default function Store() {
  const { t } = useTranslation("parent");
  const { children, loading: profileLoading } = useParentProfile();
  const [activeId, setActiveId] = useState(null);
  const [groups, setGroups] = useState(null);
  const [orders, setOrders] = useState([]);
  const [pick, setPick] = useState({});     // group name → chosen itemId
  const [cart, setCart] = useState({});     // itemId → qty
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const [placing, setPlacing] = useState(false);
  const [placed, setPlaced] = useState(null);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- picks the first child once the profile has loaded
    if (!activeId && children.length) setActiveId(children[0].studentId);
  }, [children, activeId]);

  const load = useCallback(async () => {
    setError("");
    try {
      const [g, o] = await Promise.all([getStore(), getStoreOrders()]);
      setGroups(g);
      setOrders(o);
    } catch (e) { setError(errorText(e, i18n.t("parent:store.loadFailed"))); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const variants = useMemo(() => Object.fromEntries((groups || []).flatMap(g => g.variants.map(v => [v.itemId, { ...v, group: g.name }]))), [groups]);
  const lines = Object.entries(cart).filter(([id, q]) => q > 0 && variants[id]);
  const total = lines.reduce((s, [id, q]) => s + variants[id].price * q, 0);
  const childName = id => (children.find(c => c.studentId === id)?.studentName || "").split(" ")[0];

  async function submit() {
    setPlacing(true); setError("");
    try {
      const order = await placeStoreOrder({ studentId: activeId, note, lines: lines.map(([itemId, qty]) => ({ itemId, qty })) });
      setCart({}); setNote(""); setPlaced(order);
      await load();
    } catch (e) { setError(errorText(e, i18n.t("parent:store.orderFailed"))); await load(); }
    finally { setPlacing(false); }
  }

  async function cancel(id) {
    setError("");
    try { await cancelStoreOrder(id); await load(); }
    catch (e) { setError(errorText(e, i18n.t("parent:store.cancelFailed"))); }
  }

  return (
    <div style={{ padding: spacing.lg, paddingBottom: lines.length ? 150 : spacing.lg, display: "flex", flexDirection: "column", gap: spacing.lg }}>
      <header style={{ padding: `${spacing.xs}px ${spacing.xs}px 0` }}>
        <h1 style={{ ...typography.h1, color: colors.text.primary, margin: 0 }}>{t("store.title")}</h1>
        <p style={{ ...typography.caption, color: colors.text.muted, margin: `${spacing.xs}px 0 0` }}>{t("store.subtitle")} 🛍️</p>
      </header>

      {error && (
        <div role="alert" style={{ padding: spacing.md, borderRadius: radius.lg, background: colors.dangerSoft, border: `1px solid ${colors.dangerBorder}`, color: colors.dangerStrong, fontSize: 14 }}>
          {error}
        </div>
      )}

      {placed && (
        <Card style={{ background: colors.successSoft, borderColor: colors.successBorder }}>
          <strong style={{ color: colors.successStrong }}>{t("store.placedTitle", { number: placed.number })}</strong>
          <p style={{ margin: `${spacing.xs}px 0 0`, color: colors.text.secondary, fontSize: 14 }}>{t("store.placedBody", { total: rupees(placed.total) })}</p>
        </Card>
      )}

      {children.length > 1 && (
        <div>
          <div style={{ fontSize: 13, color: colors.text.muted, marginBottom: spacing.xs }}>{t("store.orderFor")}</div>
          <div style={{ display: "flex", gap: spacing.xs, flexWrap: "wrap" }}>
            {children.map(c => (
              <Pill key={c.studentId} selected={c.studentId === activeId} onClick={() => setActiveId(c.studentId)}>
                {(c.studentName || c.studentId).split(" ")[0]}
              </Pill>
            ))}
          </div>
        </div>
      )}

      {!groups && !error ? (
        <div style={{ height: 160, borderRadius: radius.card, background: colors.gray100 }} />
      ) : groups && !groups.length ? (
        <Card style={{ textAlign: "center" }}>
          <div style={{ fontSize: 32 }} aria-hidden="true">🛍️</div>
          <p style={{ ...typography.body, color: colors.text.muted, margin: `${spacing.sm}px 0 0` }}>{t("store.empty")}</p>
        </Card>
      ) : groups && (
        <section style={{ display: "flex", flexDirection: "column", gap: spacing.md }}>
          {groups.map(g => {
            const sized = g.variants.length > 1 || !!g.variants[0].label;
            const picked = g.variants.find(v => v.itemId === pick[g.name] && v.available > 0);
            const chosenId = picked?.itemId || (g.variants.find(v => v.available > 0) || g.variants[0]).itemId;
            const chosen = g.variants.find(v => v.itemId === chosenId);
            const inCart = g.variants.reduce((n, v) => n + (cart[v.itemId] || 0), 0);
            return (
              <Card key={g.name} style={{ padding: spacing.md }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: spacing.md, alignItems: "baseline" }}>
                  <div style={{ fontWeight: 700, fontSize: 16, color: colors.text.primary }}>{g.name}</div>
                  {chosen && <div style={{ fontWeight: 700, color: colors.text.primary, whiteSpace: "nowrap" }}>{rupees(chosen.price)}</div>}
                </div>
                <div style={{ fontSize: 12, color: colors.text.muted, marginTop: 2 }}>{g.categoryLabel}</div>
                {g.note && <p style={{ fontSize: 14, color: colors.text.secondary, margin: `${spacing.xs}px 0 0` }}>{g.note}</p>}
                {sized && (
                  <div style={{ display: "flex", gap: spacing.xs, flexWrap: "wrap", marginTop: spacing.sm }}>
                    {g.variants.map(v => (
                      <Pill key={v.itemId} selected={v.itemId === chosenId} disabled={v.available === 0}
                        onClick={() => setPick(p => ({ ...p, [g.name]: v.itemId }))}>
                        {v.label || g.name}{cart[v.itemId] ? ` · ${cart[v.itemId]}` : ""}
                      </Pill>
                    ))}
                  </div>
                )}
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: spacing.sm }}>
                  <span style={{ fontSize: 13, color: chosen?.available ? colors.text.muted : colors.dangerStrong }}>
                    {!chosen || chosen.available === 0 ? t("store.outOfStock")
                      : chosen.available <= 5 ? t("store.fewLeft", { count: chosen.available }) : t("store.inStock")}
                    {inCart > 0 && sized ? ` · ${t("store.inBag", { count: inCart })}` : ""}
                  </span>
                  {chosen && chosen.available > 0 && (
                    <Stepper label={g.name} value={cart[chosen.itemId] || 0} max={Math.min(chosen.available, 20)}
                      onChange={q => { setPlaced(null); setCart(c => ({ ...c, [chosen.itemId]: q })); }} />
                  )}
                </div>
              </Card>
            );
          })}
        </section>
      )}

      {orders.length > 0 && (
        <section style={{ display: "flex", flexDirection: "column", gap: spacing.sm }}>
          <h2 style={{ ...typography.h2, color: colors.text.primary, margin: 0 }}>{t("store.myOrders")}</h2>
          {orders.map(o => {
            const st = STATUS_STYLE[o.status] || STATUS_STYLE.placed;
            return (
              <Card key={o.id} style={{ padding: spacing.md }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: spacing.sm }}>
                  <div style={{ fontWeight: 700, color: colors.text.primary }}>#{o.number} · {o.studentName.split(" ")[0] || childName(o.studentId)}</div>
                  <span style={{ fontSize: 12, fontWeight: 700, padding: "2px 10px", borderRadius: radius.pill, background: st.bg, color: st.fg, whiteSpace: "nowrap" }}>
                    {t(`store.status.${o.status}`)}
                  </span>
                </div>
                <div style={{ fontSize: 12, color: colors.text.muted, marginTop: 2 }}>{o.createdAt ? formatDate(new Date(o.createdAt), { day: "numeric", month: "short" }) : ""}</div>
                <ul style={{ margin: `${spacing.xs}px 0 0`, paddingLeft: 18, fontSize: 14, color: colors.text.secondary }}>
                  {o.lines.map(l => <li key={l.itemId}>{l.qty} × {l.name}{l.variantLabel ? ` (${l.variantLabel})` : ""}</li>)}
                </ul>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: spacing.sm }}>
                  <span style={{ fontWeight: 700, color: colors.text.primary }}>
                    {rupees(o.total)} · <span style={{ fontWeight: 500, color: o.paid ? colors.successStrong : colors.text.muted }}>{o.paid ? t("store.paid") : o.status === "cancelled" ? "" : t("store.payAtSchool")}</span>
                  </span>
                  {o.status === "placed" && !o.paid && (
                    <button type="button" onClick={() => cancel(o.id)} style={{ background: "none", border: "none", color: colors.dangerStrong, fontWeight: 600, cursor: "pointer", minHeight: 40 }}>
                      {t("store.cancel")}
                    </button>
                  )}
                </div>
                {o.status === "cancelled" && !o.cancelledByParent && o.cancelReason && (
                  <p style={{ fontSize: 13, color: colors.text.muted, margin: `${spacing.xs}px 0 0` }}>{t("store.cancelledBySchool", { reason: o.cancelReason })}</p>
                )}
              </Card>
            );
          })}
        </section>
      )}

      {lines.length > 0 && (
        <div style={{
          position: "fixed", left: spacing.lg, right: spacing.lg, zIndex: 40, padding: spacing.md,
          bottom: `calc(${layout.safeBottom} + ${spacing.md * 2}px + ${layout.dockHeight}px)`,
          background: colors.surface.card, borderRadius: radius.card, boxShadow: shadows.lg, border: `1px solid ${colors.surface.border}`,
        }}>
          <div style={{ maxWidth: 560, margin: "0 auto", display: "flex", flexDirection: "column", gap: spacing.sm }}>
            <input value={note} onChange={e => setNote(e.target.value)} maxLength={300} placeholder={t("store.notePlaceholder")}
              style={{ minHeight: 40, padding: `0 ${spacing.md}px`, borderRadius: radius.lg, border: `1px solid ${colors.surface.border}`, fontSize: 14 }} />
            <button type="button" onClick={submit} disabled={placing || !activeId} style={{
              minHeight: 48, borderRadius: radius.pill, border: "none", background: colors.yellow500, color: colors.text.onYellow,
              fontWeight: 700, fontSize: 16, cursor: "pointer", opacity: placing ? 0.6 : 1,
            }}>
              {placing ? t("store.placing") : t("store.placeOrder", { count: lines.reduce((n, [, q]) => n + q, 0), total: rupees(total), name: childName(activeId) })}
            </button>
          </div>
        </div>
      )}
      {!profileLoading && !children.length && (
        <p style={{ ...typography.caption, color: colors.text.muted, margin: 0 }}>{t("store.noChild")}</p>
      )}
    </div>
  );
}
