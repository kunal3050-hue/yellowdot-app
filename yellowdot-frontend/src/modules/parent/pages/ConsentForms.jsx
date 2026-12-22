/**
 * ConsentForms.jsx — Parent Module · Forms & Consent
 * ────────────────────────────────────────────────────────────────────────────
 * The school asks for consent (a trip, photos, emergency medical care). The
 * parent reads the form, agrees or declines, answers any questions, types
 * their name and signs with a finger. While a form is open they can change
 * their answer; a closed form stays here so they can see what they agreed to.
 *
 * /parent-forms?form=<id>&child=<studentId> (the notification's link) opens
 * that form straight away.
 *
 * Reads and writes /api/parent/consent-forms* (ownership-scoped). Theme tokens only.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import useParentProfile from "../hooks/useParentProfile";
import { getConsentForms, signConsentForm } from "../services/parentService";
import { colors, spacing, radius, shadows, typography } from "../theme";
import { formatDate, formatDateTime } from "../../../i18n/format";

const errorText = (e, fallback) => e?.response?.data?.error || e?.message || fallback;

const EMOJI = { trip: "🚌", photo: "📸", medical: "🩺", general: "📝" };

function fmtDay(d) {
  if (!d) return "";
  return formatDate(new Date(`${d}T00:00:00Z`), { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}
function fmtWhen(iso) {
  if (!iso) return "";
  return formatDateTime(new Date(iso), { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
}

// ── Small pieces ────────────────────────────────────────────────────

function Card({ children, style, onClick }) {
  const Tag = onClick ? "button" : "div";
  return (
    <Tag onClick={onClick} style={{
      display: "block", width: "100%", textAlign: "left", cursor: onClick ? "pointer" : "default",
      background: colors.surface.card, borderRadius: radius.card, boxShadow: shadows.card,
      border: `1px solid ${colors.surface.border}`, padding: spacing.lg, ...style,
    }}>{children}</Tag>
  );
}

function SectionTitle({ children }) {
  return <h2 style={{ ...typography.title, color: colors.text.primary, margin: `0 0 ${spacing.sm}px` }}>{children}</h2>;
}

function PrimaryButton({ children, disabled, onClick, type = "button" }) {
  return (
    <button type={type} onClick={onClick} disabled={disabled} style={{
      width: "100%", minHeight: 52, borderRadius: radius.pill, border: "none",
      background: disabled ? colors.gray200 : colors.brand.primary,
      color: disabled ? colors.text.muted : colors.brand.onPrimary,
      fontWeight: 700, fontSize: 16, cursor: disabled ? "default" : "pointer",
      boxShadow: disabled ? "none" : shadows.primary,
    }}>{children}</button>
  );
}

function TextButton({ children, onClick }) {
  return (
    <button type="button" onClick={onClick} style={{
      background: "none", border: "none", padding: `${spacing.xs}px 0`, cursor: "pointer",
      color: colors.text.secondary, fontWeight: 600, fontSize: 14,
    }}>{children}</button>
  );
}

function Label({ children, hint }) {
  return (
    <span style={{ display: "block", fontSize: 14, fontWeight: 700, color: colors.text.primary, marginBottom: spacing.xs }}>
      {children}{hint && <span style={{ fontWeight: 500, color: colors.text.muted }}> · {hint}</span>}
    </span>
  );
}

const field = {
  width: "100%", boxSizing: "border-box", minHeight: 48, padding: `${spacing.sm}px ${spacing.md}px`,
  borderRadius: radius.sm, border: `1.5px solid ${colors.surface.border}`, background: colors.surface.card,
  fontSize: 16, color: colors.text.primary,
};

/** Big two-way (or more) choice buttons. */
function Choice({ options, value, onChange, name }) {
  return (
    <div role="radiogroup" aria-label={name} style={{ display: "grid", gridTemplateColumns: `repeat(${Math.min(options.length, 2)}, 1fr)`, gap: spacing.sm }}>
      {options.map(o => {
        const sel = value === o.value;
        const tone = o.tone === "no" ? { bg: colors.dangerSoft, border: colors.danger, text: colors.dangerStrong }
          : { bg: colors.yellow100, border: colors.yellow500, text: colors.text.onYellow };
        return (
          <button key={o.value} type="button" role="radio" aria-checked={sel} onClick={() => onChange(o.value)} style={{
            minHeight: 48, padding: `${spacing.sm}px ${spacing.md}px`, borderRadius: radius.lg, cursor: "pointer",
            fontSize: 15, fontWeight: sel ? 700 : 500,
            border: `2px solid ${sel ? tone.border : colors.surface.border}`,
            background: sel ? tone.bg : colors.surface.card, color: sel ? tone.text : colors.text.secondary,
          }}>{sel ? "✓ " : ""}{o.label}</button>
        );
      })}
    </div>
  );
}

