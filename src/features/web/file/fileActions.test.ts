import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Action } from "../../../shared/interaction/actions";
import type { NasFileEntry } from "../../../types/nas";

const nas = vi.hoisted(() => ({
  moveFile: vi.fn(),
  writeFile: vi.fn(),
  statFile: vi.fn(),
  makeFolder: vi.fn(),
  trashFile: vi.fn(),
  uploadFile: vi.fn(),
  getFileBlob: vi.fn(),
}));
const copyText = vi.hoisted(() => vi.fn(async () => undefined));
const saveFile = vi.hoisted(() => vi.fn(async () => undefined));
vi.mock("../../../shared/api", () => ({ nas }));
vi.mock("../../../shared/desktop/clipboard", () => ({ copyText }));
vi.mock("../../../shared/desktop/download", () => ({ saveFile }));

import { ApiError } from "../../../shared/api/errors";
import { copyLinks, createAtOnce, createFolder, fileActions, moveAtOnce, moveEntries, refusalWords, refuseTaken, renameAtOnce, renameEntry, trashAtOnce, trashEntries, uploadFiles } from "./fileActions";

const HOME = "/var/home/ankur";
const file: NasFileEntry = { name: "hw 3 (final).pdf", path: `${HOME}/msu/hw 3 (final).pdf`, kind: "file", size: 10, modified: "2026-11-01T00:00:00Z", media_type: "application/pdf" };
const folder: NasFileEntry = { name: "work", path: `${HOME}/msu/work`, kind: "folder", size: 0, modified: "2026-11-01T00:00:00Z", media_type: "" };

/** The action with `id` from the list a surface offers. */
function find(id: string, entries: NasFileEntry[], deps: Parameters<typeof fileActions>[1]): Action {
  const action = fileActions(entries, deps).find((entry): entry is Action => entry !== "separator" && entry.id === id);
  if (action === undefined) {
    throw new Error(`no action ${id}`);
  }
  return action;
}

beforeEach(() => {
  for (const fn of Object.values(nas)) {
    fn.mockReset();
  }
  copyText.mockClear();
  saveFile.mockClear();
});

describe("the file actions", () => {
  it("copies the link as a markdown-free file:// URL, with a slash for a folder, and the path as it is", async () => {
    await find("file.copy-link", [file, folder], {}).run();
    expect(copyText).toHaveBeenLastCalledWith("file:///var/home/ankur/msu/hw%203%20%28final%29.pdf\nfile:///var/home/ankur/msu/work/");
    await find("file.copy-path", [file], {}).run();
    expect(copyText).toHaveBeenLastCalledWith(file.path);
  });

  it("saves a file's bytes from Nas to this device under its name, and a failed read rejects instead of saving", async () => {
    const blob = new Blob(["x"]);
    nas.getFileBlob.mockResolvedValueOnce(blob);
    await find("file.save", [file], {}).run();
    expect(nas.getFileBlob).toHaveBeenCalledWith(file.path);
    expect(saveFile).toHaveBeenCalledWith(file.name, blob);
    nas.getFileBlob.mockRejectedValueOnce(new Error("HTTP 404: not_found"));
    await expect(find("file.save", [file], {}).run()).rejects.toThrow("not_found");
    expect(saveFile).toHaveBeenCalledTimes(1);
  });

  it("offers only what the surface can carry out: a link in a message has no rename, move or trash", () => {
    const ids = fileActions([file], { onOpen: () => undefined }).flatMap((entry) => (entry === "separator" ? [] : [entry.id]));
    expect(ids).toEqual(["file.open", "file.copy-link", "file.copy-path", "file.save"]);
  });

  it("hands rename, move, new folder and trash to the surface, which confirms before it calls Nas", () => {
    const deps = { onOpen: vi.fn(), onRename: vi.fn(), onMove: vi.fn(), onNewFolder: vi.fn(), onTrash: vi.fn() };
    for (const id of ["file.open", "file.rename", "file.move", "file.new-folder", "file.trash"]) {
      void find(id, [file], deps).run();
    }
    expect(deps.onOpen).toHaveBeenCalledWith(file);
    expect(deps.onRename).toHaveBeenCalledWith(file);
    expect(deps.onMove).toHaveBeenCalledWith([file]);
    expect(deps.onNewFolder).toHaveBeenCalled();
    expect(deps.onTrash).toHaveBeenCalledWith([file]);
    expect(nas.trashFile).not.toHaveBeenCalled();
    expect(find("file.trash", [file], deps).destructive).toBe(true);
  });

  it("disables what needs a single item when several are selected, and saving a folder", () => {
    const deps = { onOpen: () => undefined, onRename: () => undefined };
    expect(find("file.rename", [file, folder], deps).disabledReason).toBeDefined();
    expect(find("file.open", [file, folder], deps).disabledReason).toBeDefined();
    expect(find("file.save", [folder], deps).disabledReason).toBeDefined();
    expect(find("file.copy-link", [file, folder], deps).disabledReason).toBeUndefined();
  });

  it("offers just New folder on the empty space of a folder", () => {
    const ids = fileActions([], { onNewFolder: () => undefined, onTrash: () => undefined }).flatMap((entry) => (entry === "separator" ? [] : [entry.id]));
    expect(ids).toEqual(["file.new-folder"]);
  });
});

