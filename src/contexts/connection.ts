import type { ConnectionState } from "../shared/api/transport";
import { transport, usingMesh } from "../shared/api";
import { logLine } from "../shared/lib/log";

type Listener = (state: ConnectionState) => void;

let state: ConnectionState = "disconnected";
const listeners = new Set<Listener>();
let subscribed = false;
let bootstrapped = false;

function ensureSubscribed(): void {
  if (subscribed) {
    return;
  }
  subscribed = true;
  state = transport.connectionState();
  transport.onConnectionChange((next) => {
    state = next;
    for (const listener of listeners) {
      listener(state);
    }
    if (next === "disconnected" && bootstrapped && !joining && !needsProvisioningNow()) {
      void keepJoining();
    }
  });
}

/** The current transport connection state. */
export function getConnectionState(): ConnectionState {
  ensureSubscribed();
  return state;
}

/** Listens for connection state changes; returns the unsubscribe function. */
export function subscribeConnection(listener: Listener): () => void {
  ensureSubscribed();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** First wait between attempts to join dadi, doubled up to {@link CONNECT_RETRY_MAX_MS}. */
const CONNECT_RETRY_MS = 1_000;
const CONNECT_RETRY_MAX_MS = 15_000;

/** Mesh transport surface the connection loop reads and drives. */
type MeshJoin = {
  needsProvisioningKey?: () => boolean;
  connect: (override?: undefined, refresh?: boolean) => Promise<void>;
};

let joining = false;
let wakeJoin: (() => void) | null = null;
let refreshNext = false;

function needsProvisioningNow(): boolean {
  return (transport as MeshJoin).needsProvisioningKey?.() ?? false;
}

/**
 * On launch: read this device's saved setup code (retrying while the file cannot be read), then keep joining dadi
 * until it answers. Nothing here waits on the user: a provisioned device connects by itself, and an unprovisioned
 * one shows onboarding's setup card.
 */
export async function bootstrapMesh(): Promise<void> {
  ensureSubscribed();
  if (bootstrapped) {
    return;
  }
  bootstrapped = true;
  if (!usingMesh) {
    await connectTransport();
    return;
  }
  let wait = CONNECT_RETRY_MS;
  for (;;) {
    try {
      await prepareMesh();
      break;
    } catch (err) {
      logLine("error", `reading the saved setup code failed (retry in ${wait}ms): ${err instanceof Error ? err.message : String(err)}`, "mesh_prepare_failed");
      await new Promise((resolve) => setTimeout(resolve, wait));
      wait = Math.min(wait * 2, CONNECT_RETRY_MAX_MS);
    }
  }
  void keepJoining();
}

/**
 * Joins dadi and, while that does not work, tries again with logged, bounded backoff until it does; it never gives up
 * and never surfaces the attempt as an error. It stops when the device is connected or has no setup code (forgotten).
 * One loop runs at a time.
 */
async function keepJoining(): Promise<void> {
  if (joining || !usingMesh) {
    return;
  }
  joining = true;
  let wait = CONNECT_RETRY_MS;
  try {
    while (!needsProvisioningNow()) {
      const refresh = refreshNext;
      refreshNext = false;
      try {
        await (transport as MeshJoin).connect(undefined, refresh);
        return;
      } catch (err) {
        logLine("warn", `joining dadi failed (retry in ${wait}ms): ${err instanceof Error ? err.message : String(err)}`, "mesh_join_retry");
      }
      await new Promise<void>((resolve) => {
        const timer = setTimeout(resolve, wait);
        wakeJoin = () => {
          clearTimeout(timer);
          resolve();
        };
      });
      wakeJoin = null;
      wait = Math.min(wait * 2, CONNECT_RETRY_MAX_MS);
    }
  } finally {
    joining = false;
    wakeJoin = null;
  }
}

/**
 * A fresh request to join dadi, from the dadi mark: the attempt in progress is cut short and tried again at once, and a
 * path that tailscaled still reports as running is taken down and brought back up (the Mac's tunnel can go stale after
 * the box restarts).
 */
export function requestReconnect(): void {
  if (!usingMesh || needsProvisioningNow()) {
    return;
  }
  refreshNext = true;
  if (wakeJoin !== null) {
    wakeJoin();
    return;
  }
  void keepJoining();
}

/**
 * Reads this device's saved setup code and sets the onboarding flag, without joining.
 * Throws when the credentials file cannot be read; calling it again retries.
 */
export async function prepareMesh(): Promise<void> {
  ensureSubscribed();
  const mesh = transport as {
    prepareProvisioning?: () => Promise<void>;
  };
  if (typeof mesh.prepareProvisioning === "function") {
    await mesh.prepareProvisioning();
  }
}

/** Connects the transport. An unprovisioned device is not an error here: the state shows onboarding. */
export async function connectTransport(): Promise<void> {
  ensureSubscribed();
  const { NotProvisionedError } = await import("../shared/api/errors");
  try {
    await transport.connect();
  } catch (err) {
    if (err instanceof NotProvisionedError) {
      return;
    }
    throw err;
  }
}

/** Disconnects the transport. */
export async function disconnectTransport(): Promise<void> {
  ensureSubscribed();
  await transport.disconnect();
}

/**
 * Forget this device: takes it off dadi and deletes its setup code so onboarding runs
 * again. Desktop only; the browser build has no device identity to forget.
 */
export async function forgetDevice(): Promise<void> {
  ensureSubscribed();
  const mesh = transport as { forget?: () => Promise<void> };
  if (!usingMesh || typeof mesh.forget !== "function") {
    throw new Error("Forget this device is only available in the desktop app.");
  }
  await mesh.forget();
}
