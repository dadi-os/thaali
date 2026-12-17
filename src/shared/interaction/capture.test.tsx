// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { createRoot, type Root } from "react-dom/client";
import { act, createRef } from "react";
import { routeKey, useKeyCapture, type KeyFields } from "./capture";

const key = (key: string, extra: Partial<KeyFields> = {}): KeyFields => ({ key, code: `Key${key.toUpperCase()}`, keyCode: key.toUpperCase().charCodeAt(0), metaKey: false, ctrlKey: false, altKey: false, shiftKey: false, isComposing: false, repeat: false, ...extra });
const mac = { mac: true, driving: true };

describe("key routing", () => {
  it("leaves every key to the app while only watching", () => {
    expect(routeKey(key("a"), { mac: true, driving: false })).toEqual({ kind: "app", reason: "watching" });
  });

  it("sends a plain letter to the page with its text", () => {
    expect(routeKey(key("a"), mac)).toMatchObject({ kind: "page", key: { key: "a", text: "a", modifiers: 0 } });
  });

  it("keeps reserved chords and the OS's chords", () => {
    expect(routeKey(key("l", { metaKey: true }), mac)).toEqual({ kind: "app", reason: "reserved" });
    expect(routeKey(key("3", { metaKey: true }), mac)).toEqual({ kind: "app", reason: "reserved" });
    expect(routeKey(key("q", { metaKey: true }), mac)).toEqual({ kind: "app", reason: "os" });
    expect(routeKey(key("l", { ctrlKey: true }), { mac: false, driving: true })).toEqual({ kind: "app", reason: "reserved" });
  });

  it("sends other command chords to the page, with modifiers", () => {
    expect(routeKey(key("a", { metaKey: true }), mac)).toMatchObject({ kind: "page", key: { modifiers: 4 } });
  });

  it("keeps Escape, but sends Shift Escape to the page", () => {
    expect(routeKey(key("Escape"), mac)).toEqual({ kind: "app", reason: "escape" });
    expect(routeKey(key("Escape", { shiftKey: true }), mac).kind).toBe("page");
  });

  it("leaves composition to its text", () => {
    expect(routeKey(key("a", { isComposing: true }), mac)).toEqual({ kind: "app", reason: "composing" });
    expect(routeKey(key("a", { keyCode: 229 }), mac)).toEqual({ kind: "app", reason: "composing" });
  });

  it("routes paste on its own", () => {
    expect(routeKey(key("v", { metaKey: true }), mac)).toEqual({ kind: "paste" });
  });
});

let root: Root | null = null;
afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

function mount(driving: boolean) {
  const field = createRef<HTMLTextAreaElement>();
  const onKey = vi.fn();
  const onText = vi.fn();
  const onComposition = vi.fn();
  function Capture() {
    useKeyCapture(field, { driving, onKey, onText, onComposition });
    return <textarea ref={field} />;
  }
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  act(() => root!.render(<Capture />));
  const outside = vi.fn();
  window.addEventListener("keydown", outside);
  return { textarea: field.current!, onKey, onText, onComposition, outside, stop: () => window.removeEventListener("keydown", outside) };
}

describe("key capture", () => {
  it("sends a key to the page and stops it there, so Planner's letters never see it", () => {
    const { textarea, onKey, outside, stop } = mount(true);
    textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "n", code: "KeyN", bubbles: true, cancelable: true }));
    expect(onKey).toHaveBeenCalledWith(expect.objectContaining({ t: "key_down", key: "n" }));
    expect(outside).not.toHaveBeenCalled();
    stop();
  });

  it("lets a reserved chord reach the app", () => {
    const { textarea, onKey, outside, stop } = mount(true);
    textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "l", code: "KeyL", ctrlKey: true, metaKey: true, bubbles: true, cancelable: true }));
    expect(onKey).not.toHaveBeenCalled();
    expect(outside).toHaveBeenCalled();
    stop();
  });

  it("sends nothing while only watching", () => {
    const { textarea, onKey, stop } = mount(false);
    textarea.dispatchEvent(new KeyboardEvent("keydown", { key: "a", bubbles: true, cancelable: true }));
    expect(onKey).not.toHaveBeenCalled();
    stop();
  });

  it("sends a committed composition as text", () => {
    const { textarea, onText, stop } = mount(true);
    const event = new Event("compositionend", { bubbles: true });
    Object.defineProperty(event, "data", { value: "日本" });
    textarea.dispatchEvent(event);
    expect(onText).toHaveBeenCalledWith("日本");
    stop();
  });

  it("reports the uncommitted text of a composition, then clears it before the commit", () => {
    const { textarea, onText, onComposition, stop } = mount(true);
    textarea.value = "にほ";
    textarea.setSelectionRange(2, 2);
    textarea.dispatchEvent(new Event("compositionupdate", { bubbles: true }));
    expect(onComposition).toHaveBeenLastCalledWith({ text: "にほ", selection_start: 2, selection_end: 2 });
    const end = new Event("compositionend", { bubbles: true });
    Object.defineProperty(end, "data", { value: "日本" });
    textarea.dispatchEvent(end);
    expect(onComposition).toHaveBeenLastCalledWith({ text: "", selection_start: 0, selection_end: 0 });
    expect(onText).toHaveBeenCalledWith("日本");
    stop();
  });

  it("sends a paste as text", () => {
    const { textarea, onText, stop } = mount(true);
    const event = new Event("paste", { bubbles: true, cancelable: true }) as Event & { clipboardData: { getData: () => string } };
    event.clipboardData = { getData: () => "pasted words" };
    textarea.dispatchEvent(event);
    expect(onText).toHaveBeenCalledWith("pasted words");
    stop();
  });
});
