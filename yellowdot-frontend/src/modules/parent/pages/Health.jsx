/**
 * Health.jsx — Parent Module · Vaccines & growth
 * ────────────────────────────────────────────────────────────────────────────
 * Vaccines: what is due or overdue now, then every dose by age. A parent marks
 * a dose given (date, optional photo of the card) and the school verifies it;
 * with several doses missing (always, before any card is entered) "Add from
 * the card" ticks them all at once;
 * an optional vaccine can be skipped. A dose the school sent back shows why.
 * Growth: the child's weight and height against the WHO lines, from the
 * school's measurements. No percentile or flag is shown here.
 *
 * Reads /api/parent/health (ownership-scoped). Theme tokens only.
 */
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import useParentProfile from "../hooks/useParentProfile";
import { addVaccineCard, getHealth, reportVaccine, skipVaccine, withdrawVaccine } from "../services/parentService";
import CardEntry from "../../../pages/vaccination/CardEntry";
import { cardDoses } from "../../../pages/vaccination/vaccinationMeta";
import { colors, spacing, radius, shadows, typography } from "../theme";
import GrowthChart from "../../../components/growth/GrowthChart";
import { shrinkPhoto } from "../../../utils/shrinkPhoto";
import { useTranslation } from "react-i18next";
import i18n from "../../../i18n";

const errorText = (e, fallback) => e?.response?.data?.error || e?.message || fallback;

function fmtDate(iso) {
  if (!iso) return "";
  const lang = i18n.language === "en" ? "en-IN" : `${i18n.language}-IN-u-nu-latn`;
  return new Date(`${iso.slice(0, 10)}T00:00:00`).toLocaleDateString(lang, { day: "numeric", month: "short", year: "numeric" });
}

function Card({ children, style }) {
  return (
    <div style={{
      background: colors.surface.card, borderRadius: radius.card, boxShadow: shadows.card,
      border: `1px solid ${colors.surface.border}`, padding: spacing.lg, ...style,
    }}>{children}</div>
  );
}

function Pill({ selected, onClick, children }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={selected} style={{
      padding: `${spacing.xs}px ${spacing.md}px`, borderRadius: radius.pill, cursor: "pointer", fontSize: 14, minHeight: 40,
      border: `1.5px solid ${selected ? colors.yellow500 : colors.surface.border}`,
      background: selected ? colors.yellow100 : colors.surface.card,
      color: selected ? colors.text.onYellow : colors.text.secondary, fontWeight: selected ? 700 : 500,
    }}>{children}</button>
  );
}

const TONE = {
  overdue:  () => ({ bg: colors.dangerSoft,  fg: colors.dangerStrong }),
  due:      () => ({ bg: colors.warningSoft, fg: colors.warningStrong }),
  reported: () => ({ bg: colors.infoSoft,    fg: colors.infoStrong }),
  verified: () => ({ bg: colors.successSoft, fg: colors.successStrong }),
  declined: () => ({ bg: colors.gray100,     fg: colors.text.secondary }),
  upcoming: () => ({ bg: colors.gray100,     fg: colors.text.muted }),
  unknown:  () => ({ bg: colors.gray100,     fg: colors.text.muted }),
};

function StatusTag({ status, t }) {
  const tone = (TONE[status] || TONE.upcoming)();
  return (
    <span style={{ fontSize: 12, fontWeight: 700, padding: "3px 10px", borderRadius: radius.pill, background: tone.bg, color: tone.fg, whiteSpace: "nowrap" }}>
      {t(`health.status.${status}`)}
    </span>
  );
}

