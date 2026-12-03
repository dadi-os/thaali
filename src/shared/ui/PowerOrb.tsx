import type { ButtonHTMLAttributes } from "react";
import { Icon } from "./Icon";

/** Props of {@link PowerOrb}. */
export type PowerOrbProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "aria-label"> & {
  /** The accessible name and tooltip: "Power off dadi" while on, "Connect to dadi" while off. */
  label: string;
  /** Lit green with a glowing glyph, or dim and desaturated with a quiet one. */
  on: boolean;
  /** Diameter in px. */
  size?: number;
};

/**
 * The power button: a green orb with the power glyph inside. On it is lit and the glyph glows; off it is dim and the glyph
 * quiet. It pushes in when pressed and springs back (see PowerOrb.md; Khisso ports that spec).
 */
export function PowerOrb({ label, on, size = 28, className, style, ...rest }: PowerOrbProps) {
  return (
    <button type="button" aria-label={label} title={label} data-on={on ? "" : undefined} className={["power-orb", className ?? ""].filter(Boolean).join(" ")} style={{ width: size, height: size, ...style }} {...rest}>
      <Icon name="power" size={Math.round(size * 0.42)} />
    </button>
  );
}
