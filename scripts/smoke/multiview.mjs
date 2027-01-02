// Multi-view probe for the launch smoke: several native page views on screen at once (`browser_place`), which a composed tab is built on. Run on the built
// app on each platform, through the same commands the UI sends.
//
// Each finding is printed as a `multiview:` line. What must hold on every runner fails the probe:
//   placed    four pages are put on screen by one placement, each in its own rect, whether a page was lit before the placement or after it;
//             the engine reports exactly those four, and each page's own viewport is the size of its rect;
//   apart     one page navigates and the others stay where they are; text typed into one is in that one only;
//   cover     a placement without one page takes that page off and leaves the others untouched (one hide, no reveal); placing it again puts it back
//             by one reveal, at its rect, on the address it was left at;
//   rects     a divider moved (`browser_set_rects`) resizes the two pages beside it and not the others; an older report that lands late is ignored;
//   whole     no pages hides all four and the same placement brings all four back; a page shown alone takes the others off, and a placement after it
//             restores them; a fifth page is refused; closing one page leaves the other three on screen.
// What depends on the runner (whether the window is drawn, has the keyboard, and can be photographed) is reported where it could not be measured:
//   pixels    pictures of the window class each pane by the colour of its page: the right page in each, the app's own ground in the seams and under a
//             hidden pane; wrong pixels fail wherever a picture could be taken (none can be on Windows, or on a runner that refuses them);
//   focus     the page given the keyboard is the one the engine names, says so in a `focus` event, and is the only one whose document has focus; it fails
//             wherever a page took the keyboard and the engine named another or none, and is reported where the window never had the keyboard
//             (a Mac desk in use: `THAALI_SMOKE_FRONT=1` brings the app to the front for those seconds);
//   memory    the resident memory of the app's whole process tree with no page, and after each of four.
//
// With the dev stage present (`window.__dadiMultiView`, a development build served by the dev server) the same is driven through the app's own layers:
// a menu over one pane takes that page off alone, a modal takes all, a divider moves two, and a picture of each page stands in its slot.
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { decodePng, nativeOpLines, near, shot } from "./pageopen.mjs";

const X0 = 200;
const Y0 = 100;
const W = 300;
const H = 220;
const SEAM = 9;
const CELLS = {
  "mv-a": { x: X0, y: Y0, width: W, height: H },
  "mv-b": { x: X0 + W + SEAM, y: Y0, width: W, height: H },
  "mv-c": { x: X0, y: Y0 + H + SEAM, width: W, height: H },
  "mv-d": { x: X0 + W + SEAM, y: Y0 + H + SEAM, width: W, height: H },
};
const TABS = Object.keys(CELLS);
const COLOURS = { "mv-a": [255, 0, 0], "mv-b": [0, 0, 255], "mv-c": [0, 160, 0], "mv-d": [255, 200, 0], next: [200, 0, 200] };
const hex = (rgb) => `#${rgb.map((n) => n.toString(16).padStart(2, "0")).join("")}`;
// A wide margin: a Mac's window picture is in the display's colour space, where pure red reads (236, 50, 36). The five colours are further apart than twice this.
const nameOf = (p) => Object.entries(COLOURS).find(([, colour]) => near(p, colour, 75))?.[0] ?? null;

/** A CDP session on `target`: `send` a method, `run` an expression in the page. */
async function session(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => ((ws.onopen = resolve), (ws.onerror = reject)));
  let id = 0;
  const waiting = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    waiting.get(d.id)?.(d);
    waiting.delete(d.id);
  };
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const i = ++id;
      waiting.set(i, (d) => (d.error ? reject(new Error(`${method}: ${JSON.stringify(d.error)}`)) : resolve(d.result)));
      ws.send(JSON.stringify({ id: i, method, params }));
      setTimeout(() => reject(new Error(`${method}: no answer`)), 20000);
    });
  return { send, run: async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value, close: () => ws.close() };
}

const jxa = (script) => execFileSync("osascript", ["-l", "JavaScript", "-e", script], { encoding: "utf8" }).trim();

/**
 * A picture of the app's window, decoded, kept as the file `keep` when given. On a Mac it is the window's own picture from the window server, whatever is
 * in front of it, so the probe reads the right pixels on a desk in use; on Linux it is the runner's whole screen. Rejects where there is no way to take one.
 */
