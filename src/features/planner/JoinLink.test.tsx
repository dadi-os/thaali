// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MotionGlobalConfig } from "motion/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const copyText = vi.hoisted(() => vi.fn(async (_text: string) => undefined));
const openExternal = vi.hoisted(() => vi.fn(async (_url: string) => undefined));
vi.mock("../../shared/desktop/clipboard", () => ({ copyText, readText: async () => "" }));
vi.mock("../../shared/desktop/open", () => ({ openExternal }));

import { CallLink } from "./JoinLink";
import { TooltipHost } from "../../shared/overlay/Tooltip";
import { installTooltips, TOOLTIP_DELAY_MS } from "../../shared/interaction/tooltip";
import { installContextMenu, type ContextRequest } from "../../shared/interaction/contextMenu";
import type { Action } from "../../shared/interaction/actions";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
MotionGlobalConfig.skipAnimations = true;

const zoom = { url: "https://msu.zoom.us/j/98765432100?pwd=abc", service: "Zoom", host: "msu.zoom.us", source: "join_url" } as const;

let host: HTMLElement;
let root: Root;
let stops: Array<() => void>;
let menu: ContextRequest | null;

beforeEach(() => {
  vi.useFakeTimers();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  menu = null;
  stops = [installTooltips(), installContextMenu((request) => (menu = request))];
  copyText.mockClear();
  openExternal.mockClear();
});
afterEach(() => {
  act(() => root.unmount());
  for (const stop of stops) stop();
  host.remove();
  vi.useRealTimers();
});

const link = () => host.querySelector<HTMLAnchorElement>("a")!;

describe("CallLink", () => {
  it("reads as the platform's name, a focusable link to the call", () => {
    act(() => root.render(<CallLink link={zoom} />));
    expect(link().textContent).toBe("Zoom");
    expect(link().getAttribute("href")).toBe(zoom.url);
  });

  it("shows the full address on hover and opens it, pwd and all, in one click", async () => {
    act(() =>
      root.render(
        <>
          <CallLink link={zoom} />
          <TooltipHost />
        </>,
      ),
    );
    act(() => {
      link().dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" }));
    });
    await act(async () => {
      vi.advanceTimersByTime(TOOLTIP_DELAY_MS);
    });
    expect(document.querySelector('[role="tooltip"]')?.textContent).toBe(zoom.url);
    const click = new MouseEvent("click", { bubbles: true, cancelable: true });
    act(() => {
      link().dispatchEvent(click);
    });
    expect(click.defaultPrevented).toBe(true);
    expect(openExternal).toHaveBeenCalledWith(zoom.url);
  });

  it("offers only Copy link on right-click (a click opens the call), copying the address unchanged", async () => {
    act(() => root.render(<CallLink link={zoom} />));
    act(() => {
      link().dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 4, clientY: 4 }));
    });
    const actions = (menu?.actions ?? []).filter((entry): entry is Action => entry !== "separator");
    expect(actions.map((action) => action.label)).toEqual(["Copy link"]);
    await act(async () => {
      await actions[0].run();
    });
    expect(copyText).toHaveBeenCalledWith(zoom.url);
  });
});
