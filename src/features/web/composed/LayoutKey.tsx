import { rectsOf, type Layout } from "./layout";

/** Props of {@link LayoutKey}. */
export type LayoutKeyProps = {
  layout: Layout;
  /** The leaf drawn full: the pane with the focus. */
  focused?: string | null;
  /** A leaf drawn as an outline: a pane that is not there yet. */
  coming?: string;
  size?: number;
};

/** A composed tab's mark: a small picture of its arrangement, the pane with the focus filled. It stands where a tab's favicon does, and at the right end of the address bar. */
export function LayoutKey({ layout, focused = null, coming, size = 16 }: LayoutKeyProps) {
  const width = Math.round(size * 1.18);
  const height = Math.round(size * 0.88);
  const cells = [...rectsOf(layout, { x: 0.5, y: 0.5, width: width - 1, height: height - 1 }, 1.5)];
  return (
    <svg className="layout-key" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden data-drag-mark="">
      {cells.map(([id, cell]) => (
        <rect key={id} x={cell.x} y={cell.y} width={Math.max(1, cell.width)} height={Math.max(1, cell.height)} rx={1.5} data-on={id === focused ? "" : undefined} data-coming={id === coming ? "" : undefined} />
      ))}
    </svg>
  );
}