const STATUS_LOOK = {
  agreed:   { bg: colors.successSoft, border: colors.successBorder, text: colors.successStrong, label: "You agreed" },
  declined: { bg: colors.dangerSoft,  border: colors.dangerBorder,  text: colors.dangerStrong,  label: "You did not agree" },
  pending:  { bg: colors.warningSoft, border: colors.warningBorder, text: colors.warningStrong, label: "Please sign" },
};

// ── Signature pad ───────────────────────────────────────────────────

/**
 * A finger (or mouse) signature box. Calls onChange with a PNG data URL after
 * each stroke, or "" when cleared. Drawn at device resolution, saved small.
 */
function SignaturePad({ onChange }) {
  const canvasRef = useRef(null);
  const drawing = useRef(false);
  const last = useRef(null);
  const [empty, setEmpty] = useState(true);

  useEffect(() => {
    const c = canvasRef.current;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const { width, height } = c.getBoundingClientRect();
    c.width = width * ratio; c.height = height * ratio;
    const ctx = c.getContext("2d");
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.4; ctx.lineCap = "round"; ctx.lineJoin = "round"; ctx.strokeStyle = "#1f1d18";
  }, []);

  const point = e => {
    const r = canvasRef.current.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  function down(e) {
    e.preventDefault();
    canvasRef.current.setPointerCapture?.(e.pointerId);
    drawing.current = true;
    last.current = point(e);
    const ctx = canvasRef.current.getContext("2d");
    ctx.beginPath(); ctx.arc(last.current.x, last.current.y, 1.1, 0, Math.PI * 2); ctx.fillStyle = "#1f1d18"; ctx.fill();
  }
  function move(e) {
    if (!drawing.current) return;
    e.preventDefault();
    const p = point(e);
    const ctx = canvasRef.current.getContext("2d");
    ctx.beginPath(); ctx.moveTo(last.current.x, last.current.y); ctx.lineTo(p.x, p.y); ctx.stroke();
    last.current = p;
  }
  function up() {
    if (!drawing.current) return;
    drawing.current = false;
    setEmpty(false);
    onChange(exportSmall(canvasRef.current));
  }
  function clear() {
    const c = canvasRef.current;
    c.getContext("2d").clearRect(0, 0, c.width, c.height);
    setEmpty(true);
    onChange("");
  }

  return (
    <div>
      <div style={{ position: "relative" }}>
        <canvas
          ref={canvasRef} aria-label="Signature box: sign with your finger"
          onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} onPointerLeave={up}
          style={{
            width: "100%", height: 160, display: "block", touchAction: "none", cursor: "crosshair",
            background: colors.surface.card, borderRadius: radius.lg, border: `2px dashed ${empty ? colors.surface.borderStrong : colors.yellow500}`,
          }}
        />
        {empty && (
          <span style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none", color: colors.text.faint, fontSize: 15 }}>
            Sign here with your finger
          </span>
        )}
      </div>
      {!empty && <TextButton onClick={clear}>Clear and sign again</TextButton>}
    </div>
  );
}

/** A copy at most 600px wide on white, so the saved PNG stays small. */
function exportSmall(src) {
  const scale = Math.min(1, 600 / src.width);
  const out = document.createElement("canvas");
  out.width = Math.round(src.width * scale); out.height = Math.round(src.height * scale);
  const ctx = out.getContext("2d");
  ctx.fillStyle = "#ffffff"; ctx.fillRect(0, 0, out.width, out.height);
  ctx.drawImage(src, 0, 0, out.width, out.height);
  return out.toDataURL("image/png");
}

// ── One form ────────────────────────────────────────────────────────

