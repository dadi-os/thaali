import { AnchoredMenu } from "../../shared/overlay/AnchoredMenu";
import { attachActions } from "../../shared/components/Thread/actions";
import { useId, useLayoutEffect, useState, type CSSProperties, type KeyboardEvent, type RefObject } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useDismiss } from "../../shared/interaction/dismiss";
import { RISE } from "../../shared/motion";
import { IconButton } from "../../shared/ui/Button";
import { Icon } from "../../shared/ui/Icon";
import { LinkMenu, useLinkMenu } from "../../shared/components/LinkMenu";
import { ErrorBoundary } from "../../shared/states/ErrorBoundary";
import { useDragReorder } from "../../shared/interaction/useDragReorder";
import { recordUndo } from "../../contexts/undo";
import { draftStatusLine, pasteAsFile, type DraftAttachment } from "../../shared/lib/content/attachments";

/** The open dock's textarea bounds, line height and padding around the field, from the composer it grows into. */
const FIELD = { min: 40, max: 160, pad: 8, chips: 68 } as const;

export type DockProps = {
  /** The composer is showing instead of the "Talk to Dadi" bar. */
  open: boolean;
  /** The router is running: its ring turns on the glyph and a send waits. */
  routing: boolean;
  /** The mesh is out of reach: the dock is dimmed and cannot send. */
  offline: boolean;
  draft: string;
  onDraft: (text: string) => void;
  attachments: DraftAttachment[];
  onRemoveAttachment: (index: number) => void;
  /** Add files to the draft: pasted, dropped, or a long paste turned into a text file. */
  onPickFiles: (files: FileList | File[]) => void;
  /** The + menu's sources: the device's file picker, its camera, and the box's files to link from. */
  onUpload: () => void;
  /** The camera was chosen from the attach menu; `from` is the attach button, which the camera hangs from. */
  onCamera: (from: DOMRect) => void;
  onOpen: () => void;
  onClose: () => void;
  /** Send the draft to the router. */
  onSend: () => void;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
};

/** What the bar says under "Talk to Dadi". */
function subline(routing: boolean, offline: boolean): string {
  return offline ? "dadi unreachable" : routing ? "Dadi is busy" : "Start something new";
}

/**
 * The router dock, the only way into Dadi: a glass bar at the foot of the conversation list that
 * grows in one motion into the composer, and settles back to the bar when a message is sent. While
 * the router runs, on any device, a ring turns on the bar's glyph and on the send button, which holds the draft until it is done; nothing else reports what the router did.
 * The height follows the field: its text wraps to as many lines as it needs, up to 160 px.
 */
