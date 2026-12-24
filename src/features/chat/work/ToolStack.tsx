import { useEffect, useLayoutEffect, useRef } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { EASE, FAST_S, SLOW_S, SPRING } from "../../../shared/motion";
import { Tooltip } from "../../../shared/overlay/Tooltip";
import { Icon } from "../../../shared/ui/Icon";
import { toolStack, toolStateWords, type AgentTool } from "../../agents/sessions";
import { middleCut } from "./words";

/** An icon's size, in px. */
export const TOOL_ICON_PX = 13;
/** How far each icon of the shut stack sits behind the one in front of it, in px: what shows of it is its right edge. */
export const TOOL_STEP_PX = 5;
/** The distance between icons once the stack is spread, in px: each is then its own target. */
export const TOOL_PITCH_PX = 22;
/** The clear line between an icon and the one it sits behind, in px. */
const CUT_PX = 1.5;
/** How long the pointer may be off the spread stack before it shuts, in ms: a slip past its edge does not close it. */
const SHUT_MS = 180;

/** Where the `index`th icon of a stack sits from its left edge, in px. */
export function toolX(index: number, spread: boolean): number {
  return index * (spread ? TOOL_PITCH_PX : TOOL_STEP_PX);
}

/** A stack's width for `count` icons, in px. */
export function stackWidth(count: number, spread: boolean): number {
  return count === 0 ? 0 : TOOL_ICON_PX + toolX(count - 1, spread);
}

/** What a tool is, for a tooltip and a list row: its name, then its state and where it is. */
export function toolLines(tool: AgentTool, now: number): { name: string; facts: string } {
  return { name: tool.name, facts: [toolStateWords(tool, now), middleCut(tool.detail, 44)].filter((part) => part !== "").join(" · ") };
}

/** What a press on a tool does, in words. */
export function toolAction(tool: AgentTool): string {
  return tool.kind === "browser" ? "Open tab" : "Open terminal";
}

/** Props of {@link ToolStack}. */
export type ToolStackProps = {
  /** The agent's browser tabs and terminals, most recently steered first (see `agentTools`). Nothing is drawn for none. */
  tools: AgentTool[];
  /** The stack is spread into separate icons; its owner holds this so the pill's hidden twin keeps the same width. */
  spread: boolean;
  onSpread: (spread: boolean) => void;
  /** Opens a tool: its tab in the page region, or its terminal's modal. */
  onOpen: (tool: AgentTool) => void;
  /** The time the tooltips' ages are measured from. */
  now?: number;
};

/**
 * The agent's browser tabs and terminals in the status pill: bare icons, the most recently steered in front and each one after it
 * tucked behind the last so only its right edge shows, like windows in a pile. One, three or five take 13, 23 and 33 px; past the cap
 * the rest are a quiet "+N" (the pill's open card lists them all). A working one is in full ink and an idle one faint; there is no chip,
 * fill or badge. Pointing at the stack or tabbing into it spreads it into separate icons, each a button that opens its tab or its terminal
 * and says its name and state in a tooltip; a touch spreads it first and the next touch opens. When the order changes the icons glide
 * to their new places on the reorder spring and the one that came forward lifts over the others, like a carousel turning; a new one
 * fades in at its place and one that closed fades out. Reduced motion places everything at once.
 */
