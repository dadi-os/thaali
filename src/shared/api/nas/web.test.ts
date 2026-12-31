import { describe, expect, it } from "vitest";
import type { Transport } from "../transport";
import { createWebClient } from "./web";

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
  return { client: createWebClient(transport, "http://nas.dadi"), requests, streams };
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

describe("become", () => {
  it("posts the target, and asks for a running shell to be ended only when told to", async () => {
    const { client, requests } = recording();
    await client.become("t 1", { kind: "web", url: "https://docs.fernway.example/" });
    await client.become("t2", { kind: "terminal", cwd: "/var/home/ankur" }, true);
    expect(requests.map((request) => [request.method, request.path])).toEqual([["POST", "/web/tabs/t%201/become"], ["POST", "/web/tabs/t2/become"]]);
    expect(requests[0]!.body).toEqual({ kind: "web", url: "https://docs.fernway.example/" });
    expect(requests[1]!.body).toEqual({ kind: "terminal", cwd: "/var/home/ankur", end_running: true });
  });
});
