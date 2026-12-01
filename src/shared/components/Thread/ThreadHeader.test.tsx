// @vitest-environment happy-dom
import { act, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MotionGlobalConfig } from "motion/react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ThreadHeader } from "./ThreadHeader";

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

/** The header with search wired as the thread wires it: the magnifier opens it, the field's close ends it. */
function Harness() {
  const [searching, setSearching] = useState(false);
  return (
    <ThreadHeader
      onBack={() => undefined}
      title="schedule-specialist"
      icon="calendar"
      onOpenDetails={() => undefined}
      onSearch={() => setSearching(!searching)}
      searching={searching}
      searchField={
        searching ? (
          <>
            <input autoFocus aria-label="Search this thread" />
            <button type="button" aria-label="Close search" onClick={() => setSearching(false)} />
          </>
        ) : null
      }
    />
  );
}

const magnifier = () => host.querySelector<HTMLButtonElement>("button[aria-label='Search this thread']");
const field = () => host.querySelector<HTMLInputElement>("input[aria-label='Search this thread']");
const capsule = () => host.querySelector<HTMLElement>(".thread-search")!;

describe("ThreadHeader search", () => {
  it("is one control: the magnifier grows into the field in place, which takes the focus, and the name steps aside", () => {
    act(() => root.render(<Harness />));
    expect(magnifier()?.getAttribute("aria-expanded")).toBe("false");
    expect(capsule().hasAttribute("data-open")).toBe(false);
    act(() => magnifier()!.click());
    expect(capsule().hasAttribute("data-open")).toBe(true);
    expect(capsule().getAttribute("role")).toBe("search");
    expect(field()).not.toBeNull();
    expect(capsule().contains(field())).toBe(true);
    expect(document.activeElement).toBe(field());
    expect(host.querySelector("button[aria-label='schedule-specialist details']")?.closest("[inert]")).not.toBeNull();
  });

  it("shrinks back into the magnifier on close and returns the focus to it", async () => {
    act(() => root.render(<Harness />));
    act(() => magnifier()!.click());
    act(() => host.querySelector<HTMLButtonElement>("button[aria-label='Close search']")!.click());
    expect(capsule().hasAttribute("data-open")).toBe(false);
    expect(document.activeElement).toBe(magnifier());
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 50));
    });
    expect(field()).toBeNull();
    expect(document.activeElement).toBe(magnifier());
    expect(host.querySelector("[inert]")).toBeNull();
  });
});
