/** The box a path's points span, with its centre. */
export type PathBounds = { x0: number; y0: number; x1: number; y1: number; width: number; height: number; cx: number; cy: number };

const NUMBER = /^[+-]?(\d+\.?\d*|\.\d+)(e[+-]?\d+)?/;
const STEPS = 24;

/**
 * The bounds of an SVG path made of the commands the icon set uses (M L H V C S A Z, either case; arcs circular).
 * Curves and arcs are sampled, so the box is exact to a few hundredths of a unit; the stroke is not included.
 */
export function pathBounds(d: string): PathBounds {
  let i = 0;
  let cmd = "";
  let x = 0;
  let y = 0;
  let sx = 0;
  let sy = 0;
  const xs: number[] = [];
  const ys: number[] = [];
  const skip = () => {
    while (i < d.length && /[\s,]/.test(d[i]!)) i++;
  };
  const num = () => {
    skip();
    const m = NUMBER.exec(d.slice(i));
    if (!m) throw new Error(`bad path number at ${i} in "${d}"`);
    i += m[0].length;
    return parseFloat(m[0]);
  };
  const flag = () => {
    skip();
    return d[i++] === "1";
  };
  const add = (px: number, py: number) => {
    xs.push(px);
    ys.push(py);
  };
  const cubic = (a: number, b: number, c: number, e: number, x1: number, y1: number) => {
    for (let s = 0; s <= STEPS; s++) {
      const t = s / STEPS;
      const u = 1 - t;
      add(u ** 3 * x + 3 * u * u * t * a + 3 * u * t * t * c + t ** 3 * x1, u ** 3 * y + 3 * u * u * t * b + 3 * u * t * t * e + t ** 3 * y1);
    }
  };
  for (;;) {
    skip();
    if (i >= d.length) break;
    if (/[a-zA-Z]/.test(d[i]!)) cmd = d[i++]!;
    const rel = cmd === cmd.toLowerCase();
    const kind = cmd.toUpperCase();
    const ox = rel ? x : 0;
    const oy = rel ? y : 0;
    if (kind === "Z") {
      x = sx;
      y = sy;
    } else if (kind === "M") {
      x = ox + num();
      y = oy + num();
      sx = x;
      sy = y;
      add(x, y);
      cmd = rel ? "l" : "L";
    } else if (kind === "L") {
      x = ox + num();
      y = oy + num();
      add(x, y);
    } else if (kind === "H") {
      x = ox + num();
      add(x, y);
    } else if (kind === "V") {
      y = oy + num();
      add(x, y);
    } else if (kind === "C" || kind === "S") {
      const a = kind === "C" ? ox + num() : x;
      const b = kind === "C" ? oy + num() : y;
      const c = ox + num();
      const e = oy + num();
      const x1 = ox + num();
      const y1 = oy + num();
      cubic(a, b, c, e, x1, y1);
      x = x1;
      y = y1;
    } else if (kind === "A") {
      const r0 = Math.abs(num());
      num();
      num();
      const large = flag();
      const sweep = flag();
      const x1 = ox + num();
      const y1 = oy + num();
      const half = Math.hypot(x - x1, y - y1) / 2;
      const r = Math.max(r0, half);
      const h = Math.sqrt(Math.max(0, r * r - half * half));
      const k = (large === sweep ? -1 : 1) * (h / half);
      const cx = (x + x1) / 2 + (k * (y - y1)) / 2;
      const cy = (y + y1) / 2 - (k * (x - x1)) / 2;
      const a0 = Math.atan2(y - cy, x - cx);
      let a1 = Math.atan2(y1 - cy, x1 - cx);
      if (!sweep && a1 > a0) a1 -= 2 * Math.PI;
      if (sweep && a1 < a0) a1 += 2 * Math.PI;
      if (large && Math.abs(a1 - a0) < Math.PI) a1 += sweep ? 2 * Math.PI : -2 * Math.PI;
      for (let s = 0; s <= STEPS; s++) {
        const a = a0 + ((a1 - a0) * s) / STEPS;
        add(cx + r * Math.cos(a), cy + r * Math.sin(a));
      }
      x = x1;
      y = y1;
    } else {
      throw new Error(`unsupported path command ${cmd}`);
    }
  }
  const x0 = Math.min(...xs);
  const x1 = Math.max(...xs);
  const y0 = Math.min(...ys);
  const y1 = Math.max(...ys);
  return { x0, y0, x1, y1, width: x1 - x0, height: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}
