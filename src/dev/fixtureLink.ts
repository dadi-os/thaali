import { ApiError } from "../shared/api/errors";
import type { LinkChange, LinkDial } from "../shared/api/nas/link";
import type { Transport } from "../shared/api/transport";

type Method = "POST" | "PATCH" | "DELETE";
type Op = { id: string; kind: string; target?: string; workspace?: string; pane?: string; body?: unknown };

/** The route each op kind is on Nas's REST surface, which is what the fixtures (and a real Nas behind the `/__nas` proxy) answer. */
function routeOf(op: Op): [Method, string] | null {
  const target = encodeURIComponent(op.target ?? "");
  const workspace = encodeURIComponent(op.workspace ?? "");
  switch (op.kind) {
    case "create":
      return ["POST", `/web/workspaces/${workspace}/tabs`];
    case "patch":
    case "move":
      return ["PATCH", `/web/tabs/${target}`];
    case "local":
      return ["PATCH", `/web/tabs/${target}/local`];
    case "become":
      return ["POST", `/web/tabs/${target}/become`];
    case "opened":
      return ["POST", `/web/tabs/${target}/opened`];
    case "unload":
      return ["POST", `/web/tabs/${target}/freeze`];
    case "close":
      return ["POST", `/web/tabs/${target}/close`];
    case "delete":
      return ["DELETE", `/web/tabs/${target}`];
    case "newWorkspace":
      return ["POST", "/web/workspaces"];
    case "workspace":
      return ["PATCH", `/web/workspaces/${target}`];
    case "deleteWorkspace":
      return ["DELETE", `/web/workspaces/${target}`];
    case "newFolder":
      return ["POST", `/web/workspaces/${workspace}/folders`];
    case "folder":
      return ["PATCH", `/web/folders/${target}`];
    case "deleteFolder":
      return ["DELETE", `/web/folders/${target}`];
    case "compose":
      return ["POST", "/web/compose"];
    case "addPane":
      return ["POST", `/web/tabs/${target}/panes`];
    case "removePane":
      return ["DELETE", `/web/tabs/${target}/panes/${encodeURIComponent(op.pane ?? "")}`];
    default:
      return null;
  }
}

/**
 * The dev server's stand-in for the sync link, which has no box to dial: it speaks the link's frames over the fixture transport's requests and event stream. The tree is read with `GET /web/tree`, the
 * stream's patch events become commits and its `tab_state` a state frame, and an op is the request its kind is on the REST surface, answered after a fresh snapshot so its effect is held by the ack.
 */
export function fixtureLinkDial(transport: Transport, baseUrl: string): LinkDial {
  return (_query, handlers) => {
    let over = false;
    let rev = 0;
    let parts: LinkChange[] = [];
    let stopEvents: (() => void) | null = null;
    let work: Promise<unknown> = Promise.resolve();
    const snapshot = async () => {
      const tree = await transport.request<{ rev: number }>({ baseUrl, path: "/web/tree?v=4", method: "GET" });
      if (!over) {
        rev = tree.rev;
        handlers.onFrame({ type: "snapshot", rev, tree });
      }
    };
    const end = (error: unknown) => {
      if (!over) {
        over = true;
        stopEvents?.();
        handlers.onClose(error instanceof ApiError ? { code: 0, reason: "refused", status: error.status, body: error.message } : { code: 0, reason: String(error) });
      }
    };
    const onEvent = (event: unknown) => {
      if (over || typeof event !== "object" || event === null) {
        return;
      }
      const e = event as { type?: string; rev?: number; part?: number; parts?: number };
      if (typeof e.part === "number") {
        const { rev: _rev, part: _part, parts: _parts, ...change } = e;
        parts.push(change as LinkChange);
        if (e.part >= (e.parts ?? 1)) {
          rev = e.rev ?? rev;
          handlers.onFrame({ type: "commit", rev, changes: parts });
          parts = [];
        }
      } else if (e.type === "tab_state") {
        handlers.onFrame({ type: "state", state: event });
      } else if (e.type === "web_changed") {
        if ((e.rev ?? 0) > rev) {
          work = work.then(snapshot).catch(end);
        }
      } else {
        handlers.onFrame({ type: "event", event });
      }
    };
    void transport
      .request<{ rev: number }>({ baseUrl, path: "/web/tree?v=4", method: "GET" })
      .then((tree) => {
        if (over) {
          return;
        }
        rev = tree.rev;
        handlers.onOpen();
        handlers.onFrame({ type: "welcome", boot: "fixtures", rev, heartbeat_ms: 10_000, resumed: false });
        handlers.onFrame({ type: "snapshot", rev, tree });
        stopEvents = transport.stream({ baseUrl, path: "/events?v=4", onEvent, onClose: () => end("the event stream closed") });
      })
      .catch(end);
    const apply = async (op: Op) => {
      const route = routeOf(op);
      try {
        if (route === null) {
          throw new ApiError(`HTTP 400: ${JSON.stringify({ error: { type: "invalid_request", message: `unknown op kind ${op.kind}` } })}`, baseUrl, op.id, 400);
        }
        const result = await transport.request<unknown>({ baseUrl, path: route[1], method: route[0], body: op.body });
        await snapshot();
        handlers.onFrame({ type: "ack", id: op.id, result });
      } catch (error) {
        const refused = error instanceof ApiError ? /"type"\s*:\s*"([a-z_]+)"[\s\S]*?"message"\s*:\s*"([^"]*)"/.exec(error.message) : null;
        handlers.onFrame({ type: "nack", id: op.id, status: error instanceof ApiError ? error.status : 502, code: refused?.[1] ?? "internal", message: refused?.[2] ?? String(error) });
      }
    };
    return {
      send: (frames) => {
        for (const text of frames) {
          const frame = JSON.parse(text) as { type: string; t?: number } & Op;
          if (frame.type === "ping") {
            queueMicrotask(() => (over ? undefined : handlers.onFrame({ type: "pong", t: frame.t })));
          } else if (frame.type === "op") {
            work = work.then(() => (over ? undefined : apply(frame)));
          }
        }
      },
      close: () => {
        over = true;
        stopEvents?.();
      },
    };
  };
}