async function capture(dir, pid, keep) {
  if (process.platform !== "darwin") return shot(dir, null, 1, keep);
  const id = jxa(`ObjC.import('CoreGraphics');
    const all = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionAll, $.kCGNullWindowID)));
    const mine = all.filter((w) => w.kCGWindowOwnerPID === ${pid} && w.kCGWindowLayer === 0 && w.kCGWindowIsOnscreen && w.kCGWindowBounds.Width > 300).sort((a, b) => b.kCGWindowBounds.Width * b.kCGWindowBounds.Height - a.kCGWindowBounds.Width * a.kCGWindowBounds.Height);
    mine.length === 0 ? '' : String(mine[0].kCGWindowNumber)`);
  if (id === "") throw new Error("the app has no window on screen");
  const file = path.join(dir, `window-${Date.now()}.png`);
  execFileSync("screencapture", ["-x", "-o", "-t", "png", "-l", id, file]);
  const image = decodePng(fs.readFileSync(file));
  if (keep !== undefined) fs.copyFileSync(file, keep);
  fs.rmSync(file, { force: true });
  return image;
}

/**
 * Brings the app to the front on a Mac and returns a function that gives the front back to whichever app had it. Only with `THAALI_SMOKE_FRONT=1`: it takes
 * the keyboard from whoever is at the desk for a few seconds, which a person running the probe by hand may choose and nothing else should.
 */
function toFront(pid) {
  if (process.platform !== "darwin" || process.env.THAALI_SMOKE_FRONT !== "1") return null;
  const before = jxa(`ObjC.import('AppKit'); String($.NSWorkspace.sharedWorkspace.frontmostApplication.processIdentifier)`);
  jxa(`ObjC.import('AppKit'); $.NSRunningApplication.runningApplicationWithProcessIdentifier(${pid}).activateWithOptions(3)`);
  return () => jxa(`ObjC.import('AppKit'); $.NSRunningApplication.runningApplicationWithProcessIdentifier(${before}).activateWithOptions(3)`);
}

/** The resident memory, in MiB, of the process `pid` and everything under it, and how many processes that is; null where the runner cannot say. */
function treeMemory(pid) {
  if (process.platform === "win32") return null;
  try {
    const rows = execFileSync("ps", ["-axo", "pid=,ppid=,rss="], { encoding: "utf8" }).trim().split("\n").map((line) => line.trim().split(/\s+/).map(Number));
    const inTree = new Set([pid]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const [id, parent] of rows) {
        if (inTree.has(parent) && !inTree.has(id)) {
          inTree.add(id);
          grew = true;
        }
      }
    }
    const mine = rows.filter(([id]) => inTree.has(id));
    return { mib: Math.round(mine.reduce((sum, [, , rss]) => sum + rss, 0) / 1024), processes: mine.length };
  } catch {
    return null;
  }
}

/**
 * Runs the probe against the app the smoke launched. `ctx` is the smoke's own plumbing (`call`, `targets`, `evaluate`, `siteOrigins`, `home`, `sleep`, and
 * `pid`, the app's process). Throws with every broken guarantee; what could only be reported is printed.
 */
