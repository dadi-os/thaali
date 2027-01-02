// Page-open probe for the launch smoke: what a person sees and waits for when a tab is opened or switched to, measured on the built app.
//
// Three kinds of evidence, each printed as a `pageopen:` line:
//   timing  from the pages themselves over CDP (first contentful paint, the next frame after a show) against the moment the command was sent;
//   pixels  screenshots taken as fast as the runner allows while tabs open and switch, each classed by what fills the page's slot
//           (the page left, the page arriving, the app's own drawing, or anything else: a blank view) and whether the app outside the slot was covered;
//   ops     the `native_op` lines the app wrote for each phase.
//
// The pages are solid colours so a screenshot can tell them apart: A red, B blue, C (served after a delay, a slow site) green.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import zlib from "node:zlib";
import { execFile } from "node:child_process";

const SLOT = { x: 200, y: 100, width: 400, height: 300 };
const SLOW_MS = 800;

/** Decodes an 8 or 16 bit RGB(A) PNG far enough to read pixels. */
export function decodePng(buf) {
  let at = 8;
  let width = 0;
  let height = 0;
  let depth = 8;
  let type = 6;
  const parts = [];
  while (at < buf.length) {
    const size = buf.readUInt32BE(at);
    const kind = buf.toString("latin1", at + 4, at + 8);
    const data = buf.subarray(at + 8, at + 8 + size);
    if (kind === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      depth = data[8];
      type = data[9];
      if (data[12] !== 0) throw new Error("interlaced png");
    } else if (kind === "IDAT") parts.push(data);
    else if (kind === "IEND") break;
    at += 12 + size;
  }
  const channels = { 0: 1, 2: 3, 4: 2, 6: 4 }[type];
  if (channels === undefined || (depth !== 8 && depth !== 16)) throw new Error(`png type ${type} depth ${depth}`);
  const sample = depth / 8;
  const bpp = channels * sample;
  const stride = width * bpp;
  const raw = zlib.inflateSync(Buffer.concat(parts));
  const out = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[y * (stride + 1)];
    const row = y * stride;
    const from = y * (stride + 1) + 1;
    for (let x = 0; x < stride; x++) {
      const a = x >= bpp ? out[row + x - bpp] : 0;
      const b = y > 0 ? out[row - stride + x] : 0;
      const c = x >= bpp && y > 0 ? out[row - stride + x - bpp] : 0;
      let v = raw[from + x];
      if (filter === 1) v += a;
      else if (filter === 2) v += b;
      else if (filter === 3) v += (a + b) >> 1;
      else if (filter === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[row + x] = v & 255;
    }
  }
  const grey = channels < 3;
  return {
    width,
    height,
    at: (x, y) => {
      const i = y * stride + x * bpp;
      return grey ? [out[i], out[i], out[i]] : [out[i], out[i + sample], out[i + 2 * sample]];
    },
  };
}

const run = (file, args) => new Promise((resolve, reject) => execFile(file, args, { timeout: 15000 }, (error) => (error ? reject(error) : resolve())));

/** One screenshot of the whole screen, or of `region` (screenshot pixels), decoded; kept as the file `keep` when given. Rejects where this runner has no way to take one. */
export async function shot(dir, region, pointScale, keep) {
  const file = path.join(dir, `shot-${Date.now()}-${Math.random().toString(36).slice(2)}.png`);
  if (process.platform === "darwin") {
    const r = region === null ? [] : ["-R", [region.x, region.y, region.width, region.height].map((n) => Math.round(n / pointScale)).join(",")];
    await run("screencapture", ["-x", "-t", "png", ...r, file]);
  } else if (process.platform === "linux") {
    const crop = region === null ? [] : ["-crop", `${region.width}x${region.height}+${region.x}+${region.y}`];
    await run("import", ["-window", "root", ...crop, `png32:${file}`]);
  } else {
    throw new Error("no screenshot tool on this platform");
  }
  const image = decodePng(fs.readFileSync(file));
  if (keep !== undefined) fs.copyFileSync(file, keep);
  fs.rmSync(file, { force: true });
  return image;
}

