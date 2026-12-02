// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { MotionGlobalConfig } from "motion/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getToasts, pushToast, resetToasts } from "../../../contexts/toasts";
import { Toaster } from "./Toaster";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
MotionGlobalConfig.skipAnimations = true;

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  resetToasts();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() =>
    root.render(
      <MemoryRouter>
        <Toaster />
      </MemoryRouter>,
    ),
  );
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  resetToasts();
});

/** The toast whose title is `title`, as drawn. */
const toast = (title: string) => [...host.querySelectorAll<HTMLElement>(".tst")].find((el) => el.textContent?.includes(title)) ?? null;

describe("Toaster", () => {
  it("counts a default toast down and takes it away when its countdown ends", () => {
    act(() => pushToast({ key: "a", tone: "ok", title: "Stopped finance-specialist." }));
    const bar = toast("Stopped finance-specialist.")!.querySelector<HTMLElement>(".tst-bar")!;
    expect(bar.style.animationDuration).toBe("6000ms");
    act(() => {
      bar.dispatchEvent(new Event("animationend", { bubbles: true }));
    });
    expect(getToasts().filter((t) => !t.leaving)).toEqual([]);
  });

  it("keeps a persistent toast up with no countdown until it is dismissed", () => {
    act(() => pushToast({ key: "b", tone: "error", persistent: true, title: "Stopped networking-specialist, but not every helper" }));
    const drawn = toast("not every helper")!;
    expect(drawn.querySelector(".tst-bar")).toBeNull();
    act(() => drawn.querySelector<HTMLButtonElement>("button[aria-label='Dismiss']")!.click());
    expect(getToasts().filter((t) => !t.leaving)).toEqual([]);
  });
});
