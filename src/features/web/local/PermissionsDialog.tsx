import { useEffect, useState } from "react";
import { browserEngine, type SavedPermission } from "../../../shared/desktop/browser";
import { Dialog } from "../../../shared/overlay/Dialog";
import { Button } from "../../../shared/ui/Button";
import { failureWords } from "../data/useWebActions";
import { permissionWords } from "./bars";

/** What sites have been allowed or blocked in a workspace, each revocable: forgetting an answer makes the site ask again. */
export function PermissionsDialog({ open, workspace, onClose }: { open: boolean; workspace: string; onClose: () => void }) {
  const [rows, setRows] = useState<SavedPermission[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => browserEngine().permissions().then((all) => setRows(all.filter((row) => row.workspace === workspace)), (reason) => setError(failureWords(reason)));
  useEffect(() => {
    if (open) {
      setRows(null);
      setError(null);
      void load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, workspace]);
  const forget = (row: SavedPermission) => browserEngine().setPermission(row.workspace, row.origin, row.permission, null).then(load, (reason) => setError(failureWords(reason)));
  return (
    <Dialog scoped={false} open={open} onClose={onClose} title="Site permissions" width={420}>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {error === null ? null : (
          <span role="alert" data-selectable style={{ fontSize: 13, color: "var(--error)" }}>
            {error}
          </span>
        )}
        {rows === null || rows.length > 0 ? null : <span style={{ fontSize: 13, color: "var(--ink-muted)" }}>No site has been allowed or blocked here.</span>}
        {(rows ?? []).map((row) => (
          <div key={`${row.origin}|${row.permission}`} style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 13 }}>
            <span style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere" }} data-selectable>
              {row.origin.replace(/^https?:\/\//, "")}: {row.allowed ? "may" : "may not"} {permissionWords(row.permission)}
            </span>
            <Button tone="quiet" size="md" onClick={() => void forget(row)}>
              Forget
            </Button>
          </div>
        ))}
      </div>
    </Dialog>
  );
}
