/**
 * ConsoleShell.jsx — the dark-rail frame shared by consoles that are not a school
 * ──────────────────────────────────────────────────────────────────────
 * Used by the platform operator console (PlatformLayout) and a franchise head
 * office (FranchiseLayout). Deliberately plain: no tenant switcher, no school
 * nav, no search. It should not be mistakable for the school app.
 *
 *   brand  { mark, title, sub }     nav  [{ to, label, icon, end? }]
 *   who    { name, role }           foot optional link above "Sign out"
 *   flush  true when the pages bring their own background and spacing (PageShell)
 */

import { NavLink } from "react-router-dom";
import { ToastProvider } from "../components/ui";

const CSS = `
  .yd-pl-root {
    display: flex;
    height: 100vh;
    overflow: hidden;
    background: var(--yd-bg);
    font-family: var(--yd-font);
  }
  .yd-pl-rail {
    width: 232px;
    flex-shrink: 0;
    background: var(--yd-charcoal);
    display: flex;
    flex-direction: column;
    padding: 20px 14px;
  }
  .yd-pl-brand {
    display: flex; align-items: center; gap: 9px;
    padding: 0 8px 18px;
    border-bottom: 1px solid rgba(255,255,255,0.10);
    margin-bottom: 14px;
  }
  .yd-pl-brand-mark {
    width: 30px; height: 30px; border-radius: 9px;
    background: var(--yd-yellow);
    display: flex; align-items: center; justify-content: center;
    font-size: 15px; flex-shrink: 0;
  }
  .yd-pl-brand-text { line-height: 1.25; min-width: 0; }
  .yd-pl-brand-title {
    font-size: 13px; font-weight: 800; color: #FFFFFF;
    letter-spacing: -0.02em; white-space: nowrap;
  }
  .yd-pl-brand-sub {
    font-size: 10px; font-weight: 600; letter-spacing: 0.07em;
    text-transform: uppercase; color: var(--yd-yellow);
  }
  .yd-pl-nav { display: flex; flex-direction: column; gap: 2px; flex: 1; }
  .yd-pl-link {
    display: flex; align-items: center; gap: 10px;
    padding: 9px 10px;
    border-radius: 10px;
    font-size: 13px; font-weight: 600;
    color: rgba(255,255,255,0.72);
    text-decoration: none;
    transition: background 120ms ease, color 120ms ease;
  }
  .yd-pl-link:hover { background: rgba(255,255,255,0.07); color: #FFFFFF; }
  .yd-pl-link.active { background: var(--yd-yellow); color: var(--yd-black); }
  .yd-pl-foot { border-top: 1px solid rgba(255,255,255,0.10); padding-top: 12px; }
  .yd-pl-who { padding: 0 10px 10px; }
  .yd-pl-who-name {
    font-size: 12px; font-weight: 700; color: #FFFFFF;
    overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
  }
  .yd-pl-who-role {
    font-size: 10px; font-weight: 600; letter-spacing: 0.05em;
    text-transform: uppercase; color: rgba(255,255,255,0.45);
  }
  .yd-pl-foot-btn {
    display: block; width: 100%;
    padding: 8px 10px;
    border-radius: 9px;
    font-size: 12px; font-weight: 600;
    text-align: left;
    background: transparent;
    color: rgba(255,255,255,0.72);
    border: 1px solid rgba(255,255,255,0.14);
    cursor: pointer;
    font-family: inherit;
    text-decoration: none;
  }
  .yd-pl-foot-btn + .yd-pl-foot-btn { margin-top: 6px; }
  .yd-pl-foot-btn:hover { background: rgba(255,255,255,0.07); color: #FFFFFF; }
  .yd-pl-main { flex: 1; min-width: 0; overflow-y: auto; padding: 28px 32px; }
  @media (max-width: 860px) {
    .yd-pl-rail { width: 64px; padding: 16px 8px; }
    .yd-pl-brand-text, .yd-pl-link span:last-child, .yd-pl-who { display: none; }
    .yd-pl-link { justify-content: center; }
    .yd-pl-main { padding: 20px 16px; }
  }
`;

export default function ConsoleShell({ brand, nav, who, foot, onSignOut, flush = false, children }) {
  return (
    <ToastProvider>
      <style>{CSS}</style>
      <div className="yd-pl-root">
        <aside className="yd-pl-rail">
          <div className="yd-pl-brand">
            <div className="yd-pl-brand-mark">{brand.mark}</div>
            <div className="yd-pl-brand-text">
              <div className="yd-pl-brand-title" style={{ overflow: "hidden", textOverflow: "ellipsis" }}>{brand.title}</div>
              <div className="yd-pl-brand-sub">{brand.sub}</div>
            </div>
          </div>

          <nav className="yd-pl-nav">
            {nav.map(item => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) => `yd-pl-link${isActive ? " active" : ""}`}
              >
                <span aria-hidden="true">{item.icon}</span>
                <span>{item.label}</span>
              </NavLink>
            ))}
          </nav>

          <div className="yd-pl-foot">
            <div className="yd-pl-who">
              <div className="yd-pl-who-name">{who.name}</div>
              <div className="yd-pl-who-role">{who.role}</div>
            </div>
            {foot}
            <button className="yd-pl-foot-btn" onClick={onSignOut}>Sign out</button>
          </div>
        </aside>

        <main className="yd-pl-main" style={flush ? { padding: 0 } : undefined}>{children}</main>
      </div>
    </ToastProvider>
  );
}
