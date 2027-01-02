import { useEffect, useRef, useSyncExternalStore } from "react";
import { dismissPrompt, getPrompts, pressPrompt, submitPrompt, subscribePrompts, type Prompt } from "../../../contexts/prompts";
import { getFullscreen, subscribeFullscreen } from "../../../features/web/local/fullscreen";
import { useOverlay } from "../../../features/web/local/useOverlay";
import { getPageLayer, isPageCovered, subscribeCovered, subscribePageLayer } from "../../desktop/layers";
import { overlaysAvailable, type OverlayPrompt } from "../../desktop/overlay";
import { useDismiss } from "../../interaction/dismiss";
import { PromptCard } from "../../overlay/PromptCard";

/** Room between the address bar and the prompt under it, and from the bar's right edge, in px. */
const GAP = 6;
const INSET = 8;
/** Where a prompt goes when no address bar is drawn. */
const NO_BAR = { top: 56, right: 12 };

/** Under the right end of the page's address bar, in window coordinates. */
function anchor(): { top: number; right: number } {
  const bar = document.querySelector("[data-web-toolbar]")?.getBoundingClientRect();
  return bar === undefined ? NO_BAR : { top: Math.round(bar.bottom + GAP), right: Math.round(window.innerWidth - bar.right + INSET) };
}

function describe(prompt: Prompt): OverlayPrompt {
  return {
    id: prompt.id,
    module: prompt.module ?? null,
    title: prompt.title,
    body: prompt.body ?? null,
    actions: (prompt.actions ?? []).map((action) => ({ label: action.label, fill: action.fill })),
    edit: prompt.edit === undefined ? null : { value: prompt.edit.value, confirmLabel: prompt.edit.confirmLabel, error: prompt.error },
  };
}

/**
 * Shows the newest question waiting (`contexts/prompts.ts`), under the address bar. Over a running page it is drawn in an overlay view of its own, so the
 * page neither moves nor is covered by a picture of itself; it steps aside while the app has something over the page. Otherwise it is drawn here.
 */
export function PromptHost() {
  const prompts = useSyncExternalStore(subscribePrompts, getPrompts);
  const fullscreen = useSyncExternalStore(subscribeFullscreen, getFullscreen);
  const page = useSyncExternalStore(subscribePageLayer, getPageLayer);
  const covered = useSyncExternalStore(subscribeCovered, () => isPageCovered());
  const prompt = prompts.filter((candidate) => !(candidate.heldInFullscreen === true && fullscreen.page !== null)).slice(-1)[0];
  const overlay = useOverlay("prompt");
  const native = page !== null && overlaysAvailable();
  const at = anchor();
  const card = useRef<HTMLDivElement>(null);
  const drawn = useRef<string | null>(null);

  const id = prompt?.id;
  useEffect(() => {
    if (id === undefined || prompt?.visibleMs === undefined) {
      return undefined;
    }
    const timer = setTimeout(() => dismissPrompt(id), prompt.visibleMs);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);

  useEffect(() => {
    if (!native || prompt === undefined || covered) {
      if (drawn.current !== null) {
        drawn.current = null;
        void overlay.close().catch(() => undefined);
      }
      return;
    }
    const signature = JSON.stringify([prompt.id, prompt.error, at]);
    if (signature === drawn.current) {
      return;
    }
    drawn.current = signature;
    void overlay
      .open(
        { kind: "prompt", prompt: describe(prompt) },
        null,
        {
          toast: (_, op, index, value) => {
            if (op === "press" && index !== undefined) {
              pressPrompt(prompt.id, index);
            } else if (op === "submit") {
              void submitPrompt(prompt.id, value ?? "");
            }
          },
          dismiss: () => dismissPrompt(prompt.id),
        },
        at,
      )
      .catch(() => undefined);
  });

  // Only an edit goes with Escape or a press elsewhere: a question the page is waiting on stays until it is answered.
  useDismiss({ open: !native && prompt?.edit !== undefined, onDismiss: () => prompt !== undefined && dismissPrompt(prompt.id), surface: card, outside: true });

  if (native || prompt === undefined) {
    return null;
  }
  return (
    <div ref={card} role="dialog" aria-label={prompt.title} style={{ position: "fixed", top: at.top, right: at.right, zIndex: "var(--z-toast)" }}>
      <PromptCard prompt={describe(prompt)} onPress={(index) => pressPrompt(prompt.id, index)} onSubmit={(value) => void submitPrompt(prompt.id, value)} />
    </div>
  );
}
