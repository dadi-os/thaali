import { useEffect, useState } from "react";
import { browserEngine, type SavedPermission } from "../../../shared/desktop/browser";
import { Button } from "../../../shared/ui/Button";
import { failureWords } from "../data/useWebActions";
import { permissionWords } from "./bars";

/** What sites have been allowed or blocked in a workspace, each revocable: forgetting an answer makes the site ask again. */
export function PermissionsPanel({ workspace }: { workspace: string }) {
  const [rows, setRows] = useState<SavedPermission[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => browserEngine().permissions().then((all) => setRows(all.filter((row) => row.workspace === workspace)), (reason) => setError(failureWords(reason)));
  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace]);
  const forget = (row: SavedPermission) => browserEngine().setPermission(row.workspace, row.origin, row.permission, null).then(load, (reason) => setError(failureWords(reason)));
  return (
    <div className="dialog-panel floating" role="dialog" aria-label="Site permissions" style={{ width: 420 }}>
      <span style={{ fontSize: 17, fontWeight: 600 }}>Site permissions</span>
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
    </div>
  );
}
