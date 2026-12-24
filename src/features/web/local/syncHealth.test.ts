import { beforeEach, describe, expect, it } from "vitest";
import { getWarnings, resetWarnings } from "../../../contexts/health";
import { applyBrowserEvent, localDownloads } from "./store";
import { syncProblem, syncRecovered } from "./syncHealth";

describe("sign-in sync and downloads on this device", () => {
  beforeEach(resetWarnings);

  it("keeps the light on until every failing workspace has synced", () => {
    syncProblem("a", "nas_unreachable");
    syncProblem("b", "sync_too_large");
    syncProblem("c", "mesh_offline");
    expect(getWarnings()).toHaveLength(1);
    syncRecovered("b");
    expect(getWarnings()[0]!.detail).toBe("Nas isn’t answering.");
    syncRecovered("a");
    expect(getWarnings()).toEqual([]);
  });

  it("lists a download under its file name, keeping the path the start gave", () => {
    applyBrowserEvent({ kind: "download", tab: "t", url: "https://x.example/f", state: "started", path: "/Users/u/Downloads/report.pdf" });
    applyBrowserEvent({ kind: "download", tab: "t", url: "https://x.example/f", state: "done", path: null });
    expect(localDownloads()).toEqual([{ type: "tab_download", tab: "t", id: "https://x.example/f", name: "report.pdf", state: "done", path: "/Users/u/Downloads/report.pdf" }]);
  });
});
