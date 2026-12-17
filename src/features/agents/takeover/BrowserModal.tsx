import { useCallback } from "react";
import { nas } from "../../../shared/api";
import { TabPicture } from "../../web/viewer/TabPicture";
import { pageAddress } from "../sessions";
import { type BrowserActivity, createBrowserActivity } from "./activity";
import { TakeoverBrowser } from "./parts";
import { failed, TaskFrame, type TaskModalProps, useTakeover } from "./TaskFrame";

/** What a browser task that holds no page in front says, calmly: it is asleep, stopped, or simply has none open. */
function noPageWords(status: TaskModalProps["task"]["status"]): string {
  if (status === "asleep") {
    return "This helper is asleep and holds no tab. It wakes when its agent gives it something to do.";
  }
  return status === "stopped" ? "This helper was stopped and holds no tab." : "This helper has no page in front.";
}

/** The browser's modal: its front tab, read-only until Ankur takes over, then driven with the pointer, the wheel and the keys. */
export function BrowserModal(props: TaskModalProps) {
  const { task, resource } = props;
  const { control, state, requestClose } = useTakeover(task, createBrowserActivity);
  const controlling = state === "in-control";
  const onActivity = useCallback((activity: BrowserActivity) => void control.record(activity), [control]);
  const navigate = async (action: "back" | "reload") => {
    control.record({ type: "key", name: action === "back" ? "Back" : "Reload" });
    try {
      await nas.web.navigate(resource!, { action });
    } catch (err) {
      failed("The browser did not navigate", err);
    }
  };
  return (
    <TaskFrame {...props} state={state} onTakeover={() => void control.takeOver()} onReturn={() => void control.handBack()} onClose={requestClose}>
      <TakeoverBrowser url={pageAddress(task.active_url)} task={task.task} controlling={controlling && resource !== undefined} onBack={() => void navigate("back")} onReload={() => void navigate("reload")}>
        {resource === undefined ? (
          <div className="flex size-full items-center justify-center px-6 text-center text-[13px] text-ink-muted">{noPageWords(task.status)}</div>
        ) : (
          <TabPicture tabId={resource} driving={controlling} onActivity={onActivity} />
        )}
      </TakeoverBrowser>
    </TaskFrame>
  );
}
