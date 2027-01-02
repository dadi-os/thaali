// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getBlankPage, getOpenTab, openBlankPage, setOpenTab } from "../../../contexts/webTab";
import { fixtureTab, fixtureWorkspace } from "../../../dev/fixtures/web";
import type { FoundFiles } from "../../../shared/components/Files";
import { BOX_HOME } from "../../../shared/lib/content/fileLink";
import { PROGRESS } from "../../../shared/motion";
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

import { MENU_ITEMS, runMenuAction } from "../../../shared/desktop/menu";
import { ApiError } from "../../../shared/api/errors";
import { StageDisplay, TabStage, useStageHost, type CommandEvent, type CommandView, type SheetOver, type StageHost } from "./stage";

/** The id the blank page holds for the tab that is made from it. */
const BLANK = "t-blank";
const page: NasWebTab = fixtureTab("page", "w", 0, false, "Fernway docs", "https://docs.fernway.example/guide");
const idle: NasWebTab = fixtureTab("idle", "w", 1, false, "tidepool", "", { kind: "terminal", terminal: { alive: true, busy: false, cwd: at("Projects/tidepool") } });
const busy: NasWebTab = fixtureTab("busy", "w", 2, false, "npm run dev", "", { kind: "terminal", terminal: { alive: true, busy: true, cwd: at("Projects/lumen"), command: "npm run dev" } });
const file: NasWebTab = fixtureTab("file", "w", 3, false, "App.tsx", "", { kind: "file", path: `file://${at("Projects/lumen/src/App.tsx")}` });
const theirs: NasWebTab = fixtureTab("theirs", "agents", 0, false, "Helper page", "https://agent.fernway.example/");
const theirShell: NasWebTab = fixtureTab("their-shell", "agents", 1, false, "helper shell", "", { kind: "terminal", terminal: { alive: true, busy: false, cwd: at("Projects/lumen") } });
const pinnedAway: NasWebTab = fixtureTab("away-pinned", "x", 0, true, "Otterbank statements", "https://otterbank.example/");
const looseAway: NasWebTab = fixtureTab("away-loose", "x", 1, false, "Otterbank scratch", "https://otterbank.example/scratch");
const agents = { ...fixtureWorkspace("agents", "helper", 2), owner: { kind: "agent" as const, agent_id: "helper" }, live: true };
const tree: NasWebTree = { rev: 1, workspaces: [fixtureWorkspace("w", "Desk", 0), fixtureWorkspace("x", "Side", 1), agents], folders: [], tabs: [page, idle, busy, file, theirs, theirShell, pinnedAway, looseAway] };
const found = (over: Partial<FoundFiles> = {}): FoundFiles => ({ entries: [], status: "ready", settled: true, looking: false, indexing: false, read: null, error: null, loadMore: vi.fn(), ...over });

const go = vi.fn();
/** A tab's surface, as far as the bar knows it: where it is and how it changes in place. */
/** The view the sheet is drawn in above a running page, when the surface has one: what it was last asked to show, and how it reports a press. */
const above = { shown: null as CommandView | null, say: (() => undefined) as (event: CommandEvent) => void, on: false };
const over: SheetOver = { show: (view, _at, on) => ((above.shown = view), void (above.say = on)), hide: () => void (above.shown = null) };
function Surface({ address, loading, loaded }: { address?: string; loading?: boolean; loaded?: number }) {
  useStageHost({ address, go, loading, loaded, over: above.on ? over : null } satisfies StageHost);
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
const draw = (tab: NasWebTab, address?: string, loading?: boolean, loaded?: number) =>
  act(() =>
    root.render(
      <TabStage tab={tab} tree={tree}>
        <Surface address={address} loading={loading} loaded={loaded} />
      </TabStage>,
    ),
  );
/** The stage as it is on the blank page: no tab, only the id and workspace one made from it gets. */
const drawBlank = () =>
  act(() =>
    root.render(
      <TabStage tab={null} id={BLANK} workspace="w" tree={tree}>
        {null}
      </TabStage>,
    ),
  );

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => setTimeout(run, 0));
  openBlankPage(BLANK, "w");
  Object.values(web).forEach((mock) => mock.mockReset().mockResolvedValue({ id: "made" }));
  // As the real actions do, a create given an id makes the tab under it.
  web.createTab.mockImplementation(async (_workspace, _url, _after, id?: string) => ({ id: id ?? "made" }));
  web.createTerminal.mockImplementation(async (_workspace, place?: { id?: string }) => ({ id: place?.id ?? "made" }));
  web.createFileTab.mockImplementation(async (_workspace, _target, place?: { id?: string }) => ({ id: place?.id ?? "made" }));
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
  setOpenTab(null);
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

