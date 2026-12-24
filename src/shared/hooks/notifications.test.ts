// @vitest-environment happy-dom
import { QueryClient } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { HathNotification } from "../../types/hath";

let focused = true;
const native: string[] = [];
let localSend = false;
vi.mock("../desktop/focus", () => ({ windowFocused: () => focused }));
vi.mock("../desktop/notify", () => ({ notifyAgentMessage: async (_id: string, _title: string, text: string) => void native.push(text) }));
vi.mock("../../contexts/presence", async (original) => ({ ...(await original<typeof import("../../contexts/presence")>()), hasLocalSend: () => localSend }));

import { getToasts, resetToasts } from "../../contexts/toasts";
import { announceNotification } from "./useEvents";

const at = "2026-12-23T12:00:00Z";
const client = new QueryClient();
const titles = () => getToasts().map((toast) => toast.title);

describe("Hath's notifications", () => {
  beforeEach(() => {
    resetToasts();
    native.length = 0;
    focused = true;
    localSend = false;
  });

  it("leaves a message to its own toast while focused, and notifies natively while not", () => {
    const message: HathNotification = { type: "notification", kind: "message", id: "a:1", agent_id: "a", seq: 1, text: "hi", at };
    announceNotification(client, message);
    focused = false;
    announceNotification(client, { ...message, id: "a:2", text: "again" });
    expect(titles()).toEqual([]);
    expect(native).toEqual(["again"]);
  });

  it("toasts a failed agent, an unrouted request and a coming plan", () => {
    announceNotification(client, { type: "notification", kind: "agent_error", id: "e", agent_id: "finance", title: "finance", text: "Stopped on an error.", at });
    announceNotification(client, { type: "notification", kind: "route_failed", id: "r", title: "Dadi could not route that", text: "down", at });
    announceNotification(client, { type: "notification", kind: "plan_soon", id: "p", plan_id: "1", starts_at: at, title: "Office hours", text: "Starts in 10 min", at });
    expect(titles()).toEqual(["finance stopped on an error", "Dadi could not route that", "Office hours"]);
  });

  it("says nothing of a route this window sent: the composer does", () => {
    localSend = true;
    announceNotification(client, { type: "notification", kind: "route_failed", id: "r", title: "Dadi could not route that", text: "down", at });
    expect(titles()).toEqual([]);
  });
});
