import { useMountFlash } from "../shared/diagnostics/flash";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { PAGE_CHORDS } from "../features/web/local/pageKeys";
import { useDismiss } from "../shared/interaction/dismiss";
import { useChords } from "../shared/interaction/shortcuts";
import { MenuSurface } from "../shared/overlay/Menu";
import { menuPlacement } from "../shared/overlay/AnchoredMenu";
import type { ToastModule } from "../contexts/toasts";
import type { Action, ActionList } from "../shared/interaction/actions";
import { FillPopover } from "../features/web/viewer/FillPopover";
import { ToastStack } from "../shared/overlay/ToastStack";
import { PromptCard } from "../shared/overlay/PromptCard";
import { detectDesktopOs } from "../shared/desktop/os";
import { ChipList } from "../features/web/local/ChipList";
import { DisplayPanel } from "../features/web/local/DisplayPanel";
import { PermissionsPanel } from "../features/web/local/PermissionsPanel";
import { onOverlayReply, onOverlaySurface, placeOverlay, readOverlaySurface, sendOverlayEvent, type OverlayAction, type OverlayCard, type OverlayFrame, type OverlayRect, type OverlayShadow, type OverlaySurface } from "../shared/desktop/overlay";

const asActions = (rows: OverlayAction[], id: string): ActionList =>
  rows.map((row): Action | "separator" => (row === "separator" ? row : { ...row, run: () => sendOverlayEvent({ id, type: "action", action: row.id }) }));

/** Where the surface goes, from its measured size: next to its anchor, or centred in the window when it has none. */
export function placeSurface(frame: OverlayFrame, size: { width: number; height: number }): OverlayRect {
  if (frame.pin !== undefined) {
    return { x: Math.max(0, Math.round(frame.win.width - frame.pin.right - size.width)), y: frame.pin.bottom !== undefined ? Math.max(0, Math.round(frame.win.height - frame.pin.bottom - size.height)) : (frame.pin.top ?? 0), ...size };
  }
  if (frame.anchor === null) {
    return { x: Math.max(0, Math.round((frame.win.width - size.width) / 2)), y: Math.max(0, Math.round((frame.win.height - size.height) / 2)), ...size };
  }
  const { left, top } = menuPlacement(frame.anchor, size.height, size.width, frame.win);
  return { x: Math.round(left), y: Math.round(top), ...size };
}

/** Room under the toast stack for a toast to rise from, in px; the view is that much taller and sits that much lower. */
const TOAST_RISE = 12;
/** Room kept above the toast stack, in px, so a toast opening its detail or one more arriving does not resize the view (a resized view shows a stale frame). */
const TOAST_HEADROOM = 84;
/** The shadow under a card where the view is cut to its cards (opacity, blur radius, drop): `--shadow-deep` of the theme, light and dark. */
const SHADOW_LIGHT: OverlayShadow = [0.1, 20, 12];
const SHADOW_DARK: OverlayShadow = [0.45, 24, 16];

const round = (n: number) => Math.round(n * 2) / 2;

/** How see-through `element` is drawn inside `root`: its own opacity times that of everything between them. */
function opacityWithin(element: Element, root: Element): number {
  let opacity = 1;
  for (let node: Element | null = element; node !== null && node !== root; node = node.parentElement) {
    const own = getComputedStyle(node).opacity;
    opacity *= own === "" ? 1 : Number(own);
  }
  return Number.isFinite(opacity) ? Math.round(opacity * 100) / 100 : 1;
}

/** The cards `root` draws (toasts, floating panels; `root` itself when it marks none), where each is in the view right now. */
export function cardsOf(root: HTMLElement): OverlayCard[] {
  const marked = [...root.querySelectorAll(".tst, .floating")];
  const outer = marked.filter((element) => !marked.some((other) => other !== element && other.contains(element)));
  return (outer.length === 0 ? [root] : outer).map((element): OverlayCard => {
    const box = element.getBoundingClientRect();
    return [round(box.left), round(box.top), round(box.width), round(box.height), parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0, opacityWithin(element, root)];
  });
}

/**
 * The second React root of the app: one surface (a menu, the Chaavi popover, the site permissions, the toasts) in a view of its own, drawn above a running page.
 * The view is kept between surfaces, outside the window: when a surface arrives it is drawn there, and once it has been drawn the view is placed, so nothing
 * of the surface before it is ever seen. It then follows its content every frame (a toast rising, gliding or fading) and reports choices and dismissal to the
 * window that opened it. On macOS the view is cut to the rounded cards it draws, with their shadow, so a card looks as it does in the app; elsewhere the view
 * is an opaque rectangle, so the card fills it square and nothing moves inside it.
 */
