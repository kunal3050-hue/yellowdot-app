/**
 * JoinSchool.jsx — /join/:token, the link a new preschool fills in
 * ─────────────────────────────────────────────────────────────────────
 * No sign-in. Shows the trial that was agreed and takes the school's details.
 * The same link then says where things stand, and how to sign in once approved.
 * Opened mostly from WhatsApp on a phone, so one column and large fields.
 */
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Button, Input } from "../../components/ui";
import signups, { signupError } from "../../services/schoolSignupService";
import { trialDates, trialPrice } from "../../config/trialOffer";
import { PLATFORM_NAME } from "../../config/environment";

const BLANK = { schoolName: "", address: "", city: "", pincode: "", phone: "", email: "", students: "", staff: "", gstin: "", ownerName: "", ownerPhone: "", ownerEmail: "" };

export default function JoinSchool() {
  const { token } = useParams();
  const [info, setInfo] = useState(null);
  const [failed, setFailed] = useState("");
  const [f, setF] = useState(BLANK);
  const [agree, setAgree] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    document.title = `Join ${PLATFORM_NAME}`;
    signups.open(token).then(d => {
      setInfo(d);
      const known = Object.entries(d.details || { schoolName: d.schoolName || "" }).filter(([k]) => k in BLANK);
      setF({ ...BLANK, ...Object.fromEntries(known.map(([k, v]) => [k, String(v ?? "")])) });
    }).catch(e => setFailed(signupError(e, "Could not open this page. Check your internet and try again.")));
  }, [token]);

  const field = (key, label, props = {}) => (
    <Input label={label} id={`js-${key}`} value={f[key]} style={{ fontSize: 16 }}
      onChange={e => { const { value } = e.target; setF(x => ({ ...x, [key]: value })); }} {...props} />
  );

  async function send(e) {
    e.preventDefault();
    setSending(true); setError("");
    try {
      await signups.send(token, { ...f, agree });
      setInfo(x => ({ ...x, status: "submitted", schoolName: f.schoolName }));
      window.scrollTo(0, 0);
    } catch (err) { setError(signupError(err, "Could not send your details. Check your internet and try again.")); }
    finally { setSending(false); }
  }

  const filling = info?.status === "open" || info?.status === "changes";
  return (
    <main style={{ minHeight: "100vh", background: "var(--yd-bg)", padding: "28px 16px 56px", fontFamily: "var(--yd-font)", color: "var(--yd-charcoal)" }}>
      <div style={{ maxWidth: 620, margin: "0 auto" }}>
        <p style={{ ...muted, fontWeight: 700, margin: "0 0 12px" }}>{PLATFORM_NAME}</p>

        {failed ? <Card><h1 style={title}>{failed}</h1></Card>
          : !info ? <p style={muted}>Loading…</p>
          : info.status === "closed" ? <Card><h1 style={title}>This link is closed.</h1><p style={text}>Please ask the person who sent it for a new one.</p></Card>
          : info.status === "submitted" ? (
            <Card>
              <h1 style={title}>Thank you. We have your details.</h1>
              <p style={text}>We will check them and open {info.schoolName}. Come back to this same link to see when it is ready.</p>
            </Card>
          ) : info.status === "approved" ? (
            <Card>
              <h1 style={title}>{info.schoolName} is ready.</h1>
              <p style={text}>Sign in with Google, using <strong style={{ wordBreak: "break-all" }}>{info.ownerEmail}</strong>. Any other email will not open your school.</p>
              <Link to="/login" className="yd-btn yd-btn-primary" style={{ marginTop: 16, textDecoration: "none" }}>Sign in</Link>
            </Card>
          ) : null}

        {info?.offer && info.status !== "closed" && (
          <Card>
            {filling && <h1 style={title}>Set up {info.schoolName}</h1>}
            <h2 style={{ ...h2, marginTop: 0 }}>Your trial</h2>
            <dl style={{ margin: 0, display: "grid", gridTemplateColumns: "auto minmax(0, 1fr)", gap: "8px 18px", fontSize: 14.5, lineHeight: 1.5 }}>
              <Row name="Dates">{trialDates(info.offer)}</Row>
              <Row name="Price">{trialPrice(info.offer)}</Row>
              <Row name="Package">{info.offer.packageName}, {info.offer.studentsIncluded} children included</Row>
              {info.offer.payNote && <Row name="Payment">{info.offer.payNote}</Row>}
            </dl>
          </Card>
        )}

        {info?.status === "changes" && (
          <div role="status" style={{ background: "var(--yd-yellow-light)", border: "1px solid var(--yd-yellow)", borderRadius: 14, padding: "14px 18px", marginBottom: 16, fontSize: 14.5, lineHeight: 1.6, whiteSpace: "pre-wrap" }}>
            <strong>Please change this and send again:</strong>{"\n"}{info.note}
          </div>
        )}

        {filling && (
          <form onSubmit={send}>
            <Card>
              <h2 style={{ ...h2, marginTop: 0 }}>Your school</h2>
              <div style={grid}>
                {field("schoolName", "School name", { required: true, maxLength: 100, autoComplete: "organization" })}
                {field("address", "Address", { required: true, maxLength: 300, autoComplete: "street-address" })}
                {field("city", "City", { required: true, maxLength: 80, autoComplete: "address-level2" })}
                {field("pincode", "PIN code (optional)", { inputMode: "numeric", maxLength: 6, autoComplete: "postal-code" })}
                {field("phone", "School phone number", { required: true, type: "tel", maxLength: 20 })}
                {field("email", "School email (optional)", { type: "email", maxLength: 120 })}
                {field("students", "How many children? (optional)", { type: "number", inputMode: "numeric", min: 0, max: 10000 })}
                {field("staff", "How many staff? (optional)", { type: "number", inputMode: "numeric", min: 0, max: 10000 })}
                {field("gstin", "GST number (optional)", { maxLength: 15, autoCapitalize: "characters" })}
              </div>
            </Card>
            <Card>
              <h2 style={{ ...h2, marginTop: 0 }}>The owner</h2>
              <p style={{ ...muted, margin: "0 0 14px" }}>This person gets the first login and can add everyone else.</p>
              <div style={grid}>
                {field("ownerName", "Full name", { required: true, maxLength: 80, autoComplete: "name" })}
                {field("ownerPhone", "Phone number", { required: true, type: "tel", maxLength: 20, autoComplete: "tel" })}
                {field("ownerEmail", "Google email (Gmail)", { required: true, type: "email", maxLength: 120, autoComplete: "email", hint: "You sign in with this Google account, so please check the spelling." })}
              </div>
            </Card>
            <Card>
              <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 14, lineHeight: 1.5, marginBottom: 14 }}>
                <input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} style={{ marginTop: 3, width: 18, height: 18, flex: "none" }} />
                <span>I agree to the trial dates and price above, and to the <Link to="/terms" target="_blank">Terms</Link> and <Link to="/privacy" target="_blank">Privacy Policy</Link>.</span>
              </label>
              {error && <div role="alert" style={{ background: "var(--yd-danger-bg, #FEF2F2)", color: "var(--yd-danger, #B91C1C)", borderRadius: 10, padding: "10px 14px", fontSize: 14, marginBottom: 14 }}>{error}</div>}
              <Button type="submit" variant="primary" loading={sending} disabled={!agree}>Send my details</Button>
            </Card>
          </form>
        )}
      </div>
    </main>
  );
}

function Card({ children }) {
  return <section style={{ background: "var(--yd-surface)", border: "1px solid var(--yd-border)", borderRadius: 14, padding: "20px 18px", marginBottom: 16 }}>{children}</section>;
}
function Row({ name, children }) {
  return <><dt style={{ color: "var(--yd-text-muted)" }}>{name}</dt><dd style={{ margin: 0, fontWeight: 600, whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{children}</dd></>;
}

const title = { fontSize: 24, fontWeight: 800, letterSpacing: "-0.02em", margin: "0 0 10px" };
const h2    = { fontSize: 15, fontWeight: 700, margin: "18px 0 12px" };
const text  = { fontSize: 14.5, lineHeight: 1.65, margin: 0, color: "var(--yd-text-soft)" };
const muted = { fontSize: 13.5, color: "var(--yd-text-muted)" };
const grid  = { display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 14 };
