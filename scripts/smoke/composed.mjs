// Composed tabs in the real app, against a development build (debug port, the visual dev server's UI on 5174 with the `web-local` fixtures, loopback pages).
//   node scripts/smoke/composed.mjs --app <path to the app binary> [--shots <dir>]
// Without --app it joins an app already running with THAALI_DEBUG_PORT (as `tauri dev` started under a fresh HOME), and leaves it running.
// Fresh HOME, then through the UI itself: a page is opened, `:split` opens a new area and an open tab is chosen for it, and the engine is asked what it has on
// screen: two page views, each where its pane's body is, the keyboard in the pane with the focus. The divider is dragged and both views follow; a pane is
// given the whole view and the other page goes; the tab is left and no page stays. Each finding is printed; anything that does not hold fails.
import { spawn } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
const APP = arg("app");
const PORT = Number(arg("port", "9333"));
const UI = arg("ui", "http://127.0.0.1:5174");
const SHOTS = arg("shots");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const broken = [];
const fail = (line) => (broken.push(line), console.log(`composed: BROKEN: ${line}`));
const note = (line) => console.log(`composed: ${line}`);

const PAGES = { "/index.html": "Site One", "/login.html": "Sign in", "/two.html": "Two" };
const site = http.createServer((request, response) => {
  const title = PAGES[new URL(request.url, "http://x").pathname];
  response.writeHead(title === undefined ? 404 : 200, { "content-type": "text/html" });
  response.end(title === undefined ? "" : `<!doctype html><title>${title}</title><body style="font: 16px system-ui; margin: 40px"><h1>${title}</h1><input id="f" placeholder="type here"></body>`);
});

async function targets() { return await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json(); }
async function connect(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => ((ws.onopen = resolve), (ws.onerror = reject)));
  let id = 0;
  const waiting = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); waiting.get(d.id)?.(d); waiting.delete(d.id); };
  const send = (method, params = {}) => new Promise((resolve, reject) => { const i = ++id; waiting.set(i, (d) => (d.error ? reject(new Error(JSON.stringify(d.error))) : resolve(d.result))); ws.send(JSON.stringify({ id: i, method, params })); setTimeout(() => reject(new Error(`no answer to ${method}`)), 20000); });
  const ev = async (expression) => { const answer = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (answer.exceptionDetails) throw new Error(answer.exceptionDetails.exception?.description ?? "the page threw"); return answer.result?.value; };
  return { send, ev, close: () => ws.close() };
}
const isMain = (t) => t.type === "page" && t.url.startsWith(UI) && !t.url.includes("overlay=");
async function until(what, check, budget = 30000) {
  const end = Date.now() + budget;
  for (;;) {
    try { const value = await check(); if (value) return value; } catch { /* not yet */ }
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(100);
  }
}

await new Promise((resolve) => site.listen(8765, "127.0.0.1", resolve));
const home = fs.mkdtempSync(path.join(os.tmpdir(), "dadi-composed-"));
const child = APP === undefined ? null : spawn(APP, process.platform === "darwin" ? ["-ApplePersistenceIgnoreState", "YES"] : [], { detached: true, stdio: "ignore", env: { ...process.env, HOME: home, THAALI_MULTI_INSTANCE: "1", THAALI_DEBUG_PORT: String(PORT) } });
const stop = () => { try { if (child !== null) process.kill(-child.pid, "SIGKILL"); } catch { /* gone */ } site.close(); fs.rmSync(home, { recursive: true, force: true }); };

