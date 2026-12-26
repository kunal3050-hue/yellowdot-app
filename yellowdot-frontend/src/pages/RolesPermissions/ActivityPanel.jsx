/**
 * ActivityPanel — the role's audit trail.
 *
 * Two things this keeps from the fix that preceded the redesign: a failed
 * fetch is never rendered as "no activity yet", and a reconstructed entry
 * says so rather than passing as a recorded one.
 */
import { useState, useEffect, useCallback } from "react";
import { KeyRound, Pencil, Trash2, Sparkles, FileText } from "lucide-react";
import roleService from "../../services/roleService";
import { Card, Badge, Button, EmptyState, Skeleton } from "../../components/ui";

const ACTION_META = {
  ROLE_CREATED:        { icon: Sparkles, label: "Role created" },
  ROLE_UPDATED:        { icon: Pencil,   label: "Role metadata updated" },
  PERMISSIONS_UPDATED: { icon: KeyRound, label: "Permissions changed" },
  ROLE_DELETED:        { icon: Trash2,   label: "Role deleted" },
};

/* A saved change can touch dozens of module ids at once (the editor sends a
   complete permissions object, so every module the stored document was
   missing reads as changed). Showing forty raw ids buries the entry, so the
   list is capped until asked for. */
const CHIP_CAP = 8;

function moduleLabel(id) {
  return String(id)
    .split("_")
    .map(w => (w ? w[0].toUpperCase() + w.slice(1) : w))
    .join(" ");
}

function ChangeChips({ changes }) {
  const [expanded, setExpanded] = useState(false);
  const shown = expanded ? changes : changes.slice(0, CHIP_CAP);
  const rest  = changes.length - shown.length;

  return (
    <div className="yd-rp-chips-row">
      {shown.map(c => <Badge key={c} variant="info">{moduleLabel(c)}</Badge>)}
      {rest > 0 && (
        <button type="button" className="yd-rp-chip-all" onClick={() => setExpanded(true)}>
          +{rest} more
        </button>
      )}
    </div>
  );
}

function formatWhen(iso) {
  if (!iso) return "—";
  const ts = new Date(iso);
  if (Number.isNaN(ts.getTime())) return "—";
  const today = ts.toDateString() === new Date().toDateString();
  return today
    ? `Today at ${ts.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}`
    : ts.toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" });
}

export default function ActivityPanel({ roleId }) {
  const [logs, setLogs]       = useState([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed]   = useState(false);

  const load = useCallback(() => {
    if (!roleId) return;
    setLoading(true);
    setFailed(false);
    roleService.getAuditLogs(roleId)
      .then(r => setLogs(r.logs || []))
      .catch(() => { setLogs([]); setFailed(true); })
      .finally(() => setLoading(false));
  }, [roleId]);

  useEffect(() => { load(); }, [load]);

  if (loading) {
    return (
      <Card padding="16px 18px">
        {[0, 1, 2].map(i => (
          <div key={i} style={{ padding: "10px 0" }}>
            <Skeleton height={13} width="42%" />
            <div style={{ marginTop: 6 }}><Skeleton height={11} width="28%" /></div>
          </div>
        ))}
      </Card>
    );
  }

  if (failed) {
    return (
      <EmptyState
        variant="error"
        title="Couldn’t load activity"
        description="The history for this role could not be fetched. That is not the same as the role having no history."
        action={<Button variant="outline" size="sm" onClick={load}>Try again</Button>}
      />
    );
  }

  if (!logs.length) {
    return (
      <EmptyState
        icon={<FileText size={32} />}
        title="No activity yet"
        description="Changes to this role will be recorded here."
      />
    );
  }

  return (
    <Card padding="8px 18px">
      {logs.map((log, i) => {
        const meta = ACTION_META[log.action] || { icon: FileText, label: log.action };
        const Icon = meta.icon;
        return (
          <article key={`${log.timestamp}-${i}`} className="yd-rp-event">
            <Icon size={15} style={{ marginTop: 3, color: "var(--yd-text-muted)", flexShrink: 0 }} aria-hidden="true" />
            <div style={{ minWidth: 0, flex: 1 }}>
              <p className="yd-rp-event-title">
                {meta.label}
                {log.backfilled && (
                  <Badge variant="neutral" title={log.note || "Reconstructed from the role document, not recorded when the change was made."}>
                    Reconstructed
                  </Badge>
                )}
              </p>
              <p className="yd-rp-event-meta">
                {log.actorName || log.actorId || "System"} · {formatWhen(log.timestamp)}
              </p>
              {log.changes?.length > 0 && <ChangeChips changes={log.changes} />}
            </div>
          </article>
        );
      })}
    </Card>
  );
}
