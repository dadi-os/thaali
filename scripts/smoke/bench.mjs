// Cold-start benchmark for the local browser, against a dev build (debug port, vite-served UI, loopback stand-ins).
//   node scripts/smoke/bench.mjs --app <path to the app binary> --runs 20 [--nas ok|down|hang] [--scenario first|rapid|resize|switch|quit]
// Each run: fresh HOME, spawn the app, wait for the UI, open a tab from the sidebar, measure until its page has loaded.
import { spawn, execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i < 0 ? fallback : process.argv[i + 1]; };
const APP = arg("app");
const RUNS = Number(arg("runs", "1"));
const NAS = arg("nas", "ok");
const SCENARIO = arg("scenario", "first");
const PORT = 9333;
const SETTLE = Number(arg("settle", "0"));
const NAS_BASE = { ok: "http://127.0.0.1:8766", down: "http://127.0.0.1:8769", hang: "http://127.0.0.1:8767" }[NAS];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const now = () => performance.now();

async function targets() { return (await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json()); }
async function connect(t) {
  const ws = new WebSocket(t.webSocketDebuggerUrl);
  await new Promise((res, rej) => ((ws.onopen = res), (ws.onerror = rej)));
  let id = 0; const wait = new Map();
  ws.onmessage = (m) => { const d = JSON.parse(m.data); wait.get(d.id)?.(d); wait.delete(d.id); };
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; wait.set(i, (d) => (d.error ? rej(new Error(JSON.stringify(d.error))) : res(d.result))); ws.send(JSON.stringify({ id: i, method, params })); setTimeout(() => rej(new Error("no answer " + method)), 20000); });
  const ev = async (expression) => (await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true })).result?.value;
  return { send, ev, close: () => ws.close() };
}
const isMain = (t) => t.type === "page" && t.url.startsWith("http://127.0.0.1:5174") && !t.url.includes("overlay=");

async function launch() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "dadi-bench-"));
  const child = spawn(APP, [], { detached: true, stdio: process.env.APPLOG ? ["ignore", fs.openSync(process.env.APPLOG, "a"), fs.openSync(process.env.APPLOG, "a")] : "ignore", env: { ...process.env, HOME: home, THAALI_MULTI_INSTANCE: "1", THAALI_CHAAVI_BASE: NAS_BASE, THAALI_NAS_BASE: NAS_BASE, THAALI_DEBUG_PORT: String(PORT) } });
  return { child, home, t0: now(), stop() { try { process.kill(-child.pid, "SIGKILL"); } catch {} fs.rmSync(home, { recursive: true, force: true }); } };
}

async function untilMain(budget = 60000) {
  const end = now() + budget;
  while (now() < end) { try { const t = (await targets()).find(isMain); if (t) return t; } catch {} await sleep(50); }
  throw new Error("no main UI target");
}

