import { useEffect } from "react";
import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { CHAAVI_URL, GHAR_URL, YAAD_URL, isMeshOnline, nasLink, transport } from "../api";
import { logLine } from "../lib/log";
import { clearWarning, setWarning } from "../../contexts/health";
import type { ToastModule } from "../../contexts/toasts";
import { useConnection } from "./useConnection";
import { followLink } from "../../features/web/data/linkFeed";

const INITIAL_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 30_000;
/**
 * A dropped stream lights a warning only once it has kept failing this long between retries (about half
 * a minute of drops) while the mesh itself is up; shorter blips, like a flaky Wi-Fi, are only
 * logged, and a mesh that is down is the reconnecting light's to say.
 */
const TOAST_AFTER_MS = 15_000;
/** Changes that land within this window refetch once, so a burst of writes costs one round trip. */
const COALESCE_MS = 300;

/** A service whose event stream at `path` says "changed", and the React Query keys that hold its data. */
export type LiveSource = {
  name: string;
  baseUrl: string;
  path: string;
  keys: ReadonlyArray<readonly string[]>;
  /** Queries read again only when the stream (re)opens, because their events carry what changed and are applied by `handle`. */
  openKeys?: ReadonlyArray<readonly string[]>;
  /** Takes an event it understands and applies it itself; returns true when it did, so the event does not also refetch `keys`. */
  handle?: (queryClient: QueryClient, event: unknown) => boolean;
  /** Runs each time the stream (re)opens, for what follows the events outside the query cache. */
  onOpen?: () => void;
};

const LIVE_SOURCES: readonly LiveSource[] = [
  { name: "yaad", baseUrl: YAAD_URL, path: "/events", keys: [["yaad"]] },
  { name: "chaavi", baseUrl: CHAAVI_URL, path: "/v1/events", keys: [["chaavi"]] },
  { name: "ghar", baseUrl: GHAR_URL, path: "/changes", keys: [["ghar"]] },
];

/**
 * Follow one service's event stream: every event refetches that service's active
 * queries. The stream has no replay and a suspended phone drops it silently, so each
 * (re)open and each return to a visible window refetches too. A drop that keeps failing lights a warning; it reopens
 * with backoff (doubling up to MAX_BACKOFF_MS, reset once a stream has lived that long).
 */
export function follow(source: LiveSource, queryClient: QueryClient): () => void {
  let stopStream: (() => void) | null = null;
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  let coalesceTimer: ReturnType<typeof setTimeout> | null = null;
  let backoff = INITIAL_BACKOFF_MS;
  let disposed = false;
  const light = `live_stream:${source.name}`;

  const refetch = (keys: ReadonlyArray<readonly string[]> = source.keys) => {
    for (const queryKey of keys) {
      void queryClient.invalidateQueries({ queryKey });
    }
  };

  const onChange = () => {
    if (coalesceTimer === null) {
      coalesceTimer = setTimeout(() => {
        coalesceTimer = null;
        refetch();
      }, COALESCE_MS);
    }
  };

  const open = () => {
    stopStream?.();
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    refetch([...source.keys, ...(source.openKeys ?? [])]);
    source.onOpen?.();
    const openedAt = Date.now();
    stopStream = transport.stream({
      baseUrl: source.baseUrl,
      path: source.path,
      onOpen: () => clearWarning(light),
      onEvent: (data) => {
        if (source.handle?.(queryClient, data) !== true) {
          onChange();
        }
      },
      onClose: () => {
        if (disposed) {
          return;
        }
        if (Date.now() - openedAt > MAX_BACKOFF_MS) {
          backoff = INITIAL_BACKOFF_MS;
        }
        const delay = backoff;
        backoff = Math.min(backoff * 2, MAX_BACKOFF_MS);
        const reason = `${source.name} event stream closed; retrying in ${Math.round(delay / 1000)}s`;
        logLine("warn", reason, "live_stream_closed");
        if (delay >= TOAST_AFTER_MS && transport.connectionState() === "connected") {
          setWarning({
            key: light,
            tone: "error",
            module: source.name === "nas" ? "system" : (source.name as ToastModule),
            label: `${source.name[0]!.toUpperCase()}${source.name.slice(1)} not live`,
            detail: reason,
            target: { kind: "logs", service: source.name, q: "", at: new Date().toISOString() },
          });
        }
        reconnectTimer = setTimeout(open, delay);
      },
    });
  };

  const onVisibility = () => {
    if (document.visibilityState === "visible") {
      open();
    }
  };

  open();
  document.addEventListener("visibilitychange", onVisibility);
  return () => {
    disposed = true;
    clearWarning(light);
    document.removeEventListener("visibilitychange", onVisibility);
    stopStream?.();
    if (reconnectTimer !== null) {
      clearTimeout(reconnectTimer);
    }
    if (coalesceTimer !== null) {
      clearTimeout(coalesceTimer);
    }
  };
}

/**
 * Keep service data fresh from the services instead of polling: while the mesh is online, each
 * source in LIVE_SOURCES refetches its queries when its service reports a change, and Nas is
 * followed over this device's sync link (`followLink`), which is checked at once whenever the
 * window is shown or focused again or the network returns. Nas's status, clients and logs are
 * live readings the System page polls while it is open.
 */
export function useLiveQueries(): void {
  const queryClient = useQueryClient();
  const { state } = useConnection();
  const online = isMeshOnline(state);

  useEffect(() => {
    if (!online) {
      return;
    }
    const stops = LIVE_SOURCES.map((source) => follow(source, queryClient));
    stops.push(followLink(nasLink, queryClient, () => transport.connectionState() === "connected"));
    nasLink.start();
    const check = () => (document.visibilityState === "visible" ? nasLink.check() : undefined);
    const leave = () => nasLink.stop(true);
    document.addEventListener("visibilitychange", check);
    window.addEventListener("focus", check);
    window.addEventListener("online", check);
    window.addEventListener("pagehide", leave);
    return () => {
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("focus", check);
      window.removeEventListener("online", check);
      window.removeEventListener("pagehide", leave);
      nasLink.stop(false);
      for (const stop of stops) {
        stop();
      }
    };
  }, [online, queryClient]);
}
