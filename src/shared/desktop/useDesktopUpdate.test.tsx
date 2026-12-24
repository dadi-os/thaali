// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const toasts: { title: string }[] = [];
const checks: string[] = [];
let emit: (phase: unknown) => void = () => undefined;
let listeners = 0;
vi.mock("../../contexts/toasts", () => ({ pushToast: (toast: { title: string }) => void toasts.push(toast) }));
vi.mock("./runtime", () => ({ isTauriRuntime: () => true }));
vi.mock("./shell", async (original) => ({
  ...(await original<typeof import("./shell")>()),
  checkForUpdates: async (trigger: string) => void checks.push(trigger),
  updateStatus: async () => ({ phase: "idle" }),
  listenUpdate: async (listener: (phase: never) => void) => {
    listeners += 1;
    const previous = emit;
    emit = (phase) => (previous(phase), listener(phase as never));
    return () => undefined;
  },
}));

import { getWarnings, resetWarnings } from "../../contexts/health";
import { useDesktopUpdate, useUpdateLight } from "./useDesktopUpdate";

function Reader({ trigger }: { trigger: string }) {
  const { check } = useDesktopUpdate(trigger);
  return <button onClick={check}>{trigger}</button>;
}
function Toasts() {
  useUpdateLight();
  return null;
}

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  toasts.length = 0;
  resetWarnings();
  checks.length = 0;
  listeners = 0;
  emit = () => undefined;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("the desktop update", () => {
  it("lights one warning while an update downloads or fails, and nothing toasts", async () => {
    await act(async () => {
      root.render(
        <>
          <Reader trigger="banner" />
          <Toasts />
          <Toasts />
        </>,
      );
    });
    await act(async () => emit({ phase: "downloading", version: "0.0.2", percent: 40 }));
    expect(getWarnings().map((warning) => warning.label)).toEqual(["Updating 40%"]);
    await act(async () => emit({ phase: "failed", reason: "timed out" }));
    expect(getWarnings().map((warning) => [warning.label, warning.detail])).toEqual([["Update failed", "timed out"]]);
    await act(async () => emit({ phase: "up_to_date", version: "0.0.1" }));
    expect(getWarnings()).toEqual([]);
    expect(toasts).toEqual([]);
  });

  it("one click is one check, with its trigger", async () => {
    await act(async () => root.render(<Reader trigger="banner" />));
    await act(async () => host.querySelector("button")!.click());
    expect(checks).toEqual(["banner"]);
  });
});
