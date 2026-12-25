/**
 * JobApply.jsx — the public page behind an opening's link: /jobs/:openingId
 * ─────────────────────────────────────────────────────────────────────
 * No sign-in. Shows the job and takes an application with an optional CV.
 * Opened mostly from WhatsApp on a phone, so one column and large fields.
 */
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Button, Input } from "../../components/ui";
import hiringService, { hiringError } from "../../services/hiringService";
import { PLATFORM_NAME } from "../../config/environment";
import { errorBox, fmtDate, muted } from "../staffHiring/hiringMeta";

const MAX_CV = 3 * 1024 * 1024;
const BLANK = { name: "", phone: "", email: "", city: "", qualification: "", experienceYears: "", expectedPay: "", availableFrom: "", message: "", website: "" };

const readFile = file => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result));
  r.onerror = () => reject(new Error("Could not read the file."));
  r.readAsDataURL(file);
});

export default function JobApply() {
  const { openingId } = useParams();
  const [job, setJob] = useState(null);
  const [closed, setClosed] = useState("");
  const [f, setF] = useState(BLANK);
  const [cv, setCv] = useState(null);
  const [consent, setConsent] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState(false);

  useEffect(() => {
    hiringService.job(openingId).then(setJob)
      .catch(e => setClosed(e?.response?.status === 404 ? "This job is no longer taking applications." : "Could not open this page. Check your internet and try again."));
  }, [openingId]);
  useEffect(() => { if (job) document.title = `${job.title}${job.schoolName ? ` at ${job.schoolName}` : ""}`; }, [job]);

  const set = key => e => { const { value } = e.target; setF(x => ({ ...x, [key]: value })); };
  const pickCv = e => {
    const file = e.target.files?.[0] || null;
    setError("");
    if (file && file.size > MAX_CV) { setError("The CV is too large. The limit is 3 MB."); e.target.value = ""; setCv(null); return; }
    setCv(file);
  };
  const send = async e => {
    e.preventDefault();
    setSending(true); setError("");
    try {
      await hiringService.apply(openingId, { ...f, consent, ...(cv ? { cv: { data: await readFile(cv) } } : {}) });
      setSent(true);
      window.scrollTo(0, 0);
    } catch (err) { setError(hiringError(err, "Could not send your application. Check your internet and try again.")); }
    finally { setSending(false); }
  };

  return (
    <main style={{ minHeight: "100vh", background: "var(--yd-bg)", padding: "28px 16px 56px", fontFamily: "var(--yd-font)", color: "var(--yd-charcoal)" }}>
      <div style={{ maxWidth: 620, margin: "0 auto" }}>
        {closed ? <Card><h1 style={title}>{closed}</h1><p style={muted}>Please contact the school if you think this is a mistake.</p></Card>
          : !job ? <p style={muted}>Loading…</p>
          : sent ? <Card><h1 style={title}>Thank you, {f.name.trim().split(" ")[0]}.</h1><p style={text}>Your application for {job.title} has reached {job.schoolName || "the school"}. They will call you on {f.phone} if they would like to meet you.</p></Card>
          : (
            <>
              <Card>
                {job.schoolName && <p style={{ ...muted, fontWeight: 700, margin: "0 0 6px" }}>{job.schoolName}</p>}
                <h1 style={title}>{job.title}</h1>
                <p style={{ ...muted, margin: "0 0 4px" }}>{[job.employmentType, job.place, job.pay].filter(Boolean).join(" · ")}</p>
                {job.lastDate && <p style={{ ...muted, margin: 0 }}>Apply by {fmtDate(job.lastDate)}</p>}
                {job.description && <><h2 style={h2}>About the job</h2><p style={text}>{job.description}</p></>}
                {job.requirements && <><h2 style={h2}>What we are looking for</h2><p style={text}>{job.requirements}</p></>}
              </Card>
              <Card>
                <h2 style={{ ...h2, marginTop: 0 }}>Apply</h2>
                <form onSubmit={send} style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr)", gap: 14 }}>
                  <Input label="Your name" id="ja-name" required maxLength={80} autoComplete="name" value={f.name} onChange={set("name")} style={big} />
                  <Input label="Phone number" id="ja-phone" required type="tel" maxLength={20} autoComplete="tel" value={f.phone} onChange={set("phone")} style={big} />
                  <Input label="Email (optional)" id="ja-email" type="email" maxLength={120} autoComplete="email" value={f.email} onChange={set("email")} style={big} />
                  <Input label="City or area" id="ja-city" maxLength={80} value={f.city} onChange={set("city")} style={big} />
                  <Input label="Highest qualification" id="ja-qual" maxLength={120} placeholder="B.Ed, NTT, ECCEd…" value={f.qualification} onChange={set("qualification")} style={big} />
                  <Input label="Years of experience" id="ja-exp" type="number" inputMode="decimal" min={0} max={60} step="0.5" value={f.experienceYears} onChange={set("experienceYears")} style={big} />
                  <Input label="Expected monthly pay (optional)" id="ja-pay" maxLength={60} value={f.expectedPay} onChange={set("expectedPay")} style={big} />
                  <Input label="When can you start? (optional)" id="ja-from" type="date" value={f.availableFrom} onChange={set("availableFrom")} style={big} />
                  <div>
                    <label className="yd-label" htmlFor="ja-msg" style={{ display: "block", marginBottom: 6 }}>Anything you would like to add (optional)</label>
                    <textarea id="ja-msg" className="yd-input" rows={4} maxLength={1500} value={f.message} onChange={set("message")} style={{ ...big, height: "auto", width: "100%", resize: "vertical" }} />
                  </div>
                  <div>
                    <label className="yd-label" htmlFor="ja-cv" style={{ display: "block", marginBottom: 6 }}>CV (optional; PDF, Word or a photo, up to 3 MB)</label>
                    <input id="ja-cv" type="file" accept=".pdf,.doc,.docx,image/jpeg,image/png" onChange={pickCv} style={{ fontSize: 14, maxWidth: "100%" }} />
                  </div>
                  {/* Only a bot fills this in. */}
                  <div aria-hidden="true" style={{ position: "absolute", left: -9999, width: 1, height: 1, overflow: "hidden" }}>
                    <label>Website<input tabIndex={-1} autoComplete="off" value={f.website} onChange={set("website")} /></label>
                  </div>
                  <label style={{ display: "flex", gap: 10, alignItems: "flex-start", fontSize: 14, lineHeight: 1.5 }}>
                    <input type="checkbox" checked={consent} onChange={e => setConsent(e.target.checked)} style={{ marginTop: 4, width: 18, height: 18, flex: "none" }} />
                    <span>I agree to {job.schoolName || "the school"} keeping my details to consider me for this job.</span>
                  </label>
                  {error && <div style={{ ...errorBox, margin: 0 }} role="alert">{error}</div>}
                  <Button type="submit" variant="primary" loading={sending} disabled={!consent || !f.name.trim() || !f.phone.trim()}>Send application</Button>
                </form>
              </Card>
            </>
          )}
        <p style={{ ...muted, fontSize: 12, textAlign: "center", marginTop: 20 }}>{PLATFORM_NAME} · <Link to="/privacy">Privacy</Link></p>
      </div>
    </main>
  );
}

function Card({ children }) {
  return <section style={{ background: "var(--yd-surface)", border: "1px solid var(--yd-border)", borderRadius: 14, padding: "20px 18px", marginBottom: 16 }}>{children}</section>;
}

const title = { fontSize: 24, fontWeight: 800, letterSpacing: "-0.02em", margin: "0 0 8px" };
const h2    = { fontSize: 15, fontWeight: 700, margin: "18px 0 8px" };
const text  = { fontSize: 14.5, lineHeight: 1.65, whiteSpace: "pre-wrap", margin: 0, color: "var(--yd-text-soft)" };
const big   = { fontSize: 16 };