export default function Health() {
  const { t } = useTranslation("parent");
  const { children, loading: profileLoading } = useParentProfile();
  const [params] = useSearchParams();
  const [activeId, setActiveId] = useState(params.get("child") || null);
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [tab, setTab] = useState("vaccines");
  const [marking, setMarking] = useState(null);   // the dose row being marked
  const [showAll, setShowAll] = useState(false);
  const [chart, setChart] = useState("weight");
  const [addingCard, setAddingCard] = useState(false);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- picks the first child once the profile has loaded
    if (!activeId && children.length) setActiveId(children[0].studentId);
  }, [children, activeId]);

  const load = useCallback(async () => {
    if (!activeId) return;
    setLoading(true); setError("");
    try { setData(await getHealth(activeId)); }
    catch (e) { setError(errorText(e, t("health.loadFailed"))); }
    finally { setLoading(false); }
  }, [activeId, t]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  const child = children.find(c => c.studentId === activeId);
  const first = child?.studentName ? child.studentName.split(" ")[0] : t("medication.yourChild");
  const vaccines = data?.vaccines || [];
  const now = vaccines.filter(v => v.status === "overdue" || v.status === "due");
  const growth = data?.growth;
  const missing = cardDoses(vaccines);
  const noCard = data ? data.cardEntered === false && missing.length > 0 : false;

  const groups = [];
  for (const v of vaccines) {
    const last = groups[groups.length - 1];
    if (last && last.group === v.group) last.doses.push(v); else groups.push({ group: v.group, doses: [v] });
  }
  const shownGroups = showAll ? groups : groups.filter(g => g.doses.some(v => v.status !== "upcoming") || g === groups.find(x => x.doses.some(v => v.status === "upcoming")));

  const undo = async v => {
    if (!window.confirm(t("health.undoConfirm", { vaccine: v.name }))) return;
    try { await withdrawVaccine(activeId, v.code); load(); }
    catch (e) { setError(errorText(e, t("health.saveFailed"))); }
  };

  return (
    <div style={{ padding: spacing.lg, display: "flex", flexDirection: "column", gap: spacing.lg }}>
      <header style={{ padding: `${spacing.xs}px ${spacing.xs}px 0` }}>
        <h1 style={{ ...typography.h1, color: colors.text.primary, margin: 0 }}>{t("health.title")}</h1>
        <p style={{ ...typography.caption, color: colors.text.muted, margin: `${spacing.xs}px 0 0` }}>{t("health.subtitle", { name: first })} 💉</p>
      </header>

      {children.length > 1 && (
        <div style={{ display: "flex", gap: spacing.xs, flexWrap: "wrap" }}>
          {children.map(c => (
            <Pill key={c.studentId} selected={c.studentId === activeId} onClick={() => setActiveId(c.studentId)}>
              {(c.studentName || c.studentId).split(" ")[0]}
            </Pill>
          ))}
        </div>
      )}

      <div style={{ display: "flex", gap: spacing.xs }}>
        <Pill selected={tab === "vaccines"} onClick={() => setTab("vaccines")}>💉 {t("health.vaccines")}</Pill>
        <Pill selected={tab === "growth"} onClick={() => setTab("growth")}>📏 {t("health.growth")}</Pill>
      </div>

      {error && (
        <div role="alert" style={{ padding: spacing.md, borderRadius: radius.lg, background: colors.dangerSoft, border: `1px solid ${colors.dangerBorder}`, color: colors.dangerStrong, fontSize: 14 }}>
          {error} <button onClick={() => load()} style={{ background: "none", border: "none", color: colors.text.secondary, fontWeight: 600, cursor: "pointer" }}>{t("common:actions.retry")}</button>
        </div>
      )}

      {!profileLoading && !children.length ? (
        <Card style={{ textAlign: "center" }}><p style={{ ...typography.body, color: colors.text.muted, margin: 0 }}>{t("health.noChildren")}</p></Card>
      ) : loading && !data ? (
        <div style={{ height: 160, borderRadius: radius.card, background: colors.gray100 }} />
      ) : data && tab === "vaccines" ? (
        <>
          {!data.child.dob && (
            <Card><p style={{ margin: 0, color: colors.text.secondary }}>{t("health.noDob")}</p></Card>
          )}
          {data.child.dob && (noCard || missing.length >= 3) && (
            <Card style={{ background: colors.yellow100, borderColor: colors.yellow500 }}>
              <div style={{ fontWeight: 700, color: colors.text.primary, fontSize: 16 }}>
                {noCard ? t("health.card.title", { name: first }) : t("health.card.titleSome", { count: missing.length })}
              </div>
              <div style={{ ...typography.caption, color: colors.text.secondary, margin: "4px 0 10px" }}>{t("health.card.body")}</div>
              <SmallButton primary onClick={() => setAddingCard(true)}>{t("health.card.add")}</SmallButton>
              {data.counts.reported > 0 && (
                <div style={{ ...typography.caption, color: colors.text.secondary, marginTop: 8 }}>{t("health.waitingSchool", { count: data.counts.reported })}</div>
              )}
            </Card>
          )}
          {data.child.dob && !noCard && missing.length < 3 && (
            <Card style={{ background: now.length ? colors.warningSoft : colors.successSoft, borderColor: "transparent" }}>
              <div style={{ fontWeight: 700, color: now.length ? colors.warningStrong : colors.successStrong, fontSize: 16 }}>
                {now.length ? t("health.needAttention", { count: now.length }) : t("health.allDone", { name: first })}
              </div>
              {data.counts.reported > 0 && (
                <div style={{ ...typography.caption, color: colors.text.secondary, marginTop: 4 }}>{t("health.waitingSchool", { count: data.counts.reported })}</div>
              )}
            </Card>
          )}

          {shownGroups.map(g => (
            <Card key={g.group} style={{ padding: spacing.md }}>
              <div style={{ ...typography.caption, color: colors.text.muted, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4, marginBottom: spacing.xs }}>{g.group}</div>
              {g.doses.map(v => {
                const rec = v.record;
                const canMark = ["overdue", "due", "upcoming"].includes(v.status) || (rec && rec.status === "rejected");
                const own = rec && rec.side === "parent" && (rec.status === "reported" || rec.status === "declined");
                return (
                  <div key={v.code} style={{ padding: `${spacing.sm}px 0`, borderTop: `1px solid ${colors.surface.border}` }}>
                    <div style={{ display: "flex", justifyContent: "space-between", gap: spacing.sm, alignItems: "center" }}>
                      <div style={{ minWidth: 0 }}>
                        <div style={{ fontWeight: 600, color: colors.text.primary }}>
                          {v.name}{v.optional && <span style={{ ...typography.caption, color: colors.text.muted, fontWeight: 400 }}> · {t("health.optional")}</span>}
                        </div>
                        <div style={{ ...typography.caption, color: colors.text.muted }}>
                          {rec && rec.givenOn && rec.status !== "rejected" ? t("health.givenOn", { date: fmtDate(rec.givenOn) })
                            : v.dueDate ? t("health.dueOn", { date: fmtDate(v.dueDate) }) : ""}
                        </div>
                        {rec?.status === "rejected" && (
                          <div style={{ fontSize: 13, color: colors.dangerStrong, marginTop: 2 }}>{t("health.sentBack", { reason: rec.rejectReason })}</div>
                        )}
                      </div>
                      <StatusTag status={v.status} t={t} />
                    </div>
                    {(canMark || own) && (
                      <div style={{ display: "flex", gap: spacing.xs, marginTop: spacing.xs, flexWrap: "wrap" }}>
                        {canMark && <SmallButton primary onClick={() => setMarking(v)}>{t("health.markGiven")}</SmallButton>}
                        {canMark && (v.optional || v.custom) && <SmallButton onClick={async () => {
                          const reason = window.prompt(t("health.skipPrompt", { vaccine: v.name })) ?? null;
                          if (reason === null) return;
                          try { await skipVaccine(activeId, v.code, reason); load(); } catch (e) { setError(errorText(e, t("health.saveFailed"))); }
                        }}>{t("health.skip")}</SmallButton>}
                        {own && <SmallButton onClick={() => undo(v)}>{t("health.undo")}</SmallButton>}
                      </div>
                    )}
                  </div>
                );
              })}
            </Card>
          ))}
          {!showAll && shownGroups.length < groups.length && (
            <button type="button" onClick={() => setShowAll(true)} style={{ background: "none", border: "none", color: colors.text.secondary, fontWeight: 600, cursor: "pointer", fontSize: 14 }}>
              {t("health.showAll")}
            </button>
          )}
          <p style={{ ...typography.caption, color: colors.text.muted, margin: 0 }}>{t("health.iapNote")}</p>
        </>
      ) : data && (
        <>
          {!growth.points.length ? (
            <Card style={{ textAlign: "center" }}>
              <div style={{ fontSize: 32 }} aria-hidden="true">📏</div>
              <p style={{ ...typography.body, color: colors.text.muted, margin: `${spacing.sm}px 0 0` }}>{t("health.noMeasurements", { name: first })}</p>
            </Card>
          ) : (
            <>
              <LatestCard point={growth.points[growth.points.length - 1]} t={t} />
              <Card style={{ padding: spacing.md }}>
                <div style={{ display: "flex", gap: spacing.xs, marginBottom: spacing.sm }}>
                  <Pill selected={chart === "weight"} onClick={() => setChart("weight")}>{t("health.weight")}</Pill>
                  <Pill selected={chart === "height"} onClick={() => setChart("height")}>{t("health.height")}</Pill>
                </div>
                <GrowthChart
                  indicator={chart} bands={growth.bands?.[chart]} points={growth.points}
                  labels={{
                    weight: t("health.weight"), height: t("health.height"), kg: t("health.kg"), cm: t("health.cm"),
                    ageAxis: t("health.ageAxis"), child: first, median: t("health.median"), band: t("health.band"),
                    ageMonths: m => t("health.ageMonths", { count: m }),
                  }}
                />
                <p style={{ ...typography.caption, color: colors.text.muted, margin: `${spacing.sm}px 0 0` }}>
                  {growth.bands ? t("health.chartNote") : t("health.noBands")}
                </p>
              </Card>
              <Card style={{ padding: spacing.md }}>
                {[...growth.points].reverse().map(p => (
                  <div key={p.id} style={{ display: "flex", justifyContent: "space-between", padding: `${spacing.xs}px 0`, borderTop: `1px solid ${colors.surface.border}`, fontSize: 14 }}>
                    <span style={{ color: colors.text.secondary }}>{fmtDate(p.date)}</span>
                    <span style={{ color: colors.text.primary }}>
                      {p.heightCm != null ? `${p.heightCm} ${t("health.cm")}` : "—"} · {p.weightKg != null ? `${p.weightKg} ${t("health.kg")}` : "—"}
                    </span>
                  </div>
                ))}
              </Card>
            </>
          )}
        </>
      )}

      {addingCard && data && (
        <SheetFrame label={t("health.card.sheetTitle", { name: first })} onClose={() => setAddingCard(false)}>
          <h2 style={{ ...typography.h2, margin: 0, color: colors.text.primary }}>{t("health.card.sheetTitle", { name: first })}</h2>
          <CardEntry
            vaccines={vaccines} dob={data.child.dob} today={data.today} saving={false} onCancel={() => setAddingCard(false)}
            footNote={t("health.card.foot")}
            labels={{
              hint: t("health.card.hint"), hintSub: t("health.card.hintSub"), tickAll: t("health.card.tickAll"),
              notOnCard: t("health.card.notOnCard"), optional: t("health.optional"), ticked: n => t("health.card.ticked", { count: n }),
              save: t("health.save"), saving: "…", cancel: t("common:actions.cancel"), none: t("health.card.none"),
            }}
            onSave={async (doses, skipped) => {
              try { await addVaccineCard(activeId, doses, skipped); setAddingCard(false); load(); }
              catch (e) { setAddingCard(false); setError(errorText(e, t("health.saveFailed"))); }
            }}
          />
        </SheetFrame>
      )}

      {marking && (
        <MarkGiven
          dose={marking} childId={activeId} today={data?.today} dob={data?.child?.dob} t={t}
          onClose={() => setMarking(null)} onSaved={() => { setMarking(null); load(); }}
        />
      )}
    </div>
  );
}

