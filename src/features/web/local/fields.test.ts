// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { Window } from "happy-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SRC = join(__dirname, "../../../../src-tauri/src");
const SCRIPT = readFileSync(join(SRC, "fields.js"), "utf8").replace("__LOGIN_FORM__", () => readFileSync(join(SRC, "login_form.js"), "utf8")).replace(/__BINDING__/g, JSON.stringify("__dadiTest"));

type Sent = { t: string; kind?: string; x?: number; y?: number; w?: number; h?: number; key?: string };
let sent: Sent[];
/** Each test runs the script in a window of its own, as each page does. */
let win: Window;
let document: Window["document"];

beforeEach(() => {
  sent = [];
  vi.useFakeTimers();
  win = new Window();
  document = win.document;
  (win as unknown as Record<string, unknown>).__dadiTest = (payload: string) => sent.push(JSON.parse(payload) as Sent);
  // happy-dom lays nothing out: give every element a box so the field counts as visible.
  (win.Element.prototype as unknown as { getBoundingClientRect: () => unknown }).getBoundingClientRect = () => ({ x: 10, y: 20, width: 200, height: 30, top: 20, left: 10, right: 210, bottom: 50 });
  win.eval(SCRIPT);
});
afterEach(() => {
  vi.useRealTimers();
  void win.happyDOM.close();
});

const focusIn = (target: unknown) => {
  const el = target as { focus(): void; dispatchEvent(event: unknown): boolean };
  el.focus();
  el.dispatchEvent(new win.FocusEvent("focusin", { bubbles: true, composed: true }));
  vi.advanceTimersByTime(200);
};

describe("sign-in field detection", () => {
  it("finds the username of an Okta-like first step, which has no password yet", () => {
    document.body.innerHTML = `<form><label>Username</label><input name="identifier" autocomplete="username" type="text"><button>Next</button></form>`;
    focusIn(document.querySelector("input")!);
    expect(sent).toEqual([{ t: "field", kind: "username", x: 10, y: 20, w: 200, h: 30 }]);
  });

  it("finds the password of the second step once it replaces the first, without a new page", () => {
    document.body.innerHTML = `<form><input name="identifier" autocomplete="username"></form>`;
    focusIn(document.querySelector("input")!);
    document.body.innerHTML = `<form><input type="password" name="credentials.passcode" autofocus></form>`;
    focusIn(document.querySelector("input")!);
    expect(sent.map((s) => s.kind ?? s.t)).toEqual(["username", "password"]);
  });

  it("finds a field inside an open shadow root", () => {
    const host = document.createElement("sign-in");
    document.body.append(host);
    const shadow = host.attachShadow({ mode: "open" });
    shadow.innerHTML = `<input type="email" name="loginEmail">`;
    focusIn(shadow.querySelector("input")!);
    expect(sent[0]).toMatchObject({ t: "field", kind: "username" });
  });

  it("finds a field added after load", () => {
    document.body.innerHTML = "<p>Loading</p>";
    const input = document.createElement("input");
    input.setAttribute("autocomplete", "one-time-code");
    document.body.append(input);
    focusIn(input);
    expect(sent[0]).toMatchObject({ t: "field", kind: "otp" });
  });

  it("leaves search boxes and other text fields alone", () => {
    document.body.innerHTML = `<input name="q" placeholder="Search"><input name="city">`;
    for (const input of document.querySelectorAll("input")) {
      focusIn(input);
    }
    expect(sent).toEqual([]);
  });

  it("tells when focus leaves the field", () => {
    document.body.innerHTML = `<input type="password"><button>ok</button>`;
    focusIn(document.querySelector("input")!);
    focusIn(document.querySelector("button")!);
    (document as unknown as { dispatchEvent(e: unknown): boolean }).dispatchEvent(new win.FocusEvent("focusout", { bubbles: true }));
    vi.advanceTimersByTime(10);
    expect(sent.map((s) => s.t)).toEqual(["field", "field_blur"]);
  });

  it("keeps the arrow keys and Enter for the page until the suggestion is shown, then hands them to the app", () => {
    document.body.innerHTML = `<input type="password">`;
    const input = document.querySelector("input")!;
    focusIn(input);
    const press = (key: string) => {
      const event = new win.KeyboardEvent("keydown", { key, bubbles: true, cancelable: true });
      Object.defineProperty(event, "isTrusted", { value: true });
      input.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(press("ArrowDown")).toBe(false);
    (win as unknown as { __dadiFields: { open: number } }).__dadiFields.open = 2;
    expect(press("Enter")).toBe(false);
    expect(press("ArrowDown")).toBe(true);
    expect(press("Enter")).toBe(true);
    expect(sent.filter((s) => s.t === "chipkey").map((s) => s.key)).toEqual(["down", "enter"]);
  });
});
