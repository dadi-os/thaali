import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { AnimatePresence, motion } from "motion/react";
import { draftStatusLine, pasteAsFile, type DraftAttachment } from "../../lib/content/attachments";
import { attachActions } from "./actions";
import { LinkMenu, useLinkMenu } from "../LinkMenu";
import { ErrorBoundary } from "../../states/ErrorBoundary";
import { LINK_DRAG_TYPE, LINK_DROP_ATTR, useLinkDrag } from "../../interaction/linkDrag";
import { DragGhost } from "../../ui/DragGhost";
import { AnchoredMenu } from "../../overlay/AnchoredMenu";
import { FADE, RISE } from "../../motion";
import { IconButton } from "../../ui/Button";
import { QuoteCard, type QuoteCardProps } from "./Quote";
import { Icon } from "../../ui/Icon";

/** Props of {@link Composer}. */
export type ComposerProps = {
  connected: boolean;
  draft: string;
  setDraft: (v: string) => void;
  placeholder: string;
  canSubmit: boolean;
  /** The agent's loop is running: the glass takes a live rim. A send is always live; a message mid-run joins the agent's next step. */
  working?: boolean;
  /** The message the draft answers, shown over the field; null when it is not a reply. */
  quote?: Omit<QuoteCardProps, "onDrop"> | null;
  /** Drop the quote. */
  onDropQuote: () => void;
  /** Floats above the field, such as the chip saying what the agent is doing. */
  above?: ReactNode;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  fileInputRef: RefObject<HTMLInputElement | null>;
  /** Files staged to upload to the box when the message is sent, each with its upload state. */
  attachments: DraftAttachment[];
  onRemoveAttachment: (index: number) => void;
  /** Add files to the draft: picked, pasted, dropped, or a long paste turned into a text file. */
  onPickFiles: (files: FileList | File[] | null) => void;
  /** Open the box's files to pick files and folders to link into the draft. */
  /** Open the device's camera to take a photo for the draft. */
  /** The camera was chosen from the attach menu; `from` is the attach button, which the camera hangs from. */
  onCamera: (from: DOMRect) => void;
  onSubmit: (e: FormEvent) => void;
  onKeyDown: (e: KeyboardEvent<HTMLTextAreaElement>) => void;
  /** Focus the field once this composer mounts (Talk to Dadi). */
  autoFocus?: boolean;
  /** Reports the composer's rendered height as it grows or shrinks. */
  onHeight: (px: number) => void;
  /** The tallest the field grows before it scrolls, in px. */
  fieldMaxPx: number;
};

/**
 * The thread's composer: a glass card floating over the thread, which scrolls beneath it.
 * Files dropped on it or pasted into it join the draft, and so does a paste over PASTE_ATTACHMENT_CHARS, as a
 * text file, instead of flooding the field. Staged files and the attach menu arrive and leave with motion.
 */
