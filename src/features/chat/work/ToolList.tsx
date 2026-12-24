import { useState } from "react";
import { Icon } from "../../../shared/ui/Icon";
import type { AgentTool } from "../../agents/sessions";
import { toolAction, toolLines } from "./ToolStack";

/** How many tools the open card lists before the rest fold behind "Show N more". */
export const TOOL_LIST_ROWS = 4;

/** The list's heading: what it holds, in the fewest words. */
export function toolListTitle(tools: AgentTool[]): string {
  const tabs = tools.some((tool) => tool.kind === "browser");
  const terminals = tools.some((tool) => tool.kind === "terminal");
  return tabs && terminals ? "Tabs and terminals" : tabs ? "Tabs" : "Terminals";
}

/** Props of {@link ToolList}. */
export type ToolListProps = {
  /** The agent's browser tabs and terminals, most recently steered first. Nothing is drawn for none. */
  tools: AgentTool[];
  /** Opens a tool: its tab in the page region, or its terminal's modal. */
  onOpen: (tool: AgentTool) => void;
  /** The time the rows' ages are measured from. */
  now?: number;
};

/**
 * The agent's browser tabs and terminals in the status pill's open card, under its status: the stack's icons written out, one row
 * each in the stack's order with its name as a link and, quieter at the row's end, its state and where it is. A press anywhere
 * on a row opens the tab or the terminal. An idle one has a faint icon. Past {@link TOOL_LIST_ROWS} the rest wait behind
 * "Show N more", so a busy agent's list never pushes its work out of the card.
 */
export function ToolList({ tools, onOpen, now = Date.now() }: ToolListProps) {
  const [all, setAll] = useState(false);
  if (tools.length === 0) {
    return null;
  }
  const rows = all || tools.length <= TOOL_LIST_ROWS + 1 ? tools : tools.slice(0, TOOL_LIST_ROWS);
  const hidden = tools.length - rows.length;
  return (
    <section data-tool-list aria-label={toolListTitle(tools)} className="work-status">
      <div className="work-status__head">
        <span>{toolListTitle(tools)}</span>
        <span className="tabular-nums">{tools.length}</span>
      </div>
      <ul className="tool-rows">
        {rows.map((tool) => {
          const lines = toolLines(tool, now);
          return (
            <li key={tool.key}>
              <button type="button" className="tool-row" title={`${toolAction(tool)}: ${lines.name}`} onClick={() => onOpen(tool)}>
                <span className="tool-row__icon" style={tool.active ? undefined : { opacity: 0.45 }}>
                  <Icon name={tool.kind} size={13} />
                </span>
                <span className="tool-row__name">
                  <span className="chat-link">{lines.name}</span>
                </span>
                <span className="work-status__detail">{lines.facts}</span>
              </button>
            </li>
          );
        })}
      </ul>
      {hidden === 0 ? null : (
        <button type="button" className="tool-rows__more ui-trans" onClick={() => setAll(true)}>
          Show {hidden} more
        </button>
      )}
    </section>
  );
}
