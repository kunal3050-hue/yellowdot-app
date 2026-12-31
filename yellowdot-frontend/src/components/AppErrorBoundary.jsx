/**
 * AppErrorBoundary.jsx — what people see when a screen breaks
 * ─────────────────────────────────────────────────────────────────────
 * Without it React removes the whole app and leaves a blank white page. This
 * shows a short message with a way out, and reports the error. If the cause is
 * only a release that replaced this page's files, it loads the new one instead.
 *
 * Styled inline with fallbacks: it may be drawn when nothing else can be.
 */
import { Component } from "react";
import i18n from "../i18n";
import { isOldFileError, reloadForNewRelease, reportError } from "../services/errorReporter";

const button = { font: "inherit", fontWeight: 700, fontSize: 15, borderRadius: 10, padding: "12px 20px", minHeight: 44, cursor: "pointer" };

export default class AppErrorBoundary extends Component {
  state = { error: null, reloading: false };

  static getDerivedStateFromError(error) { return { error }; }

  componentDidCatch(error) {
    if (isOldFileError(error) && reloadForNewRelease()) { this.setState({ reloading: true }); return; }
    reportError(error);
  }

  render() {
    if (!this.state.error) return this.props.children;
    if (this.state.reloading) return null;
    return (
      <main role="alert" style={{ minHeight: "100dvh", display: "grid", placeItems: "center", padding: 24, background: "var(--yd-bg, #FFFDF7)", color: "var(--yd-text, #1C1917)", fontFamily: "var(--yd-font, system-ui, sans-serif)" }}>
        <div style={{ maxWidth: 380, textAlign: "center" }}>
          <h1 style={{ fontSize: 22, margin: "0 0 8px" }}>{i18n.t("crash.title")}</h1>
          <p style={{ fontSize: 15, lineHeight: 1.5, margin: "0 0 20px" }}>{i18n.t("crash.body")}</p>
          <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap" }}>
            <button type="button" onClick={() => window.location.reload()} style={{ ...button, background: "#F5C518", color: "#1C1917", border: "none" }}>{i18n.t("crash.reload")}</button>
            <button type="button" onClick={() => window.location.assign("/")} style={{ ...button, background: "transparent", color: "inherit", border: "1.5px solid #D6D3D1" }}>{i18n.t("crash.home")}</button>
          </div>
        </div>
      </main>
    );
  }
}
