import { hath } from "../../api";
import { copyRich, copyText } from "../../desktop/clipboard";
import { tidyActions, type ActionList } from "../../interaction/actions";
import { requestReply } from "../../../contexts/reply";
import { plainText } from "./format";
import { applyThreadRead, getChatState, seqToMark, type ChatMessage, type Conversation } from "../../../contexts/chat";

/** What a conversation's actions need from the surface that shows it. */
export type ConversationActionDeps = {
  /** Messages to you the conversation holds unread: Mark as read is offered only then. */
  unread: number;
  /** The agent works or waits, so there is something to stop: Stop agent is offered only then. */
  stoppable: boolean;
  /** Open the conversation's thread in the rail. */
  onOpenThread: () => void;
  /** Open the agent's details popover. */
  onShowDetails: () => void;
  /** Open the agent in the Hath page. */
  onOpenInHath: () => void;
  /** Ask to stop the agent; the surface confirms before it stops. */
  onStop: () => void;
};

/** What a surface that draws a conversation (a Now tile, a rail row) is handed for its menu: it adds its own Open thread and the details anchored to itself. */
export type SurfaceActionDeps = Omit<ConversationActionDeps, "onOpenThread" | "onShowDetails">;

/** Mark a conversation read through its newest confirmed message, as opening it would; a thread not yet loaded is asked for its newest message first. */
async function markRead(agentId: string): Promise<void> {
  const state = getChatState();
  const held = seqToMark(state.threads[agentId] ?? [], state.readSeq[agentId]);
  const seq = held ?? Math.max(-1, ...(await hath.listMessages(agentId, { limit: 1 })).messages.map((m) => m.seq));
  if (seq < 0) {
    throw new Error("This thread has no messages to mark read.");
  }
  const mark = await hath.markThreadRead(agentId, seq);
  applyThreadRead(mark.agent_id, mark.read_seq, mark.unread);
}

/**
 * The actions on a conversation, declared once for the right-click menu of its Now tile and its rail row: open its thread,
 * the agent's details, the agent in Hath; mark it read while it holds unread replies; stop it while it works; copy its name.
 */
export function conversationActions(conversation: Conversation, deps: ConversationActionDeps): ActionList {
  return tidyActions([
    { id: "conversation.open", label: "Open thread", icon: "chevron", run: deps.onOpenThread },
    { id: "conversation.details", label: "Agent details", icon: "info", run: deps.onShowDetails },
    { id: "conversation.hath", label: "Open in Hath", icon: "graph", run: deps.onOpenInHath },
    "separator",
    ...(deps.unread > 0 ? [{ id: "conversation.read", label: "Mark as read", icon: "check" as const, run: () => markRead(conversation.agent_id) }] : []),
    ...(deps.stoppable ? [{ id: "conversation.stop", label: "Stop agent", icon: "power" as const, destructive: true, run: deps.onStop }] : []),
    "separator",
    { id: "conversation.copy-name", label: "Copy agent name", icon: "copy", run: () => copyText(conversation.agent_name) },
  ]);
}

/** A rendered table as tab-separated rows (cells' text, tabs and line breaks flattened) and as its HTML. */
export function tableCopy(table: HTMLTableElement): { tsv: string; html: string } {
  const cell = (el: Element) => (el.textContent ?? "").replace(/[\t\r\n]+/g, " ").trim();
  const tsv = [...table.rows].map((row) => [...row.cells].map(cell).join("\t")).join("\n");
  return { tsv, html: table.outerHTML };
}

/**
 * The actions on a message, declared once for its right-click menu: Reply, Copy text (as it reads) and Copy markdown (its
 * source). Right-clicking inside a code block puts Copy code (that block's exact source, no fences) first, and inside a table
 * Copy table (tab-separated text and HTML, so it pastes into a spreadsheet or a document); selected text is offered as Copy
 * selection above all of them by the menu itself.
 */
export function messageActions(message: ChatMessage, target: Element | null = null): ActionList {
  const empty = message.content ? undefined : "This message has no text";
  const code = target?.closest("[data-code-source]")?.getAttribute("data-code-source") ?? null;
  const table = target?.closest("table") ?? null;
  const part: ActionList = [
    ...(code === null ? [] : [{ id: "message.copy-code", label: "Copy code", icon: "code" as const, run: () => copyText(code) }]),
    ...(table === null
      ? []
      : [
          {
            id: "message.copy-table",
            label: "Copy table",
            icon: "grid" as const,
            run: () => {
              const { tsv, html } = tableCopy(table);
              return copyRich(tsv, html);
            },
          },
        ]),
  ];
  return [
    ...part,
    ...(part.length === 0 ? [] : ["separator" as const]),
    { id: "message.reply", label: "Reply", icon: "reply", disabledReason: empty, run: () => requestReply(message) },
    "separator",
    { id: "message.copy", label: "Copy text", icon: "copy", disabledReason: empty, run: () => copyText(plainText(message.content)) },
    { id: "message.copy-markdown", label: "Copy markdown", icon: "doc", disabledReason: empty, run: () => copyText(message.content) },
  ];
}

/** What the + menu's sources do: open the camera, the device's file picker, or the box's files to link from. */
export type AttachActionDeps = {
  onCamera: () => void;
  onUpload: () => void;
  onLinkFromBox: () => void;
};

/**
 * The + menu of a composer (a thread's and Talk to Dadi's), in Khisso's order: a photo from the device's camera and files from
 * the device upload to this month's Inbox and are sent as file:// links; Link from box links what is already there.
 */
export function attachActions(deps: AttachActionDeps): ActionList {
  return [
    { id: "attach.camera", label: "Take a photo", icon: "camera", run: deps.onCamera },
    { id: "attach.upload", label: "Upload from this device…", icon: "clip", run: deps.onUpload },
    { id: "attach.box", label: "Link from box…", icon: "link", run: deps.onLinkFromBox },
  ];
}
