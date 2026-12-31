/**
 * JoinSchool.jsx — /join/:token, the link a new preschool fills in
 * ─────────────────────────────────────────────────────────────────────
 * No sign-in. Shows the trial that was agreed and takes the school's details.
 * The same link then says where things stand, and how to sign in once approved.
 * Opened mostly from WhatsApp on a phone, so one column and large fields.
 *
 * The page carries its own look (join.css): it is the first thing a new
 * school ever sees, so it reads as a welcome, not as an admin form. The three
 * steps at the top are the whole journey — fill in, we check, sign in — and
 * the same link moves through them, so a school always knows where it stands.
 *
 * The price and the package are deliberately NOT shown here. They are agreed
 * before the link is sent and are kept on the sign-up record; this page only
 * repeats the trial dates that the school is ticking the box against.
 */
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import signups, { signupError } from "../../services/schoolSignupService";
import { readLogo } from "../../utils/readLogo";
import { trialDates } from "../../config/trialOffer";
import { PLATFORM_NAME } from "../../config/environment";
import "../../styles/join.css";

const BLANK = { schoolName: "", email: "", phone: "", address: "" };

/** The three steps, and which one the school is standing on right now. */
const STEPS = ["Your details", "We check them", "Sign in"];
const stepNow = status => (status === "approved" ? 2 : status === "submitted" ? 1 : 0);

