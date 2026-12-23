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

import { useDesktopUpdate, useUpdateToasts } from "./useDesktopUpdate";

function Reader({ trigger }: { trigger: string }) {
  const { check } = useDesktopUpdate(trigger);
  return <button onClick={check}>{trigger}</button>;
}
function Toasts() {
  useUpdateToasts();
  return null;
}

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  toasts.length = 0;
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
  it("tells a result once however many places read the phase and however many toast hooks are mounted", async () => {
    await act(async () => {
      root.render(
        <>
          <Reader trigger="banner" />
          <Reader trigger="viewer" />
          <Toasts />
          <Toasts />
        </>,
      );
    });
    await act(async () => emit({ phase: "up_to_date", version: "0.0.1" }));
    expect(toasts.map((toast) => toast.title)).toEqual(["Dadi is up to date"]);
  });

  it("keeps checking quiet", async () => {
    await act(async () => root.render(<Toasts />));
    await act(async () => emit({ phase: "checking" }));
    expect(toasts).toEqual([]);
  });

  it("one click is one check, with its trigger", async () => {
    await act(async () => root.render(<Reader trigger="banner" />));
    await act(async () => host.querySelector("button")!.click());
    expect(checks).toEqual(["banner"]);
  });
});
