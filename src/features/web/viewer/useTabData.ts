import { useEffect, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { pushToast } from "../../../contexts/toasts";
import { setOpenBoxPath } from "../../../contexts/files";
import { isMeshOnline, nas } from "../../../shared/api";
import { useConnection } from "../../../shared/hooks/useConnection";
import type { NasWebDownload, NasWebFieldFocus, NasWebPrompt } from "../../../types/nas";
import { WEB_DOWNLOADS_KEY, webFieldKey, webPromptsKey } from "../data/keys";

/** The prompts a tab is waiting on, oldest first: read when the viewer opens and after a reconnect, then kept by `tab_prompt` and `tab_prompt_closed`. */
export function usePrompts(tab: string): NasWebPrompt[] {
  const { state } = useConnection();
  const query = useQuery({ queryKey: webPromptsKey(tab), queryFn: async () => (await nas.web.tab(tab)).prompts, enabled: isMeshOnline(state), staleTime: Infinity });
  return query.data ?? [];
}

/** The downloads this tab started, as `tab_download` reported them. */
export function useDownloads(tab: string): NasWebDownload[] {
  const query = useQuery<NasWebDownload[]>({ queryKey: WEB_DOWNLOADS_KEY, queryFn: () => [], enabled: false, initialData: [] });
  return (query.data ?? []).filter((download) => download.tab === tab);
}

/** The last form field the person focused in this tab, which raises a fill offer. */
export function useFieldFocus(tab: string): NasWebFieldFocus | null {
  const query = useQuery<NasWebFieldFocus | null>({ queryKey: webFieldKey(tab), queryFn: () => null, enabled: false, initialData: null });
  return query.data ?? null;
}

/** A toast when a download finishes (with a way to open it from the box) or fails; none for a download that was already finished when the viewer opened. */
export function useDownloadToasts(downloads: NasWebDownload[]): void {
  const seen = useRef(new Map<string, NasWebDownload["state"]>(downloads.map((download) => [download.id, download.state])));
  useEffect(() => {
    for (const download of downloads) {
      if (seen.current.get(download.id) === download.state) {
        continue;
      }
      seen.current.set(download.id, download.state);
      if (download.state === "done" && download.path !== undefined) {
        const path = download.path;
        pushToast({ key: `web-download:${download.id}`, tone: "ok", title: `Saved ${download.name}`, body: "In Inbox/Downloads", action: { label: "Show", run: () => setOpenBoxPath(path) } });
      } else if (download.state === "failed") {
        pushToast({ key: `web-download:${download.id}`, tone: "error", title: `Couldn’t download ${download.name}` });
      }
    }
  }, [downloads]);
}
