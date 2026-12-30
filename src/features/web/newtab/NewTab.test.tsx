// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MotionGlobalConfig } from "motion/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getOpenTab, setOpenTab } from "../../../contexts/webTab";
import { fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";
import type { FoundFiles } from "../../../shared/components/Files";
import type { NasFindRequest, NasWebTab, NasWebTree } from "../../../types/nas";

const web = vi.hoisted(() => ({ createTab: vi.fn(), createFileTab: vi.fn(), createTerminal: vi.fn(), become: vi.fn(), deleteTab: vi.fn() }));
vi.mock("../data/useWebActions", () => ({ useWebActions: () => web, failureWords: (error: unknown) => String(error) }));
const nas = vi.hoisted(() => ({ makeFolder: vi.fn(), writeFile: vi.fn(), statFile: vi.fn() }));
const openAgent = vi.hoisted(() => vi.fn());
vi.mock("../../../shared/desktop/browser", () => ({ focusApp: () => Promise.resolve() }));
vi.mock("../../../shared/api", async (original) => ({ ...(await original<typeof import("../../../shared/api")>()), isMeshOnline: () => true, nas }));
vi.mock("../../../shared/hooks/useConnection", () => ({ useConnection: () => ({ state: {} }) }));
vi.mock("../../../contexts/chat", () => ({ openAgent }));
vi.mock("@tanstack/react-query", async (original) => ({ ...(await original<typeof import("@tanstack/react-query")>()), useQuery: () => ({ data: [{ id: "ag1", name: "application-manager", active: true, description: "" }] }) }));
const box = vi.hoisted(() => ({ asked: null as unknown, answer: {} as object }));
vi.mock("../../../shared/components/Files", () => ({ useFoundFiles: (request: unknown) => ((box.asked = request), box.answer) }));

import { ApiError } from "../../../shared/api/errors";
import { runMenuAction } from "../../../shared/desktop/menu";
import { NewTab } from ".";

MotionGlobalConfig.skipAnimations = true;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HOME = "/var/home/ankur";
const fresh = fixtureTab("fresh", "w", 0, false, "", "", { kind: "new", state: "frozen" });
const pinned: NasWebTab = fixtureTab("p", "w", 1, true, "GitHub", "https://github.com/");
const notes: NasWebTab = fixtureTab("n", "w", 2, false, "notes.md", "", { kind: "file", path: `file://${HOME}/notes.md` });
const tree: NasWebTree = { rev: 1, workspaces: [fixtureWorkspace("w", "W", 0)], folders: [], tabs: [fresh, pinned, notes] };
const found = (over: Partial<FoundFiles> = {}): FoundFiles => ({ entries: [], status: "ready", settled: true, looking: false, indexing: false, error: null, loadMore: vi.fn(), ...over });
const CARD = { path: `${HOME}/projects/Card.tsx`, is_dir: false };
const PROJECTS = { path: `${HOME}/projects`, is_dir: true };

let host: HTMLElement;
let root: Root;
const draw = () => act(() => root.render(<NewTab tree={tree} tab={fresh} />));
/** The box answers with `answer` from now on. */
const answer = (over: Partial<FoundFiles>) => {
  box.answer = found(over);
  draw();
};

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => (run(), 0));
  setOpenTab(fresh.id);
  Object.values(web).forEach((mock) => mock.mockReset().mockResolvedValue({ id: "made" }));
  Object.values(nas).forEach((mock) => mock.mockReset().mockResolvedValue({}));
  nas.statFile.mockRejectedValue(new ApiError("HTTP 404", "http://nas.dadi", "r", 404));
  openAgent.mockReset();
  answer({});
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
const status = () => host.querySelector("[role=status]")?.textContent ?? null;

