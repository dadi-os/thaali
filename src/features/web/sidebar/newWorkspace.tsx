import { motion } from "motion/react";
import { ROW } from "../../../shared/motion";
import { Icon } from "../../../shared/ui/Icon";
import { InlineName } from "../../../shared/ui/InlineName";
import type { NasWebWorkspace } from "../../../types/nas";
import { onPageDown } from "../local/store";
import { DEFAULT_NAME } from "./newWorkspaceRow";
import { WorkspaceMark } from "./rows";

/** What a card needs while its name is being chosen: each change of the text (the heading follows it) and the name kept. */
export type Naming = { onType: (text: string) => void; onSubmit: (name: string) => void };

/**
 * The card of a workspace the device has made and the box has not answered for yet, last among the user's workspaces. It is one element from the moment the plus is pressed: first with its name
 * as a field ({@link InlineName}: "New workspace" chosen, so typing replaces it; Enter or leaving keeps what is typed, Escape keeps the default), then as a card a little quieter than the rest (it
 * can be chosen, nothing else is done to it). When the queue has given up on it the card says it is reconnecting and carries Retry, and Discard for a create the box refused. A press on the
 * native page, which never reaches this document, counts as leaving the field.
 */
export function NewWorkspaceCard({ workspace, naming, failed, selected, onChoose, onRetry, onDiscard }: { workspace: NasWebWorkspace; naming: Naming | null; failed: boolean; selected: boolean; onChoose: () => void; onRetry: () => void; onDiscard: () => void }) {
  return (
    <motion.div {...ROW} className="relative" data-pending="" data-failed={failed ? "" : undefined}>
      {naming === null ? (
        <button type="button" data-nav="" aria-current={selected ? "true" : undefined} aria-busy={!failed} aria-label={failed ? `${workspace.name}, reconnecting` : `${workspace.name}, creating`} onClick={onChoose} className={`web-row web-ws ui-trans ui-hover-fill outline-none ${selected ? "hl-on" : ""}`} style={{ paddingRight: failed ? 92 : undefined }}>
          <span className={failed ? "" : "dot-pulse"} style={{ display: "flex" }}>
            <WorkspaceMark workspace={workspace} />
          </span>
          <span className={`web-title text-[13.5px] ${selected ? "font-medium text-ink" : "text-ink-muted"}`}>{workspace.name}</span>
        </button>
      ) : (
        <div className="web-row web-ws hl-on" data-typing="">
          <WorkspaceMark workspace={workspace} />
          <InlineName create value={DEFAULT_NAME} label="Workspace name" maxLength={80} away={onPageDown} onType={naming.onType} onSubmit={naming.onSubmit} onCancel={() => naming.onSubmit(DEFAULT_NAME)} className="text-[13.5px] font-medium" />
        </div>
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
