import { useEffect, useState } from "react";
import { copyAddress, copyTabAddress, copyTabLink } from "../actions";
import { neighbourAfterClose } from "../paging";
import { pinUpdateCase } from "../pin";
import { AnimatePresence } from "motion/react";
import { setOpenTab } from "../../../contexts/webTab";
import { requestOpenFile } from "../../../contexts/files";
import { pushToast } from "../../../contexts/toasts";
import { isMeshOnline, nas } from "../../../shared/api";
import { webErrorType } from "../../../shared/api/nas/web";
import { useConnection } from "../../../shared/hooks/useConnection";
import { useSize } from "../../../shared/hooks/useSize";
import { setMenuLabel, useMenuAction } from "../../../shared/desktop/menu";
import { AnchoredMenu } from "../../../shared/overlay/AnchoredMenu";
import type { NasWebDownload, NasWebTab, NasWebTree } from "../../../types/nas";
import { failureWords, useWebActions } from "../data/useWebActions";
import { folderIdOf, isSystemOwned, siblingsOf, visualTabs } from "../tree";
import { Toolbar } from "./chrome";
import { FITTED, PAGE_SIZE, ZOOM_MAX, ZOOM_MIN, clampView, stepZoom, zoomTo, type Size, type View } from "./fit";
import { useInterrupt } from "./interrupt";
import { InputNotice, StatusLayer } from "./notices";
import { PromptSurface } from "./prompts";
import { viewerStatus } from "./status";
import { useDownloads, usePrompts } from "./useTabData";
import { useViewerSession } from "./useViewerSession";
import { menuActions, pageActions, type ViewerActionDeps } from "./viewerActions";
import { Viewport } from "./Viewport";

/**
 * One tab, whoever's it is, as the page region beside the sidebar: a toolbar with the address bar on one line, and the page's picture (fitted, with black bars, zoomable) with the prompt it is waiting on. Both
 * the conversation rail and the sidebar stay usable around it. An agent's tab looks and works the same, with what only its owner may do (pin, close, move) left out; where a helper is working in it, hovering the page is how
 * it is interrupted (`interrupt.ts`), and where none is it is simply interactive. Every piece of browser chrome here is Thaali's; the page supplies pixels only. The reserved chords (`mod+l`, `mod+r`, `mod+w`, `mod+t`,
 * `mod+[`, `mod+]`, `mod+1` to `9`, `mod+=`, `mod+-`, `mod+0`) stay the app's while the page is driven, and are bound here so they exist only while the viewer does.
 */
