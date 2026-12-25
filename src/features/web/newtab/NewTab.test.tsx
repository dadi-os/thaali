// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MotionGlobalConfig } from "motion/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getOpenTab, setOpenTab } from "../../../contexts/webTab";
import { fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";
import type { NasWebTab, NasWebTree } from "../../../types/nas";

const web = vi.hoisted(() => ({ createTab: vi.fn(), deleteTab: vi.fn() }));
const openFile = vi.hoisted(() => vi.fn());
const newTerminal = vi.hoisted(() => vi.fn());
vi.mock("../data/useWebActions", () => ({ useWebActions: () => web, failureWords: (error: unknown) => String(error) }));
vi.mock("../file/useOpenFile", () => ({ useOpenFile: () => openFile }));
vi.mock("../terminal/useNewTerminal", () => ({ useNewTerminal: () => newTerminal }));
const nas = vi.hoisted(() => ({ makeFolder: vi.fn(), writeFile: vi.fn() }));
const openAgent = vi.hoisted(() => vi.fn());
vi.mock("../../../shared/desktop/browser", () => ({ focusApp: () => Promise.resolve() }));
vi.mock("../../../shared/api", async (original) => ({ ...(await original<typeof import("../../../shared/api")>()), isMeshOnline: () => true, nas }));
vi.mock("../../../shared/hooks/useConnection", () => ({ useConnection: () => ({ state: {} }) }));
vi.mock("../../../contexts/chat", () => ({ openAgent }));
vi.mock("@tanstack/react-query", async (original) => ({ ...(await original<typeof import("@tanstack/react-query")>()), useQuery: () => ({ data: [{ id: "ag1", name: "application-manager", active: true, description: "" }] }) }));
vi.mock("../../../shared/components/Files", () => ({ useBoxEntries: () => ({ entries: [{ path: "/var/home/ankur/projects/Card.tsx", is_dir: false }, { path: "/var/home/ankur/projects", is_dir: true }], truncated: false, status: "ready", error: null }) }));

import { NewTab } from ".";

MotionGlobalConfig.skipAnimations = true;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const blank = { ...fixtureTab("blank", "w", 0, false, "", "about:blank"), where: "local" as const, state: "frozen" as const };
const pinned: NasWebTab = fixtureTab("p", "w", 1, true, "GitHub", "https://github.com/");
const tree: NasWebTree = { rev: 1, workspaces: [fixtureWorkspace("w", "W", 0)], folders: [], tabs: [blank, pinned] };

let host: HTMLElement;
let root: Root;
const onAddress = vi.fn();

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => (run(), 0));
  setOpenTab(blank.id);
  web.createTab.mockReset().mockResolvedValue({ id: "made" });
  web.deleteTab.mockReset().mockResolvedValue(undefined);
  openFile.mockReset().mockImplementation(async () => setOpenTab("file-tab"));
  nas.makeFolder.mockReset().mockResolvedValue({});
  nas.writeFile.mockReset().mockResolvedValue({});
  openAgent.mockReset();
  newTerminal.mockReset().mockImplementation(async () => setOpenTab("term-tab"));
  onAddress.mockReset();
  act(() => root.render(<NewTab tree={tree} tab={blank} onAddress={onAddress} />));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const field = () => host.querySelector("input")!;
const type = (text: string) =>
  act(() => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(), text);
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });
const press = async (key: string, extra: KeyboardEventInit = {}) => {
  await act(async () => void field().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...extra })));
};
const rows = () => [...host.querySelectorAll("[role=option]")].map((row) => row.textContent);

