// Launch check for a built Thaali: start it, wait for the remote-debugging port, and assert through CDP that the UI
// document loaded, that a local tab opens, and that the tab survives a reload of the UI. Then quit it.
//
// The port exists in a release build only when THAALI_CI_SMOKE=1 is set, which only this script sets.
//
//   node scripts/smoke/launch.mjs [--expect-file <path>]... [--window-open-only | --passkey-only | --page-menu-only | --undo-only | --multiview-only] -- <command> [args...]
//
// --window-open-only stops after the warm-up and runs only the window-open probe (windowopen.mjs), failing on it. --page-menu-only does the same with the
// page-menu probe (pagemenu.mjs: a right click in a page, the app's menu over it; THAALI_SMOKE_SHOTS names a folder for its pictures), --undo-only with the
// undo probe (undo.mjs: Edit ▸ Undo reaching a page's field and a field in a frame of another origin), --multiview-only with the multi-view probe
// (multiview.mjs: several pages on screen at once; on a development build served by the dev server it also drives the dev stage), and --passkey-only with the passkey probe
// (passkey.mjs), which needs a debug build and THAALI_CHAAVI_BASE naming the port its stand-in vault listens on. A debug build run next to an
// installed Thaali needs THAALI_MULTI_INSTANCE=1 so it does not hand its launch to that one; its data folder is under a temporary HOME either way.
import http from "node:http";
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { nativeOpLines, pageOpenProbe } from "./pageopen.mjs";
import { fullscreenProbe } from "./fullscreen.mjs";
import { windowOpenProbe } from "./windowopen.mjs";
import { passkeyProbe } from "./passkey.mjs";
import { pageMenuProbe } from "./pagemenu.mjs";
import { undoProbe } from "./undo.mjs";
import { multiViewProbe } from "./multiview.mjs";

const argv = process.argv.slice(2);
const split = argv.indexOf("--");
const flags = argv.slice(0, split);
const command = argv.slice(split + 1);
const expectFiles = flags.flatMap((f, i) => (f === "--expect-file" ? [flags[i + 1]] : []));
if (split < 0 || command.length === 0) {
  console.error("usage: launch.mjs [--expect-file path]... -- command [args]");
  process.exit(2);
}

const windowOpenOnly = flags.includes("--window-open-only");
const passkeyOnly = flags.includes("--passkey-only");
const pageMenuOnly = flags.includes("--page-menu-only");
const undoOnly = flags.includes("--undo-only");
const multiViewOnly = flags.includes("--multiview-only");
const PORT = Number(process.env.THAALI_SMOKE_PORT ?? 9333);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const fail = (why) => {
  console.error(`SMOKE FAILED: ${why}`);
  stop();
  process.exit(1);
};

for (const file of expectFiles) {
  if (!fs.existsSync(file)) fail(`${file} is missing`);
  console.log(`ok: ${file} exists`);
}

const home = fs.mkdtempSync(path.join(os.tmpdir(), "dadi-smoke-"));
const child = spawn(command[0], command.slice(1), {
  detached: process.platform !== "win32",
  stdio: ["ignore", "inherit", "inherit"],
  env: { ...process.env, THAALI_CI_SMOKE: "1", THAALI_DEBUG_PORT: String(PORT), HOME: home, LOCALAPPDATA: path.join(home, "local"), APPDATA: path.join(home, "roaming"), XDG_DATA_HOME: path.join(home, "data") },
});
let exited = null;
child.on("exit", (code, signal) => (exited = { code, signal }));

function stop() {
  try {
    if (process.platform === "win32") execFileSync("taskkill", ["/PID", String(child.pid), "/T", "/F"], { stdio: "ignore" });
    else process.kill(-child.pid, "SIGKILL");
  } catch {
    /* already gone */
  }
}

async function until(label, seconds, probe) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    if (exited) fail(`the app exited (${JSON.stringify(exited)}) while waiting for ${label}`);
    try {
      const value = await probe();
      if (value) return value;
    } catch {
      /* not yet */
    }
    await sleep(1000);
  }
  return fail(`timed out waiting for ${label}`);
}

