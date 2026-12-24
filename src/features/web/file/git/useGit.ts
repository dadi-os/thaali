import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { isMeshOnline, nas } from "../../../../shared/api";
import { useConnection } from "../../../../shared/hooks/useConnection";
import { webErrorType } from "../../../../shared/api/nas/web";
import { indexStatus, type GitIndex } from "./status";

/** The query key under which every git answer is held, so one event refetches them all. */
export const GIT_KEY = ["nas", "git"] as const;

/**
 * What git says about the folder `root` is in, read once per tab and kept current without polling: it is read again when Nas says the repository changed (`git_changed`), when the window is
 * visible again and when the stream reopens. Null while unknown and for a folder in no repository; a busy git is asked again a few times and then left unmarked, and any other failure is
 * left unmarked too, since a mark is never the thing a person came for.
 */
export function useGit(root: string): GitIndex | null {
  const { state } = useConnection();
  const found = useQuery({
    queryKey: [...GIT_KEY, "status", root],
    queryFn: ({ signal }) => nas.gitStatus(root, signal),
    enabled: isMeshOnline(state),
    staleTime: Infinity,
    refetchOnWindowFocus: true,
    retry: (count, error) => webErrorType(error) === "git_busy" && count < 3,
    retryDelay: 1000,
  });
  return useMemo(() => (found.data === undefined || found.data === null ? null : indexStatus(found.data)), [found.data]);
}
