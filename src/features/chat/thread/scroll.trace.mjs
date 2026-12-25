/**
 * The thread's scrolling, measured in Chromium (the engine the app ships, CEF; the WKWebView loop has other scroll physics and no
 * jsdom has any): real wheel and key input over the DevTools protocol, and the pane's geometry read in every frame as it is painted.
 *
 *   VISUAL_PORT=5191 node src/features/chat/thread/scroll.trace.mjs --out <dir> [--only stream,fling]
 *
 * Writes `<scenario>.json` (every frame), a screenshot each and `summary.json`; exits 1 when a scenario breaks a rule.
 * The browser is Playwright's headless shell, or the one `CHROMIUM` names.
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import WebSocket from "ws";
import { ensureServer, ORIGIN } from "../../../../visual/harness.mjs";

const arg = (name) => (process.argv.includes(name) ? process.argv[process.argv.indexOf(name) + 1] : undefined);
const out = arg("--out");
if (out === undefined) throw new Error("--out <dir> is required");
const only = arg("--only")?.split(",");
mkdirSync(out, { recursive: true });

function browserPath() {
  if (process.env.CHROMIUM) return process.env.CHROMIUM;
  const cache = join(homedir(), "Library/Caches/ms-playwright");
  for (const dir of existsSync(cache) ? readdirSync(cache).filter((name) => name.startsWith("chromium_headless_shell")) : []) {
    for (const platform of readdirSync(join(cache, dir))) {
      const bin = join(cache, dir, platform, "headless_shell");
      if (existsSync(bin)) return bin;
      const renamed = join(cache, dir, platform, "chrome-headless-shell");
      if (existsSync(renamed)) return renamed;
    }
  }
  throw new Error("no headless Chromium: set CHROMIUM to one");
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Runs in the page: samples the pane as each frame is painted, counts who writes its position, and grows the thread. */
function probe() {
  const pane = () => document.querySelector(".thread-list")?.parentElement ?? null;
  const top = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop");
  const t = { frames: [], writes: { instant: 0, smooth: 0 }, row: null, on: false, timer: 0 };
  Object.defineProperty(Element.prototype, "scrollTop", {
    ...top,
    set(value) {
      if (t.on && this === pane()) t.writes.instant++;
      top.set.call(this, value);
    },
  });
  for (const name of ["scrollTo", "scrollBy", "scrollIntoView"]) {
    const native = Element.prototype[name];
    Element.prototype[name] = function (options, ...rest) {
      if (t.on && pane()?.contains(this)) t.writes[options?.behavior === "smooth" ? "smooth" : "instant"]++;
      return native.call(this, options, ...rest);
    };
  }
  const sample = () => {
    const el = pane();
    if (!t.on || el === null) return;
    t.frames.push({
      t: Math.round(performance.now() - t.start),
      top: Math.round(top.get.call(el) * 10) / 10,
      height: el.scrollHeight,
      view: el.clientHeight,
      gap: Math.round((el.scrollHeight - top.get.call(el) - el.clientHeight) * 10) / 10,
      row: t.row?.isConnected ? Math.round(t.row.getBoundingClientRect().top * 10) / 10 : null,
      newest: document.querySelector("button[aria-label='Scroll to newest message']") !== null,
    });
  };
  // A box that changes size every frame has its observer called in every frame's layout, after the app's own observers (they were made
  // first): what is read there is what is painted, never a change still waiting for its layout.
  const tick = () => {
    const box = document.createElement("div");
    box.style.cssText = "position:fixed;left:0;top:0;width:1px;visibility:hidden";
    document.body.append(box);
    new ResizeObserver(sample).observe(box);
    let n = 0;
    const frame = () => {
      box.style.height = `${(n++ % 2) + 1}px`;
      requestAnimationFrame(frame);
    };
    frame();
  };
  window.__trace = {
    pane,
    start() {
      tick();
      Object.assign(t, { frames: [], writes: { instant: 0, smooth: 0 }, start: performance.now(), on: true });
    },
    stop() {
      t.on = false;
      clearInterval(t.timer);
      return { frames: t.frames, writes: t.writes };
    },
    /** Follows the first row whose top is in the reader's view. */
    markRow() {
      const box = pane().getBoundingClientRect();
      t.row = [...document.querySelectorAll(".thread-list > [data-message-key], .thread-list > [data-work]")].find((row) => row.getBoundingClientRect().bottom > box.top + 90);
      return t.row !== undefined;
    },
    /** Words arriving at the end of the newest message, every `ms`. */
    stream(ms, words) {
      const last = [...document.querySelectorAll(".thread-agent-text")].at(-1);
      const p = last.appendChild(document.createElement("p"));
      t.timer = setInterval(() => p.append("the next few words of a reply ".repeat(words)), ms);
    },
    endStream: () => clearInterval(t.timer),
    seq: 3000,
    message(content, fromUser = false) {
      const agent_id = "finance-specialist";
      window.__fixtures.emit("hath", "/events", { type: "message", kind: "message", agent_id, seq: this.seq++, from_agent_id: fromUser ? null : agent_id, to_agent_id: fromUser ? agent_id : null, content, at: new Date().toISOString() });
    },
  };
}

