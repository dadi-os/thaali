// @vitest-environment happy-dom
import { history } from "@codemirror/commands";
import { EditorState } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { recordUndo, resetUndo } from "../../contexts/undo";
import { setOpenTab } from "../../contexts/webTab";
import { markLit, resetLocal } from "../../features/web/local/store";
import { replayPageKey } from "../../features/web/local/pageKeys";
import { browserEngine, setBrowserEngine, type BrowserEngine } from "../desktop/browser";
import { runMenuAction, useMenuAction } from "../desktop/menu";
import { useUndoAction } from "./undoKeys";

const closeTab = vi.fn();

function App() {
  useUndoAction();
  useMenuAction("tab.close", closeTab);
  return null;
}

const engine = browserEngine();
const control = vi.fn(() => Promise.resolve());
const undo = vi.fn();
const execCommand = vi.fn(() => true);
/** Whether the focused field has text of its own to take back. */
let typed = true;
let root: Root;
let at = 0;

const press = () => act(async () => void runMenuAction("edit.undo", undefined, (at += 1000)));
const focused = (html: string, selector: string) => {
  document.body.innerHTML = html;
  const target = document.querySelector<HTMLElement>(selector)!;
  target.focus();
  expect(document.activeElement).toBe(target);
  // It was typed in after the action the suite records: the typing is the last thing done.
  target.dispatchEvent(new Event("input", { bubbles: true }));
};

beforeEach(async () => {
  (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT = true;
  vi.clearAllMocks();
  typed = true;
  document.execCommand = execCommand;
  document.queryCommandEnabled = () => typed;
  vi.spyOn(document, "hasFocus").mockReturnValue(true);
  setBrowserEngine({ ...engine, control } as BrowserEngine);
  resetUndo();
  resetLocal();
  setOpenTab(null);
  recordUndo({ label: "move the tab", undo });
  root = createRoot(document.createElement("div"));
  await act(async () => root.render(<App />));
});
afterEach(() => {
  act(() => root.unmount());
  setBrowserEngine(engine);
  vi.restoreAllMocks();
  document.body.innerHTML = "";
});

describe("Edit > Undo", () => {
  it("takes back the app's last action from a sidebar row, or with nothing focused", async () => {
    focused("<button>row</button>", "button");
    await press();
    recordUndo({ label: "pin the tab", undo });
    (document.activeElement as HTMLElement).blur();
    await press();
    expect(undo).toHaveBeenCalledTimes(2);
    expect(execCommand).not.toHaveBeenCalled();
  });

  it("undoes once for each press, however fast, and once for a press that both the menu and the page hear", async () => {
    focused("<input>", "input");
    const hear = (id: string, after: number, from: "menu" | "page") => void runMenuAction(id, undefined, at + after, from);
    at += 1000;
    hear("edit.undo", 0, "menu");
    hear("edit.undo", 3, "page");
    hear("edit.undo", 30, "menu");
    hear("edit.undo", 33, "page");
    hear("edit.undo", 60, "menu");
    expect(execCommand).toHaveBeenCalledTimes(3);
    hear("tab.close", 0, "menu");
    hear("tab.close", 30, "menu");
    expect(closeTab).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["an input", "<input>", "input"],
    ["a textarea", "<textarea></textarea>", "textarea"],
    ["an editable region", '<div contenteditable="true" tabindex="0"></div>', "div"],
  ])("undoes the text in %s, not the app's action", async (_what, html, selector) => {
    focused(html, selector);
    await press();
    expect(execCommand).toHaveBeenCalledWith("undo");
    expect(undo).not.toHaveBeenCalled();
  });

  it("takes back the action, not the typing, when the action came last (a result dragged out of the bar while its field has focus)", async () => {
    focused("<textarea></textarea>", "textarea");
    const dropped = vi.fn();
    recordUndo({ label: "open the file", undo: dropped });
    await press();
    expect(execCommand).not.toHaveBeenCalled();
    expect(dropped).toHaveBeenCalledTimes(1);
    // The action before it is older than the typing: the next press is the field's own.
    await press();
    expect(execCommand).toHaveBeenCalledWith("undo");
    expect(undo).not.toHaveBeenCalled();
  });

  it("leaves the key to the app when the field has nothing typed to take back (a link just dropped into a draft)", async () => {
    typed = false;
    focused("<textarea></textarea>", "textarea");
    await press();
    expect(execCommand).not.toHaveBeenCalled();
    expect(undo).toHaveBeenCalledTimes(1);
  });

  it("undoes in the code editor's own history", async () => {
    // happy-dom tells of a selection change from inside the call that made it, which CodeMirror never meets in an engine.
    const swallow = (event: Event) => event.stopImmediatePropagation();
    document.addEventListener("selectionchange", swallow);
    const view = new EditorView({ parent: document.body, state: EditorState.create({ doc: "a", extensions: [history()] }) });
    view.dispatch({ changes: { from: 1, insert: "b" }, userEvent: "input.type" });
    view.contentDOM.focus();
    view.contentDOM.dispatchEvent(new KeyboardEvent("keydown", { key: "b", bubbles: true }));
    await press();
    await vi.waitFor(() => expect(view.state.doc.toString()).toBe("a"));
    expect(execCommand).not.toHaveBeenCalled();
    expect(undo).not.toHaveBeenCalled();
    view.destroy();
    document.removeEventListener("selectionchange", swallow);
  });

  it("does nothing in a terminal", async () => {
    focused('<div class="xterm"><textarea class="xterm-helper-textarea"></textarea></div>', "textarea");
    await press();
    expect(execCommand).not.toHaveBeenCalled();
    expect(undo).not.toHaveBeenCalled();
  });

  it("asks the open tab's page when the page has the keyboard", async () => {
    vi.mocked(document.hasFocus).mockReturnValue(false);
    setOpenTab("t1");
    markLit("t1", "https://a.example/");
    await press();
    expect(control).toHaveBeenCalledWith("t1", { op: "undo" });
    expect(undo).not.toHaveBeenCalled();
  });

  it("takes back the app's action when the page hands the chord back, without asking the page again", async () => {
    vi.mocked(document.hasFocus).mockReturnValue(false);
    setOpenTab("t1");
    markLit("t1", "https://a.example/");
    await act(async () => replayPageKey("mod+z"));
    expect(undo).toHaveBeenCalledTimes(1);
    expect(control).not.toHaveBeenCalled();
  });
});