async function run() {
  const app = await launch();
  const out = { nas: NAS, scenario: SCENARIO };
  try {
    let main = await untilMain();
    out.ui_ms = Math.round(now() - app.t0);
    let c = await connect(main);
    await c.send("Page.navigate", { url: "http://127.0.0.1:5174/?fixtures=web-local" });
    for (;;) { await sleep(50); try { if (await c.ev(`!!document.querySelector('[role=listitem][aria-label="Site One"]')`)) break; } catch {} if (now() - app.t0 > 90000) throw new Error("sidebar never rendered"); }
    c.close(); main = await untilMain(); c = await connect(main);
    out.sidebar_ms = Math.round(now() - app.t0);
    await sleep(SETTLE);
    const invoke = (cmd, a) => c.ev(`window.__TAURI_INTERNALS__.invoke(${JSON.stringify(cmd)}, ${JSON.stringify(a)}).then((v)=>JSON.stringify(v ?? null)).catch((e)=>'ERR '+e)`);
    const click = (label) => c.ev(`[...document.querySelectorAll('[role=listitem]')].find(e=>e.getAttribute('aria-label')===${JSON.stringify(label)}).click()`);
    const pageOf = async (needle) => { const t = (await targets()).find((x) => x.type === "page" && x.url.includes(needle)); if (!t) return null; const p = await connect(t); return p; };
    const openAndMeasure = async (label, needle) => {
      const t1 = now();
      await click(label);
      for (;;) {
        const p = await pageOf(needle);
        if (p) { try { if ((await p.ev("document.readyState")) === "complete") { const size = await p.ev("innerWidth+'x'+innerHeight"); const ms = Math.round(now() - t1); await sleep(2500); const later = await p.ev("innerWidth+'x'+innerHeight"); p.close(); return { ms, size, later }; } } catch {} p.close(); }
        if (now() - t1 > 20000) return { ms: -1, size: null };
        await sleep(25);
      }
    };
    if (SCENARIO === "first" || SCENARIO === "quit") {
      if (SCENARIO === "quit") { await click("Site One"); await sleep(150); app.stop(); out.quit = "killed 150 ms into the first open"; return out; }
      out.first = await openAndMeasure("Site One", "8765/index.html");
      out.region = await c.ev(`(()=>{const r=document.querySelector('[data-local-page]').getBoundingClientRect();return Math.round(r.width)+'x'+Math.round(r.height)})()`);
      out.banner = await c.ev(`document.querySelector('[data-local-page] [role=alert]')?.textContent ?? 'none'`);
      out.second = await openAndMeasure("Sign in", "8765/login.html");
      out.lit = await invoke("browser_lit", {});
    } else if (SCENARIO === "rapid") {
      for (let i = 0; i < 4; i++) { await click("Site One"); await sleep(40); await click("Sign in"); await sleep(40); }
      await click("Site One"); await sleep(3000);
      out.lit = await invoke("browser_lit", {});
      out.banner = await c.ev(`document.querySelector('[data-local-page] [role=alert]')?.textContent ?? 'none'`);
      const p = await pageOf("8765/index.html"); out.page_ok = p ? (await p.ev("document.readyState")) : "no page"; p?.close();
      await invoke("browser_close", { tab: "tl1" }); await sleep(300);
      out.reopen = await openAndMeasure("Site One", "8765/index.html");
    } else if (SCENARIO === "resize") {
      await click("Site One");
      for (let i = 0; i < 6; i++) { await c.send("Emulation.setDeviceMetricsOverride", { width: 900 + i * 60, height: 700 - i * 30, deviceScaleFactor: 1, mobile: false }).catch(() => {}); await sleep(60); }
      await sleep(2500);
      out.region = await c.ev(`(()=>{const r=document.querySelector('[data-local-page]').getBoundingClientRect();return Math.round(r.x)+','+Math.round(r.y)+' '+Math.round(r.width)+'x'+Math.round(r.height)})()`);
      const p = await pageOf("8765/index.html"); out.page_size = p ? await p.ev("innerWidth+'x'+innerHeight") : "no page"; p?.close();
    } else if (SCENARIO === "switch") {
      await click("Site One"); await sleep(30); await click("Two"); await sleep(30); await click("Site One"); await sleep(4000);
      out.lit = await invoke("browser_lit", {});
      out.banner = await c.ev(`document.querySelector('[data-local-page] [role=alert]')?.textContent ?? 'none'`);
    }
  } catch (e) { out.error = String(e.message ?? e); } finally { app.stop(); }
  return out;
}

const results = [];
for (let i = 0; i < RUNS; i++) { const r = await run(); results.push(r); console.log(JSON.stringify(r)); await sleep(1500); }
const pick = (f) => results.map(f).filter((v) => typeof v === "number" && v >= 0).sort((a, b) => a - b);
const stat = (a) => (a.length ? { n: a.length, p50: a[Math.floor((a.length - 1) / 2)], max: a[a.length - 1] } : null);
console.log("SUMMARY", JSON.stringify({ nas: NAS, scenario: SCENARIO, runs: RUNS, errors: results.filter((r) => r.error).length, ui_ms: stat(pick((r) => r.ui_ms)), first_ms: stat(pick((r) => r.first?.ms)), second_ms: stat(pick((r) => r.second?.ms)) }));