const targets = async () => (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json());
const siteOrigins = [];
const uiTarget = () => targets().then((all) => all.find((t) => t.type === "page" && !siteOrigins.some((origin) => t.url.startsWith(origin)) && !t.url.startsWith("devtools:") && t.url !== "about:blank" && !t.url.includes("overlay=") && !t.url.startsWith("data:")));

async function connect(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => ((ws.onopen = resolve), (ws.onerror = reject)));
  let id = 0;
  const waiting = new Map();
  ws.onmessage = (m) => {
    const d = JSON.parse(m.data);
    waiting.get(d.id)?.(d);
    waiting.delete(d.id);
  };
  return (expression, userGesture = false) =>
    new Promise((resolve, reject) => {
      const i = ++id;
      waiting.set(i, (d) => (d.error ? reject(new Error(JSON.stringify(d.error))) : resolve(d.result?.result?.value)));
      ws.send(JSON.stringify({ id: i, method: "Runtime.evaluate", params: { expression, awaitPromise: true, returnByValue: true, userGesture } }));
      setTimeout(() => reject(new Error("no answer")), 20000);
    });
}

const FIRST_PAGE_MS = 5000;

const ui = await until("the remote-debugging port and the UI page", 150, uiTarget);
console.log(`ok: UI target ${ui.url}`);
let evaluate = await connect(ui);
await until("the UI to render", 90, async () => (await evaluate("document.getElementById('root') && document.getElementById('root').childElementCount")) > 0);
const title = await evaluate("document.title");
if (title !== "Dadi") fail(`the UI document title is ${JSON.stringify(title)}, expected "Dadi"`);
console.log(`ok: UI rendered, title ${title}`);

