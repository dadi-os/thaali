import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** `page_keys.js` as the engine injects it, run against a stand-in page: its listeners, its focused element and what it sends to the app. */
function page(focused: { tagName: string; isContentEditable?: boolean } | null) {
  const listeners = new Map<string, ((event: unknown) => void)[]>();
  const sent: string[] = [];
  const window = { addEventListener: (type: string, listener: (event: unknown) => void) => listeners.set(type, [...(listeners.get(type) ?? []), listener]) } as Record<string, unknown>;
  window.top = window;
  const execCommand = vi.fn();
  const document = { addEventListener: () => undefined, activeElement: focused, designMode: "off", execCommand };
  const script = readFileSync("src-tauri/src/page_keys.js", "utf8").replace("__CHORDS__", "[]").replace("__NONCE__", '"n"').replace("__UNDO__", '"dadi-undo-s"').split("__BINDING__").join('"send"');
  new Function("window", "document", "navigator", "globalThis", script)(window, document, { platform: "MacIntel" }, { send: (payload: string) => sent.push(JSON.parse(payload).key) });
  const fire = (type: string, event: unknown) => {
    (listeners.get(type) ?? []).forEach((listener) => listener(event));
    vi.runAllTimers();
  };
  return {
    sent,
    execCommand,
    type: (trusted = true) => fire("input", { isTrusted: trusted, composedPath: () => [focused] }),
    press: (handled = false) => fire("keydown", { isTrusted: true, key: "z", metaKey: true, ctrlKey: false, shiftKey: false, altKey: false, getModifierState: () => false, repeat: false, defaultPrevented: handled, preventDefault: () => undefined }),
    menu: (name = "dadi-undo-s") => fire(name, {}),
  };
}

const FIELDS = [{ tagName: "INPUT" }, { tagName: "TEXTAREA" }, { tagName: "DIV", isContentEditable: true }];
const FRAMES_AND_WIDGETS = [{ tagName: "IFRAME" }, { tagName: "MY-EDITOR" }];

describe("Cmd+Z in a page", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("reaches the app when the page has no use for it", () => {
    const body = page({ tagName: "BODY" });
    body.press();
    expect(body.sent).toEqual(["mod+z"]);
  });

  it("reaches the app from a field that only has focus, or that a script wrote into", () => {
    for (const focused of FIELDS) {
      const untouched = page(focused);
      untouched.type(false);
      untouched.press();
      expect(untouched.sent).toEqual(["mod+z"]);
    }
  });

  it("stays in the page once a field is typed in, in a frame or widget, or when the page took it", () => {
    for (const focused of [...FIELDS, ...FRAMES_AND_WIDGETS]) {
      const typed = page(focused);
      typed.type();
      typed.press();
      expect(typed.sent).toEqual([]);
    }
    const app = page({ tagName: "CANVAS" });
    app.press(true);
    expect(app.sent).toEqual([]);
  });

  it("undoes the text when the app's menu asks while something is typed in", () => {
    const typed = page({ tagName: "TEXTAREA" });
    typed.type();
    typed.menu();
    expect(typed.execCommand).toHaveBeenCalledWith("undo");
    expect(typed.sent).toEqual([]);
  });

  it("hands the menu's undo back when nothing is typed in", () => {
    const body = page({ tagName: "INPUT" });
    body.menu();
    expect(body.sent).toEqual(["mod+z"]);
    expect(body.execCommand).not.toHaveBeenCalled();
  });

  it("ignores an event without the secret name", () => {
    const body = page({ tagName: "BODY" });
    body.menu("dadi-undo-guess");
    expect(body.sent).toEqual([]);
    expect(body.execCommand).not.toHaveBeenCalled();
  });
});