describe("a tab's bar once it is typed in", () => {
  const groups = () => [...host.querySelectorAll(".cmd-bar .cmd-sheet[data-open] .cmd-group")].map((group) => group.textContent);
  const kinds = () => [...host.querySelectorAll(".cmd-bar .cmd-sheet[data-open] .cmd-row__label")].map((label) => label.textContent);

  it.each([["a page", () => page, "https://docs.fernway.example/guide"], ["a terminal", () => idle, "~/Projects/tidepool"], ["a file", () => file, "~/Projects/lumen/src/App.tsx"]] as const)("is the blank page's bar on %s: what is typed is read as anything, with the same groups of rows and the same kinds for a colon", (_what, tab, address) => {
    drawBlank();
    type("lumen");
    const onBlank = groups();
    expect(onBlank.length).toBeGreaterThan(1);
    type(":sh");
    const kindsOnBlank = kinds();
    act(() => root.unmount());
    root = createRoot(host);
    draw(tab(), address);
    type("lumen");
    expect(bar().dataset.mode).toBeUndefined();
    expect(groups().filter((group) => group !== "Open tabs")).toEqual(onBlank.filter((group) => group !== "Open tabs"));
    type(":sh");
    expect(bar().dataset.mode).toBeUndefined();
    expect(kinds()).toEqual(kindsOnBlank);
    type(":shell ");
    expect(bar().dataset.mode).toBe("shell");
    expect(field().value).toBe("");
  });

  it("rests as the tab's own kind until the field is changed, and is that kind again when left", async () => {
    draw(page, "https://docs.fernway.example/guide");
    await focus();
    expect(bar().dataset.mode).toBe("web");
    type("lumen");
    expect(bar().dataset.mode).toBeUndefined();
    await press("Escape");
    expect(bar().dataset.mode).toBe("web");
  });
});

describe("a folder in a terminal's own bar", () => {
  it("opens in the terminal's place only when asked for as a file: :file before it turns the tab, and a file is always a file", async () => {
    draw(idle, "~/Projects/tidepool");
    type(":file lumen");
    expect(rows()[0]).toBe("lumen/");
    expect(foot()).not.toContain("cd to");
    await press("Enter");
    expect(go).not.toHaveBeenCalledWith(expect.objectContaining({ kind: "shell" }));
    act(() => root.unmount());
    root = createRoot(host);
    draw(idle, "~/Projects/tidepool");
    type("sched");
    expect(rows()[0]).toBe("schedule.ts");
    expect(foot()).not.toContain("cd to");
  });

  it("is a folder to open in every other bar", () => {
    draw(page, "https://docs.fernway.example/guide");
    type("lumen");
    expect(rows()[0]).toBe("lumen/");
    expect(foot()).toContain("Open ~/Projects/lumen");
  });
});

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

