import { useQuery } from "@tanstack/react-query";
import { ApiError } from "../../../shared/api/errors";
import { isMeshOnline, nas } from "../../../shared/api";
import { useConnection } from "../../../shared/hooks/useConnection";
import { useModuleState } from "../../../shared/hooks/useModuleState";
import { statKey } from "../../../shared/components/Files/Explorer";

/** What a path is on the box right now, as the tab shows it: its stat, or why there is none. The stat is read again whenever `fs_changed` names the path and whenever the event stream reopens. */
export function useEntry(path: string) {
  const { state: connection } = useConnection();
  const query = useQuery({ queryKey: statKey(path), queryFn: () => nas.statFile(path), enabled: isMeshOnline(connection), retry: false });
  const state = useModuleState(query, () => false);
  const status = query.error instanceof ApiError ? query.error.status : null;
  return { query, state, gone: status === 404, forbidden: status === 403 };
}
