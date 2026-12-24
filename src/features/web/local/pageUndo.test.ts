import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** `page_keys.js` as the engine injects it, run against a stand-in page: its listeners, its focused element and what it sends to the app. */
function page(focused: { tagName: string; isContentEditable?: boolean } | null) {
  const listeners: ((event: unknown) => void)[] = [];
  const sent: string[] = [];
  const window = { addEventListener: (_: string, listener: (event: unknown) => void) => listeners.push(listener) } as Record<string, unknown>;
  window.top = window;
  const document = { addEventListener: () => undefined, activeElement: focused, designMode: "off" };
  const script = readFileSync("src-tauri/src/page_keys.js", "utf8").replace("__CHORDS__", "[]").replace("__NONCE__", '"n"').split("__BINDING__").join('"send"');
  new Function("window", "document", "navigator", "globalThis", script)(window, document, { platform: "MacIntel" }, { send: (payload: string) => sent.push(JSON.parse(payload).key) });
  return {
    sent,
    press: (handled = false) => {
      const event = { isTrusted: true, key: "z", metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, repeat: false, defaultPrevented: handled, preventDefault: () => undefined };
      listeners.forEach((listener) => listener(event));
      vi.runAllTimers();
    },
  };
}

describe("Cmd+Z in a page", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("reaches the app when the page has no use for it", () => {
    const body = page({ tagName: "BODY" });
    body.press();
    expect(body.sent).toEqual(["mod+z"]);
  });

  it("stays in the page while something is typed in, or when the page took it", () => {
    for (const focused of [{ tagName: "INPUT" }, { tagName: "TEXTAREA" }, { tagName: "DIV", isContentEditable: true }, { tagName: "IFRAME" }, { tagName: "MY-EDITOR" }]) {
      const typed = page(focused);
      typed.press();
      expect(typed.sent).toEqual([]);
    }
    const app = page({ tagName: "CANVAS" });
    app.press(true);
    expect(app.sent).toEqual([]);
  });
});