function LatestCard({ point, t }) {
  return (
    <Card style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: spacing.sm, textAlign: "center" }}>
      {[
        [t("health.height"), point.heightCm != null ? `${point.heightCm}` : "—", t("health.cm")],
        [t("health.weight"), point.weightKg != null ? `${point.weightKg}` : "—", t("health.kg")],
        [t("health.bmi"), point.bmi != null ? `${point.bmi}` : "—", ""],
      ].map(([label, value, unit]) => (
        <div key={label}>
          <div style={{ ...typography.caption, color: colors.text.muted }}>{label}</div>
          <div style={{ fontWeight: 800, fontSize: 22, color: colors.text.primary }}>{value}<span style={{ fontSize: 13, fontWeight: 500 }}> {unit}</span></div>
        </div>
      ))}
      <div style={{ gridColumn: "1 / -1", ...typography.caption, color: colors.text.muted }}>{t("health.measuredOn", { date: fmtDate(point.date) })}</div>
    </Card>
  );
}

function SheetFrame({ label, onClose, children }) {
  return (
    <div role="dialog" aria-modal="true" aria-label={label} onClick={onClose}
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "flex-end", justifyContent: "center", zIndex: 1000 }}>
      <div onClick={e => e.stopPropagation()} style={{ background: colors.surface.card, width: "100%", maxWidth: 520, borderRadius: `${radius.card}px ${radius.card}px 0 0`, padding: spacing.lg, display: "flex", flexDirection: "column", gap: spacing.md, maxHeight: "88vh", boxSizing: "border-box" }}>
        {children}
      </div>
    </div>
  );
}