// Hide Tab, Unload Tab and Delete Tab are Cmd/Ctrl+W, with Shift and with Alt, and off a Mac the engine has closers of its own on the same keys and others: Close Tab
// (Ctrl+W, Ctrl+F4), Close Window (Ctrl+Shift+W, Alt+F4) and Exit (Ctrl+Shift+Q), which it runs before the page sees the key. None may act on a view of the app:
// pressed with the keyboard in `target` (the UI, which a terminal is part of; an overlay; a page), the app keeps running, its window stays up, and the UI and that
// view are still there. With no tab on show the app's own three have nothing to act on. Skipped where the window is not drawn to begin with (a locked or sleeping screen).
const mac = process.platform === "darwin";
const MOD = mac ? 4 : 2;
const CLOSERS = [
  ...(mac ? [] : [[2, "F4", "F4", 115, "Ctrl+F4"], [2 | 8, "Q", "KeyQ", 81, "Ctrl+Shift+Q"], [1, "F4", "F4", 115, "Alt+F4"]]),
  [MOD, "w", "KeyW", 87, `${mac ? "Cmd" : "Ctrl"}+W`],
  [MOD | 8, "W", "KeyW", 87, `${mac ? "Cmd" : "Ctrl"}+Shift+W`],
  [MOD | 1, "w", "KeyW", 87, `${mac ? "Cmd" : "Ctrl"}+Alt+W`],
];
// The app's own chords that the engine has a command of its own on: Hide, Close and Delete Tab, new tab, reopen tab, the address bar, Go to File and Undo.
// Off a Mac the engine reserves four of them (W, Shift+W, T, Shift+T) and would run them before any page heard the key; the app's views must hear every one.
const APP_CHORDS = ["W", "Shift+W", "Alt+W", "T", "Shift+T", "L", "Shift+P", "Z"];
const MORE_CHORDS = [[MOD, "t", "KeyT", 84, "T"], [MOD | 8, "T", "KeyT", 84, "Shift+T"], [MOD, "l", "KeyL", 76, "L"], [MOD | 8, "P", "KeyP", 80, "Shift+P"], [MOD, "z", "KeyZ", 90, "Z"], [0, "Escape", "Escape", 27, "Escape"], [0, "Escape", "Escape", 27, "Escape"]];
/** Starts recording, in the view `run` evaluates in, the keys its own listener hears (again after {@link heardKeys} emptied it). */
const hearKeys = (run) => run("window.__smokeKeys ??= (window.addEventListener('keydown', (e) => window.__smokeKeys.push((e.shiftKey ? 'Shift+' : '') + (e.altKey ? 'Alt+' : '') + e.key.toUpperCase()), true), []), 1");
const heardKeys = async (run) => JSON.parse(await run("JSON.stringify(window.__smokeKeys.splice(0))"));
/** Fails off a Mac when `heard` lacks one of `chords`: there a key listener is the only way the app's chords run, and this check is the only proof. Printed on a Mac, where the menu bar has them too. */
function mustHear(where, heard, chords) {
  const missing = chords.filter((chord) => !heard.includes(chord));
  if (missing.length === 0) console.log(`ok: ${where} heard ${chords.map((c) => `${mac ? "Cmd" : "Ctrl"}+${c}`).join(", ")}`);
  else if (mac) console.log(`note: ${where} did not hear ${missing.join(", ")} (heard ${JSON.stringify(heard)})`);
  else fail(`${where} did not hear ${missing.map((c) => `Ctrl+${c}`).join(", ")}: the engine took them first (heard ${JSON.stringify(heard)})`);
}
const windowShown = async () => (await evaluate("document.visibilityState")) === "visible";
async function pressClosers(target, where, still, chords = CLOSERS) {
  const shown = () => evaluate("document.visibilityState");
  if ((await shown()) !== "visible") {
    console.log(`note: the window is not drawn here, so the closing chords were not pressed in ${where}`);
    return;
  }
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => ((ws.onopen = resolve), (ws.onerror = reject)));
  let sent = 0;
  for (const [modifiers, key, code, vk, name] of chords) {
    for (const type of ["rawKeyDown", "keyUp"]) {
      ws.send(JSON.stringify({ id: ++sent, method: "Input.dispatchKeyEvent", params: { type, key, code, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers } }));
    }
    await sleep(1500);
    if (exited) fail(`the app exited (${JSON.stringify(exited)}) on ${name} in ${where}`);
    if (!(await uiTarget())) fail(`the UI page is gone after ${name} in ${where}`);
    if (!(await still())) fail(`${where} is gone after ${name} in it`);
    if ((await shown()) !== "visible") fail(`the window was closed or hidden by ${name} in ${where}`);
  }
  ws.close();
  console.log(`ok: ${chords.map((c) => c[4]).join(", ")} in ${where} leave it, the UI and the window up`);
}
if (await windowShown()) {
  await hearKeys(evaluate);
  await pressClosers(ui, "the UI", uiTarget);
  await pressClosers(ui, "the UI", uiTarget, MORE_CHORDS);
  mustHear("the UI", await heardKeys(evaluate), APP_CHORDS);
} else {
  console.log("note: the window is not drawn here, so no chord was pressed");
}

