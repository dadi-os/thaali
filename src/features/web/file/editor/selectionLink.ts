import type { Extension } from "@codemirror/state";
import { EditorView } from "@codemirror/view";
import { carryNative } from "../../../../shared/interaction/drag";
import { baseName, fileMarkdownLink } from "../../../../shared/lib/content/fileLink";

/** Makes a selection dragged out of the editor carry a link to the file and the lines it covers (`file:///…#L40-L52`), which a composer or an agent takes where it is dropped; inside the editor the text drags as usual. */
export function selectionLink(path: string): Extension {
  return EditorView.domEventHandlers({
    dragstart(event, view) {
      const { from, to, empty } = view.state.selection.main;
      if (!empty) {
        const doc = view.state.doc;
        const lines = { from: doc.lineAt(from).number, to: doc.lineAt(to).number };
        const label = `${baseName(path)}:${lines.from}${lines.to === lines.from ? "" : `–${lines.to}`}`;
        carryNative(event, { kind: "link", id: `${path}:${lines.from}-${lines.to}`, label, link: { label, markdown: fileMarkdownLink(path, false, lines) } });
      }
      return false;
    },
  });
}
