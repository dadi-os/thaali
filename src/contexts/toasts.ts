import { ApiError } from "../shared/api/errors";

/** Most toasts on screen at once; a new one past this pushes out the oldest. */
const MAX_TOASTS = 4;

/** `ok` confirms something Ankur did; `info` reports something that happened; `error` reports a failure. */
export type ToastTone = "info" | "error" | "ok";

/** The part of dadi a toast is about; it picks the toast's mark. */
export type ToastModule = "ghar" | "chaavi" | "yaad" | "hath" | "system" | "planner" | "dadi";

/** Where clicking a toast takes you. */
export type ToastTarget =
  /** The agent's chat in the sidebar. */
  | { kind: "chat"; agentId: string }
  /**
   * The log explorer filtered to `service` and the text `q` around `at`, with the line
   * nearest `at` pinned open (none when `q` is empty, which only narrows to the service).
   */
  | { kind: "logs"; service: string; q: string; at: string }
  /** The house page with the device's controls open. */
  | { kind: "ghar"; deviceId: string }
  | { kind: "planner" }
  /** The router dock, open with the draft that did not send. */
  | { kind: "router" };

/** One bottom-right notice: an agent's message, a system failure, or something that happened around the house. */
export type Toast = {
  id: number;
  /** Toasts pushed with the same key fold into one that counts the repeats instead of stacking. */
  key: string;
  tone: ToastTone;
  title: string;
  body: string | null;
  /** How many times this key was pushed while the toast was up. */
  count: number;
  /** When it was last pushed (ms since epoch); a repeat restarts its time on screen. */
  at: number;
  /** Where clicking the toast goes; null makes it a plain notice. */
  target: ToastTarget | null;
  /** The part of dadi it is about; null for a notice that belongs to none. */
  module: ToastModule | null;
  /** Buttons on the toast that answer it, undo it or follow it up; none for a plain notice. */
  actions: ToastAction[];
  /** How long it stays up before it goes by itself, in ms; null for the usual time. A persistent toast ignores it. */
  visibleMs: number | null;
  /** Runs when the toast goes without one of its buttons being pressed: dismissed, or its time ran out. */
  onClose: (() => void) | null;
  /** A line to edit in the toast, with its Confirm button; null for a toast with none. */
  edit: ToastEdit | null;
  /** Stays until Ankur dismisses it: a partial failure or a decision he has to see, not a passing notice. */
  persistent: boolean;
  /** Set once it is on its way out; the Toaster removes it when the exit animation ends. */
  leaving: boolean;
};

/** A line a toast lets the person change: `submit` answers null when it took the value (the toast goes) or the words of why it did not (they show in the toast, which stays). */
export type ToastEdit = { value: string; confirmLabel: string; error: string | null; submit: (value: string) => Promise<string | null> | string | null };

/** A button on a toast: its label and what it does. `fill` marks the one the toast hopes for; the rest are quiet. A pressed button dismisses the toast unless `keep` is set. */
export type ToastAction = { label: string; run: () => void; fill?: boolean; keep?: boolean };

/** What a caller supplies; the store fills in id, count and time. */
export type ToastInput = Pick<Toast, "key" | "tone" | "title"> & {
  body?: string;
  target?: ToastTarget | null;
  /** The part of dadi it is about; read from the key and target when left out. */
  module?: ToastModule;
  /** A button on the toast, such as Undo. */
  action?: ToastAction;
  /** Several buttons, the answers to a question the toast asks. */
  actions?: ToastAction[];
  /** Time on screen in ms instead of the usual. */
  visibleMs?: number;
  /** Runs when the toast goes without a button being pressed. */
  onClose?: () => void;
  /** A line to change in the toast. */
  edit?: Omit<ToastEdit, "error">;
  /** Keep it up until dismissed; only for a partial failure or a decision Ankur has to see. */
  persistent?: boolean;
};

/** A log service's name as the module it belongs to. */
const SERVICE_MODULE: Record<string, ToastModule> = { ghar: "ghar", chaavi: "chaavi", yaad: "yaad", hath: "hath", nas: "system" };

/** The module a toast is about: the one it names, else the one its key starts with, else the one its target points at. */
function moduleOf(input: ToastInput): ToastModule | null {
  if (input.module !== undefined) {
    return input.module;
  }
  for (const module of ["ghar", "chaavi", "planner", "yaad"] as const) {
    if (input.key.startsWith(module)) {
      return module;
    }
  }
  const target = input.target;
  if (target === null || target === undefined) {
    return null;
  }
  switch (target.kind) {
    case "chat":
      return "hath";
    case "ghar":
      return "ghar";
    case "planner":
      return "planner";
    case "router":
      return "dadi";
    case "logs":
      return SERVICE_MODULE[target.service] ?? "system";
  }
}

type Listener = (toasts: Toast[]) => void;

let toasts: Toast[] = [];
let nextId = 1;
const listeners = new Set<Listener>();

function emit(): void {
  for (const listener of listeners) {
    listener(toasts);
  }
}

/** Toasts on screen, oldest first. */
export function getToasts(): Toast[] {
  return toasts;
}

