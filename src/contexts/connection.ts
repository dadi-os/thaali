import type { ConnectionState } from "../shared/api/transport";
import { transport, usingMesh } from "../shared/api";
import { logLine } from "../shared/lib/log";
import { clearWarning, setWarning } from "./health";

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
    const before = state;
    state = next;
    for (const listener of listeners) {
      listener(state);
    }
    if (!usingMesh) {
      return;
    }
    if (next === "connected" && link !== "off") {
      publishLink("connected");
    } else if (next === "disconnected" && (before === "connected" || before === "reconnecting") && link === "connected" && !needsProvisioningNow()) {
      void startAttempt(false);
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

/**
 * Where this device stands with dadi, whatever carries it. A launch starts `checking` (a quick look at whether the tunnel is
 * already up, not an attempt) and goes to `connected`, or to `disconnected` (stopped: the power button and Forget show);
 * pressing power runs a `connecting` attempt that ends `connected` or `failed` (a toast says so, then it reads like
 * `disconnected`); `off` is a power-off on purpose, remembered across launches. This one store is what the shell, onboarding and
 * the tray read, so another way of reaching dadi (a system VPN) only has to drive it through {@link publishLink} and a {@link LinkDriver}.
 */
export type LinkState = "checking" | "connected" | "disconnected" | "connecting" | "failed" | "off";

/** What a way of reaching dadi provides. The mesh transport is the only one today. */
export type LinkDriver = {
  /** Whether the tunnel is up right now: a quick status read, never an attempt. */
  check: () => Promise<boolean>;
  /** Brings the link up; rejects while it cannot. `refresh` re-establishes a path that still claims to be up. */
  join: (refresh: boolean) => Promise<void>;
  /** Takes the link down. */
  leave: () => Promise<void>;
};

/** How long the launch's status check may take before the tunnel counts as down. */
export const CHECK_MS = 3_000;
/** How long one attempt to join runs, retrying inside it, before the link reads `failed`. */
export const ATTEMPT_MS = 20_000;
/** First wait between tries inside an attempt, doubled up to {@link RETRY_MAX_MS}. */
const RETRY_MS = 1_000;
const RETRY_MAX_MS = 5_000;
/** Where an explicit power-off is remembered. */
const OFF_KEY = "thaali.powerOff";

type MeshJoin = {
  needsProvisioningKey?: () => boolean;
  tunnelUp?: () => Promise<boolean>;
  connect: (override?: undefined, refresh?: boolean) => Promise<void>;
};

const meshDriver: LinkDriver = {
  check: async () => (await (transport as MeshJoin).tunnelUp?.()) ?? false,
  join: (refresh) => (transport as MeshJoin).connect(undefined, refresh),
  leave: () => transport.disconnect(),
};
let driver: LinkDriver = meshDriver;

let link: LinkState = "checking";
const linkListeners = new Set<() => void>();
let attemptId = 0;
let wakeAttempt: (() => void) | null = null;

/** The current link state. */
export function getLinkState(): LinkState {
  return link;
}

/** Listens for link changes; returns the unsubscribe function. */
export function subscribeLink(listener: () => void): () => void {
  linkListeners.add(listener);
  return () => {
    linkListeners.delete(listener);
  };
}

/** Sets the link state. The mesh code below and any other driver report through this; the gallery uses it to show each state. */
export function publishLink(next: LinkState): void {
  if (link === next) {
    return;
  }
  link = next;
  if (next === "failed") {
    setWarning({ key: "link_failed", tone: "error", module: "dadi", label: "Can’t connect", detail: "Unable to establish a connection to dadi." });
  } else {
    clearWarning("link_failed");
  }
  for (const listener of linkListeners) {
    listener();
  }
}

/** Replaces the driver, for another way of reaching dadi. */
export function setLinkDriver(next: LinkDriver): void {
  driver = next;
}

function needsProvisioningNow(): boolean {
  return (transport as MeshJoin).needsProvisioningKey?.() ?? false;
}

function savedOff(): boolean {
  try {
    return localStorage.getItem(OFF_KEY) === "1";
  } catch {
    return false;
  }
}

function saveOff(off: boolean): void {
  try {
    if (off) {
      localStorage.setItem(OFF_KEY, "1");
    } else {
      localStorage.removeItem(OFF_KEY);
    }
  } catch (err) {
    logLine("warn", `could not remember power state: ${err instanceof Error ? err.message : String(err)}`, "power_state_unsaved");
  }
}

/**
 * On launch: read this device's saved setup code (retrying while the file cannot be read), then either stay off (it was
 * powered off on purpose) or try to join dadi. Nothing waits on the user; an unprovisioned device shows onboarding's setup card.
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
  let wait = RETRY_MS;
  for (;;) {
    try {
      await prepareMesh();
      break;
    } catch (err) {
      logLine("error", `reading the saved setup code failed (retry in ${wait}ms): ${err instanceof Error ? err.message : String(err)}`, "mesh_prepare_failed");
      await new Promise((resolve) => setTimeout(resolve, wait));
      wait = Math.min(wait * 2, RETRY_MAX_MS);
    }
  }
  if (needsProvisioningNow()) {
    return;
  }
  if (savedOff()) {
    publishLink("off");
    return;
  }
  void checkLink();
}

/**
 * The launch's check: is the tunnel already up? If so join at once (nothing to wait for) and read `connected`; if not, stop
 * on `disconnected` with the power button, without trying. A check that does not answer in {@link CHECK_MS} counts as down.
 */
async function checkLink(): Promise<void> {
  attemptId += 1;
  const mine = attemptId;
  publishLink("checking");
  let up = false;
  try {
    up = await Promise.race([driver.check(), new Promise<boolean>((resolve) => setTimeout(() => resolve(false), CHECK_MS))]);
  } catch (err) {
    logLine("warn", `checking the tunnel failed: ${err instanceof Error ? err.message : String(err)}`, "mesh_check_failed");
  }
  if (attemptId !== mine) {
    return;
  }
  if (!up) {
    publishLink("disconnected");
    return;
  }
  try {
    await driver.join(false);
    if (attemptId === mine && link !== "off") {
      publishLink("connected");
    }
  } catch (err) {
    logLine("warn", `joining an up tunnel failed: ${err instanceof Error ? err.message : String(err)}`, "mesh_join_failed");
    if (attemptId === mine) {
      publishLink("disconnected");
    }
  }
}

/**
 * One attempt to join dadi: tries (with a short, growing wait between tries) for {@link ATTEMPT_MS}, then reads `failed`.
 * A join that lands later still connects. Starting a new attempt cancels the one in progress.
 */
async function startAttempt(refresh: boolean): Promise<void> {
  attemptId += 1;
  const mine = attemptId;
  wakeAttempt?.();
  publishLink("connecting");
  const deadline = Date.now() + ATTEMPT_MS;
  setTimeout(() => {
    if (attemptId === mine && link === "connecting") {
      attemptId += 1;
      logLine("warn", "joining dadi did not finish in time", "mesh_attempt_failed");
      publishLink("failed");
    }
  }, ATTEMPT_MS);
  let wait = RETRY_MS;
  let first = true;
  while (attemptId === mine && !needsProvisioningNow()) {
    try {
      await driver.join(refresh && first);
      if (link !== "off") {
        publishLink("connected");
      }
      return;
    } catch (err) {
      logLine("warn", `joining dadi failed (retry in ${wait}ms): ${err instanceof Error ? err.message : String(err)}`, "mesh_join_retry");
    }
    first = false;
    if (attemptId !== mine || Date.now() + wait >= deadline) {
      return;
    }
    await new Promise<void>((resolve) => {
      const pause = setTimeout(resolve, wait);
      wakeAttempt = () => {
        clearTimeout(pause);
        resolve();
      };
    });
    wakeAttempt = null;
    wait = Math.min(wait * 2, RETRY_MAX_MS);
  }
}

/** The power button: clears a remembered power-off and tries to join dadi. */
export function powerOn(): void {
  if (!usingMesh || needsProvisioningNow()) {
    return;
  }
  saveOff(false);
  void startAttempt(false);
}

/** The power button when connected, and the tray's Disconnect: leaves dadi and stays off across launches until powered on. */
export async function powerOff(): Promise<void> {
  ensureSubscribed();
  saveOff(true);
  attemptId += 1;
  wakeAttempt?.();
  publishLink("off");
  try {
    await driver.leave();
  } catch (err) {
    // The screen already reads off; a failed leave must not surface as an unhandled rejection.
    logLine("error", `taking the link down failed: ${err instanceof Error ? err.message : String(err)}`, "mesh_leave_failed");
  }
}

/**
 * A fresh request to join dadi, from the dadi mark: whatever attempt is running is cut short, a remembered power-off is
 * cleared, and a path that tailscaled still reports as running is taken down and up again (the device's tunnel can go stale
 * after the box restarts).
 */
export function requestReconnect(): void {
  if (!usingMesh || needsProvisioningNow() || link === "connected") {
    return;
  }
  saveOff(false);
  void startAttempt(true);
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
  saveOff(false);
  publishLink("connecting");
}
