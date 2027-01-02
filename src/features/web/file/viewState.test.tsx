// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SAVE_AFTER_MS, useViewStateSaver } from "./viewState";

const setViewState = vi.fn();
vi.mock("../data/useWebActions", () => ({ useWebActions: () => ({ setViewState }) }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const tab = { id: "f1", view_state: { mode: "view" } } as never;

function mount() {
  let save!: ReturnType<typeof useViewStateSaver>;
  const Probe = () => {
    save = useViewStateSaver(tab);
    return null;
  };
  const root = createRoot(document.createElement("div"));
  act(() => root.render(<Probe />));
  return { save: (change: object, now?: boolean) => act(() => save(change as never, now)), unmount: () => act(() => root.unmount()) };
}

describe("view state saver", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setViewState.mockClear();
  });
  afterEach(() => vi.useRealTimers());

  it("sends one merged write after a quiet moment", () => {
    const view = mount();
    view.save({ scroll: 10 });
    view.save({ scroll: 40 });
    expect(setViewState).not.toHaveBeenCalled();
    act(() => void vi.advanceTimersByTime(SAVE_AFTER_MS));
    expect(setViewState).toHaveBeenCalledTimes(1);
    expect(setViewState).toHaveBeenCalledWith("f1", { mode: "view", scroll: 40 });
  });

  it("sends what is waiting when the tab goes away", () => {
    const view = mount();
    view.save({ scroll: 5 });
    view.unmount();
    expect(setViewState).toHaveBeenCalledWith("f1", { mode: "view", scroll: 5 });
  });

  it("sends a view turned to at once, with what was waiting, and nothing again after the quiet moment", () => {
    const view = mount();
    view.save({ scroll: 12 });
    view.save({ mode: "edit" }, true);
    expect(setViewState).toHaveBeenCalledTimes(1);
    expect(setViewState).toHaveBeenCalledWith("f1", { mode: "edit", scroll: 12 });
    act(() => void vi.advanceTimersByTime(SAVE_AFTER_MS * 2));
    expect(setViewState).toHaveBeenCalledTimes(1);
  });
});
