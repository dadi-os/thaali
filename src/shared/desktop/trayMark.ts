import { defaultWindowIcon } from "@tauri-apps/api/app";
import { Image } from "@tauri-apps/api/image";
import { TrayIcon } from "@tauri-apps/api/tray";
import unreadMarkUrl from "../../assets/tray-unread.png";
import { isTauriRuntime } from "./runtime";

/** The notification-area icon the native menu installs on Windows (`menu.rs`); macOS and Linux have none. */
const TRAY_ID = "dadi-tray";

let marks: { plain: Image; unread: Image } | null = null;
let shown: boolean | null = null;

async function loadMarks(): Promise<{ plain: Image; unread: Image }> {
  if (marks) {
    return marks;
  }
  const plain = await defaultWindowIcon();
  if (!plain) {
    throw new Error("default window icon is missing for tray");
  }
  const response = await fetch(unreadMarkUrl);
  if (!response.ok) {
    throw new Error(`tray unread mark did not load: HTTP ${response.status}`);
  }
  marks = { plain, unread: await Image.fromBytes(await response.arrayBuffer()) };
  return marks;
}

/** Puts the unread dot on the tray's mark while something is unread, and takes it off when nothing is. Does nothing where there is no tray. */
export async function setTrayUnread(unread: boolean): Promise<void> {
  if (!isTauriRuntime() || unread === shown) {
    return;
  }
  const tray = await TrayIcon.getById(TRAY_ID);
  if (tray === null) {
    return;
  }
  const loaded = await loadMarks();
  await tray.setIcon(unread ? loaded.unread : loaded.plain);
  shown = unread;
}