export const near = (p, q, by = 10) => Math.abs(p[0] - q[0]) <= by && Math.abs(p[1] - q[1]) <= by && Math.abs(p[2] - q[2]) <= by;
const COLOURS = { A: [255, 0, 0], B: [0, 0, 255], C: [0, 160, 0] };
/** What fills the slot at pixel `p`: one of the pages, the app's own drawing (`ui`, the colour the slot has with no page), or `blank` for anything else. */
const classify = (p, ui) => (near(p, COLOURS.A, 40) ? "A" : near(p, COLOURS.B, 40) ? "B" : near(p, COLOURS.C, 40) ? "C" : ui !== null && near(p, ui) ? "ui" : "blank");

/** The app's log files under `home` (and, on Windows, the runner's own profile). */
function logFiles(home) {
  const found = [];
  const walk = (dir, depth) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory() && depth < 6) walk(full, depth + 1);
      else if (entry.name === "thaali.log") found.push(full);
    }
  };
  // Windows resolves its data folder from the system, not from the environment the smoke sets, so the log is in the runner's own profile there.
  for (const root of [home, path.join(os.homedir(), "AppData", "Local", "com.dadi.thaali")]) {
    try {
      walk(root, 0);
    } catch {
      /* not there */
    }
  }
  return found;
}

/** The lines with `code` (`native_op` unless given) the app logged at or after `since` (an ISO time), oldest first: `{ at (ms), msg }`. */
export function nativeOpLines(home, since, code = "native_op") {
  const lines = [];
  for (const file of logFiles(home)) {
    for (const line of fs.readFileSync(file, "utf8").split("\n")) {
      try {
        const entry = JSON.parse(line);
        if (entry.code === code && entry.time >= since) lines.push({ at: Date.parse(entry.time), msg: String(entry.msg) });
      } catch {
        /* not a log line */
      }
    }
  }
  return lines.sort((a, b) => a.at - b.at);
}

/** Counts of `native_op` kinds the app logged at or after `since` (an ISO time); `marker: true` is added when a line with the message `marker` is in the log. */
function nativeOps(home, since, marker) {
  const found = logFiles(home);
  const counts = { files: found.length };
  for (const file of found) {
    for (const line of fs.readFileSync(file, "utf8").split("\n")) {
      try {
        const entry = JSON.parse(line);
        if (marker !== undefined && entry.msg === marker) counts.marker = true;
        if (entry.code === "native_op" && entry.time >= since) {
          const kind = String(entry.msg).split(" ")[0];
          counts[kind] = (counts[kind] ?? 0) + 1;
        }
      } catch {
        /* not a log line */
      }
    }
  }
  return counts;
}

const median = (list) => (list.length === 0 ? null : [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)]);
const show = (counts) => Object.entries(counts).filter(([k]) => k !== "files" && k !== "marker").map(([k, n]) => `${k}=${n}`).join(" ") || "none";

/**
 * Runs the probe against the app the smoke launched. `ctx` is the smoke's own plumbing: `call` (a Tauri command through the UI), `targets` and `connect` (CDP),
 * `evaluate` (in the UI document), `siteOrigins` (page addresses that are not the UI), `home` (the app's home for this run) and `sleep`.
 * Returns the numbers it printed; it throws only when the app itself misbehaves.
 */
