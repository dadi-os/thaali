import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { nas } from "../../../shared/api";
import { logLine } from "../../../shared/lib/log";
import { setOpenTab } from "../../../contexts/webTab";
import { pushToast } from "../../../contexts/toasts";
import { browserEngine, defaultBrowserStatus, setDefaultBrowser, type BrowserControl, type PageRect } from "../../../shared/desktop/browser";
import { copyText } from "../../../shared/desktop/clipboard";
import { useShortcut } from "../../../shared/interaction/shortcuts";
import type { ActionList } from "../../../shared/interaction/actions";
import { AnchoredMenu } from "../../../shared/overlay/AnchoredMenu";
import type { NasWebFieldFocus, NasWebTab, NasWebTree } from "../../../types/nas";
import { failureWords, useWebActions } from "../data/useWebActions";
import { Toolbar } from "../viewer/chrome";
import { menuActions, type ViewerActionDeps } from "../viewer/viewerActions";
import { isSystemOwned, tabsOf } from "../tree";
import { FillPopover, type FillState } from "../viewer/FillPopover";
import { localFillSource } from "./fillSource";
import { PermissionsDialog } from "./PermissionsDialog";
import { countScript, FindBar, LoginBar, PermissionBar } from "./bars";
import { askOf, clearAsk, clearOffer, offerOf, litPage, localVersion, markDim, markLit, subscribeLocal, withLocalState } from "./store";

/** The page region of the window in logical pixels, measured from the element that holds it. */
function measure(element: HTMLElement): PageRect {
  const box = element.getBoundingClientRect();
  return { x: Math.round(box.left), y: Math.round(box.top), width: Math.max(1, Math.round(box.width)), height: Math.max(1, Math.round(box.height)) };
}