describe("the new tab", () => {
  it("offers the open tabs and what it can make before anything is typed, with what Enter does said", () => {
    expect(rows()).toEqual(["GitHubgithub.com", "notes.md~", "New page:web", "New file:file", "New folder:folder", "New terminal:term"]);
    expect(host.textContent).toContain("↵ Switch to GitHub");
    expect(box.asked).toBeNull();
  });

  it("becomes a page, a file, a folder or a terminal in one operation, with no other tab made or deleted", async () => {
    type("example.com");
    await press("Enter");
    expect(web.become).toHaveBeenLastCalledWith(fresh, { kind: "web", url: "https://example.com" });
    answer({ entries: [PROJECTS, CARD] });
    type("projects");
    expect(box.asked).toEqual({ query: "projects" } satisfies NasFindRequest);
    await press("Enter");
    expect(web.become).toHaveBeenLastCalledWith(fresh, { kind: "file", target: { path: PROJECTS.path, folder: true } });
    type(":term proj");
    await press("Enter");
    expect(web.become).toHaveBeenLastCalledWith(fresh, { kind: "terminal", cwd: PROJECTS.path });
    type(":term");
    await press("Enter");
    expect(web.become).toHaveBeenLastCalledWith(fresh, { kind: "terminal", cwd: undefined });
    expect(web.deleteTab).not.toHaveBeenCalled();
    expect(web.createTab).not.toHaveBeenCalled();
  });

  it("switches to what is already open and takes itself away", async () => {
    type("github");
    await press("Enter");
    expect(getOpenTab()).toBe("p");
    expect(web.deleteTab).toHaveBeenCalledWith(fresh);
    expect(web.become).not.toHaveBeenCalled();
  });

  it("stays with Cmd-Enter, opening beside itself", async () => {
    answer({ entries: [CARD] });
    type("card");
    await press("Enter", { metaKey: true });
    expect(web.createFileTab).toHaveBeenCalledWith("w", { path: CARD.path, folder: false }, { after: "fresh" });
    expect(getOpenTab()).toBe("made");
    answer({});
    type("example.com");
    await press("Enter", { metaKey: true });
    expect(web.createTab).toHaveBeenCalledWith("w", "https://example.com", "fresh");
    type(":term");
    await press("Enter", { metaKey: true });
    expect(web.createTerminal).toHaveBeenCalledWith("w", { after: "fresh" }, undefined);
    expect(web.become).not.toHaveBeenCalled();
    expect(web.deleteTab).not.toHaveBeenCalled();
  });

  it("makes a file or folder at a typed path, then becomes it", async () => {
    type("~/projects/notes.md");
    expect(host.textContent).toContain("↵ Create ~/projects/notes.md and open it");
    await press("Enter");
    expect(nas.writeFile).toHaveBeenCalledWith(`${HOME}/projects/notes.md`, "");
    expect(web.become).toHaveBeenLastCalledWith(fresh, { kind: "file", target: { path: `${HOME}/projects/notes.md`, folder: false } });
    type(":mkdir ~/projects/fresh");
    await press("Enter");
    expect(nas.makeFolder).toHaveBeenCalledWith(`${HOME}/projects/fresh`);
  });

  it("opens what is at the path already, never writing over a file the search leaves out", async () => {
    nas.statFile.mockResolvedValue({ kind: "file" });
    type("~/.zshrc");
    await press("Enter");
    expect(nas.writeFile).not.toHaveBeenCalled();
    expect(web.become).toHaveBeenCalledWith(fresh, { kind: "file", target: { path: `${HOME}/.zshrc`, folder: false } });
  });

  it("completes a kind that needs words instead of running it, and jumps to an agent with @", async () => {
    type(":");
    await press("Enter");
    expect(field().value).toBe(":web ");
    type("@app");
    await press("Enter");
    expect(openAgent).toHaveBeenCalledWith("ag1");
  });
});