export async function pageOpenProbe(ctx) {
  const { call, targets, connect, evaluate, siteOrigins, home, sleep } = ctx;
  const note = (line) => console.log(`pageopen: ${line}`);
  const page = (colour, label) => `<!doctype html><title>${label}</title><body style="margin:0;background:${colour}"><p style="margin:2px;font:10px sans-serif;color:#fff">${label}</p>`;
  const site = http
    .createServer((req, res) => {
      res.setHeader("content-type", "text/html");
      if (req.url === "/a") res.end(page("#ff0000", "A"));
      else if (req.url === "/b") res.end(page("#0000ff", "B"));
      else if (req.url?.startsWith("/c")) setTimeout(() => res.end(page("#00a000", "C")), SLOW_MS);
      else res.end(page("#888888", "other"));
    })
    .listen(0, "127.0.0.1");
  await new Promise((resolve) => site.once("listening", resolve));
  const origin = `http://127.0.0.1:${site.address().port}`;
  siteOrigins.push(origin);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dadi-pageopen-"));
  let seq = 1000;
  const result = {};

  const pageEval = async (url) => {
    const end = Date.now() + 20000;
    while (Date.now() < end) {
      const target = (await targets()).find((t) => t.type === "page" && t.url === url);
      if (target !== undefined) return connect(target);
      await sleep(100);
    }
    throw new Error(`no page target for ${url}`);
  };
  const loaded = async (run) => {
    const end = Date.now() + 20000;
    while (Date.now() < end) {
      if ((await run("document.readyState").catch(() => "")) === "complete") return;
      await sleep(50);
    }
    throw new Error("a probe page never finished loading");
  };
  const FCP = "(() => { const e = performance.getEntriesByType('paint').find((p) => p.name === 'first-contentful-paint'); return e ? Math.round(performance.timeOrigin + e.startTime) : null })()";

  // What the UI sends to open a tab that has no page yet: one open, answered when the page is on screen.
  const openCold = async (tab, url) => {
    const asked = Date.now();
    await call("browser_open", { tab, workspace: "smoke", url, rect: SLOT, seq: ++seq });
    const shown = Date.now() - asked;
    const run = await pageEval(url);
    await loaded(run);
    const painted = await run(FCP);
    return { run, asked, shown, fcp: painted === null ? null : painted - asked };
  };
  // And to switch to a tab whose page is running: one show carrying the slot, answered when the page is on screen.
  const switchWarm = async (tab) => {
    const asked = Date.now();
    await call("browser_show", { tab, seq: ++seq, rect: SLOT });
    return { shown: Date.now() - asked };
  };

  // The UI's own log lines reach the log file: the timings below depend on it in the field.
  const marker = `pageopen-${Date.now()}`;
  await call("ui_log", { level: "info", msg: marker, code: "smoke_probe" });

  // The app's theme reaches pages as prefers-color-scheme, and a page fades in over its picture where the platform can: both are switched on here, so every
  // open and switch below runs with them. Reported, not failed on, until it has run on every runner.
  await call("browser_set_appearance", { dark: true, fadeMs: 120 }).catch((error) => note(`appearance: the engine refused it (${error})`));

  // Timing and operations, on every platform.
  const startedAt = new Date().toISOString();
  const a = await openCold("po-a", `${origin}/a`);
  await sleep(300);
  const coldOps = nativeOps(home, startedAt);
  note(`cold open A: on screen ${a.shown} ms after the open, first contentful paint ${a.fcp} ms`);
  note(`native ops for one cold open: ${show(coldOps)}`);
  try {
    const DARK = "matchMedia('(prefers-color-scheme: dark)').matches";
    const sawDark = await a.run(DARK);
    await call("browser_set_appearance", { dark: false, fadeMs: 120 });
    await sleep(300);
    const sawLight = !(await a.run(DARK));
    await call("browser_set_appearance", { dark: true, fadeMs: 120 });
    result.scheme = { dark: sawDark, light: sawLight };
    note(`colour scheme: a page opened under a dark app sees dark=${sawDark}; told light while open it sees light=${sawLight}${sawDark && sawLight ? "" : " (NOT FOLLOWING THE APP)"}`);
  } catch (error) {
    note(`colour scheme: not measured (${error instanceof Error ? error.message : String(error)})`);
  }
  const b = await openCold("po-b", `${origin}/b`);
  note(`cold open B: on screen ${b.shown} ms after the open, first contentful paint ${b.fcp} ms`);
  result.coldShown = [a.shown, b.shown];
  result.coldFcp = [a.fcp, b.fcp];
  await sleep(300);
  const switchStarted = new Date().toISOString();
  const warm = [];
  for (let round = 0; round < 10; round++) {
    warm.push(await switchWarm(round % 2 === 0 ? "po-a" : "po-b"));
    await sleep(150);
  }
  await sleep(300);
  const warmOps = nativeOps(home, switchStarted);
  result.warmShown = median(warm.map((w) => w.shown));
  result.warmOps = warmOps;
  note(`warm switch x10: on screen median ${result.warmShown} ms after the show (max ${Math.max(...warm.map((w) => w.shown))})`);
  note(`native ops for 10 warm switches: ${show(warmOps)}`);
  const logged = nativeOps(home, startedAt, marker);
  // Guarantees that do not depend on the runner: a page is put on screen by one reveal, a switch never hides everything first, and the UI's lines are in the log.
  const problems = [];
  if (logged.files === 0) note("the app's log file was not found on this runner: operation counts are not asserted");
  else if (!logged.marker) problems.push("a ui_log line did not reach thaali.log");
  if (logged.files === 0) {
    /* nothing to count */
  } else {
  if ((coldOps.reveal ?? 0) !== 1) problems.push(`a cold open made ${coldOps.reveal ?? 0} reveals, expected 1`);
  if ((warmOps.reveal ?? 0) !== 10) problems.push(`10 warm switches made ${warmOps.reveal ?? 0} reveals, expected 10`);
  if ((warmOps.hide ?? 0) !== 10) problems.push(`10 warm switches hid ${warmOps.hide ?? 0} pages, expected 10 (the page left, at once, before the arriving one is readied)`);
  if ((warmOps.hide_all ?? 0) + (warmOps.hide_all_noop ?? 0) + (warmOps.abandon ?? 0) !== 0) problems.push(`warm switches hid everything or abandoned a page: ${show(warmOps)}`);
  }
  result.problems = problems;

  // Pixels, where the runner can take a screenshot and the window is on it.
  try {
    await switchWarm("po-a");
    await sleep(500);
    const full = await shot(dir, null, 1);
    let box = null;
    for (let y = 0; y < full.height; y += 2) {
      for (let x = 0; x < full.width; x += 2) {
        if (near(full.at(x, y), COLOURS.A, 40)) {
          box = box === null ? { x0: x, y0: y, x1: x, y1: y } : { x0: Math.min(box.x0, x), y0: Math.min(box.y0, y), x1: Math.max(box.x1, x), y1: Math.max(box.y1, y) };
        }
      }
    }
    if (box === null || box.x1 - box.x0 < 100) throw new Error("page A is not on the screenshot (the window is hidden, or the runner refuses screenshots)");
    const scale = (box.x1 - box.x0) / SLOT.width;
    const screenWidth = Number(await evaluate("screen.width"));
    const pointScale = full.width / screenWidth;
    note(`pixels: page A found at ${box.x0},${box.y0} size ${box.x1 - box.x0}x${box.y1 - box.y0} (slot ${SLOT.width}x${SLOT.height}, scale ${scale.toFixed(2)}, screenshot ${full.width}x${full.height})`);
    // The region screenshots cover the slot and a strip of the app to its left; in them the slot's centre and a point of the app 100 px left of the slot are read.
    const region = { x: Math.max(0, Math.round(box.x0 - 150 * scale)), y: box.y0, width: Math.round((box.x1 - box.x0) + 150 * scale), height: box.y1 - box.y0 };
    const centre = { x: Math.round(box.x0 - region.x + (SLOT.width / 2) * scale), y: Math.round((SLOT.height / 2) * scale) };
    const beside = { x: Math.max(0, Math.round(box.x0 - region.x - 100 * scale)), y: centre.y };
    const read = async () => {
      const t0 = Date.now();
      const image = await shot(dir, region, pointScale);
      const sx = image.width / region.width;
      return { t0, t1: Date.now(), slot: image.at(Math.min(image.width - 1, Math.round(centre.x * sx)), Math.min(image.height - 1, Math.round(centre.y * sx))), beside: image.at(Math.min(image.width - 1, Math.round(beside.x * sx)), Math.min(image.height - 1, Math.round(beside.y * sx))) };
    };
    // What the slot and the app beside it look like with no page shown: the app's own drawing.
    await call("browser_hide_all", { seq: ++seq });
    await sleep(500);
    const calm = [await read(), await read(), await read()];
    const ui = calm[0].slot;
    const besideUi = calm[0].beside;
    const steady = calm.every((c) => near(c.slot, ui) && near(c.beside, besideUi));
    note(`pixels: with no page the slot is rgb(${ui}) and the app beside it rgb(${besideUi})${steady ? "" : " (not steady: the app is animating there)"}; one screenshot takes about ${Math.round((calm[2].t1 - calm[0].t0) / 3)} ms`);
    await switchWarm("po-a");
    await sleep(400);
    const sampling = async (work) => {
      const samples = [];
      let on = true;
      const loop = (async () => {
        while (on) samples.push(await read());
      })();
      await work();
      on = false;
      await loop;
      return samples;
    };
    const tally = (samples, allowed) => {
      const counts = {};
      let covered = 0;
      for (const s of samples) {
        const kind = classify(s.slot, ui);
        counts[kind] = (counts[kind] ?? 0) + 1;
        if (!near(s.beside, besideUi, 16)) covered += 1;
      }
      const bad = Object.entries(counts).filter(([k]) => !allowed.includes(k)).reduce((n, [, c]) => n + c, 0);
      return { counts, covered, bad, total: samples.length };
    };
    const warmSamples = await sampling(async () => {
      for (let round = 0; round < 12; round++) {
        await switchWarm(round % 2 === 0 ? "po-b" : "po-a");
        await sleep(250);
      }
    });
    // Between two pages the slot is the app's own drawing (here the bare slot; in the app the arriving tab's picture). A page fading in reads as neither.
    const w = tally(warmSamples, ["A", "B", "ui"]);
    result.warmPixels = w;
    note(`pixels: 12 warm switches A<->B, ${w.total} screenshots: ${show(w.counts)}; slot showing neither a page nor the app's drawing (a page mid-fade, or a blank view) ${w.bad}; app beside the slot covered ${w.covered}`);
    // A slow site opened from page A: until its first paint the slot may show the app's own drawing (or the page left), never a blank view.
    const coldSamples = await sampling(async () => {
      const c = await openCold("po-c", `${origin}/c?${Date.now()}`);
      result.slowFcp = c.fcp;
      await sleep(1200);
    });
    const c = tally(coldSamples, ["A", "C", "ui"]);
    result.coldPixels = c;
    note(`pixels: cold open of a site that answers after ${SLOW_MS} ms, ${c.total} screenshots: ${show(c.counts)}; blank view ${c.bad}; app beside the slot covered ${c.covered} (first contentful paint ${result.slowFcp} ms)`);
    // A workspace warming makes a spare page view; nothing of it may be seen.
    const spareSamples = await sampling(async () => {
      await call("browser_warm", { workspaces: [`po-warm-${Date.now()}`] });
      await sleep(2500);
    });
    const s = tally(spareSamples, ["C"]);
    result.sparePixels = s;
    note(`pixels: a spare page view made while page C shows, ${s.total} screenshots: ${show(s.counts)}; slot not showing C ${s.bad}; app beside the slot covered ${s.covered}`);
  } catch (error) {
    note(`pixels: not measured (${error instanceof Error ? error.message : String(error)})`);
  }

  await call("browser_hide_all", { seq: ++seq });
  for (const tab of ["po-a", "po-b", "po-c"]) {
    await call("browser_close", { tab }).catch(() => undefined);
  }
  site.close();
  fs.rmSync(dir, { recursive: true, force: true });
  if (result.problems.length > 0) throw new Error(result.problems.join("; "));
  return result;
}
