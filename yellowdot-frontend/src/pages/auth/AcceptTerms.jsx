/**
 * AcceptTerms.jsx — one-time agreement to the Privacy Policy and Terms of Use.
 *
 * ProtectedRoute sends a signed-in person here while the server reports
 * legal.required: on first sign-in, and again only when a policy's version
 * changes. Not at every login.
 *
 * The DPDP Act needs consent to be a clear, affirmative act, so the box
 * starts unticked and Continue stays disabled until it is ticked. A parent
 * also agrees on behalf of their child (s.9), and the wording says so.
 *
 * Visually it follows Login: white canvas, the KUE BOXS mascot and wordmark
 * centred at the top, same system font, so it reads as the next step of
 * signing in rather than a separate legal screen.
 */
import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { PLATFORM_NAME } from "../../config/environment";
import { formatVersion } from "../legal/legalContent";

const SPRING = "cubic-bezier(0.22, 1, 0.36, 1)";

const CSS = `
  @keyframes yd-at-rise {
    from { opacity: 0; transform: translateY(10px); }
    to   { opacity: 1; transform: translateY(0); }
  }
  .yd-at-root {
    position: fixed; inset: 0; overflow-y: auto; box-sizing: border-box;
    background: #FFFFFF;
    display: flex; flex-direction: column; align-items: center;
    padding: max(8vh, calc(env(safe-area-inset-top, 0px) + 28px))
             max(22px, env(safe-area-inset-right, 0px))
             max(28px, calc(env(safe-area-inset-bottom, 0px) + 20px))
             max(22px, env(safe-area-inset-left, 0px));
    font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", sans-serif;
    -webkit-font-smoothing: antialiased;
    color: #0F0F0F;
  }
  .yd-at-card { width: 100%; max-width: 400px; display: flex; flex-direction: column; }
  .yd-at-rise { animation: yd-at-rise 0.5s ${SPRING} both; }

  /* ── Brand ── */
  .yd-at-brand { display: flex; flex-direction: column; align-items: center; margin-bottom: 28px; }
  /* The app icon is the mascot on its own white rounded tile (no transparent
     version exists), so show it as an app icon rather than a floating cut-out:
     clipped corners, a hairline edge and a soft warm shadow. */
  .yd-at-logo {
    width: 84px; height: 84px; border-radius: 22px; overflow: hidden;
    background: #FFFFFF; margin-bottom: 16px;
    box-shadow: 0 0 0 1px rgba(15, 15, 15, 0.06), 0 10px 28px rgba(160, 122, 0, 0.16);
  }
  .yd-at-logo img { width: 100%; height: 100%; display: block; user-select: none; -webkit-user-drag: none; }
  .yd-at-wordmark { font-size: 19px; font-weight: 800; letter-spacing: -0.035em; line-height: 1; }
  .yd-at-tagline  { font-size: 12.5px; color: #B5AFA9; margin-top: 5px; letter-spacing: 0.01em; }

  /* ── Heading ── */
  .yd-at-title {
    font-size: 26px; font-weight: 800; letter-spacing: -0.04em; line-height: 1.15;
    text-align: center; margin: 0 0 10px;
  }
  .yd-at-body {
    font-size: 15px; line-height: 1.55; color: #6B6560;
    text-align: center; margin: 0 auto 26px; max-width: 340px;
  }

  /* ── Documents ── */
  .yd-at-docs {
    border: 1px solid #EEEAE4; border-radius: 18px; overflow: hidden;
    margin-bottom: 14px; background: #FFFFFF;
  }
  .yd-at-doc {
    display: flex; align-items: center; gap: 14px;
    padding: 14px 16px; text-decoration: none; color: inherit;
    transition: background 120ms ease;
  }
  .yd-at-doc + .yd-at-doc { border-top: 1px solid #F2EEE8; }
  .yd-at-doc:hover, .yd-at-doc:focus-visible { background: #FFFBEB; outline: none; }
  .yd-at-doc-icon {
    width: 38px; height: 38px; border-radius: 11px; flex-shrink: 0;
    background: #FFF6CC; color: #A07A00;
    display: flex; align-items: center; justify-content: center;
  }
  .yd-at-doc-text { flex: 1; min-width: 0; }
  .yd-at-doc-name { font-size: 15px; font-weight: 650; letter-spacing: -0.01em; white-space: nowrap; }
  .yd-at-doc-date { font-size: 12.5px; color: #A29C96; margin-top: 2px; }
  .yd-at-doc-go { color: #C9C3BC; flex-shrink: 0; }

  /* ── Agreement ── */
  .yd-at-check {
    position: relative; /* anchors the visually hidden input inside the row */
    display: flex; gap: 12px; align-items: flex-start; cursor: pointer;
    padding: 14px 16px; border-radius: 16px; margin-bottom: 18px;
    background: #FAF8F5; border: 1px solid transparent;
    font-size: 14.5px; line-height: 1.5; color: #2A2622;
    transition: background 150ms ease, border-color 150ms ease;
    -webkit-tap-highlight-color: transparent;
  }
  .yd-at-check.is-on { background: #FFFBEB; border-color: #F4D35E; }
  .yd-at-check input { position: absolute; opacity: 0; pointer-events: none; }
  .yd-at-box {
    width: 22px; height: 22px; border-radius: 7px; flex-shrink: 0; margin-top: 0.5px;
    border: 1.5px solid #CFC8C0; background: #FFFFFF;
    display: flex; align-items: center; justify-content: center;
    transition: background 150ms ease, border-color 150ms ease;
  }
  .yd-at-check.is-on .yd-at-box { background: #F4C400; border-color: #F4C400; }
  .yd-at-box svg { opacity: 0; transform: scale(0.6); transition: opacity 150ms ease, transform 200ms ${SPRING}; }
  .yd-at-check.is-on .yd-at-box svg { opacity: 1; transform: scale(1); }
  .yd-at-check:has(input:focus-visible) .yd-at-box { box-shadow: 0 0 0 3px rgba(244, 196, 0, 0.35); }

  /* ── Actions ── */
  .yd-at-btn {
    width: 100%; height: 52px; border-radius: 14px; border: 0;
    background: #F4C400; color: #111111;
    font: inherit; font-size: 15.5px; font-weight: 700; letter-spacing: -0.01em;
    cursor: pointer; transition: background 120ms ease, opacity 120ms ease, transform 120ms ease;
    box-shadow: 0 6px 18px rgba(244, 196, 0, 0.28);
  }
  .yd-at-btn:hover:not(:disabled) { background: #E6B800; }
  .yd-at-btn:active:not(:disabled) { transform: scale(0.985); }
  .yd-at-btn:disabled { background: #F3EFEA; color: #B5AFA9; box-shadow: none; cursor: not-allowed; }
  .yd-at-signout {
    align-self: center; margin-top: 14px; padding: 8px 12px;
    background: none; border: 0; font: inherit; font-size: 14px; font-weight: 500;
    color: #8F8983; cursor: pointer;
  }
  .yd-at-signout:hover { color: #0F0F0F; }
  .yd-at-error {
    font-size: 13.5px; line-height: 1.45; color: #B42318; background: #FEF3F2;
    border-radius: 12px; padding: 10px 14px; margin-bottom: 14px;
  }
  .yd-at-note {
    font-size: 12.5px; line-height: 1.55; color: #B5AFA9;
    text-align: center; margin: 22px auto 0; max-width: 320px;
  }
  .yd-at-note a { color: inherit; text-decoration: underline; text-underline-offset: 2px; }
`;