export default function JoinSchool() {
  const { token } = useParams();
  const [info, setInfo] = useState(null);
  const [failed, setFailed] = useState("");
  const [f, setF] = useState(BLANK);
  const [logo, setLogo] = useState({ show: "", data: "", problem: "" }); // show: picture on screen; data: new picture to send
  const logoInput = useRef(null);
  const [agree, setAgree] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    document.title = `Join ${PLATFORM_NAME}`;
    signups.open(token).then(d => {
      setInfo(d);
      const known = Object.entries(d.details || { schoolName: d.schoolName || "" }).filter(([k]) => k in BLANK);
      setF({ ...BLANK, ...Object.fromEntries(known.map(([k, v]) => [k, String(v ?? "")])) });
      setLogo({ show: d.details?.logoUrl || "", data: "", problem: "" });
    }).catch(e => setFailed(signupError(e, "Could not open this page. Check your internet and try again.")));
  }, [token]);

  const set = key => e => { const { value } = e.target; setF(x => ({ ...x, [key]: value })); };

  async function pickLogo(e) {
    const file = e.target.files?.[0];
    e.target.value = ""; // so the same picture can be chosen again
    if (!file) return;
    try { const data = await readLogo(file); setLogo({ show: data, data, problem: "" }); }
    catch { setLogo(x => ({ ...x, problem: "That picture could not be opened. Please choose a PNG or JPG." })); }
  }

  async function send(e) {
    e.preventDefault();
    setSending(true); setError("");
    try {
      await signups.send(token, { ...f, logo: logo.data, removeLogo: !logo.show, agree });
      setInfo(x => ({ ...x, status: "submitted", schoolName: f.schoolName }));
      window.scrollTo(0, 0);
    } catch (err) { setError(signupError(err, "Could not send your details. Check your internet and try again.")); }
    finally { setSending(false); }
  }

  const status = info?.status;
  const filling = status === "open" || status === "changes";
  const stopped = !!failed || status === "closed";

  return (
    <main className="jn-page">
      <div className="jn-wrap">
        <header className="jn-brand">
          <img src="/icons/pwa-512x512.png" alt="" draggable={false} />
          <span>{PLATFORM_NAME}</span>
        </header>

        {!info && !failed && <p className="jn-lead" style={{ textAlign: "center" }}>Loading…</p>}

        {/* ── where this school stands ──────────────────────────────── */}
        {(info || failed) && (
          <div className="jn-hero">
            {failed ? (
              <>
                <div className="jn-mark jn-mark--off" aria-hidden="true">!</div>
                <h1 className="jn-h1">{failed}</h1>
              </>
            ) : status === "closed" ? (
              <>
                <div className="jn-mark jn-mark--off" aria-hidden="true">×</div>
                <h1 className="jn-h1">This link is closed</h1>
                <p className="jn-lead">Please ask the person who sent it for a new one.</p>
              </>
            ) : status === "submitted" ? (
              <>
                <div className="jn-mark jn-mark--wait" aria-hidden="true">✓</div>
                <h1 className="jn-h1">Thank you — we have your details</h1>
                <p className="jn-lead">
                  We will check them and open <strong>{info.schoolName}</strong>. Come back to this
                  same link to see when it is ready.
                </p>
              </>
            ) : status === "approved" ? (
              <>
                <div className="jn-mark jn-mark--ok" aria-hidden="true">✓</div>
                <h1 className="jn-h1">{info.schoolName} is ready</h1>
                <p className="jn-lead">
                  Sign in with Google, using <strong>{info.ownerEmail}</strong>. Any other email
                  will not open your school.
                </p>
              </>
            ) : (
              <>
                <p className="jn-eyebrow">Welcome</p>
                <h1 className="jn-h1">Set up {info.schoolName}</h1>
                <p className="jn-lead">
                  Four details and your logo, and we will open your preschool.
                  It takes about two minutes.
                </p>
              </>
            )}

            {/* The trial that was agreed — the dates the box below is ticked against. */}
            {!stopped && info?.offer && (
              <>
                <p className="jn-chip">
                  <i aria-hidden="true" />
                  <span>Your trial&nbsp;&nbsp;<b>{trialDates(info.offer)}</b></span>
                </p>
                {info.offer.payNote && <p className="jn-paynote">{info.offer.payNote}</p>}
              </>
            )}

            {status === "approved" && <Link to="/login" className="jn-go jn-go--hero">Sign in</Link>}
          </div>
        )}

        {!stopped && info && (
          <ol className="jn-steps">
            {STEPS.map((label, i) => (
              <li key={label} aria-current={i === stepNow(status) ? "step" : undefined}
                className={`jn-step ${i < stepNow(status) ? "jn-step--done" : i === stepNow(status) ? "jn-step--now" : ""}`}>
                <b aria-hidden="true">{i < stepNow(status) ? "✓" : i + 1}</b>
                <span>{label}</span>
              </li>
            ))}
          </ol>
        )}

        {status === "changes" && (
          <p role="status" className="jn-note jn-note--ask">
            <b>Please change this and send again</b>{info.note}
          </p>
        )}

        {/* ── the form ──────────────────────────────────────────────── */}
        {filling && (
          <form onSubmit={send}>
            <section className="jn-card">
              <h2>Your preschool</h2>
              <p>This is what parents and staff will see once you are open.</p>

              <div className="jn-fields">
                <div className="yd-field">
                  <label className="yd-label" htmlFor="js-schoolName">Preschool name</label>
                  <input className="yd-input" id="js-schoolName" value={f.schoolName} onChange={set("schoolName")}
                    required maxLength={100} autoComplete="organization" />
                </div>

                <div className="yd-field">
                  <label className="yd-label" htmlFor="js-email">Email (Gmail)</label>
                  <input className="yd-input" id="js-email" type="email" value={f.email} onChange={set("email")}
                    required maxLength={120} autoComplete="email" aria-describedby="js-email-hint" />
                  <span id="js-email-hint" className="yd-hint-text">
                    You will sign in with this Google account, so please check the spelling.
                  </span>
                </div>

                <div className="yd-field">
                  <label className="yd-label" htmlFor="js-phone">Contact number</label>
                  <input className="yd-input" id="js-phone" type="tel" value={f.phone} onChange={set("phone")}
                    required maxLength={20} autoComplete="tel" />
                </div>

                <div className="yd-field">
                  <label className="yd-label" htmlFor="js-address">Address</label>
                  <textarea className="jn-textarea" id="js-address" rows={2} value={f.address} onChange={set("address")}
                    required maxLength={400} autoComplete="street-address" />
                </div>

                <div className="yd-field">
                  <span id="js-logo-label" className="yd-label">Logo</span>
                  <div className="jn-logo">
                    {logo.show
                      ? <img className="jn-logo-img" src={logo.show} alt="Your logo" />
                      : (
                        <button type="button" className="jn-logo-add" aria-describedby="js-logo-label"
                          onClick={() => logoInput.current.click()}>
                          <em aria-hidden="true">+</em>
                          Add logo
                        </button>
                      )}
                    <input ref={logoInput} type="file" accept="image/*" hidden onChange={pickLogo} />
                    <div className="jn-logo-side">
                      {logo.show ? (
                        <>
                          <button type="button" className="jn-link" onClick={() => logoInput.current.click()}>Change</button>
                          <button type="button" className="jn-link" onClick={() => setLogo({ show: "", data: "", problem: "" })}>Remove</button>
                        </>
                      ) : (
                        <p className="jn-logo-note">Optional. A PNG or JPG, square if you have one.</p>
                      )}
                    </div>
                  </div>
                  {logo.problem && <p role="alert" className="jn-logo-note" style={{ color: "var(--yd-danger)", marginTop: 10 }}>{logo.problem}</p>}
                </div>
              </div>

              <div className="jn-rule" />

              <label className="jn-agree">
                <input type="checkbox" checked={agree} onChange={e => setAgree(e.target.checked)} />
                <span>
                  I agree to the trial dates above, and to the{" "}
                  <Link to="/terms" target="_blank">Terms</Link> and{" "}
                  <Link to="/privacy" target="_blank">Privacy Policy</Link>.
                </span>
              </label>

              {error && <p role="alert" className="jn-note jn-note--bad">{error}</p>}

              <button type="submit" className="jn-go" disabled={!agree || sending}>
                {sending && <span className="jn-spin" aria-hidden="true" />}
                {sending ? "Sending…" : "Send my details"}
              </button>
            </section>
          </form>
        )}

        <p className="jn-foot">{PLATFORM_NAME}</p>
      </div>
    </main>
  );
}
