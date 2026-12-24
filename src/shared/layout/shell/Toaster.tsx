import { useMountFlash } from "../../diagnostics/flash";
import { useEffect, useRef, useSyncExternalStore } from "react";
import { useNavigate, type NavigateFunction } from "react-router-dom";
import { ToastStack } from "../../overlay/ToastStack";
import { openAgent } from "../../../contexts/chat";
import { requestDock } from "../../../contexts/dock";
import { closeToast, dismissToast, getToasts, pressToast, removeToast, submitToast, subscribeToasts, type Toast as ToastData, type ToastTarget } from "../../../contexts/toasts";
import { getPageLayer, routeLayer, subscribePageLayer } from "../../desktop/layers";
import { overlaysAvailable, type OverlayToast } from "../../desktop/overlay";
import { toastInsets, toastStack } from "./toastPlacement";
import { useOverlay } from "../../../features/web/local/useOverlay";

/** How long a toast stays up after its last push; hovering or focusing it holds the clock. */
const VISIBLE_MS = 6_000;
/** How long the overlay view is kept for the last toast to leave when it does not say it has. */
const LEAVE_WAIT_MS = 700;

/**
 * Go where a toast points: its chat in the sidebar, the router dock, or the page for a log line,
 * a device or the planner. Page targets ride in the URL, so the page focuses them on arrival.
 */
export function openTarget(target: ToastTarget, navigate: NavigateFunction): void {
  switch (target.kind) {
    case "chat":
      openAgent(target.agentId);
      return;
    case "logs":
      navigate(`/system?${new URLSearchParams({ service: target.service, q: target.q, at: target.at })}`);
      return;
    case "ghar":
      navigate(`/ghar?${new URLSearchParams({ device: target.deviceId })}`);
      return;
    case "planner":
      navigate("/planner");
      return;
    case "router":
      requestDock();
      return;
  }
}

const WIDTH = 340;
/** The most a toast stack is taken to be tall, for deciding whether it meets the page. */
const ROW = 64;

/** A rectangle in window coordinates, or null for no element. */
function rectOf(element: Element | null): { x: number; y: number; width: number; height: number } | null {
  const box = element?.getBoundingClientRect();
  return box === undefined ? null : { x: box.left, y: box.top, width: box.width, height: box.height };
}

/** The content area (the middle of the app, beside the rails), or the whole window before it is drawn. */
function contentBox(win: { width: number; height: number }): { x: number; y: number; width: number; height: number } {
  return rectOf(document.querySelector("[data-content]")) ?? { x: 0, y: 0, ...win };
}

/** What a toast looks like to the overlay view: its words and the labels of its buttons, with the time it has left. */
export function describeToast(toast: ToastData, now: number): OverlayToast {
  const marked = toast.actions.some((action) => action.fill === true);
  return {
    id: toast.id,
    tone: toast.tone,
    module: toast.module,
    title: toast.count > 1 ? `${toast.title} ×${toast.count}` : toast.title,
    body: toast.body,
    actions: toast.actions.map((action) => ({ label: action.label, fill: marked ? action.fill === true : undefined })),
    edit: toast.edit === null ? null : { value: toast.edit.value, confirmLabel: toast.edit.confirmLabel, error: toast.edit.error },
    remainingMs: toast.persistent ? null : Math.max(800, (toast.visibleMs ?? VISIBLE_MS) - (now - toast.at)),
    at: toast.at,
  };
}

/**
 * The stack of toasts from the toast store, anchored bottom-right of the content area (above the Talk-to-Dadi dock when that is drawn inside it), newest at the bottom. It never takes room from the page. While a local page is shown the
 * stack would sit under the native page view, so it is drawn in an overlay view above the page instead (the same toasts, the same store, the same {@link ToastStack}); otherwise it is drawn here.
 * Either way the stack's box outlives its toasts: a toast rises in, fades out, and the others glide. When the last toast leaves the overlay, the view is kept until it has gone.
 */