const profile = mkdtempSync(join(tmpdir(), "thaali-scroll-"));
const server = await ensureServer();
const browser = spawn(browserPath(), ["--remote-debugging-port=0", `--user-data-dir=${profile}`, "--window-size=1440,900", "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
const endpoint = await new Promise((resolve, reject) => {
  let log = "";
  browser.stderr.on("data", (chunk) => {
    log += chunk;
    const found = /ws:\/\/[^\s]+/.exec(log);
    if (found) resolve(found[0]);
  });
  browser.on("exit", () => reject(new Error(`Chromium exited: ${log}`)));
});
const socket = new WebSocket(endpoint);
await new Promise((resolve) => socket.on("open", resolve));
let nextId = 1;
const waiting = new Map();
socket.on("message", (data) => {
  const message = JSON.parse(data);
  if (message.id === undefined) return;
  const { resolve, reject } = waiting.get(message.id);
  waiting.delete(message.id);
  if (message.error) reject(new Error(message.error.message));
  else resolve(message.result);
});
const call = (method, params = {}, sessionId) =>
  new Promise((resolve, reject) => {
    const id = nextId++;
    waiting.set(id, { resolve, reject });
    socket.send(JSON.stringify({ id, method, params, sessionId }));
  });

/** Opens finance-specialist's thread in a fresh page and hands back what a scenario drives it with. */
async function open({ query = "fixtures=chat-rich", reduced = false, early = false } = {}) {
  const { targetId } = await call("Target.createTarget", { url: "about:blank" });
  const { sessionId } = await call("Target.attachToTarget", { targetId, flatten: true });
  const send = (method, params) => call(method, params, sessionId);
  await send("Page.enable");
  await send("Runtime.enable");
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 2, mobile: false });
  await send("Emulation.setFocusEmulationEnabled", { enabled: true });
  if (reduced) await send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  await send("Page.addScriptToEvaluateOnNewDocument", { source: `(${probe})()` });
  await send("Page.navigate", { url: `${ORIGIN}/?${query}` });
  const run = async (expression) => {
    const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  const until = async (expression) => {
    for (let i = 0; i < 300; i++) {
      if (await run(expression).catch(() => false)) return;
      await sleep(100);
    }
    throw new Error(`never true: ${expression}`);
  };
  const row = `[...document.querySelectorAll("button")].find((b) => b.textContent.includes("finance-specialist"))`;
  await until(`${row} !== undefined`);
  if (early) await run("__trace.start()");
  await run(`${row}.click()`);
  await until("__trace.pane() !== null && document.querySelectorAll('[data-message-key]').length > 3");
  if (!early) await sleep(2000);
  const at = await run("(() => { const r = __trace.pane().getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()");
  /** Presses the middle of what `expression` finds, as the reader's mouse would. */
  const press = async (expression) => {
    const spot = await run(`(() => { const r = (${expression})?.getBoundingClientRect(); return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null; })()`);
    if (spot === null) throw new Error(`nothing to press: ${expression}`);
    for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await send("Input.dispatchMouseEvent", { type, ...spot, button: type === "mouseMoved" ? "none" : "left", clickCount: 1 });
  };
  /** One wheel tick over the pane; positive `dy` goes down. */
  const wheel = (dy) => send("Input.dispatchMouseEvent", { type: "mouseWheel", ...at, deltaX: 0, deltaY: dy });
  /** A trackpad's stream of small deltas: `speed` px a tick, then momentum dying away. */
  const fling = async (speed) => {
    for (let v = speed; Math.abs(v) >= 1; v *= 0.93) {
      await wheel(v);
      await sleep(8);
    }
  };
  const key = async (name, code) => {
    await send("Input.dispatchKeyEvent", { type: "keyDown", key: name, code: name, windowsVirtualKeyCode: code });
    await send("Input.dispatchKeyEvent", { type: "keyUp", key: name, code: name, windowsVirtualKeyCode: code });
  };
  const size = (width, height) => send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 2, mobile: false });
  const type = (text) => send("Input.insertText", { text });
  const shot = async (name) => writeFileSync(join(out, `${name}.png`), Buffer.from((await send("Page.captureScreenshot", { format: "png" })).data, "base64"));
  return { run, press, wheel, fling, key, size, type, shot, at, send, close: () => call("Target.closeTarget", { targetId }) };
}

