/** Copy text to the system clipboard and read it back. */

import { isTauriRuntime } from "./runtime";

/**
 * Write `text` to the clipboard.
 * Tauri uses the clipboard plugin; the browser uses `navigator.clipboard`.
 * Failures propagate — callers must surface them.
 */
export async function copyText(text: string): Promise<void> {
  if (isTauriRuntime()) {
    const { writeText } = await import("@tauri-apps/plugin-clipboard-manager");
    await writeText(text);
    return;
  }
  await navigator.clipboard.writeText(text);
}

/**
 * Write `html` with `text` as its plain alternative, so a paste into a spreadsheet or a document takes the richer form and a
 * plain field the text. Tauri uses the clipboard plugin; the browser writes both types at once. Failures propagate.
 */
export async function copyRich(text: string, html: string): Promise<void> {
  if (isTauriRuntime()) {
    const { writeHtml } = await import("@tauri-apps/plugin-clipboard-manager");
    await writeHtml(html, text);
    return;
  }
  await navigator.clipboard.write([new ClipboardItem({ "text/plain": new Blob([text], { type: "text/plain" }), "text/html": new Blob([html], { type: "text/html" }) })]);
}

/**
 * Read the clipboard's text, which a secret's clearing timer compares with what it copied.
 * Tauri uses the clipboard plugin; the browser uses `navigator.clipboard`. Failures propagate.
 */
export async function readText(): Promise<string> {
  if (isTauriRuntime()) {
    const { readText: read } = await import("@tauri-apps/plugin-clipboard-manager");
    return read();
  }
  return navigator.clipboard.readText();
}
