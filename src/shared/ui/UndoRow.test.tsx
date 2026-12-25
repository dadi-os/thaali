// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MotionGlobalConfig } from "motion/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { recordUndo, resetUndo, undoLast } from "../../contexts/undo";
import { UNDO_ROW_MS, UndoRow } from "./UndoRow";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
MotionGlobalConfig.skipAnimations = true;

let host: HTMLElement;
let root: Root;
beforeEach(() => {
  resetUndo();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe("UndoRow", () => {
  it("takes its own action back, and goes when Cmd-Z already did", async () => {
    const undo = vi.fn();
    const entry = { label: "move to the trash", undo };
    recordUndo(entry);
    const gone = vi.fn();
    act(() => root.render(<UndoRow entry={entry} text="Moved a.md to the trash" onGone={gone} />));
    await act(async () => host.querySelector("button")!.click());
    expect(undo).toHaveBeenCalledTimes(1);
    expect(gone).toHaveBeenCalled();

    const other = { label: "move to the trash", undo: vi.fn() };
    recordUndo(other);
    const gone2 = vi.fn();
    act(() => root.render(<UndoRow key="2" entry={other} text="Moved b.md to the trash" onGone={gone2} />));
    await act(async () => undoLast());
    expect(gone2).toHaveBeenCalled();
  });

  it("leaves when its time runs out, but not while the pointer rests on it", () => {
    vi.useFakeTimers();
    const entry = { label: "x", undo: vi.fn() };
    recordUndo(entry);
    const gone = vi.fn();
    act(() => root.render(<UndoRow entry={entry} text="Moved" onGone={gone} />));
    const row = host.querySelector("[data-undo-row]")!;
    act(() => row.dispatchEvent(new PointerEvent("pointerover", { bubbles: true })));
    act(() => vi.advanceTimersByTime(UNDO_ROW_MS * 2));
    expect(gone).not.toHaveBeenCalled();
    act(() => row.dispatchEvent(new PointerEvent("pointerout", { bubbles: true })));
    act(() => vi.advanceTimersByTime(UNDO_ROW_MS));
    expect(gone).toHaveBeenCalled();
  });
});
