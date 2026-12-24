import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { LINK_DRAG_TYPE } from "../../../../shared/interaction/linkDrag";
import { fileMarkdownLink } from "../../../../shared/lib/content/fileLink";

/** Makes a selection dragged out of the editor carry a link to the file and the lines it covers (`file:///…#L40-L52`), which the composer inserts where it is dropped; elsewhere the text drags as usual. */
export function selectionLink(path: string): Extension {
  return EditorView.domEventHandlers({
    dragstart(event, view) {
      const { from, to, empty } = view.state.selection.main;
      if (!empty && event.dataTransfer !== null) {
        const doc = view.state.doc;
        event.dataTransfer.setData(LINK_DRAG_TYPE, fileMarkdownLink(path, false, { from: doc.lineAt(from).number, to: doc.lineAt(to).number }));
      }
      return false;
    },
  });
}