describe("while the box looks", () => {
  it("says it is looking, never that nothing matches, and then does", () => {
    answer({ status: "loading", settled: false, looking: true });
    type(":file zzqx");
    expect([rows(), status()]).toEqual([[], "Looking…"]);
    answer({});
    type(":zz");
    expect(status()).toBe("Nothing matches.");
  });

  it("holds Enter for the answer to what is typed, and drops it when more is typed", async () => {
    answer({ entries: [CARD], settled: false, looking: true });
    type("projects");
    await press("Enter");
    expect(web.become).not.toHaveBeenCalled();
    await act(async () => answer({ entries: [PROJECTS] }));
    expect(web.become).toHaveBeenCalledWith(fresh, { kind: "file", target: { path: PROJECTS.path, folder: true } });
    web.become.mockClear();
    answer({ entries: [PROJECTS], settled: false, looking: true });
    await press("Enter");
    type("projects x");
    await act(async () => answer({ entries: [CARD] }));
    expect(web.become).not.toHaveBeenCalled();
  });

  it("says it is looking the moment an Enter is held, with the rows before still on screen", async () => {
    answer({ entries: [PROJECTS], settled: false, looking: true });
    type("projects");
    expect(status()).toBeNull();
    await press("Enter");
    expect(web.become).not.toHaveBeenCalled();
    expect([rows().length > 0, status()]).toEqual([true, "Looking…"]);
    type("projects x");
    expect(status()).toBeNull();
  });

  it("acts at once on an address, a search or an open tab, which the box has no say in", async () => {
    answer({ status: "loading", settled: false, looking: true });
    type("example.com");
    await press("Enter");
    expect(web.become).toHaveBeenLastCalledWith(fresh, { kind: "web", url: "https://example.com" });
    type("how tall is a giraffe");
    expect(host.textContent).toContain("↵ Search");
    await press("Enter");
    expect(web.become).toHaveBeenLastCalledWith(fresh, { kind: "web", url: expect.stringContaining("how%20tall%20is%20a%20giraffe") });
    answer({ entries: [CARD], settled: false, looking: true });
    type("github");
    expect(host.textContent).toContain("↵ Switch to GitHub");
    await press("Enter");
    expect(getOpenTab()).toBe("p");
  });

  it("takes the key press for a file to make at once, says so, and makes it once however often Enter is pressed", async () => {
    let stat: (error: unknown) => void = () => undefined;
    nas.statFile.mockReturnValue(new Promise((_resolve, reject) => (stat = reject)));
    type("~/projects/notes.md");
    await press("Enter");
    await press("Enter");
    expect(host.textContent).toContain("Creating ~/projects/notes.md…");
    expect(nas.statFile).toHaveBeenCalledTimes(1);
    await act(async () => stat(new ApiError("HTTP 404", "http://nas.dadi", "r", 404)));
    expect(nas.writeFile).toHaveBeenCalledTimes(1);
    expect(web.become).toHaveBeenCalledTimes(1);
    expect(host.textContent).not.toContain("Creating");
  });

  it("says when the box is out of reach or refused, and still offers the rest", () => {
    answer({ status: "offline" });
    type("github");
    expect(rows()[0]).toContain("GitHub");
    expect(status()).toBe("Files appear when dadi is reachable.");
    answer({ status: "failed", error: new Error("boom") });
    expect(status()).toContain("Your files didn’t load.");
  });
});

describe("the keyboard", () => {
  it("moves with Tab and Shift-Tab, clears on Escape, then leaves the field", async () => {
    await press("Tab");
    expect(host.querySelector("[aria-selected=true]")?.textContent).toContain("notes.md");
    await press("Tab", { shiftKey: true });
    expect(host.querySelector("[aria-selected=true]")?.textContent).toContain("GitHub");
    type("card");
    await press("Escape");
    expect(field().value).toBe("");
    field().focus();
    await press("Escape");
    expect(document.activeElement).not.toBe(field());
  });

  it("closes by going away, and takes the focus back for Open Location", async () => {
    field().blur();
    act(() => void runMenuAction("tab.openLocation"));
    expect(document.activeElement).toBe(field());
    await act(async () => void runMenuAction("tab.close"));
    expect(web.deleteTab).toHaveBeenCalledWith(fresh);
    expect(getOpenTab()).toBe("n");
  });

  it("keeps drawing as the list changes where scrollIntoView returns a promise, as Chromium 156 (CEF) does", async () => {
    vi.spyOn(Element.prototype, "scrollIntoView").mockImplementation(() => Promise.resolve() as unknown as void);
    await press("ArrowDown");
    type("c");
    type("git");
    expect(rows()[0]).toContain("GitHub");
  });
});
