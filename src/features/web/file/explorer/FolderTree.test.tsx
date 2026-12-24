// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MotionGlobalConfig } from "motion/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { NasFileEntry } from "../../../../types/nas";

const HOME = "/var/home/dadi";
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
const rowOf = (name: string) => [...host.querySelectorAll<HTMLElement>("[data-tree-path]")].find((row) => row.getAttribute("data-tree-path")!.endsWith(`/${name}`))!;
const indents = () => host.querySelectorAll(".border-l.border-rule").length;

describe("the folder tree", () => {
  it("opening a folder with no folders inside adds no indented gap and drops its chevron", async () => {
    await show(async (path) => ({ path, entries: path === HOME ? [folder("empty"), folder("full")] : path.endsWith("/full") ? [folder("inner", `${HOME}/full`)] : [] }));
    const before = indents();
    await act(async () => rowOf("empty").querySelector<HTMLElement>("button[aria-current]")!.click());
    await settle();
    expect(indents()).toBe(before);
    expect(rowOf("empty").querySelector("button[aria-expanded]")).toBeNull();
  });

  it("a folder that has folders opens them under a connector", async () => {
    await show(async (path) => ({ path, entries: path === HOME ? [folder("full")] : path.endsWith("/full") ? [folder("inner", `${HOME}/full`)] : [] }));
    const before = indents();
    await act(async () => rowOf("full").querySelector<HTMLElement>("button[aria-current]")!.click());
    await settle();
    expect(indents()).toBe(before + 1);
    expect(rowOf("inner")).toBeDefined();
  });

  it("shows a quiet skeleton while a folder's listing loads, then nothing extra when it is empty", async () => {
    let release: () => void = () => undefined;
    await show(async (path) => {
      if (path.endsWith("/slow")) {
        await new Promise<void>((resolve) => (release = resolve));
        return { path, entries: [] };
      }
      return { path, entries: [folder("slow")] };
    });
    await act(async () => rowOf("slow").querySelector<HTMLElement>("button[aria-current]")!.click());
    expect(host.querySelector(".sk")).not.toBeNull();
    await act(async () => release());
    await settle();
    expect(host.querySelector(".sk")).toBeNull();
    expect(rowOf("slow").querySelector("button[aria-expanded]")).toBeNull();
  });
});
