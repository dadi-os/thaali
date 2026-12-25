import { useEffect, useReducer } from "react";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { RECENT_USE_MS, shownUse, type ToolsInUse } from "../../../features/agents/sessions";
import { EASE, FAST_S } from "../../motion";
import { formatAge } from "../../lib/ux/time";
import { Icon } from "../../ui/Icon";

/** Props of {@link ToolGlyphs}. */
export type ToolGlyphsProps = {
  /** The agent's use of each tool; one not used within the hour is not drawn. */
  tools: ToolsInUse;
  /** Glyph size in px. */
  size?: number;
  className?: string;
};

const KINDS = [
  { key: "browser", icon: "browser", name: "the browser" },
  { key: "terminal", icon: "terminal", name: "the terminal" },
] as const;

/**
 * A quiet, icon-only sign after an agent's name in the conversation list that it is using the browser and/or the terminal, or, fainter,
 * that it did within the last hour. A recent glyph leaves when its hour is up, with no event to say so. Each glyph fades and scales in and out (at once under reduced motion), says what it is on hover and to a
 * screen reader, and takes no click.
 */
export function ToolGlyphs({ tools, size = 12, className = "" }: ToolGlyphsProps) {
  const reduced = useReducedMotion() ?? false;
  const [, refresh] = useReducer((count: number) => count + 1, 0);
  const now = Date.now();
  const recent = KINDS.map(({ key }) => tools[key]).filter((use): use is number => typeof use === "number" && shownUse(use, now) === "recent");
  const nextExpiry = recent.length === 0 ? null : Math.min(...recent) + RECENT_USE_MS;
  useEffect(() => {
    if (nextExpiry === null) {
      return undefined;
    }
    // A little past the hour: a timer that fired early would find the use still recent and never look again.
    const timer = setTimeout(refresh, Math.max(0, nextExpiry - Date.now()) + 50);
    return () => clearTimeout(timer);
  }, [nextExpiry]);
  const transition = reduced ? { duration: 0 } : { duration: FAST_S, ease: EASE };
  return (
    <span className={`flex flex-none items-center gap-1 ${className}`}>
      <AnimatePresence initial={false}>
        {KINDS.flatMap(({ key, icon, name }) => {
          const use = tools[key];
          const shown = shownUse(use, now);
          return shown === null ? [] : [{ key, icon, shown, words: typeof use === "number" ? `Used ${name} ${formatAge(new Date(use).toISOString(), now)} ago` : `Using ${name}` }];
        }).map(({ key, icon, shown, words }) => (
          <motion.span
            key={key}
            role="img"
            aria-label={words}
            title={words}
            initial={{ opacity: 0, scale: 0.6 }}
            animate={{ opacity: shown === "now" ? 1 : 0.45, scale: 1 }}
            exit={{ opacity: 0, scale: 0.6 }}
            transition={transition}
            data-tool={key}
            data-use={shown}
            onPointerEnter={shown === "recent" ? refresh : undefined}
            className="flex flex-none items-center"
          >
            <Icon name={icon} size={size} />
          </motion.span>
        ))}
      </AnimatePresence>
    </span>
  );
}
