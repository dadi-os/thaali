import type { NasWebGroup, NasWebTab, NasWebTabPatched, NasWebTree, NasWebWorkspace, NasWebWorkspaceCreated } from "../../../types/nas";
import type { Transport } from "../transport";

/** How long a tree call may take before it is reported as unanswered; creating a workspace starts a browser, so writes get longer. */
const READ_TIMEOUT_MS = 15_000;
const WRITE_TIMEOUT_MS = 45_000;

type Method = "GET" | "POST" | "PATCH" | "DELETE";

/** The `error.type` a Nas failure carried (`conflict`, `busy`, `not_found`, `invalid_request`, ...), or null for anything else. */
export function webErrorType(error: unknown): string | null {
  const match = error instanceof Error ? /"type"\s*:\s*"([a-z_]+)"/.exec(error.message) : null;
  return match === null ? null : match[1]!;
}

/** What a PATCH of a tab may carry: pinning and position in place, or `workspace_id` to move it to another profile. */
export type NasWebTabChange = {
  pinned?: boolean;
  /** The tab to sit after among the tabs with the same `pinned`; `""` puts it first. */
  after?: string;
  workspace_id?: string;
};

/**
 * Nas browsing client (`/web/*`): the tree of groups, workspaces and tabs and its mutations. Every call is bounded by a timeout. Frozen-tab
 * waking, navigation, prompts and the stream are other domains of the same prefix and arrive with the viewer.
 */
export function createWebClient(transport: Transport, baseUrl: string) {
  const call = <T>(method: Method, path: string, body?: unknown): Promise<T> => {
    const limit = method === "GET" ? READ_TIMEOUT_MS : WRITE_TIMEOUT_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<never>((_resolve, reject) => {
      timer = setTimeout(() => reject(new Error(`Nas did not answer ${method} ${path} within ${limit / 1000}s`)), limit);
    });
    return Promise.race([transport.request<T>({ baseUrl, path, method, body }), timeout]).finally(() => clearTimeout(timer));
  };
  return {
    /** GET /web/tree — groups, workspaces and tabs at one `rev`. A Nas without browsing answers 404. */
    tree(): Promise<NasWebTree> {
      return call("GET", "/web/tree");
    },

    /** POST /web/groups — a new, empty group. */
    createGroup(name: string): Promise<NasWebGroup> {
      return call("POST", "/web/groups", { name });
    },

    /** PATCH /web/groups/:id — rename, or move to position `order` among the groups. */
    patchGroup(id: string, change: { name?: string; order?: number }): Promise<NasWebGroup> {
      return call("PATCH", `/web/groups/${encodeURIComponent(id)}`, change);
    },

    /** DELETE /web/groups/:id — deletes every workspace in the group, with their tabs, cookies, sign-ins and profile folders. */
    deleteGroup(id: string): Promise<void> {
      return call("DELETE", `/web/groups/${encodeURIComponent(id)}`);
    },

    /** POST /web/workspaces — a new workspace with a fresh, signed-out profile and a first tab. */
    createWorkspace(body: { name: string; group_id?: string | null; url?: string }): Promise<NasWebWorkspaceCreated> {
      return call("POST", "/web/workspaces", body);
    },

    /** PATCH /web/workspaces/:id — rename, move to another group (null for the top level), or to position `order` in the destination. */
    patchWorkspace(id: string, change: { name?: string; group_id?: string | null; order?: number }): Promise<NasWebWorkspace> {
      return call("PATCH", `/web/workspaces/${encodeURIComponent(id)}`, change);
    },

    /** DELETE /web/workspaces/:id — deletes the workspace with its tabs, cookies, sign-ins and profile folder. */
    deleteWorkspace(id: string): Promise<void> {
      return call("DELETE", `/web/workspaces/${encodeURIComponent(id)}`);
    },

    /** POST /web/workspaces/:id/tabs — open a page in the workspace. */
    createTab(workspace: string, body: { url: string; pinned?: boolean; after?: string }): Promise<NasWebTab> {
      return call("POST", `/web/workspaces/${encodeURIComponent(workspace)}/tabs`, body);
    },

    /** PATCH /web/tabs/:id — pin, unpin or reposition a tab in its workspace. */
    patchTab(id: string, change: Omit<NasWebTabChange, "workspace_id">): Promise<NasWebTabPatched> {
      return call("PATCH", `/web/tabs/${encodeURIComponent(id)}`, change);
    },

    /** PATCH /web/tabs/:id with `workspace_id` — reopens the tab in the destination profile under a new id, so the page is signed out. */
    moveTab(id: string, change: NasWebTabChange & { workspace_id: string }): Promise<NasWebTabPatched> {
      return call("PATCH", `/web/tabs/${encodeURIComponent(id)}`, change);
    },

    /** DELETE /web/tabs/:id — close a tab. */
    closeTab(id: string): Promise<void> {
      return call("DELETE", `/web/tabs/${encodeURIComponent(id)}`);
    },
  };
}

/** The web client shape returned by {@link createWebClient}. */
export type WebClient = ReturnType<typeof createWebClient>;
