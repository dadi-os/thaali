import { describe, expect, it } from "vitest";

import { identityMark, identityOf } from "./identity";

describe("what the bar says of a page at rest", () => {
  it("shows the host the page is served from and keeps the rest of the address apart", () => {
    expect(identityOf("https://docs.fernway.example/guide/install?x=1")).toMatchObject({ kind: "secure", host: "docs.fernway.example", rest: "/guide/install?x=1" });
    expect(identityOf("https://docs.fernway.example/")).toMatchObject({ host: "docs.fernway.example", rest: "" });
  });

  it("keeps the whole address in its three parts: the scheme, the host, and the path, query and fragment after it", () => {
    for (const address of ["https://docs.fernway.example/guide/install?tab=mac&lang=en#step-3", "http://127.0.0.1:8765/?q=1", "https://fernway.example/#top", "http://box.local:8080/a/b"]) {
      const { scheme, host, rest } = identityOf(address);
      expect(`${scheme}${host}${rest}`).toBe(address);
    }
    expect(identityOf("https://docs.fernway.example/")).toMatchObject({ scheme: "https://", rest: "" });
  });

  it("marks an encrypted page with a lock, one that is not with a warning, and a page on this machine or a blank one with neither", () => {
    expect(identityMark("https://docs.fernway.example/")).toMatchObject({ icon: "lock", warn: false });
    expect(identityMark("http://plain.example/")).toMatchObject({ icon: "alert", warn: true });
    expect(identityMark("http://localhost:5173/")).toMatchObject({ icon: "globe", warn: false });
    expect(identityMark("about:blank")).toMatchObject({ icon: "globe", warn: false });
    expect(identityOf("not an address").kind).toBe("none");
  });
});