/** Listens for toast changes; returns the unsubscribe function. */
export function subscribeToasts(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** While set, only toasts whose key it passes are shown (a tab is full screen: nothing of the app may be drawn over the page). */
let quiet: ((key: string) => boolean) | null = null;
/** Toasts that asked something while quiet was on, newest per key: shown when it goes off. */
let held: ToastInput[] = [];

/** Whether a toast still means something later: it asks for an answer or was meant to stay. One that only informs would have expired on its own. */
function keeps(input: ToastInput): boolean {
  return input.persistent === true || input.action !== undefined || (input.actions ?? []).length > 0 || input.edit !== undefined;
}

/**
 * Holds toasts back while `passes` is set: a toast whose key it does not pass is kept for later when it asks something (buttons, an edit, or persistent)
 * and dropped when it only informs. `null` lifts it and shows what was kept, oldest first. Toasts already up are left alone.
 */
export function setToastQuiet(passes: ((key: string) => boolean) | null, now: number = Date.now()): void {
  quiet = passes;
  if (passes !== null) {
    return;
  }
  const waiting = held;
  held = [];
  for (const input of waiting) {
    pushToast(input, now);
  }
}

/** Show a toast, or fold it into the one already up under its key (latest text, count + 1, time restarted). */
export function pushToast(input: ToastInput, now: number = Date.now()): void {
  if (quiet !== null && !quiet(input.key)) {
    held = held.filter((waiting) => waiting.key !== input.key);
    if (keeps(input)) {
      held.push(input);
    }
    return;
  }
  const fields = {
    tone: input.tone,
    title: input.title,
    body: input.body ?? null,
    at: now,
    target: input.target ?? null,
    module: moduleOf(input),
    actions: input.actions ?? (input.action === undefined ? [] : [input.action]),
    visibleMs: input.visibleMs ?? null,
    onClose: input.onClose ?? null,
    edit: input.edit === undefined ? null : { ...input.edit, error: null },
    persistent: input.persistent ?? false,
  };
  const existing = toasts.find((t) => t.key === input.key);
  if (existing) {
    toasts = toasts.map((t) => (t === existing ? { ...t, ...fields, count: t.count + 1, leaving: false } : t));
  } else {
    toasts = [...toasts, { id: nextId++, key: input.key, count: 1, leaving: false, ...fields }].slice(-MAX_TOASTS);
  }
  emit();
}

/**
 * Where a failure's own log line is: the service's line for the request id when a service
 * answered with an error. Null when no service answered (a network failure, or a failure
 * in the app itself), since then there is no server line to show.
 */
export function failureTarget(err: unknown): ToastTarget | null {
  return err instanceof ApiError ? { kind: "logs", service: err.service, q: err.requestId, at: err.at } : null;
}

/** Dismisses the toast pushed under `key`, if it is still up or held back; its `onClose` does not run. */
export function dismissToastKey(key: string): void {
  held = held.filter((waiting) => waiting.key !== key);
  const up = toasts.find((t) => t.key === key && !t.leaving);
  if (up !== undefined) {
    dismissToast(up.id);
  }
}

/** The toast goes without an answer: dismissed, or its time ran out. Its `onClose` runs once. */
export function closeToast(id: number): void {
  const up = toasts.find((t) => t.id === id && !t.leaving);
  if (up === undefined) {
    return;
  }
  dismissToast(id);
  up.onClose?.();
}

/** Press button `index` of a toast: it runs, and the toast is dismissed unless the button keeps it. */
export function pressToast(id: number, index: number): void {
  const up = toasts.find((t) => t.id === id && !t.leaving);
  const action = up?.actions[index];
  if (up === undefined || action === undefined) {
    return;
  }
  if (action.keep !== true) {
    dismissToast(id);
  }
  action.run();
}

/** Confirms the edited line of a toast: its value goes to `submit`, and the toast goes when it was taken, or shows why not. */
export async function submitToast(id: number, value: string): Promise<void> {
  const up = toasts.find((t) => t.id === id && !t.leaving);
  if (up === undefined || up.edit === null) {
    return;
  }
  const refused = await up.edit.submit(value);
  if (refused === null) {
    dismissToast(id);
    return;
  }
  toasts = toasts.map((t) => (t.id === id && t.edit !== null ? { ...t, edit: { ...t.edit, value, error: refused } } : t));
  emit();
}

/** Start a toast's exit: it stays up, marked leaving, until {@link removeToast}. */
export function dismissToast(id: number): void {
  if (!toasts.some((t) => t.id === id && !t.leaving)) {
    return;
  }
  toasts = toasts.map((t) => (t.id === id ? { ...t, leaving: true } : t));
  emit();
}

/** Take a toast off screen once its exit animation has played. */
export function removeToast(id: number): void {
  if (!toasts.some((t) => t.id === id)) {
    return;
  }
  toasts = toasts.filter((t) => t.id !== id);
  emit();
}

/** Clear every toast (tests). */
export function resetToasts(): void {
  toasts = [];
  held = [];
  quiet = null;
  emit();
}
