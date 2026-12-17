import { useEffect, useRef, useState } from "react";
import { AnimatePresence } from "motion/react";
import { setOpenTab, type WebTabPresentation } from "../../../contexts/webTab";
import { pushToast } from "../../../contexts/toasts";
import { isMeshOnline, nas } from "../../../shared/api";
import { webErrorType } from "../../../shared/api/nas/web";
import { copyText } from "../../../shared/desktop/clipboard";
import { useConnection } from "../../../shared/hooks/useConnection";
import { useDragReorder } from "../../../shared/interaction/useDragReorder";
import { useShortcut } from "../../../shared/interaction/shortcuts";
import { AnchoredMenu } from "../../../shared/overlay/AnchoredMenu";
import { DragGhost } from "../../../shared/ui/DragGhost";
import type { NasWebDownload, NasWebFieldFocus, NasWebRect, NasWebTab, NasWebTree } from "../../../types/nas";
import { failureWords, useWebActions } from "../data/useWebActions";
import { parseDrop, planDrop, type DropTarget } from "../sidebar/drag";
import { isSystemOwned, tabsOf, tierOf } from "../tree";
import { TabStrip, Toolbar } from "./chrome";
import { useTabControl } from "./control";
import { FillPopover, type FillState } from "./FillPopover";
import { installedFillSource, planFill } from "./fill";
import { FilledMark, InputNotice, StatusLayer } from "./notices";
import { PromptSurface } from "./prompts";
import { viewerStatus } from "./status";
import { useDownloadToasts, useDownloads, useFieldFocus, usePrompts } from "./useTabData";
import { useViewerSession } from "./useViewerSession";
import { menuActions, pageActions } from "./viewerActions";
import { Viewport } from "./Viewport";
import { setOpenBoxPath } from "../../../contexts/files";

/** `mod+1` to `mod+9` open the nth tab of the strip; nine hooks, one per digit, so the count never changes between renders. */
function NumberShortcut({ n, onOpen }: { n: number; onOpen: (n: number) => void }) {
  useShortcut(`mod+${n}`, () => onOpen(n - 1));
  return null;
}

type FillOpen = { state: FillState; anchor: DOMRect; focus: NasWebFieldFocus };

/**
 * One tab, as the page region beside the sidebar or in the centred modal: a toolbar with the address bar on one line, the page's picture and the prompt it is waiting on, and
 * in the modal the workspace's tabs as a strip over it (the page region has the sidebar for that). Every
 * piece of browser chrome here is Thaali's; the page supplies pixels only. The reserved chords (`mod+l`, `mod+r`, `mod+w`, `mod+t`, `mod+[`, `mod+]`, `mod+1` to `9`, `mod+.`) stay the app's while the
 * page is driven, and are bound here so they exist only while the viewer does.
 */
