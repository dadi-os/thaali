import { fetch } from "@tauri-apps/plugin-http";

/** GETs `url` through the desktop HTTP plugin (which reaches only the addresses the capability allows) and reads the JSON body; null for any non-2xx answer. */
export async function getJson(url: string, signal?: AbortSignal): Promise<unknown> {
  const response = await fetch(url, { signal });
  return response.ok ? ((await response.json()) as unknown) : null;
}
