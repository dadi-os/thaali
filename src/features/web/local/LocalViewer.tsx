import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { AnimatePresence, motion, usePresence } from "motion/react";
import { BREATH_S, EASE, FAST_S, SLOW_S } from "../../../shared/motion";
import { logLine } from "../../../shared/lib/log";
import { setOpenTab } from "../../../contexts/webTab";
import { pushToast } from "../../../contexts/toasts";
import { note } from "../../../contexts/note";
import { closePrompt, showPrompt } from "../../../contexts/prompts";
import { revealFile } from "../../../shared/desktop/download";
import { browserEngine, defaultBrowserStatus, focusApp, setDefaultBrowser, type BrowserControl, type PageRect } from "../../../shared/desktop/browser";
import { confirmOwner } from "../../../shared/desktop/owner";
import { webOutbox } from "../data/webOutbox";
import { endSwitch, flash, markContent } from "../../../shared/diagnostics/flash";
import { coveredSince, isPageCovered, setPageLayer, subscribeCovered } from "../../../shared/desktop/layers";
import { copyAddress, copyTabAddress } from "../actions";
import { pinUpdateCase } from "../pin";
import { setMenuLabel, useMenuAction } from "../../../shared/desktop/menu";
import { useTabSelect } from "../useTabSelect";
import type { ActionList } from "../../../shared/interaction/actions";
import type { NasWebFieldFocus, NasWebTab, NasWebTree } from "../../../types/nas";
import { failureWords, useWebActions } from "../data/useWebActions";
import { BlankTab } from "./BlankTab";
import { persistSnapshot, REFRESH_MS, rememberSnapshot, restoreSnapshot, SENSITIVE_SCRIPT, snapshotOf, snapshotVersion, subscribeSnapshots } from "./snapshots";
import { TabMark } from "../sidebar/rows";
import { Toolbar } from "../viewer/chrome";
import { menuActions, type ViewerActionDeps } from "../viewer/viewerActions";
import { isSystemOwned, tabName, tabsOf } from "../tree";
import type { FillState } from "../viewer/FillPopover";
import { localFillSource } from "./fillSource";
import { describeActions, useOverlay } from "./useOverlay";
import { useFieldChip } from "./useFieldChip";
import { countScript, FindBar } from "./bars";
import { neighbourAfterClose, placeAfterOpener, tabAtStep } from "../paging";
import { loginKey, loginPrompt, permissionKey, permissionPrompt } from "./notices";
import { barAllowed, barShown, DWELL_MS, EDGE_PX, getFullscreen, HINT_MS, LINGER_MS, pageRectFor, sendFullscreen, subscribeFullscreen, takesWindow, TITLEBAR_PX, visiblePart } from "./fullscreen";
import { askOf, clearAsk, localDownloads, neverSaveFor, neverSavedHosts, fieldOf, clearDisplay, displayAsk, clearOffer, offerOf, litPage, localVersion, markDim, markLit, onPageDown, openFailure, stepZoom, takeClosed, zoomOf, warmOf, subscribeLocal, withLocalState } from "./store";

/** The page region of the window in logical pixels, measured from the element that holds it. */
function measure(element: HTMLElement): PageRect {
  const box = element.getBoundingClientRect();
  return { x: Math.round(box.left), y: Math.round(box.top), width: Math.max(1, Math.round(box.width)), height: Math.max(1, Math.round(box.height)) };
}

/**
 * A tab whose page runs on this device. The toolbar is the same one a box tab has; below it is the slot the native page is laid over. Opening the tab lights it
 * (the page starts here, in the tab's workspace profile); leaving hides the page but keeps it running. The region reports its rect whenever it moves or resizes.
 *
 * One instance serves every local tab in turn. Choosing a tab shows that tab at once: the slot draws its kept picture (or, for a tab never pictured, its mark
 * over a quiet progress line) on the frame of the click, and the one command sent (`show` for a running page, `open` for one that must load) has the engine
 * take the page that was there off at once. The page left is never on screen after the click. The arriving page is put over its picture once it has drawn,
 * fading in where the platform can. The slot's own drawing cross-fades from one tab to the next and waits on nothing.
 *
 * In full screen (`fullscreen.ts`) the region fills the window under the title bar and nothing here is laid out differently: the toolbar is still drawn at the top and the
 * native page lies over it from the edge row down. Bringing the bar up is one move of the page view down to its slot, tucking it the move back; the page is
 * never resized for it.
 */
