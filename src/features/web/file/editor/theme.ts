import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorView } from "@codemirror/view";
import { tags } from "@lezer/highlight";

/** The editor's look: the app's own tokens (so light and dark follow the theme), a calm gutter, and code colored with the palette's few inks rather than a rainbow. */
export const editorTheme = EditorView.theme({
  "&": { height: "100%", color: "var(--ink)", backgroundColor: "transparent", fontSize: "13px" },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": { fontFamily: "var(--font-mono, ui-monospace, SFMono-Regular, Menlo, monospace)", lineHeight: "1.7", overflow: "auto" },
  ".cm-content": { padding: "14px 0 40px", caretColor: "var(--sage-deep)" },
  ".cm-line": { padding: "0 24px 0 12px" },
  ".cm-gutters": { backgroundColor: "transparent", color: "var(--ink-ghost)", border: "none", paddingLeft: "4px" },
  ".cm-foldGutter .cm-gutterElement": { width: "18px", textAlign: "center", cursor: "default" },
  ".cm-foldGutter .cm-gutterElement:hover": { color: "var(--ink)" },
  ".cm-lineNumbers .cm-gutterElement": { padding: "0 10px 0 4px", minWidth: "2.6rem" },
  ".cm-activeLine": { backgroundColor: "var(--hl-hover)" },
  ".cm-activeLineGutter": { backgroundColor: "transparent", color: "var(--ink-muted)" },
  ".cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground": { backgroundColor: "var(--sage-active)" },
  ".cm-cursor": { borderLeftColor: "var(--sage-deep)" },
  ".cm-foldPlaceholder": { backgroundColor: "var(--sage-fill)", border: "none", color: "var(--ink-muted)" },
  ".cm-panels": { backgroundColor: "var(--bone-raised)", color: "var(--ink)", borderTop: "1px solid var(--rule)" },
  ".cm-searchMatch": { backgroundColor: "var(--due-fill)" },
  ".cm-searchMatch-selected": { backgroundColor: "var(--due-line)" },
  ".cm-panel input, .cm-panel button": { fontSize: "12.5px" },
  ".cm-changedLine": { backgroundColor: "var(--sage-fill)" },
  ".cm-deletedChunk": { backgroundColor: "var(--error-fill)", padding: "0" },
  ".cm-deletedChunk .cm-line": { color: "var(--error)" },
  ".cm-insertedLine": { backgroundColor: "var(--sage-fill)" },
  ".cm-deletedLine": { backgroundColor: "var(--error-fill)" },
  ".cm-changedText": { backgroundColor: "var(--sage-active)", textDecoration: "none" },
  ".cm-insertedLine ins, .cm-deletedLine del, ins.cm-insertedLine, del.cm-deletedLine": { textDecoration: "none" },
  ".cm-chunkButtons": { display: "none" },
  ".cm-guided": { backgroundImage: "repeating-linear-gradient(to right, var(--rule) 0 1px, transparent 1px var(--guide))", backgroundSize: "var(--guides) 100%", backgroundRepeat: "no-repeat", backgroundPosition: "12px 0" },
  // The hover card is the menu's sheet (`.menu-panel`); what is in it is `.code-hover__*` in shell.css.
  ".cm-tooltip.cm-tooltip-hover": { backgroundColor: "var(--menu-ground)", border: "1px solid var(--glass-border)", borderRadius: "10px", boxShadow: "var(--shadow-card), 0 6px 18px -8px rgb(44 48 42 / 0.14)", overflow: "hidden" },
  ".cm-code-hover": { maxWidth: "min(520px, 70vw)", maxHeight: "260px", overflow: "auto", overscrollBehavior: "contain", padding: "5px 0", fontFamily: "var(--font-sans)", color: "var(--ink)" },
  // With Cmd (Ctrl elsewhere) held in a file the box can be asked about, a press on a symbol goes to its definition.
  "&.cm-leading .cm-content": { cursor: "pointer" },
  ".cm-matchingBracket": { backgroundColor: "var(--sage-fill)", outline: "1px solid var(--sage-line)" },
});

/** The editor's syntax colors as classes, for code drawn outside an editor (see `highlight.ts`). */
export const highlight = HighlightStyle.define([
  { tag: [tags.keyword, tags.operatorKeyword, tags.modifier], color: "var(--sage-deep)", fontWeight: "600" },
  { tag: [tags.string, tags.special(tags.string), tags.regexp], color: "var(--due-ink)" },
  { tag: [tags.number, tags.bool, tags.null, tags.atom], color: "var(--tide-ink)" },
  { tag: [tags.comment, tags.docComment], color: "var(--ink-faint)", fontStyle: "italic" },
  { tag: [tags.function(tags.variableName), tags.function(tags.propertyName), tags.className, tags.typeName], color: "var(--tide-ink)" },
  { tag: [tags.heading, tags.strong], fontWeight: "700" },
  { tag: tags.emphasis, fontStyle: "italic" },
  { tag: [tags.link, tags.url], color: "var(--tide-ink)", textDecoration: "underline" },
  { tag: [tags.meta, tags.punctuation, tags.bracket], color: "var(--ink-muted)" },
  { tag: tags.invalid, color: "var(--error)" },
]);

/** The syntax colors, as one extension. */
export const syntaxTheme = syntaxHighlighting(highlight);
