// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getOpenTab, setOpenTab } from "../../../contexts/webTab";
import { fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";
import type { FoundFiles } from "../../../shared/components/Files";
import { BOX_HOME } from "../../../shared/lib/content/fileLink";
import type { NasWebTab, NasWebTree } from "../../../types/nas";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
class FakeObserver {
  observe() {}
  disconnect() {}
  unobserve() {}
}
(globalThis as { ResizeObserver?: unknown }).ResizeObserver = FakeObserver;

const web = vi.hoisted(() => ({ createTab: vi.fn(), createFileTab: vi.fn(), createTerminal: vi.fn(), become: vi.fn(), deleteTab: vi.fn(), changeDir: vi.fn() }));
vi.mock("../data/useWebActions", () => ({ useWebActions: () => web, failureWords: (error: unknown) => String(error) }));
const nas = vi.hoisted(() => ({ makeFolder: vi.fn(), writeFile: vi.fn(), statFile: vi.fn(), web: { faviconUrl: () => "" } }));
const openAgent = vi.hoisted(() => vi.fn());
vi.mock("../../../shared/desktop/browser", () => ({ focusApp: () => Promise.resolve() }));
vi.mock("../../../shared/api", async (original) => ({ ...(await original<typeof import("../../../shared/api")>()), isMeshOnline: () => true, nas }));
vi.mock("../../../shared/hooks/useConnection", () => ({ useConnection: () => ({ state: {} }) }));
vi.mock("../../../contexts/chat", () => ({ openAgent }));
vi.mock("../../../contexts/toasts", () => ({ pushToast: vi.fn(), dismissToastKey: vi.fn() }));
vi.mock("@tanstack/react-query", async (original) => ({ ...(await original<typeof import("@tanstack/react-query")>()), useQuery: () => ({ data: [{ id: "study-specialist", name: "study-specialist", active: true, description: "" }] }) }));
const box = vi.hoisted(() => ({ asked: null as unknown, answer: {} as object }));
vi.mock("../../../shared/components/Files", () => ({ useFoundFiles: (request: unknown) => ((box.asked = request), box.answer) }));
const at = (path: string) => `${BOX_HOME}/${path}`;
const held = vi.hoisted(() => ({ folders: [] as string[], files: [] as string[] }));
vi.mock("../data/useFolders", () => ({ folderMirror: { wanted: () => undefined, noteFiles: () => undefined }, useFolders: () => ({ known: true, folders: held.folders, files: held.files }) }));

import { runMenuAction } from "../../../shared/desktop/menu";
import { StageDisplay, TabStage, useStageHost, type CommandEvent, type CommandView, type SheetOver, type StageHost } from "./stage";

const fresh = fixtureTab("fresh", "w", 5, false, "", "", { kind: "new", state: "frozen" });
const page: NasWebTab = fixtureTab("page", "w", 0, false, "Fernway docs", "https://docs.fernway.example/guide");
const idle: NasWebTab = fixtureTab("idle", "w", 1, false, "tidepool", "", { kind: "terminal", terminal: { alive: true, busy: false, cwd: at("Projects/tidepool") } });
const busy: NasWebTab = fixtureTab("busy", "w", 2, false, "npm run dev", "", { kind: "terminal", terminal: { alive: true, busy: true, cwd: at("Projects/lumen"), command: "npm run dev" } });
const file: NasWebTab = fixtureTab("file", "w", 3, false, "App.tsx", "", { kind: "file", path: `file://${at("Projects/lumen/src/App.tsx")}` });
const tree: NasWebTree = { rev: 1, workspaces: [fixtureWorkspace("w", "Desk", 0)], folders: [], tabs: [page, idle, busy, file, fresh] };
const found = (over: Partial<FoundFiles> = {}): FoundFiles => ({ entries: [], status: "ready", settled: true, looking: false, indexing: false, error: null, loadMore: vi.fn(), ...over });

const go = vi.fn();
/** A tab's surface, as far as the bar knows it: where it is and how it changes in place. */
/** The view the sheet is drawn in above a running page, when the surface has one: what it was last asked to show, and how it reports a press. */
const above = { shown: null as CommandView | null, say: (() => undefined) as (event: CommandEvent) => void, on: false };
const over: SheetOver = { show: (view, _at, on) => ((above.shown = view), void (above.say = on)), hide: () => void (above.shown = null) };
function Surface({ address }: { address?: string }) {
  useStageHost({ address, go, over: above.on ? over : null } satisfies StageHost);
  return address === undefined ? null : (
    <StageDisplay>
      <span data-resting>{address}</span>
      <button type="button" data-crumb>
        up
      </button>
    </StageDisplay>
  );
}

let host: HTMLElement;
let root: Root;
const draw = (tab: NasWebTab, address?: string) =>
  act(() =>
    root.render(
      <TabStage tab={tab} tree={tree}>
        <Surface address={address} />
      </TabStage>,
    ),
  );

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => setTimeout(run, 0));
  setOpenTab(fresh.id);
  Object.values(web).forEach((mock) => mock.mockReset().mockResolvedValue({ id: "made" }));
  nas.statFile.mockReset();
  openAgent.mockReset();
  go.mockReset();
  held.folders = ["Projects/resume-site", "Projects/lumen", "Documents/Resumes", "Projects/tidepool", "Projects"].map(at);
  held.files = [at("Projects/lumen/src/schedule.ts")];
  box.answer = found();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const field = () => host.querySelector<HTMLInputElement>(".cmd-bar input")!;
