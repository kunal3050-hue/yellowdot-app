/**
 * DemoSchool: /demo, the way into Little Stars, the made-up school shown to
 * prospects. Pick who to be, type the private password once, and the app opens
 * as that person. The password is not in the app: it is set on the server with
 * `npm run demo:live password`, and it opens only the sample school's logins.
 */
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAuth } from "../../contexts/AuthContext";
import { PLATFORM_NAME } from "../../config/environment";

const PEOPLE = [
  ["owner",      "Owner",      "Fees, reports and the whole school"],
  ["principal",  "Principal",  "Daily running of the school"],
  ["teacher",    "Teacher",    "The class, on a phone"],
  ["parent",     "Parent",     "What a family sees"],
  ["reception",  "Front desk", "Gate, pickup and visitors"],
  ["accountant", "Accountant", "Bills and payments"],
];

function problem(err) {
  const code = err?.code || "";
  if (/invalid-credential|wrong-password|user-not-found|missing-password/.test(code)) return "That password is not right.";
  if (code === "auth/too-many-requests") return "Too many tries. Please wait a few minutes.";
  if (code === "auth/network-request-failed") return "No internet connection. Check your network and try again.";
  return "The sample school could not be opened. Please try again.";
}

export default function DemoSchool() {
  const { user, isAuthenticated, loginWithEmail } = useAuth();
  const navigate = useNavigate();
  const [who, setWho] = useState("owner");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const otherAccount = isAuthenticated && !/@littlestars\.demo$/.test(user?.email || "");

  async function open(e) {
    e.preventDefault();
    if (busy) return;
    setBusy(true); setError("");
    try {
      await loginWithEmail(`${who}@littlestars.demo`, password);
      navigate(who === "parent" ? "/parent-home" : "/", { replace: true });
    } catch (err) {
      setError(problem(err)); setBusy(false);
    }
  }

  return (
    <main style={{ minHeight: "100dvh", background: "var(--yd-white)", display: "flex", justifyContent: "center", padding: "max(32px, env(safe-area-inset-top, 0px)) 20px 32px", boxSizing: "border-box" }}>
      <form onSubmit={open} style={{ width: "100%", maxWidth: 420 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: "#6B645C" }}>{PLATFORM_NAME}</div>
        <h1 style={{ fontSize: 26, fontWeight: 800, margin: "4px 0 6px", color: "#0F0F0F" }}>Little Stars Preschool</h1>
        <p style={{ fontSize: 15, lineHeight: 1.5, color: "#5B554E", margin: "0 0 20px" }}>
          A sample school with made-up children and families. Look around as anyone below.
        </p>

        <fieldset style={{ border: 0, padding: 0, margin: 0, display: "grid", gap: 8 }}>
          <legend style={{ fontSize: 14, fontWeight: 700, padding: 0, marginBottom: 8 }}>Look around as</legend>
          {PEOPLE.map(([id, label, about]) => (
            <label key={id} style={{
              display: "flex", alignItems: "center", gap: 12, minHeight: 52, padding: "6px 14px", borderRadius: 12, cursor: "pointer",
              border: `1.5px solid ${who === id ? "#0F0F0F" : "var(--yd-border)"}`, background: who === id ? "rgba(244,196,0,0.14)" : "#fff",
            }}>
              <input type="radio" name="who" value={id} checked={who === id} onChange={() => setWho(id)} style={{ width: 18, height: 18, accentColor: "#0F0F0F" }} />
              <span>
                <span style={{ display: "block", fontSize: 15, fontWeight: 700 }}>{label}</span>
                <span style={{ display: "block", fontSize: 13, color: "#6B645C" }}>{about}</span>
              </span>
            </label>
          ))}
        </fieldset>

        <label style={{ display: "block", fontSize: 14, fontWeight: 700, margin: "20px 0 6px" }} htmlFor="demo-password">Password</label>
        <input id="demo-password" type="password" autoComplete="current-password" required value={password} onChange={e => setPassword(e.target.value)}
          aria-describedby={error ? "demo-error" : undefined}
          style={{ width: "100%", boxSizing: "border-box", height: 48, padding: "0 14px", fontSize: 16, fontFamily: "inherit", borderRadius: 12, border: "1.5px solid var(--yd-border)" }} />
        {error && <div id="demo-error" role="alert" style={{ marginTop: 8, fontSize: 14, color: "#B91C1C" }}>{error}</div>}
        {otherAccount && (
          <p style={{ fontSize: 13, color: "#92700A", margin: "12px 0 0" }}>
            You are signed in as {user?.name || user?.email}. Opening the sample school signs you out of that account.
          </p>
        )}
        <button type="submit" disabled={busy} style={{
          width: "100%", height: 50, marginTop: 16, borderRadius: 12, border: 0, cursor: busy ? "default" : "pointer",
          background: "var(--yd-yellow)", color: "#0F0F0F", fontSize: 16, fontWeight: 800, fontFamily: "inherit", opacity: busy ? 0.6 : 1,
        }}>
          {busy ? "Opening…" : "Open the sample school"}
        </button>
      </form>
    </main>
  );
}