export function Toaster() {
  useMountFlash("toaster");
  const toasts = useSyncExternalStore(subscribeToasts, getToasts);
  const page = useSyncExternalStore(subscribePageLayer, getPageLayer);
  const navigate = useNavigate();
  const overlay = useOverlay("toasts", page !== null);
  const shown = toasts.filter((toast) => !toast.leaving);
  const win = { width: window.innerWidth, height: window.innerHeight };
  const insets = toastInsets(page ?? contentBox(win), rectOf(document.querySelector("[data-dock]")), win);
  const stack = toastStack(insets, win, shown.length, WIDTH, ROW);
  const route = shown.length === 0 ? "dom" : routeLayer(stack, page, overlaysAvailable());
  const latest = useRef({ toasts, navigate });
  latest.current = { toasts, navigate };
  /** What the overlay shows now, without the time left (which only counts down): the view is opened again only when this changes. `leaving` while its last toast goes. */
  const drawn = useRef<string | null>(null);
  const retire = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    const putAway = () => {
      clearTimeout(retire.current);
      if (drawn.current !== null) {
        drawn.current = null;
        void overlay.close().catch(() => undefined);
      }
    };
    const pin = { bottom: insets.bottom, right: insets.right };
    if (page === null || (shown.length > 0 && route !== "overlay")) {
      putAway();
      return undefined;
    }
    if (shown.length === 0) {
      if (drawn.current === null || drawn.current === "leaving") {
        return undefined;
      }
      // The last toast leaves in the view it was shown in; the view is put away once it has gone.
      drawn.current = "leaving";
      const gone = () => (drawn.current === "leaving" ? putAway() : undefined);
      retire.current = setTimeout(gone, LEAVE_WAIT_MS);
      void overlay.open({ kind: "toasts", toasts: [] }, null, { idle: gone, dismiss: () => undefined }, pin).catch(gone);
      return undefined;
    }
    clearTimeout(retire.current);
    const now = Date.now();
    const surface = shown.map((toast) => describeToast(toast, now));
    const signature = JSON.stringify([insets.right, insets.bottom, surface.map(({ remainingMs: _gone, ...rest }) => rest)]);
    if (signature === drawn.current) {
      return undefined;
    }
    drawn.current = signature;
    const find = (id: number) => latest.current.toasts.find((toast) => toast.id === id);
    void overlay
      .open(
        { kind: "toasts", toasts: surface },
        null,
        {
          toast: (id, op, index, value) => {
            const toast = find(id);
            if (op === "submit") {
              void submitToast(id, value ?? "");
            } else if (op === "press" && index !== undefined) {
              pressToast(id, index);
            } else if (op === "close") {
              closeToast(id);
            } else if (toast !== undefined) {
              if (toast.target) {
                openTarget(toast.target, latest.current.navigate);
              }
              dismissToast(id);
            }
          },
          dismiss: () => undefined,
        },
        pin,
      )
      .catch(() => undefined);
    return undefined;
    // The stack is described again when a toast comes, goes or is pushed again, or the page moves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [route, toasts, insets.right, insets.bottom, page === null]);
  useEffect(() => () => clearTimeout(retire.current), []);
  useEffect(() => {
    for (const toast of toasts) {
      if (toast.leaving) {
        removeToast(toast.id);
      }
    }
  }, [toasts]);
  if (route === "overlay") {
    return null;
  }
  const marked = (toast: ToastData) => toast.actions.some((action) => action.fill === true);
  return (
    <div
      role="region"
      aria-label="Notifications"
      style={{ position: "fixed", right: insets.right, bottom: insets.bottom, zIndex: "var(--z-toast)", display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 10, pointerEvents: "none" }}
    >
      <ToastStack
        toasts={shown.map((toast) => ({
          id: toast.id,
          kind: toast.tone,
          module: toast.module,
          title: toast.count > 1 ? `${toast.title} ×${toast.count}` : toast.title,
          body: toast.body,
          actions: toast.actions.map((action, index) => ({ label: action.label, fill: marked(toast) ? action.fill === true : undefined, onRun: () => pressToast(toast.id, index) })),
          edit: toast.edit === null ? undefined : { value: toast.edit.value, confirmLabel: toast.edit.confirmLabel, error: toast.edit.error, onSubmit: (value: string) => void submitToast(toast.id, value) },
          visibleMs: toast.persistent ? null : (toast.visibleMs ?? VISIBLE_MS),
          restartKey: toast.at,
          onActivate: () => {
            if (toast.target) {
              openTarget(toast.target, navigate);
            }
            dismissToast(toast.id);
          },
          onDismiss: () => closeToast(toast.id),
          onExpire: () => closeToast(toast.id),
        }))}
      />
    </div>
  );
}
