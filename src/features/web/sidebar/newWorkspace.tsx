import { useEffect, useRef } from "react";
import { motion } from "motion/react";
import { focusApp } from "../../../shared/desktop/browser";
import { useDismiss } from "../../../shared/interaction/dismiss";
import { ROW } from "../../../shared/motion";
import { Icon } from "../../../shared/ui/Icon";
import type { NasWebWorkspace } from "../../../types/nas";
import { onPageDown } from "../local/store";
import { WorkspaceMark } from "./rows";

/** What a card needs while its name is being chosen: the field's text and what Enter, Escape and leaving the card do. */
export type Naming = { text: string; onType: (text: string) => void; onSubmit: () => void; onCancel: () => void; onAway: () => void };

/**
 * The card of a workspace the device has made and the box has not answered for yet, last among the user's workspaces. It is one element from the moment the plus is pressed: first with its name
 * as a field (selected, so typing replaces it; Enter or leaving the card keeps it, Escape takes the card away), then as a card a little quieter than the rest (it can be chosen, nothing else is
 * done to it). When the queue has given up on it the card says it is reconnecting and carries Retry, and Discard for a create the box refused. The field takes the keyboard the way the
 * address bar does: the app's webview first, then the field on the next frame, so a page view that is being shown cannot keep it; a press or focus leaving the window (including one on the
 * native page, which never reaches this document) counts as leaving the card.
 */
export function NewWorkspaceCard({ workspace, naming, failed, selected, onChoose, onRetry, onDiscard }: { workspace: NasWebWorkspace; naming: Naming | null; failed: boolean; selected: boolean; onChoose: () => void; onRetry: () => void; onDiscard: () => void }) {
  const card = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const typing = naming !== null;
  const away = useRef(naming?.onAway);
  away.current = naming?.onAway;
  useDismiss({ open: typing, onDismiss: () => away.current?.(), surface: card, outside: true });
  useEffect(() => {
    if (!typing) {
      return undefined;
    }
    let current = true;
    const leave = () => away.current?.();
    window.addEventListener("blur", leave);
    const stop = onPageDown(leave);
    void focusApp()
      .catch(() => undefined)
      .then(() =>
        requestAnimationFrame(() => {
          if (current) {
            input.current?.focus();
            input.current?.select();
          }
        }),
      );
    return () => {
      current = false;
      window.removeEventListener("blur", leave);
      stop();
    };
  }, [typing]);
  return (
    <motion.div ref={card} {...ROW} className="relative" data-pending="" data-failed={failed ? "" : undefined}>
      {naming === null ? (
        <button type="button" data-nav="" aria-current={selected ? "true" : undefined} aria-busy={!failed} aria-label={failed ? `${workspace.name}, reconnecting` : `${workspace.name}, creating`} onClick={onChoose} className={`web-row web-ws ui-trans ui-hover-fill outline-none ${selected ? "hl-on" : ""}`} style={{ paddingRight: failed ? 92 : undefined }}>
          <span className={failed ? "" : "dot-pulse"} style={{ display: "flex" }}>
            <WorkspaceMark workspace={workspace} />
          </span>
          <span className={`web-title text-[13.5px] ${selected ? "font-medium text-ink" : "text-ink-muted"}`}>{workspace.name}</span>
        </button>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            naming.onSubmit();
          }}
        >
          <div className="web-row web-ws hl-on" data-typing="">
            <WorkspaceMark workspace={workspace} />
            <input
              ref={input}
              type="text"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              aria-label="Workspace name"
              placeholder="Name your workspace"
              value={naming.text}
              onChange={(event) => naming.onType(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Escape") {
                  event.preventDefault();
                  naming.onCancel();
                }
              }}
              className="web-title min-w-0 flex-1 bg-transparent text-[13.5px] font-medium text-ink outline-none placeholder:text-ink-faint"
              data-selectable
            />
          </div>
        </form>
      )}
      {failed ? (
        <span className="absolute inset-y-0 right-1.5 flex items-center gap-0.5">
          <span className="text-[12px] text-ink-faint" role="status">
            Reconnecting
          </span>
          <button type="button" onClick={onRetry} className="ui-trans ui-hover-fill rounded-[6px] px-1.5 py-0.5 text-[12px] font-medium text-ink outline-none">
            Retry
          </button>
          <button type="button" aria-label={`Discard ${workspace.name}`} title="Discard" onClick={onDiscard} className="ui-trans ui-hover-fill flex size-5 items-center justify-center rounded-[6px] text-ink-muted outline-none">
            <Icon name="close" size={12} />
          </button>
        </span>
      ) : null}
    </motion.div>
  );
}