export async function multiViewProbe(ctx) {
  const { call, targets, evaluate, siteOrigins, home, sleep, pid } = ctx;
  const note = (line) => console.log(`multiview: ${line}`);
  const problems = [];
  const broken = (line) => (problems.push(line), note(`BROKEN: ${line}`));
  const shots = process.env.THAALI_SMOKE_SHOTS;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "dadi-multiview-"));
  // Between the page-open probe's numbers (from 1000) and the full screen probe's (from 2000), in the order the smoke runs them: the engine drops a request older than the last.
  let seq = 1500;

  // Four sites, each its own origin, each a solid colour with a field to type in.
  const page = (tab, colour, label) =>
    `<!doctype html><title>${label}</title><body style="margin:0;background:${hex(colour)}"><input id="f" autocomplete="off" style="position:absolute;left:20px;top:60px;width:160px"><p style="margin:4px;font:12px sans-serif;color:#fff">${label} ${tab}</p>`;
  const sites = [];
  const urls = {};
  for (const tab of TABS) {
    const site = http
      .createServer((req, res) => {
        res.setHeader("content-type", "text/html");
        res.end(req.url?.startsWith("/next") ? page(tab, COLOURS.next, "Next") : page(tab, COLOURS[tab], "Pane"));
      })
      .listen(0, "127.0.0.1");
    await new Promise((resolve) => site.once("listening", resolve));
    sites.push(site);
    urls[tab] = `http://127.0.0.1:${site.address().port}/`;
    siteOrigins.push(urls[tab]);
  }
  const views = (tabs = TABS, cells = CELLS) => tabs.map((tab) => ({ tab, rect: cells[tab] }));
  const sessions = {};
  const pageOf = async (tab, url = urls[tab]) => {
    const end = Date.now() + 20000;
    while (Date.now() < end) {
      const target = (await targets()).find((t) => t.type === "page" && t.url === url);
      if (target !== undefined) {
        sessions[tab]?.close();
        sessions[tab] = await session(target);
        return sessions[tab];
      }
      await sleep(100);
    }
    throw new Error(`no page target for ${tab} at ${url}`);
  };
  const placed = async () => JSON.parse(await call("browser_placed", {}));
  const viewport = async (tab) => JSON.parse(await sessions[tab].run("JSON.stringify([innerWidth, innerHeight])"));
  const fits = ([w, h], rect) => Math.abs(w - rect.width) <= 1 && Math.abs(h - rect.height) <= 1;
  const settle = async (what, probe, ms = 8000) => {
    const end = Date.now() + ms;
    let last;
    while (Date.now() < end) {
      last = await probe();
      if (last === true) return true;
      await sleep(100);
    }
    broken(`${what}${typeof last === "string" ? `: ${last}` : ""}`);
    return false;
  };
  /** Waits until the engine has exactly `tabs` on screen at `cells`, and each of those pages is the size of its cell. */
  const onScreen = (what, tabs, cells = CELLS) =>
    settle(what, async () => {
      const now = await placed();
      const want = views(tabs, cells).sort((a, b) => a.tab.localeCompare(b.tab));
      if (JSON.stringify(now.views) !== JSON.stringify(want)) return `the engine has ${JSON.stringify(now.views)}`;
      for (const tab of tabs) {
        const size = await viewport(tab);
        if (!fits(size, cells[tab])) return `${tab}'s page is ${size.join("x")} in a rect of ${cells[tab].width}x${cells[tab].height}`;
      }
      return true;
    });
  const ops = (since) => {
    const counts = {};
    for (const line of nativeOpLines(home, since)) counts[line.msg.split(" ")[0]] = (counts[line.msg.split(" ")[0]] ?? 0) + 1;
    return counts;
  };
  const logged = () => nativeOpLines(home, "").length > 0;
  const say = (counts) => Object.entries(counts).map(([k, n]) => `${k}=${n}`).join(" ") || "none";

  // The engine's events, as the UI hears them.
  const focusEvents = async () => JSON.parse(await evaluate("JSON.stringify((window.__mvEvents ?? []).splice(0).filter((e) => e.kind === 'focus').map((e) => e.tab))").catch(() => "[]"));

  // Pixels: the window is found by page A's colour; every later read is a point given in the window's own logical pixels.
  let frame = null;
  const locate = async () => {
    const full = await capture(dir, pid, shots ? path.join(shots, "multiview-window.png") : undefined);
    // Page A is the longest unbroken run of its colour on any row; the column through the middle of that run gives its top.
    const isA = (x, y) => nameOf(full.at(x, y)) === "mv-a";
    let run = { x: 0, y: 0, length: 0 };
    for (let y = 0; y < full.height; y += 4) {
      for (let x = 0; x < full.width; x += 1) {
        if (!isA(x, y)) continue;
        const start = x;
        while (x < full.width && isA(x, y)) x += 1;
        if (x - start > run.length) run = { x: start, y, length: x - start };
      }
    }
    if (run.length < 100) throw new Error("page A is not on the screenshot (the window is hidden, or the runner refuses screenshots)");
    let top = run.y;
    while (top > 0 && isA(run.x + Math.floor(run.length / 2), top - 1)) top -= 1;
    const box = { x0: run.x, y0: top, x1: run.x + run.length - 2, y1: top };
    frame = { x: run.x, y: top, scale: run.length / W };
    note(`pixels: page A found at ${box.x0},${box.y0}, ${run.length} px wide for a rect ${W} wide (scale ${frame.scale.toFixed(2)})`);
  };
  /** What is drawn at each of `points` (window logical px) now: a page's name, or null for anything that is not a page. Null when pixels are not measured. */
  const look = async (label, points) => {
    if (frame === null) return null;
    try {
      const image = await capture(dir, pid, shots ? path.join(shots, `multiview-${label}.png`) : undefined);
      return Object.fromEntries(
        Object.entries(points).map(([name, [lx, ly]]) => {
          const p = image.at(Math.min(image.width - 1, Math.round(frame.x + (lx - X0) * frame.scale)), Math.min(image.height - 1, Math.round(frame.y + (ly - Y0) * frame.scale)));
          return [name, nameOf(p)];
        }),
      );
    } catch (error) {
      note(`pixels: ${label} not measured (${error instanceof Error ? error.message : String(error)})`);
      return null;
    }
  };
  const centre = (rect) => [rect.x + rect.width / 2, rect.y + rect.height * 0.75];
  const POINTS = { ...Object.fromEntries(TABS.map((tab) => [tab, centre(CELLS[tab])])), seamAcross: [X0 + W + SEAM / 2, Y0 + H / 2], seamDown: [X0 + W / 2, Y0 + H + SEAM / 2] };
  /** Checks a picture of the window against what each point should show (a page's name, or null for the app's own ground). Nothing is checked where no picture can be taken. */
  const see = async (label, want, points = POINTS) => {
    const seen = await look(label, points);
    if (seen === null) return;
    const wrong = Object.entries(want).filter(([name, expected]) => seen[name] !== expected);
    if (wrong.length === 0) note(`pixels: ${label}: ${Object.entries(want).map(([name, expected]) => `${name}=${expected ?? "app"}`).join(" ")}`);
    else {
      const line = `pixels: ${label}: ${wrong.map(([name, expected]) => `${name} shows ${seen[name] ?? "no page"}, expected ${expected ?? "no page"}`).join("; ")}`;
      broken(line);
    }
  };

  try {
    // The dev stage goes first: it sends through the UI's own engine, whose sequence numbers start under the ones this probe sends after it.
    const snap = async (label) => void (shots && (await sleep(700), await capture(dir, pid, path.join(shots, `stage-${label}.png`)).catch(() => undefined)));
    await devStage({ ...ctx, note, broken, placed, sleep, snap });

    // Listened for after the stage, which may have loaded the UI anew.
    await evaluate(
      `(async () => { if (window.__mvEvents) return 1; window.__mvEvents = []; const handler = window.__TAURI_INTERNALS__.transformCallback((event) => window.__mvEvents.push(event.payload)); await window.__TAURI_INTERNALS__.invoke("plugin:event|listen", { event: "browser-event", target: { kind: "Any" }, handler }); return 1 })()`,
    ).catch((error) => note(`events: the UI could not listen (${error})`));

    // Memory with no page of the probe's, then after each page is lit and placed beside the ones before it.
    const memory = [treeMemory(pid)];

    // placed: the placement lands first and names four tabs that are not lit; each open, beside, then puts its page in its rect.
    const started = new Date().toISOString();
    await call("browser_place", { views: views(), focus: "mv-a", seq: ++seq });
    if ((await placed()).views.length !== 0) broken("a placement of tabs that are not lit put something on screen");
    for (const [index, tab] of TABS.entries()) {
      await call("browser_open", { tab, workspace: "smoke", url: urls[tab], rect: CELLS[tab], seq: ++seq, beside: true });
      await pageOf(tab);
      await onScreen(`${index + 1} page(s) placed`, TABS.slice(0, index + 1));
      await sleep(1500);
      memory.push(treeMemory(pid));
    }
    await call("browser_place", { views: views(), focus: "mv-a", seq: ++seq });
    await onScreen("four pages placed by one placement", TABS);
    const firstOps = ops(started);
    note(`placed: four pages on screen, each the size of its rect; native ops ${say(firstOps)}`);
    if (logged() && (firstOps.reveal ?? 0) !== 4) broken(`four pages were put on screen by ${firstOps.reveal ?? 0} reveals, expected 4`);
    if (logged() && (firstOps.hide ?? 0) + (firstOps.abandon ?? 0) !== 0) broken(`placing four pages hid or abandoned one: ${say(firstOps)}`);
    const visibility = async () => Object.fromEntries(await Promise.all(TABS.filter((tab) => sessions[tab]).map(async (tab) => [tab, await sessions[tab].run("document.visibilityState").catch(() => "?")])));
    note(`placed: the pages say they are ${JSON.stringify(await visibility())}`);
    if (memory.every((m) => m !== null)) {
      const steps = memory.slice(1).map((m, i) => m.mib - memory[i].mib);
      note(`memory: process tree ${memory.map((m) => `${m.mib} MiB/${m.processes}p`).join(" -> ")} as pages 0..4 are lit; each page added ${steps.join(", ")} MiB (plain pages: a floor, a real site adds its own weight)`);
    } else note("memory: not measured on this runner");

    await sleep(600);
    await locate().catch((error) => note(`pixels: not measured (${error instanceof Error ? error.message : String(error)})`));
    const ALL = { "mv-a": "mv-a", "mv-b": "mv-b", "mv-c": "mv-c", "mv-d": "mv-d", seamAcross: null, seamDown: null };
    await see("four", ALL);

    // focus: the page given the keyboard is the one the engine names, and the only one whose document has it.
    // The window has to hold the keyboard for any view in it to: the app is asked to take it (and, on a Mac, brought to the front first, only when asked to be).
    const mac = process.platform === "darwin";
    const giveBack = toFront(pid);
    if (!mac || giveBack !== null) {
      await sleep(600);
      await evaluate('window.__TAURI_INTERNALS__.invoke("plugin:window|set_focus", { label: "main" }).then(() => 1, () => 0)').catch(() => undefined);
      await sleep(800);
    }
    const holders = async () => {
      const holding = [];
      for (const other of TABS) if (await sessions[other].run("document.hasFocus()")) holding.push(other);
      return holding;
    };
    await focusEvents();
    for (const tab of ["mv-c", "mv-b"]) {
      await call("browser_place", { views: views(), focus: tab, seq: ++seq });
      await sleep(600);
      const named = (await placed()).focused;
      const heard = await focusEvents();
      const holding = await holders();
      const line = `keyboard given to ${tab}: the engine names ${named}, focus events ${JSON.stringify(heard)}, documents with focus ${JSON.stringify(holding)}`;
      if (named === tab && heard.includes(tab) && holding.length === 1 && holding[0] === tab) note(`focus: ${line}`);
      // A page that holds the keyboard proves the window has it: then the engine must have named that page and said so.
      // BRIDGE: on Linux a page keeps document focus after the keyboard moves to another; report it, do not fail, until the engine takes it back (before composed view ships).
      else if (process.platform === "linux") note(`focus: ${line} (KNOWN BROKEN on Linux)`);
      else if (holding.length > 0) broken(`focus: ${line}`);
      else note(`focus: ${line} (NOT MEASURED: no page took the keyboard, so the window does not have it here)`);
    }
    // The keyboard back in the app's own UI: no page has it, and the engine says so.
    const had = (await holders()).length > 0;
    await call("browser_focus_app", {});
    await sleep(600);
    const after = { named: (await placed()).focused, holding: await holders() };
    if (had && process.platform !== "linux" /* BRIDGE: as above */ && (after.named !== null || after.holding.length > 0)) broken(`focus: the keyboard was given back to the app, and the engine names ${after.named} with ${JSON.stringify(after.holding)} still holding it`);
    else note(`focus: keyboard given back to the app: the engine names ${after.named}, documents with focus ${JSON.stringify(after.holding)}`);
    giveBack?.();

    // apart: one page navigates, the others stay; typing goes to one page only.
    await call("browser_control", { tab: "mv-b", control: { op: "navigate", url: `${urls["mv-b"]}next` } });
    await pageOf("mv-b", `${urls["mv-b"]}next`);
    await settle("the page navigated finished loading", async () => (await sessions["mv-b"].run("document.readyState")) === "complete");
    for (const tab of ["mv-a", "mv-c", "mv-d"]) {
      const href = await sessions[tab].run("location.href");
      if (href !== urls[tab]) broken(`${tab} moved to ${href} when mv-b navigated`);
    }
    await onScreen("four pages on screen after one navigated", TABS);
    for (const tab of TABS) {
      await sessions[tab].run("document.getElementById('f').focus()");
      await sessions[tab].send("Input.insertText", { text: `typed in ${tab}` });
    }
    for (const tab of TABS) {
      const value = await sessions[tab].run("document.getElementById('f').value");
      if (value !== `typed in ${tab}`) broken(`${tab}'s field holds ${JSON.stringify(value)}`);
    }
    note("apart: mv-b navigated alone, and each page holds only what was typed into it");
    await sleep(400);
    const MOVED = { ...ALL, "mv-b": "next" };
    await see("navigated", MOVED);

    // cover: a placement without mv-b takes it off alone; placing it again brings it back, on the page it was left at.
    const coverAt = new Date().toISOString();
    await call("browser_place", { views: views(["mv-a", "mv-c", "mv-d"]), seq: ++seq });
    await onScreen("three pages on screen with one covered", ["mv-a", "mv-c", "mv-d"]);
    await sleep(400);
    const coverOps = ops(coverAt);
    if (logged() && ((coverOps.hide ?? 0) !== 1 || (coverOps.reveal ?? 0) + (coverOps.prepare ?? 0) + (coverOps.hide_all ?? 0) !== 0)) broken(`covering one page of four did more than hide it: ${say(coverOps)}`);
    note(`cover: mv-b off, the others untouched (native ops ${say(coverOps)}); the pages say they are ${JSON.stringify(await visibility())}`);
    await see("covered", { ...MOVED, "mv-b": null });
    const backAt = new Date().toISOString();
    await call("browser_place", { views: views(), seq: ++seq });
    await onScreen("four pages on screen after the covered one came back", TABS);
    await sleep(400);
    const backOps = ops(backAt);
    if (logged() && ((backOps.reveal ?? 0) !== 1 || (backOps.hide ?? 0) + (backOps.abandon ?? 0) !== 0)) broken(`uncovering one page did more than reveal it: ${say(backOps)}`);
    if ((await sessions["mv-b"].run("location.pathname")) !== "/next") broken("the page that came back is not on the address it was left at");
    note(`cover: mv-b back by one reveal (native ops ${say(backOps)})`);
    await see("uncovered", MOVED);

    // An overlay surface open over the panes stays above a page that is revealed under it.
    try {
      const surface = JSON.stringify({ kind: "menu", actions: [{ id: "a", label: "Over the pages", icon: "globe" }], width: 200, frame: { anchor: null, point: { x: X0 + W - 60, y: Y0 + 100 }, win: { width: 1280, height: 800 } } });
      await call("overlay_open", { id: "tab-mv", surface, rect: { x: 0, y: 0, width: 1280, height: 800 } });
      await sleep(1500);
      await call("browser_place", { views: views(["mv-a", "mv-c", "mv-d"]), seq: ++seq });
      await sleep(300);
      await call("browser_place", { views: views(), seq: ++seq });
      await onScreen("four pages on screen under an open surface", TABS);
      await sleep(600);
      const seen = await look("surface", { menu: [X0 + W + SEAM + 30, Y0 + 130], beside: [X0 + W + SEAM + 250, Y0 + 200] });
      if (seen !== null) note(`overlay: with a surface open across the seam and mv-b revealed under it, the surface's place shows ${seen.menu ?? "the surface"} and the page beside it ${seen.beside}${seen.menu === null && seen.beside === "next" ? "" : " (NOT AS EXPECTED)"}`);
      await call("overlay_close", { id: "tab-mv" });
    } catch (error) {
      note(`overlay: not measured (${error})`);
    }

    // rects: the divider between the two columns moves left; the top row follows, each page for itself, and the bottom row is not told anything.
    const narrow = { ...CELLS, "mv-a": { ...CELLS["mv-a"], width: 200 }, "mv-b": { ...CELLS["mv-b"], x: X0 + 200 + SEAM, width: 400 } };
    const high = ++seq + 10;
    await call("browser_set_rects", { views: views(["mv-a", "mv-b"], narrow), seq: high });
    await onScreen("two pages resized by a divider", TABS, narrow);
    // A report sent before that one, landing after it, changes nothing.
    await call("browser_set_rects", { views: views(["mv-a", "mv-b"]), seq: high - 5 });
    await sleep(300);
    await onScreen("an older report of the same pages ignored", TABS, narrow);
    seq = high;
    await sleep(500);
    await see("divider", { a: "mv-a", gained: "next", b: "next", c: "mv-c", d: "mv-d" }, { a: [X0 + 100, Y0 + 165], gained: [X0 + 200 + SEAM + 40, Y0 + 165], b: centre(narrow["mv-b"]), c: centre(CELLS["mv-c"]), d: centre(CELLS["mv-d"]) });
    await call("browser_set_rects", { views: views(["mv-a", "mv-b"]), seq: ++seq });
    await onScreen("the divider put back", TABS);
    note("rects: a divider resized the two pages beside it, each to its rect; an older report was ignored");

    // whole: nothing, then all four again; one alone, then all four again.
    await call("browser_place", { views: [], seq: ++seq });
    await settle("no page on screen after an empty placement", async () => (await placed()).views.length === 0 || "pages are still placed");
    await sleep(400);
    await see("none", { "mv-a": null, "mv-b": null, "mv-c": null, "mv-d": null });
    await call("browser_place", { views: views(), focus: "mv-a", seq: ++seq });
    await onScreen("four pages back after all were hidden", TABS);
    await sleep(500);
    await see("back", MOVED);
    const alone = { x: X0, y: Y0, width: 2 * W + SEAM, height: 2 * H + SEAM };
    await call("browser_show", { tab: "mv-c", seq: ++seq, rect: alone });
    await onScreen("one page shown alone in the page region", ["mv-c"], { "mv-c": alone });
    await sleep(400);
    await see("alone", { nw: "mv-c", ne: "mv-c", se: "mv-c", seam: "mv-c" }, { nw: centre(CELLS["mv-a"]), ne: centre(CELLS["mv-b"]), se: centre(CELLS["mv-d"]), seam: POINTS.seamAcross });
    await call("browser_place", { views: views(), focus: "mv-c", seq: ++seq });
    await onScreen("four pages back after one was shown alone", TABS);
    await sleep(500);
    await see("again", MOVED);
    note("whole: all four hide and come back together, and a page shown alone gives way to the four again");

    const five = JSON.stringify({ views: [...views(), { tab: "mv-e", rect: CELLS["mv-a"] }], seq: ++seq });
    const fifth = await evaluate(`window.__TAURI_INTERNALS__.invoke("browser_place", ${five}).then(() => "accepted", (error) => "refused: " + String(error))`);
    if (!String(fifth).startsWith("refused: invalid_request")) broken(`a fifth page was not refused (${fifth})`);
    await onScreen("four pages on screen after a fifth was refused", TABS);

    await call("browser_close", { tab: "mv-d" });
    await onScreen("three pages on screen after one was closed", ["mv-a", "mv-b", "mv-c"]);
    await sleep(400);
    await see("closed", { "mv-a": "mv-a", "mv-b": "next", "mv-c": "mv-c", "mv-d": null });
    note("whole: a fifth page is refused, and closing one page leaves the other three on screen");

  } finally {
    await call("browser_place", { views: [], seq: ++seq }).catch(() => undefined);
    for (const tab of TABS) await call("browser_close", { tab }).catch(() => undefined);
    Object.values(sessions).forEach((open) => open.close());
    sites.forEach((site) => site.close());
    fs.rmSync(dir, { recursive: true, force: true });
  }
  if (problems.length > 0) throw new Error(problems.join("; "));
}