export function ToolStack({ tools, spread, onSpread, onOpen, now = Date.now() }: ToolStackProps) {
  const reduced = useReducedMotion() ?? false;
  const { shown, more } = toolStack(tools);
  const icons = useRef(new Map<string, HTMLElement>());
  const order = useRef<string[]>([]);
  const shut = useRef<number | undefined>(undefined);
  const touched = useRef(false);
  const swallow = useRef(false);
  const deck = useRef<HTMLSpanElement>(null);
  const keys = shown.map((tool) => tool.key).join("\n");

  // The icon that came forward lifts over the ones it passes, so the reorder reads as a turn and not a shuffle.
  useLayoutEffect(() => {
    const before = order.current;
    const after = keys === "" ? [] : keys.split("\n");
    order.current = after;
    if (reduced) {
      return;
    }
    after.forEach((key, index) => {
      const was = before.indexOf(key);
      const icon = icons.current.get(key);
      if (was > index && icon !== undefined && typeof icon.animate === "function") {
        icon.animate([{ transform: "translateY(0)" }, { transform: "translateY(-5px)" }, { transform: "translateY(0)" }], { duration: SLOW_S * 1000, easing: `cubic-bezier(${EASE.join(",")})` });
      }
    });
  }, [keys, reduced]);

  useEffect(() => () => window.clearTimeout(shut.current), []);
  // A stack spread by touch has no pointer to leave it: a touch anywhere else shuts it.
  useEffect(() => {
    if (!spread) {
      touched.current = false;
      return undefined;
    }
    const away = (event: PointerEvent) => {
      if (touched.current && deck.current !== null && event.target instanceof Node && !deck.current.contains(event.target)) {
        onSpread(false);
      }
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [spread, onSpread]);

  if (shown.length === 0) {
    return null;
  }
  const open = (next: boolean) => {
    window.clearTimeout(shut.current);
    if (next) {
      onSpread(true);
    } else {
      shut.current = window.setTimeout(() => onSpread(false), SHUT_MS);
    }
  };
  const glide = reduced ? { duration: 0 } : SPRING;
  const fade = reduced ? { duration: 0 } : { duration: FAST_S, ease: EASE };
  return (
    <span className="tool-stack" data-tool-stack={spread ? "spread" : "stacked"}>
      <motion.span
        ref={deck}
        role="group"
        aria-label={`${tools.length} ${tools.length === 1 ? "tab or terminal" : "tabs and terminals"}`}
        className="tool-stack__deck"
        initial={false}
        animate={{ width: stackWidth(shown.length, spread) }}
        transition={glide}
        onMouseEnter={() => open(true)}
        onMouseLeave={() => touched.current || open(false)}
        onPointerDownCapture={(event) => {
          // A finger has no hover: its first touch spreads the stack and opens nothing.
          swallow.current = event.pointerType !== "mouse" && !spread;
          if (swallow.current) {
            touched.current = true;
            open(true);
          }
        }}
        onClickCapture={(event) => {
          if (swallow.current) {
            swallow.current = false;
            event.preventDefault();
            event.stopPropagation();
          }
        }}
        onFocus={() => open(true)}
        onBlur={(event) => {
          if (!(event.relatedTarget instanceof Node) || !event.currentTarget.contains(event.relatedTarget)) {
            open(false);
          }
        }}
      >
        <AnimatePresence initial={false}>
          {shown.map((tool, index) => {
            const lines = toolLines(tool, now);
            const behind = index > 0 && !spread;
            return (
              <motion.span
                key={tool.key}
                data-tool={tool.kind}
                data-tool-state={tool.active ? "active" : "idle"}
                className="tool-stack__slot"
                style={{ zIndex: shown.length - index }}
                initial={{ opacity: 0, scale: 0.6, x: toolX(index, spread) }}
                animate={{ opacity: tool.active ? 1 : 0.45, scale: 1, x: toolX(index, spread) }}
                exit={{ opacity: 0, scale: 0.6 }}
                whileHover={{ opacity: 1 }}
                whileFocus={{ opacity: 1 }}
                transition={{ x: glide, opacity: fade, scale: fade }}
              >
                <Tooltip
                  content={
                    <span className="flex flex-col">
                      <span className="line-clamp-2 font-medium">{lines.name}</span>
                      <span className="text-ink-muted">{lines.facts}</span>
                    </span>
                  }
                >
                  <button
                    type="button"
                    className="tool-stack__item"
                    aria-label={`${toolAction(tool)}: ${lines.name}, ${toolStateWords(tool, now)}`}
                    onClick={(event) => {
                      event.stopPropagation();
                      onOpen(tool);
                    }}
                  >
                    <motion.span
                      ref={(element: HTMLSpanElement | null) => {
                        if (element === null) {
                          icons.current.delete(tool.key);
                        } else {
                          icons.current.set(tool.key, element);
                        }
                      }}
                      className="flex"
                      initial={false}
                      animate={{ clipPath: `inset(0px 0px 0px ${behind ? TOOL_ICON_PX - TOOL_STEP_PX + CUT_PX : 0}px)` }}
                      transition={fade}
                    >
                      <Icon name={tool.kind} size={TOOL_ICON_PX} />
                    </motion.span>
                  </button>
                </Tooltip>
              </motion.span>
            );
          })}
        </AnimatePresence>
      </motion.span>
      {more === 0 ? null : (
        <span className="tool-stack__more" aria-label={`and ${more} more`}>
          +{more}
        </span>
      )}
    </span>
  );
}