/**
 * A tab whose page runs on this device. The toolbar is the same one a box tab has; below it is an empty region the native page is laid over. Opening the tab lights it
 * (the page starts here, in the tab's workspace profile); leaving hides the page but keeps it running. The region reports its rect whenever it moves or resizes.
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
  const [fill, setFill] = useState<{ state: FillState; anchor: DOMRect } | null>(null);
  const [isDefault, setIsDefault] = useState(true);
  const [finding, setFinding] = useState(false);
  const [backdrop, setBackdrop] = useState<string | null>(null);
  const [sitePermissions, setSitePermissions] = useState(false);
  useSyncExternalStore(subscribeLocal, localVersion);
  const ask = askOf(pointer.id);
  const offer = offerOf(pointer.id);
  const saveLogin = () =>
    engine.saveLogin(pointer.id).then(
      () => {
        clearOffer(pointer.id);
        pushToast({ key: "web-login-saved", tone: "info", title: "Saved to Chaavi" });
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
    let cancelled = false;
    const rect = measure(element);
    // The tab is marked lit before the page is created: the engine reports its load as it goes, and a report for a tab not yet marked would be dropped.
    let light: Promise<unknown>;
    if (litPage(pointer.id) === undefined) {
      markLit(pointer.id, pointer.url);
      light = engine.open(pointer.id, pointer.workspace_id, pointer.url === "" ? "about:blank" : pointer.url, rect).catch((error) => {
        markDim(pointer.id);
        throw error;
      });
    } else {
      light = engine.show(pointer.id).then(() => engine.setRect(rect));
    }
    light
      .then(() => {
        setFailure(null);
        nas.web.opened(pointer.id).catch((error) => logLine("warn", `web opened ${pointer.id}: ${failureWords(error)}`));
      })
      .catch((error) => !cancelled && setFailure(failureWords(error)));
    let frame = 0;
    const report = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => void engine.setRect(measure(element)).catch(() => undefined));
    };
    const observer = new ResizeObserver(report);
    observer.observe(element);
    observer.observe(document.body);
    window.addEventListener("resize", report);
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      observer.disconnect();
      window.removeEventListener("resize", report);
      void engine.hideAll();
    };
    // The page is lit once per opening of this tab; later address changes arrive as engine events.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pointer.id]);

  useEffect(() => {
    let cancelled = false;
    if (menu === null && fill === null && !sitePermissions) {
      void engine.show(pointer.id).then(() => !cancelled && setBackdrop(null), () => undefined);
    } else {
      // A native page cannot sit under DOM, so a picture of it holds its place while the page keeps running beneath.
      void engine
        .snapshot(pointer.id)
        .then((picture) => !cancelled && setBackdrop(picture))
        .catch(() => undefined)
        .finally(() => !cancelled && void engine.hideAll().catch(() => undefined));
    }
    return () => {
      cancelled = true;
    };
  }, [menu, fill, sitePermissions, engine, pointer.id]);

  const pageHost = () => new URL(tab.url).hostname;
  const raiseFill = async () => {
    const box = region.current?.getBoundingClientRect();
    if (box === undefined) {
      return;
    }
    const anchor = new DOMRect(box.right - 372, box.top + 6, 1, 1);
    try {
      const found = await engine.evaluate(pointer.id, "(()=>{const v=(e)=>{const r=e.getBoundingClientRect();return r.width>4&&r.height>4};const i=[...document.querySelectorAll('input')].filter(v);const t=(e)=>(e.getAttribute('autocomplete')||'').toLowerCase();return JSON.stringify(i.some(e=>t(e).includes('cc-number'))?'payment':i.some(e=>t(e).includes('one-time-code'))&&!i.some(e=>e.type==='password')?'otp':'login')})()");
      const kind = JSON.parse(JSON.parse(found) as string) as NasWebFieldFocus["kind"];
      const offer = await localFillSource(pointer.id, pageHost).offer({ type: "tab_field_focus", tab: pointer.id, form: "", field: "", rect: { x: 0, y: 0, width: 0, height: 0 }, gesture: true, kind });
      setFill({ anchor, state: { kind: "offer", offer } });
    } catch (error) {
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
    engine.control(pointer.id, action).catch((error) => pushToast({ key: "web-local", tone: "error", title: "Couldn’t do that", body: failureWords(error) }));
  const step = (action: "back" | "forward" | "reload" | "stop") => void control(action === "stop" ? { op: "reload" } : { op: action });
  const siblings = (() => {
    const sections = tabsOf(tree, tab.workspace_id);
    return owned ? [] : [...sections.pinned, ...sections.temporary];
  })();
  const closeTab = async () => {
    const at = siblings.findIndex((other) => other.id === tab.id);
    const next = siblings[at + 1] ?? siblings[at - 1] ?? null;
    try {
      await engine.close(tab.id);
      markDim(tab.id);
      await actions.closeTab(tab.id);
      setOpenTab(next?.id ?? null);
    } catch (error) {
      pushToast({ key: "web-close", tone: "error", title: "Couldn’t close the tab", body: failureWords(error) });
    }
  };
  const deps: ViewerActionDeps = {
    blocked: null,
    navigate: step,
    copyAddress: () => void copyText(tab.url),
    zoomIn: () => void control({ op: "zoom", scale: 1.1 }),
    zoomOut: () => void control({ op: "zoom", scale: 0.9 }),
    fit: () => void control({ op: "zoom", scale: 1 }),
    ...(owned ? {} : { pin: (pinned: boolean) => void actions.placeTab(tab.id, pinned ? "pinned" : "temporary", tabsOf(tree, tab.workspace_id)[pinned ? "pinned" : "temporary"].length), close: () => void closeTab() }),
  };
  useShortcut("mod+l", () => setEditRequest((n) => n + 1));
  useShortcut("mod+f", () => setFinding(true));
  useShortcut("mod+r", () => step("reload"));
  useShortcut("mod+w", () => !owned && void closeTab());
  useShortcut("mod+[", () => tab.can_back && step("back"));
  useShortcut("mod+]", () => tab.can_forward && step("forward"));

  return (
    <div className="web-page flex min-h-0 flex-1 flex-col">
      <Toolbar
        tab={tab}
        downloads={[]}
        blocked={null}
        zoom={1}
        fillReady={tab.state === "live"}
        editRequest={editRequest}
        onNavigate={step}
        onGo={(url) => engine.control(tab.id, { op: "navigate", url }).catch((error) => pushToast({ key: "web-navigate", tone: "error", title: "Couldn’t do that", body: failureWords(error) }))}
        onFit={() => undefined}
        onFill={() => void raiseFill()}
        onDownloads={() => undefined}
        onMenu={setMenu}
        onLeave={() => setOpenTab(null)}
      />
      {ask === undefined ? null : <PermissionBar ask={ask} onAnswer={answer} />}
      {offer === undefined ? null : <LoginBar offer={offer} onSave={() => void saveLogin()} onDecline={declineLogin} />}
      {finding ? <FindBar onFind={(query, backwards) => void control({ op: "find", query, backwards })} onCount={async (query) => Number(JSON.parse(await engine.evaluate(pointer.id, countScript(query))))} onClose={closeFind} /> : null}
      <div ref={region} className="relative min-h-0 flex-1" data-local-page="">
        {backdrop === null ? null : <img src={backdrop} alt="" aria-hidden className="absolute inset-0 h-full w-full object-fill" draggable={false} />}
        {failure === null ? null : (
          <p role="alert" className="absolute inset-0 flex items-center justify-center p-8 text-center text-[14px] text-ink-muted">
            {failure}
          </p>
        )}
      </div>
      {fill === null ? null : (
        <FillPopover
          state={fill.state}
          anchor={fill.anchor}
          host={(() => { try { return pageHost(); } catch { return ""; } })()}
          now={Date.now()}
          onFill={async (item, confirmOrigin) => {
            if (fill.state.kind === "offer") {
              await localFillSource(pointer.id, pageHost).fill(fill.state.offer.offer, item, confirmOrigin);
            }
          }}
          onDismiss={() => setFill(null)}
        />
      )}
      <PermissionsDialog open={sitePermissions} workspace={pointer.workspace_id} onClose={() => setSitePermissions(false)} />
      <AnchoredMenu actions={[...menuActions(tab, deps), ...pageActions, ...defaultBrowserActions]} anchor={menu} onClose={() => setMenu(null)} width={220} />
    </div>
  );
}
