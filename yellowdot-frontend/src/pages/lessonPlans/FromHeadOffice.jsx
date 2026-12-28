/**
 * FromHeadOffice.jsx — Lesson Plans · what the franchise head office sent
 * Using one copies it into the school's own plans or activity library. From
 * then on it belongs to the school: head office cannot change it.
 */
import { useState } from "react";
import { Inbox } from "lucide-react";
import { Button, Badge, Modal, Input } from "../../components/ui";
import { fromOffice } from "../../services/franchiseService";
import { lessonError } from "../../services/lessonPlanService";
import { AGE, AREA, AREAS, DAYS, fmtWhen, monthLabel, monthShort, weekLabel, weekStart, yearLabel } from "./lessonMeta";
import { Chip, Empty, Section } from "./lessonParts";

const muted = { color: "var(--yd-text-muted)", fontSize: 12 };
const card = { border: "1px solid var(--yd-border)", borderRadius: 12, padding: 14, background: "var(--yd-surface)" };
const KIND = { week: "Week plan", month: "Month plan", year: "Year plan", activity: "Activity" };
const periodText = i => (i.kind === "week" ? weekLabel(i.period) : i.kind === "month" ? monthLabel(i.period) : i.kind === "year" ? yearLabel(i.period) : "");
const areaText = id => (AREA[id] ? `${AREA[id].emoji} ${AREA[id].label}` : "Other");

