// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MotionGlobalConfig } from "motion/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Camera, photoName } from "./Camera";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
MotionGlobalConfig.skipAnimations = true;

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

/** A stream whose one track records being stopped. */
function fakeStream() {
  const stop = vi.fn();
  class Fake extends MediaStream {
    getTracks(): MediaStreamTrack[] {
      return [{ stop } as unknown as MediaStreamTrack];
    }
  }
  return { stream: new Fake(), stop };
}

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

describe("Camera", () => {
  it("stops the camera when it closes", async () => {
    const { stream, stop } = fakeStream();
    const render = (open: boolean) => act(() => root.render(<Camera from={open ? new DOMRect(40, 600, 32, 32) : null} onUse={vi.fn()} onClose={vi.fn()} openStream={() => Promise.resolve(stream)} />));
    render(true);
    await settle();
    expect(stop).not.toHaveBeenCalled();
    render(false);
    await settle();
    expect(stop).toHaveBeenCalled();
  });

  it("says a refused camera in plain words, offers Try again, and never hands back a photo", async () => {
    const onUse = vi.fn();
    act(() => root.render(<Camera from={new DOMRect(40, 600, 32, 32)} onUse={onUse} onClose={vi.fn()} openStream={() => Promise.reject(new DOMException("denied", "NotAllowedError"))} />));
    await settle();
    expect(document.body.textContent).toContain("Camera permission denied");
    expect([...document.querySelectorAll("button")].some((b) => b.textContent === "Try again")).toBe(true);
    expect(onUse).not.toHaveBeenCalled();
  });

  it("names a photo by when it was taken", () => {
    expect(photoName(new Date(2026, 10, 30, 21, 4, 9))).toBe("Photo 2026-11-30 21.04.09.jpg");
  });
});
