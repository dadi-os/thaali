import { motion } from "motion/react";
import { SPRING } from "../motion";

/** Props of {@link Switch}. */
export type SwitchProps = {
  /** Whether it is on. */
  on: boolean;
  /** It stands for several things and only some are on: the knob rests at the centre and it reads as mixed. A press still asks for `!on`. */
  mixed?: boolean;
  /** The accessible name. */
  label: string;
  /** It cannot be changed; it shows its last reading. */
  disabled?: boolean;
  /** A command for it is in flight. */
  busy?: boolean;
  /** Called with the state a press asks for. */
  onChange: (on: boolean) => void;
};

/** How far the knob travels from off to on, in px: the 44 px track less the 24 px knob and its 4 px inset at each end (`.ui-switch`). */
const TRAVEL = 12;

/**
 * A power switch in the control family: a 44 x 32 glass track with a thin rim whose knob slides on a spring; on, the track takes a
 * sage tint (`.ui-switch` in the theme, the same in light and dark). For two states of one thing, or of a group, which can also be
 * mixed (the knob at the centre, half the tint); for a choice of a few use Segmented.
 */
export function Switch({ on, mixed = false, label, disabled = false, busy = false, onChange }: SwitchProps) {
  return (
    <button type="button" role="switch" aria-checked={mixed ? "mixed" : on} aria-label={label} aria-busy={busy ? true : undefined} disabled={disabled} className="ui-switch" onClick={() => onChange(!on)}>
      <motion.span className="ui-switch__knob" initial={false} animate={{ x: mixed ? TRAVEL / 2 : on ? TRAVEL : 0 }} transition={SPRING} />
    </button>
  );
}
