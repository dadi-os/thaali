import { useRef, useState } from "react";
import { isMeshOnline, nas } from "../../../shared/api";
import { useConnection } from "../../../shared/hooks/useConnection";
import { useSize } from "../../../shared/hooks/useSize";
import { useWebTree } from "../data/useWebTree";
import { FITTED, PAGE_SIZE, type Size } from "./fit";
import { StatusLayer } from "./notices";
import { viewerStatus } from "./status";
import { useViewerSession } from "./useViewerSession";
import { Viewport } from "./Viewport";

/** What {@link TabPicture} is given. */
export type TabPictureProps = {
  /** The tab to show: an agent's tab a helper works in. */
  tabId: string;
};

const NO_ACTIONS = () => [] as const;
const IGNORE = () => undefined;

/**
 * One browser tab's live picture and nothing around it, to watch: the viewer's session and status over an agent's tab, fitted to its parent with black bars. It takes no input (opening the tab, in the page
 * region, is how it is used) and never sends any. A tab that is not in the tree (closed, expired, or the tree still loading) says so calmly instead of drawing.
 */
export function TabPicture({ tabId }: TabPictureProps) {
  const { query } = useWebTree();
  const { state: connection } = useConnection();
  const tab = query.data?.tabs.find((candidate) => candidate.id === tabId) ?? null;
  const { session, state } = useViewerSession(tabId, tab?.state === "live");
  const [boxRef, region] = useSize<HTMLDivElement>();
  const [page, setPage] = useState<Size>(PAGE_SIZE);
  const [openedAt] = useState(() => Date.now());
  const held = useRef(FITTED);
  if (tab === null) {
    return (
      <div className="absolute inset-0 flex items-center justify-center bg-bone px-4 text-center text-[12px] text-ink-faint">
        {query.isPending ? "Loading the page" : "This tab has closed."}
      </div>
    );
  }
  const meshOnline = isMeshOnline(connection);
  const status = viewerStatus({ tab, session: state, meshOnline, wakeRefused: null });
  const poster = !meshOnline ? null : tab.state === "live" ? nas.web.liveSnapshotUrl(tab.id, openedAt) : tab.snapshot_version > 0 ? nas.web.snapshotUrl(tab.id, tab.snapshot_version) : null;
  return (
    <div className="absolute inset-0 flex min-h-0 flex-col">
      <Viewport tab={tab} session={session} status={status} input={false} boxRef={boxRef} region={region} page={page} view={held.current} onView={IGNORE} onPage={setPage} poster={poster} pageActions={NO_ACTIONS} onWake={IGNORE}>
        <StatusLayer status={status} onWake={IGNORE} onRetry={() => session?.retry()} />
      </Viewport>
    </div>
  );
}
