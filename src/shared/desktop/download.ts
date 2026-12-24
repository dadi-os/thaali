/** Save a file Ankur downloads from the app. */

import { isTauriRuntime } from "./runtime";

/**
 * Save `blob` as `filename`. Tauri writes it into the Downloads folder (numbering a taken
 * name) and shows it in the file manager; the browser hands it to its own download.
 * Failures propagate — callers must surface them.
 */
export async function saveFile(filename: string, blob: Blob): Promise<void> {
  if (isTauriRuntime()) {
    const { invoke } = await import("@tauri-apps/api/core");
    const name = btoa(String.fromCharCode(...new TextEncoder().encode(filename)));
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const path = await invoke<string>("save_download", bytes, { headers: { filename: name } });
    await revealFile(path);
    return;
  }
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/** Show a file of this computer in its file manager. Desktop only. */
export async function revealFile(path: string): Promise<void> {
  const { revealItemsInDir } = await import("@tauri-apps/plugin-opener");
  await revealItemsInDir(path);
}

/**
 * Open `blob` as `filename` in the computer's default app for that kind of file. Tauri saves it into the Downloads folder (the same
 * click-only command a download uses) and hands the saved path to the system; a browser has no such hand-off, so it downloads the file instead.
 * Failures propagate — callers must surface them.
 */
export async function openWithDefaultApp(filename: string, blob: Blob): Promise<void> {
  if (!isTauriRuntime()) {
    await saveFile(filename, blob);
    return;
  }
  const [{ invoke }, { openPath }] = await Promise.all([import("@tauri-apps/api/core"), import("@tauri-apps/plugin-opener")]);
  const name = btoa(String.fromCharCode(...new TextEncoder().encode(filename)));
  const path = await invoke<string>("save_download", new Uint8Array(await blob.arrayBuffer()), { headers: { filename: name } });
  await openPath(path);
}
