import type { LayerRect } from "../../desktop/layers";

/** Gap between the stack and the edges of the content area. */
export const TOAST_INSET = 16;

/**
 * Where the toast stack sits: its right edge `right` px from the window's right edge and its bottom edge `bottom` px from the window's bottom edge. The stack is
 * anchored bottom-right of the content area (`content`, the page view while one is shown), and when the Talk-to-Dadi dock (`dock`) is drawn inside that area it sits above it.
 */
export function toastInsets(content: LayerRect, dock: LayerRect | null, win: { width: number; height: number }, inset = TOAST_INSET): { right: number; bottom: number } {
  const overDock = dock !== null && dock.width > 0 && dock.x < content.x + content.width && content.x < dock.x + dock.width && dock.y > content.y && dock.y < content.y + content.height;
  const floor = overDock ? dock.y : content.y + content.height;
  return { right: Math.max(0, win.width - (content.x + content.width)) + inset, bottom: Math.max(0, win.height - floor) + inset };
}

/** The rectangle `count` rows of the stack take, for deciding whether it meets the page view. */
export function toastStack(insets: { right: number; bottom: number }, win: { width: number; height: number }, count: number, width: number, row: number): LayerRect {
  const height = Math.max(1, count) * row;
  return { x: win.width - insets.right - width, y: win.height - insets.bottom - height, width, height };
}
