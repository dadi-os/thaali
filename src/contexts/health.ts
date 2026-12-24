/**
 * The warning lights beside the wordmark: what is wrong with dadi itself right now (a dropped stream, a failed update), lit
 * while it is wrong and put out when it recovers. Not a list of things for Ankur to do, and never an outcome of his own tap.
 */

import type { ToastModule, ToastTarget } from "./toasts";

/** One lit warning. */
export type Warning = {
  /** What is wrong; setting the same key again updates the light in place. */
  key: string;
  /** `error` is red; `info` is something in progress, such as an update downloading. */
  tone: "error" | "info";
  /** The part of dadi it is about, whose mark the light wears. */
  module: ToastModule;
  /** A few words on the light. */
  label: string;
  /** The sentence its popover shows. */
  detail: string;
  /** Where "Open logs" goes; absent when there is no log to open. */
  target?: ToastTarget;
  /** A button in the popover, such as trying an update again. */
  action?: { label: string; run: () => void };
};

let warnings: readonly Warning[] = [];
const listeners = new Set<() => void>();

function set(next: readonly Warning[]): void {
  warnings = next;
  listeners.forEach((listener) => listener());
}

/** Lights a warning, or updates the one already lit under its key. */
export function setWarning(warning: Warning): void {
  const at = warnings.findIndex((lit) => lit.key === warning.key);
  set(at === -1 ? [...warnings, warning] : warnings.map((lit, index) => (index === at ? warning : lit)));
}

/** Puts a warning out. */
export function clearWarning(key: string): void {
  if (warnings.some((lit) => lit.key === key)) {
    set(warnings.filter((lit) => lit.key !== key));
  }
}

/** The lit warnings, oldest first. */
export function getWarnings(): readonly Warning[] {
  return warnings;
}

/** Listens for lights changing; returns the unsubscribe function. */
export function subscribeWarnings(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Puts every light out (tests). */
export function resetWarnings(): void {
  set([]);
}
