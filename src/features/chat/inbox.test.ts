import { describe, expect, it, vi } from "vitest";
import { BOX_HOME, fileMarkdownLink, inboxFolder } from "../../shared/lib/content/fileLink";
import type { DraftAttachment } from "../../shared/lib/content/attachments";
import { messageWithLinks, uploadDrafts, UploadFailed } from "./inbox";

const INBOX = `${BOX_HOME}/Inbox/2026-11`;
const NOW = new Date(2026, 10, 26, 9, 30);

let nextId = 1;
const draft = (name: string, upload: DraftAttachment["upload"] = { state: "staged" }): DraftAttachment => ({
  id: nextId++,
  file: new File(["x"], name),
  media_type: "text/plain",
  sizeBytes: 1,
  upload,
});


describe("the Inbox month folder", () => {
  it("is the local month at send time, zero padded", () => {
    expect(inboxFolder(new Date(2026, 0, 2))).toBe(`${BOX_HOME}/Inbox/2026-01`);
    expect(inboxFolder(NOW)).toBe(INBOX);
  });
});

describe("uploadDrafts", () => {
  it("uploads each file under its original name to the month folder and answers the final paths", async () => {
    const upload = vi.fn(async (folder: string, file: File) => ({ path: `${folder}/${file.name}`, name: file.name, size: 1 }));
    const paths = await uploadDrafts([draft("hw3.pdf"), draft("notes.txt")], NOW, upload, vi.fn());
    expect(upload.mock.calls.map(([folder, file]) => [folder, file.name])).toEqual([
      [INBOX, "hw3.pdf"],
      [INBOX, "notes.txt"],
    ]);
    expect(paths).toEqual([`${INBOX}/hw3.pdf`, `${INBOX}/notes.txt`]);
  });

  it("builds the link from the path Nas returned when the name was taken", async () => {
    const upload = vi.fn(async (folder: string) => ({ path: `${folder}/hw3 (2).pdf`, name: "hw3 (2).pdf", size: 1 }));
    const paths = await uploadDrafts([draft("hw3.pdf")], NOW, upload, vi.fn());
    expect(messageWithLinks(paths, "")).toBe("[hw3 (2).pdf](file:///var/home/ankur/Inbox/2026-11/hw3%20%282%29.pdf)");
  });

  it("reports uploading then uploaded for each file", async () => {
    const report = vi.fn();
    const one = draft("a.txt");
    await uploadDrafts([one], NOW, async (folder) => ({ path: `${folder}/a.txt`, name: "a.txt", size: 1 }), report);
    expect(report.mock.calls).toEqual([
      [one.id, { state: "uploading" }],
      [one.id, { state: "uploaded", path: `${INBOX}/a.txt` }],
    ]);
  });

  it("tries every file, marks the failed one with its error and throws; a retry skips what already uploaded", async () => {
    const good = draft("good.txt");
    const bad = draft("bad.txt");
    const states = new Map<number, DraftAttachment["upload"]>();
    const report = (id: number, state: DraftAttachment["upload"]) => states.set(id, state);
    let unreachable = true;
    const upload = vi.fn(async (folder: string, file: File) => {
      if (file.name === "bad.txt" && unreachable) {
        throw new Error("Nas is unreachable");
      }
      return { path: `${folder}/${file.name}`, name: file.name, size: 1 };
    });

    await expect(uploadDrafts([good, bad], NOW, upload, report)).rejects.toBeInstanceOf(UploadFailed);
    expect(states.get(good.id)).toEqual({ state: "uploaded", path: `${INBOX}/good.txt` });
    expect(states.get(bad.id)).toEqual({ state: "failed", message: "Nas is unreachable" });

    unreachable = false;
    upload.mockClear();
    const retry = [
      { ...good, upload: states.get(good.id)! },
      { ...bad, upload: states.get(bad.id)! },
    ];
    const paths = await uploadDrafts(retry, NOW, upload, report);
    expect(upload).toHaveBeenCalledTimes(1);
    expect(upload.mock.calls[0]![1].name).toBe("bad.txt");
    expect(paths).toEqual([`${INBOX}/good.txt`, `${INBOX}/bad.txt`]);
  });
});

describe("messageWithLinks", () => {
  const paths = [`${INBOX}/a.txt`, `${INBOX}/b (2).txt`];
  const links = `${fileMarkdownLink(paths[0]!, false)}\n${fileMarkdownLink(paths[1]!, false)}`;

  it("puts one link per line above what was typed", () => {
    expect(messageWithLinks(paths, "  please file these  ")).toBe(`${links}\nplease file these`);
  });

  it("is just the links when nothing was typed", () => {
    expect(messageWithLinks(paths, "  \n")).toBe(links);
  });
});

