import { useMountFlash } from "../shared/diagnostics/flash";
import { useEffect, useRef, useState } from "react";
import { PAGE_CHORDS } from "../features/web/local/pageKeys";
import { useDismiss } from "../shared/interaction/dismiss";
import { useChords } from "../shared/interaction/shortcuts";
import { MenuSurface } from "../shared/overlay/Menu";
import { menuPlacement } from "../shared/overlay/AnchoredMenu";
import type { ToastModule } from "../contexts/toasts";
import type { Action, ActionList } from "../shared/interaction/actions";
import { FillPopover } from "../features/web/viewer/FillPopover";
import { Toast } from "../shared/overlay/Toast";
import { ChipList } from "../features/web/local/ChipList";
import { DisplayPanel } from "../features/web/local/DisplayPanel";
import { PermissionsPanel } from "../features/web/local/PermissionsPanel";
import { onOverlayReply, onOverlaySurface, placeOverlay, readOverlaySurface, sendOverlayEvent, type OverlayAction, type OverlayFrame, type OverlayRect, type OverlaySurface } from "../shared/desktop/overlay";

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

/**
 * The second React root of the app: one surface (a menu, the Chaavi popover, the site permissions) in a view of its own, drawn above a running page.
 * It measures itself, asks to be placed, and reports choices and dismissal to the window that opened it. The view is opaque, so it is as small as its content.
 */
export function Overlay({ id }: { id: string }) {
  useMountFlash(`overlay:${id}`);
  const [loaded, setLoaded] = useState<{ surface: OverlaySurface; frame: OverlayFrame } | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const replies = useRef(new Map<number, (error: string | null) => void>());
  const dismiss = () => void sendOverlayEvent({ id, type: "dismiss" });

  useDismiss({ open: true, onDismiss: dismiss, surface: box, outside: false });
  // Browser chords pressed while this view has focus run in the window that opened it.
  useChords(PAGE_CHORDS, (key) => void sendOverlayEvent({ id, type: "key", key }));

  useEffect(() => {
    document.body.style.background = "var(--bone)";
    const read = () => readOverlaySurface(id).then((raw) => setLoaded({ surface: raw, frame: raw.frame }), (error) => setFailure(String(error)));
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
    window.addEventListener("blur", dismiss);
    return () => {
      window.removeEventListener("blur", dismiss);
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
    const place = () => {
      const size = { width: Math.ceil(element.offsetWidth), height: Math.ceil(element.offsetHeight) };
      void placeOverlay(id, placeSurface(loaded.frame, size), loaded.surface.kind !== "chip" && loaded.surface.kind !== "toasts");
    };
    window.scrollTo(0, 0);
    place();
    const observer = new ResizeObserver(place);
    observer.observe(element);
    return () => observer.disconnect();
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
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 10, padding: 1 }}>
          {surface.toasts.map((toast) => (
            <Toast
              key={toast.id}
              kind={toast.tone}
              module={(toast.module ?? null) as ToastModule | null}
              title={toast.title}
              body={toast.body}
              actions={toast.actions.map((action, index) => ({ label: action.label, fill: action.fill, onRun: () => void sendOverlayEvent({ id, type: "toast", toast: toast.id, op: "press", index }) }))}
              edit={toast.edit === null ? undefined : { ...toast.edit, onSubmit: (value) => void sendOverlayEvent({ id, type: "toast", toast: toast.id, op: "submit", value }) }}
              visibleMs={toast.remainingMs}
              restartKey={toast.at}
              style={{ animation: "none" }}
              onActivate={() => void sendOverlayEvent({ id, type: "toast", toast: toast.id, op: "activate" })}
              onDismiss={() => void sendOverlayEvent({ id, type: "toast", toast: toast.id, op: "close" })}
              onExpire={() => void sendOverlayEvent({ id, type: "toast", toast: toast.id, op: "close" })}
            />
          ))}
        </div>
      );
      break;
    case "permissions":
      body = <PermissionsPanel workspace={surface.workspace} />;
      break;
  }
  return (
    <div ref={box} style={{ display: "inline-block", verticalAlign: "top" }} className="overlay-surface">
      <style>{`html,body{margin:0;overflow:hidden}.overlay-surface .floating{box-shadow:none;border-radius:0;animation:none}.overlay-surface .menu-panel{width:auto}.overlay-surface [role=menu]{max-height:none!important;overflow:visible!important}`}</style>
      {body}
    </div>
  );
}
