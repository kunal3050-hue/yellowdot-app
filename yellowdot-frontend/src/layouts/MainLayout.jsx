import { Suspense, useEffect, useMemo, useRef, useState } from "react";
import { useLocation } from "react-router-dom";
import { getAuth, signOut } from "firebase/auth";
import Sidebar from "../components/common/Sidebar";
import Topbar from "../components/Topbar";
import { ToastProvider } from "../components/ui";
import SplashScreen from "../components/SplashScreen";
import { useAuth } from "../contexts/AuthContext";
import { useIsMobile } from "../hooks/useIsMobile";
import MobileBar from "../staffMobile/components/MobileBar";
import StaffDock from "../staffMobile/components/StaffDock";
import { MobileFrameContext, isFocusedPath, titleForPath, titleIdForPath } from "../staffMobile/mobileFrame";

function ImpersonationBanner() {
  const tenantId = sessionStorage.getItem("yd_impersonating_tenant");
  if (!tenantId) return null;

  async function handleExit() {
    sessionStorage.removeItem("yd_impersonating_tenant");
    await signOut(getAuth());
    window.close();
  }

  return (
    <div style={{
      background: "#FEF9C3", borderBottom: "2px solid #F5C518",
      padding: "8px 20px", display: "flex", alignItems: "center",
      justifyContent: "space-between", fontSize: 13, color: "#A16207",
      fontWeight: 600, flexShrink: 0,
    }}>
      <span>⚠ Impersonation Session — viewing as tenant admin of <strong>{tenantId}</strong>. All actions are audit-logged.</span>
      <button
        onClick={handleExit}
        style={{ background: "#F5C518", border: "none", borderRadius: 6, padding: "4px 12px", fontWeight: 700, cursor: "pointer", color: "#1C1917", fontSize: 12 }}
      >
        Exit Session
      </button>
    </div>
  );
}

/** The dock tab a page belongs to. */
function tabForPath(pathname) {
  if (/^\/(profile|settings\/security)$/.test(pathname)) return "profile";
  return pathname === "/chat" ? "chat" : "care";
}

/**
 * On a phone the sidebar and web topbar give way to a slim title bar and the
 * staff app's Home / Care / Parents Chat dock. Both forms keep the page in the same
 * place in the tree, so turning a phone sideways does not lose a half-filled form.
 */
function MainLayout({ children }) {
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const { pathname } = useLocation();
  const { role } = useAuth();
  const isPhoneApp = useIsMobile() && role !== "parent";   // the dock is staff-only
  const showDock = isPhoneApp && !isFocusedPath(pathname);

  const [actionsSlot, setActionsSlot] = useState(null);
  const title = titleForPath(pathname);
  const frame = useMemo(
    () => (isPhoneApp ? { title, actionsSlot } : null),
    [isPhoneApp, title, actionsSlot]
  );

  // Each screen opens at its top; the scroll area outlives the route change.
  const scrollRef = useRef(null);
  useEffect(() => {
    if (isPhoneApp && scrollRef.current) scrollRef.current.scrollTop = 0;
  }, [pathname, isPhoneApp]);

  return (
    <ToastProvider>
      <MobileFrameContext.Provider value={frame}>
        <div className={`yd-page${isPhoneApp ? " yd-app-frame" : ""}${showDock ? " yd-app-frame--dock" : ""}`}>
          {/* Sidebar — mobile overlay handled inside via `mobileSidebarOpen` */}
          {!isPhoneApp && (
            <Sidebar
              mobileOpen={mobileSidebarOpen}
              onMobileClose={() => setMobileSidebarOpen(false)}
            />
          )}

          {/* Content column: topbar + scrollable content */}
          <div className="yd-content">
            <ImpersonationBanner />
            {isPhoneApp
              ? <MobileBar title={title} titleId={titleIdForPath(pathname)} slotRef={setActionsSlot} showProfile={tabForPath(pathname) === "chat"} />
              : <Topbar onMenuToggle={() => setMobileSidebarOpen(o => !o)} />}

            <div className="yd-scroll-area" ref={scrollRef}>
              {/* A module's code loads inside the frame, so the bars stay put. */}
              <Suspense fallback={isPhoneApp ? <div className="yd-app-loading" role="status" aria-label="Loading" /> : <SplashScreen />}>
                {children}
              </Suspense>
            </div>
          </div>

          {showDock && <StaffDock activeTab={tabForPath(pathname)} />}
        </div>
      </MobileFrameContext.Provider>
    </ToastProvider>
  );
}

export default MainLayout;