export function Viewer({ tab, tree }: { tab: NasWebTab; tree: NasWebTree }) {
  const actions = useWebActions();
  const { state: connection } = useConnection();
  const interrupt = useInterrupt(tab);
  const prompts = usePrompts(tab.id);
  const downloads = useDownloads(tab.id);
  const owned = isSystemOwned(tree, tab.workspace_id);
  const live = tab.state === "live";
  const { session, state } = useViewerSession(tab.id, live);
  const [wakeRefused, setWakeRefused] = useState<{ code: string; message: string } | null>(null);
  useEffect(() => setWakeRefused(null), [tab.id, tab.state]);
  const status = viewerStatus({ tab, session: state, meshOnline: isMeshOnline(connection), wakeRefused });
  const [boxRef, region] = useSize<HTMLDivElement>();
  const [page, setPage] = useState<Size>(PAGE_SIZE);
  const [view, setView] = useState<View>(FITTED);
  useEffect(() => {
    setView(FITTED);
    setPage(PAGE_SIZE);
  }, [tab.id]);
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const [list, setList] = useState<DOMRect | null>(null);
  const [editRequest, setEditRequest] = useState(0);
  const prompt = prompts[0];

  const working = tab.driving !== undefined;
  const blocked = working ? "A helper is working in this tab" : prompt !== undefined ? "Answer the page’s question first" : tab.state !== "live" ? "Wake the tab first" : null;
  const siblings = owned ? [] : visualTabs(tree, tab.workspace_id);
  const [openedAt] = useState(() => Date.now());
  const poster = !isMeshOnline(connection) ? null : tab.state === "live" ? nas.web.liveSnapshotUrl(tab.id, openedAt) : tab.snapshot_version > 0 ? nas.web.snapshotUrl(tab.id, tab.snapshot_version) : null;

  const wake = async () => {
    try {
      await nas.web.wake(tab.id);
    } catch (error) {
      setWakeRefused({ code: webErrorType(error) ?? "error", message: failureWords(error) });
    }
  };
  const navigate = async (navigation: Parameters<typeof nas.web.navigate>[1]) => {
    try {
      await nas.web.navigate(tab.id, navigation);
    } catch (error) {
      pushToast({ key: "web-navigate", tone: "error", title: "Couldn’t do that", body: failureWords(error) });
    }
  };
  const step = (action: "back" | "forward" | "reload" | "stop") => void navigate({ action });
  const closeTab = async () => {
    const next = neighbourAfterClose(siblings, tab.id);
    const closed = await actions.closeTab(tab.id).catch((error) => {
      pushToast({ key: "web-close", tone: "error", title: "Couldn’t close the tab", body: failureWords(error) });
      return false;
    });
    if (closed) {
      setOpenTab(next);
    }
  };

  const center = { x: region.width / 2, y: region.height / 2 };
  const zoomBy = (direction: 1 | -1) => setView((held) => zoomTo(region, page, held, stepZoom(held.zoom, direction), center));
  const fit = () => setView(FITTED);
  const deps: ViewerActionDeps = {
    blocked,
    navigate: step,
    copyAddress: () => void copyAddress(tab.url),
    updatePinned: pinUpdateCase(tab) === "update" || pinUpdateCase(tab) === "edit" ? () => void actions.updatePinned(tab) : undefined,
    zoomIn: view.zoom >= ZOOM_MAX ? undefined : () => zoomBy(1),
    zoomOut: view.zoom <= ZOOM_MIN ? undefined : () => zoomBy(-1),
    fit: view.zoom === 1 ? undefined : fit,
    ...(owned ? {} : { pin: (pinned: boolean) => void actions.placeTab(tab.id, pinned ? "pinned" : "temporary", siblingsOf(tree, tab)[pinned ? "pinned" : "temporary"].length), close: () => void closeTab() }),
  };

  useMenuAction("tab.openLocation", () => setEditRequest((n) => n + 1));
  useMenuAction("tab.reload", () => step("reload"), blocked === null);
  useMenuAction("tab.close", () => void closeTab(), !owned);
  useMenuAction("tab.back", () => step("back"), blocked === null && tab.can_back);
  useMenuAction("tab.forward", () => step("forward"), blocked === null && tab.can_forward);
  useMenuAction("tab.zoomIn", () => zoomBy(1));
  useMenuAction("tab.zoomOut", () => zoomBy(-1));
  useMenuAction("tab.zoomActual", fit);
  useMenuAction("tab.pin", () => deps.pin?.(!tab.pinned), !owned && !(tab.pinned && folderIdOf(tab) !== null));
  useEffect(() => {
    setMenuLabel("tab.pin", tab.pinned ? "Unpin Tab" : null);
    return () => setMenuLabel("tab.pin", null);
  }, [tab.pinned]);
  useMenuAction("tab.updatePinned", () => void actions.updatePinned(tab), !owned && (pinUpdateCase(tab) === "update" || pinUpdateCase(tab) === "edit"));
  useMenuAction("tab.copyLink", () => void copyTabAddress(tab.url), tab.url !== "");
  useMenuAction("tab.copyTabLink", () => void copyTabLink(tab.id));

  useEffect(() => setView((held) => clampView(region, page, held)), [region, page]);

  const finished = (download: NasWebDownload) => download.state === "done" && download.path !== undefined;
  const downloadActions = downloads.map((download) => ({
    id: download.id,
    label: download.name,
    icon: "download" as const,
    detail: download.state === "failed" ? "The download failed" : download.state === "done" ? "Open in the box" : `${Math.round((download.progress ?? 0) * 100)}%`,
    disabledReason: finished(download) ? undefined : download.state === "failed" ? "The download failed" : "Still downloading",
    run: () => {
      if (download.path !== undefined) {
        requestOpenFile({ path: download.path, folder: false });
      }
    },
  }));

  return (
    <div className="web-page flex min-h-0 flex-1 flex-col">
      <Toolbar
        tab={tab}
        downloads={downloads}
        blocked={blocked}
        zoom={view.zoom}
        editRequest={editRequest}
        onNavigate={step}
        onGo={(url) => navigate({ url })}
        onFit={fit}
        onDownloads={setList}
        onMenu={setMenu}
        onLeave={() => setOpenTab(null)}
      />
      <Viewport
        tab={tab}
        session={session}
        status={status}
        input={!working && prompt === undefined}
        boxRef={boxRef}
        region={region}
        page={page}
        view={view}
        onView={setView}
        onPage={setPage}
        poster={poster}
        interrupt={interrupt}
        pageActions={() => pageActions(tab, deps)}
        onWake={() => void wake()}
      >
        <StatusLayer status={status} onWake={() => void wake()} onRetry={() => session?.retry()} />
        <InputNotice inputDown={state?.inputDown === true} />
        <AnimatePresence>{prompt === undefined ? null : <PromptSurface key={prompt.id} tab={tab.id} prompt={prompt} />}</AnimatePresence>
      </Viewport>
      <AnchoredMenu actions={menuActions(tab, deps)} anchor={menu} onClose={() => setMenu(null)} width={220} />
      <AnchoredMenu actions={downloadActions} anchor={list} onClose={() => setList(null)} width={260} />
    </div>
  );
}
