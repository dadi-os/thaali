import { describe, expect, it } from "vitest";
import type { WorkToolCall } from "../../../types/hath";
import { callLink, targetLink } from "./links";

const AGENTS = new Set(["finance-specialist", "career-manager"]);
const call = (name: string, input: unknown, result?: string, isError = false): Pick<WorkToolCall, "name" | "input" | "result"> => ({
  name,
  input,
  result: result === undefined ? null : { content: result, is_error: isError, truncated: false, chars: result.length },
});
const link = (name: string, input: unknown, result?: string, isError = false) => callLink(call(name, input, result, isError), AGENTS, "finance-specialist");

describe("callLink", () => {
  it("opens the tab a browser steer continued, or the one a new steer answered with", () => {
    expect(link("steer_browser", { tab: "t13", message: "Go on" })).toEqual({ kind: "tab", id: "t13" });
    expect(link("steer_browser", { message: "Read the statement" }, '{"tab":"t9"}')).toEqual({ kind: "tab", id: "t9" });
    expect(link("steer_browser", { message: "Read the statement" })).toBeNull();
    expect(link("steer_browser", { message: "Read the statement" }, '{"tab":"t9"}', true)).toBeNull();
    expect(link("steer_browser", {}, '{"tabs":[{"tab":"t9"}]}')).toBeNull();
  });

  it("opens the terminal a steer or a stop names, by address or bare id, and the one a new steer started", () => {
    expect(link("steer_terminal", { id: "task/terminal/c5728f", message: "Next" })).toEqual({ kind: "task", address: "task/terminal/c5728f" });
    expect(link("steer_terminal", { id: "c5728f", message: "Next" })).toEqual({ kind: "task", address: "task/terminal/c5728f" });
    expect(link("steer_terminal", { message: "Build it" }, '{"id":"task/terminal/9a"}')).toEqual({ kind: "task", address: "task/terminal/9a" });
    expect(link("stop_task", { id: "task/terminal/9a" })).toEqual({ kind: "task", address: "task/terminal/9a" });
    expect(link("steer_terminal", { message: "Build it" }, "not json")).toBeNull();
    expect(link("stop_task", { id: "task/browser/3f" })).toBeNull();
  });

  it("opens a file or folder under the dadi home, and nothing outside it", () => {
    expect(link("read_file", { path: "/var/home/ankur/Documents/a b.md" })).toEqual({ kind: "file", path: "/var/home/ankur/Documents/a b.md" });
    expect(link("write_file", { path: "/var/home/ankur/Projects/x/", content: "" })).toEqual({ kind: "file", path: "/var/home/ankur/Projects/x" });
    expect(link("edit_file", { file_path: "/var/home/ankur/notes.md" })).toEqual({ kind: "file", path: "/var/home/ankur/notes.md" });
    expect(link("read_file", { path: "/etc/passwd" })).toBeNull();
    expect(link("read_file", { path: "/var/home/ankur/../root/x" })).toBeNull();
    expect(link("read_file", { path: "~/finance/budget.md" })).toBeNull();
    expect(link("read_file", { path: "/var/home/ankurpole/x" })).toBeNull();
  });

  it("opens the thread of another agent it addresses, never its own, Ankur's or an unknown one", () => {
    expect(link("send_message", { to: "career-manager", content: "Done" })).toEqual({ kind: "agent", agentId: "career-manager" });
    expect(link("get_messages", { agent_id: "career-manager" })).toEqual({ kind: "agent", agentId: "career-manager" });
    expect(link("send_message", { to_agent_id: "career-manager", content: "x" })).toEqual({ kind: "agent", agentId: "career-manager" });
    expect(link("send_message", { to: "ankur", content: "Done" })).toBeNull();
    expect(link("get_logs", { agent_id: "finance-specialist" })).toBeNull();
    expect(link("send_message", { to: "retired-agent", content: "x" })).toBeNull();
  });

  it("opens a fetched public page, and nothing for a call that points nowhere", () => {
    expect(link("web_fetch", { url: "https://example.com/a" })).toEqual({ kind: "web", url: "https://example.com/a" });
    expect(link("web_fetch", { url: "file:///etc/passwd" })).toBeNull();
    expect(link("web_search", { query: "pending transaction" })).toBeNull();
    expect(link("recall_memory", { query: "career-manager" })).toBeNull();
    expect(link("set_reminder", "not an object")).toBeNull();
  });
});

describe("targetLink", () => {
  it("opens the agent's thread or the helper task's live view", () => {
    expect(targetLink({ kind: "agent", agent_id: "career-manager" })).toEqual({ kind: "agent", agentId: "career-manager" });
    expect(targetLink({ kind: "helper", task: "task/browser/3f", helper: "browser", status: "working", host: "chase.com" })).toEqual({ kind: "task", address: "task/browser/3f" });
  });
});
