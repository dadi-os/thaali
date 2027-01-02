import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion, usePresence } from "motion/react";
import { EASE, FAST_S, SLOW_S } from "../../../shared/motion";
import { logLine } from "../../../shared/lib/log";
import { setOpenTab } from "../../../contexts/webTab";
import { pushToast } from "../../../contexts/toasts";
import { closePrompt, showPrompt } from "../../../contexts/prompts";
import { revealFile } from "../../../shared/desktop/download";
import { browserEngine, defaultBrowserStatus, focusApp, setDefaultBrowser, type BrowserControl, type PageRect } from "../../../shared/desktop/browser";
import { webOutbox } from "../data/webOutbox";
import { endSwitch, flash, markContent } from "../../../shared/diagnostics/flash";
import { coveredSince, isPageCovered, setPageLayer, subscribeCovered } from "../../../shared/desktop/layers";
import { copyAddress, copyTabAddress, copyTabLink } from "../actions";
import { pinUpdateCase } from "../pin";
import { setMenuLabel, useMenuAction } from "../../../shared/desktop/menu";
import type { ActionList } from "../../../shared/interaction/actions";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { failureWords, useWebActions } from "../data/useWebActions";
import { persistSnapshot, REFRESH_MS, rememberSnapshot, restoreSnapshot, SENSITIVE_SCRIPT, snapshotOf, snapshotVersion, subscribeSnapshots } from "./snapshots";
import { TabMark } from "../sidebar";
import { StageUnder, useStage, useStageHost, type SheetOver } from "../command/stage";
import { WebHead } from "../command/WebHead";
import { overlaysAvailable } from "../../../shared/desktop/overlay";
import { menuActions, pageRows, type ViewerActionDeps } from "../viewer/viewerActions";
import { folderIdOf, isPane, isSystemOwned, tabName, siblingsOf } from "../tree";
import { describeActions, useOverlay } from "./useOverlay";
import { useFill } from "./useFill";
import { countScript, FindBar } from "./bars";
import { leaveTab, placeAfterOpener } from "../paging";
import { getSearchEngine, SEARCH_ENGINES } from "../address";
import { copyText } from "../../../shared/desktop/clipboard";
import { note } from "../../../contexts/note";
import { contextMenuWidth } from "../../../shared/overlay/ContextMenuHost";
import { pageMenuActions } from "./pageMenu";
import { permissionKey, permissionPrompt } from "./notices";
import { useChaaviLogins } from "./useChaaviLogins";
import { coversWindow, getFullscreen, subscribeFullscreen } from "./fullscreen";
import { restoreScript } from "./scroll";
import { pageViews } from "./pageViews";
import { askOf, clearAsk, clearPageMenu, pageMenuAsk, localDownloads, clearDisplay, displayAsk, litPage, localVersion, markDim, markLit, openFailure, markShutting, shuttingOf, stepZoom, zoomOf, warmOf, subscribeLocal, withLocalState } from "./store";

/** The page region of the window in logical pixels, measured from the element that holds it. */
function measure(element: HTMLElement): PageRect {
  const box = element.getBoundingClientRect();
  return { x: Math.round(box.left), y: Math.round(box.top), width: Math.max(1, Math.round(box.width)), height: Math.max(1, Math.round(box.height)) };
}

/** The workspace each page lit from this viewer was opened in, which is the profile it runs in. */
const openedIn = new Map<string, string>();

/** How long a page menu's opening and closing are given to settle, in ms: a dismissal that belongs to the surface before it has landed, and the row chosen has reported. */
const PAGE_MENU_SETTLE_MS = 200;

/**
 * A tab whose page runs on this device. The toolbar is the same one a box tab has; below it is the slot the native page is laid over. Opening the tab lights it
 * (the page starts here, in the tab's workspace profile); leaving hides the page but keeps it running. The region reports its rect whenever it moves or resizes.
 *
 * One instance serves every local tab in turn. Choosing a tab shows that tab at once: the slot draws its kept picture (or, for a tab never pictured, its mark
 * while the bar's line runs) on the frame of the click, and the one command sent (`show` for a running page, `open` for one that must load) has the engine
 * take the page that was there off at once. The page left is never on screen after the click. The arriving page is put over its picture once it has drawn,
 * fading in where the platform can. The slot's own drawing cross-fades from one tab to the next and waits on nothing.
 *
 * Full screen (`fullscreen.ts`) changes nothing here: the sidebars go and the slot grows, which the page view follows as it follows any resize. Only a page showing an
 * element of its own full screen (a video) is laid out differently: the header is not drawn and the slot is the whole window.
 */
