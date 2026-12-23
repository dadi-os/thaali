import { useEffect, useRef, type FormEvent } from "react";
import { motion } from "motion/react";
import { focusApp } from "../../../shared/desktop/browser";
import { useDismiss } from "../../../shared/interaction/dismiss";
import { RISE } from "../../../shared/motion";
import { Icon } from "../../../shared/ui/Icon";
import type { NasWebWorkspace } from "../../../types/nas";
import { onPageDown } from "../local/store";
import { WorkspaceMark } from "./rows";
import type { NewRow, NewRowEvent } from "./newWorkspaceRow";

/**
 * The last row of the user's workspaces control: "New workspace" at rest, and in place a text field while a name is typed. Enter creates, Escape or any press or focus
 * leaving the row (including one on the native page, which never reaches this document) puts it away with nothing created. The field takes the keyboard the way the address bar does:
 * the app's webview first, then the field on the next frame, so a page view that is being shown cannot keep it.
 */
export function NewWorkspaceRow({ row, send }: { row: NewRow; send: (event: NewRowEvent) => void }) {
  const form = useRef<HTMLFormElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const restore = useRef(false);
  const typing = row.mode === "typing";
  useDismiss({ open: typing, onDismiss: () => send({ type: "away" }), surface: form, outside: true });
  useEffect(() => {
    if (!typing) {
      if (restore.current) {
        restore.current = false;
        button.current?.focus();
      }
      return undefined;
    }
    let current = true;
    const away = () => send({ type: "away" });
    window.addEventListener("blur", away);
    const stop = onPageDown(away);
    void focusApp()
      .catch(() => undefined)
      .then(() =>
        requestAnimationFrame(() => {
          if (current) input.current?.focus();
        }),
      );
    return () => {
      current = false;
      window.removeEventListener("blur", away);
      stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typing]);
  if (row.mode === "idle") {
    return (
      <button ref={button} type="button" data-nav="" onClick={() => send({ type: "open" })} className="web-row ui-trans ui-hover-fill text-ink-muted outline-none">
        <span className="web-ws-mark" style={{ width: 22, height: 22 }} aria-hidden>
          <Icon name="plus" size={14} />
        </span>
        <span className="web-title text-[13.5px]">New workspace</span>
      </button>
    );
  }
  const submit = (event: FormEvent) => {
    event.preventDefault();
    restore.current = true;
    send({ type: "submit" });
  };
  return (
    <form ref={form} onSubmit={submit} className="flex flex-col">
      <div className="web-row hl-on" data-typing="">
        <span className="web-ws-mark" style={{ width: 22, height: 22 }} aria-hidden>
          <Icon name="plus" size={14} />
        </span>
        <input
          ref={input}
          type="text"
          autoFocus
          autoComplete="off"
          spellCheck={false}
          aria-label="Workspace name"
          aria-invalid={row.hint === null ? undefined : true}
          aria-describedby={row.hint === null ? undefined : "new-workspace-hint"}
          placeholder="Name your workspace"
          value={row.text}
          onChange={(event) => send({ type: "type", text: event.target.value })}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              restore.current = true;
              send({ type: "cancel" });
            }
          }}
          className="web-title min-w-0 flex-1 bg-transparent text-[13.5px] text-ink outline-none placeholder:text-ink-faint"
          data-selectable
        />
      </div>
      <span id="new-workspace-hint" role="status" className="px-3 text-[12px] leading-4 text-[var(--due-ink)]" style={{ minHeight: row.hint === null ? 0 : 20, paddingTop: row.hint === null ? 0 : 2 }}>
        {row.hint}
      </span>
    </form>
  );
}

/**
 * A workspace the device has made and the box has not answered for yet: a card like any other, a little quieter, that rises in. It can be chosen (its tabs are empty) and nothing else
 * is done to it. When the queue has given up on it the card says it is reconnecting and carries Retry, and Discard for a create the box refused.
 */
export function PendingWorkspaceRow({ workspace, failed, selected, onChoose, onRetry, onDiscard }: { workspace: NasWebWorkspace; failed: boolean; selected: boolean; onChoose: () => void; onRetry: () => void; onDiscard: () => void }) {
  return (
    <motion.div {...RISE} exit={undefined} layout="position" className="relative" data-pending="" data-failed={failed ? "" : undefined}>
      <button type="button" data-nav="" aria-current={selected ? "true" : undefined} aria-busy={!failed} aria-label={failed ? `${workspace.name}, reconnecting` : `${workspace.name}, creating`} onClick={onChoose} className={`web-row ui-trans ui-hover-fill outline-none ${selected ? "hl-on" : ""}`} style={{ paddingRight: failed ? 92 : undefined }}>
        <span className={failed ? "" : "dot-pulse"} style={{ display: "flex" }}>
          <WorkspaceMark workspace={workspace} />
        </span>
        <span className={`web-title text-[13.5px] ${selected ? "font-medium text-ink" : "text-ink-muted"}`}>{workspace.name}</span>
      </button>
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
