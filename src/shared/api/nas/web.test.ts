import { describe, expect, it } from "vitest";
import type { Transport } from "../transport";
import { createWebClient, type WebLink } from "./web";

/** A client over a transport that records each request and the stream it opens. */
function recording() {
  const requests: Array<{ path: string; method?: string; body?: unknown }> = [];
  const streams: string[] = [];
  const transport = {
    request: async (request: { path: string; method?: string; body?: unknown }) => {
      requests.push(request);
      return undefined;
    },
    openStream: async (request: { path: string }) => {
      streams.push(request.path);
      return new ReadableStream<Uint8Array>();
    },
    mediaUrl: (request: { path: string }) => request.path,
  } as unknown as Transport;
  const ops: Array<{ kind: string; fields: unknown }> = [];
  const link = {
    op: async (kind: string, fields: unknown) => {
      ops.push({ kind, fields });
      return undefined;
    },
  } as unknown as WebLink;
  return { client: createWebClient(transport, "http://nas.dadi", link), requests, streams, ops };
}

describe("interrupt", () => {
  it("posts to the run's own route, taking the id from the tab's driving address", async () => {
    const { client, requests } = recording();
    await client.interrupt("task/browser/9d41c7a2");
    expect(requests).toEqual([expect.objectContaining({ path: "/tasks/browser/9d41c7a2/interrupt", method: "POST" })]);
  });

  it("takes any task kind, a terminal helper's included, and refuses what is not a task address", async () => {
    const { client, requests } = recording();
    await client.interrupt("task/terminal/c5728f");
    expect(requests).toEqual([expect.objectContaining({ path: "/tasks/terminal/c5728f/interrupt", method: "POST" })]);
    expect(() => client.interrupt("c5728f")).toThrow("not a task address");
  });
});

describe("stream", () => {
  it("asks for the browser-wide width, and there is no viewport call to make first", async () => {
    const { client, streams } = recording();
    await client.openStream("t1", new AbortController().signal);
    expect(streams[0]).toMatch(/^\/web\/tabs\/t1\/stream\?width=1920&kbps=\d+$/);
    expect("setViewport" in client).toBe(false);
  });
});

describe("changes to the tree", () => {
  it("go up the link as ops and make no request, a running shell ended only when told to", async () => {
    const { client, requests, ops } = recording();
    await client.become("t 1", { kind: "web", url: "https://docs.fernway.example/" });
    await client.become("t2", { kind: "terminal", cwd: "/var/home/ankur" }, true);
    await client.createTab("w-1", { id: "t-000000a1", url: "https://a.example/" });
    await client.unloadTerminal("t3");
    expect(requests).toEqual([]);
    expect(ops).toEqual([
      { kind: "become", fields: { target: "t 1", body: { kind: "web", url: "https://docs.fernway.example/" } } },
      { kind: "become", fields: { target: "t2", body: { kind: "terminal", cwd: "/var/home/ankur", end_running: true } } },
      { kind: "create", fields: { workspace: "w-1", body: { id: "t-000000a1", url: "https://a.example/" } } },
      { kind: "unload", fields: { target: "t3" } },
    ]);
  });
});
