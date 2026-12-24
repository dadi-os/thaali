import { clearWarning, setWarning } from "../../../contexts/health";
import { logLine } from "../../../shared/lib/log";

const WORDS: Record<string, string> = {
  sync_key_mismatch: "The Chaavi item “dadi-browser-sync” was changed or replaced, so what was saved can’t be read. Sign-ins stay on this device only.",
  sync_too_large: "A workspace holds more cookies and site data than Nas keeps.",
  chaavi_unreachable: "Chaavi isn’t answering.",
  nas_unreachable: "Nas isn’t answering.",
};

/** What is wrong with each workspace's sign-in sync, newest last. */
const failing = new Map<string, string>();

function light(): void {
  const words = [...failing.values()].pop();
  if (words === undefined) {
    clearWarning("web-sync");
    return;
  }
  setWarning({ key: "web-sync", tone: "error", module: "dadi", label: "Sign-ins not syncing", detail: words, target: { kind: "logs", service: "nas", q: "", at: new Date().toISOString() } });
}

/**
 * Lights the warning for sign-in sync. Only a failure Ankur can act on is shown: the box being offline at start, or a refusal about a workspace, is
 * background noise that the log already holds.
 */
export function syncProblem(workspace: string, code: string): void {
  const words = WORDS[code];
  if (words === undefined) {
    logLine("info", `sign-in sync: ${code}`);
    return;
  }
  failing.delete(workspace);
  failing.set(workspace, words);
  light();
}

/** A pull or push of the workspace's sign-ins went through: its problem is over. */
export function syncRecovered(workspace: string): void {
  if (failing.delete(workspace)) {
    light();
  }
}
