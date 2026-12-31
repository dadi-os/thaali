import { useMountFlash } from "../shared/diagnostics/flash";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { KEY_UP, PAGE_CHORDS } from "../features/web/local/pageKeys";
import { useDismiss } from "../shared/interaction/dismiss";
import { useChords } from "../shared/interaction/shortcuts";
import { MenuSurface } from "../shared/overlay/Menu";
import { TooltipHost } from "../shared/overlay/Tooltip";
import { installTooltips } from "../shared/interaction/tooltip";
import { menuPlacement } from "../shared/overlay/AnchoredMenu";
import type { ToastModule } from "../contexts/toasts";
import type { Action, ActionList } from "../shared/interaction/actions";
import { FillList } from "../features/web/local/FillList";
import { ToastStack } from "../shared/overlay/ToastStack";
import { PromptCard } from "../shared/overlay/PromptCard";
import { detectDesktopOs } from "../shared/desktop/os";
import { AnimatePresence } from "motion/react";
import { KindSheet, Sheet } from "../features/web/command/Sheet";
import type { CommandEvent } from "../features/web/command/stage";
import { DisplayPanel } from "../features/web/local/DisplayPanel";
import { PermissionsPanel } from "../features/web/local/PermissionsPanel";
import { onOverlaySurface, placeOverlay, readOverlaySurface, sendOverlayEvent, type OverlayAction, type OverlayCard, type OverlayFrame, type OverlayRect, type OverlayShadow, type OverlaySurface } from "../shared/desktop/overlay";

const asActions = (rows: OverlayAction[], id: string): ActionList =>
  rows.map((row): Action | "separator" => (row === "separator" ? row : { ...row, run: () => sendOverlayEvent({ id, type: "action", action: row.id }) }));

/** How close to the window's edge a surface opened at a point may come, in px. */
const POINT_EDGE = 8;

/** Where the surface goes, from its measured size: next to its anchor, or centred in the window when it has none. */
export function placeSurface(frame: OverlayFrame, size: { width: number; height: number }): OverlayRect {
  if (frame.at !== undefined) {
    return { x: frame.at.left, y: frame.at.top, ...size };
  }
  if (frame.point !== undefined) {
    const { x, y } = frame.point;
    const flipX = x + size.width + POINT_EDGE > frame.win.width;
    const flipY = y + size.height + POINT_EDGE > frame.win.height;
    return { x: Math.max(POINT_EDGE, Math.round(flipX ? x - size.width : x)), y: Math.max(POINT_EDGE, Math.round(flipY ? y - size.height : y)), ...size };
  }
  if (frame.pin !== undefined) {
    return { x: Math.max(0, Math.round(frame.win.width - frame.pin.right - size.width)), y: frame.pin.bottom !== undefined ? Math.max(0, Math.round(frame.win.height - frame.pin.bottom - size.height)) : (frame.pin.top ?? 0), ...size };
  }
  if (frame.anchor === null) {
    return { x: Math.max(0, Math.round((frame.win.width - size.width) / 2)), y: Math.max(0, Math.round((frame.win.height - size.height) / 2)), ...size };
  }
  const { left, top } = menuPlacement(frame.anchor, size.height, size.width, frame.win);
  return { x: Math.round(left), y: Math.round(top), ...size };
}

/** Room kept around a menu for its tooltips, in px: above it for a glyph's, beside it for a row's. The view is that much larger than the menu and cut to what it draws. */
const TIP_ABOVE = 40;
const TIP_BESIDE = 236;

/**
 * The room a menu at `menu` gets for its tooltips inside a window of `win`: above it, and on the side that has it (the right first). A side the window has
 * no room on gets none, so the tooltip goes to the other side, and with none above it drops below its glyph.
 */
export function tipRoom(menu: OverlayRect, win: { width: number; height: number }): { top: number; left: number; right: number } {
  const right = win.width - (menu.x + menu.width) >= TIP_BESIDE ? TIP_BESIDE : 0;
  const left = right === 0 && menu.x >= TIP_BESIDE ? TIP_BESIDE : 0;
  return { top: menu.y >= TIP_ABOVE ? TIP_ABOVE : 0, left, right };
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
  // A tooltip is drawn outside the surface's own box, straight in the document.
  const marked = [...root.querySelectorAll(".tst, .floating"), ...root.ownerDocument.querySelectorAll(".tooltip-bubble")];
  const outer = marked.filter((element) => !marked.some((other) => other !== element && other.contains(element)));
  return (outer.length === 0 ? [root] : outer).map((element): OverlayCard => {
    const box = element.getBoundingClientRect();
    return [round(box.left), round(box.top), round(box.width), round(box.height), parseFloat(getComputedStyle(element).borderTopLeftRadius) || 0, opacityWithin(element, root)];
  });
}

