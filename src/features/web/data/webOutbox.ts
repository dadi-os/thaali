import { nas } from "../../../shared/api";
import { pushToast } from "../../../contexts/toasts";
import { clearWarning, setWarning } from "../../../contexts/health";
import { logLine } from "../../../shared/lib/log";
import { failureWords } from "./failure";
import type { NasWebWorkspace } from "../../../types/nas";
import { Outbox, type OutboxOp } from "./outbox";

/** The workspaces the box has answered for, by the temporary id they were shown under until the queue's `done` reads them. */
export const createdWorkspaces = new Map<string, NasWebWorkspace>();

const send = (op: OutboxOp): Promise<unknown> => {
  switch (op.kind) {
    case "delete":
      return nas.web.deleteTab(op.id);
    case "close":
      return nas.web.closeTab(op.id);
    case "patch":
      return nas.web.patchTab(op.id, op.body);
    case "local":
      return nas.web.patchLocal(op.id, op.body);
    case "create":
      return nas.web.createTab(op.workspace, op.body as Parameters<typeof nas.web.createTab>[1]);
    case "become":
      return nas.web.become(op.id, op.body);
    case "opened":
      return nas.web.opened(op.id);
    case "newWorkspace":
      return nas.web.createWorkspace(op.body).then((made) => void createdWorkspaces.set(op.id, made.workspace));
    case "newFolder":
      return nas.web.createFolder(op.workspace, op.body);
    case "folder":
      return nas.web.patchFolder(op.id, op.body as { name?: string; order?: number });
    case "workspace":
      return nas.web.patchWorkspace(op.id, op.body as { name?: string; order?: number });
  }
};

/** The one queue of the browser sidebar's changes that are applied on screen first and reach Nas after (see {@link Outbox}). */
export const webOutbox = new Outbox({
  send,
  sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  storage: { getItem: (key) => (typeof localStorage === "undefined" ? null : localStorage.getItem(key)), setItem: (key, value) => (typeof localStorage === "undefined" ? undefined : localStorage.setItem(key, value)) },
  reconnecting: () => {
    logLine("warn", "web changes are waiting for the box; retrying", "web_outbox_retry");
    setWarning({ key: "web-outbox", tone: "info", module: "system", label: "Changes waiting", detail: "The box isn’t answering. Your tab and workspace changes are kept and will reach it." });
  },
  settled: () => clearWarning("web-outbox"),
  dropped: (label, error) => logLine("error", `web change dropped: ${label}: ${failureWords(error)}`, "web_outbox_dropped"),
  failed: (label, error, retry) => {
    const reason = failureWords(error);
    clearWarning("web-outbox");
    logLine("error", `web change failed: ${label}: ${reason}`, "web_outbox_failed");
    pushToast({ key: `web-outbox:${label}`, tone: "error", title: `Couldn’t ${label}`, body: reason, action: { label: "Retry", run: retry } });
  },
});
