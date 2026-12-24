import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import type { ToolsInUse } from "../../../features/agents/sessions";
import { EASE, FAST_S } from "../../motion";
import { Icon } from "../../ui/Icon";

/** Props of {@link ToolGlyphs}. */
export type ToolGlyphsProps = {
  /** Which tools the agent is using now; nothing is drawn when neither is. */
  tools: ToolsInUse;
  /** Glyph size in px. */
  size?: number;
  className?: string;
};

const KINDS = [
  { key: "browser", icon: "browser", words: "Using the browser" },
  { key: "terminal", icon: "terminal", words: "Using the terminal" },
] as const;

/**
 * A quiet, icon-only sign that an agent is using the browser and/or the terminal, in the live status pill and after an agent's name
 * in the conversation list. Each glyph fades and scales in and out (at once under reduced motion), says what it is on hover and to a
 * screen reader, and takes no click.
 */
export function ToolGlyphs({ tools, size = 12, className = "" }: ToolGlyphsProps) {
  const reduced = useReducedMotion() ?? false;
  const transition = reduced ? { duration: 0 } : { duration: FAST_S, ease: EASE };
  return (
    <span className={`flex flex-none items-center gap-1 ${className}`}>
      <AnimatePresence initial={false}>
        {KINDS.filter(({ key }) => tools[key]).map(({ key, icon, words }) => (
          <motion.span
            key={key}
            role="img"
            aria-label={words}
            title={words}
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={{ opacity: 0, scale: 0.6 }}
            transition={transition}
            data-tool={key}
            className="flex flex-none items-center"
          >
            <Icon name={icon} size={size} />
          </motion.span>
        ))}
      </AnimatePresence>
    </span>
  );
}
