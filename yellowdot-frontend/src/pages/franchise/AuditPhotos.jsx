/**
 * AuditPhotos.jsx — photos on an audit point or a fix
 * They are private, so each is fetched with the sign-in and shown from memory.
 * `load(photoId)` returns a Blob; `onAdd(blob)` and `onRemove(photoId)` are
 * left out where photos are only looked at.
 */
import { useEffect, useRef, useState } from "react";
import { Camera, X } from "lucide-react";
import { Button, Modal, useToast } from "../../components/ui";
import { reportError } from "../../services/reportCenterService";

const MAX = 5, MAX_SIDE = 1920;

/** Phone photos are far larger than a screen: shrink before sending. */
async function shrink(file) {
  try {
    const img = await createImageBitmap(file);
    const k = Math.min(1, MAX_SIDE / Math.max(img.width, img.height));
    const c = document.createElement("canvas");
    c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
    img.close();
    return (await new Promise(r => c.toBlob(r, "image/jpeg", 0.85))) || file;
  } catch { return file; }   // the server says if it is not a photo it can take
}

function Photo({ id, load, label, onOpen }) {
  const [url, setUrl] = useState("");
  const [failed, setFailed] = useState(false);
  const loader = useRef(load);
  useEffect(() => {
    let href = "", gone = false;
    loader.current(id).then(b => { if (gone) return; href = URL.createObjectURL(b); setUrl(href); }).catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; if (href) URL.revokeObjectURL(href); };
  }, [id]);
  return (
    <button type="button" onClick={() => url && onOpen(url)} aria-label={`Open ${label}`} style={{
      width: 72, height: 72, padding: 0, borderRadius: 10, overflow: "hidden", cursor: url ? "zoom-in" : "default",
      border: "1px solid var(--yd-border)", background: "var(--yd-bg-sunken)", fontSize: 11, color: "var(--yd-text-muted)",
    }}>
      {url ? <img src={url} alt={label} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} /> : failed ? "Not loaded" : "…"}
    </button>
  );
}

export default function AuditPhotos({ ids, load, onAdd, onRemove, addLabel = "Add photo", label = "photo" }) {
  const [open, setOpen] = useState("");
  const [busy, setBusy] = useState(false);
  const input = useRef(null);
  const { show } = useToast();

  async function add(files) {
    const room = MAX - ids.length;
    if (files.length > room) show(`At most ${MAX} photos here, so only the first ${room} ${room === 1 ? "is" : "are"} added.`, "info");
    setBusy(true);
    try { for (const f of files.slice(0, room)) await onAdd(await shrink(f)); }
    catch (e) { show(await reportError(e, "Could not add the photo."), "error"); }
    finally { setBusy(false); }
  }
  async function remove(id) {
    if (!window.confirm("Remove this photo?")) return;
    try { await onRemove(id); } catch (e) { show(await reportError(e, "Could not remove the photo."), "error"); }
  }

  if (!ids.length && !onAdd) return null;
  return (
    <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
      {ids.map((id, i) => (
        <span key={id} style={{ position: "relative", display: "inline-flex" }}>
          <Photo id={id} load={load} label={`${label} ${i + 1}`} onOpen={setOpen} />
          {onRemove && (
            <button type="button" onClick={() => remove(id)} aria-label={`Remove ${label} ${i + 1}`} style={{
              position: "absolute", top: -6, right: -6, width: 24, height: 24, borderRadius: 99, display: "grid", placeItems: "center", padding: 0,
              border: "1px solid var(--yd-border)", background: "var(--yd-surface)", color: "var(--yd-charcoal)", cursor: "pointer",
            }}><X size={13} /></button>
          )}
        </span>
      ))}
      {onAdd && ids.length < MAX && (
        <>
          <input ref={input} type="file" accept="image/*" multiple hidden onChange={e => { const f = [...e.target.files]; e.target.value = ""; if (f.length) add(f); }} />
          <Button size="sm" variant="outline" leftIcon={<Camera size={14} />} loading={busy} onClick={() => input.current.click()}>{addLabel}</Button>
        </>
      )}
      <Modal isOpen={!!open} onClose={() => setOpen("")} size="xl" title="Photo">
        {open && <img src={open} alt={label} style={{ display: "block", maxWidth: "100%", maxHeight: "72vh", margin: "0 auto" }} />}
      </Modal>
    </div>
  );
}
