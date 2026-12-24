// @vitest-environment happy-dom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ApiError } from "../../../shared/api/errors";
import type { NasWebTree } from "../../../types/nas";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const createWorkspace = vi.fn();
const toasts: unknown[] = [];
vi.mock("../../../shared/api", () => ({ nas: { web: { createWorkspace: (...a: unknown[]) => createWorkspace(...a) } } }));
vi.mock("../../../shared/desktop/browser", () => ({ browserEngine: () => ({}), localEngineAvailable: () => false, snapshotCache: { put: async () => undefined, get: async () => null, clear: async () => undefined } }));
vi.mock("../../../contexts/toasts", () => ({ pushToast: (t: unknown) => toasts.push(t), dismissToastKey: () => undefined }));

import { fixtureWorkspace } from "../../../dev/fixtures/web";
import { WEB_TREE_KEY } from "./keys";
import { isPendingWorkspace } from "./newWorkspace";
import { useWebActions, type WebActions } from "./useWebActions";
import { webOutbox } from "./webOutbox";

const tree: NasWebTree = { rev: 1, workspaces: [fixtureWorkspace("w", "W", 0)], folders: [], tabs: [] };
let actions: WebActions;
const client = new QueryClient();
function Probe() {
  actions = useWebActions();
  return null;
}
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const entries = (id: string) => webOutbox.creatingWorkspaces().filter((entry) => entry.workspace.id === id);
const answered = (id: string, name: string) => ({ workspace: fixtureWorkspace(id, name, 1) });

beforeEach(() => {
  createWorkspace.mockReset();
  toasts.length = 0;
  client.setQueryData(WEB_TREE_KEY, tree);
  act(() => createRoot(document.createElement("div")).render(<QueryClientProvider client={client}><Probe /></QueryClientProvider>));
});

describe("creating a workspace", () => {
  it("shows the card at once under a temporary id, then swaps in the box's workspace and tells the sidebar", async () => {
    createWorkspace.mockResolvedValue(answered("w-real", "Taxes"));
    const made = vi.fn();
    const card = actions.createWorkspace("Taxes", made);
    expect(isPendingWorkspace(card.id)).toBe(true);
    expect(card).toMatchObject({ name: "Taxes", order: 1 });
    expect(entries(card.id)).toEqual([{ workspace: card, failed: false }]);
    await act(flush);
    expect(createWorkspace).toHaveBeenCalledWith({ name: "Taxes" });
    expect(made).toHaveBeenCalledWith(card.id, "w-real");
    expect(entries(card.id)).toEqual([]);
    expect(client.getQueryData<NasWebTree>(WEB_TREE_KEY)!.workspaces.map((w) => w.id)).toContain("w-real");
  });

  it("keeps a refused create as a failed card with no toast, and Retry sends it again", async () => {
    createWorkspace.mockRejectedValueOnce(new ApiError("no", "http://nas.dadi", "r", 400)).mockResolvedValue(answered("w-real", "Taxes"));
    const made = vi.fn();
    const card = actions.createWorkspace("Taxes", made);
    await act(flush);
    expect(entries(card.id)).toEqual([{ workspace: card, failed: true }]);
    expect(toasts).toEqual([]);
    webOutbox.retry();
    await act(flush);
    expect(made).toHaveBeenCalledWith(card.id, "w-real");
    expect(entries(card.id)).toEqual([]);
  });

  it("discards a failed create", async () => {
    createWorkspace.mockRejectedValue(new ApiError("no", "http://nas.dadi", "r", 400));
    const card = actions.createWorkspace("Taxes");
    await act(flush);
    expect(entries(card.id)).toHaveLength(1);
    webOutbox.discard(card.id);
    expect(entries(card.id)).toEqual([]);
  });
});