export function LocalViewer({ tab: pointer, tree }: { tab: NasWebTab; tree: NasWebTree }) {
  const tab = withLocalState(pointer);
  const actions = useWebActions();
  const engine = browserEngine();
  const region = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const owned = isSystemOwned(tree, tab.workspace_id);
  const [sitePermissions, setSitePermissions] = useState(false);
  const [extensions, setExtensions] = useState(false);
  const fill = useFill(pointer.id, tab.url);
  const [isDefault, setIsDefault] = useState(true);
  const [finding, setFinding] = useState(false);
  const [downloadsAt, setDownloadsAt] = useState<DOMRect | null>(null);
  // One view serves every tab's menu, popover and dialogs; it is made ahead of the first, so that one opens as fast as the rest.
  const overlay = useOverlay("page", true);
  /** Whether a surface that takes the keyboard is up, so the keyboard is handed back when it goes. */
  const surfaced = useRef(false);
  const covered = useSyncExternalStore(subscribeCovered, () => isPageCovered(pointer.id));
  const [standIn, setStandIn] = useState<string | null>(null);
  // The page view is a native layer above the app's own drawing. On the way out a picture of it stands in while the view is hidden at once: it never pops off beside the fade.
  const [ready, setReady] = useState(false);
  useSyncExternalStore(subscribeSnapshots, snapshotVersion);
  useEffect(() => {
    void restoreSnapshot(pointer.id);
  }, [pointer.id]);
  const [present, leave] = usePresence();
  useSyncExternalStore(subscribeLocal, localVersion);
  const engineState = warmOf(pointer.workspace_id)?.engine;
  const shownFailure = failure ?? openFailure(pointer.id) ?? (engineState?.state === "failed" ? engineState.message : null);
  const ask = askOf(pointer.id);
  /** The right click this tab's page is waiting on a menu for. */
  const clicked = pageMenuAsk()?.tab === pointer.id ? pageMenuAsk() : null;
  /** The right click the engine has been answered for, so closing its menu does not answer it again. */
  const answeredClick = useRef<number | null>(null);
  const fullscreen = useSyncExternalStore(subscribeFullscreen, getFullscreen);
  /** The page is showing an element of its own full screen (a video): it has the whole window, and the header is not drawn. */
  const taken = coversWindow(fullscreen, pointer.id);
  const stage = useStage();
  const [typing, setTyping] = useState(false);
  const reportNow = useRef<() => void>(() => undefined);
  useEffect(() => stage.setHold({ hidden: taken }), [stage, taken]);
  useEffect(() => () => stage.setHold(null), [stage]);
  // A tab that has just become this page rises into place under the bar; the page view is put there once it has arrived, never over the bar on its way.
  useEffect(() => stage.onArrived(() => reportNow.current()), [stage]);
  // The bar's list hangs over the page, so it is drawn in a view of its own above it.
  const sheet = useOverlay("command", true);
  const sheetNow = useRef(sheet);
  sheetNow.current = sheet;
  const [over] = useState<SheetOver | null>(() =>
    overlaysAvailable()
      ? {
          show: (view, at, on) => void sheetNow.current.open({ kind: "command", view, width: at.width }, null, { command: on, dismiss: () => undefined }, undefined, { left: at.left, top: at.top }).catch((error) => logLine("warn", `command sheet: ${String(error)}`)),
          hide: () => void sheetNow.current.close().catch(() => undefined),
        }
      : null,
  );
  useStageHost({
    address: tab.url === "about:blank" ? "" : tab.url,
    go: (to) => (to.kind === "web" ? engine.control(tab.id, { op: "navigate", url: to.url }).catch((error) => pushToast({ key: "web-navigate", tone: "error", title: "Couldn’t do that", body: failureWords(error) })) : undefined),
    onEditing: setTyping,
    // Loading, or still being put on screen: the bar's line says so. A page that could not be opened is not on its way.
    loading: tab.loading || (!ready && failure === null),
    loaded: litPage(pointer.id)?.progress ?? null,
    over,
  });
  // The bar gave the keyboard up (Enter, Escape, a row chosen in the sheet's own view, which had taken it): it goes back to the page, or to the app when another field of the app is being typed in.
  const wasTyping = useRef(false);
  useEffect(() => {
    const stopped = wasTyping.current && !typing;
    wasTyping.current = typing;
    if (!stopped) {
      return;
    }
    if (document.activeElement instanceof HTMLElement && document.activeElement.matches("input,textarea,select,[contenteditable]")) {
      void focusApp().catch(() => undefined);
    } else if (!isPageCovered(pointer.id) && litPage(pointer.id) !== undefined) {
      void pageViews.show(pointer.id, true).catch(() => undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typing]);
  const answer = (allowed: boolean) => {
    if (ask === undefined) {
      return;
    }
    clearAsk(pointer.id, ask.id);
    // The page is answered where it stands; only a failure to keep the answer is worth saying.
    engine.answerPermission(ask.id, allowed).catch((error) => pushToast({ key: "web-permission", tone: "error", title: "Couldn’t save the answer", body: failureWords(error) }));
  };
  const closeFind = () => {
    setFinding(false);
    void engine.control(pointer.id, { op: "clear_find" }).catch(() => undefined);
  };
  useEffect(() => {
    defaultBrowserStatus().then((is) => setIsDefault(is), (error) => pushToast({ key: "web-default", tone: "error", title: "Couldn’t read the default browser", body: failureWords(error) }));
  }, []);

  useEffect(() => {
    const element = region.current;
    if (element === null) {
      return undefined;
    }
    let cancelled = false;
    const place = () => measure(element);
    const rect = place();
    // A page belongs to the profile it was opened in: a tab that has changed workspace since (a move, or one taken back) has it shut, and opens again in the profile it is in now.
    if (litPage(pointer.id) !== undefined && (openedIn.get(pointer.id) ?? pointer.workspace_id) !== pointer.workspace_id) {
      markShutting(pointer.id, engine.close(pointer.id).catch(() => undefined));
      markDim(pointer.id);
    }
    const warm = litPage(pointer.id) !== undefined;
    // The tab is marked lit before the page is created: the engine reports its load as it goes, and a report for a tab not yet marked would be dropped.
    let light: Promise<unknown>;
    if (litPage(pointer.id) === undefined) {
      // A tab opens where it was left, on this device or the last one to report it, a pinned one too: only a double-click takes it to its bookmark.
      const start = pointer.url;
      const scrolled = pointer.scroll !== undefined && (pointer.scroll.x > 0 || pointer.scroll.y > 0) ? pointer.scroll : null;
      // The engine puts the view on screen once the page has painted, over the picture the slot holds; it is never seen blank.
      const open = () => {
        markLit(pointer.id, start);
        openedIn.set(pointer.id, pointer.workspace_id);
        return pageViews
          .open(pointer.id, pointer.workspace_id, start === "" ? "about:blank" : start, rect, true)
          .then(() => (scrolled === null ? undefined : void engine.evaluate(pointer.id, restoreScript(start, scrolled)).catch(() => undefined)))
          .catch((error) => {
            markDim(pointer.id);
            throw error;
          });
      };
      // A tab moved to another workspace has its page shut in the profile it left; it opens in this one once the engine has let go of that page.
      const leaving = shuttingOf(pointer.id);
      light = leaving === undefined ? open() : leaving.then(() => (cancelled ? Promise.reject(new Error("The tab was left before its page opened.")) : open()));
    } else {
      light = pageViews.show(pointer.id, true, rect);
    }
    setPageLayer(pointer.id, rect);
    setReady(false);
    // Two frames on, the slot's drawing of this tab has been painted: that is the click to the new tab being seen.
    const pictured = snapshotOf(pointer.id) !== undefined;
    let seen = requestAnimationFrame(() => {
      seen = requestAnimationFrame(() => markContent(pointer.id, pictured ? "picture" : "waiting"));
    });
    light
      .then(() => {
        endSwitch(pointer.id, warm ? "warm" : "cold");
        if (cancelled) {
          return;
        }
        setReady(true);
        setFailure(null);
        webOutbox.enqueue({ kind: "opened", id: pointer.id }, "update the tab", undefined, (error) => {
          logLine("warn", `web opened ${pointer.id}: ${failureWords(error)}`);
          return true;
        });
      })
      .catch((error) => !cancelled && setFailure(failureWords(error)));
    let queued = false;
    let sent = rect;
    // Sent in the frame that laid the slot out, not the one after: the page view follows a slide of the sidebars (full screen) a frame sooner. One send a task, however many observers fired.
    const report = () => {
      if (queued) {
        return;
      }
      queued = true;
      queueMicrotask(() => {
        queued = false;
        if (cancelled) {
          return;
        }
        const next = place();
        // An observer fires once as it starts and on every layout that leaves the region where it was; only a move or a resize is sent on.
        if (next.x === sent.x && next.y === sent.y && next.width === sent.width && next.height === sent.height) {
          return;
        }
        sent = next;
        flash("page_rect", `${next.width}x${next.height} at ${next.x},${next.y}`);
        setPageLayer(pointer.id, next);
        void pageViews.move(pointer.id, next).catch(() => undefined);
      });
    };
    reportNow.current = report;
    const unmeasure = pageViews.onMeasure(report);
    const observer = new ResizeObserver(report);
    observer.observe(element);
    observer.observe(document.body);
    window.addEventListener("resize", report);
    return () => {
      cancelled = true;
      cancelAnimationFrame(seen);
      observer.disconnect();
      unmeasure();
      window.removeEventListener("resize", report);
      reportNow.current = () => undefined;
      setPageLayer(pointer.id, null);
    };
    // The page is lit once per opening of this tab, and again when the tab changes workspace, which is another profile; later address changes arrive as engine events. Nothing is hidden here: the next tab's show takes this page off.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pointer.id, pointer.workspace_id]);

  // A page taking the window, or giving it back, moves the page view without the slot's own box being resized by anything an observer of it is sure to see.
  useEffect(() => {
    reportNow.current();
  }, [taken]);

  // When the viewer itself goes (a box tab or no tab takes the region), the page on screen goes with it.
  const shownId = useRef(pointer.id);
  shownId.current = pointer.id;
  useEffect(() => () => void pageViews.hide(shownId.current).catch(() => undefined), [engine]);

  // Leaving: the page is pictured, its view hidden, and only then does the fade play out.
  useEffect(() => {
    if (present) {
      return;
    }
    const done = () => leave?.();
    if (litPage(pointer.id) === undefined) {
      done();
      return;
    }
    const kept = snapshotOf(pointer.id);
    if (kept !== undefined) {
      // The picture kept while the page showed stands in on this very frame: nothing is asked of the engine first.
      setStandIn(kept);
      void pageViews.hide(pointer.id).catch(() => undefined).finally(done);
      return;
    }
    engine
      .snapshot(pointer.id)
      .then((picture) => {
        setStandIn(picture);
        return pageViews.hide(pointer.id);
      })
      .catch(() => undefined)
      .finally(done);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [present]);

  // While the page shows, its picture is kept fresh: every few seconds, and once a load settles, so a layer or a switch away never shows an old one.
  useEffect(() => {
    if (!ready || covered || litPage(pointer.id) === undefined) {
      return undefined;
    }
    let live = true;
    const take = () => {
      if (live && document.hasFocus() && !document.hidden) {
        engine
          .snapshot(pointer.id)
          .then(async (picture) => {
            if (!live) {
              return;
            }
            rememberSnapshot(pointer.id, picture);
            const sensitive = (await engine.evaluate(pointer.id, SENSITIVE_SCRIPT).catch(() => "true")) !== "false";
            persistSnapshot(pointer.id, picture, sensitive);
          })
          .catch(() => undefined);
      }
    };
    const timer = setInterval(take, REFRESH_MS);
    const settled = tab.loading ? undefined : setTimeout(take, 400);
    return () => {
      live = false;
      clearInterval(timer);
      clearTimeout(settled);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [covered, pointer.id, tab.loading, ready]);

  // The native page view is above everything the app draws. While a popover, menu, tooltip or modal of the app is over its area, a picture of the page stands in for it
  // and the view is hidden (sound goes on playing); when the layer goes, the view comes back and takes the keyboard again.
  useEffect(() => {
    if (!covered) {
      return undefined;
    }
    let current = true;
    flash("stand_in_on", pointer.id);
    const requested = coveredSince(pointer.id);
    const kept = snapshotOf(pointer.id);
    if (kept !== undefined) {
      // The picture kept while the page showed stands in at once, so the layer is never drawn under the page while the engine is asked for one.
      setStandIn(kept);
      void pageViews.hide(pointer.id).then(() => logLine("info", `modal_cover ${Math.round(performance.now() - requested)} ms (kept picture)`, "tab_timing"), () => undefined);
    } else {
      engine
        .snapshot(pointer.id)
        .then((picture) => {
          if (current) {
            rememberSnapshot(pointer.id, picture);
            setStandIn(picture);
            return pageViews.hide(pointer.id).then(() => logLine("info", `modal_cover ${Math.round(performance.now() - requested)} ms (captured)`, "tab_timing"));
          }
          return undefined;
        })
        .catch((error) => logLine("warn", `page stand-in: ${failureWords(error)}`));
    }
    return () => {
      current = false;
      flash("stand_in_off", pointer.id);
      setStandIn(null);
      // The page takes the keyboard back only if nothing of the app is being typed in (an address with suggestions open, a field in a dialog).
      const typing = document.activeElement instanceof HTMLElement && document.activeElement.matches("input,textarea,select,[contenteditable]");
      const closed = performance.now();
      void pageViews.show(pointer.id, !typing).then(() => logLine("info", `modal_restore ${Math.round(performance.now() - closed)} ms`, "tab_timing"), () => undefined);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [covered, pointer.id]);

  const hostOf = () => {
    try {
      return new URL(tab.url).hostname;
    } catch {
      return "";
    }
  };

  const makeDefault = () =>
    void setDefaultBrowser().then(
      (hint) => {
        setIsDefault(hint === null);
        if (hint !== null) {
          pushToast({ key: "web-default", tone: "info", title: hint });
        }
      },
      (error) => pushToast({ key: "web-default", tone: "error", title: "Couldn’t do that", body: failureWords(error) }),
    );
  const pageActions: ActionList = [
    "separator",
    { id: "find", label: "Find in page", icon: "search", quick: true, shortcut: "mod+f", run: () => setFinding(true) },
    { id: "fill", label: "Fill from Chaavi", icon: "key", shortcut: "mod+\\", disabledReason: tab.state === "live" ? undefined : "The page is not open yet", run: fill.raise },
    { id: "print", label: "Print", icon: "download", run: () => void control({ op: "print" }) },
    { id: "site-permissions", label: "Site permissions", icon: "shield", run: () => setSitePermissions(true) },
    { id: "extensions", label: "Extensions", icon: "puzzle", run: () => setExtensions(true) },
  ];
  const defaultBrowserActions: ActionList = isDefault ? [] : ["separator", { id: "default-browser", label: "Make Dadi your default browser", icon: "globe", run: makeDefault }];
  const control = (action: BrowserControl) =>
    engine.control(pointer.id, action).catch((error) => pushToast({ key: "web-local", tone: "error", title: "Couldn’t do that", body: failureWords(error) }));
  const step = (action: "back" | "forward" | "reload" | "stop") => void control({ op: action });
  const closeTab = async () => {
    // Close unloads the page and keeps the tab; a tab that is only a pointer has nothing to close, and deleting it is an explicit act.
    if (litPage(pointer.id) === undefined) {
      return;
    }
    try {
      await actions.closeTab(tab.id);
      leaveTab(tab, tree, true);
    } catch (error) {
      pushToast({ key: "web-close", tone: "error", title: "Couldn’t unload the tab", body: failureWords(error) });
    }
  };
  const zoomBy = (direction: 1 | 0 | -1) => void control({ op: "zoom", scale: stepZoom(pointer.id, direction) });
  const deps: ViewerActionDeps = {
    blocked: null,
    navigate: step,
    copyAddress: () => void copyAddress(tab.url),
    updatePinned: pinUpdateCase(tab) === "update" || pinUpdateCase(tab) === "edit" ? () => void actions.updatePinned(tab) : undefined,
    zoomIn: () => zoomBy(1),
    zoomOut: () => zoomBy(-1),
    fit: () => zoomBy(0),
    ...(owned || isPane(pointer) ? {} : { pin: (pinned: boolean) => void actions.placeTab(tab.id, pinned ? "pinned" : "temporary", siblingsOf(tree, tab)[pinned ? "pinned" : "temporary"].length), close: () => void closeTab() }),
  };
  useMenuAction("find.open", () => setFinding(true));
  useMenuAction("tab.reload", () => step("reload"));
  useMenuAction("tab.stop", () => step("stop"), tab.loading);
  useMenuAction("tab.close", () => void closeTab(), !owned);
  useMenuAction("tab.zoomIn", () => zoomBy(1));
  useMenuAction("tab.zoomOut", () => zoomBy(-1));
  useMenuAction("tab.zoomActual", () => zoomBy(0));
  useMenuAction("tab.pin", () => deps.pin?.(!tab.pinned), !owned && !(tab.pinned && folderIdOf(tab) !== null));
  useEffect(() => {
    setMenuLabel("tab.pin", tab.pinned ? "Unpin Tab" : null);
    return () => setMenuLabel("tab.pin", null);
  }, [tab.pinned]);
  useMenuAction("tab.back", () => step("back"), tab.can_back);
  useMenuAction("tab.forward", () => step("forward"), tab.can_forward);
  useMenuAction("tab.print", () => void control({ op: "print" }));
  useMenuAction("site.permissions", () => setSitePermissions(true));
  useMenuAction("site.extensions", () => setExtensions(true));
  useMenuAction("tab.fill", fill.raise, tab.state === "live");
  useMenuAction("tab.updatePinned", () => void actions.updatePinned(tab), !owned && (pinUpdateCase(tab) === "update" || pinUpdateCase(tab) === "edit"));
  useMenuAction("tab.copyLink", () => void copyTabAddress(tab.url), tab.url !== "");
  useMenuAction("tab.copyTabLink", () => void copyTabLink(tab.id));

  const asked = displayAsk();
  useEffect(() => {
    if (asked === null) {
      return undefined;
    }
    let answered = false;
    const reply = (share: boolean) => {
      if (answered) {
        return;
      }
      answered = true;
      clearDisplay();
      engine.answerDisplay(asked.id, share).catch((error) => pushToast({ key: "web-display", tone: "error", title: "Couldn’t share the screen", body: failureWords(error) }));
    };
    void overlay.open({ kind: "display", origin: asked.origin }, null, { answer: reply, dismiss: () => reply(false) }).catch(() => reply(false));
    return () => reply(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked?.id]);

  // A login the page submitted (`useChaaviLogins`), and a permission it asked for, are asked under the address bar: they never take room from the page, and they go when answered or when the page moves on.
  useChaaviLogins({ tab: pointer.id, url: tab.url, ours: !owned && pointer.created_by === "user" });
  useEffect(() => {
    if (ask === undefined) {
      closePrompt(permissionKey(pointer.id));
    } else {
      showPrompt(
        permissionPrompt(ask, pointer.id, {
          answer,
          dropped: () => {
            clearAsk(pointer.id, ask.id);
            void engine.answerPermission(ask.id, null).catch(() => undefined);
          },
        }),
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask?.id]);
  useEffect(() => () => closePrompt(permissionKey(pointer.id)), [pointer.id]);

  const menuList: ActionList = [...menuActions(tab, deps), ...pageActions, ...defaultBrowserActions];
  // A right click in the page: the click is the engine's to hold until its menu closes, and the menu goes when the page moves on or another surface opens.
  useEffect(() => {
    if (clicked === null) {
      return undefined;
    }
    const { id } = clicked;
    setMenu(null);
    setDownloadsAt(null);
    setSitePermissions(false);
    setExtensions(false);
    if (fill.state !== null) {
      fill.dismiss();
    }
    return () => {
      clearPageMenu(id);
      // After the row that was chosen has had its turn: its report follows the menu's dismissal.
      setTimeout(() => {
        if (answeredClick.current !== id) {
          void engine.answerPageMenu(id, { op: "cancel" }).catch(() => undefined);
        }
      }, PAGE_MENU_SETTLE_MS);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clicked?.id, tab.url]);
  const openBeside = (url: string) =>
    void actions.createTab(tab.workspace_id, url, placeAfterOpener(tab)).then(
      (created) => setOpenTab(created.id),
      (error) => pushToast({ key: "web-popup", tone: "error", title: "Couldn’t open the link", body: failureWords(error) }),
    );
  const clickedList: ActionList =
    clicked === null
      ? []
      : pageMenuActions(clicked, {
          page: [...pageRows(tab, deps), "separator", ...pageActions.filter((entry) => entry !== "separator" && (entry.id === "find" || entry.id === "print"))],
          searchName: SEARCH_ENGINES[getSearchEngine()].name,
          open: openBeside,
          copy: (text, said) => void copyText(text).then(() => note(said), (error) => pushToast({ key: "web-local", tone: "error", title: "Couldn’t copy that", body: failureWords(error) })),
          search: (text) => openBeside(SEARCH_ENGINES[getSearchEngine()].url + encodeURIComponent(text)),
          engine: (answer) => {
            answeredClick.current = clicked.id;
            void engine.answerPageMenu(clicked.id, answer).catch((error) => pushToast({ key: "web-local", tone: "error", title: "Couldn’t do that", body: failureWords(error) }));
          },
          fill: tab.state === "live" ? fill.raise : undefined,
        });
  useEffect(() => {
    const failed = (error: unknown) => pushToast({ key: "web-overlay", tone: "error", title: "Couldn’t open that", body: failureWords(error) });
    if (asked !== null) {
      return;
    }
    if (clicked !== null || menu !== null || downloadsAt !== null || fill.state !== null || sitePermissions || extensions) {
      surfaced.current = true;
    }
    if (clicked !== null) {
      const { rows, run } = describeActions(clickedList);
      const box = region.current?.getBoundingClientRect() ?? new DOMRect(0, 0, 0, 0);
      const arrived = performance.now();
      // The press that asked for this menu also took the keyboard from the surface before it, whose dismissal may land after this one opens: that one is not this menu's.
      const dismiss = () => (performance.now() - arrived < PAGE_MENU_SETTLE_MS ? undefined : clearPageMenu(clicked.id));
      // Put away first, so the view is shown anew and takes the keyboard for the arrow keys even when a menu was already up.
      void overlay.close().catch(() => undefined);
      void overlay.open({ kind: "menu", actions: rows, width: contextMenuWidth(clickedList) }, null, { action: run, dismiss }, undefined, undefined, { x: box.left + clicked.x, y: box.top + clicked.y }).catch(failed);
    } else if (menu !== null) {
      const { rows, run } = describeActions(menuList);
      void overlay.open({ kind: "menu", actions: rows, width: Math.max(220, contextMenuWidth(menuList)) }, menu, { action: run, dismiss: () => setMenu(null) }).catch(failed);
    } else if (downloadsAt !== null) {
      const { rows, run } = describeActions(
        localDownloads().map((download) => ({
          id: download.id,
          label: download.name,
          icon: "download" as const,
          detail: download.state === "failed" ? "The download failed" : download.state === "done" ? "Show in folder" : "Downloading",
          disabledReason: download.state === "done" && download.path !== undefined ? undefined : download.state === "failed" ? "The download failed" : "Still downloading",
          run: () => void revealFile(download.path!).catch((error) => pushToast({ key: "web-local", tone: "error", title: "Couldn’t show the file", body: failureWords(error) })),
        })),
      );
      void overlay.open({ kind: "menu", actions: rows, width: 280 }, downloadsAt, { action: run, dismiss: () => setDownloadsAt(null) }).catch(failed);
    } else if (fill.state !== null) {
      // The list opens under the toolbar's Chaavi key, at the page's top right corner.
      const box = region.current?.getBoundingClientRect() ?? new DOMRect(window.innerWidth, 0, 0, 0);
      void overlay
        .open({ kind: "fill", state: fill.state, host: hostOf(), now: Date.now() }, new DOMRect(box.right - 332, box.top + 6, 1, 1), { fill: fill.fill, action: (id) => (id === "unlock" ? fill.unlock() : undefined), dismiss: fill.dismiss })
        .catch(failed);
    } else if (sitePermissions) {
      void overlay.open({ kind: "permissions", workspace: pointer.workspace_id }, null, { dismiss: () => setSitePermissions(false) }).catch(failed);
    } else if (extensions) {
      void overlay.open({ kind: "extensions", workspace: pointer.workspace_id }, null, { dismiss: () => setExtensions(false) }).catch(failed);
    } else {
      void overlay.close().catch(() => undefined);
      if (surfaced.current) {
        // The surface's view is kept, and had the keyboard: it goes back to the page, or to the app when a field of the app is being typed in.
        surfaced.current = false;
        const typing = document.activeElement instanceof HTMLElement && document.activeElement.matches("input,textarea,select,[contenteditable]");
        if (typing) {
          void focusApp().catch(() => undefined);
        } else if (!isPageCovered(pointer.id) && litPage(pointer.id) !== undefined) {
          void pageViews.show(pointer.id, true).catch(() => undefined);
        }
      }
    }
    // The surface is described once per opening; its own state lives in its view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clicked?.id, menu, downloadsAt, fill.state, sitePermissions, extensions, asked === null]);

  return (
    <div className="web-page flex min-h-0 flex-1 flex-col">
      <WebHead
        tab={tab}
        downloads={localDownloads()}
        blocked={null}
        zoom={zoomOf(pointer.id)}
        onNavigate={step}
        onFit={() => zoomBy(0)}
        onFill={tab.state === "live" ? fill.raise : undefined}
        onDownloads={setDownloadsAt}
        onMenu={setMenu}
      />
      {finding ? (
        <StageUnder>
          <FindBar onFind={(query, backwards) => void control({ op: "find", query, backwards })} onCount={async (query) => Number(JSON.parse(await engine.evaluate(pointer.id, countScript(query))))} onClose={closeFind} />
        </StageUnder>
      ) : null}
      <div ref={region} className="relative min-h-0 flex-1" data-local-page="">
        <PageSlot picture={standIn ?? snapshotOf(pointer.id)} ready={ready} tab={tab} />
        {shownFailure === null ? null : (
          <p role="alert" className="absolute inset-0 flex items-center justify-center p-8 text-center text-[14px] text-ink-muted">
            {shownFailure}
          </p>
        )}
      </div>
    </div>
  );
}

/** The slot's drawing of one tab arriving over the one before: a short cross-fade. The one before stays whole underneath until it is covered, so the slot never dips to its ground. */
const SLOT_IN = { initial: { opacity: 0 }, animate: { opacity: 1 }, exit: { opacity: 1, transition: { duration: FAST_S } }, transition: { duration: FAST_S, ease: EASE } } as const;

/**
 * What fills the page's slot before and under the native view, one layer per tab: the last picture of the page when there is one, else (until the page is on
 * screen) the tab's mark and name (the bar's line says it is on its way), on the ground the rest of the app has, so the slot is never empty and never flashes. A tab
 * chosen cross-fades in over the one before; the picture does not move, because the page arrives exactly over it.
 */
function PageSlot({ picture, ready, tab }: { picture: string | undefined; ready: boolean; tab: NasWebTab }) {
  return (
    <AnimatePresence>
      <motion.div key={tab.id} data-page-slot="" className="pointer-events-none absolute inset-0" style={{ background: "var(--bone)" }} {...SLOT_IN}>
        {picture !== undefined ? (
          <img src={picture} alt="" draggable={false} data-page-picture="" className="absolute inset-0 size-full" style={{ objectFit: "cover", objectPosition: "left top" }} />
        ) : ready ? null : (
          <motion.div data-page-picture="" data-waiting="" className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-ink-muted" aria-hidden initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: SLOW_S, ease: EASE }}>
            <TabMark tab={tab} size={28} />
            <span className="max-w-[60%] truncate text-[13px]">{tabName(tab)}</span>
          </motion.div>
        )}
      </motion.div>
    </AnimatePresence>
  );
}