/**
 * The second React root of the app: one surface (a menu, the Chaavi fill list, the site permissions, the toasts) in a view of its own, drawn above a running page.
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
  /** Whether the view is on screen for the surface it holds; false while it is kept outside the window. */
  const placed = useRef(false);
  /** The largest the toast view has been in this showing: it only grows while it is on screen. */
  const grown = useRef({ width: 0, height: 0 });
  const shaped = detectDesktopOs() === "macos";
  const dismiss = () => void sendOverlayEvent({ id, type: "dismiss" });
  /** Set while the surface is a question the page waits on: pressing elsewhere leaves it up. */
  const stays = useRef(false);
  /** The command list whose end was last reported, by its first row and its length: one report for each, however long the scroll. */
  const endAt = useRef("");

  useDismiss({ open: true, onDismiss: dismiss, surface: box, outside: false });
  // Browser chords pressed while this view has focus run in the window that opened it.
  // A held key is one press, as in a page (`page_keys.js`): its repeats are swallowed here and not sent.
  useChords(PAGE_CHORDS, (key, event) => (event.repeat ? undefined : void sendOverlayEvent({ id, type: "key", key })));
  useEffect(() => {
    const up = () => void sendOverlayEvent({ id, type: "key", key: KEY_UP });
    window.addEventListener("keyup", up, true);
    return () => window.removeEventListener("keyup", up, true);
  }, [id]);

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
    // A press outside lands in another view, which takes focus from this one.
    const blurred = () => (stays.current ? undefined : dismiss());
    window.addEventListener("blur", blurred);
    return () => {
      window.removeEventListener("blur", blurred);
      void replaced.then((off) => off());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    const element = box.current;
    if (element === null || loaded === null) {
      return undefined;
    }
    const toasts = loaded.surface.kind === "toasts";
    const command = loaded.surface.kind === "command";
    stays.current = command || (loaded.surface.kind === "prompt" && loaded.surface.prompt.edit === null);
    const focus = !toasts && !stays.current;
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
      let rect = placeSurface(frameOf, size);
      // A menu's view is larger than the menu by the room its tooltips need; where the view is one opaque rectangle it is the menu alone and they stay inside it.
      const menu = loaded.surface.kind === "menu" && shaped ? element.querySelector<HTMLElement>(".menu-panel") : null;
      if (menu !== null) {
        const inner = placeSurface(frameOf, { width: Math.ceil(menu.offsetWidth), height: Math.ceil(menu.offsetHeight) });
        const room = tipRoom(inner, frameOf.win);
        element.style.padding = `${room.top}px ${room.right}px 0 ${room.left}px`;
        rect = { x: inner.x - room.left, y: inner.y - room.top, width: inner.width + room.left + room.right, height: inner.height + room.top };
      } else {
        element.style.padding = "";
      }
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

  const menuShown = loaded?.surface.kind === "menu";
  // A menu says its shortcuts and reasons in the app's one tooltip, drawn in this view.
  useEffect(() => (menuShown ? installTooltips() : undefined), [menuShown]);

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
        <FillList
          state={surface.state}
          host={surface.host}
          now={surface.now}
          onUnlock={() => void sendOverlayEvent({ id, type: "action", action: "unlock" })}
          onFill={(item) => void sendOverlayEvent({ id, type: "fill", item }).then(dismiss)}
        />
      );
      break;
    case "display":
      body = <DisplayPanel origin={surface.origin} onAnswer={(share) => void sendOverlayEvent({ id, type: "answer", share })} />;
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
    case "command": {
      const { view } = surface;
      const say = (event: CommandEvent) => void sendOverlayEvent({ id, type: "command", event });
      body = (
        <div style={{ width: surface.width, "--cmd-win-height": `${loaded.frame.win.height}px` } as CSSProperties}>
          <AnimatePresence initial>
            {view.is === "kinds" ? (
              <KindSheet key="kinds" view mode={view.mode} open onPick={(mode) => say({ op: "mode", mode })} />
            ) : (
              <Sheet key="list" hang="view" place="dock" model={view.model} id={view.listId} open onHover={(index) => say({ op: "hover", index })} onChoose={(index, beside) => say({ op: "choose", index, beside })} onNearEnd={() => {
                  const end = `${view.model.rows[0]?.key ?? ""} ${view.model.rows.length}`;
                  if (endAt.current !== end) {
                    endAt.current = end;
                    say({ op: "more" });
                  }
                }}
              />
            )}
          </AnimatePresence>
        </div>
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
    <div ref={box} style={style} className="overlay-surface" data-kind={surface.kind} onPointerDown={surface.kind === "menu" ? (event) => (event.target === event.currentTarget ? dismiss() : undefined) : undefined}>
      <style>{`html,body{margin:0;overflow:hidden}${css}.overlay-surface .menu-panel{width:auto}.overlay-surface [role=menu]{max-height:none!important;overflow:visible!important}.tooltip-bubble{max-width:220px${shaped ? ";box-shadow:none" : ""}}`}</style>
      {body}
      {surface.kind === "menu" ? <TooltipHost /> : null}
    </div>
  );
}