describe("the new tab page", () => {
  it("offers the pinned tabs and what it can make before anything is typed, with the first row ready and what Enter does said", () => {
    expect(rows()).toEqual(["GitHubgithub.com", "New terminalA shell in your home", "New file:e ~/folder/name.md", "New folder:mkdir ~/folder/name"]);
    expect(host.querySelector("[role=option][aria-selected=true]")?.textContent).toContain("GitHub");
    expect(host.textContent).toContain("↵ Switch to GitHub");
  });

  it("has no kind words in a row: the mark is a glyph", () => {
    type("card");
    expect(rows().join(" ")).not.toMatch(/\b(file|folder|web|terminal)$/);
    expect(host.querySelector("[role=option] svg, [role=option] .web-mark")).not.toBeNull();
  });

  it("loads a typed address in the blank tab itself", async () => {
    type("example.com");
    await press("Enter");
    expect(onAddress).toHaveBeenCalledWith("https://example.com");
    expect(web.deleteTab).not.toHaveBeenCalled();
  });

  it("opens a file in place of the blank tab: the file tab opens, then the blank tab goes", async () => {
    type("card");
    expect(rows()[0]).toContain("Card.tsx");
    expect(host.textContent).toContain("↵ Open Card.tsx");
    await press("Enter");
    expect(openFile).toHaveBeenCalledWith("/var/home/ankur/projects/Card.tsx", false);
    expect(web.deleteTab).toHaveBeenCalledWith(blank);
    expect(getOpenTab()).toBe("file-tab");
  });

  it("opens a folder, a terminal and an open tab the same way", async () => {
    type("projects");
    expect(rows()[0]).toContain("projects/");
    await press("Enter");
    expect(openFile).toHaveBeenLastCalledWith("/var/home/ankur/projects", true);
    type(":term");
    await press("Enter");
    expect(newTerminal).toHaveBeenCalled();
    setOpenTab(blank.id);
    type("github");
    await press("Enter");
    expect(getOpenTab()).toBe("p");
    expect(web.deleteTab).toHaveBeenCalledTimes(3);
  });

  it("makes a file or folder at a typed path, then opens it", async () => {
    type("~/projects/notes.md");
    expect(host.textContent).toContain("↵ Create ~/projects/notes.md and open it");
    await press("Enter");
    expect(nas.writeFile).toHaveBeenCalledWith("/var/home/ankur/projects/notes.md", "");
    expect(openFile).toHaveBeenLastCalledWith("/var/home/ankur/projects/notes.md", false);
    type(":mkdir ~/projects/fresh");
    await press("Enter");
    expect(nas.makeFolder).toHaveBeenCalledWith("/var/home/ankur/projects/fresh");
    expect(openFile).toHaveBeenLastCalledWith("/var/home/ankur/projects/fresh", true);
  });

  it("completes a command that needs a path instead of running it", async () => {
    type(":e");
    await press("Enter");
    expect(field().value).toBe(":e ");
    expect(openFile).not.toHaveBeenCalled();
  });

  it("jumps to an agent with @ and leaves the blank tab", async () => {
    type("@app");
    await press("Enter");
    expect(openAgent).toHaveBeenCalledWith("ag1");
    expect(web.deleteTab).not.toHaveBeenCalled();
  });

  it("keeps the blank tab with Cmd-Enter, opening beside it", async () => {
    type("card");
    await press("Enter", { metaKey: true });
    expect(openFile).toHaveBeenCalled();
    expect(web.deleteTab).not.toHaveBeenCalled();
    type("example.com");
    await press("Enter", { metaKey: true });
    expect(web.createTab).toHaveBeenCalledWith("w", "https://example.com", "blank");
    expect(onAddress).not.toHaveBeenCalled();
  });

  it("keeps the blank tab when the file would not open", async () => {
    openFile.mockImplementation(async () => undefined);
    type("card");
    await press("Enter");
    expect(web.deleteTab).not.toHaveBeenCalled();
  });

  it("moves with Tab and Shift-Tab, clears on Escape, then leaves the field", async () => {
    type("card");
    await press("Tab");
    expect(host.querySelector("[role=option][aria-selected=true]")?.textContent).toContain("card");
    await press("Tab", { shiftKey: true });
    expect(host.querySelector("[role=option][aria-selected=true]")?.textContent).toContain("Card.tsx");
    await press("Escape");
    expect(field().value).toBe("");
    field().focus();
    await press("Escape");
    expect(document.activeElement).not.toBe(field());
  });

  it("keeps drawing as the list changes where scrollIntoView returns a promise, as Chromium 156 (CEF) does", () => {
    vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => Promise.resolve() as unknown as void);
    type("c");
    type("ca");
    type("card");
    expect(rows()[0]).toContain("Card.tsx");
  });
});
