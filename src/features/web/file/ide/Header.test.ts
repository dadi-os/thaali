import { describe, expect, it, vi } from "vitest";

const listFolder = vi.fn();
vi.mock("../completion/listing", () => ({ listFolder: (folder: string) => listFolder(folder) }));
vi.mock("../../../../shared/api", () => ({ nas: {} }));

const { completeTyped, pathText, typedPath } = await import("./Header");

const root = "/var/home/ankur/Projects/thaali";

describe("the header's typed path", () => {
  it("reads as the root's name and the way down from it", () => {
    expect(pathText(root, `${root}/src/App.tsx`)).toBe("thaali/src/App.tsx");
    expect(pathText(root, root)).toBe("thaali");
  });

  it("leads from the root's name, from the root, or from an absolute path under it, and never above it", () => {
    expect(typedPath(root, "thaali/src/features")).toEqual({ path: `${root}/src/features` });
    expect(typedPath(root, "src//features/")).toEqual({ path: `${root}/src/features` });
    expect(typedPath(root, "thaali")).toEqual({ path: root });
    expect(typedPath(root, `${root}/visual`)).toEqual({ path: `${root}/visual` });
    expect(typedPath(root, "/etc/hosts")).toEqual({ reason: "Only places inside thaali" });
    expect(typedPath(root, "thaali/../nas")).toEqual({ reason: "A path can’t step above thaali" });
  });

  it("completes the last part to the folders' shared start, with a slash once one is left", async () => {
    listFolder.mockResolvedValue([
      { name: "features", kind: "folder" },
      { name: "fixtures", kind: "folder" },
      { name: "file.ts", kind: "file" },
      { name: "shared", kind: "folder" },
    ]);
    expect(await completeTyped(root, "thaali/src/sh")).toBe("thaali/src/shared/");
    expect(listFolder).toHaveBeenLastCalledWith(`${root}/src`);
    expect(await completeTyped(root, "thaali/src/f")).toBe("thaali/src/f");
    expect(await completeTyped(root, "thaali/src/fe")).toBe("thaali/src/features/");
    expect(await completeTyped(root, "thaali/src/zz")).toBeNull();
  });
});
