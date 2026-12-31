import { IconButton } from "../../../shared/ui/Button";
import { Icon } from "../../../shared/ui/Icon";
import type { NasWebDownload, NasWebTab } from "../../../types/nas";
import { useEffect } from "react";
import { identityOf } from "./identity";
import { StageDisplay, StageLeft, StageRight, useStage } from "./stage";

/** What a page's header needs from its viewer. */
export type WebHeadProps = {
  tab: NasWebTab;
  downloads: NasWebDownload[];
  /** Why navigation is off (a helper is working in the tab, it is frozen), or null while it works. */
  blocked: string | null;
  /** How far the picture is zoomed, as a multiple of the fitted size. */
  zoom: number;
  onNavigate: (action: "back" | "forward" | "reload" | "stop") => void;
  onFit: () => void;
  /** Opens the Chaavi fill list; absent where a page cannot be filled (a page on the box, one not open yet). */
  onFill?: () => void;
  onDownloads: (anchor: DOMRect) => void;
  onMenu: (anchor: DOMRect) => void;
  /** Leaves the page region for the app behind it; the tab stays open in the sidebar. In full screen it leaves full screen instead. */
  onLeave: () => void;
  /** The header is the one over a full-screen tab: its last button reads Exit full screen. */
  fullscreen?: boolean;
};

/** The download glyph with the share of the one in flight. */
function DownloadButton({ downloads, onOpen }: { downloads: NasWebDownload[]; onOpen: (anchor: DOMRect) => void }) {
  const live = downloads.find((download) => download.state === "started" || download.state === "progress");
  const failed = downloads.some((download) => download.state === "failed");
  return (
    <button type="button" aria-label={live === undefined ? "Downloads" : `Downloading ${live.name}`} title="Downloads" className="icon-btn ui-trans ui-hover-fill relative" style={{ width: 32, height: 32 }} onClick={(event) => onOpen(event.currentTarget.getBoundingClientRect())}>
      <Icon name="download" size={16} style={{ color: failed ? "var(--error)" : undefined }} />
      {live === undefined ? null : (
        <span className="absolute right-1 bottom-1 left-1 h-[2px] overflow-hidden rounded-full bg-rule" aria-hidden>
          <span className="block h-full rounded-full bg-sage-deep ui-trans" style={{ width: `${Math.round((live.progress ?? 0.15) * 100)}%` }} />
        </span>
      )}
    </button>
  );
}

/**
 * A page's part of the tab header (`stage.tsx`): back, forward and reload (stop while loading) at the left; in the bar, at rest, the host the page is served from and the rest of its address, with a
 * warning when the connection is not encrypted; at the right the zoom (only while zoomed), the Chaavi key, downloads (once there are some), the page menu and, last, the X that returns to Dadi (over a
 * full-screen tab, the way out of full screen). A thin line under the header runs while the page loads.
 */
export function WebHead({ tab, downloads, blocked, zoom, onNavigate, onFit, onFill, onDownloads, onMenu, onLeave, fullscreen = false }: WebHeadProps) {
  const identity = identityOf(tab.url);
  const stage = useStage();
  // A blank page opens with its address ready to type.
  useEffect(() => {
    if ((tab.url === "" || tab.url === "about:blank") && blocked === null) {
      stage.focusBar();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab.id]);
  return (
    <>
      <StageLeft>
        <IconButton icon="back" label="Back" shortcut="mod+[" disabled={blocked !== null || !tab.can_back} title={blocked ?? "Back"} onClick={() => onNavigate("back")} />
        <IconButton icon="chevron" label="Forward" shortcut="mod+]" disabled={blocked !== null || !tab.can_forward} title={blocked ?? "Forward"} onClick={() => onNavigate("forward")} />
        <IconButton icon={tab.loading ? "close" : "retry"} label={tab.loading ? "Stop loading" : "Reload"} shortcut={tab.loading ? undefined : "mod+r"} disabled={blocked !== null} title={blocked ?? (tab.loading ? "Stop loading" : "Reload")} onClick={() => onNavigate(tab.loading ? "stop" : "reload")} />
      </StageLeft>
      <StageDisplay>
        <span className="flex min-w-0 flex-1 items-baseline" title={identity.words} aria-label={`Address ${tab.url}`}>
          {identity.kind === "none" ? (
            <span className="cmd-disp__rest">{tab.url === "" || identity.host === "" ? "Search, or enter an address" : identity.host}</span>
          ) : (
            <>
              <span className="cmd-disp__strong">{identity.host}</span>
              <span className="cmd-disp__rest">{identity.rest}</span>
            </>
          )}
          {identity.kind === "insecure" ? <span className="cmd-disp__note">Not secure</span> : null}
        </span>
      </StageDisplay>
      <StageRight>
        {zoom === 1 ? null : (
          <button type="button" aria-label={`Zoom ${Math.round(zoom * 100)} percent: fit to width`} title="Fit to width" onClick={onFit} className="ui-trans ui-hover-fill h-8 flex-none rounded-[8px] px-2 font-numeric text-[12.5px] text-ink-muted outline-none">
            {`${Math.round(zoom * 100)}%`}
          </button>
        )}
        {onFill === undefined ? null : <IconButton icon="key" label="Fill from Chaavi" shortcut={"mod+\\"} onClick={onFill} />}
        {downloads.length === 0 ? null : <DownloadButton downloads={downloads} onOpen={onDownloads} />}
        <IconButton icon="dots" label="Page menu" iconSize={20} className="more-btn" onClick={(event) => onMenu(event.currentTarget.getBoundingClientRect())} />
        {fullscreen ? <IconButton icon="restore" label="Exit full screen" shortcut="mod+shift+f" iconSize={16} className="ml-1" onClick={onLeave} /> : <IconButton icon="close" label="Back to Dadi" iconSize={16} className="ml-1" onClick={onLeave} />}
      </StageRight>
    </>
  );
}
