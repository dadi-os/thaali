import { TabMark } from "../../../features/web/sidebar/rows";
import { Icon } from "../../ui/Icon";
import type { NasWebTab } from "../../../types/nas";
import type { LinkMark } from "./candidates";

/** A file as the tab mark draws it: the tab mark reads only the kind and the path of a file tab, so a path in the box is drawn by the same code as an open file. */
function pointerTab(path: string): NasWebTab {
  return { id: "", kind: "file", path: `file://${path}`, state: "live" } as NasWebTab;
}

/** The mark at the start of a row that links or opens something: the tab mark for a tab or a file (its page icon or file glyph with the type badge), else one plain glyph. */
export function CandidateMark({ mark, size = 16 }: { mark: LinkMark; size?: number }) {
  switch (mark.kind) {
    case "tab":
      return <TabMark tab={mark.tab} size={size} />;
    case "path":
      return mark.folder ? <Icon name="folder" size={size - 1} /> : <TabMark tab={pointerTab(mark.path)} size={size} />;
    case "agent":
      return <Icon name="user" size={size - 1} />;
    case "web":
      return <Icon name="browser" size={size - 1} />;
    case "command":
      return <Icon name={mark.icon} size={size - 1} />;
  }
}
