import type { CSSProperties } from "react";

type Pool = {
  /** Centre, in percent of the ground's width and height. */
  x: number;
  y: number;
  /** Diameter, in percent of the ground's width. */
  size: number;
  hue: "sage" | "cool" | "warm";
  /** Peak strength in percent, before the scheme's gain. */
  strength: number;
  /** Seconds one drift takes, and the (negative) seconds it starts into it. */
  drift: number;
  phase: number;
};

/** Nine faint pools spread over the ground at varied sizes; speeds and phases differ so they never move together. */
const POOLS: readonly Pool[] = [
  { x: 8, y: 10, size: 53, hue: "sage", strength: 28, drift: 31, phase: -4 },
  { x: 92, y: 8, size: 46, hue: "cool", strength: 25, drift: 37, phase: -19 },
  { x: 50, y: 52, size: 51, hue: "warm", strength: 21, drift: 41, phase: -11 },
  { x: 12, y: 88, size: 48, hue: "sage", strength: 24, drift: 29, phase: -23 },
  { x: 78, y: 72, size: 44, hue: "cool", strength: 19, drift: 34, phase: -8 },
  { x: 90, y: 40, size: 34, hue: "warm", strength: 18, drift: 23, phase: -15 },
  { x: 36, y: 20, size: 32, hue: "sage", strength: 18, drift: 27, phase: -2 },
  { x: 24, y: 56, size: 39, hue: "cool", strength: 15, drift: 43, phase: -30 },
  { x: 64, y: 94, size: 37, hue: "warm", strength: 18, drift: 25, phase: -17 },
];

/**
 * The ground dadi sits on, as on the phone: bone with soft pools of sage, cool and warm light drifting slowly,
 * faint enough to read as atmosphere. The drift is transform-only, and reduced motion holds the pools still.
 * Fills its positioned parent.
 */
export function FieldBloom() {
  return (
    <div aria-hidden className="field-bloom">
      {POOLS.map((pool, i) => (
        <span
          key={i}
          className="field-bloom__pool"
          style={
            {
              left: `${pool.x - pool.size / 2}%`,
              top: `${pool.y}%`,
              width: `${pool.size}%`,
              marginTop: `-${pool.size / 2}vw`,
              "--c": `var(--bloom-${pool.hue})`,
              "--a": `${pool.strength}%`,
              "--d": `${pool.drift}s`,
              "--t": `${pool.phase}s`,
            } as CSSProperties
          }
        />
      ))}
    </div>
  );
}
