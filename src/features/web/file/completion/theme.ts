import { EditorView } from "@codemirror/view";

/** The completion popup in the editor's own tokens: a quiet raised panel, the chosen row lit as the app's lists light theirs, the typed part of a name in ink. */
export const completionTheme = EditorView.theme({
  ".cm-tooltip.cm-tooltip-autocomplete": {
    backgroundColor: "var(--bone)",
    border: "1px solid var(--glass-border)",
    borderRadius: "8px",
    boxShadow: "var(--shadow-deep)",
    overflow: "hidden",
  },
  ".cm-tooltip-autocomplete > ul": { fontFamily: "var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace)", fontSize: "12.5px", maxHeight: "16em", padding: "4px" },
  ".cm-tooltip-autocomplete > ul > li": { padding: "2px 8px", borderRadius: "5px", color: "var(--ink-muted)", lineHeight: "1.6" },
  ".cm-tooltip-autocomplete > ul > li[aria-selected]": { backgroundColor: "var(--hl-on)", color: "var(--ink)" },
  ".cm-completionMatchedText": { textDecoration: "none", color: "var(--ink)", fontWeight: "600" },
  ".cm-completionDetail": { marginLeft: "1em", color: "var(--ink-ghost)", fontStyle: "normal", fontSize: "11px" },
  ".cm-completionIcon": { display: "none" },
  ".cm-completionInfo": { display: "none" },
});
