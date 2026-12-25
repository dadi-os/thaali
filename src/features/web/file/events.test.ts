import { QueryClient } from "@tanstack/react-query";
import { describe, expect, it } from "vitest";
import { fsChangeKey, reduceFileEvent } from "./events";

describe("reduceFileEvent", () => {
  it("records who changed the path and reads its stat and listing again", () => {
    const client = new QueryClient();
    client.setQueryData(["nas", "files", "stat", "/var/home/ankur/p/a.md"], { etag: "1" });
    client.setQueryData(["nas", "files", "list", "/var/home/ankur/p"], { entries: [] });
    const event = { type: "fs_changed", path: "/var/home/ankur/p/a.md", mtime: 5, by: "helper:b-1", at: "t" };
    expect(reduceFileEvent(client, event)).toBe(true);
    expect(client.getQueryData(fsChangeKey("/var/home/ankur/p/a.md"))).toEqual(event);
    expect(client.getQueryState(["nas", "files", "stat", "/var/home/ankur/p/a.md"])?.isInvalidated).toBe(true);
    expect(client.getQueryState(["nas", "files", "list", "/var/home/ankur/p"])?.isInvalidated).toBe(true);
  });
  it("leaves other events alone", () => {
    expect(reduceFileEvent(new QueryClient(), { type: "changed" })).toBe(false);
  });
});