const bar = () => host.querySelector<HTMLElement>(".cmd-bar")!;
/** Lets what a frame later was asked for happen. */
const settle = () => act(async () => void (await new Promise((done) => setTimeout(done, 5))));
const focus = async () => {
  act(() => field().focus());
  await settle();
};
const type = (text: string) =>
  act(() => {
    field().focus();
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field(), text);
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });
const press = async (key: string, extra: KeyboardEventInit = {}) => {
  await act(async () => void field().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...extra })));
};
const rows = () => [...host.querySelectorAll(".cmd-bar .cmd-sheet:not([data-kinds]) [role=option]")].map((row) => row.querySelector(".cmd-row__label")!.textContent);
const foot = () => host.querySelector(".cmd-bar .cmd-foot")?.textContent ?? "";

describe("the resting address", () => {
  it("opens the bar on a press, though the tab's surface draws it; a press on a button in it is the button's", async () => {
    draw(page, "https://docs.fernway.example/guide");
    await settle();
    const resting = host.querySelector<HTMLElement>(".cmd-disp [data-resting]")!;
    expect(resting.textContent).toBe("https://docs.fernway.example/guide");
    await act(async () => host.querySelector<HTMLElement>(".cmd-disp [data-crumb]")!.click());
    await settle();
    expect(bar().dataset.focus).toBeUndefined();
    await act(async () => resting.click());
    await settle();
    expect(document.activeElement).toBe(field());
    expect(field().value).toBe("https://docs.fernway.example/guide");
  });
});

