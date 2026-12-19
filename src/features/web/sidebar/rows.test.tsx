// @vitest-environment happy-dom
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { describe, expect, it, vi } from "vitest";
import { fixtureTab } from "../../../dev/fixtures/web";
import type { RowDrag } from "./rows";

vi.mock("../../../shared/api", () => ({ nas: { web: { faviconUrl: () => "" } } }));

import { TabRow } from "./rows";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const css = readFileSync(join(__dirname, "../../../shared/theme/web.css"), "utf8");
const rule = (selector: string) => new RegExp(`${selector.replace(/[.[\]]/g, "\\$&")}\\s*\\{([^}]*)\\}`).exec(css)?.[1] ?? "";

describe("tab row truncation", () => {
  it("keeps the title a flexible one-line ellipsis cell and the close control out of it", () => {
    const title = rule(".web-title");
    expect(title).toMatch(/min-width:\s*0/);
    expect(title).toMatch(/flex:\s*1/);
    expect(title).toMatch(/white-space:\s*nowrap/);
    expect(title).toMatch(/text-overflow:\s*ellipsis/);
    const close = rule(".web-row .web-close");
    expect(close).not.toMatch(/position:\s*absolute/);
    expect(close).toMatch(/flex:\s*none/);
  });

  it("draws the title, the away dot and the close control as separate cells in a long, pinned, right-to-left case", () => {
    const tab = { ...fixtureTab("t", "w", 0, true, "عنوان طويل جدا ".repeat(8), "https://a.example/deep"), pinned_url: "https://a.example/", loading: true };
    const drag = { wasDragged: () => false, markOf: () => ({}) } as unknown as RowDrag;
    const host = document.createElement("div");
    document.body.append(host);
    act(() => createRoot(host).render(<TabRow tab={tab} tip={[]} actions={() => []} drag={drag} onClose={() => undefined} onHome={() => undefined} onNudge={() => undefined} />));
    const row = host.querySelector(".web-row")!;
    const cells = [...row.children].map((el) => el.className);
    expect(row.querySelector(".web-title")?.getAttribute("dir")).toBe("auto");
    expect(cells.some((c) => String(c).includes("web-away"))).toBe(true);
    expect(row.querySelector(".web-close")?.parentElement).toBe(row);
    expect(row.querySelector(".web-title")?.contains(row.querySelector(".web-close"))).toBe(false);
  });
});
