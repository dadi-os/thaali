import { describe, expect, it } from "vitest";
import { finderQuery } from "./finderQuery";

const root = "/var/home/ankur/projects/thaali";

describe("finderQuery", () => {
  it("brings the address's own forms down to the part under the root", () => {
    expect(finderQuery(root, "thaali/src/co")).toBe("src/co");
    expect(finderQuery(root, "thaali")).toBe("");
    expect(finderQuery(root, `${root}/src/App`)).toBe("src/App");
    expect(finderQuery(root, "~/projects/thaali/src")).toBe("src");
    expect(finderQuery(root, "card")).toBe("card");
  });
});
