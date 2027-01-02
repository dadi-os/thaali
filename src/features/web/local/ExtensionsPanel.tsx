import { useEffect, useState } from "react";
import { browserEngine, type BrowserExtension } from "../../../shared/desktop/browser";
import { Button } from "../../../shared/ui/Button";
import { failureWords } from "../data/useWebActions";

/** The extensions installed in a workspace (a site can add one from the Chrome Web Store), each removable. */
export function ExtensionsPanel({ workspace }: { workspace: string }) {
  const [rows, setRows] = useState<BrowserExtension[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const failed = (reason: unknown) => setError(failureWords(reason));
  useEffect(() => {
    void browserEngine().extensions(workspace).then(setRows, failed);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspace]);
  const remove = (row: BrowserExtension) => {
    setRemoving(row.id);
    setError(null);
    void browserEngine()
      .removeExtension(workspace, row.id)
      .then(setRows, failed)
      .finally(() => setRemoving(null));
  };
  return (
    <div className="dialog-panel floating" role="dialog" aria-label="Extensions" style={{ width: 420 }}>
      <span style={{ fontSize: 17, fontWeight: 600 }}>Extensions</span>
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {error === null ? null : (
          <span role="alert" data-selectable style={{ fontSize: 13, color: "var(--error)" }}>
            {error}
          </span>
        )}
        {rows === null || rows.length > 0 ? null : <span style={{ fontSize: 13, color: "var(--ink-muted)" }}>No extension is installed here.</span>}
        {(rows ?? []).map((row) => (
          <div key={row.id} style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 13 }}>
            {row.icon === "" ? null : <img src={row.icon} alt="" width={20} height={20} style={{ flex: "none", borderRadius: 4 }} />}
            <span title={row.description} style={{ flex: 1, minWidth: 0, overflowWrap: "anywhere", color: row.enabled ? undefined : "var(--ink-muted)" }} data-selectable>
              {row.name}
              {row.enabled ? "" : " (off)"}
            </span>
            {row.removable ? (
              <Button tone="quiet" size="md" disabled={removing !== null} onClick={() => remove(row)}>
                Remove
              </Button>
            ) : null}
          </div>
        ))}
      </div>
    </div>
  );
}
