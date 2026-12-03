import { createHash, generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import { feedProblems, isNewer, verifyMinisign } from "../scripts/updateFeed";

const keyId = Buffer.from("0123456789abcdef", "hex");

/** A minisign key and a signer for it, in the base64-wrapped text form Tauri stores. */
function minisign(algorithm: "Ed" | "ED" = "ED") {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const raw = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  const wrap = (bytes: Buffer, comment: string) => Buffer.from(`untrusted comment: ${comment}\n${bytes.toString("base64")}\n`).toString("base64");
  return {
    pubkey: wrap(Buffer.concat([Buffer.from("Ed"), keyId, raw]), "public key"),
    sign: (artifact: Buffer) => {
      const message = algorithm === "ED" ? createHash("blake2b512").update(artifact).digest() : artifact;
      return wrap(Buffer.concat([Buffer.from(algorithm), keyId, sign(null, message, privateKey)]), "signature");
    },
  };
}

describe("verifyMinisign", () => {
  it.each(["ED", "Ed"] as const)("accepts the artifact it signed (%s)", (algorithm) => {
    const key = minisign(algorithm);
    const artifact = Buffer.from("thaali build");
    expect(() => verifyMinisign(artifact, key.sign(artifact), key.pubkey)).not.toThrow();
  });

  it("rejects a changed artifact", () => {
    const key = minisign();
    const signature = key.sign(Buffer.from("thaali build"));
    expect(() => verifyMinisign(Buffer.from("thaali build!"), signature, key.pubkey)).toThrow("does not verify");
  });

  it("rejects a signature from another key", () => {
    const artifact = Buffer.from("thaali build");
    expect(() => verifyMinisign(artifact, minisign().sign(artifact), minisign().pubkey)).toThrow();
  });
});

describe("feedProblems", () => {
  const feed = {
    version: "0.0.300",
    platforms: { "darwin-aarch64": { url: "https://x/y.tar.gz", signature: "c2ln" }, "linux-x86_64": { url: "https://x/y.AppImage", signature: "c2ln" } },
  };

  it("compares versions numerically", () => {
    expect(isNewer("0.0.300", "0.0.99")).toBe(true);
    expect(isNewer("0.0.300", "0.0.300")).toBe(false);
  });

  it("passes a good feed", () => {
    expect(feedProblems(feed, "0.0.300", "0.0.299", ["darwin-aarch64"])).toEqual([]);
  });

  it("names a wrong version, a stale version, a missing darwin entry and a missing signature", () => {
    expect(feedProblems(feed, "0.0.301", "0.0.300", ["windows-x86_64"])).toHaveLength(3);
    const unsigned = { ...feed, platforms: { "linux-x86_64": { url: "https://x", signature: " " } } };
    expect(feedProblems(unsigned, "0.0.300", null, ["darwin-aarch64"])).toHaveLength(2);
  });
});
