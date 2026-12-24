import { beforeEach, describe, expect, it, vi } from "vitest";

const listFiles = vi.fn();
vi.mock("../../../../shared/api", () => ({ nas: { listFiles: (...args: unknown[]) => listFiles(...args) } }));

describe("listFolder", () => {
  beforeEach(() => {
    vi.resetModules();
    listFiles.mockReset();
  });

  it("lists a folder once while it is fresh", async () => {
    listFiles.mockResolvedValue({ path: "/a", entries: [{ name: "x" }] });
    const { listFolder } = await import("./listing");
    expect(await listFolder("/a")).toEqual([{ name: "x" }]);
    await listFolder("/a");
    expect(listFiles).toHaveBeenCalledTimes(1);
  });

  it("does not keep a failure", async () => {
    listFiles.mockRejectedValueOnce(new Error("down")).mockResolvedValueOnce({ path: "/a", entries: [] });
    const { listFolder } = await import("./listing");
    await expect(listFolder("/a")).rejects.toThrow("down");
    await Promise.resolve();
    expect(await listFolder("/a")).toEqual([]);
  });

  it("treats a folder that does not exist as empty", async () => {
    const { ApiError } = await import("../../../../shared/api/errors");
    listFiles.mockRejectedValue(new ApiError("HTTP 404", "http://nas.dadi", "id", 404));
    const { listFolder } = await import("./listing");
    expect(await listFolder("/nope")).toEqual([]);
  });
});
