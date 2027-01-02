import type { ToastModule } from "./toasts";

/** A button that answers a prompt; `fill` marks the one the prompt hopes for. A pressed button takes the prompt down. */
export type PromptAction = { label: string; run: () => void; fill?: boolean };

/** A line the prompt lets the person change: `submit` answers null when it took the value (the prompt goes) or the words of why it did not (they show in it, and it stays). */
export type PromptEdit = { value: string; confirmLabel: string; submit: (value: string) => Promise<string | null> | string | null };

/** A question asked in place, under the address bar of the page it is about. It is not a toast: it takes no time out by itself unless `visibleMs` says so. */
export type PromptInput = {
  /** Prompts shown under the same key replace one another. */
  key: string;
  title: string;
  body?: string;
  module?: ToastModule;
  actions?: PromptAction[];
  edit?: PromptEdit;
  /** How long the question stays before it counts as dismissed, in ms. */
  visibleMs?: number;
  /** Runs when the prompt goes without an answer: Escape, a press outside an edit, or its time ran out. */
  onDismiss?: () => void;
  /** Waits while a page has the whole window for an element of its own (a video); a question the page itself is waiting on does not. */
  heldInFullscreen?: boolean;
};

export type Prompt = PromptInput & { id: number; error: string | null };

type Listener = () => void;

let prompts: Prompt[] = [];
let nextId = 1;
const listeners = new Set<Listener>();

function publish(next: Prompt[]): void {
  prompts = next;
  listeners.forEach((listener) => listener());
}

/** Prompts waiting for an answer, oldest first; the newest one that may show is the one on screen. */
export function getPrompts(): Prompt[] {
  return prompts;
}

export function subscribePrompts(listener: Listener): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

export function showPrompt(input: PromptInput): void {
  publish([...prompts.filter((prompt) => prompt.key !== input.key), { ...input, id: nextId++, error: null }]);
}

/** Withdraws the prompt under `key` (the page moved on); `onDismiss` does not run. */
export function closePrompt(key: string): void {
  if (prompts.some((prompt) => prompt.key === key)) {
    publish(prompts.filter((prompt) => prompt.key !== key));
  }
}

function take(id: number): Prompt | undefined {
  const up = prompts.find((prompt) => prompt.id === id);
  if (up !== undefined) {
    publish(prompts.filter((prompt) => prompt.id !== id));
  }
  return up;
}

export function dismissPrompt(id: number): void {
  take(id)?.onDismiss?.();
}

export function pressPrompt(id: number, index: number): void {
  const action = prompts.find((prompt) => prompt.id === id)?.actions?.[index];
  if (action !== undefined) {
    take(id);
    action.run();
  }
}

export async function submitPrompt(id: number, value: string): Promise<void> {
  const edit = prompts.find((prompt) => prompt.id === id)?.edit;
  if (edit === undefined) {
    return;
  }
  const refused = await edit.submit(value);
  if (refused === null) {
    take(id);
    return;
  }
  publish(prompts.map((prompt) => (prompt.id === id ? { ...prompt, error: refused, edit: { ...edit, value } } : prompt)));
}

/** Clear every prompt (tests). */
export function resetPrompts(): void {
  publish([]);
}
