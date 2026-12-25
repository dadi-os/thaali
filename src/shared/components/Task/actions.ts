import type { ActionList } from "../../interaction/actions";
import { copyText } from "../../desktop/clipboard";

/** The actions on a helper task, declared once for its right-click menu: copy its id. Opening its live screen is a click on the row. */
export function taskActions(id: string): ActionList {
  return [{ id: "task.copy-id", label: "Copy task id", icon: "copy", run: () => copyText(id) }];
}
