// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";

const copyText = vi.hoisted(() => vi.fn(async (_text: string) => undefined));
const copyRich = vi.hoisted(() => vi.fn(async (_text: string, _html: string) => undefined));
vi.mock("../../desktop/clipboard", () => ({ copyText, copyRich, readText: async () => "" }));

import type { Action } from "../../interaction/actions";
import type { ChatMessage } from "../../../contexts/chat";
import { messageActions } from "./actions";

const message = { id: "m1", seq: 1, from_user: false, content: "Here:\n\n```ts\nconst a = 1;\n```\n\n| A | B |\n|---|---|\n| 1 | 2 |", at: "2026-12-01T10:00:00.000Z" } as unknown as ChatMessage;

/** A rendered agent reply with a code block and a table, as the Markdown body draws them. */
function body(): HTMLElement {
  const root = document.createElement("div");
  root.innerHTML = `<p id="para">Here:</p><div class="chat-md__code" data-code-source="const a = 1;"><pre><code><span id="tok">const</span> a = 1;</code></pre></div><div class="chat-md__table"><table><thead><tr><th>A</th><th>B</th></tr></thead><tbody><tr><td id="cell">1</td><td>2</td></tr></tbody></table></div><time id="time">10:00 AM</time>`;
  document.body.append(root);
  return root;
}

const labels = (list: ReturnType<typeof messageActions>) => list.map((entry) => (entry === "separator" ? "—" : entry.label));
const find = (list: ReturnType<typeof messageActions>, id: string) => list.find((entry): entry is Action => entry !== "separator" && entry.id === id)!;

describe("a message's right-click menu", () => {
  it("is Reply, Copy text and Copy markdown on the text, and the same on the time, which it never copies", () => {
    const root = body();
    expect(labels(messageActions(message, root.querySelector("#para")))).toEqual(["Reply", "—", "Copy text", "Copy markdown"]);
    expect(labels(messageActions(message, root.querySelector("#time")))).toEqual(["Reply", "—", "Copy text", "Copy markdown"]);
    root.remove();
  });

  it("puts Copy code first inside a code block, copying the block's exact source", async () => {
    const root = body();
    const list = messageActions(message, root.querySelector("#tok"));
    expect(labels(list)).toEqual(["Copy code", "—", "Reply", "—", "Copy text", "Copy markdown"]);
    await find(list, "message.copy-code").run();
    expect(copyText).toHaveBeenCalledWith("const a = 1;");
    root.remove();
  });

  it("puts Copy table first inside a table, as tab-separated text with its HTML", async () => {
    const root = body();
    const list = messageActions(message, root.querySelector("#cell"));
    expect(labels(list)).toEqual(["Copy table", "—", "Reply", "—", "Copy text", "Copy markdown"]);
    await find(list, "message.copy-table").run();
    expect(copyRich).toHaveBeenCalledWith("A\tB\n1\t2", expect.stringContaining("<table>"));
    root.remove();
  });

  it("copies the Markdown source as it is", async () => {
    await find(messageActions(message, null), "message.copy-markdown").run();
    expect(copyText).toHaveBeenCalledWith(message.content);
  });
});
