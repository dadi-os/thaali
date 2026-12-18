import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const RUST = join(__dirname, "../../src-tauri/src");
const sources = readdirSync(RUST).filter((f) => f.endsWith(".rs")).map((f) => ({ file: f, text: readFileSync(join(RUST, f), "utf8") }));

describe("powering off or on never quits the app", () => {
  it("no Rust source exits or aborts the process", () => {
    for (const { file, text } of sources) {
      // The one exit the app makes is finishing a quit the person asked for, marked `user quit`, after sign-ins are pushed.
      const code = text.split("\n").filter((line) => !line.includes("// user quit")).join("\n");
      expect(code, file).not.toMatch(/process::exit|process::abort|\bapp\.exit\(|\.restart\(|\bexit\(\d/);
    }
  });

  it("the stop path (mesh_stop, sysmesh::stop, meshproxy::stop) neither panics nor unwraps", () => {
    const body = (file: string, start: string, end: string) => {
      const text = sources.find((s) => s.file === file)!.text;
      const from = text.indexOf(start);
      return text.slice(from, text.indexOf(end, from));
    };
    for (const part of [body("net.rs", "pub async fn mesh_stop", "\n}\n"), body("sysmesh.rs", "pub fn stop(", "\n}\n"), body("meshproxy.rs", "pub fn stop()", "\n}\n")]) {
      expect(part).not.toMatch(/\.unwrap\(\)|\.expect\(|panic!/);
    }
  });

  it("closing the window hides it instead of quitting", () => {
    const lib = sources.find((s) => s.file === "lib.rs")!.text;
    expect(lib).toContain("api.prevent_close()");
  });
});