export function Dock({
  open,
  routing,
  offline,
  draft,
  onDraft,
  attachments,
  onRemoveAttachment,
  onPickFiles,
  onUpload,
  onCamera,
  onOpen,
  onClose,
  onSend,
  textareaRef,
}: DockProps) {
  const [fieldHeight, setFieldHeight] = useState<number>(FIELD.min);
  const [plusAnchor, setPlusAnchor] = useState<DOMRect | null>(null);
  useDismiss({ open, onDismiss: onClose });

  useLayoutEffect(() => {
    const el = textareaRef.current;
    if (!el) {
      return;
    }
    const applied = el.style.height;
    el.style.height = "auto";
    setFieldHeight(Math.min(FIELD.max, Math.max(FIELD.min, el.scrollHeight)));
    el.style.height = applied;
  }, [draft, open, textareaRef]);

  useLayoutEffect(() => {
    if (open) {
      textareaRef.current?.focus();
    }
  }, [open, textareaRef]);

  const height = FIELD.pad * 2 + fieldHeight + (attachments.length > 0 ? FIELD.chips : 0);
  const canSend = (draft.trim().length > 0 || attachments.length > 0) && !routing && !offline && !attachments.some((att) => att.upload.state === "uploading");
  const sub = subline(routing, offline);
  const placeholder = offline ? "dadi unreachable" : routing ? "Dadi is busy" : "Talk to Dadi";
  const classes = ["dock", open ? "open" : "", routing ? "routing" : "", offline ? "disabled" : ""].filter(Boolean).join(" ");

  const link = useLinkMenu(draft, onDraft, textareaRef);
  const dropKey = `composer:${useId()}`;
  useDragReorder<true>({
    parseTarget: (key) => (key === dropKey ? true : null),
    plan: (held) => (held.link === undefined && held.kind !== "files" ? null : offline ? { type: "refuse" } : { type: "into" }),
    onDrop: (held) => {
      if (held.link !== undefined) {
        const takeOut = link.insert(held.link.markdown);
        // Cmd-Z takes out the link and nothing else (see the thread's composer).
        recordUndo({
          label: `link to ${held.link.label}`,
          undo: () => {
            const now = textareaRef.current?.value;
            const without = now === undefined ? null : takeOut(now);
            if (without !== null) {
              onDraft(without);
            }
          },
        });
      } else if (held.files !== undefined && held.files.length > 0) {
        onPickFiles([...held.files]);
      }
      return { at: () => textareaRef.current };
    },
  });
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (link.onKeyDown(e)) {
      return;
    }
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      if (canSend) {
        onSend();
      }
    }
  };

  return (
    <>
    {/* Beside the dock, not in it: the dock clips what it holds as it grows, and the menu stands over it. */}
    <div className="absolute inset-x-[14px] z-30" style={{ bottom: 14 + height }}>
      <ErrorBoundary label="The link menu" compact>
        <LinkMenu menu={link} />
      </ErrorBoundary>
    </div>
    <div className={classes} style={{ "--dh": `${height}px` } as CSSProperties} data-dock>
      <button type="button" className="d-idle" aria-label="Talk to Dadi" onClick={onOpen}>
        <span className="dglyph">
          <span className="dring" />દ
        </span>
        <span className="flex min-w-0 flex-1 flex-col gap-px text-left">
          <span className="text-[15px] leading-[19px] font-semibold">Talk to Dadi</span>
          <span title={sub} className="truncate text-[13px] leading-[17px] text-ink-muted">
            {sub}
          </span>
        </span>
        <span className="dkbd">⌘K</span>
      </button>
      <div className="d-open" aria-hidden={!open}>
        <AnimatePresence initial={false}>
          {attachments.length > 0 ? (
            <motion.div key="staged" {...RISE} className="flex items-start gap-2 pt-3 pr-[18px] pl-3.5" style={{ height: FIELD.chips }}>
              {attachments.map((att, index) => {
                const status = draftStatusLine(att);
                return (
                  <motion.span key={att.id} {...RISE} className="relative flex-none">
                    <span className="flex h-14 max-w-36 flex-col justify-center rounded-xl bg-sage-fill py-0 pr-4 pl-2.5 text-[11px] leading-[14px] text-ink-muted">
                      <span data-selectable title={att.file.name} className="truncate">
                        {att.file.name}
                      </span>
                      <span title={status.text} className={`truncate ${status.failed ? "text-error" : ""}`}>
                        {status.failed || att.upload.state === "uploading" ? status.text : att.media_type.startsWith("image/") ? "image" : "file"}
                      </span>
                    </span>
                    <span className="absolute -top-3 -right-3">
                      <IconButton icon="close" label="Remove attachment" size={32} iconSize={11} disabled={att.upload.state === "uploading"} onClick={() => onRemoveAttachment(index)} />
                    </span>
                  </motion.span>
                );
              })}
            </motion.div>
          ) : null}
        </AnimatePresence>
        <div
          data-bare-field
          className="relative flex items-end gap-1 p-2"
          data-drop={dropKey}
        >
          <IconButton
            icon="plus"
            label="Add"
            size={40}
            iconSize={18}
            disabled={offline}
            aria-haspopup="menu"
            aria-expanded={plusAnchor !== null}
            onClick={(e) => setPlusAnchor(plusAnchor === null ? e.currentTarget.getBoundingClientRect() : null)}
          />
          <AnchoredMenu actions={attachActions({ onCamera: () => plusAnchor !== null && onCamera(plusAnchor), onUpload })} anchor={plusAnchor} onClose={() => setPlusAnchor(null)} width={210} />
          <textarea
            ref={textareaRef}
            className="dta"
            rows={1}
            aria-label="Message to Dadi"
            placeholder={placeholder}
            value={draft}
            disabled={offline}
            {...link.field}
            onChange={(e) => {
              onDraft(e.target.value);
              link.field.onSelect(e);
            }}
            onKeyDown={onKeyDown}
            onPaste={(e) => {
              const files = Array.from(e.clipboardData.files);
              if (files.length > 0) {
                e.preventDefault();
                onPickFiles(files);
                return;
              }
              const pasted = pasteAsFile(e.clipboardData.getData("text"));
              if (pasted) {
                e.preventDefault();
                onPickFiles([pasted]);
              }
            }}
            style={{ height: fieldHeight }}
          />
          <button
            type="button"
            aria-label={routing ? "Dadi is busy" : "Send"}
            title={routing ? "Dadi is busy; your draft is kept" : "Send"}
            disabled={!canSend}
            onClick={onSend}
            className="dsend mb-0.5"
          >
            <Icon name="send" size={17} />
            {routing ? <span className="dring" /> : null}
          </button>
        </div>
      </div>
    </div>
    </>
  );
}
