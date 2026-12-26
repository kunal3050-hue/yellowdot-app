/**
 * ReelMaker.jsx — Reel Maker (owners/admins)
 * ─────────────────────────────────────────────────────────────────────
 * Two tabs:
 *   Make a reel — pick photos and videos, write a title and a short
 *                 description, choose a look and music. The browser renders a
 *                 9:16 video, saves it to the library and offers a download.
 *   Library     — the school's finished reels: watch, download, rename, delete.
 *
 * Nothing here reaches parents. Works on a computer and on a phone; a
 * computer makes 1080×1920 reels, a phone 720×1280.
 */
import { useCallback, useEffect, useState } from "react";
import { Clapperboard, Film } from "lucide-react";
import { PageShell, PageHeader, Tabs, useToast } from "../../components/ui";
import reelService from "../../services/reelService";
import { reportError } from "../../services/reportCenterService";
import MakeReel from "./MakeReel";
import ReelLibrary from "./ReelLibrary";

const DEFAULT_LIMITS = { maxItems: 30, maxDurationSec: 90, titleMax: 80, descriptionMax: 300 };

export default function ReelMaker() {
  const { show } = useToast();
  const [tab, setTab] = useState("make");
  const [data, setData] = useState({ reels: [], can: { create: false, edit: false, delete: false }, limits: DEFAULT_LIMITS, schoolName: "" });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const d = await reelService.list();
      setData({ ...d, limits: { ...DEFAULT_LIMITS, ...(d.limits || {}) } });
      setError("");
      return d;
    } catch (e) {
      setError(await reportError(e, "Could not load your reels."));
      return null;
    } finally {
      setLoading(false);
    }
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads data; state is set after the request
  useEffect(() => { load(); }, [load]);

  // A viewer who cannot make reels lands on the library.
  const activeTab = !loading && !data.can.create ? "library" : tab;

  const tabs = [
    ...(data.can.create ? [{ id: "make", label: "Make a reel", icon: <Clapperboard size={16} aria-hidden /> }] : []),
    { id: "library", label: "Library", icon: <Film size={16} aria-hidden />, count: data.reels.length },
  ];

  return (
    <PageShell
      header={
        <PageHeader
          title="Reel Maker"
          subtitle="Turn your photos and videos into a reel for Instagram, WhatsApp Status or your website."
        />
      }
    >
      <Tabs tabs={tabs} activeTab={activeTab} onChange={setTab} />
      <div style={{ marginTop: 20 }}>
        {error && (
          <p role="alert" style={{ color: "var(--yd-danger)", margin: "0 0 16px" }}>{error}</p>
        )}
        {activeTab === "make" && data.can.create && (
          <MakeReel
            limits={data.limits}
            schoolName={data.schoolName}
            onSaved={async () => { await load(); show("Saved to your library.", "success"); }}
            onOpenLibrary={() => setTab("library")}
          />
        )}
        {activeTab === "library" && (
          <ReelLibrary
            reels={data.reels}
            can={data.can}
            loading={loading}
            limits={data.limits}
            onChanged={load}
            onMake={data.can.create ? () => setTab("make") : null}
          />
        )}
      </div>
    </PageShell>
  );
}
