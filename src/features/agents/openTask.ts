import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { nas } from "../../../shared/api";
import type { NasTask } from "../../../shared/api/nas";
import { pushToast } from "../../../contexts/toasts";
import { setTakeover } from "../../../contexts/takeover";
import { setOpenTab } from "../../../contexts/webTab";

/** How fresh the task list must be to resolve a click against it, in ms. */
const FRESH_MS = 5_000;

/**
 * Opens a helper task's live view: a browser run's agent tab in the page region (the same surface as any tab), a terminal's modal. The task list says which tab a run works in, so it
 * is read first if it is not already held.
 */
export async function openHelperTask(queryClient: QueryClient, address: string): Promise<void> {
  if (!address.startsWith("task/browser/")) {
    setTakeover(address);
    return;
  }
  try {
    const tasks = await queryClient.fetchQuery<NasTask[]>({ queryKey: ["nas", "tasks"], queryFn: () => nas.listTasks(), staleTime: FRESH_MS });
    const tab = tasks.find((task) => task.task === address)?.tab;
    if (tab === undefined) {
      pushToast({ key: "web-task-tab", tone: "info", title: "That helper holds no tab" });
      return;
    }
    setOpenTab(tab);
  } catch (error) {
    pushToast({ key: "web-task-tab", tone: "error", title: "Couldn’t open the helper’s tab", body: error instanceof Error ? error.message : String(error) });
  }
}

/** The opener for a component: a helper task's live view by its address. */
export function useOpenTask(): (address: string) => void {
  const queryClient = useQueryClient();
  return (address) => void openHelperTask(queryClient, address);
}
