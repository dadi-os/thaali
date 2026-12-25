import { noteSkew } from "../../contexts/skew";
import type { MessageKind, ThreadItem, ThreadMessage, ThreadPage, WorkBlock, WorkEntry } from "../../types/hath";
import type { NasWebFolder, NasWebTab, NasWebTabKind, NasWebTabState, NasWebTree, NasWebWorkspace } from "../../types/nas";

/** A payload whose envelope is not the shape this app was built for: the whole read fails, and the skew banner says to update. */
export class ContractError extends Error {
  constructor(source: string, detail: string) {
    super(`${source} could not be read: ${detail}`);
    this.name = "ContractError";
    noteSkew(source, detail);
  }
}

const MESSAGE_KINDS: ReadonlySet<string> = new Set<MessageKind>(["message", "utterance", "reminder", "helper_result", "tool_result", "watch", "failure"]);
const TAB_STATES: ReadonlySet<string> = new Set<NasWebTabState>(["live", "frozen", "waking", "crashed", "gone"]);
const TAB_KINDS: ReadonlySet<string> = new Set<NasWebTabKind>(["web", "file", "terminal", "session", "new"]);
const TAB_PLACES: ReadonlySet<string> = new Set(["box", "local"]);

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

/** A thread message this app can draw: the fields it reads are there and its kind is one it knows. */
function messageOf(raw: unknown): ThreadMessage | string {
  if (!isRecord(raw) || typeof raw.id !== "string" || typeof raw.seq !== "number" || typeof raw.content !== "string") {
    return "a message without id, seq or content";
  }
  if (typeof raw.kind !== "string" || !MESSAGE_KINDS.has(raw.kind)) {
    return `message kind ${JSON.stringify(raw.kind)}`;
  }
  return raw as unknown as ThreadMessage;
}

function entryOf(raw: unknown, index: number): WorkEntry {
  const at = isRecord(raw) && typeof raw.at === "string" ? raw.at : "";
  const ord = isRecord(raw) && typeof raw.ord === "number" ? raw.ord : index;
  const unsupported = (what: string): WorkEntry => {
    noteSkew("thread", what);
    return { ord, at, type: "unsupported", what };
  };
  if (!isRecord(raw)) {
    return unsupported("a work entry that is not an object");
  }
  if (raw.type === "turn") {
    return Array.isArray(raw.calls) ? (raw as unknown as WorkEntry) : unsupported("a turn without its calls");
  }
  if (raw.type === "failure") {
    return raw as unknown as WorkEntry;
  }
  if (raw.type === "message") {
    const message = messageOf(raw.message);
    return typeof message === "string" ? unsupported(message) : (raw as unknown as WorkEntry);
  }
  return unsupported(`work entry type ${JSON.stringify(raw.type)}`);
}

/**
 * GET /agents/:id/thread, read at the boundary. An unknown work entry becomes a visible `unsupported` entry. A top-level item or
 * message this app cannot place (an unknown type or kind) is left out and noted as skew, which raises the update banner. A page
 * without its envelope throws {@link ContractError}.
 */
export function decodeThreadPage(raw: unknown): ThreadPage {
  if (!isRecord(raw) || !Array.isArray(raw.items) || !(raw.next_before === null || typeof raw.next_before === "string")) {
    throw new ContractError("thread", "the page has no items or cursor");
  }
  const items: ThreadItem[] = [];
  for (const item of raw.items) {
    if (isRecord(item) && item.type === "message") {
      const message = messageOf(item.message);
      if (typeof message === "string") {
        noteSkew("thread", message);
      } else {
        items.push({ type: "message", message });
      }
    } else if (isRecord(item) && item.type === "work" && typeof item.id === "string" && Array.isArray(item.entries)) {
      items.push({ ...(item as unknown as WorkBlock), entries: item.entries.map(entryOf) });
    } else {
      noteSkew("thread", `thread item ${JSON.stringify(isRecord(item) ? item.type : null)}`);
    }
  }
  return { items, next_before: raw.next_before };
}

/** One tab as the box sends it, read at the boundary; null when it has no identity. */
export function tabOf(raw: unknown): NasWebTab | null {
  if (!isRecord(raw) || typeof raw.id !== "string" || typeof raw.workspace_id !== "string") {
    noteSkew("web tree", "a tab without id or workspace");
    return null;
  }
  const state = typeof raw.state === "string" && TAB_STATES.has(raw.state) ? raw.state : "unsupported";
  const where = typeof raw.where === "string" && TAB_PLACES.has(raw.where) ? raw.where : "unsupported";
  const kind = raw.kind === undefined ? "web" : typeof raw.kind === "string" && TAB_KINDS.has(raw.kind) ? raw.kind : "unsupported";
  if (kind === "unsupported") {
    noteSkew("web tree", `tab kind ${JSON.stringify(raw.kind)}`);
  }
  if (state === "unsupported") {
    noteSkew("web tree", `tab state ${JSON.stringify(raw.state)}`);
  }
  if (where === "unsupported") {
    noteSkew("web tree", `tab place ${JSON.stringify(raw.where)}`);
  }
  return { ...(raw as unknown as NasWebTab), kind, state, where } as NasWebTab;
}

/**
 * GET /web/tree, read at the boundary. A tab in a state or place this app does not know stays in the tree marked `unsupported`
 * (the sidebar lists it, the viewer says it cannot show it); a workspace or tab without its identity is left out and noted as
 * skew. A tab with no `kind` is a web tab (a box older than kinds); one with a kind this app does not know is `unsupported` the same way. A tree without its envelope throws {@link ContractError}.
 */
export function decodeWebTree(raw: unknown): NasWebTree {
  if (!isRecord(raw) || typeof raw.rev !== "number" || !Array.isArray(raw.workspaces) || !Array.isArray(raw.tabs)) {
    throw new ContractError("web tree", "the tree has no rev, workspaces or tabs");
  }
  const workspaces = raw.workspaces.filter((workspace): workspace is NasWebWorkspace => {
    const ok = isRecord(workspace) && typeof workspace.id === "string" && typeof workspace.name === "string";
    if (!ok) {
      noteSkew("web tree", "a workspace without id or name");
    }
    return ok;
  });
  // BRIDGE: a box older than tree schema 4 sends no `folders`, which reads as none. Delete the `undefined` case once every box sends them.
  const folders = (raw.folders === undefined ? [] : Array.isArray(raw.folders) ? raw.folders : []).filter((folder): folder is NasWebFolder => {
    const ok = isRecord(folder) && typeof folder.id === "string" && typeof folder.workspace_id === "string" && typeof folder.name === "string";
    if (!ok) {
      noteSkew("web tree", "a folder without id, workspace or name");
    }
    return ok;
  });
  const tabs = raw.tabs.map(tabOf).filter((tab): tab is NasWebTab => tab !== null);
  return { rev: raw.rev, workspaces, folders, tabs };
}