const delay = s => ({ animationDelay: `${s}s` });

function ShieldIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6l7-3z" />
      <path d="M9 12l2 2 4-4" />
    </svg>
  );
}

function DocIcon() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8l-5-5z" />
      <path d="M14 3v5h5M9 13h6M9 17h4" />
    </svg>
  );
}

function OpenIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M7 17L17 7M9 7h8v8" />
    </svg>
  );
}

function DocRow({ href, icon, name, version }) {
  return (
    <a className="yd-at-doc" href={href} target="_blank" rel="noopener">
      <span className="yd-at-doc-icon">{icon}</span>
      <span className="yd-at-doc-text">
        <span className="yd-at-doc-name" style={{ display: "block" }}>{name}</span>
        {version && <span className="yd-at-doc-date" style={{ display: "block" }}>Updated {formatVersion(version)}</span>}
      </span>
      <span className="yd-at-doc-go"><OpenIcon /></span>
    </a>
  );
}

export default function AcceptTerms() {
  const { user, legal, acceptPolicies, logout } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [agreed, setAgreed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error,  setError]  = useState("");

  const isParent  = user?.role === "parent";
  const isUpdate  = !!legal?.acceptedAt;   // agreed before, to an older version
  const from      = location.state?.from?.pathname;
  const dest      = from && from !== "/accept-terms" ? from + (location.state.from.search || "") : "/";

  async function handleContinue() {
    setSaving(true); setError("");
    try {
      await acceptPolicies();
      navigate(dest, { replace: true });
    } catch (err) {
      // 409 = the policies changed since this page loaded; the server says so.
      setError(err?.response?.data?.error
        || "Could not save your agreement. Check your connection and try again.");
      setSaving(false);
    }
  }

  return (
    <>
      <style>{CSS}</style>
      <main className="yd-at-root">
        <div className="yd-at-card">

          <div className="yd-at-brand yd-at-rise" style={delay(0.02)}>
            <div className="yd-at-logo">
              <img src="/icons/pwa-512x512.png" alt="" draggable={false} />
            </div>
            <div className="yd-at-wordmark">{PLATFORM_NAME}</div>
            <div className="yd-at-tagline">Preschool &amp; Daycare</div>
          </div>

          <h1 className="yd-at-title yd-at-rise" style={delay(0.1)}>
            {isUpdate ? "We've updated our policies" : "Before you continue"}
          </h1>
          <p className="yd-at-body yd-at-rise" style={delay(0.14)}>
            {isUpdate
              ? "Please take a moment to read what's changed and agree to keep using the app."
              : isParent
                ? "Here's how we look after your family's information. Please take a moment to read it."
                : "Here's how the app looks after the information of children, families and staff."}
          </p>

          <div className="yd-at-docs yd-at-rise" style={delay(0.2)}>
            <DocRow href="/privacy" icon={<ShieldIcon />} name="Privacy Policy" version={legal?.privacyVersion} />
            <DocRow href="/terms"   icon={<DocIcon />}    name="Terms of Use"   version={legal?.termsVersion} />
          </div>

          <label className={`yd-at-check yd-at-rise${agreed ? " is-on" : ""}`} style={delay(0.26)}>
            <input type="checkbox" checked={agreed} onChange={e => setAgreed(e.target.checked)} />
            <span className="yd-at-box" aria-hidden="true">
              <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="#111" strokeWidth="3.5" strokeLinecap="round" strokeLinejoin="round">
                <path d="M5 12.5l4.5 4.5L19 7.5" />
              </svg>
            </span>
            <span>
              I have read and agree to the Privacy Policy and Terms of Use
              {isParent && ", for myself and on behalf of my child(ren)"}.
            </span>
          </label>

          {error && <div className="yd-at-error" role="alert">{error}</div>}

          <div className="yd-at-rise" style={delay(0.32)}>
            <button className="yd-at-btn" disabled={!agreed || saving} onClick={handleContinue}>
              {saving ? "Saving…" : "Agree and continue"}
            </button>
          </div>
          <button className="yd-at-signout yd-at-rise" style={delay(0.36)} onClick={() => logout()}>
            Not now, sign out
          </button>

          <p className="yd-at-note yd-at-rise" style={delay(0.4)}>
            You can withdraw consent or ask for your data at any time.{" "}
            <a href="/privacy" target="_blank" rel="noopener">Learn how</a>
          </p>
        </div>
      </main>
    </>
  );
}