export function Composer({
  connected,
  draft,
  setDraft,
  placeholder,
  canSubmit,
  working = false,
  above,
  quote = null,
  onDropQuote,
  textareaRef,
  fileInputRef,
  attachments,
  onRemoveAttachment,
  onPickFiles,
  onCamera,
  onSubmit,
  onKeyDown,
  autoFocus = false,
  onHeight,
  fieldMaxPx,
}: ComposerProps) {
  const [attachAnchor, setAttachAnchor] = useState<DOMRect | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const el = rootRef.current;
    if (!el) {
      return;
    }
    const report = () => onHeight(Math.ceil(el.getBoundingClientRect().height));
    report();
    const ro = new ResizeObserver(report);
    ro.observe(el);
    return () => ro.disconnect();
  }, [onHeight]);

  useEffect(() => {
    if (!autoFocus) {
      return;
    }
    textareaRef.current?.focus();
  }, [autoFocus, textareaRef]);

  const link = useLinkMenu(draft, setDraft, textareaRef);
  const dragging = useLinkDrag();
  const [carried, setCarried] = useState(false);
  const plusActions = attachActions({ onCamera: () => attachAnchor !== null && onCamera(attachAnchor), onUpload: () => fileInputRef.current?.click() });

  return (
    <motion.div ref={rootRef} {...RISE} className="pointer-events-none absolute inset-x-0 bottom-0 z-20 pb-[0.65rem]">
      <div className="relative z-10 px-3">
        {above}
        <AnimatePresence initial={false}>{quote ? <QuoteCard key="quote" {...quote} onDrop={onDropQuote} /> : null}</AnimatePresence>
        <AnimatePresence initial={false}>
          {!connected ? (
            <motion.p key="offline" {...FADE} className="pointer-events-none mb-1.5 px-1 text-center text-[11px] text-ink-ghost">
              Connect to message agent
            </motion.p>
          ) : null}
        </AnimatePresence>
        <div className="relative">
        <ErrorBoundary label="The link menu" compact>
          <LinkMenu menu={link} />
        </ErrorBoundary>
          <form
            onSubmit={onSubmit}
            onDragOver={(e) => {
              if (connected && (e.dataTransfer.types.includes("Files") || e.dataTransfer.types.includes(LINK_DRAG_TYPE))) {
                e.preventDefault();
                setCarried(e.dataTransfer.types.includes(LINK_DRAG_TYPE));
              }
            }}
            onDragLeave={() => setCarried(false)}
            onDrop={(e) => {
              setCarried(false);
              const dropped = e.dataTransfer.getData(LINK_DRAG_TYPE);
              if (connected && dropped !== "") {
                e.preventDefault();
                link.insert(dropped);
                return;
              }
              if (connected && e.dataTransfer.files.length > 0) {
                e.preventDefault();
                onPickFiles(e.dataTransfer.files);
              }
            }}
            {...{ [LINK_DROP_ATTR]: "" }}
            className={`composer-glass pointer-events-auto relative flex flex-col gap-2 px-2 py-2 transition-[opacity,box-shadow] duration-slow ease-dadi ${working ? "composer-glass--live" : ""} ${connected ? "" : "opacity-70"}`}
          >
            <AnimatePresence initial={false}>
              {(dragging === null && !carried) || !connected ? null : (
                <motion.div key="drop" {...FADE} style={{ backgroundColor: "var(--bone)", backgroundImage: dragging?.over !== false ? "linear-gradient(var(--sage-fill), var(--sage-fill))" : "none" }} className={`pointer-events-none absolute inset-0 z-10 flex items-center justify-center rounded-[inherit] text-[13px] transition-colors duration-slow ease-dadi ${dragging?.over !== false ? "text-ink" : "text-ink-faint"}`} />
              )}
            </AnimatePresence>
            {dragging?.ghost ? <DragGhost label={dragging.label} x={dragging.x} y={dragging.y} blocked={!dragging.over} /> : null}
            <AnimatePresence initial={false}>
              {attachments.length > 0 ? (
                <motion.div key="staged" {...RISE} className="flex gap-2 overflow-x-auto px-3 pt-3">
                  <AnimatePresence initial={false}>
                    {attachments.map((att, index) => {
                      const status = draftStatusLine(att);
                      return (
                      <motion.div key={att.id} {...RISE} className="relative shrink-0">
                        {att.previewUrl && att.upload.state === "staged" ? (
                          <img src={att.previewUrl} alt={att.file.name} className="size-14 rounded-[12px] object-cover" />
                        ) : (
                          <div className="flex h-14 max-w-[9rem] flex-col justify-center rounded-[12px] bg-sage-fill px-2.5 text-[11px] leading-tight text-ink-muted">
                            <span data-selectable className="truncate">
                              {att.file.name}
                            </span>
                            <span title={status.text} className={`truncate ${status.failed ? "text-error" : "text-ink-ghost"}`}>
                              {status.text}
                            </span>
                          </div>
                        )}
                        <span className="absolute -top-2 -right-2">
                          <IconButton icon="close" label="Remove attachment" size={32} iconSize={12} disabled={att.upload.state === "uploading"} onClick={() => onRemoveAttachment(index)} />
                        </span>
                      </motion.div>
                      );
                    })}
                  </AnimatePresence>
                </motion.div>
              ) : null}
            </AnimatePresence>
            <div data-bare-field className="flex items-end gap-1">
              <input
                ref={fileInputRef}
                type="file"
                className="hidden"
                multiple
                onChange={(e) => {
                  onPickFiles(e.target.files);
                  e.target.value = "";
                }}
              />
              <span className="mb-0.5">
                <IconButton
                  icon="plus"
                  label="Attach"
                  title={undefined}
                  className="rounded-full"
                  size={36}
                  disabled={!connected}
                  aria-expanded={attachAnchor !== null}
                  onClick={(e) => setAttachAnchor(attachAnchor === null ? e.currentTarget.getBoundingClientRect() : null)}
                />
              </span>
              <AnchoredMenu actions={plusActions} anchor={attachAnchor} onClose={() => setAttachAnchor(null)} width={210} />
              <textarea
                ref={textareaRef}
                value={draft}
                {...link.field}
                onChange={(e) => {
                  setDraft(e.target.value);
                  link.field.onSelect(e);
                }}
                onKeyDown={(e) => {
                  if (!link.onKeyDown(e)) {
                    onKeyDown(e);
                  }
                }}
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
                rows={1}
                disabled={!connected}
                placeholder={connected ? placeholder : "Connect to message agent"}
                className={`scroll block min-h-[40px] w-full flex-1 resize-none bg-transparent px-1 py-2.5 text-[15px] leading-snug outline-none placeholder:text-ink-ghost disabled:cursor-default text-ink`}
                style={{ maxHeight: fieldMaxPx }}
              />
              <button
                type="submit"
                aria-label="Send"
                disabled={!canSubmit}
                className={`mb-0.5 inline-flex size-9 shrink-0 items-center justify-center rounded-full transition-colors duration-slow ease-dadi ${
                  canSubmit ? "bg-ink text-bone hover:opacity-90" : "bg-transparent text-ink-muted"
                } disabled:cursor-default`}
              >
                <Icon name="send" size={17} />
              </button>
            </div>
          </form>
        </div>
      </div>
    </motion.div>
  );
}
