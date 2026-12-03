import { createHash, createPublicKey, verify } from "node:crypto";

/** One platform entry of the Tauri updater's latest.json. */
export type FeedEntry = { url: string; signature: string };
export type Feed = { version: string; platforms: Record<string, FeedEntry> };

const ED25519_SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");

function minisignLine(text: string, line: number): Buffer {
  const raw = text.trim().split("\n")[line];
  if (raw === undefined) {
    throw new Error("minisign file is too short");
  }
  return Buffer.from(raw.trim(), "base64");
}

/**
 * Verifies an artifact the way Tauri's updater does. `pubkey` and `signature` are the base64 strings from tauri.conf.json and
 * latest.json (each wraps a minisign file). Throws with the reason when the signature does not verify.
 */
export function verifyMinisign(artifact: Uint8Array, signature: string, pubkey: string): void {
  const key = minisignLine(Buffer.from(pubkey, "base64").toString("utf8"), 1);
  const sig = minisignLine(Buffer.from(signature, "base64").toString("utf8"), 1);
  if (key.length !== 42 || sig.length !== 74) {
    throw new Error(`unexpected minisign sizes (key ${key.length}, signature ${sig.length})`);
  }
  if (!key.subarray(2, 10).equals(sig.subarray(2, 10))) {
    throw new Error("signature was made with a different key than tauri.conf.json's pubkey");
  }
  const algorithm = sig.subarray(0, 2).toString("latin1");
  const message = algorithm === "ED" ? createHash("blake2b512").update(artifact).digest() : Buffer.from(artifact);
  if (algorithm !== "ED" && algorithm !== "Ed") {
    throw new Error(`unknown minisign algorithm ${algorithm}`);
  }
  const publicKey = createPublicKey({ key: Buffer.concat([ED25519_SPKI_PREFIX, key.subarray(10)]), format: "der", type: "spki" });
  if (!verify(null, message, publicKey, sig.subarray(10))) {
    throw new Error("signature does not verify against the pubkey");
  }
}

/** True when dotted version `a` is newer than `b` (numeric parts). */
export function isNewer(a: string, b: string): boolean {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) {
      return d > 0;
    }
  }
  return false;
}

/** Every problem with a feed, independent of the network: version, previous version, and the platforms it must carry. */
export function feedProblems(feed: Feed, expectedVersion: string, previousVersion: string | null, required: string[]): string[] {
  const problems: string[] = [];
  if (feed.version !== expectedVersion) {
    problems.push(`feed version ${feed.version} is not the built version ${expectedVersion}`);
  }
  if (previousVersion !== null && !isNewer(feed.version, previousVersion)) {
    problems.push(`feed version ${feed.version} is not newer than the previous release ${previousVersion}`);
  }
  for (const platform of required) {
    if (feed.platforms[platform] === undefined) {
      problems.push(`feed has no ${platform} entry`);
    }
  }
  for (const [platform, entry] of Object.entries(feed.platforms)) {
    if (entry.signature.trim() === "" || !entry.url.startsWith("https://")) {
      problems.push(`${platform} entry lacks a signature or an https url`);
    }
  }
  return problems;
}