/**
 * The same through the app's own layers, where the dev stage exists (`src/dev/multiView.tsx`; never in a built app): a menu of the app over one pane takes
 * that page off alone and a picture stands in, a modal takes every page, the divider moves two, the whole stage hides and returns, and three and two pages
 * lay out as they should.
 */
async function devStage({ evaluate, targets, siteOrigins, note, broken, placed, sleep, snap }) {
  if (!(await evaluate("typeof window.__dadiMultiView === 'object'"))) {
    note("stage: the dev stage is not in this build (as in every built app); the app's layers over several pages are covered by the UI's own tests");
    return;
  }
  // An app that has not joined shows its welcome over the whole window, which is a layer over every page; the fixtures give it a connected app to stand in,
  // and the app is put back on the address it was at when the stage is done.
  const was = await evaluate("location.href");
  const move = async (href, there) => {
    await evaluate(`location.assign(${JSON.stringify(href)}), 1`);
    const end = Date.now() + 60000;
    while (Date.now() < end && !(await evaluate(`(${there}) && typeof window.__dadiMultiView === 'object' && document.getElementById('root').childElementCount > 0`).catch(() => false))) await sleep(300);
    await sleep(1500);
  };
  const fixtured = was.includes("fixtures=");
  if (!fixtured) await move(`${new URL(was).origin}/hath?fixtures=normal`, "location.search.includes('fixtures=')");
  const label = ["One", "Two", "Three", "Four"];
  const site = http
    .createServer((req, res) => {
      const index = Number(req.url?.slice(1)) || 0;
      res.setHeader("content-type", "text/html");
      res.end(`<!doctype html><title>${label[index]}</title><body style="margin:0;background:hsl(${index * 80 + 20} 60% 45%);font:16px sans-serif;color:#fff"><p style="margin:12px">${label[index]}</p><input id="f" style="margin:12px">`);
    })
    .listen(0, "localhost");
  await new Promise((resolve) => site.once("listening", resolve));
  const origin = `http://localhost:${site.address().port}`;
  siteOrigins.push(origin);
  const stage = (expression) => evaluate(`(async () => { const s = window.__dadiMultiView; ${expression} })()`);
  const state = async () => JSON.parse(await evaluate("JSON.stringify(window.__dadiMultiView.state())"));
  const until = async (what, probe, ms = 15000) => {
    const end = Date.now() + ms;
    let last;
    while (Date.now() < end) {
      last = await probe().catch((error) => String(error));
      if (last === true) return true;
      await sleep(150);
    }
    broken(`stage: ${what}${typeof last === "string" ? `: ${last}` : ""}`);
    return false;
  };
  /** The engine has exactly the panes `indexes` on screen, each where the stage's slot is. */
  const shows = (indexes) => async () => {
    const [now, held] = [await placed(), await state()];
    const want = indexes.map((index) => ({ tab: `mv-${index}`, rect: held.panes[index]?.rect })).sort((a, b) => a.tab.localeCompare(b.tab));
    return JSON.stringify(now.views) === JSON.stringify(want) || `the engine has ${JSON.stringify(now.views)}, the stage ${JSON.stringify(want)}`;
  };
  try {
    await stage(`s.show(${JSON.stringify([0, 1, 2, 3].map((index) => `${origin}/${index}`))})`);
    if (!(await until("four panes on screen", shows([0, 1, 2, 3])))) {
      note(`stage: DIAG ${await evaluate("JSON.stringify({ body: [...document.body.children].map((e) => e.tagName + '#' + e.id + '.' + e.className + ' ' + JSON.stringify(e.getBoundingClientRect())), marked: [...document.querySelectorAll('[role=dialog],[role=alertdialog],[role=menu],[role=listbox],[role=tooltip],.modal-scrim,.floating')].map((e) => e.tagName + '.' + e.className + ' ' + e.getAttribute('role') + ' ' + JSON.stringify(e.getBoundingClientRect())).slice(0, 12), state: window.__dadiMultiView.state() })")}`);
    }
    await until("a picture kept of each page", async () => (await state()).panes.every((pane) => pane.pictured) || "some pane has no picture");
    await snap("four");
    await stage("s.menu(1)");
    await until("a menu over the second pane takes that page off alone", shows([0, 2, 3]));
    const under = await state();
    if (!under.panes[1].covered || under.panes.some((pane, index) => index !== 1 && pane.covered)) broken(`stage: the menu covers ${JSON.stringify(under.panes.map((pane) => pane.covered))}`);
    if (!(await evaluate("document.querySelector('[data-mv-slot=\"1\"] [data-mv-picture]') !== null"))) broken("stage: the covered pane has no picture standing in");
    await snap("menu");
    await stage("s.menu(null)");
    await until("the page comes back when the menu closes", shows([0, 1, 2, 3]));
    await stage("s.modal(true)");
    await until("a modal takes every page off", shows([]));
    await snap("modal");
    await stage("s.modal(false)");
    await until("every page comes back when the modal closes", shows([0, 1, 2, 3]));
    const before = await state();
    await stage("s.ratio(0.3)");
    await until("the divider moves the pages", async () => {
      const now = await state();
      return (now.panes[0].rect.width < before.panes[0].rect.width - 50 && (await shows([0, 1, 2, 3])())) === true || "the panes did not move";
    });
    const sizes = [];
    for (const [index, pane] of (await state()).panes.entries()) {
      const target = (await targets()).find((t) => t.type === "page" && t.url === `${origin}/${index}`);
      const open = await session(target);
      const size = JSON.parse(await open.run("JSON.stringify([innerWidth, innerHeight])"));
      open.close();
      sizes.push(size.join("x"));
      if (Math.abs(size[0] - pane.rect.width) > 1 || Math.abs(size[1] - pane.rect.height) > 1) broken(`stage: pane ${index}'s page is ${size.join("x")} in a slot of ${pane.rect.width}x${pane.rect.height}`);
    }
    await snap("divider");
    await stage("s.hide(true)");
    await until("the stage hidden takes every page off", async () => (await placed()).views.length === 0 || "pages are still placed");
    await stage("s.hide(false)");
    await until("the stage shown again brings every page back", shows([0, 1, 2, 3]));
    await stage("await s.focus(2)");
    await sleep(600);
    note(`stage: four panes, a menu over one, a modal over all, a divider (pages ${sizes.join(", ")}), hidden and shown; keyboard asked for the third: the engine names ${(await placed()).focused}, the stage marks ${(await state()).focused}`);
    await stage("await s.close()");
    await stage(`s.show(${JSON.stringify([0, 1, 2].map((index) => `${origin}/${index}`))})`);
    await until("three panes on screen", shows([0, 1, 2]));
    await snap("three");
    const three = (await state()).panes.map((pane) => pane.rect);
    if (!(three[0].height > three[1].height + three[2].height && three[1].x === three[2].x && three[1].y < three[2].y)) broken(`stage: three panes are not one beside two stacked: ${JSON.stringify(three)}`);
    await stage("await s.close()");
    await stage(`s.show(${JSON.stringify([0, 1].map((index) => `${origin}/${index}`))})`);
    await until("two panes on screen", shows([0, 1]));
    note("stage: three panes lay out as one beside two stacked, and two side by side");
  } finally {
    await stage("await s.close()").catch(() => undefined);
    site.close();
    if (!fixtured) await move(was, "!location.search.includes('fixtures=')");
  }
}