const call = (cmd, args) => evaluate(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(args)}).then((v) => JSON.stringify(v ?? null))`);
// The engine warms with the app: a named workspace gets its spare page and sign-in state without any tab asking.
const warmStarted = Date.now();
await call("browser_warm", { workspaces: ["smoke"] });
const warm = await until("the workspace to be warm", 60, async () => {
  const status = JSON.parse(await call("browser_warm_status", {})).find((w) => w.workspace === "smoke");
  if (status?.engine.state === "failed") fail(`the engine failed to warm: ${JSON.stringify(status.engine)}`);
  return status?.engine.state === "ready" && status.sync.state !== "pending" ? status : null;
});
console.log(`ok: warm in ${Date.now() - warmStarted} ms, engine ${warm.engine.state}, sign-ins ${warm.sync.state}`);

if (windowOpenOnly) {
  try {
    await windowOpenProbe({ call, targets, connect, evaluate, siteOrigins, home, sleep, pid: child.pid });
  } catch (error) {
    fail(`${error}`);
  }
  stop();
  console.log("WINDOW-OPEN PROBE PASSED");
  process.exit(0);
}

if (pageMenuOnly) {
  try {
    await pageMenuProbe({ call, targets, evaluate, siteOrigins, home, sleep, pid: child.pid });
  } catch (error) {
    fail(`${error}`);
  }
  stop();
  console.log("PAGE-MENU PROBE PASSED");
  process.exit(0);
}

if (undoOnly) {
  try {
    await undoProbe({ call, targets, evaluate, siteOrigins, sleep });
  } catch (error) {
    fail(`${error}`);
  }
  stop();
  console.log("UNDO PROBE PASSED");
  process.exit(0);
}

if (multiViewOnly) {
  try {
    await multiViewProbe({ call, targets, evaluate, siteOrigins, home, sleep, pid: child.pid });
  } catch (error) {
    fail(`multi-view probe: ${error}`);
  }
  stop();
  console.log("MULTI-VIEW PROBE PASSED");
  process.exit(0);
}

if (passkeyOnly) {
  try {
    await passkeyProbe({ call, targets, connect, evaluate, siteOrigins, sleep, pid: child.pid });
  } catch (error) {
    fail(`${error}`);
  }
  stop();
  console.log("PASSKEY PROBE PASSED");
  process.exit(0);
}

// A tab then opens at once, to a real page served from here.
const site = http.createServer((_, res) => res.end("<!doctype html><title>smoke page</title><p id=hello>hello</p>")).listen(0, "127.0.0.1");
await new Promise((resolve) => site.once("listening", resolve));
const address = `http://127.0.0.1:${site.address().port}/`;
siteOrigins.push(address);
const opened = Date.now();
await call("browser_open", { tab: "smoke", workspace: "smoke", url: address, rect: { x: 0, y: 0, width: 400, height: 300 }, seq: 1 });
await until("a local tab to open", 30, async () => (await call("browser_lit", {})).includes('"smoke"'));
const pageTarget = await until("the tab's page target", 30, async () => (await targets()).find((t) => t.url === address && t.type === "page"));
const pageEval = await connect(pageTarget);
await until("the tab's page to load", 30, async () => (await pageEval("document.readyState")) === "complete" && (await pageEval("document.getElementById('hello') !== null")));
const firstPage = Date.now() - opened;
console.log(`ok: first page in ${firstPage} ms (budget ${FIRST_PAGE_MS} ms)`);
if (firstPage > FIRST_PAGE_MS) fail(`the first tab took ${firstPage} ms to show its page, over the ${FIRST_PAGE_MS} ms budget`);
site.close();
// A page hands the app's chords back to the UI, which replays them as presses of its own (`page_keys.js`, `replayPageKey`): heard there, they were heard in the page first.
if (await windowShown()) {
  await heardKeys(evaluate);
  await pressClosers(pageTarget, "a page", async () => (await targets()).some((t) => t.id === pageTarget.id));
  await pressClosers(pageTarget, "a page", async () => (await targets()).some((t) => t.id === pageTarget.id), MORE_CHORDS.slice(0, 2));
  mustHear("the UI, from a page", await heardKeys(evaluate), ["W", "Shift+W", "Alt+W", "T", "Shift+T"]);
}

