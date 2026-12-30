// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const native = vi.hoisted(() => ({ calls: [] as string[], answer: [] as Array<() => void> }));
vi.mock("../../../shared/desktop/overlay", () => {
  const call = (name: string) => () => {
    native.calls.push(name);
    return new Promise<boolean>((done) => native.answer.push(() => done(false)));
  };
  return { overlaysAvailable: () => true, onOverlayEvent: () => Promise.resolve(() => undefined), openOverlay: call("open"), closeOverlay: call("close") };
});

import { useOverlay } from "./useOverlay";

it("sends each call once the one before it was answered, so a surface replaced and closed at once ends closed", async () => {
  let overlay!: ReturnType<typeof useOverlay>;
  function Holder() {
    overlay = useOverlay("command");
    return null;
  }
  const host = document.createElement("div");
  const root = createRoot(host);
  await act(async () => root.render(<Holder />));
  const settle = () => act(async () => void (await Promise.resolve()));
  const surface = { kind: "idle" } as const;
  void overlay.open(surface, null, { dismiss: () => undefined });
  void overlay.open(surface, null, { dismiss: () => undefined });
  void overlay.close();
  await settle();
  expect(native.calls).toEqual(["open"]);
  native.answer[0]();
  await settle();
  expect(native.calls).toEqual(["open", "open"]);
  native.answer[1]();
  await settle();
  expect(native.calls).toEqual(["open", "open", "close"]);
  native.answer[2]();
  await act(async () => root.unmount());
});
