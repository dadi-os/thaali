import { useEffect, useRef } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useArm } from "../interaction/useArm";
import { SWAP } from "../motion";
import { Icon, type IconName } from "./Icon";

/** Props of {@link AskTwiceButton}. */
export type AskTwiceButtonProps = {
  icon: IconName;
  /** What it does, as its accessible name and tooltip: "Delete item". */
  label: string;
  /** What it asks once armed: "Press again to delete". */
  ask: string;
  /** Words beside the icon while it is not armed, for a quiet text button ("Forget this device"); an icon alone otherwise. */
  text?: string;
  /** Arms it from elsewhere (a menu command was the first press): each new value arms it and gives it the keyboard. */
  asked?: number;
  size?: number;
  disabled?: boolean;
  /** Runs on the second press. */
  onConfirm: () => void;
};

/**
 * An icon button for what cannot be taken back. The first press arms it: it widens into a solid error pill that says the
 * question beside its icon; the second press runs it. It lets go after a few seconds, on Escape, or when focus or the pointer leaves.
 */
export function AskTwiceButton({ icon, label, ask, text, asked = 0, size = 32, disabled, onConfirm }: AskTwiceButtonProps) {
  const { armed, arm, disarm } = useArm<true>();
  const on = armed === true;
  const ref = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (asked > 0) {
      arm(true);
      ref.current?.focus({ preventScroll: false });
    }
    // Arming follows each new request, not each render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asked]);
  return (
    <motion.button
      ref={ref}
      type="button"
      layout
      transition={{ layout: { duration: 0.22, ease: [0.2, 0, 0, 1] } }}
      aria-label={on ? `${ask}: ${label}` : label}
      title={on ? undefined : label}
      disabled={disabled}
      data-armed={on ? "" : undefined}
      onClick={() => (on ? (disarm(), onConfirm()) : arm(true))}
      onBlur={(event) => event.relatedTarget !== null && disarm()}
      onPointerLeave={disarm}
      onKeyDown={(event) => {
        if (event.key === "Escape" && on) {
          event.preventDefault();
          event.stopPropagation();
          disarm();
        }
      }}
      className={`flex flex-none items-center justify-center gap-1.5 overflow-hidden whitespace-nowrap text-[13px] font-semibold ${on ? "px-3" : text === undefined ? "icon-btn ui-hover-fill text-error" : "ui-hover-fill rounded-[10px] px-3 font-medium text-ink-muted"}`}
      // Colours ease on their own; the width is motion's layout animation (a CSS transform transition here would fight it).
      style={{ height: size, minWidth: size, transition: "background-color var(--fast) var(--ease), color var(--fast) var(--ease)", ...(on ? { borderRadius: size / 2, background: "var(--error)", color: "var(--paper)" } : null) }}
    >
      <motion.span layout="position" className="flex">
        <Icon name={icon} size={16} />
      </motion.span>
      <AnimatePresence initial={false} mode="popLayout">
        {on ? (
          <motion.span key="ask" {...SWAP}>
            {ask}
          </motion.span>
        ) : text === undefined ? null : (
          <motion.span key="text" {...SWAP}>
            {text}
          </motion.span>
        )}
      </AnimatePresence>
    </motion.button>
  );
}
