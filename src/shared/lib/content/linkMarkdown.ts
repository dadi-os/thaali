import { agentHref } from "./agentLink";
import { tabHref } from "./tabLink";

/** A link's text with the brackets and backslashes that would end it early escaped. */
export function escapeLabel(label: string): string {
  return label.replace(/[\\[\]]/g, "\\$&");
}

/** The Markdown link `[label](target)`. Files have their own, `fileMarkdownLink`, which also names the line range. */
export function markdownLink(label: string, target: string): string {
  return `[${escapeLabel(label)}](${target})`;
}

/** The link to an agent's thread: its name as the text. */
export function agentMarkdown(id: string, name: string): string {
  return markdownLink(name, agentHref(id));
}

/** The link to a tab of any kind: its title as the text. */
export function tabMarkdown(id: string, title: string): string {
  return markdownLink(title, tabHref(id));
}
