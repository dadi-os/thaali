import type { QueryClient } from "@tanstack/react-query";
import type { NasWebDownload, NasWebFieldFocus, NasWebPrompt, NasWebPromptClosed, NasWebPromptEvent, NasWebTabMeta } from "../../../types/nas";
import { publishTabMeta } from "./tabMeta";
import { WEB_DOWNLOADS_KEY, webFieldKey, webPromptsKey } from "./keys";

/** The Nas events a tab's viewer follows besides its state. */
export type TabEvent = NasWebPromptEvent | NasWebPromptClosed | NasWebDownload | NasWebFieldFocus | NasWebTabMeta;

/** Whether `event` is one of the events {@link reduceTabEvent} takes. */
export function isTabEvent(event: unknown): event is TabEvent {
  const type = typeof event === "object" && event !== null ? (event as { type?: unknown }).type : undefined;
  return type === "tab_prompt" || type === "tab_prompt_closed" || type === "tab_download" || type === "tab_field_focus" || type === "tab_meta";
}

/** A prompt raised: added after the ones already waiting, once (an event seen again after a refetch does not double it). */
export function addPrompt(prompts: readonly NasWebPrompt[], prompt: NasWebPrompt): NasWebPrompt[] {
  return prompts.some((held) => held.id === prompt.id) ? [...prompts] : [...prompts, prompt];
}

/** A prompt gone, whoever closed it. */
export function removePrompt(prompts: readonly NasWebPrompt[], id: string): NasWebPrompt[] {
  return prompts.filter((held) => held.id !== id);
}

/** A download's newest report replaces its earlier ones; a finished or failed download is not overwritten by a late progress event. */
export function applyDownload(downloads: readonly NasWebDownload[], event: NasWebDownload): NasWebDownload[] {
  const held = downloads.find((download) => download.id === event.id);
  if (held !== undefined && (held.state === "done" || held.state === "failed") && event.state !== "done" && event.state !== "failed") {
    return [...downloads];
  }
  return held === undefined ? [...downloads, event] : downloads.map((download) => (download.id === event.id ? event : download));
}

/** Apply a tab event to the cache: prompts and downloads change their lists in place, a focused field replaces the tab's last, and `tab_meta` goes to the open viewer instead of the cache. Returns whether the event was one of these. */
export function reduceTabEvent(queryClient: QueryClient, event: unknown): boolean {
  if (!isTabEvent(event)) {
    return false;
  }
  switch (event.type) {
    case "tab_prompt":
      queryClient.setQueryData<NasWebPrompt[]>(webPromptsKey(event.tab), (held) => addPrompt(held ?? [], event.prompt));
      break;
    case "tab_prompt_closed":
      queryClient.setQueryData<NasWebPrompt[]>(webPromptsKey(event.tab), (held) => removePrompt(held ?? [], event.id));
      break;
    case "tab_download":
      queryClient.setQueryData<NasWebDownload[]>(WEB_DOWNLOADS_KEY, (held) => applyDownload(held ?? [], event));
      break;
    case "tab_field_focus":
      queryClient.setQueryData<NasWebFieldFocus>(webFieldKey(event.tab), event);
      break;
    case "tab_meta":
      publishTabMeta(event);
      break;
  }
  return true;
}
