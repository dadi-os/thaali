// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MotionGlobalConfig } from "motion/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NasFileEntry } from "../../../../types/nas";

const HOME = "/var/home/ankur";
const nas = vi.hoisted(() => ({ listFiles: vi.fn() }));
vi.mock("../../../../shared/api", async (importOriginal) => ({ ...(await importOriginal<typeof import("../../../../shared/api")>()), nas }));

import { FolderTree } from "./FolderTree";

MotionGlobalConfig.skipAnimations = true;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const folder = (name: string, parent = HOME): NasFileEntry => ({ name, path: `${parent}/${name}`, kind: "folder", size: 0, modified: "2026-11-10T12:00:00Z", media_type: "" });

let host: HTMLElement;
let root: Root;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  nas.listFiles.mockReset();
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

async function show(listing: (path: string) => Promise<{ path: string; entries: NasFileEntry[] }>) {
  nas.listFiles.mockImplementation(listing);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <FolderTree current={HOME} onOpenFolder={() => undefined} onError={() => undefined} />
      </QueryClientProvider>,
    );
  });
  await settle();
}
async function settle() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
}
const rowOf = (name: string) => [...host.querySelectorAll<HTMLElement>("[role=treeitem]")].find((row) => row.getAttribute("data-tree-id")!.endsWith(`/${name}`))!;
const nested = () => host.querySelectorAll(".tree-elbow").length;
const chevron = (row: HTMLElement) => row.querySelector("[aria-hidden]:not(svg):not(.tree-elbow):not(.tree-guide)") as HTMLElement;

describe("the folder tree", () => {
  it("opening a folder with no folders inside adds no nested row and drops its chevron", async () => {
    await show(async (path) => ({ path, entries: path === HOME ? [folder("empty"), folder("full")] : path.endsWith("/full") ? [folder("inner", `${HOME}/full`)] : [] }));
    const before = nested();
    await act(async () => rowOf("empty").click());
    await settle();
    expect(nested()).toBe(before);
    expect(rowOf("empty").getAttribute("aria-expanded")).toBeNull();
  });

  it("a folder that has folders opens them under an elbow connector", async () => {
    await show(async (path) => ({ path, entries: path === HOME ? [folder("full")] : path.endsWith("/full") ? [folder("inner", `${HOME}/full`)] : [] }));
    const before = nested();
    await act(async () => rowOf("full").click());
    await settle();
    expect(nested()).toBe(before + 1);
    expect(rowOf("inner").getAttribute("aria-level")).toBe("3");
    expect(rowOf("full").getAttribute("aria-expanded")).toBe("true");
    await act(async () => chevron(rowOf("full")).click());
    expect(host.textContent).not.toContain("inner");
  });

  it("shows a quiet listing row while a folder loads, then nothing extra when it is empty", async () => {
    let release: () => void = () => undefined;
    await show(async (path) => {
      if (path.endsWith("/slow")) {
        await new Promise<void>((resolve) => (release = resolve));
        return { path, entries: [] };
      }
      return { path, entries: [folder("slow")] };
    });
    await act(async () => rowOf("slow").click());
    expect(host.textContent).toContain("Listing…");
    await act(async () => release());
    await settle();
    expect(host.textContent).not.toContain("Listing…");
    expect(rowOf("slow").getAttribute("aria-expanded")).toBeNull();
  });
});
