import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const plist = readFileSync(join(__dirname, "../../../src-tauri/Info.plist"), "utf8");
const entitlements = readFileSync(join(__dirname, "../../../src-tauri/Entitlements.plist"), "utf8");

describe("default browser registration", () => {
  it("declares the http and https schemes so macOS lists Dadi as a browser", () => {
    expect(plist).toContain("CFBundleURLTypes");
    expect(plist).toMatch(/<string>http<\/string>\s*<string>https<\/string>/);
  });

  it("opens HTML and XHTML documents", () => {
    expect(plist).toContain("public.html");
    expect(plist).toContain("public.xhtml");
  });

  it("explains camera and microphone use, which pages may ask for", () => {
    expect(plist).toContain("NSMicrophoneUsageDescription");
    expect(plist).toContain("NSCameraUsageDescription");
    expect(entitlements).toContain("com.apple.security.device.audio-input");
    expect(entitlements).toContain("com.apple.security.device.camera");
  });

  it("allows the JIT that CEF needs under the hardened runtime", () => {
    expect(entitlements).toContain("com.apple.security.cs.allow-jit");
  });
});
