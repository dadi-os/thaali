import { useId, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { WorkBlock } from "../../../types/hath";
import { countNoun } from "../../../shared/lib/ux/plural";
import { EASE } from "../../../shared/motion";
import { Caret } from "../../../shared/ui/Caret";
import { Icon } from "../../../shared/ui/Icon";
import { Tooltip } from "../../../shared/overlay/Tooltip";
import { UsageBreakdown } from "./UsageBreakdown";
import { WorkBody } from "./WorkBody";
import { compactTokens, spanWords, workTokens } from "./words";

/** How the pill grows out to the sides and down: its width and radius ease over 280 ms, its content fades in a beat behind. */
const GROW = { duration: 0.28, ease: EASE } as const;
const CONTENT = { height: { duration: 0.26, ease: EASE }, opacity: { duration: 0.18, ease: EASE, delay: 0.08 } } as const;

/** The pill's horizontal padding (see `.work-btn`), added to its content to get its shut width. */
const PAD_X = 20;

/** The pill's corner radius shut and open, in px. */
const RADIUS_SHUT = 10;
const RADIUS_OPEN = 14;

/** Props of {@link WorkButton}. */
export type WorkButtonProps = {
  agentId: string;
  block: WorkBlock;
};

/**
 * The agent's finished work between two messages, as Hath groups it: a squared pill centred in the thread, "Worked for 3 min · 6
 * tool calls · 264k tokens" (Hath's active time, gaps left out; its tool calls, `yield` left out; every token its calls
 * processed, the parts and the model and tool calls in its tooltip), or "Failed after 40s" in the error tone. It is inset: opened,
 * the same pill grows out to the sides and down to the column's width and holds everything the block did, its entries as flat
 * rows, with no dropdown under it. A running block is not drawn here; the status pill above the composer carries it until it
 * stops. Its content comes with it from `/thread`, so it opens at once.
 */
export function WorkButton({ agentId, block }: WorkButtonProps) {
  const reduced = useReducedMotion() ?? false;
  const [open, setOpen] = useState(false);
  const bodyId = useId();
  const slot = useRef<HTMLDivElement>(null);
  const row = useRef<HTMLSpanElement>(null);
  const [room, setRoom] = useState<{ shut: number; open: number } | null>(null);
  const failed = block.failed;
  const calls = block.tool_calls;
  const tokens = workTokens(block.usage);
  const what = failed ? `Failed after ${spanWords(block.active_ms)}` : `Worked for ${spanWords(block.active_ms)}`;
  // The pill's own width shut, and the column's width open, are what it eases between.
  useLayoutEffect(() => {
    const measure = () => {
      const column = slot.current?.clientWidth;
      const own = row.current === null ? undefined : row.current.offsetWidth + PAD_X;
      if (column !== undefined && own !== undefined && own > 0) {
        setRoom({ shut: Math.min(own, column), open: column });
      }
    };
    measure();
    const observer = new ResizeObserver(measure);
    if (slot.current !== null) {
      observer.observe(slot.current);
    }
    if (row.current !== null) {
      observer.observe(row.current);
    }
    return () => observer.disconnect();
  }, [what, calls, tokens]);
  const header = (
    <button type="button" className="work-btn ui-trans" aria-expanded={open} aria-controls={open ? bodyId : undefined} onClick={() => setOpen(!open)}>
      <span ref={row} className="flex min-w-0 items-center gap-[7px]">
        {failed ? (
          <Icon name="alert" size={13} />
        ) : (
          <span className="work-btn__bolt">
            <Icon name="bolt" size={11} style={{ fill: "currentColor", strokeLinejoin: "round" }} />
          </span>
        )}
        <span className="min-w-0 truncate">
          {what}
          {calls > 0 ? <span className="work-btn__quiet">{` · ${calls} tool ${countNoun(calls, "call")}`}</span> : null}
          {tokens > 0 ? <span className="work-btn__quiet">{` · ${compactTokens(tokens)} tokens`}</span> : null}
        </span>
        <Caret points={open ? "down" : "right"} line="row" />
      </span>
    </button>
  );
  const transition = reduced ? { duration: 0 } : GROW;
  return (
    <div className={`work-row ${failed ? "work-row--failed" : ""}`} data-work-id={block.id}>
      <div
        ref={slot}
        className="flex justify-center"
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) {
            setOpen(false);
            event.stopPropagation();
          }
        }}
      >
        <motion.div
          className="work-inset"
          data-open={open ? "" : undefined}
          initial={false}
          animate={{ width: room === null ? "auto" : open ? room.open : room.shut, borderRadius: open ? RADIUS_OPEN : RADIUS_SHUT }}
          transition={{ width: transition, borderRadius: transition }}
        >
          <Tooltip className="flex w-full justify-center" content={<UsageBreakdown usage={block.usage} toolCalls={calls} />}>
            {header}
          </Tooltip>
          <AnimatePresence initial={false}>
            {open ? (
              <motion.div
                key="content"
                id={bodyId}
                role="region"
                aria-label={what}
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: "auto" }}
                exit={{ opacity: 0, height: 0 }}
                transition={reduced ? { duration: 0 } : CONTENT}
                className="overflow-hidden"
              >
                <div className="work-inset__body">
                  <WorkBody agentId={agentId} block={block} />
                </div>
              </motion.div>
            ) : null}
          </AnimatePresence>
        </motion.div>
      </div>
    </div>
  );
}
