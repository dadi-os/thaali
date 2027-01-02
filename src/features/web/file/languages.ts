import { useQuery, type QueryClient } from "@tanstack/react-query";
import { nas } from "../../../shared/api";
import { baseName } from "../../../shared/lib/content/fileLink";
import type { NasCodeLanguage, NasCodeLanguageEvent, NasCodeLanguages, NasCodeServer } from "../../../types/nas";

/** The box's language support. Under `["nas","files"]`, so it is read again when the event stream reopens, since `code_language` events are not replayed. */
export const CODE_LANGUAGES_KEY = ["nas", "files", "languages"] as const;

/** What the box can be asked about and the servers it runs, kept current by {@link reduceLanguageEvent}. Null from a box without language support; undefined until it has answered. */
export function useCodeLanguages(): NasCodeLanguages | null | undefined {
  return useQuery({ queryKey: CODE_LANGUAGES_KEY, queryFn: ({ signal }) => nas.codeLanguages(signal), staleTime: Infinity }).data;
}

/** The language of the box that `path` is asked about in, by its whole name first and then its extension; null when the box has no server for it. */
export function languageOf(languages: readonly NasCodeLanguage[], path: string): NasCodeLanguage | null {
  const name = baseName(path);
  const dot = name.lastIndexOf(".");
  const ext = dot < 0 ? "" : name.slice(dot).toLowerCase();
  return languages.find((language) => language.filenames.includes(name)) ?? (ext === "" ? null : (languages.find((language) => language.extensions.includes(ext)) ?? null));
}

/** The server that answers for `path` in `language`: the one of the project nearest the file, which is the longest root that holds it. */
export function serverOf(servers: readonly NasCodeServer[], language: string, path: string): NasCodeServer | null {
  let found: NasCodeServer | null = null;
  for (const server of servers) {
    if (server.language === language && (path === server.root || path.startsWith(`${server.root}/`)) && (found === null || server.root.length > found.root.length)) {
      found = server;
    }
  }
  return found;
}

function isLanguageEvent(event: unknown): event is NasCodeLanguageEvent {
  const e = event as Partial<NasCodeLanguageEvent> | null;
  return typeof e === "object" && e !== null && e.type === "code_language" && typeof e.language === "string" && typeof e.root === "string" && typeof e.state === "string";
}

/** Takes a `code_language` event: the server it names takes its new state in the held list, or leaves it when it stopped. Returns whether the event was one. */
export function reduceLanguageEvent(queryClient: QueryClient, event: unknown): boolean {
  if (!isLanguageEvent(event)) {
    return false;
  }
  queryClient.setQueryData<NasCodeLanguages | null>(CODE_LANGUAGES_KEY, (held) => {
    if (held === undefined || held === null) {
      return held;
    }
    const others = held.servers.filter((server) => server.language !== event.language || server.root !== event.root);
    const { type: _type, ...server } = event;
    return { ...held, servers: event.state === "stopped" ? others : [...others, server] };
  });
  return true;
}