export function Overlay({ id }: { id: string }) {
  useMountFlash(`overlay:${id}`);
  const [loaded, setLoaded] = useState<{ surface: OverlaySurface; frame: OverlayFrame } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const replies = useRef(new Map<number, (error: string | null) => void>());
  /** Whether the view is on screen for the surface it holds; false while it is kept outside the window. */
  const placed = useRef(false);
  /** The largest the toast view has been in this showing: it only grows while it is on screen. */
  const grown = useRef({ width: 0, height: 0 });
  const shaped = detectDesktopOs() === "macos";
  const dismiss = () => void sendOverlayEvent({ id, type: "dismiss" });
  /** Set while the surface is a question the page waits on: pressing elsewhere leaves it up. */
  const stays = useRef(false);

  useDismiss({ open: true, onDismiss: dismiss, surface: box, outside: false });
  // Browser chords pressed while this view has focus run in the window that opened it.
  useChords(PAGE_CHORDS, (key) => void sendOverlayEvent({ id, type: "key", key }));

  useEffect(() => {
    document.body.style.background = "var(--bone)";
    const read = () =>
      readOverlaySurface(id).then(
        (raw) => {
          if (raw === null || raw.kind === "idle") {
            placed.current = false;
            grown.current = { width: 0, height: 0 };
          }
          setLoaded(raw === null || raw.kind === "idle" ? null : { surface: raw, frame: raw.frame });
        },
        (error) => setFailure(String(error)),
      );
    // Listening comes first, so a surface replaced while this one boots is not missed.
    const replaced = onOverlaySurface((changed) => {
      if (changed === id) {
        void read();
      }
    });
    void replaced.then(read);
    const stop = onOverlayReply((reply) => {
      if (reply.id === id) {
        replies.current.get(reply.request)?.(reply.error);
        replies.current.delete(reply.request);
      }
    });
    // A press outside lands in another view, which takes focus from this one.
    const blurred = () => (stays.current ? undefined : dismiss());
    window.addEventListener("blur", blurred);
    return () => {
      window.removeEventListener("blur", blurred);
      void replaced.then((off) => off());
      void stop.then((off) => off());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    const element = box.current;
    if (element === null || loaded === null) {
      return undefined;
    }
    const toasts = loaded.surface.kind === "toasts";
    stays.current = loaded.surface.kind === "prompt" && loaded.surface.prompt.edit === null;
    const focus = loaded.surface.kind !== "chip" && !toasts && !stays.current;
    const shadow = window.matchMedia("(prefers-color-scheme: dark)").matches ? SHADOW_DARK : SHADOW_LIGHT;
    let live = true;
    let frame = 0;
    let sent = "";
    const place = () => {
      let size = { width: Math.ceil(element.offsetWidth), height: Math.ceil(element.offsetHeight) };
      let frameOf = loaded.frame;
      if (toasts && shaped) {
        grown.current = { width: Math.max(grown.current.width, size.width), height: Math.max(grown.current.height, size.height + TOAST_HEADROOM) };
        size = grown.current;
        const pin = loaded.frame.pin;
        frameOf = pin === undefined ? loaded.frame : { ...loaded.frame, pin: { ...pin, bottom: Math.max(0, (pin.bottom ?? 0) - TOAST_RISE) } };
      }
      const rect = placeSurface(frameOf, size);
      const cards = shaped ? cardsOf(element) : [];
      const signature = JSON.stringify([rect, cards]);
      if (signature === sent) {
        return;
      }
      sent = signature;
      const first = !placed.current;
      placed.current = true;
      void placeOverlay(id, rect, focus, cards, shaped ? shadow : null).then(() => (first ? sendOverlayEvent({ id, type: "placed" }) : undefined));
    };
    const follow = () => {
      if (live) {
        place();
        frame = requestAnimationFrame(follow);
      }
    };
    window.scrollTo(0, 0);
    // A view kept outside the window is placed once the surface has been drawn in it (two frames); one that is on screen follows its content at once.
    // The timer stands in where frames do not come.
    const start = placed.current ? follow : () => (frame = requestAnimationFrame(follow));
    frame = requestAnimationFrame(start);
    const late = setTimeout(place, 150);
    return () => {
      live = false;
      cancelAnimationFrame(frame);
      clearTimeout(late);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, loaded]);

  if (failure !== null) {
    return <p style={{ padding: 8, fontSize: 12 }}>{failure}</p>;
  }
  if (loaded === null) {
    return null;
  }
  const { surface } = loaded;
  let body;
  switch (surface.kind) {
    case "menu":
      body = <MenuSurface actions={asActions(surface.actions, id)} onChosen={dismiss} width={surface.width} />;
      break;
    case "fill":
      body = (
        <FillPopover
          inline
          state={surface.state}
          anchor={new DOMRect(0, 0, 0, 0)}
          host={surface.host}
          now={surface.now}
          onDismiss={dismiss}
          onUnlock={() => void sendOverlayEvent({ id, type: "action", action: "unlock" })}
          onFill={(item, confirmOrigin) =>
            new Promise<void>((resolve, reject) => {
              const request = Date.now();
              replies.current.set(request, (error) => (error === null ? resolve() : reject(new Error(error))));
              void sendOverlayEvent({ id, type: "fill", request, item, confirmOrigin });
            })
          }
        />
      );
      break;
    case "display":
      body = <DisplayPanel origin={surface.origin} onAnswer={(share) => void sendOverlayEvent({ id, type: "answer", share })} />;
      break;
    case "chip":
      body = (
        <ChipList
          items={surface.items}
          onChoose={(item) =>
            new Promise<void>((resolve, reject) => {
              const request = Date.now();
              replies.current.set(request, (error) => (error === null ? resolve() : reject(new Error(error))));
              void sendOverlayEvent({ id, type: "fill", request, item });
            }).then(dismiss, () => dismiss())
          }
        />
      );
      break;
    case "toasts":
      body = (
        <ToastStack
          animated={shaped}
          onEmpty={() => void sendOverlayEvent({ id, type: "idle" })}
          toasts={surface.toasts.map((toast) => ({
            id: toast.id,
            kind: toast.tone,
            module: (toast.module ?? null) as ToastModule | null,
            title: toast.title,
            body: toast.body,
            actions: toast.actions.map((action, index) => ({ label: action.label, fill: action.fill, onRun: () => void sendOverlayEvent({ id, type: "toast", toast: toast.id, op: "press", index }) })),
            visibleMs: toast.remainingMs,
            restartKey: toast.at,
            onActivate: () => void sendOverlayEvent({ id, type: "toast", toast: toast.id, op: "activate" }),
            onDismiss: () => void sendOverlayEvent({ id, type: "toast", toast: toast.id, op: "close" }),
            onExpire: () => void sendOverlayEvent({ id, type: "toast", toast: toast.id, op: "close" }),
          }))}
        />
      );
      break;
    case "prompt": {
      const { prompt } = surface;
      body = (
        <PromptCard
          prompt={prompt}
          onPress={(index) => void sendOverlayEvent({ id, type: "toast", toast: prompt.id, op: "press", index })}
          onSubmit={(value) => void sendOverlayEvent({ id, type: "toast", toast: prompt.id, op: "submit", value })}
        />
      );
      break;
    }
    case "permissions":
      body = <PermissionsPanel workspace={surface.workspace} />;
      break;
    case "idle":
      return null;
  }
  // Where the view is cut to its cards they keep their own corners and the shadow is cast natively; where it is not, a card fills the view square, with no frame around it.
  const css = shaped
    ? ".overlay-surface .floating,.overlay-surface .tst,.overlay-surface .tst:hover{box-shadow:none;animation:none}"
    : ".overlay-surface .floating,.overlay-surface .tst,.overlay-surface .tst:hover{box-shadow:none;border-radius:0;animation:none}";
  const stack: CSSProperties = { display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 10 };
  // The toast stack is anchored to the foot of its view, which only grows while it shows, so toasts stay where they are as the view makes room.
  const style: CSSProperties = surface.kind !== "toasts" ? { display: "inline-block", verticalAlign: "top" } : shaped ? { ...stack, position: "fixed", right: 0, bottom: 0, paddingBottom: TOAST_RISE } : { ...stack, display: "inline-flex", verticalAlign: "top" };
  return (
    <div ref={box} style={style} className="overlay-surface" data-kind={surface.kind}>
      <style>{`html,body{margin:0;overflow:hidden}${css}.overlay-surface .menu-panel{width:auto}.overlay-surface [role=menu]{max-height:none!important;overflow:visible!important}`}</style>
      {body}
    </div>
  );
}