describe("the sheet above a running page", () => {
  beforeEach(() => {
    above.on = true;
    above.shown = null;
  });
  afterEach(() => {
    above.on = false;
  });

  it("is drawn in the view, not in the page; a row pressed there is taken and the bar is put back though the field had already lost the keyboard", async () => {
    draw(page, "https://docs.fernway.example/guide");
    draw(page, "https://docs.fernway.example/guide");
    await focus();
    type("fernway.example/start");
    await settle();
    expect(rows()).toEqual([]);
    expect(above.shown).toMatchObject({ is: "list" });
    // A press on the view takes the keyboard from the field before the view says what was pressed.
    act(() => field().blur());
    expect(bar().dataset.focus).toBe("");
    await act(async () => above.say({ op: "choose", index: 0, beside: false }));
    await settle();
    expect(go).toHaveBeenCalledWith({ kind: "web", url: "https://fernway.example/start" });
    expect(bar().dataset.focus).toBeUndefined();
    expect(above.shown).toBeNull();
    expect(field().value).toBe("");
  });

  it("is put away when the field loses the keyboard to anything else", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    try {
      draw(page, "https://docs.fernway.example/guide");
      draw(page, "https://docs.fernway.example/guide");
      act(() => field().focus());
      await act(async () => void vi.advanceTimersByTime(10));
      type("fern");
      expect(above.shown).not.toBeNull();
      act(() => field().blur());
      await act(async () => void vi.advanceTimersByTime(400));
      expect(above.shown).toBeNull();
      expect(bar().dataset.focus).toBeUndefined();
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("the bar on a new tab", () => {
  it("is the page: centred, empty, set to nothing, with no list until something is typed", async () => {
    draw(fresh);
    expect(bar().dataset.place).toBe("hero");
    expect(field().value).toBe("");
    expect(bar().dataset.mode).toBeUndefined();
    await focus();
    expect(rows()).toEqual([]);
  });

  it("sets the kind as `:shell ` is typed, lists only folders, and Enter opens a terminal in the first", async () => {
    draw(fresh);
    type(":shell resume");
    expect(bar().dataset.mode).toBe("shell");
    expect(field().value).toBe("resume");
    expect(rows()).toEqual(["resume-site", "Resumes"]);
    expect(box.asked).toEqual({ query: "resume", kind: "folder" });
    expect(foot()).toContain("Open a terminal in ~/Projects/resume-site");
    await press("Enter");
    expect(web.become).toHaveBeenCalledWith(fresh, { kind: "terminal", cwd: at("Projects/resume-site") });
    expect(web.createTerminal).not.toHaveBeenCalled();
  });

  it("lists from this device before the box has answered, and keeps the row under the cursor when it does", async () => {
    box.answer = found({ settled: false, looking: true });
    draw(fresh);
    type(":shell resume");
    expect(rows()).toEqual(["resume-site", "Resumes"]);
    box.answer = found({ entries: [{ path: at("Projects/old-resume-builder"), is_dir: true }, { path: at("Projects/resume-site"), is_dir: true }] });
    draw(fresh);
    expect(rows()).toEqual(["resume-site", "Resumes", "old-resume-builder"]);
  });

  it("says a failed answer is a failure, not that the box is unreachable; and offers to create nothing while the box is still reading the files", async () => {
    box.answer = found({ status: "failed" });
    draw(fresh);
    type(":shell resume");
    expect(foot()).toContain("Your files didn’t load");
    box.answer = found({ indexing: true });
    draw(fresh);
    type(":file ~/Projects/resume-site/notes.md");
    expect(foot()).toContain("dadi is still reading your files");
    expect(foot()).not.toContain("Create");
    box.answer = found();
    draw(fresh);
    expect(foot()).toContain("Create ~/Projects/resume-site/notes.md");
  });

  it("searches the web for `:web can pigs fly`", async () => {
    draw(fresh);
    type(":web can pigs fly");
    expect(bar().dataset.mode).toBe("web");
    expect(box.asked).toBeNull();
    await press("Enter");
    expect(web.become).toHaveBeenCalledWith(fresh, { kind: "web", url: expect.stringContaining("can%20pigs%20fly") });
  });

  it("opens a named agent's thread and sends nothing, whatever follows the name", async () => {
    draw(fresh);
    type("@study can you look at this");
    await press("Enter");
    expect(openAgent).toHaveBeenCalledWith("study-specialist");
    expect(web.become).not.toHaveBeenCalled();
  });

  it("moves with the arrows and Ctrl+N, completes with Tab, drops the kind with Backspace at the start, and empties with Escape", async () => {
    draw(fresh);
    type(":shell resume");
    await press("ArrowDown");
    expect(host.querySelector(".cmd-bar [aria-selected=true] .cmd-row__label")!.textContent).toBe("Resumes");
    await press("n", { ctrlKey: true });
    expect(host.querySelector(".cmd-bar [aria-selected=true] .cmd-row__label")!.textContent).toBe("resume-site");
    await press("Tab");
    expect(field().value).toBe("~/Projects/resume-site/");
    type("");
    field().setSelectionRange(0, 0);
    await press("Backspace");
    expect(bar().dataset.mode).toBeUndefined();
    type(":file x");
    await press("Escape");
    expect(field().value).toBe("");
    expect(bar().dataset.mode).toBeUndefined();
  });

  it("opens beside with Cmd+Enter and leaves the new tab as it is", async () => {
    draw(fresh);
    type(":shell tide");
    await press("Enter", { metaKey: true });
    expect(web.createTerminal).toHaveBeenCalledWith("w", { after: fresh.id }, at("Projects/tidepool"));
    expect(web.become).not.toHaveBeenCalled();
    expect(getOpenTab()).toBe("made");
  });

  it("lists the kinds for a colon and sets the one chosen", async () => {
    draw(fresh);
    type(":");
    expect(rows()).toEqual([":web", ":file", ":shell"]);
    await press("ArrowDown");
    await press("Enter");
    expect(bar().dataset.mode).toBe("file");
    expect(field().value).toBe("");
  });
});

describe("the bar on a terminal", () => {
  it("shows the whole folder selected when pressed, with the kind kept and no list until it is changed", async () => {
    draw(idle, "~/Projects/tidepool");
    expect(bar().dataset.place).toBe("dock");
    await focus();
    expect(field().value).toBe("~/Projects/tidepool");
    expect([field().selectionStart, field().selectionEnd]).toEqual([0, "~/Projects/tidepool".length]);
    expect(bar().dataset.mode).toBe("shell");
    expect(rows()).toEqual([]);
  });

  it("stays a terminal as he types, and sends cd to a shell at its prompt", async () => {
    draw(idle, "~/Projects/tidepool");
    type("lumen");
    expect(rows()).toEqual(["lumen"]);
    expect(foot()).toContain("cd to ~/Projects/lumen in this shell");
    await press("Enter");
    expect(go).toHaveBeenCalledWith({ kind: "shell", cwd: at("Projects/lumen") });
    expect(web.createTerminal).not.toHaveBeenCalled();
  });

  it("never types into a shell that is running something: the folder opens in a new terminal beside it", async () => {
    draw(busy, "~/Projects/lumen");
    type("tide");
    expect(foot()).toContain("New terminal in ~/Projects/tidepool; npm run dev keeps running here");
    await press("Enter");
    expect(go).not.toHaveBeenCalled();
    expect(web.createTerminal).toHaveBeenCalledWith("w", { after: busy.id }, at("Projects/tidepool"));
  });

  it("opens a page beside it once `:web` is typed, and leaves the terminal alone", async () => {
    draw(idle, "~/Projects/tidepool");
    type(":web fernway.example");
    expect(bar().dataset.mode).toBe("web");
    await press("Enter");
    expect(web.createTab).toHaveBeenCalledWith("w", "https://fernway.example", idle.id);
    expect(go).not.toHaveBeenCalled();
    expect(web.become).not.toHaveBeenCalled();
  });

  it("puts everything back on Escape", async () => {
    draw(idle, "~/Projects/tidepool");
    type(":web something");
    await press("Escape");
    expect(document.activeElement).not.toBe(field());
    await focus();
    expect(field().value).toBe("~/Projects/tidepool");
    expect(bar().dataset.mode).toBe("shell");
  });
});

describe("the bar on a page and on a file", () => {
  it("shows the page's address selected, and goes there in the same tab", async () => {
    draw(page, "https://docs.fernway.example/guide");
    await focus();
    expect(field().value).toBe("https://docs.fernway.example/guide");
    type("fernway.example/start");
    await press("Enter");
    expect(go).toHaveBeenCalledWith({ kind: "web", url: "https://fernway.example/start" });
    expect(web.createTab).not.toHaveBeenCalled();
  });

  it("opens a terminal beside a page", async () => {
    draw(page, "https://docs.fernway.example/guide");
    type(":shell lumen");
    await press("Enter");
    expect(web.createTerminal).toHaveBeenCalledWith("w", { after: page.id }, at("Projects/lumen"));
    expect(go).not.toHaveBeenCalled();
  });

  it("opens another file in the same file tab", async () => {
    draw(file, "~/Projects/lumen/src/App.tsx");
    type("sched");
    expect(rows()).toEqual(["schedule.ts"]);
    await press("Enter");
    expect(go).toHaveBeenCalledWith({ kind: "file", target: { path: at("Projects/lumen/src/schedule.ts"), folder: false } });
  });

  it("takes the keyboard from the Open Location command", async () => {
    draw(page, "https://docs.fernway.example/guide");
    act(() => void runMenuAction("tab.openLocation"));
    await settle();
    expect(document.activeElement).toBe(field());
  });
});
