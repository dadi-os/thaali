// @vitest-environment happy-dom
import { act, useRef, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { fixtureTab } from "../../../dev/fixtures/web";
import { BOX_HOME } from "../../lib/content/fileLink";
import type { FoundFiles } from "../Files";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const at = (path: string) => `${BOX_HOME}/${path}`;
const tabs = [fixtureTab("page", "w", 0, false, "Fernway docs", "https://docs.fernway.example/guide"), fixtureTab("term", "w", 1, false, "tidepool", "", { kind: "terminal", terminal: { alive: true, busy: false, cwd: at("Projects/tidepool") } })];
vi.mock("../../api", async (original) => ({ ...(await original<typeof import("../../api")>()), isMeshOnline: () => true, nas: { web: { faviconUrl: () => "", tree: async () => ({}) } } }));
vi.mock("../../hooks/useConnection", () => ({ useConnection: () => ({ state: {} }) }));
vi.mock("@tanstack/react-query", async (original) => ({
  ...(await original<typeof import("@tanstack/react-query")>()),
  useQuery: (options: { queryKey: readonly unknown[] }) => (JSON.stringify(options.queryKey).includes("web") ? { data: { tabs }, isFetching: false } : { data: [{ id: "study-specialist", name: "study-specialist", active: true, description: "" }], isFetching: false }),
}));
const box = vi.hoisted(() => ({ asked: null as unknown, answer: {} as object }));
vi.mock("../Files/useFoundFiles", () => ({ useFoundFiles: (request: unknown) => ((box.asked = request), box.answer) }));
const held = vi.hoisted(() => ({ folders: [] as string[], files: [] as string[] }));
vi.mock("../../../features/web/data/useFolders", () => ({ folderMirror: { wanted: () => undefined, noteFiles: () => undefined }, useFolders: () => ({ known: true, folders: held.folders, files: held.files }) }));

import { LinkMenu, useLinkMenu } from ".";

const found = (over: Partial<FoundFiles> = {}): FoundFiles => ({ entries: [], status: "ready", settled: true, looking: false, indexing: false, read: null, error: null, loadMore: vi.fn(), ...over });

function Composer() {
  const [draft, setDraft] = useState("");
  const field = useRef<HTMLTextAreaElement>(null);
  const link = useLinkMenu(draft, setDraft, field);
  return (
    <div>
      <LinkMenu menu={link} />
      <textarea
        ref={field}
        value={draft}
        {...link.field}
        onChange={(event) => {
          setDraft(event.currentTarget.value);
          link.field.onSelect(event);
        }}
        onKeyDown={(event) => void link.onKeyDown(event)}
      />
    </div>
  );
}

let host: HTMLElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  vi.stubGlobal("requestAnimationFrame", (run: () => void) => (run(), 0));
  held.folders = ["Projects/resume-site", "Documents/Resumes"].map(at);
  held.files = [at("Documents/Resumes/resume-2026.pdf")];
  box.answer = found();
  act(() => root.render(<Composer />));
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const area = () => host.querySelector("textarea")!;
const type = (text: string) =>
  act(() => {
    const field = area();
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field, text);
    field.setSelectionRange(text.length, text.length);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
const press = (key: string) => act(() => void area().dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })));
const open = () => host.querySelector(".cmd-sheet")!.hasAttribute("data-open");
const rows = () => [...host.querySelectorAll("[role=option] .cmd-row__label")].map((row) => row.textContent);
const foot = () => host.querySelector(".cmd-foot")!.textContent;

describe("the @ menu in a composer", () => {
  it("opens on an @ word with agents, tabs and what this device holds, and says what Enter writes", () => {
    expect(open()).toBe(false);
    type("ask @res");
    expect(open()).toBe(true);
    expect(rows()).toEqual(expect.arrayContaining(["resume-site/", "Resumes/", "resume-2026.pdf"]));
    type("ask @study");
    expect(rows()).toEqual(["study-specialist"]);
    expect(foot()).toContain("Mention study-specialist");
    press("Enter");
    expect(area().value).toBe("ask [study-specialist](agent://study-specialist) ");
    expect(open()).toBe(false);
  });

  it("lists the kinds for `@:`, and Tab completes one in place", () => {
    type("see @:");
    expect(rows()).toEqual([":web", ":file", ":shell"]);
    type("see @:fi");
    expect(rows()).toEqual([":file"]);
    press("Tab");
    expect(area().value).toBe("see @:file ");
    expect(open()).toBe(true);
  });

  it("lists only files and folders for `@:file res`, at once and without the box, and links the one chosen", () => {
    box.answer = found({ settled: false, looking: true });
    type("Follow @:file res");
    expect(box.asked).toEqual({ query: "res" });
    expect(rows()).toEqual(expect.arrayContaining(["resume-2026.pdf", "resume-site/", "Resumes/"]));
    expect(rows()).not.toContain("study-specialist");
    press("ArrowDown");
    const second = host.querySelector("[aria-selected=true] .cmd-row__label")!.textContent!;
    expect(foot()).toContain("Link ~/");
    press("Enter");
    expect(area().value).toMatch(new RegExp(`^Follow \\[${second.replace(/\/$/, "")}\\]\\(file://`));
  });

  it("lists only open terminals for `@:shell`, only open pages for `@:web`", () => {
    type("in @:shell ");
    expect(rows()).toEqual(["tidepool"]);
    expect(box.asked).toBeNull();
    type("on @:web ");
    expect(rows()).toEqual(["Fernway docs"]);
  });

  it("keeps Enter from the composer while nothing is listed and the box has yet to answer, and gives it back once it has", () => {
    const enter = () => {
      const event = new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true });
      act(() => void area().dispatchEvent(event));
      return event.defaultPrevented;
    };
    box.answer = found({ status: "loading", settled: false, looking: true });
    type("see @zzqx");
    expect(rows()).toEqual([]);
    expect(enter()).toBe(true);
    box.answer = found();
    type("see @zzqy");
    expect(enter()).toBe(false);
  });

  it("says when nothing matches", () => {
    type("see @zzqx");
    expect(host.querySelector(".cmd-none")!.textContent).toBe("Nothing to link matches “zzqx”.");
  });
});
