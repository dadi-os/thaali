import { describe, expect, it, vi } from "vitest";
import type { Action, ActionList } from "../../../shared/interaction/actions";
import { EDIT, pageMenuActions, type PageMenuDeps, type PageMenuRequest } from "./pageMenu";

const nothing: PageMenuRequest = { id: 1, tab: "t1", x: 10, y: 20, link: "", media: "none", source: "", hasImage: false, selection: "", editable: false, edit: 0, misspelled: "", suggestions: [], pageUrl: "https://a.example/page", inspect: false };
const page: ActionList = [{ id: "back", label: "Back", icon: "back", run: () => undefined }, { id: "reload", label: "Reload", icon: "retry", run: () => undefined }, "separator", { id: "find", label: "Find in page", icon: "search", run: () => undefined }];
const deps = (): PageMenuDeps & { [K in "open" | "copy" | "search" | "engine" | "fill"]: ReturnType<typeof vi.fn> } => ({ page, searchName: "Google", open: vi.fn(), copy: vi.fn(), search: vi.fn(), engine: vi.fn(), fill: vi.fn() });
const ids = (list: ActionList) => list.map((entry) => (entry === "separator" ? "-" : entry.id));
const row = (list: ActionList, id: string) => list.find((entry): entry is Action => entry !== "separator" && entry.id === id)!;

describe("pageMenuActions", () => {
  it("offers the page's own rows, and saving it, for a click on nothing in particular", () => {
    const d = deps();
    const list = pageMenuActions(nothing, d);
    expect(ids(list)).toEqual(["back", "reload", "-", "find", "save-page"]);
    void row(list, "save-page").run();
    expect(d.engine).toHaveBeenCalledWith({ op: "save", url: "https://a.example/page" });
  });

  it("offers only the link's rows for a link, and runs them in the app", () => {
    const d = deps();
    const list = pageMenuActions({ ...nothing, link: "https://b.example/x" }, d);
    expect(ids(list)).toEqual(["open-link", "copy-link"]);
    void row(list, "open-link").run();
    void row(list, "copy-link").run();
    expect(d.open).toHaveBeenCalledWith("https://b.example/x");
    expect(d.copy).toHaveBeenCalledWith("https://b.example/x", "Link copied");
    expect(d.engine).not.toHaveBeenCalled();
  });

  it("does not offer to open a link that is not a web address, but still copies it", () => {
    expect(ids(pageMenuActions({ ...nothing, link: "mailto:a@b.example" }, deps()))).toEqual(["copy-link"]);
  });

  it("offers a picture's rows, with the copy and the save asked of the engine", () => {
    const d = deps();
    const list = pageMenuActions({ ...nothing, media: "image", source: "https://a.example/p.png", hasImage: true }, d);
    expect(ids(list)).toEqual(["open-media", "copy-image", "copy-media-address", "save-media"]);
    expect(row(list, "save-media").label).toBe("Save image");
    void row(list, "copy-image").run();
    void row(list, "save-media").run();
    expect(d.engine.mock.calls).toEqual([[{ op: "command", command: "copy_image" }], [{ op: "save", url: "https://a.example/p.png" }]]);
  });

  it("puts a linked picture's link first and leaves out what a picture with no web address cannot do", () => {
    const list = pageMenuActions({ ...nothing, link: "https://b.example/", media: "image", source: "data:image/png;base64,AA", hasImage: true }, deps());
    expect(ids(list)).toEqual(["open-link", "copy-link", "-", "copy-image", "copy-media-address"]);
  });

  it("names a video as one and never offers to copy it as a picture", () => {
    const list = pageMenuActions({ ...nothing, media: "video", source: "https://a.example/v.mp4" }, deps());
    expect(ids(list)).toEqual(["open-media", "copy-media-address", "save-media"]);
    expect(row(list, "open-media").label).toBe("Open video beside");
  });

  it("offers to copy selected text and to search for it, quoting a long one short", () => {
    const d = deps();
    const list = pageMenuActions({ ...nothing, selection: "  the quick brown fox jumps over\nthe lazy dog " }, d);
    expect(ids(list)).toEqual(["copy", "search"]);
    expect(row(list, "search").label).toBe("Search Google for “the quick brown fox jump…”");
    void row(list, "search").run();
    void row(list, "copy").run();
    expect(d.search).toHaveBeenCalledWith("the quick brown fox jumps over the lazy dog");
    expect(d.engine).toHaveBeenCalledWith({ op: "command", command: "copy" });
  });

  const dimmed = (list: ActionList) => list.filter((entry): entry is Action => entry !== "separator" && entry.disabledReason !== undefined).map((entry) => entry.id);

  it("keeps a field's rows in place and dims what it cannot do now, then Fill from Chaavi", () => {
    const d = deps();
    const empty = pageMenuActions({ ...nothing, editable: true, edit: EDIT.paste | EDIT.selectAll }, d);
    expect(ids(empty)).toEqual(["undo", "redo", "-", "cut", "copy", "paste", "select-all", "-", "fill"]);
    expect(dimmed(empty)).toEqual(["undo", "redo", "cut", "copy"]);
    expect(row(empty, "cut").disabledReason).toBe("Nothing is selected");
    const typed = pageMenuActions({ ...nothing, editable: true, selection: "word", edit: EDIT.undo | EDIT.cut | EDIT.copy | EDIT.paste | EDIT.selectAll | EDIT.rich }, d);
    expect(ids(typed)).toEqual(["undo", "redo", "-", "cut", "copy", "paste", "paste-plain", "select-all", "-", "fill"]);
    expect(dimmed(typed)).toEqual(["redo"]);
    void row(typed, "paste-plain").run();
    void row(typed, "fill").run();
    expect(d.engine).toHaveBeenCalledWith({ op: "command", command: "paste_plain" });
    expect(d.fill).toHaveBeenCalledOnce();
  });

  it("passes the page's own rows through as they are, dimmed ones included", () => {
    const list = pageMenuActions(nothing, { ...deps(), page: [{ id: "back", label: "Back", icon: "back", disabledReason: "No earlier page", run: () => undefined }, { id: "reload", label: "Reload", icon: "retry", run: () => undefined }] });
    expect(ids(list)).toEqual(["back", "reload", "save-page"]);
    expect(dimmed(list)).toEqual(["back"]);
  });

  it("puts spelling suggestions first, four at most, and replaces the word with the one chosen", () => {
    const d = deps();
    const list = pageMenuActions({ ...nothing, editable: true, edit: EDIT.paste, misspelled: "teh", suggestions: ["the", "ten", "tea", "tee", "eh"] }, d);
    expect(ids(list).slice(0, 6)).toEqual(["spell-0", "spell-1", "spell-2", "spell-3", "-", "undo"]);
    void row(list, "spell-0").run();
    expect(d.engine).toHaveBeenCalledWith({ op: "replace", word: "the" });
  });

  it("dims Fill from Chaavi while the page cannot be filled", () => {
    expect(row(pageMenuActions({ ...nothing, editable: true, edit: EDIT.paste }, { ...deps(), fill: undefined }), "fill").disabledReason).toBe("The page is not open yet");
  });

  it("ends with Inspect on any target where the build can inspect", () => {
    expect(ids(pageMenuActions({ ...nothing, link: "https://b.example/", inspect: true }, deps()))).toEqual(["open-link", "copy-link", "-", "inspect"]);
    expect(ids(pageMenuActions({ ...nothing, inspect: true }, deps())).slice(-2)).toEqual(["-", "inspect"]);
  });
});
