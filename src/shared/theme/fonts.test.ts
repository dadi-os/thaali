import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { describe, expect, it } from "vitest";

const css = resolve(__dirname, "fonts.css");

describe("fonts.css", () => {
  it("points every @font-face at a file that exists (a wrong relative path silently ships no bundled font)", () => {
    const urls = [...readFileSync(css, "utf8").matchAll(/url\("([^"]+)"\)/g)].map((m) => m[1]!);
    expect(urls.length).toBeGreaterThan(0);
    for (const url of urls) expect(existsSync(resolve(dirname(css), url)), url).toBe(true);
  });
});