try {
  let main = await until("the app's UI", async () => (await targets()).find((t) => t.type === "page" && !t.url.includes("overlay=")), 90000);
  let ui = await connect(main);
  await ui.send("Page.navigate", { url: `${UI}/?fixtures=web-local` });
  await sleep(1500);
  ui.close();
  main = await until("the fixture UI", async () => (await targets()).find(isMain), 60000).catch(async (error) => { throw new Error(`${error.message}; the app has ${(await targets().catch(() => [])).map((t) => `${t.type} ${t.url}`).join(", ") || "no targets"}`); });
  ui = await connect(main);
  const row = (id) => `document.querySelector('.web-side [role=listitem][data-drag="tab:${id}"]')`;
  const rowNamed = (label) => `[...document.querySelectorAll('.web-side [role=listitem]')].find((el) => el.getAttribute('aria-label') === ${JSON.stringify(label)})`;
  await until("the sidebar", () => ui.ev(`!!${row("tl1")}`), 60000);
  const placed = async () => JSON.parse(await ui.ev(`window.__TAURI_INTERNALS__.invoke("browser_placed", {}).then((v) => JSON.stringify(v))`));
  const bodies = async () => JSON.parse(await ui.ev(`JSON.stringify(Object.fromEntries([...document.querySelectorAll(".pane[data-pane]")].map((el) => { const r = (el.querySelector("[data-local-page]") ?? el.querySelector(".pane__body")).getBoundingClientRect(); return [el.dataset.pane, { x: Math.round(r.left), y: Math.round(r.top), width: Math.round(r.width), height: Math.round(r.height) }]; })))`));
  /** With --shots <dir>: the window as it is on screen, page views included, written there by the app itself (development builds, macOS). */
  const shot = async (name) => {
    if (SHOTS === undefined) return;
    fs.mkdirSync(SHOTS, { recursive: true });
    await sleep(700);
    await ui.ev(`window.__TAURI_INTERNALS__.invoke("browser_debug_window_png", { tab: "tl1", path: ${JSON.stringify(path.join(SHOTS, "NAME.png"))}.replace("NAME", ${JSON.stringify(name)}) }).then(() => 1)`).then(() => note(`pictured ${name}`), (error) => fail(`no picture of ${name}: ${error.message}`));
  };
  const close = (a, b) => ["x", "y", "width", "height"].every((key) => Math.abs(a[key] - b[key]) <= 2);
  const say = (rect) => `${Math.round(rect.width)}x${Math.round(rect.height)} at ${Math.round(rect.x)},${Math.round(rect.y)}`;
  /** Every page view the engine has on screen is where its pane's body is, and there are `count` of them. */
  const agree = async (when, count) => {
    const result = await until(`${count} page view(s) ${when}`, async () => { const engine = await placed(); const dom = await bodies(); return engine.views.length === count && engine.views.every((view) => dom[view.tab] !== undefined && close(view.rect, dom[view.tab])) ? { engine, dom } : null; }, 15000).catch(async () => ({ engine: await placed(), dom: await bodies(), late: true }));
    const line = `${when}: the engine has ${result.engine.views.map((view) => `${view.tab} ${say(view.rect)}`).join(", ") || "no page"} (keyboard: ${result.engine.focused}); the panes' bodies are ${Object.entries(result.dom).map(([tab, rect]) => `${tab} ${say(rect)}`).join(", ")}`;
    if (result.late) fail(line);
    else note(line);
    return result;
  };

  await ui.ev(`${row("tl1")}.click(), 1`);
  await until("the first page", async () => (await targets()).some((t) => t.type === "page" && t.url.includes("8765/index.html")));
  await agree("one page alone", 1);

  // `:split`, then an open tab chosen for the new area.
  const type = (value) => ui.ev(`(() => { const el = document.querySelector(".cmd-bar input"); el.focus(); Object.getOwnPropertyDescriptor(el.constructor.prototype, "value").set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event("input", { bubbles: true })); return 1; })()`);
  // The page has the keyboard; pressing the bar gives it to the app, which a script has to ask for itself. The window may not be the front one, so the UI is told it has the focus.
  await ui.ev(`window.__TAURI_INTERNALS__.invoke("browser_focus_app", {}).then(() => 1)`);
  await ui.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await ui.ev(`(() => { const el = document.querySelector(".cmd-bar input"); el.blur(); el.focus(); return 1; })()`);
  await type(":split ");
  await until("the new area", () => ui.ev(`!!document.querySelector(".pane-bed")`), 5000);
  const during = await placed();
  note(`:split typed: the new area is open beside the page, the field reads ${JSON.stringify(await ui.ev(`document.querySelector(".cmd-bar input").value`))}, and the engine has ${during.views.length} page(s) on screen`);
  await type("127");
  // The list is drawn in the layer over the pages, which is a window of its own.
  const layer = await connect(await until("the list's layer", async () => (await targets()).find((t) => t.url.includes("overlay=tab-command"))));
  const other = `[...document.querySelectorAll(".cmd-row")].find((r) => r.textContent.includes("login.html") || r.textContent.includes("127.0.0.1:8765"))`;
  await until("the open tab in the list", () => layer.ev(`!!${other}`), 5000).catch(async (error) => { throw new Error(`${error.message}; the list reads ${await layer.ev(`document.body.innerText`)}`); });
  await layer.ev(`(() => { const r = ${other}; for (const type of ["pointerdown", "mousedown", "pointerup", "mouseup", "click"]) r.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window })); return 1; })()`);
  layer.close();
  await until("two panes", () => ui.ev(`document.querySelectorAll(".pane[data-pane]").length === 2 && !document.querySelector(".pane-bed")`), 10000);
  await until("the second page", async () => (await targets()).some((t) => t.type === "page" && t.url.includes("8765/login.html")));
  const two = await agree("two panes", 2);
  await shot("two-pages-second-focused");
  const rows = await ui.ev(`[...document.querySelectorAll(".web-side [role=listitem]")].map((el) => el.textContent.trim().slice(0, 20)).join(" | ")`);
  note(`the sidebar lists ${rows}`);
  const focusedPane = await ui.ev(`document.querySelector(".pane[data-focused]")?.dataset.pane ?? null`);
  const keyboard = await until("the keyboard in the new pane", async () => ((await placed()).focused === focusedPane ? focusedPane : null), 4000).catch(() => null);
  if (keyboard === null) fail(`the engine gives the keyboard to ${(await placed()).focused} and the UI's focused pane is ${focusedPane}`);
  else note(`the keyboard is in the new pane, ${keyboard}`);

  // The divider dragged: both page views follow.
  const before = two.engine.views.map((view) => view.rect.width).join("/");
  const seam = JSON.parse(await ui.ev(`(() => { const r = document.querySelector(".pane-seam").getBoundingClientRect(); return JSON.stringify({ x: r.left + r.width / 2, y: r.top + r.height / 2 }); })()`));
  const mouse = (type, x) => ui.send("Input.dispatchMouseEvent", { type, x, y: seam.y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, modifiers: 1 });
  await mouse("mousePressed", seam.x);
  for (let step = 1; step <= 6; step += 1) await mouse("mouseMoved", seam.x - step * 20);
  await mouse("mouseReleased", seam.x - 120);
  await sleep(600);
  const moved = await agree("after the divider moved 120 px", 2);
  await shot("divider-moved");
  await ui.ev(`document.querySelector(".pane:not([data-focused]) .pane-cap").click(), 1`);
  await shot("first-focused");
  await ui.ev(`document.querySelector(".pane:not([data-focused]) .pane-cap").click(), 1`);
  await sleep(300);
  if (moved.engine.views.map((view) => view.rect.width).join("/") === before) fail(`the page views kept their widths (${before}) when the divider moved`);

  // One pane given the whole view: the other page goes, and comes back.
  await ui.ev(`document.querySelector(".pane[data-focused] .pane-cap__fill").click(), 1`);
  const field = JSON.parse(await ui.ev(`(() => { const panes = document.querySelector(".panes"); return JSON.stringify(panes.getBoundingClientRect().width - 2 * parseFloat(getComputedStyle(panes).getPropertyValue("--seam"))); })()`));
  await until("the pane at the view's width", async () => Object.values(await bodies()).some((rect) => Math.abs(rect.width - field) <= 2), 5000).catch(() => fail("the pane given the whole view did not reach its width"));
  await agree("one pane filling the view", 1);
  await shot("one-pane-filling");
  await ui.ev(`document.querySelector(".pane[data-focused] .pane-cap__fill").click(), 1`);
  await agree("all panes again", 2);

  // The tab left: no page stays on screen; back: both return.
  await ui.ev(`document.querySelector("[data-blank-tab]").click(), 1`);
  await until("no page on the blank page", async () => (await placed()).views.length === 0, 8000).then(() => note("the blank page: no page view is on screen"), () => fail("a page view stayed on screen over the blank page"));
  await ui.ev(`${rowNamed("Composed Tab")}.click(), 1`);
  await agree("the composed tab shown again", 2);
} catch (error) {
  fail(error instanceof Error ? error.message : String(error));
} finally {
  stop();
}
if (broken.length > 0) {
  console.error(`COMPOSED SMOKE FAILED: ${broken.join("; ")}`);
  process.exit(1);
}
console.log("ok: a composed tab of two pages is made, resized, filled, left and shown again in the real app");
process.exit(0);
