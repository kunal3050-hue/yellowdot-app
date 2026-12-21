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
 */
import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { PLATFORM_NAME } from "../../config/environment";
import { formatVersion } from "../legal/legalContent";

const CSS = `
  .yd-at-root {
    min-height: 100vh; background: var(--yd-bg); font-family: var(--yd-font);
    display: flex; align-items: center; justify-content: center; padding: 24px;
  }
  .yd-at-card { width: 100%; max-width: 480px; }
  .yd-at-brand { font-size: 13px; font-weight: 800; color: var(--yd-text-soft); margin: 0 0 18px; letter-spacing: -0.01em; }
  .yd-at-title { font-size: 24px; font-weight: 800; color: var(--yd-charcoal); letter-spacing: -0.03em; margin: 0 0 10px; }
  .yd-at-body { font-size: 14.5px; line-height: 1.65; color: var(--yd-text-soft); margin: 0 0 18px; }
  .yd-at-docs { display: grid; gap: 10px; margin-bottom: 20px; }
  .yd-at-doc {
    display: flex; justify-content: space-between; align-items: center; gap: 12px;
    padding: 13px 16px; border-radius: 14px; background: var(--yd-surface);
    border: 1px solid var(--yd-border); text-decoration: none; color: var(--yd-charcoal);
    font-size: 14px; font-weight: 650; transition: border-color 120ms ease;
  }
  .yd-at-doc:hover { border-color: var(--yd-yellow); }
  .yd-at-doc small { font-weight: 500; color: var(--yd-text-muted); font-size: 12px; }
  .yd-at-check {
    display: flex; gap: 12px; align-items: flex-start; cursor: pointer;
    padding: 14px 16px; border-radius: 14px; border: 1px solid var(--yd-border);
    background: var(--yd-surface); margin-bottom: 18px;
    font-size: 14px; line-height: 1.55; color: var(--yd-charcoal);
  }
  .yd-at-check:has(input:checked) { border-color: var(--yd-yellow); background: var(--yd-yellow-light); }
  .yd-at-check input { width: 20px; height: 20px; margin: 1px 0 0; accent-color: var(--yd-yellow-dark, #D4A900); flex-shrink: 0; cursor: pointer; }
  .yd-at-btn {
    width: 100%; padding: 12px 16px; border-radius: var(--yd-radius-button);
    font-size: 14px; font-weight: 700; cursor: pointer; font-family: inherit;
    background: var(--yd-yellow); color: var(--yd-black); border: 1px solid var(--yd-yellow);
  }
  .yd-at-btn:hover:not(:disabled) { background: var(--yd-yellow-dark); border-color: var(--yd-yellow-dark); }
  .yd-at-btn:disabled { opacity: 0.5; cursor: not-allowed; }
  .yd-at-link {
    display: block; width: 100%; margin-top: 12px; background: none; border: 0;
    font: inherit; font-size: 13px; font-weight: 600; color: var(--yd-text-soft); cursor: pointer;
  }
  .yd-at-error { font-size: 13px; color: #B42318; background: #FEF3F2; border: 1px solid #FECDCA; border-radius: 10px; padding: 10px 12px; margin-bottom: 14px; }
  .yd-at-note { font-size: 12px; line-height: 1.55; color: var(--yd-text-muted); margin: 16px 0 0; text-align: center; }
`;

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
          <p className="yd-at-brand">{PLATFORM_NAME}</p>
          <h1 className="yd-at-title">{isUpdate ? "We've updated our policies" : "Before you continue"}</h1>
          <p className="yd-at-body">
            {isUpdate
              ? "Please read what has changed and agree to the new versions to keep using the app."
              : isParent
                ? "Your child's school uses this app to share their day with you. Please read how we look after your family's information."
                : "Please read how the app looks after the information of children, families and staff."}
          </p>

          <div className="yd-at-docs">
            <a className="yd-at-doc" href="/privacy" target="_blank" rel="noopener">
              Privacy Policy
              <small>{legal?.privacyVersion ? `Updated ${formatVersion(legal.privacyVersion)}` : ""} ↗</small>
            </a>
            <a className="yd-at-doc" href="/terms" target="_blank" rel="noopener">
              Terms of Use
              <small>{legal?.termsVersion ? `Updated ${formatVersion(legal.termsVersion)}` : ""} ↗</small>
            </a>
          </div>

          <label className="yd-at-check">
            <input
              type="checkbox"
              checked={agreed}
              onChange={e => setAgreed(e.target.checked)}
            />
            <span>
              I have read and agree to the Privacy Policy and Terms of Use
              {isParent && ", for myself and on behalf of my child(ren)"}.
            </span>
          </label>

          {error && <div className="yd-at-error" role="alert">{error}</div>}

          <button className="yd-at-btn" disabled={!agreed || saving} onClick={handleContinue}>
            {saving ? "Saving…" : "Agree and continue"}
          </button>
          <button className="yd-at-link" onClick={() => logout()}>
            Not now — sign out
          </button>

          <p className="yd-at-note">
            You can withdraw your consent or ask for your data at any time. See section 9 of the Privacy Policy.
          </p>
        </div>
      </main>
    </>
  );
}
