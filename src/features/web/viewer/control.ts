import { useEffect, useMemo, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { nas } from "../../../shared/api";
import { pushToast } from "../../../contexts/toasts";
import type { NasWebTab } from "../../../types/nas";
import { createBrowserActivity, type BrowserActivity } from "../../agents/takeover/activity";
import { createControl, type Control, type ControlState } from "../../agents/takeover/control";

/** The helper task that holds a tab, parsed from its address (`task/browser/3f2a91`), or null for a tab nothing operates. */
export function operatorOf(tab: Pick<NasWebTab, "attached">): { kind: "browser"; id: string; address: string; status: string } | null {
  const held = tab.attached[0];
  const match = held === undefined ? null : /^task\/browser\/([^/]+)$/.exec(held.task);
  return held === undefined || match === null ? null : { kind: "browser", id: match[1]!, address: held.task, status: held.status };
}

/** Who may use the page: a tab nothing operates is the person's at once; a tab a helper works in is watched until Takeover pauses the helper, as today's takeover does. */
export type TabControl = {
  /** The page takes input from this viewer. */
  driving: boolean;
  /** Why it does not, in words for the person; null while it does. */
  reason: string | null;
  state: ControlState | "free";
  takeOver: () => void;
  handBack: () => void;
  /** Counts what the person does while in control, for the summary handed back. */
  record: (event: BrowserActivity) => void;
};

/** The control of one tab's viewer: the existing takeover state machine over the task attached to the tab, or none when nothing operates it. */
export function useTabControl(tab: Pick<NasWebTab, "id" | "attached">): TabControl {
  const queryClient = useQueryClient();
  const operator = operatorOf(tab);
  const operatorId = operator?.id ?? null;
  const control: Control<BrowserActivity> | null = useMemo(() => {
    if (operatorId === null) {
      return null;
    }
    const refresh = () => queryClient.invalidateQueries({ queryKey: ["nas", "tasks"] });
    const task = { kind: "browser" as const, id: operatorId };
    return createControl<BrowserActivity>({
      pause: async () => {
        await nas.pauseTask(task);
        await refresh();
      },
      resume: async (summary) => {
        await nas.resumeTask(task, summary);
        await refresh();
      },
      activity: createBrowserActivity(),
      onError: (message, err) => pushToast({ key: "web-takeover", tone: "error", title: message, body: err instanceof Error ? err.message : String(err) }),
    });
  }, [operatorId, queryClient]);
  useEffect(() => () => control?.dispose(), [control]);
  const state = useSyncExternalStore(control?.subscribe ?? NO_SUBSCRIBE, () => control?.getState() ?? "free");
  const driving = state === "free" || state === "in-control";
  const reason = state === "watching" ? "A helper is working in this tab. Take over to use it." : state === "pausing" ? "Pausing the helper" : state === "returning" ? "Handing the tab back" : null;
  return {
    driving,
    reason,
    state,
    takeOver: () => void control?.takeOver(),
    handBack: () => void control?.handBack(),
    record: (event) => {
      control?.record(event);
    },
  };
}

const NO_SUBSCRIBE = () => () => {};