function SmallButton({ primary, onClick, children }) {
  return (
    <button type="button" onClick={onClick} style={{
      padding: `6px ${spacing.md}px`, borderRadius: radius.pill, cursor: "pointer", fontSize: 13, fontWeight: 700, minHeight: 36,
      border: `1.5px solid ${primary ? colors.yellow500 : colors.surface.border}`,
      background: primary ? colors.yellow100 : colors.surface.card, color: primary ? colors.text.onYellow : colors.text.secondary,
    }}>{children}</button>
  );
}

function MarkGiven({ dose, childId, today, dob, t, onClose, onSaved }) {
  const [givenOn, setGivenOn] = useState(dose.dueDate && dose.dueDate <= today ? dose.dueDate : today);
  const [photo, setPhoto] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const pick = async e => {
    const file = e.target.files?.[0];
    if (!file) return;
    try { setPhoto(await shrinkPhoto(file)); setError(""); }
    catch (err) { setError(err.message); }
  };

  const save = async () => {
    setBusy(true); setError("");
    try { await reportVaccine(childId, { code: dose.code, givenOn, note, photo: photo || undefined }); onSaved(); }
    catch (e) { setError(errorText(e, t("health.saveFailed"))); }
    finally { setBusy(false); }
  };

  const field = { width: "100%", boxSizing: "border-box", minHeight: 44, padding: `0 ${spacing.md}px`, borderRadius: radius.sm, border: `1px solid ${colors.surface.border}`, fontSize: 16, background: colors.surface.card, color: colors.text.primary };
  return (
    <div role="dialog" aria-modal="true" aria-label={t("health.markTitle", { vaccine: dose.name })} onClick={onClose}
      style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", display: "flex", alignItems: "flex-end", justifyContent: "center", zIndex: 1000 }}>
      <div onClick={e => e.stopPropagation()} style={{ background: colors.surface.card, width: "100%", maxWidth: 520, borderRadius: `${radius.card}px ${radius.card}px 0 0`, padding: spacing.lg, display: "grid", gap: spacing.md, maxHeight: "90vh", overflowY: "auto" }}>
        <h2 style={{ ...typography.h2, margin: 0, color: colors.text.primary }}>{t("health.markTitle", { vaccine: dose.name })}</h2>
        <label style={{ display: "grid", gap: 4, fontSize: 14, color: colors.text.secondary }}>
          {t("health.dateGiven")}
          <input type="date" style={field} value={givenOn} min={dob || undefined} max={today} onChange={e => setGivenOn(e.target.value)} />
        </label>
        <div style={{ display: "grid", gap: 4, fontSize: 14, color: colors.text.secondary }}>
          {t("health.cardPhoto")} <span style={{ ...typography.caption, color: colors.text.muted }}>{t("health.cardPhotoHint")}</span>
          {photo ? (
            <div style={{ display: "flex", gap: spacing.md, alignItems: "center" }}>
              <img src={photo} alt={t("health.cardPhoto")} style={{ width: 72, height: 72, objectFit: "cover", borderRadius: radius.sm, border: `1px solid ${colors.surface.border}` }} />
              <SmallButton onClick={() => setPhoto("")}>{t("health.removePhoto")}</SmallButton>
            </div>
          ) : <input type="file" accept="image/*" capture="environment" onChange={pick} style={{ fontSize: 14 }} />}
        </div>
        <label style={{ display: "grid", gap: 4, fontSize: 14, color: colors.text.secondary }}>
          {t("health.note")}
          <input style={field} value={note} maxLength={200} placeholder={t("health.notePlaceholder")} onChange={e => setNote(e.target.value)} />
        </label>
        {error && <p role="alert" style={{ margin: 0, color: colors.dangerStrong, fontSize: 14 }}>{error}</p>}
        <div style={{ display: "flex", gap: spacing.sm, justifyContent: "flex-end" }}>
          <SmallButton onClick={onClose}>{t("common:actions.cancel")}</SmallButton>
          <SmallButton primary onClick={busy || !givenOn ? undefined : save}>{busy ? "…" : t("health.save")}</SmallButton>
        </div>
        <p style={{ ...typography.caption, color: colors.text.muted, margin: 0 }}>{t("health.schoolWillCheck")}</p>
      </div>
    </div>
  );
}
