import { useEffect, useState } from "react";
import { copyAddress, copyTabAddress, copyTabLink } from "../actions";
import { neighbourAfterClose, placeAfterOpener } from "../paging";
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
import { useTabSelect } from "../useTabSelect";
import { AnchoredMenu } from "../../../shared/overlay/AnchoredMenu";
import type { NasWebDownload, NasWebFieldFocus, NasWebRect, NasWebTab, NasWebTree } from "../../../types/nas";
import { failureWords, useWebActions } from "../data/useWebActions";
import { folderIdOf, isSystemOwned, siblingsOf, visualTabs } from "../tree";
import { Toolbar } from "./chrome";
import { FITTED, PAGE_SIZE, ZOOM_MAX, ZOOM_MIN, clampView, pictureRect, stepZoom, zoomTo, type Size, type View } from "./fit";
import { FillPopover, type FillState } from "./FillPopover";
import { installedFillSource, planFill } from "./fill";
import { useInterrupt } from "./interrupt";
import { FilledMark, InputNotice, StatusLayer } from "./notices";
import { PromptSurface } from "./prompts";
import { viewerStatus } from "./status";
import { useDownloads, useFieldFocus, usePrompts } from "./useTabData";
import { useViewerSession } from "./useViewerSession";
import { menuActions, pageActions, type ViewerActionDeps } from "./viewerActions";
import { Viewport } from "./Viewport";

type FillOpen = { state: FillState; anchor: DOMRect; focus: NasWebFieldFocus };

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
  const focus = useFieldFocus(tab.id);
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
  const rect = pictureRect(region, page, view);
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const [list, setList] = useState<DOMRect | null>(null);
  const [editRequest, setEditRequest] = useState(0);
  const [fill, setFill] = useState<FillOpen | null>(null);
  const source = installedFillSource();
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
  const newTab = () =>
    void actions
      .createTab(tab.workspace_id, "about:blank", placeAfterOpener(tab))
      .then((created) => setOpenTab(created.id))
      .catch((error) => pushToast({ key: "web-new-tab", tone: "error", title: "Couldn’t open a tab", body: failureWords(error) }));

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
  useMenuAction("tab.new", newTab, !owned);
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
  useTabSelect(siblings);

  const [filled, setFilled] = useState<NasWebRect | null>(null);
  const toRegion = (box: NasWebRect): NasWebRect => ({ x: rect.x + box.x * rect.scale, y: rect.y + box.y * rect.scale, width: box.width * rect.scale, height: box.height * rect.scale });
  const raise = async (focused: NasWebFieldFocus, fromKey = false) => {
    const bounds = boxRef.current?.getBoundingClientRect();
    if (source === null || bounds === undefined) {
      return;
    }
    const at = toRegion(focused.rect);
    const anchor = new DOMRect(bounds.left + at.x, bounds.top + at.y, at.width, at.height);
    try {
      const offer = await source.offer(focused);
      const plan = planFill(focused.kind, offer.items);
      if (plan.kind === "auto") {
        await source.fill(offer.offer, plan.item);
        setFilled(focused.rect);
      } else if (plan.kind === "choose") {
        setFill({ anchor, focus: focused, state: { kind: "offer", offer } });
      } else if (fromKey) {
        setFill({ anchor, focus: focused, state: { kind: "offer", offer } });
      }
    } catch (error) {
      if (fromKey || webErrorType(error) === "unconfigured") {
        setFill({ anchor, focus: focused, state: { kind: webErrorType(error) === "unconfigured" ? "unconfigured" : "unreachable" } });
      }
    }
  };
  useEffect(() => {
    setFilled(null);
    if (focus !== null && status.kind === "live" && prompt === undefined && !working) {
      void raise(focus);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus]);
  useEffect(() => {
    if (filled === null) {
      return undefined;
    }
    const timer = setTimeout(() => setFilled(null), 2400);
    return () => clearTimeout(timer);
  }, [filled]);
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
        fillReady={source !== null && focus !== null && status.kind === "live" && !working}
        editRequest={editRequest}
        onNavigate={step}
        onGo={(url) => navigate({ url })}
        onFit={fit}
        onFill={() => focus !== null && void raise(focus, true)}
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
        {filled === null ? null : <FilledMark rect={toRegion(filled)} />}
        <InputNotice inputDown={state?.inputDown === true} />
        <AnimatePresence>{prompt === undefined ? null : <PromptSurface key={prompt.id} tab={tab.id} prompt={prompt} />}</AnimatePresence>
      </Viewport>
      {fill === null ? null : (
        <FillPopover
          state={fill.state}
          anchor={fill.anchor}
          host={new URL(tab.url, "http://invalid").host}
          now={Date.now()}
          onFill={async (item, confirmOrigin) => {
            if (fill.state.kind === "offer") {
              await source?.fill(fill.state.offer.offer, item, confirmOrigin);
            }
          }}
          onDismiss={() => setFill(null)}
        />
      )}
      <AnchoredMenu actions={menuActions(tab, deps)} anchor={menu} onClose={() => setMenu(null)} width={220} />
      <AnchoredMenu actions={downloadActions} anchor={list} onClose={() => setList(null)} width={260} />
    </div>
  );
}
