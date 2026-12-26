/**
 * LegalPage.jsx — public Privacy Policy and Terms of Use pages.
 *
 * Served at /privacy and /terms with no sign-in, because Google's sign-in
 * verification, the app stores, and the DPDP Act all need the policy readable
 * before anyone has an account.
 */
import { Link } from "react-router-dom";
import { PLATFORM_NAME } from "../../config/environment";
import { PRIVACY_POLICY, TERMS, OPERATOR, formatVersion } from "./legalContent";

const CSS = `
  .yd-legal-root {
    min-height: 100vh;
    background: var(--yd-bg);
    font-family: var(--yd-font);
    color: var(--yd-charcoal);
    padding: 32px 20px 64px;
  }
  .yd-legal-doc { max-width: 760px; margin: 0 auto; }
  .yd-legal-top {
    display: flex; justify-content: space-between; align-items: center;
    gap: 12px; flex-wrap: wrap; margin-bottom: 28px;
    font-size: 13px; font-weight: 600;
  }
  .yd-legal-brand { font-weight: 800; letter-spacing: -0.02em; }
  .yd-legal-nav { display: flex; gap: 14px; }
  .yd-legal-nav a { color: var(--yd-text-soft); text-decoration: none; }
  .yd-legal-nav a[aria-current="page"] { color: var(--yd-charcoal); text-decoration: underline; text-underline-offset: 4px; text-decoration-color: var(--yd-yellow); text-decoration-thickness: 2px; }
  .yd-legal-title { font-size: 30px; font-weight: 800; letter-spacing: -0.03em; margin: 0 0 6px; }
  .yd-legal-date { font-size: 13px; color: var(--yd-text-muted); margin: 0 0 20px; }
  .yd-legal-intro { font-size: 15px; line-height: 1.7; margin: 0 0 28px; }
  .yd-legal-doc h2 { font-size: 17px; font-weight: 750; margin: 28px 0 10px; letter-spacing: -0.01em; }
  .yd-legal-doc p, .yd-legal-doc li { font-size: 14.5px; line-height: 1.7; color: var(--yd-text-soft); }
  .yd-legal-doc p { margin: 0 0 10px; }
  .yd-legal-doc ul { margin: 0 0 12px; padding-left: 20px; list-style: disc; }
  .yd-legal-doc li { margin-bottom: 6px; display: list-item; }
  .yd-legal-contact {
    background: var(--yd-surface); border: 1px solid var(--yd-border);
    border-radius: 14px; padding: 16px 18px; margin: 4px 0 12px;
  }
  .yd-legal-contact dt { font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em; color: var(--yd-text-muted); }
  .yd-legal-contact dd { margin: 2px 0 12px; font-size: 14px; font-weight: 600; color: var(--yd-charcoal); word-break: break-word; }
  .yd-legal-contact dd:last-child { margin-bottom: 0; }
  .yd-legal-tba { color: var(--yd-text-muted); font-weight: 500; font-style: italic; }
  .yd-legal-foot { margin-top: 40px; font-size: 12px; color: var(--yd-text-muted); }
`;

const TBA = <span className="yd-legal-tba">To be announced</span>;

function ContactBlock() {
  return (
    <dl className="yd-legal-contact">
      <dt>Operator</dt>
      <dd>{OPERATOR.legalName || PLATFORM_NAME}{OPERATOR.address ? `, ${OPERATOR.address}` : ""}</dd>
      <dt>Grievance Officer</dt>
      <dd>{OPERATOR.grievanceName || TBA}</dd>
      <dt>Email</dt>
      <dd>
        {OPERATOR.grievanceEmail
          ? <a href={`mailto:${OPERATOR.grievanceEmail}`}>{OPERATOR.grievanceEmail}</a>
          : TBA}
      </dd>
    </dl>
  );
}

function Body({ items }) {
  return items.map((item, i) =>
    typeof item === "string"
      ? <p key={i}>{item}</p>
      : <ul key={i}>{item.list.map((li, j) => <li key={j}>{li}</li>)}</ul>,
  );
}

function LegalDocument({ doc, current }) {
  return (
    <>
      <style>{CSS}</style>
      <main className="yd-legal-root">
        <article className="yd-legal-doc">
          <div className="yd-legal-top">
            <Link to="/login" className="yd-legal-brand" style={{ color: "inherit", textDecoration: "none" }}>
              {PLATFORM_NAME}
            </Link>
            <nav className="yd-legal-nav" aria-label="Legal">
              <Link to="/privacy" aria-current={current === "privacy" ? "page" : undefined}>Privacy Policy</Link>
              <Link to="/terms"   aria-current={current === "terms"   ? "page" : undefined}>Terms of Use</Link>
            </nav>
          </div>

          <h1 className="yd-legal-title">{doc.title}</h1>
          <p className="yd-legal-date">Last updated {formatVersion(doc.version)}</p>
          <p className="yd-legal-intro">{doc.intro}</p>

          {doc.sections.map(s => (
            <section key={s.heading}>
              <h2>{s.heading}</h2>
              <Body items={s.body} />
              {s.contact && (
                <>
                  <p>For privacy questions, requests to see, correct or erase data, withdrawing consent, or complaints:</p>
                  <ContactBlock />
                  <p>If we cannot resolve your complaint, you can approach the Data Protection Board of India.</p>
                </>
              )}
              {s.jurisdiction && OPERATOR.jurisdictionCity && (
                <p>Disputes are subject to the courts at {OPERATOR.jurisdictionCity}.</p>
              )}
            </section>
          ))}

          <p className="yd-legal-foot">© {new Date().getFullYear()} {OPERATOR.legalName || PLATFORM_NAME}</p>
        </article>
      </main>
    </>
  );
}

export function PrivacyPolicyPage() { return <LegalDocument doc={PRIVACY_POLICY} current="privacy" />; }
export function TermsPage()         { return <LegalDocument doc={TERMS} current="terms" />; }
export default PrivacyPolicyPage;