describe("the writes the actions lead to", () => {
  it("renames in the same folder through a move, and refuses a name with a slash before asking Nas", async () => {
    nas.moveFile.mockResolvedValueOnce({ path: `${HOME}/msu/renamed.pdf` });
    await expect(renameEntry(file, " renamed.pdf ")).resolves.toBe(`${HOME}/msu/renamed.pdf`);
    expect(nas.moveFile).toHaveBeenCalledWith(file.path, `${HOME}/msu/renamed.pdf`);
    await expect(renameEntry(file, "a/b")).rejects.toThrow(/slash/);
    await expect(renameEntry(file, "  ")).rejects.toThrow(/slash/);
    expect(nas.moveFile).toHaveBeenCalledTimes(1);
  });

  it("surfaces a name that is taken as the conflict Nas answered with", async () => {
    nas.moveFile.mockRejectedValueOnce(new Error('HTTP 409: {"error":{"type":"conflict"}}'));
    await expect(renameEntry(file, "taken.pdf")).rejects.toThrow("conflict");
  });

  it("moves each entry into the folder under its own name and stops at the first refusal", async () => {
    nas.moveFile.mockResolvedValueOnce({ path: "a" }).mockRejectedValueOnce(new Error("HTTP 409"));
    await expect(moveEntries([file, folder, { ...file, name: "never.md" }], `${HOME}/career`)).rejects.toThrow("409");
    expect(nas.moveFile.mock.calls).toEqual([
      [file.path, `${HOME}/career/${file.name}`],
      [folder.path, `${HOME}/career/work`],
    ]);
  });

  it("makes a folder inside the open one", async () => {
    nas.makeFolder.mockResolvedValueOnce({ path: `${HOME}/msu/new` });
    await createFolder(`${HOME}/msu`, "new");
    expect(nas.makeFolder).toHaveBeenCalledWith(`${HOME}/msu/new`);
  });

  it("moves each entry to the trash and rejects with what Nas said when one fails", async () => {
    nas.trashFile.mockResolvedValueOnce({ path: "t" }).mockRejectedValueOnce(new Error("HTTP 403: forbidden"));
    await expect(trashEntries([file, folder])).rejects.toThrow("forbidden");
    expect(nas.trashFile.mock.calls).toEqual([[file.path], [folder.path]]);
  });

  it("reports an upload whose name was taken from the path Nas answered with", async () => {
    const a = new File(["a"], "hw3.zip");
    const b = new File(["b"], "notes.md");
    nas.uploadFile.mockResolvedValueOnce({ path: `${HOME}/Inbox/hw3 (2).zip`, name: "hw3 (2).zip", size: 1 }).mockResolvedValueOnce({ path: `${HOME}/Inbox/notes.md`, name: "notes.md", size: 1 });
    const renamed = await uploadFiles(`${HOME}/Inbox`, [a, b]);
    expect(nas.uploadFile.mock.calls.map(([target, sent]) => [target, sent.name])).toEqual([
      [`${HOME}/Inbox`, "hw3.zip"],
      [`${HOME}/Inbox`, "notes.md"],
    ]);
    expect(renamed).toHaveLength(1);
    expect(renamed[0]).toContain("hw3 (2).zip");
  });

  it("copies links through the same function the shortcut uses", async () => {
    await copyLinks([folder]);
    expect(copyText).toHaveBeenCalledWith("file:///var/home/ankur/msu/work/");
  });
});

