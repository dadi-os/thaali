// @vitest-environment happy-dom
import { MotionGlobalConfig } from "motion/react";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { FillEntry, FillState } from "./fill";
import { FillList } from "./FillList";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
MotionGlobalConfig.skipAnimations = true;

const entry = (id: string, name: string, over: Partial<FillEntry> = {}): FillEntry => ({ id, name, type: "login", detail: "robin", here: true, elsewhere: null, icon: null, lastUsed: null, ...over });
const ENTRIES = [entry("a", "Example"), entry("b", "Example work"), entry("c", "Other", { here: false, elsewhere: "other.test" }), entry("card", "Everyday card", { type: "card", detail: "Visa · 08/31", here: false })];

/** A one-pixel picture, so nothing is asked of a network. */
const ICON = "data:image/gif;base64,R0lGODlhAQABAAAAACwAAAAAAQABAAA=";

let root: Root;
let host: HTMLElement;
const onFill = vi.fn();
const onUnlock = vi.fn();

const mount = async (state: FillState) => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => root.render(<FillList state={state} host="login.example.test" now={Date.parse("2026-12-31T12:00:00Z")} onFill={onFill} onUnlock={onUnlock} />));
};
const input = () => host.querySelector("input")!;
const names = () => [...host.querySelectorAll("[role=option]")].map((row) => row.textContent);
const selected = () => host.querySelector("[role=option][aria-selected=true]")?.textContent;
const press = (key: string) => act(async () => void input().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));
const type = (text: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input(), text);
    input().dispatchEvent(new Event("input", { bubbles: true }));
  });

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
});

describe("the fill list", () => {
  it("opens with the keyboard in its field, this site's logins under it and the first one ready for Enter", async () => {
    await mount({ kind: "list", entries: ENTRIES, page: ["login"] });
    expect(document.activeElement).toBe(input());
    expect(input().placeholder).toBe("Fill with…");
    expect(names()).toEqual(["Examplerobin", "Example workrobin"]);
    expect(selected()).toBe("Examplerobin");
    await press("Enter");
    expect(onFill).toHaveBeenCalledExactlyOnceWith("a");
  });

  it("moves with the arrows, around the ends, and fills the row it is on", async () => {
    await mount({ kind: "list", entries: ENTRIES, page: ["login"] });
    await press("ArrowDown");
    expect(selected()).toBe("Example workrobin");
    await press("ArrowDown");
    expect(selected()).toBe("Examplerobin");
    await press("ArrowUp");
    await press("Enter");
    expect(onFill).toHaveBeenCalledExactlyOnceWith("b");
  });

  it("searches every item type as it is typed, without asking anyone", async () => {
    await mount({ kind: "list", entries: ENTRIES, page: ["login"] });
    await type("visa");
    expect(names()).toEqual(["Everyday cardVisa · 08/31"]);
    await press("Enter");
    expect(onFill).toHaveBeenCalledExactlyOnceWith("card");
  });

  it("asks before filling a login saved for another site, and fills on the second Enter", async () => {
    await mount({ kind: "list", entries: ENTRIES, page: ["login"] });
    await type("other");
    expect(names()).toEqual(["Otherrobin · other.test"]);
    await press("Enter");
    expect(onFill).not.toHaveBeenCalled();
    expect(host.textContent).toContain("Fill on login.example.test anyway?");
    expect(host.textContent).toContain("It is saved for other.test");
    await press("Escape");
    expect(host.textContent).not.toContain("anyway?");
    await press("Enter");
    await press("Enter");
    expect(onFill).toHaveBeenCalledExactlyOnceWith("c");
  });

  it("reaches every match with the arrows, the list scrolling under them, and says nothing of a rest", async () => {
    const many = Array.from({ length: 30 }, (_, i) => entry(`l${i}`, `Login ${String(i).padStart(2, "0")}`));
    const seen: string[] = [];
    const scroll = vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(function (this: Element) {
      seen.push(this.textContent ?? "");
    });
    await mount({ kind: "list", entries: many, page: ["login"] });
    expect(names().length).toBe(30);
    expect(host.textContent).not.toMatch(/more/);
    const listbox = host.querySelector<HTMLElement>("[role=listbox]")!;
    expect([listbox.classList.contains("scroll"), listbox.style.maxHeight]).toEqual([true, "288px"]);
    for (let i = 0; i < 29; i++) {
      await press("ArrowDown");
    }
    expect(selected()).toBe("Login 29robin");
    expect(seen[seen.length - 1]).toBe("Login 29robin");
    await press("Enter");
    expect(onFill).toHaveBeenCalledExactlyOnceWith("l29");
    scroll.mockRestore();
  });

  it("draws a login's site icon once it loads, and the type's glyph until then and when it does not", async () => {
    await mount({ kind: "list", entries: [entry("a", "Example", { icon: ICON }), entry("b", "Example work")], page: ["login"] });
    const rows = () => [...host.querySelectorAll("[role=option]")];
    const image = () => rows()[0]!.querySelector("img");
    expect(image()?.getAttribute("src")).toBe(ICON);
    expect([rows()[1]!.querySelectorAll("svg").length, rows()[1]!.querySelector("img")]).toEqual([1, null]);
    await act(async () => void image()!.dispatchEvent(new Event("load")));
    expect([image()?.hasAttribute("data-ready"), rows()[0]!.querySelectorAll("svg").length]).toEqual([true, 0]);
    await act(async () => void image()!.dispatchEvent(new Event("error")));
    expect([image(), rows()[0]!.querySelectorAll("svg").length]).toEqual([null, 1]);
  });

  it("says when nothing is saved for the site, and when nothing matches", async () => {
    await mount({ kind: "list", entries: [ENTRIES[3]!], page: ["login"] });
    expect(host.textContent).toContain("Nothing saved for login.example.test. Type to search Chaavi.");
    await press("Enter");
    expect(onFill).not.toHaveBeenCalled();
    await type("zzz");
    expect(host.textContent).toContain("Nothing in Chaavi matches");
  });

  it("has no button to close it, and offers Unlock when Chaavi is locked", async () => {
    await mount({ kind: "list", entries: ENTRIES, page: ["login"] });
    expect([...host.querySelectorAll("button")].filter((button) => button.getAttribute("role") !== "option")).toEqual([]);
    act(() => root.unmount());
    await mount({ kind: "locked" });
    const unlock = host.querySelector("button")!;
    expect(unlock.textContent).toBe("Unlock");
    expect(document.activeElement).toBe(unlock);
    await act(async () => unlock.click());
    expect(onUnlock).toHaveBeenCalledOnce();
  });

  it("names each failure in place", async () => {
    await mount({ kind: "unreachable" });
    expect(host.textContent).toBe("Chaavi is not answering");
    act(() => root.unmount());
    await mount({ kind: "insecure" });
    expect(host.textContent).toBe("Chaavi fills only pages served over https");
  });
});