// An overlay (the Chaavi popover is one) opened, replaced and closed in rapid sequence: creating a webview while one was closing crashed the app (a layout against a freed view).
const surface = JSON.stringify({ kind: "menu", actions: [{ id: "a", label: "A" }], width: 200, frame: { anchor: null, win: { width: 400, height: 300 } } });
const rect = { x: 0, y: 0, width: 400, height: 300 };
for (let round = 0; round < 50; round++) {
  await Promise.all([1, 2, 3].map(() => call("overlay_open", { id: "tab-smoke", surface, rect })));
  await sleep(round % 2 === 0 ? 0 : 30);
  if (round % 3 !== 2) await call("overlay_close", { id: "tab-smoke" });
  if (exited) fail(`the app exited (${JSON.stringify(exited)}) during overlay round ${round}`);
}
await call("overlay_close", { id: "tab-smoke" });
await sleep(1000);
if (exited) fail(`the app exited (${JSON.stringify(exited)}) after the overlay rounds`);
console.log("ok: 50 rounds of overlay open x3 / close survived");
{
  await call("overlay_open", { id: "tab-smoke", surface, rect });
  const overlayTarget = await until("the overlay's target", 30, async () => (await targets()).find((t) => t.type === "page" && t.url.includes("overlay=")));
  if (await windowShown()) {
    const inOverlay = await connect(overlayTarget);
    await hearKeys(inOverlay);
    await pressClosers(overlayTarget, "an overlay", async () => (await targets()).some((t) => t.id === overlayTarget.id));
    await pressClosers(overlayTarget, "an overlay", async () => (await targets()).some((t) => t.id === overlayTarget.id), MORE_CHORDS.slice(0, 2));
    mustHear("an overlay", await heardKeys(inOverlay), ["W", "Shift+W", "Alt+W", "T", "Shift+T"]);
  }
  await call("overlay_close", { id: "tab-smoke" });
}

// How long a surface takes to be on screen: the first one of an id has its view made (cold), every later one is drawn in the kept view (warm). From the app's
// own log: the open (`overlay_create`, `overlay_reuse`) to the placement its page asks for once it has drawn. Printed, not failed on.
try {
  const openToPlace = async (id, first) => {
    const since = new Date().toISOString();
    await call("overlay_open", { id, surface, rect });
    const end = Date.now() + 8000;
    while (Date.now() < end) {
      const lines = nativeOpLines(home, since).filter((line) => line.msg.includes(id));
      const opened = lines.find((line) => line.msg.startsWith(first));
      const placed = lines.find((line) => line.msg.startsWith("overlay_place"));
      if (opened !== undefined && placed !== undefined) return placed.at - opened.at;
      await sleep(50);
    }
    return null;
  };
  const cold = await openToPlace("tab-probe", "overlay_create");
  const warmOpens = [];
  for (let round = 0; round < 5; round++) {
    await call("overlay_close", { id: "tab-probe" });
    await sleep(300);
    warmOpens.push(await openToPlace("tab-probe", "overlay_reuse"));
  }
  await call("overlay_close", { id: "tab-probe" });
  const timed = warmOpens.filter((ms) => ms !== null).sort((a, b) => a - b);
  console.log(`overlay: open to on screen, cold (view made) ${cold} ms; warm (kept view) median ${timed.length === 0 ? null : timed[Math.floor(timed.length / 2)]} ms of ${JSON.stringify(warmOpens)}`);
} catch (error) {
  console.log(`note: overlay timing not measured: ${error}`);
}
if (exited) fail(`the app exited (${JSON.stringify(exited)}) during the overlay timing`);