describe("the writes as the listing shows them", () => {
  const MSU = `${HOME}/msu`;
  const entry = (name: string, kind: "file" | "folder" = "file"): NasFileEntry => ({ name, path: `${MSU}/${name}`, kind, size: 1, modified: "2026-11-01T00:00:00Z", media_type: "" });
  const [work, a, c] = [entry("work", "folder"), entry("a.md"), entry("c.md")];
  let client: QueryClient;
  /** The names a listing of `folder` holds now; `hidden` picks the listing that shows dotfiles. */
  const names = (folder = MSU, hidden = false) => client.getQueryData<{ entries: NasFileEntry[] }>(["nas", "files", "list", folder, hidden])!.entries.map((one) => one.name);
  /** A write that is answered only when the test says so. */
  function held<T>() {
    let resolve!: (value: T) => void;
    let reject!: (error: Error) => void;
    const promise = new Promise<T>((yes, no) => {
      resolve = yes;
      reject = no;
    });
    return { promise, resolve, reject };
  }
  const listed = () => new Promise((done) => setTimeout(done, 0));

  beforeEach(() => {
    client = new QueryClient();
    for (const hidden of [false, true]) {
      client.setQueryData(["nas", "files", "list", MSU, hidden], { path: MSU, entries: [work, a, c] });
    }
    client.setQueryData(["nas", "files", "list", work.path, false], { path: work.path, entries: [] });
    nas.statFile.mockReset().mockRejectedValue(new ApiError("HTTP 404", "http://nas.dadi", "r", 404));
    nas.writeFile.mockReset();
    nas.moveFile.mockReset();
    nas.trashFile.mockReset();
  });

  it("renames a row before Nas answers, and names it as it was when Nas refuses", async () => {
    const write = held<{ path: string }>();
    nas.moveFile.mockReturnValueOnce(write.promise);
    const done = renameAtOnce(client, a, "z.md");
    await listed();
    expect(names()).toEqual(["work", "c.md", "z.md"]);
    write.reject(new Error("HTTP 403"));
    await expect(done).rejects.toThrow("403");
    expect(names()).toEqual(["work", "a.md", "c.md"]);
  });

  it("lists a new file and folder before Nas answers, a dotfile only where dotfiles show, and takes them out again when refused", async () => {
    const file = held<unknown>();
    const made = held<unknown>();
    nas.writeFile.mockReturnValueOnce(file.promise);
    nas.makeFolder.mockReturnValueOnce(made.promise);
    const first = createAtOnce(client, MSU, ".env", "file");
    const second = createAtOnce(client, MSU, "notes", "folder");
    await listed();
    expect(names()).toEqual(["notes", "work", "a.md", "c.md"]);
    expect(names(MSU, true)).toContain(".env");
    file.reject(new Error("HTTP 403"));
    await expect(first).rejects.toThrow("403");
    expect(names(MSU, true)).toEqual(["notes", "work", "a.md", "c.md"]);
    made.reject(new Error("HTTP 500"));
    await expect(second).rejects.toThrow("500");
    expect(names()).toEqual(["work", "a.md", "c.md"]);
  });

  it("moves an entry between held listings before Nas answers, and back when Nas refuses", async () => {
    const write = held<{ path: string }>();
    nas.moveFile.mockReturnValueOnce(write.promise);
    const done = moveAtOnce(client, [a], work.path);
    await listed();
    expect(names()).toEqual(["work", "c.md"]);
    expect(names(work.path)).toEqual(["a.md"]);
    write.reject(new Error("HTTP 409"));
    await expect(done).resolves.toMatchObject({ moves: [] });
    expect(names()).toEqual(["work", "a.md", "c.md"]);
    expect(names(work.path)).toEqual([]);
  });

  it("takes every entry off at once, stops at the one the trash refuses, and puts it and the ones not sent back", async () => {
    const first = held<{ path: string }>();
    nas.trashFile.mockReturnValueOnce(first.promise).mockRejectedValueOnce(new Error("HTTP 403"));
    const done = trashAtOnce(client, [work, a, c]);
    await listed();
    expect(names()).toEqual([]);
    first.resolve({ path: "t/work" });
    const written = await done;
    expect(written.moves).toEqual([{ from: work.path, to: "t/work" }]);
    expect(written.refused).toMatchObject({ entry: a, unsent: 1 });
    expect(nas.trashFile).toHaveBeenCalledTimes(2);
    expect(names()).toEqual(["a.md", "c.md"]);
    expect(refusalWords(written, "HTTP 403", "moved to the trash")).toBe("a.md: HTTP 403. 1 was moved to the trash before it. 1 other was left where it was.");
  });

  it("writes a new file only where Nas has nothing, since a listing without dotfiles does not show the name is taken", async () => {
    nas.statFile.mockResolvedValueOnce({ name: ".env", path: `${MSU}/.env`, kind: "file" });
    await expect(createAtOnce(client, MSU, ".env", "file")).rejects.toThrow("destination exists");
    expect(nas.writeFile).not.toHaveBeenCalled();
    expect(names(MSU, true)).toEqual(["work", "a.md", "c.md"]);
  });

  it("reads the listings again only once no write is still on its way, so one answered first does not take the other off the screen", async () => {
    const [first, second] = [held<{ path: string }>(), held<{ path: string }>()];
    nas.moveFile.mockReturnValueOnce(first.promise);
    nas.trashFile.mockReturnValueOnce(second.promise);
    const stale = () => client.getQueryState(["nas", "files", "list", MSU, false])!.isInvalidated;
    const renamed = renameAtOnce(client, a, "z.md");
    const trashed = trashAtOnce(client, [c]);
    await listed();
    first.resolve({ path: `${MSU}/z.md` });
    await renamed;
    expect(stale()).toBe(false);
    expect(names()).toEqual(["work", "z.md"]);
    second.resolve({ path: "t/c" });
    await trashed;
    expect(stale()).toBe(true);
  });

  it("refuses a name a held listing already has, in Nas's words, and sends nothing", () => {
    expect(() => refuseTaken(client, MSU, ["c.md"])).toThrow("destination exists");
    expect(() => refuseTaken(client, MSU, ["new.md"])).not.toThrow();
    expect(nas.moveFile).not.toHaveBeenCalled();
    expect(nas.writeFile).not.toHaveBeenCalled();
  });
});
