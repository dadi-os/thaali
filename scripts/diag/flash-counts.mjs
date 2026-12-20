#!/usr/bin/env node
// Counts what can make Thaali flash, from thaali.log: `ui_flash` causes (region mounts, tree patches and replacements, page-rect changes, stand-ins),
// `native_op` kinds (view show, hide, set_bounds, close, overlay create/place/close and the skipped no-ops) and `flash_burst` warnings.
//
//   node scripts/diag/flash-counts.mjs [--log <thaali.log>] [--since <ISO time>] [--until <ISO time>]
//
// Measure an idle minute: note the time, leave the app alone for 60 s, run with --since that time (expected: no ui_flash, no native_op lines).
// Measure a flow: note the time before and after opening, closing and switching tabs, and pass both. The default log is the one the app writes.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const args = process.argv.slice(2);
const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const log = option("--log") ?? join(homedir(), "Library", "Application Support", "com.dadi.thaali", "logs", "thaali.log");
const since = option("--since");
const until = option("--until");

const counts = new Map();
const bursts = [];
for (const line of readFileSync(log, "utf8").split("\n")) {
  let entry;
  try {
    entry = JSON.parse(line);
  } catch {
    continue;
  }
  if ((since !== undefined && entry.time < since) || (until !== undefined && entry.time > until)) continue;
  if (entry.code === "ui_flash" || entry.code === "native_op") {
    const key = `${entry.code} ${String(entry.msg).split(" ")[0].replace(/:.*/, "")}`;
    counts.set(key, (counts.get(key) ?? 0) + 1);
  } else if (entry.code === "flash_burst") {
    bursts.push(`${entry.time} ${entry.msg}`);
  }
}
for (const [key, n] of [...counts].sort((a, b) => b[1] - a[1])) console.log(String(n).padStart(6), key);
console.log(`${[...counts.values()].reduce((a, b) => a + b, 0)} events, ${bursts.length} bursts`);
bursts.forEach((burst) => console.log("  burst", burst));