const last = (frames) => frames.at(-1);
const maxOf = (frames, field) => Math.max(...frames.map((f) => f[field]));
const behind = (frames) => frames.filter((f) => f.gap > 1).length;
/** The most the reader's marked row strayed from where it stood. */
const drift = (frames) => Math.max(...frames.filter((f) => f.row !== null).map((f) => Math.abs(f.row - frames[0].row)));
/** Frames in which the position went back up while the pane was only meant to go down. */
const backward = (frames) => frames.filter((f, i) => i > 0 && f.top < frames[i - 1].top - 1).length;
const NEWEST = "document.querySelector(\"button[aria-label='Scroll to newest message']\")";
const PILL = `[...document.querySelectorAll(".work-row .work-pill__head--button")].at(-1)`;
const VIEW_MORE = `[...document.querySelectorAll("button")].find((b) => b.textContent === "View more")`;
/** The agent stops, so its block lands as the last row of the thread. */
const LAND = `window.__fixtures.endWork("finance-specialist"); window.__fixtures.emit("hath", "/events", { type: "agent_presence", agent_id: "finance-specialist", state: "idle", activity: null }); window.__fixtures.emit("hath", "/events", { type: "work_changed", agent_id: "finance-specialist" })`;
const BURST = `"A longer note on what I found. ".repeat(24) + "\\n\\n- one\\n- two\\n- three"`;