export function LocalViewer({ tab: pointer, tree }: { tab: NasWebTab; tree: NasWebTree }) {
  const tab = withLocalState(pointer);
  const actions = useWebActions();
  const engine = browserEngine();
  const region = useRef<HTMLDivElement>(null);
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const [editRequest, setEditRequest] = useState(0);
  const [failure, setFailure] = useState<string | null>(null);
  const owned = isSystemOwned(tree, tab.workspace_id);
  const [sitePermissions, setSitePermissions] = useState(false);
  const [fill, setFill] = useState<{ state: FillState; anchor: DOMRect } | null>(null);
  const [isDefault, setIsDefault] = useState(true);
  const [finding, setFinding] = useState(false);
  const [downloadsAt, setDownloadsAt] = useState<DOMRect | null>(null);
  // One view serves every tab's menu, popover and dialogs; it is made ahead of the first, so that one opens as fast as the rest.
  const overlay = useOverlay("page", true);
  /** Whether a surface that takes the keyboard is up, so the keyboard is handed back when it goes. */
  const surfaced = useRef(false);
  const covered = useSyncExternalStore(subscribeCovered, isPageCovered);
  const [standIn, setStandIn] = useState<string | null>(null);
  // The page view is a native layer above the app's own drawing. On the way out a picture of it stands in while the view is hidden at once: it never pops off beside the fade.
  // A new tab is a page the app draws itself: no site is loaded, and no native view made, until an address is typed or one of its links is chosen (`launch`).
  const [ready, setReady] = useState(false);
  useSyncExternalStore(subscribeSnapshots, snapshotVersion);
  useEffect(() => {
    void restoreSnapshot(pointer.id);
  }, [pointer.id]);
  const [launch, setLaunch] = useState<{ tab: string; url: string } | null>(null);
  const launched = launch !== null && launch.tab === pointer.id ? launch.url : null;
  const blank = launched === null && (pointer.url === "" || pointer.url === "about:blank") && !pointer.pinned && litPage(pointer.id) === undefined;
  const [present, leave] = usePresence();
  useSyncExternalStore(subscribeLocal, localVersion);
  const engineState = warmOf(pointer.workspace_id)?.engine;
  const shownFailure = failure ?? openFailure(pointer.id) ?? (engineState?.state === "failed" ? engineState.message : null);
  const ask = askOf(pointer.id);
  const offer = offerOf(pointer.id);
  const fullscreen = useSyncExternalStore(subscribeFullscreen, getFullscreen);
  const taken = takesWindow(fullscreen, pointer.id);
  const allowed = barAllowed(fullscreen, pointer.id);
  const bar = useRef<HTMLDivElement>(null);
  const [hint, setHint] = useState(false);
  const [hover, setHover] = useState(false);
  const [typing, setTyping] = useState(false);
  const hoverTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** The pointer came to the bar (or its edge row), or left it: the bar follows after `wait`. */
  const hoverSoon = (next: boolean, wait: number) => {
    clearTimeout(hoverTimer.current);
    hoverTimer.current = setTimeout(() => setHover(next), wait);
  };
  const putBarAway = () => {
    clearTimeout(hoverTimer.current);
    setHover(false);
    setHint(false);
  };
  const shown = barShown(allowed, { hint, hover, typing, busy: blank || finding || menu !== null || downloadsAt !== null || fill !== null || sitePermissions || shownFailure !== null, covered });
  /** How the page view is placed now, read by the effect that reports it (which outlives a render). */
  const placing = useRef({ taken, allowed, shown });
  placing.current = { taken, allowed, shown };
  const shownNow = useRef(shown);
  shownNow.current = shown;
  const reportNow = useRef<() => void>(() => undefined);
  // Entering shows the bar for a moment (the first frame is the ordinary bar over the page, and it shows where the way back is), then the page covers it.
  useEffect(() => {
    if (!fullscreen.user) {
      putBarAway();
      return undefined;
    }
    setHint(true);
    const timer = setTimeout(() => setHint(false), HINT_MS);
    return () => clearTimeout(timer);
  }, [fullscreen.user]);
  // A press in the page, and the window losing focus, put the bar away at once.
  useEffect(() => {
    if (!allowed) {
      return undefined;
    }
    const stop = onPageDown(putBarAway);
    window.addEventListener("blur", putBarAway);
    return () => {
      stop();
      window.removeEventListener("blur", putBarAway);
      clearTimeout(hoverTimer.current);
    };
  }, [allowed]);
  // The title bar stays in his own full screen, so the pointer resting in it brings the bar as the top edge of the page does (at the screen's top edge in system full screen the macOS menu bar slides over the title bar and the two come together).
  useEffect(() => {
    const titlebar = document.querySelector(".titlebar");
    if (!allowed || titlebar === null) {
      return undefined;
    }
    const enter = () => hoverSoon(true, shownNow.current ? 0 : DWELL_MS);
    const out = () => hoverSoon(false, LINGER_MS);
    titlebar.addEventListener("pointerenter", enter);
    titlebar.addEventListener("pointerleave", out);
    return () => {
      titlebar.removeEventListener("pointerenter", enter);
      titlebar.removeEventListener("pointerleave", out);
    };
  }, [allowed]);
  const saveLogin = () =>
    engine.saveLogin(pointer.id).then(
      () => {
        clearOffer(pointer.id);
        note("Saved to Chaavi");
      },
      (error) => pushToast({ key: "web-login-saved", tone: "error", title: "Couldn’t save the login", body: failureWords(error) }),
    );
  const declineLogin = () => void engine.dropLogin(pointer.id).finally(() => clearOffer(pointer.id));
  const answer = (allowed: boolean) => {
    if (ask === undefined) {
      return;
    }
    engine
      .setPermission(ask.workspace, ask.origin, ask.permission, allowed)
      .then(() => {
        clearAsk(pointer.id);
        // The request already got its refusal; asking again with the answer in place is what lets the page use it.
        return allowed ? engine.control(pointer.id, { op: "reload" }) : undefined;
      })
      .catch((error) => pushToast({ key: "web-permission", tone: "error", title: "Couldn’t save the answer", body: failureWords(error) }));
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
    if (blank) {
      // A page the app draws itself: whatever page was on screen goes.
      void engine.hideAll().catch(() => undefined);
      return undefined;
    }
    let cancelled = false;
    const place = () => pageRectFor(measure(element), placing.current.taken, placing.current.allowed, placing.current.shown, bar.current?.getBoundingClientRect().top ?? 0);
    const rect = place();
    const warm = litPage(pointer.id) !== undefined;
    // The tab is marked lit before the page is created: the engine reports its load as it goes, and a report for a tab not yet marked would be dropped.
    let light: Promise<unknown>;
    if (litPage(pointer.id) === undefined) {
      // A pinned tab opens at its bookmark, whatever page it was left on.
      const start = launched ?? (pointer.pinned && pointer.pinned_url !== undefined && pointer.pinned_url !== "" ? pointer.pinned_url : pointer.url);
      markLit(pointer.id, start);
      // The engine puts the view on screen once the page has painted, over the picture the slot holds; it is never seen blank.
      light = engine.open(pointer.id, pointer.workspace_id, start === "" ? "about:blank" : start, rect).catch((error) => {
        markDim(pointer.id);
        throw error;
      });
    } else {
      light = engine.show(pointer.id, true, rect);
    }
    setPageLayer(visiblePart(rect, window.innerHeight));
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
    let frame = 0;
    let sent = rect;
    const report = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const next = place();
        // An observer fires once as it starts and on every layout that leaves the region where it was; only a move or a resize is sent on.
        if (next.x === sent.x && next.y === sent.y && next.width === sent.width && next.height === sent.height) {
          return;
        }
        sent = next;
        flash("page_rect", `${next.width}x${next.height} at ${next.x},${next.y}`);
        setPageLayer(visiblePart(next, window.innerHeight));
        void engine.setRect(next).catch(() => undefined);
      });
    };
    reportNow.current = report;
    const observer = new ResizeObserver(report);
    observer.observe(element);
    observer.observe(document.body);
    window.addEventListener("resize", report);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      cancelAnimationFrame(seen);
      observer.disconnect();
      window.removeEventListener("resize", report);
      reportNow.current = () => undefined;
      setPageLayer(null);
    };
    // The page is lit once per opening of this tab; later address changes arrive as engine events. Nothing is hidden here: the next tab's show takes this page off.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pointer.id, blank]);

  // Full screen coming or going, and the bar coming up or tucking, move the page view without the slot changing size, which no observer sees. A bar that
  // tucks hands the keyboard back to the page (it may have been in the address).
  const barWas = useRef(shown);
  useEffect(() => {
    reportNow.current();
    const tucked = barWas.current && !shown;
    barWas.current = shown;
    if (tucked && allowed && !blank && !isPageCovered() && litPage(pointer.id) !== undefined) {
      void engine.show(pointer.id, true).catch(() => undefined);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taken, allowed, shown]);

  // When the viewer itself goes (a box tab or no tab takes the region), the page on screen goes with it.
  useEffect(() => () => void engine.hideAll().catch(() => undefined), [engine]);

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
      void engine.hideAll().catch(() => undefined).finally(done);
      return;
    }
    engine
      .snapshot(pointer.id)
      .then((picture) => {
        setStandIn(picture);
        return engine.hideAll();
      })
      .catch(() => undefined)
      .finally(done);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [present]);

  // While the page shows, its picture is kept fresh: every few seconds, and once a load settles, so a layer or a switch away never shows an old one.
  useEffect(() => {
    if (blank || !ready || covered || litPage(pointer.id) === undefined) {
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
  }, [blank, covered, pointer.id, tab.loading, ready]);

  // The native page view is above everything the app draws. While a popover, menu, tooltip or modal of the app is over its area, a picture of the page stands in for it
  // and the view is hidden (sound goes on playing); when the layer goes, the view comes back and takes the keyboard again.
  useEffect(() => {
    if (!covered || blank) {
      return undefined;
    }
    let current = true;
    flash("stand_in_on", pointer.id);
    const requested = coveredSince();
    const kept = snapshotOf(pointer.id);
    if (kept !== undefined) {
      // The picture kept while the page showed stands in at once, so the layer is never drawn under the page while the engine is asked for one.
      setStandIn(kept);
      void engine.hideAll().then(() => logLine("info", `modal_cover ${Math.round(performance.now() - requested)} ms (kept picture)`, "tab_timing"), () => undefined);
    } else {
      engine
        .snapshot(pointer.id)
        .then((picture) => {
          if (current) {
            rememberSnapshot(pointer.id, picture);
            setStandIn(picture);
            return engine.hideAll().then(() => logLine("info", `modal_cover ${Math.round(performance.now() - requested)} ms (captured)`, "tab_timing"));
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
      void engine.show(pointer.id, !typing).then(() => logLine("info", `modal_restore ${Math.round(performance.now() - closed)} ms`, "tab_timing"), () => undefined);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [covered, pointer.id, blank]);

  const pageHost = () => new URL(tab.url).hostname;
  const hostOf = () => {
    try {
      return pageHost();
    } catch {
      return "";
    }
  };
  const raiseFill = async () => {
    const box = region.current?.getBoundingClientRect();
    if (box === undefined) {
      return;
    }
    const anchor = new DOMRect(box.right - 372, box.top + 6, 1, 1);
    setFill({ anchor, state: { kind: "loading" } });
    try {
      const found = await engine.evaluate(pointer.id, "(()=>{const v=(e)=>{const r=e.getBoundingClientRect();return r.width>4&&r.height>4};const i=[...document.querySelectorAll('input')].filter(v);const t=(e)=>(e.getAttribute('autocomplete')||'').toLowerCase();return JSON.stringify(i.some(e=>t(e).includes('cc-number'))?'payment':i.some(e=>t(e).includes('one-time-code'))&&!i.some(e=>e.type==='password')?'otp':'login')})()");
      const kind = JSON.parse(JSON.parse(found) as string) as NasWebFieldFocus["kind"];
      const offer = await localFillSource(pointer.id, pageHost).offer({ type: "tab_field_focus", tab: pointer.id, form: "", field: "", rect: { x: 0, y: 0, width: 0, height: 0 }, gesture: true, kind });
      setFill({ anchor, state: { kind: "offer", offer } });
    } catch (error) {
      if (/locked/i.test(failureWords(error))) {
        setFill({ anchor, state: { kind: "locked" } });
        return;
      }
      setFill({ anchor, state: { kind: "unreachable" } });
      pushToast({ key: "web-fill", tone: "error", title: "Couldn’t reach Chaavi", body: failureWords(error) });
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
    { id: "find", label: "Find in page", icon: "search", shortcut: "mod+f", run: () => setFinding(true) },
    { id: "print", label: "Print", icon: "download", run: () => void control({ op: "print" }) },
    { id: "site-permissions", label: "Site permissions", icon: "shield", run: () => setSitePermissions(true) },
  ];
  const defaultBrowserActions: ActionList = isDefault ? [] : ["separator", { id: "default-browser", label: "Make Dadi your default browser", icon: "globe", run: makeDefault }];
  const control = (action: BrowserControl) =>
    blank ? Promise.resolve() : engine.control(pointer.id, action).catch((error) => pushToast({ key: "web-local", tone: "error", title: "Couldn’t do that", body: failureWords(error) }));
  const step = (action: "back" | "forward" | "reload" | "stop") => void control({ op: action });
  const siblings = (() => {
    const sections = tabsOf(tree, tab.workspace_id);
    return owned ? [] : [...sections.pinned, ...sections.temporary];
  })();
  const closeTab = async () => {
    // Close unloads the page and keeps the tab; a tab that is only a pointer has nothing to close, and deleting it is an explicit act.
    if (litPage(pointer.id) === undefined) {
      return;
    }
    const next = neighbourAfterClose(siblings, tab.id);
    try {
      await actions.closeTab(tab.id);
      setOpenTab(next);
    } catch (error) {
      pushToast({ key: "web-close", tone: "error", title: "Couldn’t close the tab", body: failureWords(error) });
    }
  };
  const zoomBy = (direction: 1 | 0 | -1) => void control({ op: "zoom", scale: stepZoom(pointer.id, direction) });
  const newTab = () =>
    void actions
      .createTab(tab.workspace_id, "about:blank", placeAfterOpener(pointer))
      .then((created) => setOpenTab(created.id))
      .catch((error) => pushToast({ key: "web-new-tab", tone: "error", title: "Couldn’t open a tab", body: failureWords(error) }));
  const goToTab = (step: 1 | -1) => {
    const target = tabAtStep(siblings.map((other) => other.id), tab.id, step);
    if (target !== null) {
      setOpenTab(target);
    }
  };
  const reopenTab = () => {
    const url = takeClosed(tab.workspace_id);
    if (url === undefined) {
      return;
    }
    actions
      .createTab(tab.workspace_id, url)
      .then((created) => setOpenTab(created.id))
      .catch((error) => pushToast({ key: "web-new-tab", tone: "error", title: "Couldn’t reopen the tab", body: failureWords(error) }));
  };
  const deps: ViewerActionDeps = {
    blocked: null,
    navigate: step,
    copyAddress: () => void copyAddress(tab.url),
    updatePinned: pinUpdateCase(tab) === "update" || pinUpdateCase(tab) === "edit" ? () => void actions.updatePinned(tab) : undefined,
    zoomIn: () => zoomBy(1),
    zoomOut: () => zoomBy(-1),
    fit: () => zoomBy(0),
    fullScreen: blank && !fullscreen.user ? undefined : { on: fullscreen.user, toggle: () => sendFullscreen({ type: "toggle" }) },
    ...(owned ? {} : { pin: (pinned: boolean) => void actions.placeTab(tab.id, pinned ? "pinned" : "temporary", tabsOf(tree, tab.workspace_id)[pinned ? "pinned" : "temporary"].length), close: () => void closeTab() }),
  };
  useMenuAction("tab.openLocation", () => setEditRequest((n) => n + 1));
  useMenuAction("find.open", () => setFinding(true));
  useMenuAction("tab.reload", () => step("reload"));
  useMenuAction("tab.stop", () => step("stop"), tab.loading);
  useMenuAction("tab.close", () => void closeTab(), !owned);
  useMenuAction("tab.new", newTab, !owned);
  useMenuAction("tab.zoomIn", () => zoomBy(1));
  useMenuAction("tab.zoomOut", () => zoomBy(-1));
  useMenuAction("tab.zoomActual", () => zoomBy(0));
  useMenuAction("tab.pin", () => deps.pin?.(!tab.pinned), !owned);
  useEffect(() => {
    setMenuLabel("tab.pin", tab.pinned ? "Unpin Tab" : null);
    return () => setMenuLabel("tab.pin", null);
  }, [tab.pinned]);
  useMenuAction("tab.reopen", reopenTab, !owned);
  useMenuAction("tab.fullscreen", () => sendFullscreen({ type: "toggle" }), fullscreen.user || !blank);
  useMenuAction("tab.next", () => goToTab(1), siblings.length > 1);
  useMenuAction("tab.prev", () => goToTab(-1), siblings.length > 1);
  useMenuAction("tab.back", () => step("back"), tab.can_back);
  useMenuAction("tab.forward", () => step("forward"), tab.can_forward);
  useMenuAction("tab.print", () => void control({ op: "print" }));
  useMenuAction("site.permissions", () => setSitePermissions(true));
  useMenuAction("tab.updatePinned", () => void actions.updatePinned(tab), !owned && (pinUpdateCase(tab) === "update" || pinUpdateCase(tab) === "edit"));
  useMenuAction("tab.copyLink", () => void copyTabAddress(tab.url), tab.url !== "");
  useTabSelect(siblings);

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

  // A login the page submitted, and a permission it asked for, are asked under the address bar: they never take room from the page, and they go when answered or when the page moves on.
  useEffect(() => {
    if (offer === undefined) {
      closePrompt(loginKey(pointer.id));
    } else if (neverSavedHosts().includes(offer.host)) {
      declineLogin();
    } else {
      showPrompt(loginPrompt(offer, pointer.id, { save: () => void saveLogin(), later: declineLogin, never: () => { neverSaveFor(offer.host); declineLogin(); } }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [offer?.host, offer?.username]);
  useEffect(() => {
    if (ask === undefined) {
      closePrompt(permissionKey(pointer.id));
    } else {
      showPrompt(permissionPrompt(ask, pointer.id, { answer, dropped: () => clearAsk(pointer.id) }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ask?.origin, ask?.permission]);
  useEffect(
    () => () => {
      closePrompt(loginKey(pointer.id));
      closePrompt(permissionKey(pointer.id));
    },
    [pointer.id],
  );

  const menuList: ActionList = [...menuActions(tab, deps), ...pageActions, ...defaultBrowserActions];
  useEffect(() => {
    const failed = (error: unknown) => pushToast({ key: "web-overlay", tone: "error", title: "Couldn’t open that", body: failureWords(error) });
    if (asked !== null) {
      return;
    }
    if (menu !== null || downloadsAt !== null || fill !== null || sitePermissions) {
      surfaced.current = true;
    }
    if (menu !== null) {
      const { rows, run } = describeActions(menuList);
      void overlay.open({ kind: "menu", actions: rows, width: 220 }, menu, { action: run, dismiss: () => setMenu(null) }).catch(failed);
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
    } else if (fill !== null) {
      const state = fill.state;
      void overlay
        .open({ kind: "fill", state, host: hostOf(), now: Date.now() }, fill.anchor, {
          fill: async (item, confirmOrigin) => {
            if (state.kind === "offer") {
              await localFillSource(pointer.id, pageHost).fill(state.offer.offer, item, confirmOrigin);
            }
          },
          action: (id) => {
            if (id === "unlock") {
              void confirmOwner("Unlock Chaavi to fill a login").then(() => raiseFill(), (error) => pushToast({ key: "web-fill", tone: "error", title: "Couldn’t unlock Chaavi", body: failureWords(error) }));
            }
          },
          dismiss: () => setFill(null),
        })
        .catch(failed);
    } else if (sitePermissions) {
      void overlay.open({ kind: "permissions", workspace: pointer.workspace_id }, null, { dismiss: () => setSitePermissions(false) }).catch(failed);
    } else {
      void overlay.close().catch(() => undefined);
      if (surfaced.current) {
        // The surface's view is kept, and had the keyboard: it goes back to the page, or to the app when a field of the app is being typed in.
        surfaced.current = false;
        const typing = document.activeElement instanceof HTMLElement && document.activeElement.matches("input,textarea,select,[contenteditable]");
        if (typing) {
          void focusApp().catch(() => undefined);
        } else if (!blank && !isPageCovered() && litPage(pointer.id) !== undefined) {
          void engine.show(pointer.id, true).catch(() => undefined);
        }
      }
    }
    // The surface is described once per opening; its own state lives in its view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [menu, downloadsAt, fill, sitePermissions, asked === null]);

  // With the bar tucked the page sits above where its slot is drawn, by the bar's height.
  const lift = taken && allowed && !shown ? Math.max(0, (region.current?.getBoundingClientRect().top ?? EDGE_PX) - (bar.current?.getBoundingClientRect().top ?? 0) - EDGE_PX) : 0;
  useFieldChip({ tab: pointer.id, region, lift, host: hostOf(), field: fieldOf(pointer.id), busy: menu !== null || downloadsAt !== null || fill !== null || sitePermissions || asked !== null });

  return (
    <div className="web-page flex min-h-0 flex-1 flex-col">
      <div
        ref={bar}
        className="web-bar flex-none"
        hidden={taken && !allowed}
        data-shown={allowed && shown ? "" : undefined}
        onPointerEnter={allowed ? () => hoverSoon(true, shown ? 0 : DWELL_MS) : undefined}
        onPointerLeave={allowed ? () => hoverSoon(false, LINGER_MS) : undefined}
        onKeyDown={allowed ? (event) => (event.key === "Escape" ? putBarAway() : undefined) : undefined}
      >
      <Toolbar
        tab={tab}
        downloads={localDownloads()}
        blocked={null}
        zoom={zoomOf(pointer.id)}
        fillReady={tab.state === "live"}
        editRequest={editRequest}
        onNavigate={step}
        onGo={(url) => (blank ? Promise.resolve(setLaunch({ tab: pointer.id, url })) : engine.control(tab.id, { op: "navigate", url })).catch((error) => pushToast({ key: "web-navigate", tone: "error", title: "Couldn’t do that", body: failureWords(error) }))}
        onFit={() => zoomBy(0)}
        onFill={() => void raiseFill()}
        onDownloads={setDownloadsAt}
        onMenu={setMenu}
        fullscreen={allowed}
        onEditing={setTyping}
        onLeave={() => (allowed ? sendFullscreen({ type: "toggle" }) : setOpenTab(null))}
      />
      {finding ? <FindBar onFind={(query, backwards) => void control({ op: "find", query, backwards })} onCount={async (query) => Number(JSON.parse(await engine.evaluate(pointer.id, countScript(query))))} onClose={closeFind} /> : null}
      </div>
      {/* In full screen the slot is as tall as the page view (the window, less the edge row under his own full screen) whether or not the bar is up, so the picture that stands in is never a different size from the page. */}
      <div ref={region} className="relative min-h-0 flex-1" data-local-page="" style={taken ? { flex: "none", height: allowed ? `calc(100dvh - ${TITLEBAR_PX}px - ${EDGE_PX}px)` : "100dvh" } : undefined}>
        {/* A new tab in full screen is a plain ground under the bar, its address ready: the app's own blank page, with its links into Dadi, is not shown on a shared screen. */}
        {blank && !taken ? <BlankTab tree={tree} tab={tab} onOpen={(url) => setLaunch({ tab: pointer.id, url })} /> : null}
        {blank ? null : <PageSlot picture={standIn ?? snapshotOf(pointer.id)} ready={ready} tab={tab} />}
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
 * screen) the tab's mark and name over a quiet progress line, on the ground the rest of the app has, so the slot is never empty and never flashes. A tab
 * chosen cross-fades in over the one before; the picture does not move, because the page arrives exactly over it.
 */
function PageSlot({ picture, ready, tab }: { picture: string | undefined; ready: boolean; tab: NasWebTab }) {
  return (
    <AnimatePresence>
      <motion.div key={tab.id} data-page-slot="" className="pointer-events-none absolute inset-0" style={{ background: "var(--bone)" }} {...SLOT_IN}>
        {picture !== undefined ? (
          <img src={picture} alt="" draggable={false} data-page-picture="" className="absolute inset-0 size-full" style={{ objectFit: "fill" }} />
        ) : ready ? null : (
          <motion.div data-page-picture="" data-waiting="" className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-ink-muted" aria-hidden initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: SLOW_S, ease: EASE }}>
            <TabMark tab={tab} size={28} />
            <span className="max-w-[60%] truncate text-[13px]">{tabName(tab)}</span>
            <span className="relative h-[2px] w-24 overflow-hidden rounded-full" style={{ background: "var(--rule)" }}>
              <motion.span className="absolute inset-y-0 left-0 w-1/3 rounded-full" style={{ background: "var(--sage-text)" }} animate={{ x: ["-100%", "300%"], opacity: [0.35, 1, 0.35] }} transition={{ duration: BREATH_S / 2, ease: "easeInOut", repeat: Infinity }} />
            </span>
          </motion.div>
        )}
      </motion.div>
    </AnimatePresence>
  );
}