export function Viewer({ tab, tree, presentation }: { tab: NasWebTab; tree: NasWebTree; presentation: WebTabPresentation }) {
  const actions = useWebActions();
  const { state: connection } = useConnection();
  const control = useTabControl(tab);
  const prompts = usePrompts(tab.id);
  const downloads = useDownloads(tab.id);
  useDownloadToasts(downloads);
  const focus = useFieldFocus(tab.id);
  const owned = isSystemOwned(tree, tab.workspace_id);
  const live = tab.state === "live";
  const { session, state } = useViewerSession(tab.id, live);
  const [wakeRefused, setWakeRefused] = useState<{ code: string; message: string } | null>(null);
  useEffect(() => setWakeRefused(null), [tab.id, tab.state]);
  const status = viewerStatus({ tab, session: state, meshOnline: isMeshOnline(connection), wakeRefused });
  const boxRef = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const [list, setList] = useState<DOMRect | null>(null);
  const [editRequest, setEditRequest] = useState(0);
  const [fill, setFill] = useState<FillOpen | null>(null);
  const source = installedFillSource();
  const prompt = prompts[0];

  const blocked = control.reason ?? (prompt !== undefined ? "Answer the page’s question first" : tab.state !== "live" ? "Wake the tab first" : null);
  const strip = (() => {
    const sections = tabsOf(tree, tab.workspace_id);
    return [...sections.pinned, ...sections.temporary];
  })();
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
  const closeTab = async (id: string) => {
    const at = strip.findIndex((other) => other.id === id);
    const next = strip[at + 1] ?? strip[at - 1] ?? null;
    const closed = await actions.closeTab(id).catch((error) => {
      pushToast({ key: "web-close", tone: "error", title: "Couldn’t close the tab", body: failureWords(error) });
      return false;
    });
    if (closed && id === tab.id) {
      setOpenTab(next?.id ?? null);
    }
  };
  const newTab = () =>
    void actions
      .createTab(tab.workspace_id, "about:blank")
      .then((created) => setOpenTab(created.id))
      .catch((error) => pushToast({ key: "web-new-tab", tone: "error", title: "Couldn’t open a tab", body: failureWords(error) }));
  const deps = { blocked, navigate: step, copyAddress: () => void copyText(tab.url), ...(owned ? {} : { pin: (pinned: boolean) => void actions.placeTab(tab.id, pinned ? "pinned" : "temporary", tabsOf(tree, tab.workspace_id)[pinned ? "pinned" : "temporary"].length), close: () => void closeTab(tab.id) }), leave: presentation === "page" ? () => setOpenTab(null) : undefined };

  useShortcut("mod+.", () => control.state === "in-control" && control.handBack());
  useShortcut("mod+l", () => setEditRequest((n) => n + 1));
  useShortcut("mod+r", () => blocked === null && step("reload"));
  useShortcut("mod+w", () => !owned && void closeTab(tab.id));
  useShortcut("mod+t", () => !owned && newTab());
  useShortcut("mod+[", () => blocked === null && tab.can_back && step("back"));
  useShortcut("mod+]", () => blocked === null && tab.can_forward && step("forward"));

  const plan = (id: string, target: DropTarget, edge: "before" | "after") => planDrop(tree, id, target, edge, tab.workspace_id);
  const drag = useDragReorder<DropTarget>({
    axis: "x",
    parseTarget: parseDrop,
    canDrop: (id, target, edge) => plan(id, target, edge)?.kind === "tab-place",
    onDrop: (id, target, edge) => {
      const placed = plan(id, target, edge);
      if (placed?.kind === "tab-place") {
        void actions.placeTab(placed.tab, placed.tier, placed.index);
      }
    },
  });
  const ghost = drag.ghost;

  const [filled, setFilled] = useState<NasWebRect | null>(null);
  const raise = async (focused: NasWebFieldFocus, fromKey = false) => {
    const box = boxRef.current?.getBoundingClientRect();
    if (source === null || box === undefined) {
      return;
    }
    const anchor = new DOMRect(box.left + focused.rect.x, box.top + focused.rect.y, focused.rect.width, focused.rect.height);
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
    if (focus !== null && status.kind === "live" && prompt === undefined) {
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

  const finished = (download: NasWebDownload) => download.state === "done" && download.path !== undefined;
  const downloadActions = downloads.map((download) => ({
    id: download.id,
    label: download.name,
    icon: "download" as const,
    detail: download.state === "failed" ? "The download failed" : download.state === "done" ? "Open in the box" : `${Math.round((download.progress ?? 0) * 100)}%`,
    disabledReason: finished(download) ? undefined : download.state === "failed" ? "The download failed" : "Still downloading",
    run: () => {
      if (download.path !== undefined) {
        setOpenBoxPath(download.path);
      }
    },
  }));

  return (
    <div className={`flex min-h-0 flex-1 flex-col ${presentation === "page" ? "web-page" : ""}`}>
      {Array.from({ length: 9 }, (_, i) => (
        <NumberShortcut key={i} n={i + 1} onOpen={(at) => strip[at] !== undefined && setOpenTab(strip[at]!.id)} />
      ))}
      {presentation === "page" ? null : (
      <TabStrip
        tabs={strip}
        activeId={tab.id}
        locked={owned}
        onLeave={() => setOpenTab(null)}
        handlers={{
          open: (id) => setOpenTab(id),
          close: (id) => void closeTab(id),
          create: newTab,
          press: drag.onPointerDown,
          wasDragged: drag.wasDragged,
          nudge: (id, delta) => {
            const at = strip.findIndex((other) => other.id === id);
            const over = strip[at + delta];
            if (over !== undefined) {
              void actions.placeTab(id, tierOf(over), tabsOf(tree, tab.workspace_id)[over.pinned ? "pinned" : "temporary"].findIndex((other) => other.id === over.id));
            }
          },
          mark: (id) => ({ edge: ghost?.over?.kind === "tab" && ghost.over.id === id ? (ghost.edge ?? undefined) : undefined, lifted: ghost?.id === `tab:${id}` }),
        }}
      />
      )}
      <Toolbar
        layout={presentation}
        tab={tab}
        control={control}
        downloads={downloads}
        blocked={blocked}
        fillReady={source !== null && focus !== null && status.kind === "live"}
        editRequest={editRequest}
        onNavigate={step}
        onGo={(url) => navigate({ url })}
        onFill={() => focus !== null && void raise(focus, true)}
        onDownloads={setList}
        onMenu={setMenu}
      />
      <Viewport tab={tab} session={session} status={status} driving={control.driving && prompt === undefined} boxRef={boxRef} poster={poster} pageActions={() => pageActions(tab, deps)} onWake={() => void wake()} onActivity={control.record}>
        <StatusLayer status={status} onWake={() => void wake()} onRetry={() => session?.retry()} />
        {filled === null ? null : <FilledMark rect={filled} />}
        <InputNotice reason={control.driving ? null : control.reason} inputDown={state?.inputDown === true} />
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
      {ghost === null ? null : <DragGhost label={ghost.label} x={ghost.x} y={ghost.y} blocked={ghost.target !== null && ghost.over === null} />}
    </div>
  );
}
