import { pushToast } from "../../../contexts/toasts";
import { browserEngine } from "../../../shared/desktop/browser";
import { failureWords } from "../data/useWebActions";
import { isMuted, markMuted } from "./store";

/** Mutes a tab's page on this device, or unmutes it. The page keeps playing; only the sound stops. */
export async function toggleMute(tab: string): Promise<void> {
  const next = !isMuted(tab);
  try {
    await browserEngine().setMuted(tab, next);
    markMuted(tab, next);
  } catch (error) {
    pushToast({ key: "web-mute", tone: "error", title: "Couldn’t change the sound", body: failureWords(error) });
  }
}
