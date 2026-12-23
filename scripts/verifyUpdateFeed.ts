/**
 * Release gate: after latest.json is published, proves a running Thaali could update from it. Env: REPO, TAG, VERSION (the built
 * app version), GH_TOKEN. Exits non-zero with every problem listed. See README "Testing the update path".
 */
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { feedProblems, verifyMinisign, type Feed } from "../src/shared/desktop/updateFeed";

type Asset = { name: string; size: number };
const env = (name: string): string => {
  const value = process.env[name];
  if (value === undefined || value === "") {
    throw new Error(`${name} is required`);
  }
  return value;
};
const gh = (...args: string[]): string => execFileSync("gh", args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });

const repo = env("REPO");
const tag = env("TAG");
const version = env("VERSION");
const pubkey = (JSON.parse(readFileSync("src-tauri/tauri.conf.json", "utf8")) as { plugins: { updater: { pubkey: string } } }).plugins.updater.pubkey;

const release = (name: string) => JSON.parse(gh("api", `repos/${repo}/releases/tags/${name}`)) as { assets: Asset[] };
const fetchFeed = async (name: string): Promise<Feed | null> => {
  const res = await fetch(`https://github.com/${repo}/releases/download/${name}/latest.json`);
  return res.ok ? ((await res.json()) as Feed) : null;
};

const problems: string[] = [];
const feed = await fetchFeed(tag);
if (feed === null) {
  throw new Error(`no latest.json on release ${tag}`);
}
const tags = (JSON.parse(gh("api", `repos/${repo}/releases?per_page=10`)) as { tag_name: string }[]).map((r) => r.tag_name).filter((t) => t !== tag);
let previous: string | null = null;
for (const name of tags) {
  const earlier = await fetchFeed(name);
  if (earlier !== null) {
    previous = earlier.version;
    break;
  }
}
problems.push(...feedProblems(feed, version, previous, ["darwin-aarch64"]));

const assets = new Map(release(tag).assets.map((asset) => [asset.name, asset.size]));
const dir = mkdtempSync(join(tmpdir(), "feed-"));
for (const [platform, entry] of Object.entries(feed.platforms)) {
  const res = await fetch(entry.url);
  if (res.status !== 200) {
    problems.push(`${platform}: ${entry.url} answered ${res.status}`);
    continue;
  }
  const bytes = Buffer.from(await res.arrayBuffer());
  const expected = assets.get(decodeURIComponent(entry.url.split("/").pop() ?? ""));
  if (expected === undefined || bytes.length !== expected) {
    problems.push(`${platform}: downloaded ${bytes.length} bytes, the release asset is ${expected ?? "missing"}`);
  }
  try {
    verifyMinisign(bytes, entry.signature, pubkey);
  } catch (err) {
    problems.push(`${platform}: ${(err as Error).message}`);
  }
  if (platform === "darwin-aarch64") {
    writeFileSync(join(dir, "darwin.app.tar.gz"), bytes);
  }
  console.log(`${platform}: ${bytes.length} bytes, signature checked`);
}
if (process.env["UNPACK_DARWIN"] === "1") {
  execFileSync("tar", ["-xzf", join(dir, "darwin.app.tar.gz"), "-C", dir]);
  const app = execFileSync("sh", ["-c", `ls -d ${dir}/*.app | head -1`], { encoding: "utf8" }).trim();
  const installed = execFileSync("python3", ["-c", "import plistlib,sys; print(plistlib.load(open(sys.argv[1], 'rb'))['CFBundleShortVersionString'])", join(app, "Contents/Info.plist")], { encoding: "utf8" }).trim();
  if (installed !== version) {
    problems.push(`the unpacked app reports version ${installed}, not ${version}`);
  }
  console.log(`unpacked ${app}: version ${installed}`);
}
if (problems.length > 0) {
  console.error(problems.map((p) => `::error::${p}`).join("\n"));
  process.exit(1);
}
console.log(`update feed ${version} verified (previous ${previous ?? "none"})`);