describe("the bar on the blank page", () => {
  it("is the page: centred, empty, set to nothing, with no list until something is typed", async () => {
    drawBlank();
    expect(bar().dataset.place).toBe("hero");
    expect(field().value).toBe("");
    expect(bar().dataset.mode).toBeUndefined();
    await focus();
    expect(rows()).toEqual([]);
  });

  it("sets the kind as `:shell ` is typed, lists only folders, and Enter opens a terminal in the first", async () => {
    drawBlank();
    type(":shell resume");
    expect(bar().dataset.mode).toBe("shell");
    expect(field().value).toBe("resume");
    expect(rows()).toEqual(["resume-site", "Resumes"]);
    expect(box.asked).toEqual({ query: "resume", kind: "folder" });
    expect(foot()).toContain("Open a terminal in ~/Projects/resume-site");
    await press("Enter");
    expect(web.createTerminal).toHaveBeenCalledWith("w", { after: undefined, id: BLANK }, at("Projects/resume-site"));
    expect(web.become).not.toHaveBeenCalled();
    expect(getOpenTab()).toBe(BLANK);
    expect(getBlankPage()).toBeNull();
  });

  it("lists from this device before the box has answered, and keeps the row under the cursor when it does", async () => {
    box.answer = found({ settled: false, looking: true });
    drawBlank();
    type(":shell resume");
    expect(rows()).toEqual(["resume-site", "Resumes"]);
    box.answer = found({ entries: [{ path: at("Projects/old-resume-builder"), is_dir: true }, { path: at("Projects/resume-site"), is_dir: true }] });
    drawBlank();
    expect(rows()).toEqual(["resume-site", "Resumes", "old-resume-builder"]);
  });

  it("says a failed answer is a failure, not that the box is unreachable; and offers to create nothing while the box is still reading the files", async () => {
    box.answer = found({ status: "failed" });
    drawBlank();
    type(":shell resume");
    expect(foot()).toContain("Your files didn’t load");
    box.answer = found({ indexing: true });
    drawBlank();
    type(":file ~/Projects/resume-site/notes.md");
    expect(foot()).toContain("dadi is still reading your files");
    expect(foot()).not.toContain("Create");
    box.answer = found();
    drawBlank();
    expect(foot()).toContain("Create ~/Projects/resume-site/notes.md");
  });

  it("searches the web for `:web can pigs fly`", async () => {
    drawBlank();
    type(":web can pigs fly");
    expect(bar().dataset.mode).toBe("web");
    expect(box.asked).toBeNull();
    await press("Enter");
    expect(web.createTab).toHaveBeenCalledWith("w", expect.stringContaining("can%20pigs%20fly"), undefined, BLANK);
    expect(web.become).not.toHaveBeenCalled();
    expect(getOpenTab()).toBe(BLANK);
  });

  it("opens a named agent's thread and sends nothing, whatever follows the name", async () => {
    drawBlank();
    type("@study can you look at this");
    await press("Enter");
    expect(openAgent).toHaveBeenCalledWith("study-specialist");
    for (const mock of Object.values(web)) expect(mock).not.toHaveBeenCalled();
    expect(getBlankPage()).not.toBeNull();
  });

  it("moves with the arrows and Ctrl+N, completes with Tab, drops the kind with Backspace at the start, and empties with Escape", async () => {
    drawBlank();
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
    expect(bar().dataset.mode).toBe("file");
    await press("Escape");
    expect(bar().dataset.mode).toBeUndefined();
  });

  it("makes a file tab under the blank page's id and workspace, and opens it", async () => {
    drawBlank();
    type("sched");
    await press("Enter");
    expect(web.createFileTab).toHaveBeenCalledWith("w", { path: at("Projects/lumen/src/schedule.ts"), folder: false }, { after: undefined, id: BLANK });
    expect(web.become).not.toHaveBeenCalled();
    expect(getOpenTab()).toBe(BLANK);
  });

  it("makes no tab before something is chosen", async () => {
    drawBlank();
    await focus();
    type(":shell resume");
    for (const mock of Object.values(web)) expect(mock).not.toHaveBeenCalled();
    expect(getOpenTab()).toBeNull();
    expect(getBlankPage()).toMatchObject({ id: BLANK, workspace: "w" });
  });

  it("peels one layer for each Escape (the unfolded key, what was typed, the kind) and then closes the blank page for a tab of the workspace, making and deleting nothing", async () => {
    drawBlank();
    await focus();
    type(":web fern");
    act(() => host.querySelector<HTMLElement>(".cmd-seg[data-cur]")!.click());
    await press("Escape");
    expect(bar().hasAttribute("data-unfold")).toBe(false);
    expect(field().value).toBe("fern");
    await press("Escape");
    expect(field().value).toBe("");
    expect(bar().dataset.mode).toBe("web");
    await press("Escape");
    expect(bar().dataset.mode).toBeUndefined();
    expect(getBlankPage()).toMatchObject({ id: BLANK, workspace: "w" });
    await press("Escape");
    expect(getBlankPage()).toBeNull();
    expect(tree.tabs.filter((tab) => tab.workspace_id === "w").map((tab) => tab.id)).toContain(getOpenTab());
    for (const mock of Object.values(web)) expect(mock).not.toHaveBeenCalled();
  });

  it("keeps the line of hints under the idle bar while the kind selector is open over it, and changes nothing of the bar for the selector", async () => {
    drawBlank();
    await focus();
    await act(async () => void (await new Promise((resolve) => requestAnimationFrame(resolve))));
    const hints = () => host.querySelector<HTMLElement>(".cmd-teach")!;
    expect(hints().hasAttribute("data-shown")).toBe(true);
    act(() => host.querySelector<HTMLElement>(".cmd-seg[data-cur]")!.click());
    expect(bar().hasAttribute("data-unfold")).toBe(true);
    expect(hints().hasAttribute("data-shown")).toBe(true);
    expect(bar().hasAttribute("data-sheet")).toBe(false);
    act(() => host.querySelectorAll<HTMLElement>(".cmd-seg")[1]!.click());
    expect(bar().dataset.mode).toBe("web");
    expect(hints().hasAttribute("data-shown")).toBe(!bar().hasAttribute("data-sheet"));
    type("fern");
    expect(hints().hasAttribute("data-shown")).toBe(false);
  });

  it("unfolds the key into the four kinds inside the bar, over a list that stays as it is, and folds on the kind pressed", async () => {
    drawBlank();
    await focus();
    type("fern");
    const list = () => [...host.querySelectorAll(".cmd-row")].map((row) => row.textContent);
    const segs = () => [...host.querySelectorAll<HTMLElement>(".cmd-seg")];
    const before = list();
    expect(before.length).toBeGreaterThan(0);
    expect(host.querySelector("[role=menu]")).toBeNull();
    expect(segs().map((seg) => seg.getAttribute("aria-hidden"))).toEqual([null, "true", "true", "true"]);
    act(() => host.querySelector<HTMLElement>(".cmd-seg[data-cur]")!.click());
    expect(bar().hasAttribute("data-unfold")).toBe(true);
    expect(bar().hasAttribute("data-sheet")).toBe(true);
    expect(list()).toEqual(before);
    expect(segs().map((seg) => seg.getAttribute("aria-hidden"))).toEqual([null, null, null, null]);
    // The pointer over a kind: the foot says what it takes, and the list still has not changed.
    act(() => void segs()[3]!.dispatchEvent(new PointerEvent("pointerover", { bubbles: true })));
    expect(foot()).toContain("Shell · a folder to start a terminal in");
    expect(list()).toEqual(before);
    act(() => segs()[3]!.click());
    expect(bar().hasAttribute("data-unfold")).toBe(false);
    expect(bar().dataset.mode).toBe("shell");
    expect(field().value).toBe("fern");
    expect(foot()).not.toContain("a folder to start a terminal in");
    // The kind it is on folds it again and changes nothing.
    act(() => host.querySelector<HTMLElement>(".cmd-seg[data-cur]")!.click());
    act(() => host.querySelector<HTMLElement>(".cmd-seg[data-cur]")!.click());
    expect(bar().hasAttribute("data-unfold")).toBe(false);
    expect(bar().dataset.mode).toBe("shell");
  });

  it("unfolds while a command is typed, fading the kinds it cannot become, and folds once the command is taken", async () => {
    drawBlank();
    await focus();
    const dim = () => [...host.querySelectorAll<HTMLElement>(".cmd-seg")].map((seg) => seg.hasAttribute("data-dim"));
    type(":");
    expect(bar().hasAttribute("data-unfold")).toBe(true);
    expect(dim()).toEqual([false, false, false, false]);
    type(":s");
    expect(dim()).toEqual([true, true, true, false]);
    type(":s ");
    expect(bar().hasAttribute("data-unfold")).toBe(false);
    expect(bar().dataset.mode).toBe("shell");
    expect(field().value).toBe("");
  });

  it("turns the key with Option and an arrow without unfolding it, keeping what is typed", async () => {
    drawBlank();
    await focus();
    type("fern");
    const turned: Array<string | undefined> = [];
    for (let i = 0; i < 4; i++) {
      await press("ArrowDown", { altKey: true });
      turned.push(bar().dataset.mode);
      expect(bar().hasAttribute("data-unfold")).toBe(false);
    }
    expect(turned).toEqual(["web", "file", "shell", undefined]);
    await press("ArrowUp", { altKey: true });
    expect(bar().dataset.mode).toBe("shell");
    expect(field().value).toBe("fern");
  });

  it("stands still through the kind selector: opening it, picking each kind with its list coming out, and Escape", async () => {
    drawBlank();
    await focus();
    const rest = bar().style.top;
    const kinds = () => [...host.querySelectorAll<HTMLElement>(".cmd-seg")];
    expect(kinds().map((kind) => kind.getAttribute("aria-label"))).toEqual(["Anything", "Web", "File", "Shell"]);
    for (const [index, mode] of [undefined, "web", "file", "shell"].entries()) {
      act(() => host.querySelector<HTMLElement>(".cmd-seg[data-cur]")!.click());
      expect(bar().hasAttribute("data-unfold")).toBe(true);
      expect(bar().style.top).toBe(rest);
      act(() => kinds()[index]!.click());
      expect(bar().dataset.mode).toBe(mode);
      expect(bar().style.top).toBe(rest);
    }
    act(() => host.querySelector<HTMLElement>(".cmd-seg[data-cur]")!.click());
    await press("Escape");
    expect(bar().hasAttribute("data-unfold")).toBe(false);
    expect(bar().style.top).toBe(rest);
    await press("Escape");
    expect(bar().dataset.mode).toBeUndefined();
    expect(bar().style.top).toBe(rest);
  });

  it("rises once something is typed, stays up through the kind selector and an emptied field, and comes back on Escape", async () => {
    drawBlank();
    await focus();
    const rest = bar().style.top;
    type("fern");
    const up = bar().style.top;
    expect(up).not.toBe(rest);
    type("");
    act(() => host.querySelector<HTMLElement>(".cmd-seg[data-cur]")!.click());
    act(() => host.querySelectorAll<HTMLElement>(".cmd-seg")[2]!.click());
    act(() => host.querySelector<HTMLElement>(".cmd-seg[data-cur]")!.click());
    act(() => host.querySelectorAll<HTMLElement>(".cmd-seg")[0]!.click());
    expect(bar().dataset.mode).toBeUndefined();
    expect(bar().style.top).toBe(up);
    await press("Escape");
    expect(bar().style.top).toBe(rest);
  });

  it("rises for what is at hand on ArrowDown, and Escape puts all of it away", async () => {
    drawBlank();
    await focus();
    const rest = bar().style.top;
    await press("ArrowDown");
    expect(rows().length).toBeGreaterThan(1);
    expect(bar().style.top).not.toBe(rest);
    await press("Escape");
    expect(bar().hasAttribute("data-sheet")).toBe(false);
    expect(bar().style.top).toBe(rest);
  });

  it("lists the kinds for a colon and sets the one chosen", async () => {
    drawBlank();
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

  it("lists what the blank page lists as he types, and a folder there is still where the shell goes: cd at its prompt, typed plainly or after :shell", async () => {
    draw(idle, "~/Projects/tidepool");
    type("lumen");
    expect(bar().dataset.mode).toBeUndefined();
    expect(rows()[0]).toBe("lumen/");
    expect(foot()).toContain("cd to ~/Projects/lumen in this shell");
    type(":shell lumen");
    expect(rows()).toEqual(["lumen"]);
    expect(foot()).toContain("cd to ~/Projects/lumen in this shell");
    await press("Enter");
    expect(go).toHaveBeenCalledWith({ kind: "shell", cwd: at("Projects/lumen") });
    expect(web.createTerminal).not.toHaveBeenCalled();
  });

  it("never types into a shell that is running something: the folder opens in a new terminal beside it", async () => {
    draw(busy, "~/Projects/lumen");
    type("~/Projects/tide");
    expect(rows()[0]).toBe("tidepool/");
    expect(foot()).toContain("New terminal in ~/Projects/tidepool; npm run dev keeps running here");
    await press("Enter");
    expect(go).not.toHaveBeenCalled();
    expect(web.createTerminal).toHaveBeenCalledWith("w", { after: busy.id, id: undefined }, at("Projects/tidepool"));
    expect(web.become).not.toHaveBeenCalled();
  });

  it("turns into a page where it stands once `:web` is typed, and creates nothing", async () => {
    draw(idle, "~/Projects/tidepool");
    type(":web fernway.example");
    expect(bar().dataset.mode).toBe("web");
    await press("Enter");
    expect(web.become).toHaveBeenCalledWith(idle, { kind: "web", url: "https://fernway.example" }, false);
    expect(web.createTab).not.toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
  });

  it("keeps the page's glyph on the key from Enter until the tab is a page: the terminal's never comes back", async () => {
    const key = () => host.querySelector<HTMLElement>(".cmd-key")!;
    const glyph = () => key().querySelector(".cmd-roll > span:last-child path")!.getAttribute("d");
    draw(idle, "~/Projects/tidepool");
    const terminal = glyph();
    type(":web fernway.example");
    const page = glyph();
    expect(page).not.toBe(terminal);
    web.become.mockResolvedValueOnce(undefined);
    await press("Enter");
    await settle();
    // The box has answered and the bar is at rest, but the tab in the tree is still the terminal.
    expect(bar().dataset.focus).toBeUndefined();
    expect(glyph()).toBe(page);
    expect(key().getAttribute("aria-label")).toBe("Kind of tab: Web");
    expect(key().querySelector('.cmd-roll [data-flap="out"]')).toBeNull();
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

  it("turns a page into a terminal where it stands", async () => {
    draw(page, "https://docs.fernway.example/guide");
    type(":shell lumen");
    expect(foot()).toContain("Open a terminal in ~/Projects/lumen");
    expect(foot()).not.toContain("beside this tab");
    await press("Enter");
    expect(web.become).toHaveBeenCalledWith(page, { kind: "terminal", cwd: at("Projects/lumen") });
    expect(web.createTerminal).not.toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
  });

  it("turns a file tab into a terminal", async () => {
    draw(file, "~/Projects/lumen/src/App.tsx");
    type(":shell tide");
    await press("Enter");
    expect(web.become).toHaveBeenCalledWith(file, { kind: "terminal", cwd: at("Projects/tidepool") });
    expect(web.createTerminal).not.toHaveBeenCalled();
  });

  it("turns a page into the file at a `~/path` once `:file` sets the kind", async () => {
    draw(page, "https://docs.fernway.example/guide");
    type(":file ~/Projects/lumen/src/schedule.ts");
    await press("Enter");
    expect(web.become).toHaveBeenCalledWith(page, { kind: "file", target: { path: at("Projects/lumen/src/schedule.ts"), folder: false } }, false);
    expect(web.createFileTab).not.toHaveBeenCalled();
  });

  it("opens another file in the same file tab", async () => {
    draw(file, "~/Projects/lumen/src/App.tsx");
    type("sched");
    expect(rows()[0]).toBe("schedule.ts");
    await press("Enter");
    expect(go).toHaveBeenCalledWith({ kind: "file", target: { path: at("Projects/lumen/src/schedule.ts"), folder: false } });
  });

  it("takes the keyboard from the Open Location command", async () => {
    draw(page, "https://docs.fernway.example/guide");
    act(() => void runMenuAction("tab.openLocation"));
    await settle();
    expect(document.activeElement).toBe(field());
  });

  let clock = 1_000_000;
  it.each([
    ["a page", page, "https://docs.fernway.example/guide"],
    ["a terminal", idle, "~/Projects/tidepool"],
    ["a file", file, "src/App.tsx"],
  ] as const)("takes the keyboard on %s from Focus Address Bar (⌘⇧P), which the menu lists, with the address selected", async (_what, tab, address) => {
    expect(MENU_ITEMS.find((item) => item.id === "tab.focusAddress")?.accel).toBe("CmdOrCtrl+Shift+P");
    draw(tab, address);
    act(() => void runMenuAction("tab.focusAddress", undefined, (clock += 100_000)));
    await settle();
    // The field takes the keyboard on one frame and selects its address on the next.
    await vi.waitFor(() => expect([field().selectionStart, field().selectionEnd]).toEqual([0, field().value.length]));
    expect(document.activeElement).toBe(field());
  });

  it("takes the keyboard on the blank page from Focus Address Bar too", async () => {
    drawBlank();
    act(() => field().blur());
    act(() => void runMenuAction("tab.focusAddress", undefined, 9_000_000));
    await settle();
    expect(document.activeElement).toBe(field());
  });
});

describe("turning a shell that is running something into another kind", () => {
  const ASK = "Enter again to end npm run dev";
  const arm = async () => {
    draw(busy, "~/Projects/lumen");
    type(":web fernway.example");
    await press("Enter");
  };

  it("asks in the foot on the first Enter and does it on the second", async () => {
    await arm();
    expect(foot()).toContain(ASK);
    expect(web.become).not.toHaveBeenCalled();
    expect(web.createTab).not.toHaveBeenCalled();
    expect(field().value).toBe("fernway.example");
    await press("Enter");
    expect(web.become).toHaveBeenCalledWith(busy, { kind: "web", url: "https://fernway.example" }, true);
    expect(web.createTab).not.toHaveBeenCalled();
  });

  it("asks the same way when the box finds a job in a shell that showed nothing running, and a held Enter never answers for him", async () => {
    web.become.mockRejectedValueOnce(new ApiError('HTTP 409: {"error":{"type":"terminal_busy","message":"terminal holds a job"}}', "http://nas.dadi", "r", 409));
    draw(idle, "~/Projects/tidepool");
    type(":web fernway.example");
    await press("Enter");
    await settle();
    expect(web.become).toHaveBeenCalledWith(idle, { kind: "web", url: "https://fernway.example" }, false);
    expect(foot()).toContain("Enter again to end what this shell is running");
    expect(field().value).toBe("fernway.example");
    await act(async () => void field().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", repeat: true, bubbles: true, cancelable: true })));
    expect(web.become).toHaveBeenCalledOnce();
    await press("Enter");
    expect(web.become).toHaveBeenLastCalledWith(idle, { kind: "web", url: "https://fernway.example" }, true);
  });

  it("is disarmed by moving the cursor", async () => {
    await arm();
    await press("ArrowDown");
    expect(foot()).not.toContain(ASK);
    await press("ArrowUp");
    expect(foot()).not.toContain(ASK);
    await press("Enter");
    expect(foot()).toContain(ASK);
    expect(web.become).not.toHaveBeenCalled();
  });

  it("is disarmed by typing", async () => {
    await arm();
    type("fernway.example/start");
    expect(foot()).not.toContain(ASK);
    await press("Enter");
    expect(web.become).not.toHaveBeenCalled();
    expect(foot()).toContain(ASK);
  });

  it("is disarmed by Escape, which keeps what was typed", async () => {
    await arm();
    await press("Escape");
    expect(foot()).not.toContain(ASK);
    expect(field().value).toBe("fernway.example");
    await press("Enter");
    expect(web.become).not.toHaveBeenCalled();
  });

  it("is disarmed by picking a kind", async () => {
    await arm();
    act(() => host.querySelector<HTMLElement>(".cmd-seg[data-cur]")!.click());
    const web_ = host.querySelector<HTMLElement>(".cmd-seg[aria-label=Web]")!;
    await act(async () => web_.click());
    expect(foot()).not.toContain(ASK);
    await press("Enter");
    expect(web.become).not.toHaveBeenCalled();
    expect(foot()).toContain(ASK);
  });

  it("asks for a file as well, and says so when the command is not known", async () => {
    const unnamed: NasWebTab = { ...busy, terminal: { alive: true, busy: true, cwd: at("Projects/lumen") } };
    draw(unnamed, "~/Projects/lumen");
    type(":file ~/Projects/lumen/src/schedule.ts");
    await press("Enter");
    expect(foot()).toContain("Enter again to end what this shell is running");
    expect(web.become).not.toHaveBeenCalled();
    await press("Enter");
    expect(web.become).toHaveBeenCalledWith(unnamed, { kind: "file", target: { path: at("Projects/lumen/src/schedule.ts"), folder: false } }, true);
  });

  it("opens a terminal beside at once when only given a folder", async () => {
    draw(busy, "~/Projects/lumen");
    type("~/Projects/tide");
    await press("Enter");
    expect(web.createTerminal).toHaveBeenCalledWith("w", { after: busy.id, id: undefined }, at("Projects/tidepool"));
    expect(web.become).not.toHaveBeenCalled();
  });

  it("never asks with Cmd+Enter, which opens beside and leaves the shell running", async () => {
    draw(busy, "~/Projects/lumen");
    type(":web fernway.example");
    await press("Enter", { metaKey: true });
    expect(web.createTab).toHaveBeenCalledWith("w", "https://fernway.example", busy.id, undefined);
    expect(web.become).not.toHaveBeenCalled();
  });
});

describe("Cmd+Enter on a tab", () => {
  it.each([
    ["web", ":web fernway.example", "createTab"],
    ["shell", ":shell tide", "createTerminal"],
    ["file", ":file sched", "createFileTab"],
  ] as const)("opens another tab beside for a %s row, and leaves this one alone", async (_kind, typed, made) => {
    web[made].mockResolvedValue({ id: "made" });
    draw(page, "https://docs.fernway.example/guide");
    type(typed);
    await press("Enter", { ctrlKey: true });
    expect(web[made]).toHaveBeenCalledOnce();
    expect(JSON.stringify(web[made].mock.calls[0])).toContain(page.id);
    expect(web.become).not.toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
    expect(getOpenTab()).toBe("made");
  });
});

describe("the bar on an agent's tab", () => {
  it.each([
    ["a shell", ":shell lumen", "createTerminal"],
    ["a file", ":file sched", "createFileTab"],
  ] as const)("only ever opens %s beside, in his own workspace", async (_what, typed, made) => {
    draw(theirs, "https://agent.fernway.example/");
    type(typed);
    await press("Enter");
    expect(web[made]).toHaveBeenCalledOnce();
    expect(web[made].mock.calls[0]![0]).toBe("w");
    expect(web.become).not.toHaveBeenCalled();
  });

  it("never turns an agent's shell into a page", async () => {
    draw(theirShell, "~/Projects/lumen");
    type(":web fernway.example");
    await press("Enter");
    expect(web.createTab).toHaveBeenCalledWith("w", "https://fernway.example", undefined, undefined);
    expect(web.become).not.toHaveBeenCalled();
    expect(go).not.toHaveBeenCalled();
  });
});

describe("finding tabs by typing", () => {
  const cursorTo = async (label: string) => {
    for (let step = 0; step < rows().length && host.querySelector(".cmd-bar [aria-selected=true] .cmd-row__label")?.textContent !== label; step += 1) {
      await press("ArrowDown");
    }
  };
  const trails = () => Object.fromEntries([...host.querySelectorAll(".cmd-bar [role=option]")].map((row) => [row.querySelector(".cmd-row__label")!.textContent, row.querySelector(".cmd-row__trail")?.textContent]));

  it("lists the tabs of his other workspaces, each with its workspace's name, and Enter goes to the one chosen", async () => {
    drawBlank();
    type("Otterbank");
    expect(rows()).toEqual(expect.arrayContaining(["Otterbank statements", "Otterbank scratch"]));
    expect(trails()).toMatchObject({ "Otterbank statements": "Side", "Otterbank scratch": "Side" });
    await cursorTo("Otterbank scratch");
    expect(foot()).toContain("Switch to Otterbank scratch in Side");
    await press("Enter");
    expect(getOpenTab()).toBe(looseAway.id);
    for (const mock of Object.values(web)) expect(mock).not.toHaveBeenCalled();
  });

  it("never lists an agent's tab, and says Switch for a tab of the workspace on show", async () => {
    drawBlank();
    type("Helper");
    expect(rows()).not.toContain("Helper page");
    type("Fernway");
    expect(trails()).toMatchObject({ "Fernway docs": "Switch" });
  });

  it("shows only what is at hand before anything is typed: this workspace's tabs and the pinned ones of the others", async () => {
    drawBlank();
    await focus();
    await press("ArrowDown");
    expect(rows()).toContain("Otterbank statements");
    expect(rows()).not.toContain("Otterbank scratch");
  });

  it("lists a file that is open in a tab once, as the tab", async () => {
    held.files = [at("Projects/lumen/src/App.tsx")];
    box.answer = found({ entries: [{ path: at("Projects/lumen/src/App.tsx"), is_dir: false }] });
    drawBlank();
    type("App.t");
    expect(rows().filter((label) => label === "App.tsx")).toHaveLength(1);
    expect(foot()).toContain("Switch to App.tsx");
  });
});

describe("an empty file bar", () => {
  const newest = [{ path: at("Documents/Resumes/resume-2026.pdf"), is_dir: false }, { path: at("Projects/lumen/src/schedule.ts"), is_dir: false }, { path: at("Inbox/2026-12/scan.pdf"), is_dir: false }];
  const groups = () => [...host.querySelectorAll(".cmd-bar .cmd-group")].map((group) => group.textContent);

  it("lists on a file tab, before anything is typed, the files open in other tabs, the ones seen lately, then the box's newest", async () => {
    const other: NasWebTab = fixtureTab("other", "w", 4, false, "notes.md", "", { kind: "file", path: `file://${at("Documents/notes.md")}` });
    box.answer = found({ entries: newest });
    act(() =>
      root.render(
        <TabStage tab={file} tree={{ ...tree, tabs: [...tree.tabs, other] }}>
          <Surface address="~/Projects/lumen/src/App.tsx" />
        </TabStage>,
      ),
    );
    await focus();
    type(":file ");
    await settle();
    expect(field().value).toBe("");
    expect(bar().dataset.mode).toBe("file");
    expect(box.asked).toEqual({ query: "", kind: "file" });
    expect(rows()).toEqual(["notes.md", "schedule.ts", "resume-2026.pdf", "scan.pdf"]);
    expect(groups()).toEqual(["Open tabs", "Recent", "Newest"]);
    await press("ArrowDown");
    await press("Enter");
    expect(go).toHaveBeenCalledWith({ kind: "file", target: { path: at("Projects/lumen/src/schedule.ts"), folder: false } });
  });

});

describe("Enter on the address as it stands", () => {
  it("loads a page's address again and puts the bar back", async () => {
    draw(page, "https://docs.fernway.example/guide");
    await focus();
    await press("Enter");
    expect(go).toHaveBeenCalledExactlyOnceWith({ kind: "web", url: "https://docs.fernway.example/guide" });
    expect(document.activeElement).not.toBe(field());
    for (const mock of Object.values(web)) expect(mock).not.toHaveBeenCalled();
  });

  it.each([
    ["a terminal", idle, "~/Projects/tidepool"],
    ["a file", file, "~/Projects/lumen/src/App.tsx"],
  ] as const)("only puts the bar back on %s, which is where it says already", async (_what, tab, address) => {
    draw(tab, address);
    await focus();
    await press("Enter");
    expect(go).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(field());
    for (const mock of Object.values(web)) expect(mock).not.toHaveBeenCalled();
  });

  it("does nothing with Cmd+Enter, which has nothing else to open", async () => {
    draw(page, "https://docs.fernway.example/guide");
    await focus();
    await press("Enter", { metaKey: true });
    expect(go).not.toHaveBeenCalled();
    for (const mock of Object.values(web)) expect(mock).not.toHaveBeenCalled();
  });
});

describe("making a file or folder", () => {
  const missing = () => nas.statFile.mockRejectedValue(new ApiError("nothing there", "http://nas.dadi", "r1", 404));
  beforeEach(() => {
    nas.makeFolder.mockReset().mockResolvedValue(undefined);
    nas.writeFile.mockReset().mockResolvedValue(undefined);
  });

  it("makes the file at a typed path once the box says nothing is there, and opens it", async () => {
    missing();
    drawBlank();
    type("~/Projects/lumen/notes.md");
    expect(foot()).toContain("Create ~/Projects/lumen/notes.md and open it");
    await press("Enter");
    await settle();
    expect(nas.writeFile).toHaveBeenCalledExactlyOnceWith(at("Projects/lumen/notes.md"), "");
    expect(web.createFileTab).toHaveBeenCalledWith("w", { path: at("Projects/lumen/notes.md"), folder: false }, { after: undefined, id: BLANK });
  });

  it("never writes over what is there: a path that turns out to exist is opened as it is", async () => {
    nas.statFile.mockResolvedValue({ kind: "folder" });
    drawBlank();
    type("~/Projects/lumen/notes.md");
    await press("Enter");
    await settle();
    expect(nas.writeFile).not.toHaveBeenCalled();
    expect(nas.makeFolder).not.toHaveBeenCalled();
    expect(web.createFileTab).toHaveBeenCalledWith("w", { path: at("Projects/lumen/notes.md"), folder: true }, { after: undefined, id: BLANK });
  });

  it("makes nothing and opens nothing when the box cannot say what is there", async () => {
    nas.statFile.mockRejectedValue(new ApiError("the box is busy", "http://nas.dadi", "r2", 503));
    drawBlank();
    type("~/Projects/lumen/notes.md");
    await press("Enter");
    await settle();
    expect(nas.writeFile).not.toHaveBeenCalled();
    expect(web.createFileTab).not.toHaveBeenCalled();
  });

  it("makes one thing for Enter pressed twice, and says it is being made meanwhile", async () => {
    let answer: (value: never) => void = () => undefined;
    nas.statFile.mockReturnValue(new Promise((_resolve, reject) => (answer = reject as never)));
    drawBlank();
    type("~/Projects/fresh/");
    await press("Enter");
    expect(foot()).toContain("Creating ~/Projects/fresh/");
    await press("Enter");
    await act(async () => answer(new ApiError("nothing there", "http://nas.dadi", "r1", 404) as never));
    await settle();
    expect(nas.statFile).toHaveBeenCalledOnce();
    expect(nas.makeFolder).toHaveBeenCalledExactlyOnceWith(at("Projects/fresh"));
    expect(web.createFileTab).toHaveBeenCalledOnce();
  });

  it("offers a name alone in a file bar once nothing is found for it: `:mkdir fresh` makes ~/fresh", async () => {
    missing();
    drawBlank();
    type(":mkdir fresh");
    expect(rows()).toEqual(["fresh/", "fresh"]);
    await press("Enter");
    await settle();
    expect(nas.makeFolder).toHaveBeenCalledExactlyOnceWith(at("fresh"));
  });

  it("offers no making for a name alone that finds something, or outside a file bar", async () => {
    drawBlank();
    type(":file sched");
    expect(rows()).toEqual(["schedule.ts"]);
    type("");
    field().setSelectionRange(0, 0);
    await press("Backspace");
    type("fresh");
    expect(foot()).not.toContain("Create");
  });

  it("makes the file in another tab beside with Cmd+Enter, and leaves this one alone", async () => {
    missing();
    draw(file, "~/Projects/lumen/src/App.tsx");
    type("~/Projects/lumen/notes.md");
    await press("Enter", { metaKey: true });
    await settle();
    expect(nas.writeFile).toHaveBeenCalledOnce();
    expect(web.createFileTab).toHaveBeenCalledWith("w", { path: at("Projects/lumen/notes.md"), folder: false }, { after: file.id, id: undefined });
    expect(go).not.toHaveBeenCalled();
    expect(web.become).not.toHaveBeenCalled();
  });
});

describe("Cmd+Enter where Enter would change the tab in place", () => {
  it("opens a page beside a page", async () => {
    draw(page, "https://docs.fernway.example/guide");
    type("fernway.example/start");
    await press("Enter", { metaKey: true });
    expect(web.createTab).toHaveBeenCalledWith("w", "https://fernway.example/start", page.id, undefined);
    expect(go).not.toHaveBeenCalled();
    expect(getOpenTab()).toBe("made");
  });

  it("opens a file beside a file tab, and goes to the tab that already shows it", async () => {
    draw(file, "~/Projects/lumen/src/App.tsx");
    type("sched");
    await press("Enter", { metaKey: true });
    expect(web.createFileTab).toHaveBeenCalledWith("w", { path: at("Projects/lumen/src/schedule.ts"), folder: false }, { after: file.id, id: undefined });
    expect(go).not.toHaveBeenCalled();
    expect(getOpenTab()).toBe("made");
  });
});

describe("a long list", () => {
  it("lists the first of what a folder holds, and more as its end is reached", async () => {
    held.folders = [at("Projects"), ...Array.from({ length: 95 }, (_, index) => at(`Projects/job-${String(index).padStart(2, "0")}`))];
    const answer = found();
    box.answer = answer;
    drawBlank();
    type("~/Projects/");
    expect(rows()).toHaveLength(41);
    act(() => void host.querySelector(".cmd-bar .cmd-list")!.dispatchEvent(new Event("scroll")));
    expect(rows()).toHaveLength(81);
    expect(answer.loadMore).toHaveBeenCalled();
    act(() => void host.querySelector(".cmd-bar .cmd-list")!.dispatchEvent(new Event("scroll")));
    expect(rows()).toHaveLength(96);
    // Another text starts from the first lot again, with what could be made there after it.
    type("~/Projects/job-");
    expect(rows()).toHaveLength(42);
  });
});

describe("the bar's progress line", () => {
  const line = () => host.querySelector<HTMLElement>(".cmd-progress[role=progressbar]");
  const pass = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));

  it("shows once the page has been loading a while, fills when it is up, and goes", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    try {
      draw(page, "https://docs.fernway.example/guide", true);
      draw(page, "https://docs.fernway.example/guide", true);
      await pass(PROGRESS.waitMs - 1);
      expect(line()).toBeNull();
      await pass(2);
      expect(line()?.getAttribute("aria-label")).toBe("Loading");
      expect(line()?.hasAttribute("data-done")).toBe(false);
      draw(page, "https://docs.fernway.example/guide", false);
      expect(line()?.hasAttribute("data-done")).toBe(true);
      expect(line()?.getAttribute("aria-valuenow")).toBe("100");
      await pass(PROGRESS.doneMs + 1);
      expect(line()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("stands where the engine counts the page to be, and fills as soon as the engine counts all of it, though the page still fetches", async () => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout", "setInterval", "clearInterval"] });
    try {
      draw(page, "https://docs.fernway.example/guide", true, 0.1);
      draw(page, "https://docs.fernway.example/guide", true, 0.1);
      await pass(PROGRESS.waitMs + 1);
      expect(line()?.getAttribute("aria-valuenow")).toBe("10");
      draw(page, "https://docs.fernway.example/guide", true, 0.62);
      expect(line()?.getAttribute("aria-valuenow")).toBe("62");
      await pass(PROGRESS.stepMs * 3);
      expect(line()?.getAttribute("aria-valuenow")).toBe("62");
      draw(page, "https://docs.fernway.example/guide", true, 1);
      expect(line()?.hasAttribute("data-done")).toBe(true);
      await pass(PROGRESS.doneMs + 1);
      expect(line()).toBeNull();
      await pass(PROGRESS.waitMs * 3);
      expect(line()).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });
});
