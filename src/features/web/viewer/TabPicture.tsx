import { useRef, useState } from "react";
import { isMeshOnline, nas } from "../../../shared/api";
import { webErrorType } from "../../../shared/api/nas/web";
import { useConnection } from "../../../shared/hooks/useConnection";
import type { BrowserActivity } from "../../agents/takeover/activity";
import { failureWords } from "../data/useWebActions";
import { useWebTree } from "../data/useWebTree";
import { InputNotice, StatusLayer } from "./notices";
import { viewerStatus } from "./status";
import { useViewerSession } from "./useViewerSession";
import { Viewport } from "./Viewport";

/** What {@link TabPicture} is given. */
export type TabPictureProps = {
  /** The tab to show, such as a helper task's front tab. */
  tabId: string;
  /** Pointer, wheel and keys reach the page: Ankur has taken the helper's tab over. False only watches. */
  driving: boolean;
  /** What Ankur does on the page while it is driven, counted for the helper's hand-back summary. */
  onActivity?: (activity: BrowserActivity) => void;
};

const NO_ACTIONS = () => [] as const;
const IGNORE = () => undefined;

/**
 * One browser tab's live picture and nothing around it: the viewer's session, status and input over the tab a helper task holds, filling its parent. A
 * tab a helper is working in keeps its own size and the picture is scaled to fit; watching never pauses the helper, and input is sent only while `driving`.
 * A tab that is not in the tree (closed, or the tree still loading) says so calmly instead of drawing.
 */
export function TabPicture({ tabId, driving, onActivity = IGNORE }: TabPictureProps) {
  const { query } = useWebTree();
  const { state: connection } = useConnection();
  const tab = query.data?.tabs.find((candidate) => candidate.id === tabId) ?? null;
  const { session, state } = useViewerSession(tabId, tab?.state === "live");
  const [wakeRefused, setWakeRefused] = useState<{ code: string; message: string } | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const [openedAt] = useState(() => Date.now());
  if (tab === null) {
    return (
      <div className="absolute inset-0 flex items-center justify-center bg-bone px-4 text-center text-[12px] text-ink-faint">
        {query.isPending ? "Loading the page" : "This tab has closed."}
      </div>
    );
  }
  const meshOnline = isMeshOnline(connection);
  const status = viewerStatus({ tab, session: state, meshOnline, wakeRefused });
  const poster = !meshOnline ? null : tab.state === "live" ? nas.web.liveSnapshotUrl(tab.id, openedAt) : tab.snapshot_version > 0 ? nas.web.snapshotUrl(tab.id, tab.snapshot_version) : null;
  const wake = async () => {
    try {
      setWakeRefused(null);
      await nas.web.wake(tab.id);
    } catch (error) {
      setWakeRefused({ code: webErrorType(error) ?? "error", message: failureWords(error) });
    }
  };
  return (
    <div className="absolute inset-0 flex min-h-0 flex-col">
      <Viewport tab={tab} session={session} status={status} driving={driving} boxRef={boxRef} poster={poster} pageActions={NO_ACTIONS} onWake={() => void wake()} onActivity={onActivity}>
        <StatusLayer status={status} onWake={() => void wake()} onRetry={() => session?.retry()} />
        <InputNotice reason={null} inputDown={state?.inputDown === true} />
      </Viewport>
    </div>
  );
}
