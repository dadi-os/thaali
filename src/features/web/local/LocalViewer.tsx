import { useEffect, useRef, useState } from "react";
import { setOpenTab } from "../../../contexts/webTab";
import { pushToast } from "../../../contexts/toasts";
import { browserEngine, defaultBrowserStatus, setDefaultBrowser, type BrowserControl, type PageRect } from "../../../shared/desktop/browser";
import { copyText } from "../../../shared/desktop/clipboard";
import { useShortcut } from "../../../shared/interaction/shortcuts";
import type { ActionList } from "../../../shared/interaction/actions";
import { AnchoredMenu } from "../../../shared/overlay/AnchoredMenu";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { failureWords, useWebActions } from "../data/useWebActions";
import { Toolbar } from "../viewer/chrome";
import { menuActions, type ViewerActionDeps } from "../viewer/viewerActions";
import { isSystemOwned, tabsOf } from "../tree";
import { litPage, markDim, markLit, withLocalState } from "./store";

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
  const [isDefault, setIsDefault] = useState(true);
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
    const light = litPage(pointer.id) === undefined ? engine.open(pointer.id, pointer.workspace_id, pointer.url === "" ? "about:blank" : pointer.url, rect).then(() => markLit(pointer.id, pointer.url)) : engine.show(pointer.id).then(() => engine.setRect(rect));
    light.then(() => setFailure(null)).catch((error) => !cancelled && setFailure(failureWords(error)));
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
    void (menu === null ? engine.show(pointer.id) : engine.hideAll()).catch(() => undefined);
  }, [menu, engine, pointer.id]);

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
        fillReady={false}
        editRequest={editRequest}
        onNavigate={step}
        onGo={(url) => engine.control(tab.id, { op: "navigate", url }).catch((error) => pushToast({ key: "web-navigate", tone: "error", title: "Couldn’t do that", body: failureWords(error) }))}
        onFit={() => undefined}
        onFill={() => undefined}
        onDownloads={() => undefined}
        onMenu={setMenu}
        onLeave={() => setOpenTab(null)}
      />
      <div ref={region} className="relative min-h-0 flex-1" data-local-page="">
        {failure === null ? null : (
          <p role="alert" className="absolute inset-0 flex items-center justify-center p-8 text-center text-[14px] text-ink-muted">
            {failure}
          </p>
        )}
      </div>
      <AnchoredMenu actions={[...menuActions(tab, deps), ...defaultBrowserActions]} anchor={menu} onClose={() => setMenu(null)} width={220} />
    </div>
  );
}
