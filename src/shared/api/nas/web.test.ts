import { describe, expect, it } from "vitest";
import type { Transport } from "../transport";
import { createWebClient } from "./web";

const size = { width: 960, height: 540, dpr: 2 };

/** A client whose transport answers every request with `failure`, or succeeds when there is none. */
function clientFailing(failure?: Error) {
  const transport = { request: async () => (failure === undefined ? undefined : Promise.reject(failure)) } as unknown as Transport;
  return createWebClient(transport, "http://nas.dadi");
}

describe("setViewport", () => {
  it("accepts the 409 a helper-held tab answers, since it keeps its size and the picture is scaled instead", async () => {
    await expect(clientFailing(new Error('409 {"error":{"type":"conflict","message":"a task holds the tab"}}')).setViewport("t1", size)).resolves.toBeUndefined();
  });

  it("reports any other failure", async () => {
    await expect(clientFailing(new Error('422 {"error":{"type":"invalid_request","message":"too small"}}')).setViewport("t1", size)).rejects.toThrow(/invalid_request/);
  });
});
