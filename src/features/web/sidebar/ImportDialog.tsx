import { useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { nas } from "../../../shared/api";
import { Dialog } from "../../../shared/overlay/Dialog";
import { Button, ButtonGroup } from "../../../shared/ui/Button";
import { WEB_TREE_KEY } from "../data/keys";
import { failureWords } from "../data/useWebActions";
import { parseArc, summary, type ArcImport } from "../import/arc";

/**
 * Brings an Arc sidebar into Dadi. The person picks `StorableSidebar.json`; it is read in memory and never written. A dry run says what would be made, and nothing is made until
 * they confirm: one workspace per space with its pinned pages as pointer tabs (unopened, so no page loads), and the favorites row pinned and favorited in the first workspace.
 */
export function ImportDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const queryClient = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [parsed, setParsed] = useState<ArcImport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<string | null>(null);
  const close = () => {
    setParsed(null);
    setError(null);
    onClose();
  };
  const choose = async (file: File | undefined) => {
    if (file === undefined) {
      return;
    }
    try {
      setParsed(parseArc(JSON.parse(await file.text())));
      setError(null);
    } catch (reason) {
      setParsed(null);
      setError(failureWords(reason));
    }
  };
  const run = async () => {
    if (parsed === null) {
      return;
    }
    try {
      let first: string | null = null;
      for (const space of parsed.spaces) {
        setProgress(space.name);
        const { workspace } = await nas.web.createWorkspace({ name: space.name, where: "local" });
        first ??= workspace.id;
        for (const page of space.pinned) {
          await nas.web.createTab(workspace.id, { url: page.url, pinned: true, where: "local" });
        }
      }
      if (first !== null) {
        setProgress("Favorites");
        for (const page of parsed.favorites) {
          const tab = await nas.web.createTab(first, { url: page.url, pinned: true, where: "local" });
          await nas.web.patchTab(tab.id, { favorite: true, favorite_after: null });
        }
      }
      await queryClient.invalidateQueries({ queryKey: WEB_TREE_KEY });
      close();
    } catch (reason) {
      setError(`Stopped at ${progress ?? "the start"}: ${failureWords(reason)}`);
    } finally {
      setProgress(null);
    }
  };
  return (
    <Dialog scoped={false} open={open} onClose={close} title="Import from Arc" locked={progress !== null} width={420}>
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <input ref={input} type="file" accept=".json,application/json" hidden onChange={(event) => void choose(event.target.files?.[0])} />
        <span data-selectable style={{ fontSize: 13, lineHeight: "18px", color: "var(--ink-muted)" }}>
          {parsed === null ? "Choose Arc’s StorableSidebar.json. It is only read." : summary(parsed)}
        </span>
        {error === null ? null : (
          <span role="alert" data-selectable style={{ fontSize: 13, color: "var(--error)", lineHeight: "18px", overflowWrap: "anywhere" }}>
            {error}
          </span>
        )}
        <ButtonGroup justify="flex-end">
          <Button tone="quiet" size="xl" disabled={progress !== null} onClick={() => input.current?.click()}>
            {parsed === null ? "Choose file" : "Choose another"}
          </Button>
          <Button tone="fill" size="xl" disabled={parsed === null || progress !== null} onClick={() => void run()}>
            {progress === null ? "Import" : `Importing ${progress}`}
          </Button>
        </ButtonGroup>
      </div>
    </Dialog>
  );
}
