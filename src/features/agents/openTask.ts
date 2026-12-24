import { useQueryClient, type QueryClient } from "@tanstack/react-query";
import { nas } from "../../shared/api";
import type { NasTask } from "../../shared/api/nas";
import { pushToast } from "../../contexts/toasts";
import { setOpenTab } from "../../contexts/webTab";

/** How fresh the task list must be to resolve a click against it, in ms. */
const FRESH_MS = 5_000;

/**
 * Opens a helper task's live view, which is a tab for both kinds: a browser run's page or a terminal helper's shell (`tab://<id>` in the agent's workspace), in the page region like any tab.
 * The task list says which tab a task works in, so it is read first if it is not already held. A task with no tab (asleep, stopped) has nothing to show.
 */
export async function openHelperTask(queryClient: QueryClient, address: string): Promise<void> {
  try {
    const tasks = await queryClient.fetchQuery<NasTask[]>({ queryKey: ["nas", "tasks"], queryFn: () => nas.listTasks(), staleTime: FRESH_MS });
    const tab = tasks.find((task) => task.task === address)?.tab;
    if (tab === undefined) {
      pushToast({ key: "web-task-tab", tone: "info", title: address.startsWith("task/browser/") ? "That helper holds no tab" : "That helper has no shell open" });
      return;
    }
    setOpenTab(tab);
  } catch (error) {
    pushToast({ key: "web-task-tab", tone: "error", title: "Couldn’t open the helper’s tab", body: error instanceof Error ? error.message : String(error) });
  }
}

/** The opener for a component: a helper task's tab by its address. */
export function useOpenTask(): (address: string) => void {
  const queryClient = useQueryClient();
  return (address) => void openHelperTask(queryClient, address);
}
