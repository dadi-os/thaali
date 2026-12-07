import type { ButtonHTMLAttributes } from "react";
import { Icon } from "./Icon";

/** The glyph's size: 42% of the button, rounded to an even number (never under 14 px) so it sits on whole pixels in the even-sized circle at every zoom. */
export function glyphSize(size: number): number {
  return Math.max(14, 2 * Math.round((size * 0.42) / 2));
}

/** Props of {@link PowerGlass}. */
export type PowerGlassProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children" | "aria-label"> & {
  /** The accessible name and tooltip: "Power off dadi" while on, "Connect to dadi" while off. */
  label: string;
  /** Green-tinted glass, or clear glass with a quiet glyph. */
  on: boolean;
  /** Diameter in px. */
  size?: number;
};

/**
 * The power button: glass with the power glyph inside. On it is lit and the glyph glows; off it is dim and the glyph
 * quiet. It pushes in when pressed and springs back (see PowerGlass.md; Khisso ports that spec).
 */
export function PowerGlass({ label, on, size = 28, className, style, ...rest }: PowerGlassProps) {
  return (
    <button type="button" aria-label={label} title={label} data-on={on ? "" : undefined} className={["power-glass", className ?? ""].filter(Boolean).join(" ")} style={{ width: size, height: size, ...style }} {...rest}>
      <Icon name="power" size={glyphSize(size)} />
    </button>
  );
}