function AnswerSummary({ form, response }) {
  const look = STATUS_LOOK[response.decision];
  return (
    <div style={{ padding: spacing.md, borderRadius: radius.lg, background: look.bg, border: `1.5px solid ${look.border}` }}>
      <div style={{ fontWeight: 700, color: look.text }}>{look.label}</div>
      <div style={{ fontSize: 13, color: colors.text.secondary, marginTop: 2 }}>
        {response.signedVia === "paper"
          ? <>From your paper slip, signed {response.signedName} · recorded by the school {fmtWhen(response.signedAt)}</>
          : <>Signed by {response.signedName} · {fmtWhen(response.signedAt)}</>}
      </div>
      {response.decision === "agreed" && form.questions.length > 0 && (
        <dl style={{ margin: `${spacing.sm}px 0 0`, display: "grid", gap: spacing.xs }}>
          {form.questions.map(q => (
            <div key={q.id}>
              <dt style={{ fontSize: 13, color: colors.text.muted }}>{q.label}</dt>
              <dd style={{ margin: 0, fontSize: 14, fontWeight: 600, color: colors.text.primary }}>
                {!response.answers[q.id] ? "—" : q.type === "yes_no" ? (response.answers[q.id] === "yes" ? "Yes" : "No") : response.answers[q.id]}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

function FormView({ form, child, parentName, onBack, onSigned }) {
  const prior = form.response;
  const [changing, setChanging] = useState(!prior);
  const [decision, setDecision] = useState(prior?.decision || "");
  const [answers, setAnswers]   = useState(prior?.answers || {});
  const [signedName, setSignedName] = useState(prior?.signedName || parentName || "");
  const [signature, setSignature]   = useState("");
  const [busy, setBusy]   = useState(false);
  const [error, setError] = useState("");
  const firstName = (child?.studentName || "your child").split(" ")[0];
  const open = form.status === "published";

  const missing = decision === "agreed" ? form.questions.filter(q => q.required && !answers[q.id]) : [];
  const ready = decision && !missing.length && signedName.trim().length >= 2 && (!form.requireSignature || signature) && !busy;
  const setAnswer = (id, v) => setAnswers(a => ({ ...a, [id]: v }));

  async function submit(e) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      const out = await signConsentForm(form.id, { studentId: child.studentId, decision, answers, signedName, signature });
      onSigned(out);
    } catch (err) {
      setError(errorText(err, "Could not send your answer. Try again."));
      setBusy(false);
    }
  }

  return (
    <div style={{ padding: spacing.lg, display: "flex", flexDirection: "column", gap: spacing.lg }}>
      <div><TextButton onClick={onBack}>← All forms</TextButton></div>
      <header>
        <div style={{ fontSize: 32 }} aria-hidden="true">{EMOJI[form.category] || "📝"}</div>
        <h1 style={{ ...typography.h1, color: colors.text.primary, margin: `${spacing.xs}px 0 0` }}>{form.title}</h1>
        <p style={{ ...typography.caption, color: form.overdue ? colors.dangerStrong : colors.text.muted, margin: `${spacing.xs}px 0 0` }}>
          For {child?.studentName || "your child"}
          {open && form.dueDate ? ` · ${form.overdue ? "was due" : "please answer by"} ${fmtDay(form.dueDate)}` : ""}
          {!open ? " · closed" : ""}
        </p>
      </header>

      <Card>
        <p style={{ ...typography.body, color: colors.text.secondary, margin: 0, whiteSpace: "pre-wrap", lineHeight: 1.6 }}>{form.description}</p>
      </Card>

      {prior && !changing && (
        <>
          <AnswerSummary form={form} response={prior} />
          {open
            ? <PrimaryButton onClick={() => { setChanging(true); setSignature(""); }}>Change my answer</PrimaryButton>
            : <p style={{ ...typography.caption, color: colors.text.muted, margin: 0 }}>This form is closed. To change your answer, contact the school.</p>}
        </>
      )}

      {open && changing && (
        <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: spacing.lg }}>
          <div>
            <Label>Your answer for {firstName}</Label>
            <Choice name="Your answer" value={decision} onChange={setDecision} options={[
              { value: "agreed", label: "I agree" },
              ...(form.allowDecline ? [{ value: "declined", label: "I do not agree", tone: "no" }] : []),
            ]} />
          </div>

          {decision === "agreed" && form.questions.map(q => (
            <div key={q.id}>
              <Label hint={q.required ? undefined : "optional"}>{q.label}</Label>
              {q.type === "yes_no" && (
                <Choice name={q.label} value={answers[q.id] || ""} onChange={v => setAnswer(q.id, v)}
                  options={[{ value: "yes", label: "Yes" }, { value: "no", label: "No" }]} />
              )}
              {q.type === "choice" && (
                <Choice name={q.label} value={answers[q.id] || ""} onChange={v => setAnswer(q.id, v)}
                  options={q.options.map(o => ({ value: o, label: o }))} />
              )}
              {q.type === "text" && (
                <input style={field} value={answers[q.id] || ""} maxLength={500} onChange={e => setAnswer(q.id, e.target.value)} />
              )}
            </div>
          ))}

          {decision && (
            <>
              <label>
                <Label>Your full name</Label>
                <input style={field} value={signedName} maxLength={80} autoComplete="name" onChange={e => setSignedName(e.target.value)} />
              </label>
              {form.requireSignature && (
                <div>
                  <Label>Your signature</Label>
                  <SignaturePad onChange={setSignature} />
                </div>
              )}
              <p style={{ ...typography.caption, color: colors.text.muted, margin: 0 }}>
                By signing you confirm you are {firstName}'s parent or guardian. The school keeps this answer with the date and time.
              </p>
            </>
          )}

          {error && (
            <div role="alert" style={{ padding: spacing.md, borderRadius: radius.lg, background: colors.dangerSoft, border: `1px solid ${colors.dangerBorder}`, color: colors.dangerStrong, fontSize: 14 }}>
              {error}
            </div>
          )}

          <PrimaryButton type="submit" disabled={!ready}>{busy ? "Sending…" : prior ? "Send my new answer" : "Sign and send"}</PrimaryButton>
          {prior && <TextButton onClick={() => { setChanging(false); setDecision(prior.decision); setAnswers(prior.answers); }}>Keep my earlier answer</TextButton>}
        </form>
      )}
    </div>
  );
}

// ── The list ────────────────────────────────────────────────────────

function FormRow({ f, onOpen }) {
  const look = STATUS_LOOK[f.response ? f.response.decision : "pending"];
  return (
    <Card onClick={onOpen} style={{ padding: spacing.md, display: "flex", gap: spacing.md, alignItems: "center" }}>
      <span style={{ fontSize: 28, flexShrink: 0 }} aria-hidden="true">{EMOJI[f.category] || "📝"}</span>
      <span style={{ flex: 1, minWidth: 0 }}>
        <span style={{ display: "block", fontWeight: 700, color: colors.text.primary, fontSize: 15 }}>{f.title}</span>
        <span style={{ display: "block", fontSize: 13, color: f.overdue ? colors.dangerStrong : colors.text.muted, marginTop: 2 }}>
          {f.response ? `${f.response.signedVia === "paper" ? "Paper slip recorded" : "Signed"} ${fmtWhen(f.response.signedAt)}`
            : f.dueDate ? `${f.overdue ? "Was due" : "Answer by"} ${fmtDay(f.dueDate)}` : "Waiting for your answer"}
          {f.status === "closed" ? " · closed" : ""}
        </span>
      </span>
      <span style={{
        flexShrink: 0, fontSize: 12, fontWeight: 700, padding: `2px ${spacing.sm}px`, borderRadius: radius.pill,
        background: look.bg, color: look.text, border: `1px solid ${look.border}`,
      }}>{f.response ? (f.response.decision === "agreed" ? "Agreed" : "Declined") : "Sign"}</span>
    </Card>
  );
}

export default function ConsentForms() {
  const { parent, children } = useParentProfile();
  const [params, setParams] = useSearchParams();
  const [activeId, setActiveId] = useState(null);
  const [forms, setForms]       = useState(null);
  const [loading, setLoading]   = useState(true);
  const [error, setError]       = useState("");
  const [notice, setNotice]     = useState("");
  const [openId, setOpenId]     = useState(() => params.get("form"));

  // The notification names the child; otherwise the first linked child.
  useEffect(() => {
    if (activeId || !children.length) return;
    const wanted = params.get("child");
    // eslint-disable-next-line react-hooks/set-state-in-effect -- picks the child once the profile has loaded
    setActiveId(children.some(c => c.studentId === wanted) ? wanted : children[0].studentId);
  }, [children, activeId, params]);

  const load = useCallback(async () => {
    if (!activeId) return;
    setLoading(true); setError("");
    try { setForms((await getConsentForms(activeId)).forms); }
    catch (e) { setError(errorText(e, "Could not load forms.")); }
    finally { setLoading(false); }
  }, [activeId]);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  // Drop the link's query once read, so going back shows the list.
  useEffect(() => {
    if (params.get("form") || params.get("child")) setParams({}, { replace: true });
  }, [params, setParams]);

  const child = children.find(c => c.studentId === activeId);
  const open = openId && forms?.find(f => f.id === openId);
  const waiting  = (forms || []).filter(f => f.status === "published" && !f.response);
  const answered = (forms || []).filter(f => f.status === "published" && f.response);
  const closed   = (forms || []).filter(f => f.status === "closed");

  if (open) {
    return (
      <FormView
        key={`${open.id}-${activeId}`} form={open} child={child} parentName={parent?.name}
        onBack={() => setOpenId(null)}
        onSigned={({ response, changed }) => {
          setOpenId(null);
          setNotice(response.decision === "agreed"
            ? `${changed ? "Answer changed" : "Signed"}. The school can see you agreed.`
            : `${changed ? "Answer changed" : "Sent"}. The school can see you did not agree.`);
          load();
          window.scrollTo?.(0, 0);
        }}
      />
    );
  }

  return (
    <div style={{ padding: spacing.lg, display: "flex", flexDirection: "column", gap: spacing.lg }}>
      <header style={{ padding: `${spacing.xs}px ${spacing.xs}px 0` }}>
        <h1 style={{ ...typography.h1, color: colors.text.primary, margin: 0 }}>Forms & Consent</h1>
        <p style={{ ...typography.caption, color: colors.text.muted, margin: `${spacing.xs}px 0 0` }}>
          Trip, photo and medical consent, signed on your phone ✍️
        </p>
      </header>

      {children.length > 1 && (
        <div style={{ display: "flex", gap: spacing.xs, flexWrap: "wrap" }}>
          {children.map(c => {
            const sel = c.studentId === activeId;
            return (
              <button key={c.studentId} onClick={() => { setActiveId(c.studentId); setNotice(""); }} style={{
                padding: `${spacing.xs}px ${spacing.md}px`, borderRadius: radius.pill, cursor: "pointer", fontSize: 14,
                border: `1.5px solid ${sel ? colors.yellow500 : colors.surface.border}`,
                background: sel ? colors.yellow100 : colors.surface.card,
                color: sel ? colors.text.onYellow : colors.text.secondary, fontWeight: sel ? 700 : 500,
              }}>{(c.studentName || c.studentId).split(" ")[0]}</button>
            );
          })}
        </div>
      )}

      {notice && (
        <div role="status" style={{ padding: spacing.md, borderRadius: radius.lg, background: colors.successSoft, border: `1px solid ${colors.successBorder}`, color: colors.successStrong, fontSize: 14 }}>
          {notice}
        </div>
      )}
      {error && (
        <div role="alert" style={{ padding: spacing.md, borderRadius: radius.lg, background: colors.dangerSoft, border: `1px solid ${colors.dangerBorder}`, color: colors.dangerStrong, fontSize: 14 }}>
          {error} <TextButton onClick={load}>Try again</TextButton>
        </div>
      )}

      {loading && !forms ? (
        <div style={{ height: 96, borderRadius: radius.card, background: colors.gray100 }} />
      ) : forms && forms.length === 0 ? (
        <Card style={{ textAlign: "center" }}>
          <div style={{ fontSize: 32 }} aria-hidden="true">✅</div>
          <p style={{ ...typography.body, color: colors.text.muted, margin: `${spacing.sm}px 0 0` }}>
            Nothing to sign. When the school needs your consent, it will appear here and you will get a notification.
          </p>
        </Card>
      ) : (
        <>
          {waiting.length > 0 && (
            <section>
              <SectionTitle>Waiting for you</SectionTitle>
              <div style={{ display: "flex", flexDirection: "column", gap: spacing.sm }}>
                {waiting.map(f => <FormRow key={f.id} f={f} onOpen={() => { setNotice(""); setOpenId(f.id); }} />)}
              </div>
            </section>
          )}
          {answered.length > 0 && (
            <section>
              <SectionTitle>Answered</SectionTitle>
              <p style={{ ...typography.caption, color: colors.text.muted, margin: `0 0 ${spacing.sm}px` }}>You can change these until the school closes them.</p>
              <div style={{ display: "flex", flexDirection: "column", gap: spacing.sm }}>
                {answered.map(f => <FormRow key={f.id} f={f} onOpen={() => { setNotice(""); setOpenId(f.id); }} />)}
              </div>
            </section>
          )}
          {closed.length > 0 && (
            <section>
              <SectionTitle>Closed</SectionTitle>
              <div style={{ display: "flex", flexDirection: "column", gap: spacing.sm }}>
                {closed.map(f => <FormRow key={f.id} f={f} onOpen={() => { setNotice(""); setOpenId(f.id); }} />)}
              </div>
            </section>
          )}
        </>
      )}
    </div>
  );
}
