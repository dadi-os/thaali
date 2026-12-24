import { setOpenTab } from "../../../contexts/webTab";
import { failureProps } from "../../../shared/lib/ux/moduleState";
import { parentPath } from "../../../shared/lib/content/boxLink";
import { Button } from "../../../shared/ui/Button";
import type { NasWebTab } from "../../../types/nas";
import { useWebActions } from "../data/useWebActions";
import { DirectoryTab } from "./DirectoryTab";
import { surfaceOf, TEXT_MAX_BYTES } from "./dispatch";
import { Loading, Notice } from "./Notice";
import { OtherFile } from "./OtherFile";
import { TextFile } from "./TextFile";
import { targetOf, type FileTarget } from "./target";
import { useEntry } from "./useEntry";
import { useOpenBox } from "./useOpenBox";

export { BoxLinkHost } from "./BoxLinkHost";

/** Props of {@link FileTab}. */
export type FileTabProps = {
  tab: NasWebTab;
};

/**
 * The surface of a `file` tab: a file (read, edited, diffed or shown by its own viewer) or a folder (the explorer) of the box, found by the tab's path.
 * It states what it is waiting on or cannot do in its own words: loading, offline, failed, gone, no permission, too large, and, inside a file, changed under unsaved edits and refused saves.
 */
export function FileTab({ tab }: FileTabProps) {
  let target: FileTarget;
  try {
    target = targetOf(tab);
  } catch (error) {
    return <Notice tone="error" title="This tab names no file" detail={error instanceof Error ? error.message : String(error)} />;
  }
  return <Resolved key={tab.id} tab={tab} target={target} />;
}

function Resolved({ tab, target }: { tab: NasWebTab; target: FileTarget }) {
  const { query, state, gone, forbidden } = useEntry(target.path);
  const openBox = useOpenBox();
  const web = useWebActions();
  if (gone) {
    return (
      <Notice title={`${tab.title === "" ? "This" : tab.title} is gone`} detail="It was moved, renamed or deleted. Nothing is lost from the tab; it stays pointed here in case the file comes back." subject={target.path}>
        <Button tone="sage" size="md" pill onClick={() => void openBox(parentPath(target.path), true)}>
          Open its folder
        </Button>
        <Button tone="quiet" size="md" onClick={() => void web.deleteTab(tab).then(() => setOpenTab(null))}>
          Close this tab
        </Button>
      </Notice>
    );
  }
  if (forbidden) {
    return <Notice tone="error" title="dadi may not read this" detail="The box refused access to this path." subject={target.path} />;
  }
  switch (state.kind) {
    case "loading":
      return <Loading label="Opening" />;
    case "offline":
      return <Notice title="dadi is unreachable" detail="This opens when the computer is back on the network." subject={target.path} />;
    case "module-offline":
    case "error":
      return (
        <Notice tone="error" title={state.kind === "error" ? "This path didn’t open" : "Files aren’t available"} detail={failureProps(state.error).detail} subject={target.path}>
          <Button tone="sage" size="md" pill onClick={() => void query.refetch()}>
            Retry
          </Button>
        </Notice>
      );
    case "empty":
      return null;
    case "ready": {
      const entry = state.data;
      if (target.folder || entry.kind === "folder") {
        return <DirectoryTab path={target.path} />;
      }
      const surface = surfaceOf(entry.media_type, entry.name);
      if (surface.body === "text" && entry.size <= TEXT_MAX_BYTES) {
        return <TextFile tab={tab} entry={entry} surface={surface} />;
      }
      return <OtherFile tab={tab} entry={entry} surface={surface.body === "text" ? { body: "info", kind: "binary", editable: false } : surface} tooLarge={surface.body === "text"} />;
    }
  }
}