/** Each drives the thread and answers what it measured and whether its rule held. */
const SCENARIOS = {
  open: async (page) => {
    await sleep(1500);
    return (frames) => ({ ok: last(frames).gap <= 1 && !frames.some((f) => f.newest), framesBehind: behind(frames), end: last(frames).gap });
  },
  stream: async ({ run }) => {
    await run("__trace.start(); __trace.stream(50, 2)");
    await sleep(3000);
    return (frames) => ({ ok: behind(frames) === 0, framesBehind: behind(frames), maxGap: maxOf(frames, "gap"), backward: backward(frames) });
  },
  burst: async ({ run }) => {
    await run("__trace.start()");
    for (let i = 0; i < 6; i++) {
      await run(`__trace.message(${BURST})`);
      await sleep(350);
    }
    await sleep(800);
    return (frames) => ({ ok: behind(frames) === 0 && !frames.some((f) => f.newest), framesBehind: behind(frames), maxGap: maxOf(frames, "gap"), end: last(frames).gap });
  },
  "touch-then-burst": async ({ run, wheel }) => {
    await run("__trace.start()");
    for (let i = 0; i < 8; i++) {
      await wheel(3);
      await run(`__trace.message(${BURST})`);
      await sleep(250);
    }
    await sleep(1200);
    return (frames) => ({ ok: last(frames).gap <= 1 && !last(frames).newest, end: last(frames).gap, newestAtEnd: last(frames).newest });
  },
  "small-up": async ({ run, wheel }) => {
    // A line every fifth of a second: the pane keeps close to the bottom, so the reader's 30 px stay under 48.
    await run("__trace.start(); __trace.stream(200, 2)");
    await sleep(1000);
    const from = await run("__trace.pane().scrollTop");
    for (let i = 0; i < 6; i++) {
      await wheel(-5);
      await sleep(16);
    }
    await sleep(60);
    const settled = await run("__trace.pane().scrollTop");
    await sleep(1800);
    return (frames) => ({ ok: settled < from + 60 && Math.abs(last(frames).top - settled) <= 1, pulledDownBy: Math.round(last(frames).top - settled) });
  },
  "slow-up": async ({ run, wheel }) => {
    await run("__trace.start(); __trace.stream(200, 2)");
    await sleep(1000);
    for (let i = 0; i < 40; i++) {
      await wheel(-1);
      await sleep(16);
    }
    await sleep(100);
    const settled = await run("__trace.pane().scrollTop");
    await sleep(1000);
    return (frames) => ({ ok: Math.abs(last(frames).top - settled) <= 1, pulledDownBy: Math.round(last(frames).top - settled) });
  },
  "read-up": async ({ run, fling }) => {
    await fling(-120);
    await sleep(600);
    await run("__trace.markRow(); __trace.start()");
    for (let i = 0; i < 4; i++) {
      await run(`__trace.message(${BURST})`);
      await sleep(400);
    }
    return (frames) => ({ ok: drift(frames) <= 1 && last(frames).newest, drift: drift(frames), newest: last(frames).newest });
  },
  "grow-above": async ({ run, fling }) => {
    await fling(-60);
    await sleep(600);
    await run("__trace.markRow(); __trace.start()");
    await sleep(100);
    await run(`document.querySelector(".thread-list > *").style.paddingBottom = "300px"`);
    await sleep(500);
    return (frames) => ({ ok: drift(frames) <= 1, drift: drift(frames) });
  },
  "grow-above-agent": async ({ run, fling }) => {
    // Only the agent's messages are in view: the browser has nothing else to hold the reader by.
    for (let i = 0; i < 5; i++) await run(`__trace.message(${BURST})`);
    await sleep(800);
    await fling(-60);
    await sleep(600);
    await run("__trace.markRow(); __trace.start()");
    await sleep(100);
    await run(`document.querySelector(".thread-list > *").style.paddingBottom = "300px"`);
    await sleep(500);
    return (frames) => ({ ok: drift(frames) <= 1, drift: drift(frames) });
  },
  older: async ({ run, fling, press }) => {
    for (let i = 0; i < 3; i++) await fling(-150);
    await sleep(500);
    await run("__trace.markRow(); __trace.start()");
    await press(VIEW_MORE);
    await sleep(1500);
    return (frames) => ({ ok: drift(frames) <= 1 && last(frames).height > frames[0].height, drift: drift(frames), grew: last(frames).height - frames[0].height });
  },
  "older-agent-only": async ({ run, fling, wheel, press }) => {
    // An older page read in with none of Ankur's bubbles or work in view.
    await run(`document.head.append(Object.assign(document.createElement("style"), { textContent: ".thread-list > .justify-end, .thread-list > [data-work] { display: none }" }))`);
    for (let i = 0; i < 3; i++) await fling(-150);
    await sleep(300);
    await wheel(30);
    await sleep(500);
    await run("__trace.markRow(); __trace.start()");
    await press(VIEW_MORE);
    await sleep(1500);
    return (frames) => ({ ok: drift(frames) <= 1 && last(frames).height > frames[0].height, drift: drift(frames), grew: last(frames).height - frames[0].height });
  },
  "older-below-top": async ({ run, fling, wheel, press }) => {
    for (let i = 0; i < 3; i++) await fling(-150);
    await sleep(300);
    await wheel(30);
    await sleep(500);
    await run("__trace.markRow(); __trace.start()");
    await press(VIEW_MORE);
    await sleep(1500);
    return (frames) => ({ ok: drift(frames) <= 1 && last(frames).height > frames[0].height, drift: drift(frames), grew: last(frames).height - frames[0].height });
  },
  pill: async ({ run, press, size }) => {
    await size(1440, 560);
    await run(LAND);
    await sleep(1200);
    await run("__trace.start()");
    await press(PILL);
    await sleep(1500);
    const opened = await run(`(() => { const pane = __trace.pane().getBoundingClientRect(); const r = [...document.querySelectorAll(".work-row")].at(-1).getBoundingClientRect(); return { top: Math.round(r.top - pane.top), over: Math.round(r.bottom - pane.bottom) }; })()`);
    await press(PILL);
    await sleep(1000);
    return (frames) => ({ ok: opened.top >= 0 && opened.over < 0 && !last(frames).newest, openedTop: opened.top, openedPastFold: opened.over, backward: backward(frames), end: last(frames).gap, newestAtEnd: last(frames).newest });
  },
  "pill-then-message": async ({ run, press, size }) => {
    await size(1440, 560);
    await run(LAND);
    await sleep(1200);
    await run("__trace.start()");
    await press(PILL);
    await sleep(1200);
    await press(PILL);
    await sleep(800);
    for (let i = 0; i < 4; i++) {
      await run(`__trace.message(${BURST})`);
      await sleep(300);
    }
    await sleep(900);
    return (frames) => ({ ok: last(frames).gap <= 1 && !last(frames).newest, end: last(frames).gap, newestAtEnd: last(frames).newest });
  },
  "newest-stale": async ({ run, fling }) => {
    // The reader is a little over a screen up; what lies below then shrinks to under a screen, with no scroll.
    await run(`(() => { const last = [...document.querySelectorAll(".thread-list > *")].at(-1); last.style.paddingBottom = "900px"; })()`);
    await sleep(300);
    await fling(-30);
    await sleep(500);
    await run(`__trace.pane().scrollTop = __trace.pane().scrollHeight - 2 * __trace.pane().clientHeight - 60`);
    await sleep(500);
    await run("__trace.start()");
    await sleep(200);
    const shown = await run("" + NEWEST + " !== null");
    await run(`[...document.querySelectorAll(".thread-list > *")].at(-1).style.paddingBottom = "0px"`);
    await sleep(1500);
    return (frames) => ({ ok: shown && !last(frames).newest, shownBefore: shown, newestAtEnd: last(frames).newest, end: last(frames).gap, view: last(frames).view });
  },
  newest: async ({ run, fling, press }) => {
    await fling(-120);
    await sleep(600);
    const shown = await run("" + NEWEST + " !== null");
    await run("__trace.start(); __trace.stream(50, 2)");
    await press(NEWEST);
    await sleep(2000);
    return (frames) => {
      const arrived = frames.findIndex((f) => f.gap <= 1);
      return { ok: shown && arrived !== -1 && behind(frames.slice(arrived)) === 0 && !last(frames).newest, arrivedMs: frames[arrived]?.t ?? null, framesBehindAfter: arrived === -1 ? null : behind(frames.slice(arrived)), backward: backward(frames), newestAtEnd: last(frames).newest };
    };
  },
  "newest-interrupted": async ({ run, fling, wheel, press }) => {
    await fling(-120);
    await sleep(600);
    await run("__trace.start()");
    await press(NEWEST);
    await sleep(80);
    for (let i = 0; i < 6; i++) {
      await wheel(-40);
      await sleep(16);
    }
    await sleep(200);
    const settled = await run("__trace.pane().scrollTop");
    await sleep(700);
    await run(`__trace.message(${BURST})`);
    await sleep(900);
    return (frames) => ({ ok: Math.abs(last(frames).top - settled) <= 1 && last(frames).gap > 200, pulledDownBy: Math.round(last(frames).top - settled), end: last(frames).gap, newest: last(frames).newest });
  },
  composer: async ({ run, type }) => {
    await run("document.querySelector('textarea').focus(); __trace.start()");
    for (let i = 0; i < 6; i++) {
      await type(`line ${i}\n`);
      await sleep(120);
    }
    await sleep(500);
    return (frames) => ({ ok: behind(frames) === 0, framesBehind: behind(frames), maxGap: maxOf(frames, "gap") });
  },
  send: async ({ run, fling, type, key }) => {
    await fling(-120);
    await sleep(500);
    await run("document.querySelector('textarea').focus(); __trace.start()");
    await type("One more thing");
    await sleep(100);
    await run("document.querySelector('textarea').form.requestSubmit()");
    await sleep(1500);
    return (frames) => ({ ok: last(frames).gap <= 1 && !last(frames).newest, end: last(frames).gap, smoothFrames: frames.filter((f, i) => i > 0 && Math.abs(f.top - frames[i - 1].top) > 1).length });
  },
  fling: async ({ run, fling }) => {
    await run("__trace.start(); __trace.stream(200, 2)");
    await fling(-90);
    await sleep(500);
    const up = await run("(() => { const p = __trace.pane(); return p.scrollHeight - p.scrollTop - p.clientHeight; })()");
    await run("__trace.endStream()");
    for (let i = 0; i < 3 && (await run("(() => { const p = __trace.pane(); return p.scrollHeight - p.scrollTop - p.clientHeight; })()")) > 1; i++) await fling(200);
    await run("__trace.stream(200, 2)");
    await sleep(1200);
    return (frames) => {
      const turn = frames.findIndex((f) => f.top === Math.min(...frames.map((g) => g.top)));
      const arrived = frames.findIndex((f, i) => i > turn && f.gap <= 1);
      return { ok: up > 100 && arrived !== -1 && behind(frames.slice(arrived + 2)) === 0 && !last(frames).newest, wentUp: Math.round(up), backwardGoingDown: backward(frames.slice(turn)), framesBehindAfter: arrived === -1 ? null : behind(frames.slice(arrived + 2)), newestAtEnd: last(frames).newest };
    };
  },
  resize: async ({ run, size }) => {
    await run("__trace.start()");
    for (const height of [860, 780, 700, 760, 840, 900]) {
      await size(1440, height);
      await sleep(120);
    }
    await sleep(500);
    return (frames) => ({ ok: behind(frames) === 0, framesBehind: behind(frames), end: last(frames).gap });
  },
  keyboard: async ({ run, key }) => {
    await run("(() => { const p = __trace.pane(); p.tabIndex = -1; p.focus({ preventScroll: true }); })(); __trace.start(); __trace.stream(400, 2)");
    await key("PageUp", 33);
    await sleep(900);
    const up = await run("(() => { const p = __trace.pane(); return p.scrollHeight - p.scrollTop - p.clientHeight; })()");
    await key("End", 35);
    await sleep(1200);
    return (frames) => ({ ok: up > 100 && last(frames).gap <= 1, wentUp: Math.round(up), end: last(frames).gap });
  },
  quote: async ({ run, press, fling }) => {
    await fling(-30);
    await sleep(500);
    await run("__trace.start()");
    await press(`[...document.querySelectorAll("button[aria-label='Show the quoted message']")].find((b) => b.getBoundingClientRect().top > 160 && b.getBoundingClientRect().bottom < 700)`);
    await sleep(900);
    const flashed = await run(`(() => { const r = document.querySelector(".message-flash")?.getBoundingClientRect(); const box = __trace.pane().getBoundingClientRect(); return r !== undefined && r.top > box.top && r.top < box.bottom; })()`);
    await run(`__trace.message("Another line")`);
    await sleep(700);
    return (frames) => ({ ok: flashed && last(frames).gap > 1, inView: flashed, end: last(frames).gap });
  },
  search: async ({ run, type, press, key }) => {
    await run("__trace.start()");
    await press(`document.querySelector('button[aria-label="Search this thread"]')`);
    await sleep(500);
    await type("gym is monthly");
    await sleep(900);
    await key("Enter", 13);
    await sleep(900);
    const seen = await run(`(() => { const current = CSS.highlights.get("thread-match-current"); const range = current && [...current][0]; if (!range) return "no match"; const r = range.getBoundingClientRect(); const box = __trace.pane().getBoundingClientRect(); return r.top > box.top && r.bottom < box.bottom ? "in view" : "out of view"; })()`);
    const before = await run("__trace.pane().scrollTop");
    await run(`__trace.message("Another line")`);
    await sleep(700);
    return (frames) => ({ ok: seen === "in view" && Math.abs(last(frames).top - before) <= 1, seen, movedByMessage: last(frames).top - before });
  },
  "reduced-newest": async ({ run, fling, press }) => {
    await fling(-120);
    await sleep(600);
    await run("__trace.start()");
    await press(NEWEST);
    await sleep(600);
    return (frames) => ({ ok: last(frames).gap <= 1 && new Set(frames.map((f) => f.top)).size <= 2, end: last(frames).gap, positions: new Set(frames.map((f) => f.top)).size });
  },
};
const OPTIONS = {
  open: { early: true },
  pill: { query: "fixtures=normal" },
  "pill-then-message": { query: "fixtures=normal" },
  older: { query: "fixtures=chat-rich&threadUnits=24" },
  "older-agent-only": { query: "fixtures=chat-rich&threadUnits=24" },
  "older-below-top": { query: "fixtures=chat-rich&threadUnits=24" },
  "reduced-newest": { reduced: true },
};

const summary = {};
let failed = false;
try {
  for (const [name, scenario] of Object.entries(SCENARIOS)) {
    if (only !== undefined && !only.includes(name)) continue;
    const page = await open(OPTIONS[name]);
    try {
      const measure = await scenario(page);
      const { frames, writes } = await page.run("__trace.stop()");
      const { ok, ...numbers } = measure(frames);
      summary[name] = { ok, ...numbers, frames: frames.length, writes };
      writeFileSync(join(out, `${name}.json`), JSON.stringify({ summary: summary[name], frames }));
      await page.shot(name);
    } catch (error) {
      summary[name] = { ok: false, error: error.message };
    }
    failed ||= !summary[name].ok;
    console.log(summary[name].ok ? "PASS" : "FAIL", name, JSON.stringify(summary[name]));
    await page.close();
  }
  writeFileSync(join(out, "summary.json"), JSON.stringify(summary, null, 2));
} finally {
  socket.close();
  browser.kill();
  if (server !== null) process.kill(-server.pid);
  await sleep(300);
  rmSync(profile, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