// A scripted popup keeps window.opener: an opener page on one origin opens a sized window on another, which posts back and closes itself. Reported, not failed on, until it has run on every runner.
const soft = async (label, seconds, probe) => {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    if (exited) fail(`the app exited (${JSON.stringify(exited)}) while waiting for ${label}`);
    try {
      const value = await probe();
      if (value) return value;
    } catch {
      /* not yet */
    }
    await sleep(500);
  }
  throw new Error(`timed out waiting for ${label}`);
};
try {
  const popupPage = http.createServer((_, res) => res.end("<!doctype html><script>opener.postMessage('from-popup', '*'); setTimeout(() => window.close(), 200)</script>")).listen(0, "localhost");
  await new Promise((resolve) => popupPage.once("listening", resolve));
  const openerPage = http.createServer((_, res) => res.end("<!doctype html><title>opener</title><script>window.addEventListener('message', (e) => { window.__got = e.data })</script>")).listen(0, "127.0.0.1");
  await new Promise((resolve) => openerPage.once("listening", resolve));
  const openerUrl = `http://127.0.0.1:${openerPage.address().port}/`;
  siteOrigins.push(openerUrl, `http://localhost:${popupPage.address().port}/`);
  await call("browser_open", { tab: "opener", workspace: "smoke", url: openerUrl, rect: { x: 0, y: 0, width: 400, height: 300 }, seq: 2 });
  const openerTarget = await soft("the opener page target", 30, async () => (await targets()).find((t) => t.url === openerUrl && t.type === "page"));
  const openerEval = await connect(openerTarget);
  await soft("the opener page to load", 30, async () => (await openerEval("document.readyState")) === "complete");
  await openerEval(`window.open("http://localhost:${popupPage.address().port}/", "p", "width=400,height=300") !== null`, true);
  const got = await soft("the popup's message", 20, async () => (await openerEval("window.__got ?? ''")) === "from-popup");
  console.log(`ok: popup kept window.opener and posted back (${got})`);
  // A plain window.open that no press asked for (a page opening a link after a fetch) is not blocked: the app decides to open it as a tab, behind, and logs the decision.
  const plainUrl = `http://localhost:${popupPage.address().port}/plain`;
  const asked = new Date().toISOString();
  await openerEval(`void window.open(${JSON.stringify(plainUrl)})`);
  const decided = await soft("the decision on a window.open without a press", 20, async () => nativeOpLines(home, asked, "window_open_request").find((line) => line.msg.includes(`url=${plainUrl}`))?.msg);
  if (!decided.includes("opener=opener") || !decided.includes("decision=allow:background_tab")) throw new Error(`a window.open without a press was not opened as a background tab: ${decided}`);
  console.log("ok: a window.open without a press is opened as a background tab, and the decision is logged");
  openerPage.close();
  popupPage.close();
} catch (error) {
  console.log(`note: popup scenario did not complete: ${error}`);
}

// Pages that open a window in two steps open it as a tab, with no stray window; see windowopen.mjs. Reported, not failed on, until it has run on every runner.
try {
  await windowOpenProbe({ call, targets, connect, evaluate, siteOrigins, home, sleep, pid: child.pid });
  console.log("ok: two-step window opens became tabs, a sized blank window stayed a window, a written-into window was shown");
} catch (error) {
  console.log(`note: window-open probe did not pass: ${error}`);
}

// What opening and switching tabs looks like and costs (timing, screenshots, native operations): measured and printed, and the operation counts asserted; see pageopen.mjs.
try {
  await pageOpenProbe({ call, targets, connect, evaluate, siteOrigins, home, sleep });
  console.log("ok: a page is put on screen by one reveal, a switch takes the page left off once and never hides everything, and UI log lines reach the log");
} catch (error) {
  fail(`page-open probe: ${error}`);
}
if (exited) fail(`the app exited (${JSON.stringify(exited)}) during the page-open probe`);

// Several pages on screen at once, each in its own rect: placed, covered one at a time, resized, hidden and brought back; see multiview.mjs.
try {
  await multiViewProbe({ call, targets, evaluate, siteOrigins, home, sleep, pid: child.pid });
  console.log("ok: four pages are placed at once, each covered, resized, hidden and shown on its own");
} catch (error) {
  fail(`multi-view probe: ${error}`);
}
if (exited) fail(`the app exited (${JSON.stringify(exited)}) during the multi-view probe`);

// Full screen: the page view growing and shrinking as the sidebars slide, with and without the system full screen, and a page's own full screen inside it; reported, see fullscreen.mjs.
await fullscreenProbe({ call, targets, connect, evaluate, siteOrigins, sleep });
if (exited) fail(`the app exited (${JSON.stringify(exited)}) during the full-screen probe`);

// The hidden-window recycle reloads the UI; lit pages must survive it and be reported again.
const reloading = (await connect(ui))("location.reload()").catch(() => undefined);
await reloading;
await sleep(3000);
const ui2 = await until("the UI after a reload", 90, uiTarget);
evaluate = await connect(ui2);
await until("the UI to render again", 90, async () => (await evaluate("document.getElementById('root') && document.getElementById('root').childElementCount")) > 0);
const lit = await call("browser_lit", {});
if (!lit.includes('"smoke"')) fail(`the lit tab was lost after the UI reloaded: ${lit}`);
console.log("ok: the lit tab survived a UI reload");

stop();
console.log("SMOKE PASSED");
process.exit(0);