export default function FromHeadOffice({ inbox, classes, canManage, toast, onUsed }) {
  const [openId, setOpenId] = useState(null);
  const open = inbox.items.find(i => i.id === openId);

  if (!inbox.items.length) return <Empty icon={Inbox} text={`Nothing from ${inbox.headOffice || "head office"} yet. Plans they send will wait here.`} />;
  return (
    <>
      <p style={{ marginTop: 0, fontSize: 13 }}>Sent by {inbox.headOffice || "head office"}. Use one to copy it into your own plans, then change it as you like.</p>
      <div style={{ display: "grid", gap: 8 }}>
        {inbox.items.map(i => (
          <div key={i.id} style={{ ...card, display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
            <div style={{ flex: "1 1 260px", minWidth: 0 }}>
              <div style={{ fontWeight: 700, color: "var(--yd-charcoal)" }}>{i.title || KIND[i.kind]}</div>
              <div style={muted}>{[KIND[i.kind], AGE[i.ageGroup]?.label, periodText(i), `sent ${fmtWhen(i.sentAt)}`].filter(Boolean).join(" · ")}</div>
            </div>
            {i.usedAt
              ? <Badge variant="success">{i.usedFor.length ? `Used for ${i.usedFor.join(", ")}` : "In your library"}</Badge>
              : <Badge variant="yellow">New</Badge>}
            <Button size="sm" variant="outline" onClick={() => setOpenId(i.id)}>Open</Button>
          </div>
        ))}
      </div>
      {open && <UseDialog key={open.id} item={open} classes={classes} canManage={canManage} toast={toast} onClose={() => setOpenId(null)} onUsed={onUsed} />}
    </>
  );
}

function UseDialog({ item, classes, canManage, toast, onClose, onUsed }) {
  const isWeek = item.kind === "week", isActivity = item.kind === "activity";
  const [picked, setPicked] = useState(isWeek || isActivity ? [] : [""]);
  const [period, setPeriod] = useState(item.period);
  const [planned, setPlanned] = useState([]);    // classes that already have a plan
  const [busy, setBusy] = useState(false);
  const blocked = item.kind === "year" && !canManage;
  const toggle = id => { setPlanned([]); setPicked(l => (l.includes(id) ? l.filter(x => x !== id) : [...l, id])); };

  async function use(classIds, replace) {
    setBusy(true);
    try {
      const r = await fromOffice.use(item.id, isActivity ? {} : { classIds, replace, ...(isWeek ? { period } : {}) });
      const names = r.saved.map(s => s.className).join(", ");
      if (r.added) toast("Added to your activity library.", "success");
      else if (names) toast(`Copied to your plans for ${names}.`, "success");
      if (r.saved.length || r.added) onUsed();
      if (r.skipped.length) setPlanned(r.skipped); else onClose();
    } catch (e) { toast(lessonError(e), "error"); }
    finally { setBusy(false); }
  }

  const footer = (
    <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
      <Button variant="ghost" onClick={onClose} disabled={busy}>Close</Button>
      {planned.length > 0
        ? <Button variant="danger" loading={busy} onClick={() => use(planned.map(p => p.classId), true)}>Replace {planned.length === 1 ? "that plan" : "those plans"}</Button>
        : !blocked && <Button variant="primary" loading={busy} disabled={!isActivity && !picked.length} onClick={() => use(picked, false)}>{isActivity ? "Add to our library" : "Use this plan"}</Button>}
    </div>
  );

  return (
    <Modal isOpen onClose={() => !busy && onClose()} size="xl" title={item.title || KIND[item.kind]} footer={footer}>
      <div style={{ display: "grid", gap: 16, fontSize: 13, color: "var(--yd-charcoal)" }}>
        <div style={muted}>{[KIND[item.kind], AGE[item.ageGroup]?.label, periodText(item)].filter(Boolean).join(" · ")}</div>
        <Preview item={item} />
        {blocked && <p style={{ margin: 0 }}>Only the principal or centre admin can use a year plan.</p>}
        {!isActivity && !blocked && (
          <div style={{ ...card, background: "var(--yd-bg-sunken)", display: "grid", gap: 12 }}>
            <div>
              <div style={{ fontWeight: 600, marginBottom: 8 }}>Use it for</div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                {!isWeek && <Chip active={picked.includes("")} onClick={() => toggle("")}>Whole school</Chip>}
                {classes.map(c => <Chip key={c.id} active={picked.includes(c.id)} onClick={() => toggle(c.id)}>{c.name}</Chip>)}
              </div>
            </div>
            {isWeek && (
              <div style={{ maxWidth: 260 }}>
                <Input label="In the week of" type="date" value={period} hint={weekLabel(period)}
                  onChange={e => { if (e.target.value) { setPlanned([]); setPeriod(weekStart(e.target.value)); } }} />
              </div>
            )}
          </div>
        )}
        {planned.length > 0 && (
          <p role="alert" style={{ margin: 0, padding: "10px 14px", borderRadius: 10, background: "var(--yd-danger-soft)", border: "1px solid var(--yd-danger-border)", color: "var(--yd-danger)" }}>
            Already planned: {planned.map(p => p.className).join(", ")}. Nothing was changed there. Replacing deletes what is planned now{isWeek ? ", ticks included" : ""}.
          </p>
        )}
      </div>
    </Modal>
  );
}

function Preview({ item }) {
  const c = item.content;
  if (item.kind === "activity") {
    const a = item.activities[0];
    return (
      <>
        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <Badge variant="info">{areaText(a.learningArea)}</Badge>
          {a.ageGroups.map(g => <Badge key={g}>{AGE[g]?.label || g}</Badge>)}
          {a.durationMins > 0 && <Badge>{a.durationMins} min</Badge>}
        </div>
        {a.objective && <Section title="Children will">{a.objective}</Section>}
        {a.materials && <Section title="You need">{a.materials}</Section>}
        {a.steps && <Section title="How">{a.steps}</Section>}
      </>
    );
  }
  const days = item.kind === "week" ? DAYS.filter(d => c.days[d.id]?.length) : [];
  return (
    <>
      {c.goals && <Section title={item.kind === "year" ? "Aims" : "Goals"}>{c.goals}</Section>}
      {item.kind === "week" && (
        <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(170px, 1fr))", gap: 12 }}>
          {days.map(d => (
            <Section key={d.id} title={d.label}>
              <ul style={{ margin: 0, paddingLeft: 16 }}>
                {c.days[d.id].map((i, n) => <li key={n}>{i.title}{i.durationMins ? <span style={muted}> · {i.durationMins} min</span> : ""}{i.note && <div style={muted}>{i.note}</div>}</li>)}
              </ul>
            </Section>
          ))}
        </div>
      )}
      {item.kind === "month" && AREAS.filter(a => c.areaGoals[a.id]).map(a => <Section key={a.id} title={areaText(a.id)}>{c.areaGoals[a.id]}</Section>)}
      {item.kind === "year" && c.months.filter(m => m.theme || m.focus).map(m => (
        <div key={m.month}><strong>{monthShort(m.month)}: {m.theme}</strong>{m.focus && <div style={muted}>{m.focus}</div>}</div>
      ))}
      {c.notes && <Section title="Notes">{c.notes}</Section>}
    </>
  );
}
