/**
 * The visual loop: serves Thaali against the fixture transport, captures every page in every
 * scenario and width in a WKWebView (the engine Tauri uses on macOS), runs the DOM checks on
 * each capture, and writes screenshots, results.json and report.md under `--out`.
 *
 * Usage: node visual/run.mjs --out <dir> [--pages hath,system] [--scenarios normal,asking]
 *        [--widths 1440,900x700,1080x1920] [--interact] [--flows] [--prod]
 *
 * `--prod` serves a production-shaped (minified, code-split) build instead of the dev server; the code-viewer pages (`gallery-code-*`) then also catch bundling faults.
 * The run fails when a viewer shows its error text (`viewer-error` finding).
 *
 * `--polish` runs only the refinement captures (thread pill, thread scroll edges (blur does not render in WKWebView), System tile, Home timeline tile, Hath hover, Day view and its rail
 * at three sizes, session popovers with long content at the window's edges, Month, Segmented states); set `SNAP_DARK=1` for the dark scheme.
 *
 * `--flows` adds the scripted flows (agent sheet, toasts, System task rows and logs, chat thread) at
 * 1440 wide in the `normal`, `asking` and `long` scenarios; `--flows-only` runs just those, and `--flow <name>` just the flows
 * whose name starts with it (`--flow chaavi`).
 */
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { ensureServer, ensureTool, ORIGIN } from "./harness.mjs";
import { inPlaceJobs } from "./inplace.mjs";
import { completionJobs, dragJobs, linkMenuJobs, tabRow } from "./links.mjs";
import { commandJobs } from "./command.mjs";
import { composedJobs } from "./composed.mjs";

const here = dirname(fileURLToPath(import.meta.url));

const PAGES = { home: "/", hath: "/hath", yaad: "/yaad", planner: "/planner", "planner-week": "/planner?view=week", "planner-month": "/planner?view=month", "planner-someday": "/planner?someday=1", "home@11": "/?clock=11:00", "home@1320": "/?clock=13:20", "home@1500": "/?clock=15:00", "home@2230": "/?clock=22:30", "home@0020": "/?clock=00:20", "home@0600": "/?clock=06:00", "home@0950": "/?clock=09:50", "home@1030": "/?clock=10:30", "home@1210": "/?clock=12:10", "home@1510": "/?clock=15:10", "home@2345": "/?clock=23:45", "week@11": "/planner?view=week&clock=11:00", "week-past": "/planner?view=week&clock=11:00&date=2026-11-11", "week-future": "/planner?view=week&clock=11:00&date=2026-11-30", "week@8": "/planner?view=week&clock=08:00", "week-mid": "/planner?view=week&clock=14:20&clockdays=-3", "planner@11": "/planner?clock=11:00", "planner@1320": "/planner?clock=13:20", "week@1320": "/planner?view=week&clock=13:20", system: "/system", chaavi: "/chaavi", ghar: "/ghar", "gallery-buttons": "/?gallery=button.family", "gallery-tabmarks": "/?gallery=web.tabmarks", "gallery-reveal-range": "/?gallery=files.reveal.range", ...Object.fromEntries(["plain", "onelight", "manylights"].map((c) => [`gallery-titlebar-${c}`, `/?gallery=shell.titlebar.${c}`])), ...Object.fromEntries(["login", "permission", "pin"].map((c) => [`gallery-prompt-${c}`, `/?gallery=prompt.${c}`])), "gallery-agent-rows": "/?gallery=agent.rows", "gallery-rail-status": "/?fixtures=normal&gallery=rail.status", "gallery-rail-status-narrow": "/?fixtures=normal&gallery=rail.status.narrow", "gallery-rail-status-reduced": "/?fixtures=normal&gallery=rail.status.reduced", ...Object.fromEntries(["working", "waiting", "idle", "stopped", "tasks-mixed", "tasks-idle", "tasks-asleep", "tasks-none"].map((c) => [`gallery-sheet-${c}`, `/?gallery=agent.sheet.${c}`])), ...Object.fromEntries(["working", "idle", "narrow"].map((c) => [`gallery-thread-header-${c}`, `/?gallery=thread.header.${c}`])), "gallery-pill-stack": "/?fixtures=normal&gallery=thread.pill.stack", ...Object.fromEntries(["py", "txt", "md", "tex", "makefile", "mdsource", "xml", "json", "swift", "noext", "constructor"].map((c) => [`gallery-code-${c}`, `/?gallery=files.code.${c}`])), ...Object.fromEntries(["docx", "xlsx", "csv", "pptx", "zip", "targz", "pdf", "mp3", "webm", "mp4", "svg", "heic", "ipynb", "unknown"].map((c) => [`gallery-view-${c}`, `/?gallery=files.view.${c}`])), ...Object.fromEntries(["browser.narrow", "browser", "browser.wide", "terminal.narrow", "terminal", "terminal.tall"].map((c) => [`gallery-preview-${c}`, `/?gallery=task.preview.${c}`])) };
const SCENARIOS = ["normal", "loading", "offline", "blip", "module-offline", "errors", "empty", "long", "many", "asking"];
/** Width by height; the portrait monitor is 1080x1920. */
const SIZES = { "1440": [1440, 900], "900": [900, 700], "1920": [1920, 1080], "1080x1920": [1080, 1920] };
/** How long each scenario waits before its first capture. */
const SETTLE_MS = { loading: 900, blip: 6500, many: 4500, live: 9000 };

function args() {
  const out = {};
  // The scheme is forced by the flag, never taken from the OS: anything but SNAP_DARK=1 is light.
  process.env.SNAP_DARK = process.env.SNAP_DARK === "1" ? "1" : "0";
  const argv = process.argv.slice(2);
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith("--")) throw new Error(`unexpected argument ${argv[i]}`);
    const key = argv[i].slice(2);
    out[key] = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[++i] : true;
  }
  if (typeof out.out !== "string") throw new Error("--out <dir> is required");
  return out;
}

function list(value, all) {
  return typeof value === "string" ? value.split(",") : all;
}

/** Steps after the first settled capture: expand something, watch the transition, hover. */
function interactionSteps(tag) {
  return [
    { eval: "window.__mountSince = performance.now(); 0" },
    { click: '[aria-expanded="false"]' },
    { wait: 120 },
    { shot: `${tag}~expand-120ms.png` },
    { wait: 520 },
    { shot: `${tag}~expand-640ms.png` },
    { checks: "after-expand" },
    { hover: "button, a[href]" },
    { wait: 200 },
    { shot: `${tag}~hover.png` },
  ];
}

/** Clicks the expandable whose title starts with `prefix`: its button holds no text, so it is found through the title it is named by. */
const toggleTitled = (prefix) => `(() => { const b = [...document.querySelectorAll("button[aria-expanded][aria-labelledby]")].find((x) => document.getElementById(x.getAttribute("aria-labelledby"))?.textContent.startsWith(${JSON.stringify(prefix)})); b?.click(); })(); 0`;
/** Waits (up to 5 s) for the page to show `selector`, so a step does not run before the app has rendered what it presses. */
const waitForSelector = (selector) => ({ waitFor: `document.querySelector(${JSON.stringify(selector)})` });
const sidebarRow = (agent) => `[...document.querySelectorAll("button")].find((b) => b.textContent.includes("${agent}"))?.click()`;
/** Opens `agent`'s thread from the rail once its row has rendered, and waits for the thread's header, so what follows never runs against a page still loading. */
const openThread = (agent) => [{ waitFor: `[...document.querySelectorAll("button")].some((b) => b.textContent.includes("${agent}"))` }, { eval: sidebarRow(agent) }, waitForSelector('button[aria-label="Back to conversations"]')];
/** Clicks the first element matching `selector` whose text holds `text`. */
const clickText = (selector, text) => `[...document.querySelectorAll(${JSON.stringify(selector)})].find((b) => b.textContent.includes(${JSON.stringify(text)}))?.click(); 0`;
/** Types `value` into the first input matching `selector` the way a person does, so React sees it. */
const typeInto = (selector, value) =>
  `(() => { const el = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(el.constructor.prototype, "value").set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event("input", { bubbles: true })); })(); 0`;
/** Logs a console error naming `text` when the page does not show it (ignoring case, as caps labels read) (or, with `gone`, still shows it), so the report lists a flow whose action did nothing. */
const expectText = (text, gone = false) => `(() => { if (document.body.innerText.toLowerCase().includes(${JSON.stringify(text.toLowerCase())}) === ${gone}) console.error(${JSON.stringify(`flow expected ${gone ? "no " : ""}${text}`)}); })(); 0`;
/** Presses `key` in the first element matching `selector`. */
const pressKey = (selector, key) => `document.querySelector(${JSON.stringify(selector)}).dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(key)}, bubbles: true })); 0`;
const emit = (event) => `window.__fixtures.emit("hath", "/events", ${JSON.stringify({ ...event, at: "NOW" }).replace('"NOW"', "new Date().toISOString()")}); 0`;
const message = (seq, content) => ({ type: "message", agent_id: "finance-specialist", from_agent_id: "finance-specialist", to_agent_id: null, content, seq });

/** Presses `key` in the focused element. */
const pressActive = (key) => `document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(key)}, bubbles: true })); 0`;
/** Presses on the Someday card titled `title` and drags it over the `tile`th day tile; `blocked` only names the case. The press stays down until {@link dragRelease}. */
const dragCard = (title, tile, blocked) => `(() => { const card = [...document.querySelectorAll("[data-card]")].find((c) => c.getAttribute("aria-label") === ${JSON.stringify(title)}); const r = card.getBoundingClientRect(); const t = document.querySelectorAll("[data-drop^=day]")[${tile}].getBoundingClientRect(); card.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, clientX: r.x + r.width / 2, clientY: r.y + 60 })); window.dispatchEvent(new PointerEvent("pointermove", { clientX: r.x + r.width / 2 + 20, clientY: r.y + 90 })); window.dispatchEvent(new PointerEvent("pointermove", { clientX: t.x + t.width / 2, clientY: t.y + t.height / 2 })); ${blocked ? "" : ""} 0 })()`;
/** Releases the press {@link dragCard} started over the `tile`th day tile. */
const dragRelease = (tile) => `(() => { const t = document.querySelectorAll("[data-drop^=day]")[${tile}].getBoundingClientRect(); window.dispatchEvent(new PointerEvent("pointerup", { clientX: t.x + t.width / 2, clientY: t.y + t.height / 2 })); 0 })()`;

/** The live status pill (what Hath's presence says an agent is doing), built from Hath's own `agent_presence` payload: working before any block exists, with a block, with no activity (a reminder wake), going idle, and after a reload. Each checks the pill with its word and dots shows at a real size and no thin line is drawn instead. */
function pillJobs() {
  const presenceOf = (agent_id, state, activity) => emit({ type: "agent_presence", agent_id, presence: { state, activity, waiting_on: [], since: null } });
  const read = (expectPill) => `(() => { const column = document.querySelector("[data-pill-column].pointer-events-none"); const pill = column?.querySelector(".work-pill--working, .work-pill--waiting"); const r = pill?.getBoundingClientRect(); const stray = column ? [...column.querySelectorAll("*")].filter((n) => { const b = n.getBoundingClientRect(); return b.width > 0 && b.width <= 2 && b.height >= 10; }).length : 0; const text = pill?.textContent.trim() ?? ""; const dots = pill ? pill.querySelectorAll("canvas, .work-pill__dots, [data-dots], svg circle, i").length : 0; const ok = ${expectPill} ? !!pill && r.width >= 70 && r.height >= 24 && /working|waiting/.test(text) && stray === 0 : !pill && stray === 0; return (ok ? "PASS " : "FAIL ") + (pill ? "pill " + Math.round(r.width) + "x" + Math.round(r.height) + " text " + JSON.stringify(text) + " dots " + dots : "no pill") + " stray " + stray; })()`;
  const open = (agent) => [
    { eval: `localStorage.setItem("thaali.railWidth", "560"); 0` },
    { eval: "location.reload(); 0" },
    { wait: 3500 },
    { eval: sidebarRow(agent) },
    { wait: 1200 },
    { eval: `document.querySelector('[placeholder="Message agent"]') ? 0 : ${sidebarRow(agent)}` },
    { wait: 1200 },

    { eval: `document.querySelector('[placeholder="Message agent"]') ? 0 : ${sidebarRow(agent)}` },
    { wait: 1200 },
    { eval: `document.querySelector('[placeholder="Message agent"]') ? 0 : ${sidebarRow(agent)}` },
    { wait: 1200 },
  ];
  // A real pointer reaches the live pill: the element under its centre is the pill's own button (the row it sits in is pointer-events: none).
  const hitPill = `(() => { const b = document.querySelector(".work-pill--float .work-pill__head--button"); if (!b) return "no pill button"; const r = b.getBoundingClientRect(); const at = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2); const ok = b.contains(at); if (!ok) console.error("flow: a pointer cannot reach the live pill"); return ok ? "pill reachable" : "pill NOT reachable"; })()`;
  const clickPill = `document.querySelector(".work-pill--float .work-pill__head--button")?.click() ?? console.error("flow: the live pill has nothing to press"); 0`;
  const job = (name, steps) => ({ name: `flow-pill-${name}`, url: `${ORIGIN}/?fixtures=normal`, width: 1440, height: 900, settleMs: 2500, steps });
  return [
    // Idle agent, then Hath says working: no block exists in /thread yet (a running block may hold no entries right after the message).
    job("working-no-block", [...open("schedule-specialist"), { eval: presenceOf("schedule-specialist", "working", "Thinking") }, { wait: 1600 }, { shot: "flow-pill-working-no-block.png" }, { eval: read(true) }, { eval: presenceOf("schedule-specialist", "idle", null) }, { wait: 1200 }, { eval: read(false) }]),
    // A reminder wake: working with no activity text.
    job("working-no-activity", [...open("schedule-specialist"), { eval: presenceOf("schedule-specialist", "working", null) }, { wait: 1600 }, { shot: "flow-pill-working-no-activity.png" }, { eval: read(true) }]),
    // Working with its running block in /thread (the fixture's finance-specialist), then the same after a reload.
    job("working-with-block", [...open("finance-specialist"), { wait: 800 }, { shot: "flow-pill-working-with-block.png" }, { eval: read(true) }, { eval: "location.reload(); 0" }, { wait: 3500 }, { eval: sidebarRow("finance-specialist") }, { wait: 1500 }, { shot: "flow-pill-after-reload.png" }, { eval: read(true) }]),
    // The pill's own transitions, frame by frame: idle, working, opened (mid-way and open), closed (mid-way and shut), idle again. The pill with no block (nothing to open yet) is tried too.
    job("sequence", [...open("finance-specialist"), { wait: 600 }, { shot: "flow-pill-seq-1-working.png" }, { eval: hitPill }, { eval: clickPill }, { wait: 60 }, { shot: "flow-pill-seq-2-opening.png" }, { wait: 120 }, { shot: "flow-pill-seq-3-opening.png" }, { wait: 700 }, { shot: "flow-pill-seq-4-open.png" }, { eval: clickPill }, { wait: 60 }, { shot: "flow-pill-seq-5-closing.png" }, { wait: 120 }, { shot: "flow-pill-seq-6-closing.png" }, { wait: 600 }, { shot: "flow-pill-seq-7-shut.png" }, { eval: presenceOf("finance-specialist", "idle", null) }, { wait: 150 }, { shot: "flow-pill-seq-8-leaving.png" }, { wait: 900 }, { shot: "flow-pill-seq-9-idle.png" }]),
    job("sequence-no-block", [...open("schedule-specialist"), { shot: "flow-pill-nb-0-idle.png" }, { eval: presenceOf("schedule-specialist", "working", "Thinking") }, { wait: 80 }, { shot: "flow-pill-nb-1-entering.png" }, { wait: 600 }, { shot: "flow-pill-nb-2-working.png" }, { eval: clickPill }, { wait: 700 }, { shot: "flow-pill-nb-3-clicked.png" }]),
    // Waiting on a helper.
    job("waiting", [...open("schedule-specialist"), { eval: presenceOf("schedule-specialist", "waiting", "Waiting on a terminal helper") }, { wait: 1600 }, { shot: "flow-pill-waiting.png" }, { eval: read(true) }]),
  ];
}

/** The presence flows: the rail, the thread header, the Hath list and graph and the popover for agents in each presence state, and the `thinking` scenario's streamed thoughts over time (the script repeats every 20 s). */
function presenceJobs() {
  const job = (name, scenario, route, steps, { settleMs = 2500, height = 900, width = 1440 } = {}) => ({ name: `flow-presence-${name}~${scenario}`, url: `${ORIGIN}${route}${route.includes("?") ? "&" : "?"}fixtures=${scenario}`, width, height, settleMs, steps });
  const shots = (tag, scenario, times) => times.flatMap((t, i) => [{ wait: i === 0 ? t : t - times[i - 1] }, { shot: `flow-presence-${tag}~${scenario}~${t}ms.png` }]);
  return [
    job("rail", "normal", "/", [{ wait: 600 }, { shot: "flow-presence-rail~normal.png" }]),
    job("rail-narrow", "normal", "/", [{ wait: 600 }, { shot: "flow-presence-rail-narrow~normal.png" }], { width: 700 }),
    job("thread", "normal", "/", [{ eval: sidebarRow("finance-specialist") }, { wait: 900 }, { shot: "flow-presence-thread~normal.png" }]),
    job("thread-idle", "normal", "/", [{ eval: sidebarRow("health-specialist") }, { wait: 900 }, { shot: "flow-presence-thread-idle~normal.png" }]),
    job("list", "normal", "/hath?view=list", [{ wait: 900 }, { shot: "flow-presence-list~normal.png" }]),
    job("list-narrow", "normal", "/hath?view=list", [{ wait: 900 }, { shot: "flow-presence-list-narrow~normal.png" }], { width: 760, height: 700 }),
    job("graph-hover", "normal", "/hath", [{ hover: 'circle[aria-label="Open finance-specialist"]' }, { wait: 500 }, { shot: "flow-presence-graph-hover~normal.png" }]),
    job("tile", "normal", "/", [{ wait: 800 }, { shot: "flow-presence-tile~normal.png" }]),
    job("sheet-working", "thinking", "/hath?agent=finance-specialist", shots("sheet-working", "thinking", [2000, 4600, 7500])),
    job("rail-thinking", "thinking", "/", shots("rail-thinking", "thinking", [2200, 4600, 7000, 9800, 17500])),
    job("thread-thinking", "thinking", "/", [{ eval: sidebarRow("finance-specialist") }, ...shots("thread-thinking", "thinking", [2200, 4600, 7000, 9800, 17500])]),
    job("thread-thinking-narrow", "thinking", "/", [{ eval: sidebarRow("finance-specialist") }, ...shots("thread-thinking-narrow", "thinking", [2400, 7000])], { width: 600 }),
  ];
}

/**
 * The rail's rows (`--flow now`): in the app, the rows moving as an agent starts, another finishes and a third is read, with
 * an unread row's position sampled every frame (`window.__tileSamples`, printed into results) so the frames prove it glides rather
 * than jumps; then hover, keyboard focus moved by the arrow keys, the right-click menu and Stop's confirmation.
 */
function nowJobs() {
  const presence = (agent_id, state, activity = null) => emit({ type: "agent_presence", agent_id, presence: { state, activity, waiting_on: [], standing: null, since: null } });
  /** Records the rect of the pinned row named `name` each time it moves. */
  const sample = (name) =>
    `(() => { window.__tileSamples = []; let last = null; const tick = () => { const tile = [...document.querySelectorAll(".rail-row")].find((el) => el.textContent.startsWith(${JSON.stringify(name)})); const r = tile?.getBoundingClientRect(); const at = r ? Math.round(r.left) + "," + Math.round(r.top) : null; if (at !== last) { window.__tileSamples.push([performance.now() | 0, at]); last = at; } requestAnimationFrame(tick); }; tick(); })(); 0`;
  /** Records the top of the rail row named `name` each time it moves (null while it is pinned). */
  const sampleRow = (name) =>
    `(() => { window.__rowSamples = []; let last; const tick = () => { const row = [...document.querySelectorAll(".rail-row")].find((el) => el.textContent.startsWith(${JSON.stringify(name)})); const top = row ? Math.round(row.getBoundingClientRect().top) : null; if (top !== last) { window.__rowSamples.push([performance.now() | 0, top]); last = top; } requestAnimationFrame(tick); }; tick(); })(); 0`;
  const frames = (tag, times) => times.flatMap((t, i) => [{ wait: i === 0 ? t : t - times[i - 1] }, { shot: `flow-now-${tag}~${t}ms.png` }]);
  const tile = (name) => `[...document.querySelectorAll(".rail-row")].find((el) => el.textContent.startsWith(${JSON.stringify(name)}))`;
  const reflow = {
    name: "flow-now-reflow",
    url: `${ORIGIN}/?fixtures=normal`,
    width: 1440,
    height: 900,
    settleMs: 2500,
    steps: [
      { shot: "flow-now-reflow~start.png" },
      { eval: sample("health-specialist") },
      { eval: presence("schedule-specialist", "working", "Searching memory") },
      ...frames("start-agent", [90, 220, 400, 1200]),
      { eval: presence("coding-manager", "idle") },
      ...frames("finish-agent", [90, 220, 400, 1200]),
      { eval: emit({ type: "thread_read", agent_id: "career-manager", read_seq: 1180, unread: 0 }) },
      ...frames("read-agent", [90, 220, 400, 1200]),
      { eval: "JSON.stringify(window.__tileSamples)" },
      { eval: sampleRow("efficiency-specialist") },
      { eval: [presence("finance-specialist", "idle"), presence("schedule-specialist", "idle"), presence("networking-specialist", "idle")].join(";") },
      { eval: emit({ type: "thread_read", agent_id: "finance-specialist", read_seq: 1300, unread: 0 }) },
      { eval: emit({ type: "thread_read", agent_id: "health-specialist", read_seq: 1181, unread: 0 }) },
      ...frames("unpin-all", [90, 220, 400, 1200]),
      { eval: presence("efficiency-specialist", "working", "Reading gradescope.com") },
      ...frames("pin-first", [90, 220, 400, 1200]),
      { eval: "JSON.stringify(window.__rowSamples)" },
      { eval: presence("efficiency-specialist", "idle") },
      { wait: 1200 },
      { eval: presence("finance-specialist", "working", "Reading piazza.com") },
      { eval: presence("schedule-specialist", "working", "Searching memory") },
      { eval: presence("networking-specialist", "waiting") },
      { wait: 1500 },
      { hover: ".rail-row" },
      { wait: 300 },
      { shot: "flow-now-hover.png" },
      { eval: `document.documentElement.dataset.input = "keyboard"; ${tile("finance-specialist")}.focus({ focusVisible: true }); 0` },
      { eval: `document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })); 0` },
      /* The harness page is not key, so :focus-visible never matches; the shot forces the row's own :focus-visible declarations onto the focused row. */
      { eval: `(() => { const st = document.createElement("style"); st.textContent = ".rail-row[data-forced-focus]{outline:2px solid var(--sage-deep);outline-offset:-2px}"; document.head.append(st); document.activeElement.setAttribute("data-forced-focus", ""); })(); 0` },
      { wait: 300 },
      { shot: "flow-now-focus-arrow.png" },
      { eval: `document.activeElement.textContent.slice(0, 30) + " | focus-visible " + document.activeElement.matches(":focus-visible") + " | outline " + getComputedStyle(document.activeElement).outlineStyle + " | input " + document.documentElement.dataset.input` },
      { eval: `(() => { const b = ${tile("finance-specialist")}.getBoundingClientRect(); ${tile("finance-specialist")}.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: b.x + b.width / 2, clientY: b.y + b.height / 2 })); })(); 0` },
      { wait: 400 },
      { shot: "flow-now-menu.png" },
      { eval: clickText("[role=menuitem]", "Stop") },
      { wait: 600 },
      { shot: "flow-now-stop-confirm.png" },
    ],
  };
  /** One recency list (unread rows with a bubble, one of them also working): a working row, a waiting row, idle rows with their last message. */
  const mixed = {
    name: "flow-now-mixed",
    url: `${ORIGIN}/?fixtures=normal`,
    width: 1440,
    height: 900,
    settleMs: 2500,
    steps: [
      { eval: presence("career-manager", "working", "Reading gradescope.com") },
      { eval: presence("finance-specialist", "working", "Reading piazza.com") },
      { eval: emit({ type: "agent_presence", agent_id: "schedule-specialist", presence: { state: "waiting", activity: null, waiting_on: [{ kind: "agent", agent_id: "career-manager" }], standing: null, since: null } }) },
      { wait: 1500 },
      { shot: "flow-now-mixed.png" },
    ],
  };
  return [reflow, mixed];
}

/**
 * Search in a thread (`--flow thread-search`), in the narrowest (260 px), default and widest (560 px) rail, on the `chat-rich`
 * thread (links, a table, headings, bold, code): closed with the magnifier; growing into the field mid-motion; open (the focus
 * and the capsule's width read back); typed with every match washed and the newest current;
 * two Enters later (the current match older, scrolled to the middle); Shift+Enter; No matches; and closed again by Escape,
 * shrinking back mid-motion, with the highlight count read back from the page each time so a search that painted nothing
 * shows in the results, and where the focus returned.
 */
function threadSearchJobs() {
  const read = `(() => JSON.stringify({ status: document.querySelector("[role=search] [role=status]")?.textContent ?? null, matches: CSS.highlights?.get("thread-match")?.size ?? null, current: CSS.highlights?.get("thread-match-current")?.size ?? null, at: (() => { const r = [...(CSS.highlights?.get("thread-match-current") ?? [])][0]; if (!r) return null; const b = r.getBoundingClientRect(); return [r.toString(), r.startContainer.parentElement?.closest("[data-message-key]")?.textContent.slice(0, 40), Math.round(b.top), Math.round(b.width)]; })(), bar: document.querySelector("[role=search]") !== null }))()`;
  const job = (tag, width) => ({
    name: `flow-thread-search-${tag}`,
    url: `${ORIGIN}/?fixtures=chat-rich`,
    width,
    height: 900,
    settleMs: 2500,
    steps: [
      { eval: `localStorage.setItem("thaali.railWidth", ${JSON.stringify(String(tag === "wide" ? 560 : tag === "narrowest" ? 260 : 300))}); 0` },
      { eval: "location.reload(); 0" },
      { wait: 2500 },
      { eval: sidebarRow("schedule-specialist") },
      { wait: 1200 },
      { shot: `flow-thread-search-${tag}~closed.png` },
      {
        // The header's round icon buttons draw their glyph centred: the glyph's box centre within 0.5 px of the circle's centre, and the circle a true circle.
        eval: `(() => { const out = []; const check = (name, circle, svg) => { if (!circle || !svg) { out.push("FAIL " + name + " missing"); return; } const c = circle.getBoundingClientRect(); const g = svg.querySelector("path").getBoundingClientRect(); const dx = g.left + g.width / 2 - (c.left + c.width / 2); const dy = g.top + g.height / 2 - (c.top + c.height / 2); out.push((Math.abs(dx) <= 0.5 && Math.abs(dy) <= 0.5 && Math.abs(c.width - c.height) < 0.01 ? "PASS " : "FAIL ") + name + " dx " + dx.toFixed(2) + " dy " + dy.toFixed(2) + " box " + c.width + "x" + c.height); }; const back = document.querySelector('button[aria-label="Back to conversations"]'); const search = document.querySelector(".thread-search"); check("back", back, back && back.querySelector("svg")); check("search", search, search && search.querySelector("svg")); return out.join("; "); })()`,
      },
      { click: 'button[aria-label="Search this thread"]' },
      { wait: 110 },
      { shot: `flow-thread-search-${tag}~growing.png` },
      { wait: 400 },
      { shot: `flow-thread-search-${tag}~open.png` },
      { eval: `document.activeElement?.getAttribute("aria-label") + " | capsule " + Math.round(document.querySelector(".thread-search").getBoundingClientRect().width)` },
      { eval: typeInto("input[aria-label='Search this thread']", "statement") },
      { wait: 900 },
      { shot: `flow-thread-search-${tag}~matches.png` },
      { eval: read },
      { eval: pressActive("Enter") },
      { eval: pressActive("Enter") },
      { wait: 900 },
      { shot: `flow-thread-search-${tag}~current-older.png` },
      { eval: read },
      { eval: `document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true })); 0` },
      { wait: 700 },
      { eval: read },
      { eval: `document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", shiftKey: true, bubbles: true })); 0` },
      { wait: 700 },
      { shot: `flow-thread-search-${tag}~current-newest.png` },
      { eval: read },
      { eval: typeInto("input[aria-label='Search this thread']", "zzqx") },
      { wait: 500 },
      { shot: `flow-thread-search-${tag}~none.png` },
      { eval: read },
      { eval: `(() => { window.__capsule = []; const t0 = performance.now(); const tick = () => { const w = Math.round(document.querySelector(".thread-search").getBoundingClientRect().width); window.__capsule.push([Math.round(performance.now() - t0), w]); if (performance.now() - t0 < 600) requestAnimationFrame(tick); }; requestAnimationFrame(tick); })(); 0` },
      { eval: pressActive("Escape") },
      { wait: 120 },
      { shot: `flow-thread-search-${tag}~closing.png` },
      { wait: 500 },
      { shot: `flow-thread-search-${tag}~closed-again.png` },
      { eval: read },
      { eval: `document.activeElement?.getAttribute("aria-label") + " | capsule " + Math.round(document.querySelector(".thread-search").getBoundingClientRect().width) + " | " + JSON.stringify(window.__capsule.filter((_, i) => i % 4 === 0))` },
    ],
  });
  return [job("narrow", 1440), job("wide", 1440), job("narrowest", 1440)];
}

/**
 * The thread's rhythm (`--flow thread-rhythm`), on the `chat-rich` thread in the default (300 px) and widest (560 px) rail:
 * the newest messages (his bubbles, an agent reply after him with its time alone, then a burst of agent one-liners on
 * fading lines) and the middle of the thread (long replies after long replies). Each capture reads back every gap in px
 * between consecutive blocks, and above and below each time row, so evenness is measured rather than eyeballed.
 */
function threadRhythmJobs() {
  const measure = `(() => { const rows = [...document.querySelectorAll(".thread-list > .thread-row")]; const out = []; for (let i = 1; i < rows.length; i++) { const prev = rows[i - 1].getBoundingClientRect(); const row = rows[i]; const time = row.querySelector(":scope > .thread-time"); const text = row.querySelector(":scope > .thread-agent-text"); const r = row.getBoundingClientRect(); if (r.bottom < 0 || r.top > innerHeight) continue; const kind = (rows[i - 1].querySelector(".thread-time") ? "agent" : "you") + ">" + (time ? (time.hasAttribute("data-line") ? "agent-line" : "agent-time") : "you") + (row.hasAttribute("data-tight") ? "-tight" : ""); out.push(kind + " " + Math.round(r.top - prev.bottom) + (time ? "/" + Math.round(text.getBoundingClientRect().top - time.getBoundingClientRect().bottom) : "")); } return out.join(" | "); })()`;
  const job = (tag, rail) => ({
    name: `flow-thread-rhythm-${tag}`,
    url: `${ORIGIN}/?fixtures=chat-rich`,
    width: 1440,
    height: 900,
    settleMs: 2500,
    steps: [
      { eval: `localStorage.setItem("thaali.railWidth", "${rail}"); 0` },
      { eval: "location.reload(); 0" },
      { wait: 2500 },
      { eval: sidebarRow("schedule-specialist") },
      { wait: 1500 },
      { shot: `flow-thread-rhythm-${tag}~newest.png` },
      { eval: measure },
      { eval: `(() => { const p = document.querySelector(".thread-list").closest(".scroll"); p.scrollTop = p.scrollHeight * 0.55; })(); 0` },
      { wait: 600 },
      { shot: `flow-thread-rhythm-${tag}~middle.png` },
      { eval: measure },
    ],
  });
  return [job("rail", 300), job("wide", 560)];
}

/**
 * The one tooltip (`--flow tooltip`) on the `chat-rich` thread: nothing yet 300 ms into a rest on the back button, shown
 * after the delay, the warm move to the search button (shown 150 ms later), a press then a move away (it must not come
 * back: the stale-hover bug), and a long link wrapping within 260 px. Each step reads back what tooltip is showing.
 */
function tooltipJobs() {
  const read = `(() => { const t = document.querySelector("[role=tooltip]"); if (!t) return "none"; const r = t.getBoundingClientRect(); return t.textContent + " @" + Math.round(r.width) + "x" + Math.round(r.height) + " o" + getComputedStyle(t).opacity; })()`;
  /** Moves the pointer onto the element `selector` names, out of the one it was on (WKWebView's synthetic mouse moves raise no pointer events, so the flow raises them). */
  const move = (selector) =>
    `(() => { const to = document.querySelector(${JSON.stringify(selector)}); const from = window.__on ?? null; if (from) from.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, pointerType: "mouse", relatedTarget: to })); to.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse", relatedTarget: from })); window.__on = to; })(); 0`;
  const press = `(() => { const el = window.__on; for (const type of ["pointerdown", "pointerup", "pointerdown", "pointerup"]) el.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerType: "mouse" })); })(); 0`;
  return [
    {
      name: "flow-tooltip",
      url: `${ORIGIN}/?fixtures=chat-rich`,
      width: 1440,
      height: 900,
      settleMs: 2500,
      steps: [
        ...openThread("schedule-specialist"),
        { wait: 800 },
        { eval: move('button[aria-label="Back to conversations"]') },
        { wait: 300 },
        { eval: read },
        { wait: 500 },
        { shot: "flow-tooltip~shown.png" },
        { eval: read },
        { eval: move('button[aria-label="Search this thread"]') },
        { wait: 160 },
        { shot: "flow-tooltip~warm.png" },
        { eval: read },
        { eval: press },
        { wait: 50 },
        { eval: read },
        { eval: move(".thread-list") },
        { wait: 900 },
        { shot: "flow-tooltip~after-double-click-and-leave.png" },
        { eval: read },
        { eval: '[...document.querySelectorAll("[data-tip-id] .chat-link")].find((a) => a.textContent.includes("consumerfinance"))?.scrollIntoView({ block: "center" }); 0' },
        { wait: 400 },
        { eval: `(() => { const to = [...document.querySelectorAll("[data-tip-id] .chat-link")].find((a) => a.textContent.includes("consumerfinance")); const from = window.__on; from.dispatchEvent(new PointerEvent("pointerout", { bubbles: true, pointerType: "mouse", relatedTarget: to })); to.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse", relatedTarget: from })); window.__on = to; })(); 0` },
        { wait: 800 },
        { shot: "flow-tooltip~long-link.png" },
        { eval: read },
      ],
    },
  ];
}

/**
 * The disclosures (`--flow disclosure`): every Expandable on the agent sheet (reminder and charter cards), the Chaavi folders and the Planner's Done fold, closed, hovered, open and keyboard-focused, in the rail's
 * default and a narrow window. Each capture reads back, for every header, the caret's vertical offset from the x-height
 * centre of its title's first line, its gap to the box's left edge and to the title, and its size, in px.
 */
function disclosureJobs() {
  const measure = `(() => { const c = document.createElement("canvas").getContext("2d"); const out = []; for (const h of document.querySelectorAll("[data-disclosure]")) { const svg = h.querySelector("[data-caret] svg"); const title = h.querySelector("[id]"); if (!svg || !title) continue; const cs = getComputedStyle(title); c.font = cs.font; const m = c.measureText("x"); const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2; const tr = title.getBoundingClientRect(); const top = tr.top + parseFloat(cs.paddingTop); const base = top + (lh - (m.fontBoundingBoxAscent + m.fontBoundingBoxDescent)) / 2 + m.fontBoundingBoxAscent; const xc = base - m.actualBoundingBoxAscent / 2; const r = svg.getBoundingClientRect(); const box = h.getBoundingClientRect(); out.push(h.dataset.disclosure + " dy " + (r.top + r.height / 2 - xc).toFixed(1) + " left " + Math.round(r.left - box.left) + " gap " + Math.round(tr.left - r.right) + " size " + Math.round(r.width)); } return out.join(" | "); })()`;
  const job = (name, route, steps, width = 1440, height = 900) => ({ name: `flow-disclosure-${name}`, url: `${ORIGIN}${route}`, width, height, settleMs: 3000, steps });
  const shot = (tag) => [{ shot: `flow-disclosure-${tag}.png` }, { eval: measure }];
  return [
    job("sheet", "/hath?agent=finance-specialist&fixtures=normal", [
      ...shot("sheet-closed"),
      { hover: '[data-disclosure="card"] button' },
      { eval: '[...document.querySelectorAll("[data-disclosure=card] > button")].forEach((b) => b.matches(":hover") || 0); 0' },
      { eval: 'document.querySelector("[data-disclosure=card] > button")?.click(); 0' },
      { wait: 700 },
      ...shot("sheet-open"),
      { eval: 'document.documentElement.dataset.input = "keyboard"; document.querySelectorAll("[data-disclosure=card] > button")[1]?.focus(); 0' },
      { wait: 300 },
      ...shot("sheet-focus"),
    ]),
    job("chaavi", "/chaavi?fixtures=normal", [...shot("chaavi")]),
    job("states", "/?fixtures=normal&gallery=disclosure.states", [...shot("states"), { eval: `(() => { const heads = document.querySelectorAll("[data-disclosure=card] > button"); heads[1].style.backgroundColor = "var(--hl-hover)"; heads[2].style.backgroundColor = "var(--hl-hover)"; document.documentElement.dataset.input = "keyboard"; heads[3].focus(); })(); 0` }, { wait: 300 }, ...shot("states-hover-focus")], 440, 760),
    job("planner", "/planner?view=day&fixtures=planner-done", [{ eval: '[...document.querySelectorAll("[data-disclosure=folder] button")].find((b) => b.closest("[data-disclosure]").textContent.includes("Done"))?.click(); 0' }, { wait: 700 }, ...shot("planner-done")]),
    job("sheet-narrow", "/hath?agent=finance-specialist&fixtures=normal", [...shot("sheet-narrow")], 900, 700),
  ];
}

/**
 * The bottom edge (`--flow bottom-fade`): a thread whose last thing is a Worked-for pill with no reply after it, scrolled to its end.
 * Reads back how far the lowest element's bottom sits above the top of the blur strip (never negative: the end padding holds
 * the whole last element clear of the effect), and every element carrying a fade mark (only real scrollers may: the thread's list once took the mask and veiled the last pill), in light and dark (SNAP_DARK).
 */
function bottomFadeJobs() {
  const clear = `(() => { const out = {}; for (const [name, pane] of [["thread", document.querySelector(".thread-list")?.parentElement]]) { if (!pane) { out[name] = "no pane "; continue; } pane.scrollTop = pane.scrollHeight; const strip = [...pane.parentElement.querySelectorAll(".scroll-edge--bottom")].at(0) ?? pane.parentElement.parentElement.querySelector(".scroll-edge--bottom"); const last = name === "thread" ? pane.querySelector(".thread-list").lastElementChild : [...pane.querySelectorAll("button")].at(-1); out[name] = Math.round(strip.getBoundingClientRect().top - last.getBoundingClientRect().bottom); } return JSON.stringify(out); })()`;
  return [{
    name: "flow-bottom-fade-pill",
    url: `${ORIGIN}/?fixtures=normal`,
    width: 1440,
    height: 900,
    settleMs: 2500,
    steps: [
      { eval: sidebarRow("finance-specialist") },
      { wait: 1800 },
      { eval: `window.__fixtures.endWork("finance-specialist"); 0` },
      { eval: emit({ type: "agent_presence", agent_id: "finance-specialist", presence: { state: "idle", activity: null, waiting_on: [], standing: null, since: null } }) },
      { eval: emit({ type: "work_changed", agent_id: "finance-specialist" }) },
      { wait: 1500 },
      { eval: clear },
      { wait: 600 },
      { shot: "flow-bottom-fade-pill.png" },
      { eval: clear },
      { eval: `[...document.querySelectorAll("[data-edge-top], [data-edge-bottom]")].map((el) => (el.className || el.tagName).toString().slice(0, 40) + " " + (el.hasAttribute("data-edge-top") ? "top " : "") + (el.hasAttribute("data-edge-bottom") ? "bottom" : "") + " mask " + (getComputedStyle(el).maskImage !== "none")).join(" | ") || "no marked element"` },
    ],
  }];
}

/**
 * An agent with no messages (`--flow empty-thread`): efficiency-specialist on `chat-rich`, idle and then working. Reads back the
 * halo, the status pill's place, any "View more" and every button the empty pane offers.
 */
function emptyThreadJobs() {
  const read = `JSON.stringify({ halo: !!document.querySelector("[class*='border-sage-line/70']"), viewMore: [...document.querySelectorAll("button")].some((b) => /view more/i.test(b.textContent)), pills: [...document.querySelectorAll(".work-pill")].map((p) => { const r = p.getBoundingClientRect(); return p.className.split(" ").filter((c) => c.startsWith("work-pill--")).join(",") + " y" + Math.round(r.top) + "-" + Math.round(r.bottom); }), buttons: [...document.querySelectorAll("[data-page] button, main button")].map((b) => b.textContent.trim()).filter(Boolean).slice(0, 12) })`;
  const job = (tag, steps, query = "") => ({ name: `flow-empty-thread-${tag}`, url: `${ORIGIN}/?fixtures=chat-rich${query}`, width: 1440, height: 900, settleMs: 2500, steps: [{ eval: sidebarRow("efficiency-specialist") }, { wait: 1800 }, ...steps] });
  const working = [
    { eval: emit({ type: "agent_presence", agent_id: "efficiency-specialist", presence: { state: "working", activity: "Reading gradescope.com", waiting_on: [], standing: null, since: null } }) },
    { wait: 1200 },
  ];
  return [
    job("idle", [{ shot: "flow-empty-thread-idle.png" }, { eval: read }]),
    job("idle-long", [{ shot: "flow-empty-thread-idle-long.png" }, { eval: read }], "&longBlock=150"),
    job("working-long", [...working, { shot: "flow-empty-thread-working-long.png" }, { eval: read }], "&longBlock=150"),
    job("working", [
      { eval: emit({ type: "agent_presence", agent_id: "efficiency-specialist", presence: { state: "working", activity: "Reading gradescope.com", waiting_on: [], standing: null, since: null } }) },
      { wait: 1200 },
      { shot: "flow-empty-thread-working.png" },
      { eval: read },
    ]),
  ];
}

/**
 * The status pill's stack of browser tabs and terminals (`--flow pill-stack`): every size on one sheet (none to nine, shut and spread),
 * the stack spreading under the pointer with a tool's tooltip, keyboard focus, the order turning (frames through the glide) and a
 * tool closing, the open card with its list and a block whose lines are links (working, waiting on an agent and two helpers, one
 * tool), and the real thread, where a press on the front icon opens that tab. Light by default, dark with SNAP_DARK=1.
 */
function pillStackJobs() {
  const job = (name, kase, steps, width = 720, height = 360) => ({ name: `flow-pill-stack-${name}`, url: `${ORIGIN}/?fixtures=normal&gallery=${kase}`, width, height, settleMs: 1800, steps });
  const shot = (name) => ({ shot: `flow-pill-stack-${name}.png` });
  const item = (index) => `document.querySelectorAll(".work-pill--float .tool-stack__item")[${index}]`;
  // The pointer arrives on a tool as DOM events too: the window's own mouse move does not always reach a small borderless window.
  const probe = (index) => ({ eval: `document.querySelectorAll("[data-probe]").forEach((n) => n.removeAttribute("data-probe")); (() => { const el = ${item(index)}; if (!el) return; el.setAttribute("data-probe", ""); for (const type of ["pointerover", "mouseover", "pointermove", "mousemove"]) el.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: el.getBoundingClientRect().x + 6, clientY: el.getBoundingClientRect().y + 16 })); })(); 0` });
  const read = `(() => { const pill = document.querySelector(".work-pill--float"); const deck = pill?.querySelector(".tool-stack__deck"); const items = [...(pill?.querySelectorAll(".tool-stack__item") ?? [])]; return JSON.stringify({ pill: Math.round(pill?.getBoundingClientRect().width ?? 0), deck: Math.round(deck?.getBoundingClientRect().width ?? 0), state: pill?.querySelector("[data-tool-stack]")?.dataset.toolStack, items: items.map((b) => b.getAttribute("aria-label")), more: pill?.querySelector(".tool-stack__more")?.textContent ?? null }); })()`;
  const openPill = `document.querySelector(".work-pill--float .work-pill__head--button")?.click(); 0`;
  const frames = (tag, times) => times.flatMap((t, i) => [{ wait: i === 0 ? t : t - times[i - 1] }, shot(`${tag}~${t}ms`)]);
  return [
    job("sheet", "thread.pill.stack", [shot("sheet")], 720, 460),
    job("hover", "thread.pill.stack.5", [shot("5-shut"), { eval: read }, probe(0), { hover: "[data-probe]" }, { wait: 900 }, shot("5-hover"), { eval: read }, probe(4), { hover: "[data-probe]" }, { wait: 700 }, shot("5-hover-long-title"), { eval: `document.querySelector("[data-probe]")?.dispatchEvent(new MouseEvent("mouseout", { bubbles: true, relatedTarget: document.body })); 0` }, { wait: 600 }, shot("5-left"), { eval: read }, { eval: `document.documentElement.dataset.input = "keyboard"; ${item(1)}?.focus(); 0` }, { wait: 700 }, shot("5-focus"), { eval: read }]),
    job("turn", "thread.pill.stack.5", [{ eval: "window.__turnStack(); 0" }, ...frames("turn", [60, 140, 240, 700]), { eval: read }, { eval: "window.__dropTool(); 0" }, ...frames("drop", [80, 600]), { eval: read }]),
    job("nine", "thread.pill.stack.9", [shot("9-shut"), { eval: read }, probe(2), { hover: "[data-probe]" }, { wait: 900 }, shot("9-hover"), { eval: read }]),
    job("one", "thread.pill.stack.1", [shot("1-shut"), probe(0), { hover: "[data-probe]" }, { wait: 900 }, shot("1-hover"), { eval: read }]),
    job("open-working", "thread.pill.open.working", [{ eval: openPill }, { wait: 900 }, shot("open-working"), { eval: `document.querySelectorAll(".tool-row")[1]?.setAttribute("data-probe", ""); 0` }, { hover: "[data-probe]" }, { wait: 700 }, shot("open-working-row-hover"), { eval: `JSON.stringify([...document.querySelectorAll(".work-panel [data-work-link]")].map((n) => n.dataset.workLink + ":" + n.textContent.trim()))` }], 760, 1000),
    job("open-waiting", "thread.pill.open.waiting", [{ eval: openPill }, { wait: 900 }, shot("open-waiting"), { eval: `document.querySelector(".tool-rows__more")?.click(); 0` }, { wait: 500 }, shot("open-waiting-all")], 760, 1000),
    job("open-one", "thread.pill.open.one", [{ eval: openPill }, { wait: 900 }, shot("open-one")], 760, 1000),
    job("narrow", "thread.pill.open.waiting", [{ eval: openPill }, { wait: 900 }, shot("open-narrow")], 420, 1000),
    { name: "flow-pill-stack-app", url: `${ORIGIN}/?fixtures=normal`, width: 1440, height: 900, settleMs: 2500, steps: [{ eval: `localStorage.setItem("thaali.railWidth", "560"); 0` }, { eval: "location.reload(); 0" }, { wait: 3500 }, { eval: sidebarRow("finance-specialist") }, { wait: 1800 }, shot("app"), { eval: read }, probe(1), { wait: 1000 }, shot("app-hover-tooltip"), { eval: `${item(0)}?.click(); 0` }, { wait: 1500 }, shot("app-tab-opened")] },
  ];
}

/**
 * The status pill as one object (`--flow pill-states`): finance-specialist's live pill working, opened (the pinned status over a
 * scrolling body), then waiting (dots parking, the word changing, the pinned status reading what it waits on), back to working,
 * and finally ending (the pill rewriting "working" into its block as it lands). Frames at timed offsets through each change.
 */
function pillStatesJobs() {
  const presence = (state, activity, waiting_on, since) => `window.__fixtures.emit("hath", "/events", { type: "agent_presence", agent_id: "finance-specialist", presence: { state: ${JSON.stringify(state)}, activity: ${JSON.stringify(activity)}, waiting_on: ${JSON.stringify(waiting_on)}, standing: null, since: new Date(Date.now() - ${since}).toISOString() }, at: new Date().toISOString() }); 0`;
  const waitingOn = [{ kind: "agent", agent_id: "career-manager" }, { kind: "helper", task: "task/browser/3f2a", helper: "browser", status: "working", host: "piazza.com" }];
  const frames = (tag, times) => times.flatMap((t, i) => [{ wait: i === 0 ? t : t - times[i - 1] }, { shot: `flow-pill-states-${tag}~${t}ms.png` }]);
  const openPill = `document.querySelector(".work-pill--float .work-pill__head--button")?.click(); 0`;
  const scrollBody = `(() => { const b = document.querySelector(".work-panel .work-pill__body"); if (b) b.scrollTop = 120; return b ? b.scrollHeight + "/" + b.clientHeight : "no body"; })()`;
  return [{
    name: "flow-pill-states",
    url: `${ORIGIN}/?fixtures=normal`,
    width: 1440,
    height: 900,
    settleMs: 2500,
    steps: [
      { eval: sidebarRow("finance-specialist") },
      { wait: 1500 },
      { shot: "flow-pill-states-1-working.png" },
      { eval: openPill },
      { wait: 500 },
      { eval: `(() => { const p = document.querySelector(".work-panel"); const b = document.querySelector("[data-pill-column] .work-pill__head--button"); return JSON.stringify({ panel: p ? [p.dataset.expanded, getComputedStyle(p).visibility, getComputedStyle(p).opacity, Math.round(p.getBoundingClientRect().height)] : null, expanded: b?.getAttribute("aria-expanded") }); })()` },
      { shot: "flow-pill-states-2-working-open.png" },
      { eval: scrollBody },
      { wait: 300 },
      { shot: "flow-pill-states-3-working-open-scrolled.png" },
      { eval: presence("waiting", null, waitingOn, 3 * 60_000) },
      ...frames("4-to-waiting", [80, 200, 420, 900]),
      { eval: scrollBody },
      { shot: "flow-pill-states-5-waiting-open-scrolled.png" },
      { eval: presence("working", "Reading gradescope.com", [], 20_000) },
      ...frames("6-to-working", [80, 200, 420, 900]),
      { eval: openPill },
      { wait: 400 },
      { shot: "flow-pill-states-7-working-closed.png" },
      { eval: presence("waiting", null, waitingOn, 30_000) },
      { wait: 900 },
      { shot: "flow-pill-states-8-waiting-closed.png" },
      { eval: `window.__fixtures.endWork("finance-specialist"); 0` },
      { eval: presence("idle", null, [], 0) },
      { eval: emit({ type: "work_changed", agent_id: "finance-specialist" }) },
      ...frames("9-to-worked", [60, 200, 400, 700, 1200]),
    ],
  }];
}

/**
 * The thread's Newest button (`--flow newest`): a long thread opened at its end (no button), scrolled up by the reader (the
 * button beside the chip, centred above the composer), and after the button is pressed (back at the newest, no button).
 */
function newestJobs() {
  const pane = `[...document.querySelectorAll(".scroll")].find((el) => el.querySelector(".thread-list"))`;
  const up = `(() => { const el = ${pane}; el.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: -400 })); el.scrollTop = 0; return el.scrollHeight - el.clientHeight; })()`;
  const read = `(() => { const el = ${pane}; const b = document.querySelector("button[aria-label='Scroll to newest message']"); const r = b?.getBoundingClientRect(); const chip = document.querySelector(".work-pill")?.getBoundingClientRect(); return (b ? "button " + Math.round(r.width) + "x" + Math.round(r.height) + " at " + Math.round(r.left + r.width / 2) : "no button") + (chip ? " | chip h " + Math.round(chip.height) : "") + " | from end " + Math.round(el.scrollHeight - el.scrollTop - el.clientHeight); })()`;
  const job = (tag, fixtures, agent) => ({
    name: `flow-newest-${tag}`,
    url: `${ORIGIN}/?fixtures=${fixtures}`,
    width: 1440,
    height: 900,
    settleMs: 2500,
    steps: [{ eval: sidebarRow(agent) }, { wait: 1500 }, { shot: `flow-newest-${tag}-open.png` }, { eval: read }, { eval: up }, { wait: 500 }, { shot: `flow-newest-${tag}-up.png` }, { eval: read }, { eval: `document.querySelector("button[aria-label='Scroll to newest message']")?.click(); 0` }, { wait: 1200 }, { shot: `flow-newest-${tag}-back.png` }, { eval: read }],
  });
  return [job("idle", "chat-rich", "schedule-specialist"), job("working", "long", "finance-specialist")];
}

/**
 * The thread's work (`--flow thread-work`): finance-specialist's thread from Hath's `/thread`, each finished block an inset "Worked
 * for" pill centred after the message it follows (shut, hovered with its model-call and tool-call tooltip, opened in place: the
 * same pill grown out to the sides and down, never a dropdown; a failed one in the error tone; narrow windows; a thought and tool
 * calls opened), and the running block carried by the status pill above the composer (hovered, opened onto the live thinking
 * under scripted `agent_thought`, closed). `--flow thread-history` has "View more". Widths and words are read back.
 */
function threadWorkJobs() {
  const SAMPLER = `(() => { window.__frames = []; const t0 = performance.now(); const pane = document.querySelector(".thread-list")?.parentElement; const tick = () => { const pills = [...document.querySelectorAll(".work-pill")].map((p) => { const r = p.getBoundingClientRect(); let o = 1; for (let n = p; n && n !== document.body; n = n.parentElement) o *= Number(getComputedStyle(n).opacity); return { kind: p.className.match(/work-pill--(\\w+)/)?.[1], cx: Math.round(r.left + r.width / 2), bottom: Math.round(r.bottom), w: Math.round(r.width), o: Math.round(o * 100) / 100 }; }); window.__frames.push({ ms: Math.round(performance.now() - t0), st: Math.round(pane?.scrollTop ?? -1), sh: pane?.scrollHeight ?? -1, pills }); if (performance.now() - t0 < 900) requestAnimationFrame(tick); }; tick(); return "sampling"; })()`;
  let seq = 0;
  const thought = (thinking) => emit({ type: "agent_thought", agent_id: "finance-specialist", step: 99, thinking, text: thinking.slice(-280), seq: ++seq });
  const read = `[...document.querySelectorAll(".work-pill__head")].map((b) => b.textContent.trim()).join(" / ") + " | pill: " + (document.querySelector(".work-pill__head--button")?.getAttribute("aria-expanded") ?? "none") + " | live: " + (document.querySelector("[aria-label='Thinking now']")?.textContent.slice(0, 80) ?? "none")`;
  const PERF_START = `(() => { window.__d = []; window.__late = []; window.__reads = 0; if (!window.__patched) { window.__patched = true; const g = Element.prototype.getBoundingClientRect; Element.prototype.getBoundingClientRect = function () { window.__reads++; return g.call(this); }; } window.__on = true; let k = performance.now(); const iv = setInterval(() => { const n = performance.now(); window.__late.push(n - k - 4); k = n; if (!window.__on) clearInterval(iv); }, 4); let l = performance.now(); const t = () => { const n = performance.now(); window.__d.push(n - l); l = n; if (window.__on) requestAnimationFrame(t); }; requestAnimationFrame(t); return 1; })()`;
  const PERF_END = (label) => `(() => { window.__on = false; const d = window.__d.slice(2); const s = [...d].sort((a, b) => a - b); return "${label} " + JSON.stringify({ frames: d.length, mean: +(d.reduce((a, b) => a + b, 0) / d.length).toFixed(1), p95: +s[Math.floor(s.length * 0.95)].toFixed(1), max: +s.at(-1).toFixed(1), over33: d.filter((x) => x > 36).length, stallMax: +Math.max(...window.__late).toFixed(1), stalls20: window.__late.filter((x) => x > 20).length, rectReads: window.__reads }); })()`;
  const toRow = (index) => `(() => { const rows = [...document.querySelectorAll(".work-row")]; const el = rows.at(${index}); if (el) { const pane = el.closest(".scroll"); pane.scrollTop += el.getBoundingClientRect().top - pane.getBoundingClientRect().top - pane.clientHeight / 3; } return rows.length + " rows"; })()`;
  const open = (index) => `[...document.querySelectorAll(".work-row")].at(${index})?.querySelector(".work-pill__head--button")?.click(); 0`;
  const size = (index) => `(() => { const row = [...document.querySelectorAll(".work-row")].at(${index}); const inset = row?.querySelector(".work-pill"); if (!inset) return "none"; const a = inset.getBoundingClientRect(); const c = row.getBoundingClientRect(); return "inset " + Math.round(a.width) + "x" + Math.round(a.height) + " in column " + Math.round(c.width) + " left gap " + Math.round(a.left - c.left) + " right gap " + Math.round(c.right - a.right); })()`;
  const pillSize = `(() => { const p = document.querySelector(".work-pill"); if (!p) return "no pill"; const r = p.getBoundingClientRect(); return "pill " + Math.round(r.width) + "x" + Math.round(r.height) + " at " + Math.round(r.left) + "," + Math.round(r.top) + " of " + innerWidth + "x" + innerHeight; })()`;
  const job = (tag, steps, width = 1440) => ({ name: `flow-thread-work-${tag}`, url: `${ORIGIN}/?fixtures=normal`, width, height: 900, settleMs: 2500, steps: [{ eval: `localStorage.setItem("thaali.railWidth", "${width < 1000 ? 300 : 460}"); 0` }, { eval: "location.reload(); 0" }, { wait: 2500 }, { eval: sidebarRow("finance-specialist") }, { wait: 1800 }, ...steps] });
  const inPill = (text) => `(() => { const region = document.querySelector("[aria-label='What the agent is doing now']"); const b = [...region.querySelectorAll("button[aria-expanded]")].find((x) => x.textContent.includes(${JSON.stringify(text)})); b?.click(); return b ? "opened " + ${JSON.stringify(text)} : "no row"; })()`;
  return [
    job("land", [
      { wait: 600 },
      { shot: "flow-thread-work-land-0-live.png" },
      { eval: `window.__fixtures.endWork("finance-specialist"); 0` },
      { eval: SAMPLER },
      { eval: emit({ type: "agent_presence", agent_id: "finance-specialist", state: "idle", activity: null }) },
      { eval: emit({ type: "work_changed", agent_id: "finance-specialist" }) },
      { wait: 80 },
      { shot: "flow-thread-work-land-1.png" },
      { wait: 80 },
      { shot: "flow-thread-work-land-2.png" },
      { wait: 150 },
      { shot: "flow-thread-work-land-3.png" },
      { wait: 700 },
      { shot: "flow-thread-work-land-4-settled.png" },
      { eval: `window.__frames.filter((f) => f.ms < 700).map((f) => f.ms + "ms st" + f.st + "/" + f.sh + " " + f.pills.map((p) => p.kind + " cx" + p.cx + " b" + p.bottom + " w" + p.w + " o" + p.o).join(" | ")).join("\\n")` },
    ]),
    job("perf", [
      { eval: toRow(-2) }, { wait: 800 },
      { eval: PERF_START }, { eval: open(-2) }, { wait: 800 }, { eval: open(-2) }, { wait: 800 }, { eval: open(-2) }, { wait: 800 }, { eval: open(-2) }, { wait: 800 },
      { eval: PERF_END("open-close") },
      { eval: PERF_START },
      { eval: `(() => { const pane = document.querySelector(".work-row").closest(".scroll"); let n = 0; const t = () => { pane.scrollTop += n++ % 2 ? -90 : 140; if (n < 60) requestAnimationFrame(t); }; t(); return 1; })()` }, { wait: 1500 },
      { eval: PERF_END("scroll") },
    ]),
    job("reminder-marker", [
      { eval: toRow(0) }, { wait: 800 },
      { shot: "flow-thread-work-reminder-marker.png" },
    ]),
    job("arrival", [
      { eval: toRow(-1) }, { wait: 600 },
      { shot: "flow-thread-work-arrival-shut.png" },
      { eval: open(-1) }, { wait: 900 },
      { shot: "flow-thread-work-arrival-open.png" },
      { eval: `[...document.querySelectorAll(".thought-row a, .thought-row button")].at(0)?.click(); [...document.querySelectorAll(".work-row")].at(-1)?.querySelectorAll("button[aria-expanded]").forEach((b) => b.textContent.includes("sent a message") && b.click()); 0` }, { wait: 900 },
      { shot: "flow-thread-work-arrival-read.png" },
    ]),
    job("live", [
      { shot: "flow-thread-work-running.png" },
      { eval: read },
      { eval: pillSize },
      { eval: `document.querySelector(".work-pill__head--button")?.setAttribute("data-probe", ""); 0` },
      { hover: "[data-probe]" },
      { wait: 900 },
      { shot: "flow-thread-work-pill-hover.png" },
      { eval: `document.querySelector(".work-pill__head--button")?.click(); 0` },
      { wait: 700 },
      { shot: "flow-thread-work-pill-open.png" },
      { eval: pillSize },
      { eval: thought("Checking the October statement against the budget lines one by one. The Spotify charge of 12.40 matches last month exactly.") },
      { wait: 700 },
      { eval: thought("Checking the October statement against the budget lines one by one. The Spotify charge of 12.40 matches last month exactly, and the gym is billed monthly on the first, so both pending charges are expected. I should search the mail for the gym's invoice before telling Ankur anything.") },
      { wait: 900 },
      { shot: "flow-thread-work-thinking.png" },
      { eval: read },
      { eval: `document.querySelector(".work-pill__head--button")?.click(); 0` },
      { wait: 700 },
      { shot: "flow-thread-work-pill-shut.png" },
      { eval: pillSize },
    ]),
    job("pill-call", [{ eval: `document.querySelector(".work-pill__head--button")?.click(); 0` }, { wait: 800 }, { eval: inPill("read_file") }, { wait: 900 }, { shot: "flow-thread-work-pill-call.png" }, { eval: inPill("search_files") }, { wait: 900 }, { shot: "flow-thread-work-pill-call-error.png" }, { eval: pillSize }]),
    job("shut", [{ eval: toRow(-2) }, { wait: 500 }, { shot: "flow-thread-work-collapsed.png" }, { eval: read }, { eval: size(-2) }]),
    job("hover", [{ eval: toRow(-2) }, { wait: 500 }, { eval: `[...document.querySelectorAll(".work-pill__head")].at(-2)?.setAttribute("data-probe", ""); 0` }, { hover: "[data-probe]" }, { wait: 900 }, { shot: "flow-thread-work-hover.png" }]),
    job("open", [{ eval: toRow(-2) }, { eval: size(-2) }, { eval: open(-2) }, { wait: 1200 }, { eval: toRow(-2) }, { wait: 400 }, { shot: "flow-thread-work-expanded.png" }, { eval: size(-2) }, { eval: read }]),
    job("open-narrow", [{ eval: toRow(-2) }, { eval: open(-2) }, { wait: 1200 }, { eval: toRow(-2) }, { wait: 400 }, { shot: "flow-thread-work-expanded-900.png" }, { eval: size(-2) }], 900),
    job("failed", [{ eval: toRow(-3) }, { wait: 400 }, { shot: "flow-thread-work-failed.png" }, { eval: open(-3) }, { wait: 1400 }, { eval: toRow(-3) }, { wait: 400 }, { shot: "flow-thread-work-failed-open.png" }, { eval: size(-3) }, { eval: read }]),
    job("reveal", [{ wait: 1500 }, { eval: `(() => { const row = [...document.querySelectorAll(".work-row")].at(-1); const pane = row.closest(".scroll"); const box = pane.getBoundingClientRect(); pane.scrollTop += row.getBoundingClientRect().bottom - (box.bottom - 200); row.setAttribute("data-probe", ""); return "placed"; })()` }, { wait: 400 }, { eval: `document.querySelector("[data-probe] .work-pill__head--button").click(); 0` }, { wait: 1600 }, { shot: "flow-thread-work-reveal.png" }, { eval: `(() => { const row = document.querySelector("[data-probe]"); const pane = row.closest(".scroll"); const box = pane.getBoundingClientRect(); const r = row.getBoundingClientRect(); return "row " + Math.round(r.top) + "-" + Math.round(r.bottom) + " pane " + Math.round(box.top) + "-" + Math.round(box.bottom); })()` }]),
    job("long", [{ eval: toRow(-2) }, { eval: open(-2) }, { wait: 1000 }, { eval: `(() => { const b = [...document.querySelectorAll(".work-row")].at(-2).querySelector(".work-pill__body")?.querySelectorAll("button[aria-expanded]"); const read = [...(b ?? [])].find((x) => x.textContent.includes("read_file")); read?.click(); return read ? "opened" : "no call"; })()` }, { wait: 900 }, { shot: "flow-thread-work-call-long.png" }]),
  ];
}

/**
 * The thread's history (`--flow thread-history`): pages of 24 units (`?threadUnits=24`), so "View more" shows at the top; pressed,
 * the older page is merged in above and the reader's place is kept: the first row in view is marked and read back, and the flow prints PASS when it moved 2 px or less.
 */
function threadHistoryJobs() {
  const OPEN_THREAD = `[...document.querySelectorAll("button")].find((b) => b.textContent.includes("finance-specialist"))?.click(); 0`;
  /** Marks the first row below the pane's top (past the View more control), then reports how far it sat from where it was after the page merged in. */
  const mark = `(() => { const pane = document.querySelector(".thread-list").parentElement; const rows = [...document.querySelectorAll(".thread-list > *")].slice(1); const at = rows.find((r) => r.getBoundingClientRect().bottom > pane.getBoundingClientRect().top + 60); at.setAttribute("data-anchor", ""); window.__anchorTop = at.getBoundingClientRect().top; return "anchor row top " + Math.round(window.__anchorTop); })()`;
  const verdict = `(() => { const row = document.querySelector("[data-anchor]"); const drift = Math.round(row.getBoundingClientRect().top - window.__anchorTop); return (Math.abs(drift) <= 2 ? "PASS" : "FAIL") + ": View more moved the reader's row by " + drift + "px | units drawn " + document.querySelectorAll(".thread-list > *").length; })()`;
  return [
    {
      name: "flow-thread-history",
      url: `${ORIGIN}/?fixtures=chat-rich&threadUnits=24`,
      width: 1440,
      height: 900,
      settleMs: 9000,
      steps: [
        { eval: OPEN_THREAD },
        { wait: 2500 },
        { eval: `(() => { const pane = document.querySelector(".thread-list").parentElement; pane.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: -400 })); pane.scrollTop = 0; return "top"; })()` },
        { wait: 500 },
        { shot: "flow-thread-history-top.png" },
        { eval: mark },
        { eval: clickText("button", "View more") },
        { wait: 2500 },
        { shot: "flow-thread-history-more.png" },
        { eval: verdict },
      ],
    },
  ];
}

/**
 * The agent popover (`--flow agent-menu`): finance-specialist's details, with no Stop anywhere: a helper row opening its modal
 * with the popover closed first, the Reminders card, and a reminder's menu with Stop repeating.
 */
function agentMenuJobs() {
  const read = `[...document.querySelectorAll("button")].filter((b) => /^(stop|cancel)/i.test(b.textContent.trim())).map((b) => b.textContent.trim()).join(", ") + " | " + [...document.querySelectorAll("[role=menuitem]")].map((m) => m.textContent.trim()).join(", ")`;
  const job = (tag, steps) => ({ name: `flow-agent-menu-${tag}`, url: `${ORIGIN}/?fixtures=normal`, width: 1440, height: 900, settleMs: 3000, steps: [{ eval: rightClick(".rail-row[data-unread]", "finance") }, { wait: 500 }, { eval: clickText("[role=menuitem]", "Agent details") }, { wait: 1200 }, ...steps, { eval: read }] });
  return [
    { name: "flow-agent-menu-rail-stop", url: `${ORIGIN}/?fixtures=normal`, width: 1440, height: 900, settleMs: 3000, steps: [{ eval: rightClick(".rail-row[data-unread]", "finance") }, { wait: 500 }, { shot: "flow-agent-menu-rail-menu.png" }, { eval: clickText("[role=menuitem]", "Stop agent") }, { wait: 600 }, { shot: "flow-agent-menu-rail-confirm.png" }, { eval: clickText("[role=dialog] button", "Stop") }, { wait: 500 }, { shot: "flow-agent-menu-rail-stopping.png" }, { wait: 1800 }, { shot: "flow-agent-menu-rail-stopped.png" }, { eval: `[...document.querySelectorAll("[role=status], [role=alert]")].map((t) => t.textContent.trim()).join(" / ")` }, { eval: rightClick(".rail-row[data-unread]", "networking") }, { wait: 500 }, { eval: clickText("[role=menuitem]", "Stop agent") }, { wait: 500 }, { eval: clickText("[role=dialog] button", "Stop") }, { wait: 2300 }, { shot: "flow-agent-menu-rail-halt-failed.png" }, { eval: `document.body.innerText.includes("Could not halt") ? "halt failure shown" : "no halt failure"` }, { wait: 7500 }, { shot: "flow-agent-menu-rail-halt-still.png" }, { eval: `(document.body.innerText.includes("not every helper") ? "halt failure still up" : "halt failure gone") + " | " + "the harness window is " + document.visibilityState + ": WebKit sends no animationend there, so a default toast's countdown cannot end it here"` }] },
    job("helper", [{ eval: clickText("button", "Chase checking") }, { wait: 1500 }, { shot: "flow-agent-menu-helper.png" }, { eval: `(document.querySelector(".popover-glass") ? "popover open" : "popover closed") + " | modal " + (document.querySelector("[role=dialog]")?.getAttribute("aria-label") ?? "none") + " | focus in modal " + (document.querySelector("[role=dialog]")?.contains(document.activeElement) ?? false)` }]),
    job("names", [{ eval: `[...document.querySelectorAll("span, h3, div")].find((e) => e.childElementCount === 0 && /^Reminders/.test(e.textContent.trim()))?.scrollIntoView({ block: "start" }); 0` }, { wait: 500 }, { shot: "flow-agent-menu-names.png" }, { eval: `[...document.querySelectorAll("button[aria-expanded][aria-labelledby]")].map((b) => document.getElementById(b.getAttribute("aria-labelledby"))?.textContent).filter(Boolean).join(" / ")` }]),
    job("reminder", [{ eval: `[...document.querySelectorAll("[data-context]")].find((b) => b.textContent.includes("Morning money check"))?.scrollIntoView({ block: "center" }); 0` }, { wait: 400 }, { eval: rightClick("[data-context]", "Morning money check") }, { wait: 500 }, { shot: "flow-agent-menu-reminder.png" }]),
    job("last-active", [{ shot: "flow-agent-menu-last-active.png" }, { eval: `[...document.querySelectorAll("*")].find((e) => e.childElementCount === 0 && e.textContent.trim() === "Last active")?.parentElement?.textContent ?? "no Last active"` }]),
    { name: "flow-agent-menu-fit-short", url: `${ORIGIN}/hath?agent=efficiency-specialist&fixtures=normal`, width: 1440, height: 900, settleMs: 3000, steps: [{ wait: 900 }, { shot: "flow-agent-menu-fit-short.png" }, { eval: `(() => { const p = document.querySelector("[role=dialog][aria-label='Agent details']"); return p ? "popover " + Math.round(p.getBoundingClientRect().height) + " px tall, content " + p.scrollHeight : "no popover"; })()` }] },
    { name: "flow-agent-menu-fit-long", url: `${ORIGIN}/hath?agent=finance-specialist&fixtures=normal`, width: 1440, height: 900, settleMs: 3000, steps: [{ wait: 900 }, { shot: "flow-agent-menu-fit-long.png" }, { eval: `(() => { const p = document.querySelector("[role=dialog][aria-label='Agent details']"); return p ? "popover " + Math.round(p.getBoundingClientRect().height) + " px tall, content " + p.scrollHeight : "no popover"; })()` }] },
    { name: "flow-agent-menu-last-active-idle", url: `${ORIGIN}/hath?agent=career-manager&fixtures=normal`, width: 1440, height: 900, settleMs: 3000, steps: [{ wait: 800 }, { shot: "flow-agent-menu-last-active-idle.png" }, { eval: `[...document.querySelectorAll("*")].find((e) => e.childElementCount === 0 && e.textContent.trim() === "Last active")?.parentElement?.textContent ?? "no Last active"` }] },
  ];
}

/**
 * A thread message's right-click menu (`--flow message-menu`), on the `chat-rich` thread: on an agent reply's text, inside a
 * code block (Copy code first), inside a table (Copy table first), on a time (no tooltip, never copied), and on his bubble;
 * each menu's rows are read back.
 */
const DIV_JSON_SRC = `(() => { const sep = (l) => document.querySelector("[role=separator][aria-label='" + l + "']"); const t = sep("Resize folder tree"), f = sep("Resize open file"); const w = (s) => s ? s.parentElement.getBoundingClientRect().width : -1; return JSON.stringify({ tree: Math.round(w(t)), treeNow: t?.getAttribute("aria-valuenow"), treeRange: t && t.getAttribute("aria-valuemin") + "-" + t.getAttribute("aria-valuemax"), file: Math.round(w(f)), fileNow: f?.getAttribute("aria-valuenow"), fileRange: f && f.getAttribute("aria-valuemin") + "-" + f.getAttribute("aria-valuemax"), saved: [localStorage.getItem("thaali.fileTreeWidth"), localStorage.getItem("thaali.fileViewWidth")], selecting: document.documentElement.classList.contains("resizing") }); })()`;
const DIV_READ = DIV_JSON_SRC;
const DIV_RAIL = `(() => { const s = document.querySelector("[role=separator][aria-label='Resize conversation list']"); return JSON.stringify({ width: Math.round(s.parentElement.getBoundingClientRect().width), now: s.getAttribute("aria-valuenow"), range: s.getAttribute("aria-valuemin") + "-" + s.getAttribute("aria-valuemax"), saved: localStorage.getItem("thaali.railWidth") }); })()`;
const STUB = `Element.prototype.setPointerCapture = () => {}; Element.prototype.releasePointerCapture = () => {}; 0`;
/** Drags the separator labelled `label` by `dx` px with synthetic pointer events (capture is stubbed in the page). */
const sepEvent = (label, type, dx) => `(() => { const el = document.querySelector("[role=separator][aria-label='${label}']"); const r = el.getBoundingClientRect(); const x = window.__sepX ??= r.left + r.width / 2; el.dispatchEvent(new PointerEvent("${type}", { bubbles: true, pointerId: 1, clientX: x + ${dx}, clientY: r.top + r.height / 2, button: 0 })); if ("${type}" === "pointerup") delete window.__sepX; return "${type} ${label} ${dx}: resizing=" + document.documentElement.classList.contains("resizing"); })()`;
/** A drag of the separator labelled `label` by `dx` px as steps (the page re-renders between events, as with a real pointer; capture is stubbed in the page). */
const dragSteps = (label, dx) => [{ eval: sepEvent(label, "pointerdown", 0) }, { wait: 60 }, { eval: sepEvent(label, "pointermove", dx / 2) }, { wait: 60 }, { eval: sepEvent(label, "pointermove", dx) }, { wait: 60 }, { eval: sepEvent(label, "pointerup", dx) }, { wait: 60 }];
const keySep = (label, key, shift) => `(() => { const el = document.querySelector("[role=separator][aria-label='${label}']"); el.focus(); el.dispatchEvent(new KeyboardEvent("keydown", { key: "${key}", shiftKey: ${shift}, bubbles: true })); return "key ${key}"; })()`;
const dblSep = (label) => `(() => { document.querySelector("[role=separator][aria-label='${label}']").dispatchEvent(new MouseEvent("dblclick", { bubbles: true })); return "dblclick ${label}"; })()`;

function fileDividerJobs() {
  return [
    {
      name: "flow-rail-resize",
      url: `${ORIGIN}/?fixtures=normal`,
      width: 1440,
      height: 900,
      settleMs: 2500,
      steps: [
        { eval: `localStorage.removeItem("thaali.railWidth"); 0` },
        { eval: "location.reload(); 0" },
        { wait: 2500 },
        { eval: STUB },
        { eval: DIV_RAIL },
        ...dragSteps("Resize conversation list", 140),
        { eval: DIV_RAIL },
        ...dragSteps("Resize conversation list", 900),
        { eval: DIV_RAIL },
        ...dragSteps("Resize conversation list", -900),
        { eval: DIV_RAIL },
        { eval: keySep("Resize conversation list", "ArrowRight", true) },
        { eval: DIV_RAIL },
        { eval: dblSep("Resize conversation list") },
        { eval: DIV_RAIL },
      ],
    },
  ];
}

/**
 * Links in chat text (`--flow links`), on the `chat-rich` thread: plain blue text at rest, the solid chip on hover and on keyboard
 * focus, a link wrapped over two lines hovered (a chip per line), a link in a table and a file:// file link hovered; each reads
 * back the link's colours and whether the line moved.
 */
function linksJobs() {
  const mark = (pick) => `(() => { const links = [...document.querySelectorAll(".thread-agent-text .chat-link")]; const el = (${pick})(links); if (!el) return "no link"; links.forEach((l) => l.removeAttribute("data-probe")); el.setAttribute("data-probe", ""); const pane = el.closest(".scroll"); pane.scrollTop += el.getBoundingClientRect().top - pane.getBoundingClientRect().top - pane.clientHeight / 2; window.__before = [...el.getClientRects()].map((r) => Math.round(r.left) + "," + Math.round(r.top)).join(" "); return "ok"; })()`;
  // The hidden harness window applies no :hover or :focus-visible, so the page's own .chat-link rules for that state are
  // copied onto [data-probe] (without the fade, which a hidden window does not run): the frame shows what the stylesheet draws.
  const as = (state) => `(() => { const sheet = new CSSStyleSheet(); for (const s of document.styleSheets) { let rules; try { rules = s.cssRules; } catch { continue; } const walk = (list) => { for (const r of list) { if (r.cssRules && !r.selectorText) walk(r.cssRules); if (r.selectorText && r.selectorText.includes(".chat-link${state}")) sheet.insertRule(r.cssText.replaceAll(".chat-link${state}", ".chat-link[data-probe]").replaceAll(".chat-link:focus-visible", ".chat-link[data-probe]").replaceAll(".chat-link:hover", ".chat-link[data-probe]"), sheet.cssRules.length); } }; walk(rules); } sheet.insertRule(".chat-link[data-probe], .chat-link[data-probe] * { transition: none !important; }", sheet.cssRules.length); document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]; return sheet.cssRules.length + " rules"; })()`;
  const read = `(() => { const el = document.querySelector("[data-probe]"); const s = getComputedStyle(el); const now = [...el.getClientRects()].map((r) => Math.round(r.left) + "," + Math.round(r.top)).join(" "); return "bg " + s.backgroundColor + " ink " + s.color + " underline " + s.textDecorationLine + " lines " + el.getClientRects().length + (now === window.__before ? " no reflow" : " MOVED " + window.__before + " -> " + now); })()`;
  const job = (tag, width, pick, steps, fixtures = "chat-rich", agent = "schedule-specialist") => ({
    name: `flow-links-${tag}`,
    url: `${ORIGIN}/?fixtures=${fixtures}`,
    width: 1440,
    height: 900,
    settleMs: 2500,
    steps: [{ eval: `localStorage.setItem("thaali.railWidth", "${width}"); 0` }, { eval: "location.reload(); 0" }, { wait: 2500 }, { eval: sidebarRow(agent) }, { wait: 2500 }, { eval: mark(pick) }, { wait: 400 }, ...steps, { wait: 400 }, { eval: read }],
  });
  const first = "(links) => links.find((l) => l.textContent.includes(\"budget sheet\"))";
  return [
    job("rest", 460, first, [{ shot: "flow-links-rest.png" }]),
    job("hover", 460, first, [{ eval: as(":hover") }, { wait: 300 }, { shot: "flow-links-hover.png" }]),
    job("focus", 460, first, [{ eval: as(":focus-visible") }, { wait: 300 }, { shot: "flow-links-focus.png" }]),
    job("wrapped", 300, "(links) => links.find((l) => l.getClientRects().length > 1)", [{ eval: as(":hover") }, { wait: 300 }, { shot: "flow-links-wrapped.png" }]),
    job("table", 460, "(links) => links.find((l) => l.closest(\"table\"))", [{ eval: as(":hover") }, { wait: 300 }, { shot: "flow-links-table.png" }]),
    job("file", 460, "(links) => links.find((l) => l.tagName === \"BUTTON\")", [{ eval: as(":hover") }, { wait: 300 }, { shot: "flow-links-file.png" }], "normal", "finance-specialist"),
  ];
}

function messageMenuJobs() {
  const read = `[...document.querySelectorAll("[role=menuitem]")].map((m) => m.textContent.trim()).join(", ") + " | tip: " + (document.querySelector('[role="tooltip"]')?.textContent ?? "none") + " | tables " + document.querySelectorAll("table").length + " code " + document.querySelectorAll("[data-code-source]").length`;
  const at = (selector) => `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return "missing ${selector.replace(/"/g, "")}"; el.scrollIntoView({ block: "center" }); return "ok"; })()`;
  const job = (tag, selector) => ({
    name: `flow-message-menu-${tag}`,
    url: `${ORIGIN}/?fixtures=chat-rich`,
    width: 1440,
    height: 900,
    settleMs: 2500,
    steps: [{ eval: `localStorage.setItem("thaali.railWidth", "560"); 0` }, { eval: "location.reload(); 0" }, { wait: 2500 }, { eval: sidebarRow("schedule-specialist") }, { wait: 1500 }, { eval: at(selector) }, { wait: 400 }, ...(tag === "time" ? [{ eval: `document.querySelector(${JSON.stringify(selector)}).dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" })); 0` }, { wait: 900 }] : []), { eval: rightClick(selector) }, { wait: 500 }, { shot: `flow-message-menu-${tag}.png` }, { eval: read }],
  });
  return [job("text", ".thread-agent-text p"), job("code", "[data-code-source] pre"), job("table", "table td"), job("time", "time.thread-time"), job("bubble", "[data-message-key] .bg-sage-fill, [data-message-key] [class*=bubble]")];
}

/**
 * Yaad's kind filter is only a look (`--flow yaad-filter`): the map settled, then every kind chosen in turn from the shared
 * select; each step reads back whether the canvas is the same element (no remount), how many nodes moved by more than a
 * hundredth since the start, and the URL. It ends on People and on Everything.
 */
function yaadFilterJobs() {
  const mark = `(() => { const c = document.querySelector("canvas"); c.dataset.mark = "first"; window.__start = window.__yaadGraph.nodes.map((n) => [n.id, n.x, n.y, n.z]); return window.__start.length + " nodes"; })()`;
  const check = `(() => { const c = document.querySelector("canvas"); const now = new Map(window.__yaadGraph.nodes.map((n) => [n.id, [n.x, n.y, n.z]])); const moved = window.__start.filter(([id, x, y, z]) => { const p = now.get(id); return !p || Math.hypot(p.at(-2) - x, p[1] - y, p[2] - z) > 0.01; }).length; return (c?.dataset.mark === "first" ? "same canvas" : "REMOUNTED") + " | moved " + moved + " | " + location.search; })()`;
  const pick = (label) => [{ eval: 'document.querySelector(".menu-select").click(); 0' }, { wait: 300 }, { eval: clickText("[role=menuitem]", label) }, { wait: 700 }, { eval: check }];
  return [
    {
      name: "flow-yaad-filter",
      url: `${ORIGIN}/yaad?fixtures=normal`,
      width: 1440,
      height: 900,
      settleMs: 9000,
      steps: [{ eval: mark }, ...["Places", "Memories", "Plans", "Tasks"].flatMap(pick), ...pick("People"), { shot: "flow-yaad-filter-people.png" }, ...pick("Everything"), { shot: "flow-yaad-filter-everything.png" }],
    },
  ];
}

/**
 * The agent popover's Reminders card (`--flow reminders`): project-manager's one one-shot and 24 repeating reminders (five,
 * then Show all), finance-specialist's repeating reminder opened, and its interval with a run limit and an end day
 * (`until`) opened; the rows' words are read back.
 */
function remindersJobs() {
  const toCard = `[...document.querySelectorAll("[role=dialog] span, [role=dialog] h3")].find((e) => e.childElementCount === 0 && e.textContent.trim() === "Reminders")?.scrollIntoView({ block: "start" }); 0`;
  const read = `[...document.querySelectorAll("[role=dialog] button[aria-expanded][aria-labelledby]")].map((b) => b.textContent.trim()).filter((t) => !/^You|Reminder|Charter/.test(t)).slice(0, 7).join(" / ")`;
  const job = (tag, agent, steps) => ({ name: `flow-reminders-${tag}`, url: `${ORIGIN}/hath?agent=${agent}&fixtures=normal`, width: 1440, height: 900, settleMs: 3000, steps: [{ wait: 600 }, { eval: toCard }, { wait: 500 }, ...steps, { eval: read }] });
  return [
    job("many", "project-manager", [{ shot: "flow-reminders-many.png" }]),
    job("all", "project-manager", [{ eval: clickText("[role=dialog] button", "Show all") }, { wait: 600 }, { shot: "flow-reminders-all.png" }]),
    job("open", "finance-specialist", [{ eval: `(() => { const b = [...document.querySelectorAll("[role=dialog] button[aria-expanded][aria-labelledby]")].find((x) => document.getElementById(x.getAttribute("aria-labelledby")).textContent.includes("Morning money check")); b?.click(); b?.scrollIntoView({ block: "start" }); })(); 0` }, { wait: 700 }, { shot: "flow-reminders-open.png" }]),
    job("until", "finance-specialist", [{ eval: `(() => { const b = [...document.querySelectorAll("[role=dialog] button[aria-expanded][aria-labelledby]")].find((x) => document.getElementById(x.getAttribute("aria-labelledby")).textContent.includes("Statement retry")); b?.click(); b?.scrollIntoView({ block: "center" }); return Boolean(b); })()` }, { wait: 700 }, { shot: "flow-reminders-until.png" }]),
  ];
}

/**
 * The agent popover's helper rows (`--flow helper-stop`): finance-specialist's details opened from its Now tile's menu, its
 * browser task's row with no Stop button, then right-clicked for its menu (Stop task last), then Stop task chosen to ask first.
 */
function helperStopJobs() {
  const read = `[...document.querySelectorAll("button")].filter((b) => /^stop/i.test(b.textContent.trim())).map((b) => b.textContent.trim()).join(", ") + " | " + [...document.querySelectorAll("[role=menuitem]")].map((m) => m.textContent.trim()).join(", ")`;
  const job = (tag, steps) => ({ name: `flow-helper-stop-${tag}`, url: `${ORIGIN}/?fixtures=normal`, width: 1440, height: 900, settleMs: 3000, steps: [{ eval: rightClick(".rail-row[data-unread]", "finance") }, { wait: 500 }, { eval: clickText("[role=menuitem]", "Agent details") }, { wait: 1200 }, ...steps, { eval: read }] });
  return [
    job("row", [{ shot: "flow-helper-stop-row.png" }]),
    job("menu", [{ eval: rightClick("button", "Chase checking") }, { wait: 500 }, { shot: "flow-helper-stop-menu.png" }]),
    job("confirm", [{ eval: rightClick("button", "Chase checking") }, { wait: 500 }, { eval: clickText("[role=menuitem]", "Stop task") }, { wait: 600 }, { shot: "flow-helper-stop-confirm.png" }]),
  ];
}

/**
 * The Ghar page (`--flow ghar`): the house by tag in every state the fixtures reach (loaded, a tag opened, the inspector docked,
 * a tag's menu and a device's menu, the tag dialog, the narrowest window (960 px) where the inspector is a drawer and the head rows fold, long names,
 * many lights, loading, empty, the mesh down or dropped, Ghar down, failed, stale after a later failure, a command refused), a tag switched, and the gallery's parts (each partial state, a pebble busy, unreachable and disabled, every kind's glyph, the dialog refused). Each
 * frame reads back the summary line, the groups with their state and switch reading, and how many device pebbles show
 * (SNAP_DARK=1 for dark).
 */
function gharJobs() {
  const read = `(() => (document.querySelector("[data-page=ghar] .truncate-line")?.textContent ?? "no summary") + " | " + [...document.querySelectorAll("section.ghar-card")].map((s) => s.getAttribute("aria-label") + "=" + (s.querySelector("[role=switch]")?.getAttribute("aria-checked") ?? "none")).join(", ") + " | cells " + document.querySelectorAll(".ghar-grid .ghar-cell").length + " | recent " + document.querySelectorAll("section[aria-label=Recent] > div").length)()`;
  const openTag = (name) => `document.querySelector(${JSON.stringify(`section[aria-label="${name}"] button[aria-expanded]`)})?.click(); 0`;
  const job = (tag, route, steps = [], { width = 1440, height = 900 } = {}) => ({ name: `flow-ghar-${tag}`, url: `${ORIGIN}${route}`, width, height, settleMs: 2500, steps: [...steps, { shot: `flow-ghar-${tag}.png` }, { eval: read }, { checks: tag }] });
  const part = (id) => ({ name: `flow-ghar-part-${id}`, url: `${ORIGIN}/?fixtures=normal&gallery=ghar.${id}`, width: 900, height: 620, settleMs: 1500, steps: [{ shot: `flow-ghar-part-${id}.png` }] });
  return [
    job("ready", "/ghar?fixtures=normal"),
    job("open", "/ghar?fixtures=normal&tag=ankur%27s%20room%20lights", [{ wait: 900 }]),
    job("inspector", "/ghar?fixtures=normal&tag=reading&device=d0000000-0000-4000-8000-000000000003", [{ wait: 900 }]),
    job("tag-menu", "/ghar?fixtures=normal", [{ eval: `document.querySelector('button[aria-label="reading options"]')?.click(); 0` }, { wait: 500 }, { eval: expectText("Rename tag") }]),
    job("device-menu", "/ghar?fixtures=normal&tag=reading", [{ wait: 900 }, { eval: rightClick('section[aria-label="reading"] .ghar-cell', "Floor Lamp") }, { wait: 500 }, { eval: expectText("Remove from reading") }]),
    job("new-tag", "/ghar?fixtures=normal", [{ eval: clickText("section[aria-label=Untagged] button", "Tag") }, { wait: 700 }, { eval: expectText("Create tag") }]),
    job("add-devices", "/ghar?fixtures=normal", [{ eval: `document.querySelector('button[aria-label="kitchen lights options"]')?.click(); 0` }, { wait: 400 }, { eval: clickText("[role=menuitem]", "Add devices") }, { wait: 700 }, { eval: expectText("Add to kitchen lights") }]),
    job("switched", "/ghar?fixtures=normal", [{ eval: `document.querySelector('[aria-label="all lights lights"]')?.click(); 0` }, { wait: 1200 }, { eval: expectText("All lights are off") }, { eval: expectText("All off", true) }]),
    job("focus", "/ghar?fixtures=normal", [{ eval: `document.querySelector('section[aria-label="reading"] button[aria-expanded]')?.focus(); document.querySelector('section[aria-label="reading"] button[aria-expanded]')?.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true })); 0` }, { wait: 300 }]),
    job("narrow", "/ghar?fixtures=normal&tag=ankur%27s%20room%20lights&device=d0000000-0000-4000-8000-000000000001", [{ wait: 900 }], { width: 960, height: 700 }),
    job("narrow-list", "/ghar?fixtures=normal&tag=ankur%27s%20room%20lights", [{ wait: 900 }], { width: 960, height: 700 }),
    job("long", "/ghar?fixtures=long&tag=ankur%27s%20room%20lights", [{ wait: 900 }]),
    job("many", "/ghar?fixtures=many&tag=living%20room%20lights", [{ wait: 900 }]),
    job("loading", "/ghar?fixtures=loading"),
    job("empty", "/ghar?fixtures=empty"),
    job("offline", "/ghar?fixtures=offline"),
    job("module-offline", "/ghar?fixtures=module-offline"),
    job("failed", "/ghar?fixtures=errors"),
    job("mesh-dropped", "/ghar?fixtures=blip", [{ wait: 6500 }]),
    job("stale", "/ghar?fixtures=ghar-stale", [{ eval: `window.__fixtures.emit("ghar", "/changes", { type: "changed", at: new Date().toISOString() }); 0` }, { wait: 9500 }, { eval: expectText("Showing what Ghar reported") }]),
    job("refused", "/ghar?fixtures=refused", [{ eval: `document.querySelector('[aria-label="kitchen lights lights"]')?.click(); 0` }, { wait: 1200 }, { eval: expectText("Counter Lights command failed") }]),
    ...[1, 2, 3, 6, 12].flatMap((tags) => [job(`tags-${tags}`, `/ghar?fixtures=ghar-${tags}`), job(`tags-${tags}-narrow`, `/ghar?fixtures=ghar-${tags}`, [], { width: 960, height: 700 })]),
    job("tags-3-inspector", "/ghar?fixtures=ghar-3&device=d0000000-0000-4000-8000-000000000104", [{ wait: 900 }]),
    ...["group.mixed", "group.on", "group.off", "group.open", "group.no-lights", "group.untagged", "group.renaming", "group.disabled", "group.narrow", "pebble.busy", "pebble.disabled", "pebble.unreachable", "pebble.selected", "pebble.selected.plug", "pebble.glyphs", "card.96", "card.128", "switch.states", "inspector.disabled"].map(part),
  ];
}

/**
 * The Hath list's column sorting (`--flow hath-sort`): the tree order and each column sorted, with every head's
 * aria-sort and the first rows read back; and a click on State from the tree order.
 */
function hathSortJobs() {
  const read = `(() => [...document.querySelectorAll("[role=columnheader]")].map((h) => h.textContent + ":" + h.getAttribute("aria-sort")).join(" ") + " | " + [...document.querySelectorAll(".agent-row")].slice(0, 4).map((r) => r.textContent.slice(0, 22)).join(" / "))()`;
  const job = (sort) => ({ name: `flow-hath-sort-${sort ?? "tree"}`, url: `${ORIGIN}/hath?view=list&fixtures=normal${sort === null ? "" : `&sort=${sort}`}`, width: 1440, height: 900, settleMs: 2500, steps: [{ shot: `flow-hath-sort-${sort ?? "tree"}.png` }, { eval: read }] });
  return [
    ...[null, "name", "-name", "state", "now", "-helpers", "-active"].map(job),
    { name: "flow-hath-sort-click", url: `${ORIGIN}/hath?view=list&fixtures=normal`, width: 1440, height: 900, settleMs: 2500, steps: [{ eval: clickText("[role=columnheader] button", "State") }, { wait: 900 }, { shot: "flow-hath-sort-click-state.png" }, { eval: read }, { eval: "location.search" }] },
  ];
}

/**
 * The browser tab in the page region (`--flow viewer`): each state of the picture and each prompt at 1280, 1440 and 1920 wide, the chrome's menu, and
 * the mock's reconnect, failure and input-down states. The pages are the dev mock's painted stand-ins.
 */
/**
 * The Chaavi fill list (`--flow fill`; `SNAP_DARK=1` for dark), from the fixture vault as its overlay view draws it (`src/dev/gallery/fill.tsx`): where it
 * opens under a local tab's toolbar; this site's logins (a site icon where an open tab has one, the type's glyph otherwise); a row hovered; the arrow keys; a checkout (cards and identities first); a search across every item
 * type; many matches, at rest and scrolled to by the arrow keys; a login saved for another site asking before it fills; nothing saved; nothing matching; loading, locked, not answering and a page
 * that is not https. Each frame reads back the field, the rows and which one Enter would fill.
 */
function fillJobs() {
  const dark = process.env.SNAP_DARK === "1" ? "dark" : "light";
  const read = `(() => { const rows = [...document.querySelectorAll("[role=option]")]; const input = document.querySelector("input"); return JSON.stringify({ field: input ? (input.value || input.placeholder) : null, focus: document.activeElement?.tagName ?? null, rows: rows.map((r) => r.innerText.replace(/\\n/g, " / ")), on: rows.findIndex((r) => r.getAttribute("aria-selected") === "true"), says: [...document.querySelectorAll("[data-ds-case] p")].map((p) => p.textContent), buttons: [...document.querySelectorAll("button:not([role=option])")].map((b) => b.textContent || b.getAttribute("aria-label")) }); })()`;
  const type = (text) => ({ eval: `(() => { const input = document.querySelector("input"); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, ${JSON.stringify(text)}); input.dispatchEvent(new Event("input", { bubbles: true })); return 0; })()` });
  const key = (name) => ({ eval: `document.querySelector("input").dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(name)}, bubbles: true, cancelable: true })); 0` });
  const frame = (name) => [{ wait: 450 }, { shot: `flow-fill-${name}-${dark}.png` }, { eval: read }];
  const job = (name, id, steps = [], size = [400, 440]) => ({ name: `flow-fill-${name}`, url: `${ORIGIN}/?fixtures=normal&gallery=web.fill.${id}`, width: size[0], height: size[1], settleMs: 1200, steps: [...steps, ...frame(name)] });
  return [
    job("inplace", "inplace", [], [960, 560]),
    job("site", "site"),
    job("hover", "site", [{ hover: "[role=option]:nth-of-type(2)" }]),
    job("arrow", "site", [key("ArrowDown")]),
    job("checkout", "checkout"),
    job("search", "site", [type("pass")]),
    job("search-types", "site", [type("an")]),
    job("search-many", "many", [type("service")]),
    job("search-scrolled", "many", [type("service"), ...Array.from({ length: 9 }, () => key("ArrowDown")), { wait: 300 }]),
    job("other-site", "site", [type("apple")]),
    job("other-site-asking", "site", [type("apple"), key("Enter")]),
    job("empty", "empty"),
    job("no-match", "site", [type("zebra crossing")]),
    job("loading", "loading"),
    job("locked", "locked"),
    job("unreachable", "unreachable"),
    job("insecure", "insecure"),
  ];
}

function viewerJobs() {
  const home = (scenario) => `${ORIGIN}/?fixtures=${scenario}`;
  /** The pointer over the open tab's page, as a person's would be. */
  const hover = { eval: `document.querySelector("[data-viewport]").dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerId: 1 })); document.querySelector("[data-viewport]").dispatchEvent(new PointerEvent("pointerenter", { pointerId: 1 })); 0` };
  /** Opens the sidebar's Agents list, where an agent's tabs are, grouped under their agent. */
  const agents = (agent) => [{ wait: 1500 }, { eval: 'document.querySelector(".web-side [data-agent-folder] [aria-expanded]")?.click(); 0' }, { wait: 500 }, { eval: `[...document.querySelectorAll("button[data-agent]")].find((el) => el.textContent.includes(${JSON.stringify(agent)}))?.click(); 0` }, { wait: 500 }];
  /** The harness window is hidden, which stops a viewer's session by design; these captures show live pages, so the page is told its window shows. */
  const shown = `Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" }); document.dispatchEvent(new Event("visibilitychange"));`;
  const open = (id) => ({ eval: `${shown} ${tabRow(id)}.click(); 0` });
  /** The first tab of the agent workspace on show (its rows carry no id). */
  const openAgent = { eval: `${shown} document.querySelector(".web-side [role=listitem][data-agent]").click(); 0` };
  const emit = (event) => ({ eval: `window.__fixtures.emit("nas", "/events?v=4", ${JSON.stringify(event)}); 0` });
  const prompt = (tab, kind, payload) => emit({ type: "tab_prompt", tab, prompt: { id: `p-${kind}`, kind, created_at: new Date().toISOString(), payload } });
  const WIDTHS = [1280, 1440, 1920];
  const job = (name, scenario, width, steps, extra = {}) => ({ name: `flow-viewer-${name}-${width}`, url: home(scenario), width, height: width === 1920 ? 1080 : 900, settleMs: 4000, steps: [...steps, { shot: `flow-viewer-${name}-${width}.png` }], ...extra });
  const settle = { wait: 1500 };
  const each = (name, scenario, steps) => WIDTHS.map((width) => job(name, scenario, width, steps));
  return [
    ...each("live", "web-viewer", [open("t4"), settle]),
    ...each("loading", "web-states", [open("s4"), settle]),
    ...each("frozen", "web-viewer", [open("t5"), settle]),
    ...each("waking", "web-states", [open("s2"), settle]),
    ...each("crashed", "web-states", [open("s3"), settle]),
    ...each("busy", "web-busy", [open("t5"), settle, { eval: `[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Wake")?.click(); 0` }, { wait: 800 }]),
    ...each("agent-idle", "web-viewer", [...agents("finance"), openAgent, settle]),
    ...each("agent-driving", "web-viewer", [...agents("application"), openAgent, settle]),
    ...each("agent-interrupt", "web-viewer", [...agents("application"), openAgent, settle, hover, { wait: 500 }]),
    ...each("reconnecting", "web-viewer", [open("t4"), settle, { eval: `window.__mock.drop("reconnecting"); 0` }, { wait: 500 }]),
    ...each("failed", "web-viewer", [open("t4"), settle, { eval: `window.__mock.drop("failed"); 0` }, { wait: 500 }]),
    ...each("input-down", "web-viewer", [open("t4"), settle, { eval: `window.__mock.drop("inputDown"); 0` }, { wait: 500 }, { eval: `document.body.innerText.includes("Input is not reaching the page") ? "input-down notice shown" : "input-down notice MISSING"` }]),
    ...each("menu", "web-viewer", [open("t4"), settle, { eval: `document.querySelector("button[aria-label='Page menu']").click(); 0` }, { wait: 500 }]),
    ...each("downloads", "web-viewer", [open("t4"), settle, emit({ type: "tab_download", tab: "t4", id: "d1", name: "lab4-handout.pdf", state: "progress", progress: 0.4 }), { wait: 400 }, { eval: `document.querySelector("button[title='Downloads'], button[aria-label^='Downloading']").click(); 0` }, { wait: 500 }]),
    ...each("prompt-alert", "web-viewer", [open("t4"), settle, prompt("t4", "dialog", { type: "confirm", message: "Delete this draft?" }), { wait: 600 }]),
    ...each("prompt-prompt", "web-viewer", [open("t4"), settle, prompt("t4", "dialog", { type: "prompt", message: "Name this copy", default: "Lab 4 copy" }), { wait: 600 }]),
    ...each("prompt-leave", "web-viewer", [open("t4"), settle, prompt("t4", "beforeunload", { message: "" }), { wait: 600 }]),
    ...each("prompt-auth", "web-viewer", [open("t4"), settle, prompt("t4", "auth", { origin: "https://canvas.example.edu", scheme: "Basic", realm: "Biology 201", proxy: false }), { wait: 600 }]),
    ...each("prompt-files", "web-viewer", [open("t4"), settle, prompt("t4", "file_chooser", { multiple: true, accept: [".pdf", "image/*"] }), { wait: 900 }]),
    ...each("prompt-passkey", "web-viewer", [open("t4"), settle, prompt("t4", "passkey", { op: "get", rp_id: "canvas.example.edu", origin: "https://canvas.example.edu", candidates: [{ item: "pk1", username: "ankur@example.com", created: new Date(Date.now() - 20 * 86400000).toISOString() }] }), { wait: 600 }]),
  ];
}

/**
 * The browsing sidebar (`--flow web`): every state it has at 1280, 1440 and 1920 wide, then at 1440 a tab's and a workspace's menu, the delete
 * dialog, and drags read back mid-motion (a tab over a workspace, over the pinned section, a workspace reordered). `--flow web-agents` is the
 * Agents area: the grayed list of live agent tabs grouped under their agent, a tab's menu, an agent's tab opened in the page region (no modal, no lifecycle controls), the hover interrupt over a helper at work, and the empty list.
 */
function webJobs() {
  const home = (scenario) => `${ORIGIN}/?fixtures=${scenario}`;
  const row = (selector, text) => `[...document.querySelectorAll(${JSON.stringify(selector)})].find((el) => el.textContent.includes(${JSON.stringify(text)}))`;
  const rect = (el) => `(() => { const r = ${el}.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, top: r.top, bottom: r.bottom, left: r.left }; })()`;
  /** Presses on one row, moves to another's centre (or `at` px from its top), and leaves the pointer down so the drag can be captured. */
  const dragTo = (from, to, at = 0.5) =>
    `(() => { const a = ${rect(from)}; const b = ${rect(to)}; const fire = (type, x, y, target) => (target ?? window).dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0, pointerId: 1, isPrimary: true })); fire("pointerdown", a.x, a.y, ${from}); const h = b.bottom - b.top; for (const f of [0.25, 0.6, 1]) { window.__drag = { x: a.x + (b.x - a.x) * f, y: a.y + (b.top + h * ${at} - a.y) * f }; fire("pointermove", window.__drag.x, window.__drag.y); } })(); 0`;
  const release = `(() => { window.dispatchEvent(new PointerEvent("pointerup", { bubbles: true, clientX: window.__drag.x, clientY: window.__drag.y, button: 0, pointerId: 1 })); })(); 0`;
  const state = (scenario, width, height = 900) => ({ name: `flow-web-${scenario}-${width}`, url: home(scenario), width, height, settleMs: 2500, steps: [{ shot: `flow-web-${scenario}-${width}.png` }, { checks: "settled" }] });
  const ws = (name) => row("button[aria-label]", name);
  const tab = tabRow;
  const menu = (name, el, extra = []) => ({ name: `flow-web-menu-${name}`, url: home("normal"), width: 1440, height: 900, settleMs: 2500, steps: [...extra, { eval: `${el}.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: ${el}.getBoundingClientRect().left + 40, clientY: ${el}.getBoundingClientRect().top + 12, button: 2 })); 0` }, { wait: 500 }, { shot: `flow-web-menu-${name}.png` }, { eval: `[...document.querySelectorAll("[role=menuitem]")].map((r) => r.textContent.trim() + (r.disabled || r.getAttribute("aria-disabled") === "true" ? "(off)" : "")).join(" | ")` }] });
  return [
    ...["normal", "loading", "offline", "web-empty", "web-fresh", "web-down", "web-unsupported", "errors", "web-stale", "web-states", "web-many", "web-agents", "web-no-agents"].flatMap((scenario) => [1280, 1440, 1920].map((width) => state(scenario, width, width === 1920 ? 1080 : 900))),
    { name: "flow-web-stale-after", url: home("web-stale"), width: 1440, height: 900, settleMs: 2500, steps: [{ eval: 'window.__fixtures.emit("nas", "/events?v=4", { type: "web_changed", rev: 99 }); 0' }, { wait: 1500 }, { shot: "flow-web-stale-after.png" }] },
    menu("tab", tab("t4")),
    menu("workspace", ws("Literature")),
    { name: "flow-web-delete-workspace", url: home("normal"), width: 1440, height: 900, settleMs: 2500, steps: [{ eval: `${ws("School")}.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 1200, clientY: 600, button: 2 })); 0` }, { wait: 400 }, { eval: '[...document.querySelectorAll("[role=menuitem]")].find((r) => r.textContent.includes("Delete workspace")).click(); 0' }, { wait: 600 }, { shot: "flow-web-delete-workspace.png" }, { checks: "dialog" }] },
    { name: "flow-web-delete-failed", url: home("web-refused"), width: 1440, height: 900, settleMs: 2500, steps: [{ eval: `${ws("Literature")}.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: 1200, clientY: 600, button: 2 })); 0` }, { wait: 400 }, { eval: '[...document.querySelectorAll("[role=menuitem]")].find((r) => r.textContent.includes("Delete workspace")).click(); 0' }, { wait: 500 }, { eval: '[...document.querySelectorAll("button")].find((b) => b.textContent.startsWith("Delete workspace")).click(); 0' }, { wait: 900 }, { shot: "flow-web-delete-failed.png" }] },
    { name: "flow-web-drag-tab-workspace", url: home("normal"), width: 1440, height: 900, settleMs: 2500, steps: [{ eval: dragTo(tab("t4"), ws("Literature")) }, { wait: 400 }, { shot: "flow-web-drag-tab-workspace.png" }, { eval: release }, { wait: 700 }, { shot: "flow-web-drag-tab-workspace-dropped.png" }] },
    { name: "flow-web-drag-tab-pin", url: home("normal"), width: 1440, height: 900, settleMs: 2500, steps: [{ eval: dragTo(tab("t4"), tab("t2"), 0.8) }, { wait: 400 }, { shot: "flow-web-drag-tab-pin.png" }, { eval: release }, { wait: 800 }, { shot: "flow-web-drag-tab-pin-after.png" }, { eval: '[...document.querySelectorAll("[role=listitem]")].map((r) => r.getAttribute("aria-label")).join(" | ")' }] },
    { name: "flow-web-drag-workspace", url: home("normal"), width: 1440, height: 900, settleMs: 2500, steps: [{ eval: dragTo(ws("Literature"), ws("Applications"), 0.8) }, { wait: 400 }, { shot: "flow-web-drag-workspace.png" }, { eval: release }, { wait: 800 }, { shot: "flow-web-drag-workspace-after.png" }] },
    { name: "flow-web-drag-blocked", url: home("normal"), width: 1440, height: 900, settleMs: 2500, steps: [{ eval: dragTo(tab("t4"), ws("School")) }, { wait: 400 }, { shot: "flow-web-drag-blocked.png" }] },
    { name: "flow-web-switch", url: home("normal"), width: 1440, height: 900, settleMs: 2500, steps: [{ eval: `${ws("Home")}.click(); 0` }, { wait: 90 }, { shot: "flow-web-switch-90.png" }, { wait: 500 }, { shot: "flow-web-switch-done.png" }] },
    { name: "flow-web-resize", url: home("normal"), width: 1440, height: 900, settleMs: 2500, steps: [{ eval: 'document.querySelector("[aria-label=\'Resize sidebar\']").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", shiftKey: true, bubbles: true })); 0' }, { wait: 300 }, { shot: "flow-web-resize.png" }, { eval: 'JSON.stringify({ side: document.querySelector(".web-side").getBoundingClientRect().width, rail: document.querySelector(".rail").getBoundingClientRect().width, saved: localStorage.getItem("thaali.webSidebarWidth") })' }] },
    ...webAgentsJobs(home, row),
    ...webNewWorkspaceJobs(home),
    ...webFoldersJobs(home, row, dragTo, release),
  ];
}

/**
 * The file tab as an IDE (`--flow file-tab`) on the `web-files` scenario at 1440: a folder opened with its tree, a file opened with the tree of its folder, a project file with folders open, git (marks, the gutter, a bar's before and now, the branch's panel and a file opened from it), editing and the unsaved state,
 * a helper's change followed live and its diff, a helper's change under unsaved edits and the refused save, search across the root, go to file, a folder of fourteen hundred names, the states (empty, gone, too large, failing),
 * a viewer per kind, a file's two views (Markdown, HTML, SVG and a table rendered; a tab pinned rendered, and drifted to its code), the narrow window, and a pinned tab that was navigated away from home.
 */
function fileTabJobs() {
  const open = (text) => ({ eval: `[...document.querySelectorAll("[role=listitem]")].find((el) => el.textContent.includes(${JSON.stringify(text)}))?.click(); 0` });
  const job = (name, steps, extra = {}) => ({ name: `flow-file-tab-${name}`, url: `${ORIGIN}/?fixtures=web-files`, width: 1440, height: 900, settleMs: 6000, steps: [...steps, { shot: `flow-file-tab-${name}.png` }], ...extra });
  const row = (suffix) => ({ eval: `document.querySelector('[role=treeitem][data-path$="${suffix}"]')?.click(); 0` });
  const twice = (role, suffix) => ({ eval: `(() => { const el = document.querySelector('[role=${role}][data-path$="${suffix}"]'); for (const detail of [1, 2]) el.dispatchEvent(new MouseEvent("click", { bubbles: true, detail })); el.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, detail: 2 })); })(); 0` });
  const go = (suffix) => twice("treeitem", suffix);
  const look = (suffix) => twice("option", suffix);
  // Turns the shown file to its rendered form or its text, from the header's menu.
  const pressRadio = (label) => ({ eval: `(async () => { document.querySelector('button[aria-label="File menu"]')?.click(); await new Promise((r) => setTimeout(r, 350)); [...document.querySelectorAll("[role=menu] button.menu-item")].find((b) => b.textContent.trim() === ${JSON.stringify(label)})?.click(); })(); 0` });
  const pressText = (label) => ({ eval: `[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === ${JSON.stringify(label)})?.click(); 0` });
  const type = (text) => ({ eval: `(() => { const c = document.querySelector(".cm-content"); c.focus(); document.execCommand("insertText", false, ${JSON.stringify(text)}); })(); 0` });
  const key = (k, mods = {}) => ({ eval: `window.dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(k)}, bubbles: true, ...${JSON.stringify(mods)} })); 0` });
  const press = (selector) => ({ eval: `(() => { const el = document.querySelector(${JSON.stringify(selector)}); el.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, clientX: el.getBoundingClientRect().left + 3, clientY: el.getBoundingClientRect().top + 4 })); })(); 0` });
  // Rests the pointer on the first place the editor shows `text`, as a hand does: the editor asks about the word there.
  const hoverWord = (text) => ({ eval: `(() => { const line = [...document.querySelectorAll(".cm-content .cm-line")].find((l) => l.textContent.includes(${JSON.stringify(text)})); const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT); let at = line.textContent.indexOf(${JSON.stringify(text)}) + 1; let node = walker.nextNode(); while (node && at > node.textContent.length) { at -= node.textContent.length; node = walker.nextNode(); } const range = document.createRange(); range.setStart(node, at); range.setEnd(node, at); const box = range.getBoundingClientRect(); for (const type of ["mousemove", "mousemove"]) document.querySelector(".cm-content").dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: box.left + 1, clientY: box.top + box.height / 2 })); })(); 0` });
  // A Cmd-click on the first place the editor shows `text`, which goes to the definition of the word there.
  const commandClick = (text) => ({ eval: `(() => { const line = [...document.querySelectorAll(".cm-content .cm-line")].find((l) => l.textContent.includes(${JSON.stringify(text)})); const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT); let at = line.textContent.indexOf(${JSON.stringify(text)}) + 1; let node = walker.nextNode(); while (node && at > node.textContent.length) { at -= node.textContent.length; node = walker.nextNode(); } const range = document.createRange(); range.setStart(node, at); range.setEnd(node, at); const box = range.getBoundingClientRect(); document.querySelector(".cm-content").dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, button: 0, metaKey: true, clientX: box.left + 1, clientY: box.top + box.height / 2 })); })(); 0` });
  // The box says the project's TypeScript server changed state.
  const languageSays = (state, reason) => ({ eval: `window.__fixtures.emit("nas", "/events?v=4", ${JSON.stringify({ type: "code_language", language: "typescript", root: "/var/home/ankur/projects/thaali", state, ...(reason === undefined ? {} : { reason }) })}); 0` });
  const save = key("s", { metaKey: true });
  const field = (selector, value) => ({ eval: `(() => { const el = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(el.constructor.prototype, "value").set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event("input", { bubbles: true })); })(); 0` });
  const helper = (path, text) => ({ eval: `window.__fixtures.writeAs(${JSON.stringify(path)}, ${JSON.stringify(text)}, "helper:b-1"); 0` });
  const SCHEDULE = "/var/home/ankur/projects/thaali/src/schedule.ts";
  const wait = { wait: 1400 };
  const project = [open("thaali"), wait];
  const inSrc = [...project, row("/src"), { wait: 500 }, go("/src/App.tsx"), wait];
  const edit = [...inSrc, go("/src/schedule.ts"), wait];
  return [
    job("folder", project),
    job("git-folder", [...project, row("/src"), { wait: 800 }]),
    job("git-gutter", [...inSrc, go("/src/App.tsx"), wait]),
    job("git-peek", [...inSrc, go("/src/App.tsx"), wait, press(".cm-git-gutter .cm-gutterElement:has(.cm-git-modified)"), { wait: 900 }]),
    job("git-diff", [...inSrc, go("/src/App.tsx"), wait, press(".cm-git-gutter .cm-gutterElement:has(.cm-git-modified)"), { wait: 400 }, { eval: `[...document.querySelectorAll("[role=dialog] button.menu-item")].find((b) => b.textContent.includes("Show all changes")).click(); 0` }, { wait: 800 }]),
    job("git-peek-removed", [...inSrc, go("/src/App.tsx"), wait, press(".cm-git-gutter .cm-gutterElement:has(.cm-git-deleted)"), { wait: 500 }]),
    job("git-branch", [...inSrc, { eval: `document.querySelector("button.file-head__branch").click(); 0` }, { wait: 900 }]),
    job("git-branch-find", [...inSrc, { eval: `document.querySelector("button.file-head__branch").click(); 0` }, { wait: 900 }, field("[role=dialog] input", "rel"), { wait: 400 }]),
    job("git-branch-refused", [...inSrc, { eval: `document.querySelector("button.file-head__branch").click(); 0` }, { wait: 900 }, { eval: `[...document.querySelectorAll("[role=dialog] button.menu-item")].find((b) => b.textContent.includes("scratch")).click(); 0` }, { wait: 900 }]),
    job("git-branch-open", [...inSrc, { eval: `document.querySelector("button.file-head__branch").click(); 0` }, { wait: 900 }, { eval: `[...document.querySelectorAll("[role=dialog] button.menu-item")].find((b) => b.textContent.includes("legacy.ts")).click(); 0` }, wait]),
    job("git-peek-staged", [...inSrc, go("/src/App.tsx"), wait, press(".cm-git-gutter .cm-gutterElement:has(.cm-git-modified)"), { wait: 900 }, { eval: `[...document.querySelectorAll("[role=dialog] button.menu-item")].find((b) => b.textContent.includes("Stage")).click(); 0` }, { wait: 900 }]),
    job("git-peek-added", [...inSrc, go("/src/App.tsx"), wait, press(".cm-git-gutter .cm-gutterElement:has(.cm-git-added)"), { wait: 700 }]),
    job("hover", [...inSrc, go("/src/App.tsx"), wait, hoverWord("load("), { wait: 1500 }]),
    job("hover-short", [...inSrc, go("/src/App.tsx"), wait, hoverWord("sessions ="), { wait: 1500 }]),
    job("hover-same-file", [...inSrc, go("/src/App.tsx"), wait, hoverWord("sessions.map"), { wait: 1500 }]),
    job("definition-other-file", [...inSrc, go("/src/App.tsx"), wait, hoverWord("load("), { wait: 1500 }, { eval: `document.querySelector(".cm-code-hover button.menu-item")?.click(); 0` }, { wait: 2500 }]),
    job("definition-click", [...inSrc, go("/src/App.tsx"), wait, commandClick("load("), { wait: 2500 }]),
    job("language-starting", [...inSrc, go("/src/App.tsx"), wait, languageSays("starting"), { wait: 600 }]),
    job("language-failed", [...inSrc, go("/src/App.tsx"), wait, languageSays("failed", "it ended; it starts again when next asked"), { wait: 600 }, { hover: "[data-language-server]" }, { wait: 900 }]),
    job("status-narrow", [...inSrc, go("/src/App.tsx"), wait, { eval: `document.querySelector(".cm-content").focus(); document.execCommand("selectAll"); 0` }, { wait: 400 }], { width: 820, height: 700 }),
    job("git-ghost", [...inSrc, go("/src/legacy.ts"), wait]),
    job("file", [open("schedule.ts"), wait]),
    job("project-file", inSrc),
    job("file-menu", [...inSrc, { eval: `document.querySelector("button[aria-label='File menu']").click(); 0` }, { wait: 500 }]),
    job("enter-folder", [...project, go("/src"), wait]),
    job("file-menu", [...inSrc, { eval: `document.querySelector('button[aria-label="File menu"]')?.click(); 0` }, { wait: 500 }]),
    job("view-menu", [open("dadi-notes.md"), wait, { eval: `document.querySelector('button[aria-label="File menu"]')?.click(); 0` }, { wait: 500 }]),
    job("view-menu-narrow", [open("dadi-notes.md"), wait, { eval: `document.querySelector('button[aria-label="File menu"]')?.click(); 0` }, { wait: 500 }], { width: 820, height: 700 }),
    job("view-menu-wide", [open("dadi-notes.md"), wait, { eval: `document.querySelector('button[aria-label="File menu"]')?.click(); 0` }, { wait: 500 }], { width: 1920, height: 1200 }),
    job("look-around", [...project, look("/src"), wait, look("/src/components"), wait]),
    job("look-file", [...project, look("/src"), wait, look("/src/App.tsx"), wait]),
    job("return-home", [...project, go("/src"), wait, look("/src/App.tsx"), wait, { eval: `document.querySelector("[role=listitem][data-open]").dispatchEvent(new MouseEvent("dblclick", { bubbles: true, detail: 2 })); 0` }, wait]),
    job("folders-open", [...inSrc, row("/components"), { wait: 500 }, go("/src/components/Card.tsx"), wait]),
    job("markdown", [open("dadi-notes.md"), wait, pressRadio("Rendered"), wait]),
    job("markdown-source", [open("dadi-notes.md"), wait]),
    job("view-pinned-rendered", [open("notes.md"), wait]),
    job("view-pinned-drifted", [open("notes.md"), wait, pressRadio("Code"), wait]),
    job("view-html", [...project, look("/docs"), wait, look("/docs/page.html"), wait, pressRadio("Rendered"), wait]),
    job("view-svg", [...project, look("/docs"), wait, look("/docs/diagram.svg"), wait, pressRadio("Rendered"), wait]),
    job("view-table", [open("grades.csv"), wait, pressRadio("Rendered"), wait]),
    job("image", [open("receipt.png"), wait]),
    job("table", [open("grades.csv"), wait]),
    job("binary", [open("capture.bin"), wait]),
    job("gone", [open("hw2.pdf"), wait]),
    job("empty-folder", [open("scratch"), wait]),
    job("too-large", [open("huge.log"), wait]),
    job("large-directory", [open("big"), wait]),
    job("large-directory-scrolled", [open("big"), wait, { eval: `document.querySelectorAll("[role=listbox]")[0]?.parentElement && (document.querySelectorAll(".scroll")[1].scrollTop = 20000); 0` }, { wait: 500 }]),
    job("edit-dirty", [...edit, type("// reviewed\n"), { wait: 400 }]),
    job("edit-saved", [...edit, type("// reviewed\n"), { wait: 300 }, save, { wait: 700 }]),
    job("follow", [...inSrc, go("/src/schedule.ts"), wait, helper(SCHEDULE, "// the helper moved the rooms\nexport const rooms = [\"B-204\"];\n"), { wait: 1200 }]),
    job("follow-diff", [...inSrc, go("/src/schedule.ts"), wait, helper(SCHEDULE, "// the helper moved the rooms\nexport const rooms = [\"B-204\"];\n"), { wait: 1200 }, pressText("Changes"), { wait: 900 }]),
    job("pending", [...edit, type("// mine\n"), { wait: 300 }, helper(SCHEDULE, "export const rooms = [];\n"), { wait: 1200 }]),
    job("conflict-diff", [...edit, type("// mine\n"), { wait: 300 }, helper(SCHEDULE, "export const rooms = [];\n"), { wait: 1200 }, pressText("Review"), { wait: 1000 }]),
    job("two-files-unsaved", [...edit, type("// mine\n"), { wait: 300 }, go("/src/App.tsx"), wait]),
    job("search", [...project, key("f", { metaKey: true, altKey: true }), { wait: 500 }, field("input[aria-label='Search in files']", "session"), { wait: 1200 }]),
    job("go-to-file", [...project, key("o", { metaKey: true }), { wait: 600 }, field("input[role=combobox]", "card"), { wait: 600 }]),
    job("failed", [{ eval: "window.__fixtures.failFiles(500); 0" }, open("thaali"), wait]),
    job("narrow", project, { width: 700, height: 800 }),
    job("pinned-away", [open("thaali"), wait, row("/src"), { wait: 400 }, go("/src/main.tsx"), wait, { eval: `[...document.querySelectorAll("[role=listitem]")].find((el) => el.getAttribute("aria-label") === "main.tsx")?.dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); 0` }, { wait: 1200 }]),
  ];
}

/**
 * The terminal tab (`--flow terminal`) on the `web-terminals` scenario at 1440: a live shell (running and at a prompt), long output, search in the scrollback, the actions menu, a dropped socket
 * reattaching, a socket that cannot be reached (reconnecting), the shell ended, the session gone, a refusal and an old box, and a helper's shell in each state (working beside its agent's browser tab, working with
 * the Interrupt button in its toolbar, idle, asking), with the agents' workspace opened to show browser and terminal tabs together.
 */
function terminalTabJobs() {
  const job = (name, steps, extra = {}) => ({ name: `flow-terminal-${name}`, url: `${ORIGIN}/?fixtures=web-terminals`, width: 1440, height: 900, settleMs: 6000, steps: [...steps, { shot: `flow-terminal-${name}.png` }], ...extra });
  const open = (id) => ({ eval: `${tabRow(id)}.click(); 0` });
  /** A helper's row in an agent workspace, by what its helper is doing: its shell is named by its directory, so several read alike. */
  const agent = (workspace, state) => [{ eval: 'document.querySelector(".web-side [data-agent-folder] [aria-expanded]")?.click(); 0' }, { wait: 500 }, { eval: `[...document.querySelectorAll("button[data-agent]")].find((el) => el.textContent.includes(${JSON.stringify(workspace)}))?.click(); 0` }, { wait: 600 }, ...(state === undefined ? [] : [{ eval: `document.querySelector("[role=listitem][data-agent][data-helper=${state}]").click(); 0` }, { wait: 3200 }])];
  const wait = { wait: 3200 };
  const press = (label) => ({ eval: `[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === ${JSON.stringify(label)})?.click(); 0` });
  return [
    job("live", [open("pt-live"), wait]),
    job("more-menu", [open("pt-live"), wait, { eval: `document.querySelector("button[aria-label='Terminal menu']").click(); 0` }, { wait: 500 }]),
    job("busy", [open("pt-busy"), wait]),
    job("long", [open("pt-long"), wait]),
    job("find", [open("pt-live"), wait, { eval: `window.dispatchEvent(new KeyboardEvent("keydown", { key: "f", metaKey: true, bubbles: true })); 0` }, { wait: 500 }, { eval: `(() => { const el = document.querySelector("input[aria-label='Find in the terminal']"); Object.getOwnPropertyDescriptor(el.constructor.prototype, "value").set.call(el, "error"); el.dispatchEvent(new Event("input", { bubbles: true })); })(); 0` }, { wait: 600 }]),
    job("menu", [open("pt-live"), wait, press("Actions"), { wait: 500 }]),
    job("dropped", [open("pt-live"), wait, { eval: `window.__pty.refuse("pt-live", "pty_dial_failed"); window.__pty.drop("pt-live"); 0` }, { wait: 700 }]),
    job("reconnecting", [open("pt-reconnect"), { wait: 4200 }]),
    job("ended", [open("pt-ended"), { wait: 1800 }]),
    job("gone", [open("pt-gone"), wait]),
    job("refused", [open("pt-failed"), wait]),
    job("old-box", [open("pt-unsupported"), wait]),
    job("agents-both", [...agent("application-manager")]),
    job("helper-working", [...agent("application-manager", "working")]),
    job("helper-interrupt", [...agent("coding-manager", "working"), { wait: 1500 }, { eval: expectText("Interrupt") }]),
    job("helper-asking", [...agent("research-specialist", "asking")]),
    job("helper-idle", [...agent("research-specialist", "idle")]),
    job("delete-busy", [open("pt-busy"), wait, { eval: `(() => { const row = ${tabRow("pt-busy")}; row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 2200, clientY: 700 })); })(); 0` }, { wait: 500 }, { eval: `[...document.querySelectorAll("[role=menuitem]")].find((el) => el.textContent.includes("Delete tab"))?.click(); 0` }, { wait: 700 }]),
    job("delete-idle", [open("pt-gone"), wait, { eval: `(() => { const row = ${tabRow("pt-reconnect")}; row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 2200, clientY: 700 })); })(); 0` }, { wait: 500 }, { eval: `[...document.querySelectorAll("[role=menuitem]")].find((el) => el.textContent.includes("Delete tab"))?.click(); 0` }, { wait: 700 }]),
    job("new-terminal", [{ eval: `(() => { const row = [...document.querySelectorAll(".web-side button")].find((b) => b.getAttribute("aria-label") === "School"); row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 2200, clientY: 1000 })); })(); 0` }, { wait: 600 }]),
  ];
}

/**
 * The system sidebar's folders and typed tabs (`--flow web-folders`) on the `web-folders` scenario at 1440: folders closed and open, a folder holding one tab of each kind (page, file, terminal,
 * helper session at work), long names, a kind this version does not know and its page-region state, the folder and tab menus, the plus menu, renaming in place, keyboard focus, and drags (a tab over a folder, between
 * tabs of a folder, a folder reordered, a folder refused the temporary tabs, a tab dragged out of a folder into the pinned tier, a session refused the root); every folder and every tab in one is pinned. The changed neighbours (agent workspace, local pointers, empty, loading, offline) are captured once each.
 */
function webFoldersJobs(home, row, dragTo, release) {
  const folder = (name) => row("[data-folder]", name);
  const tab = tabRow;
  const click = (el) => ({ eval: `${el}?.click(); 0` });
  const opened = [click(`${folder("Course project")}`), { wait: 900 }];
  const job = (name, scenario, steps, extra = {}) => ({ name: `flow-web-folders-${name}`, url: home(scenario), width: 1440, height: 900, settleMs: 2500, steps: [...steps, { shot: `flow-web-folders-${name}.png` }], ...extra });
  const context = (el, x = 60) => ({ eval: `${el}.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: ${el}.getBoundingClientRect().left + ${x}, clientY: ${el}.getBoundingClientRect().top + 12, button: 2 })); 0` });
  const focus = (el) => ({ eval: `${el}.focus(); 0` });
  const key = (k) => ({ eval: `document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(k)}, bubbles: true })); 0` });
  const read = (what) => ({ eval: `JSON.stringify(${what})` });
  return [
    job("closed", "web-folders", [{ wait: 300 }, read('({ header: [...document.querySelectorAll(".web-side .web-section")[0].querySelectorAll("button")].map((b) => b.getAttribute("aria-label")), belowDivider: document.querySelector(".web-side [role=separator]")?.nextElementSibling?.textContent })')]),
    job("row-metrics", "web-folders", [...opened, { wait: 600 }, { eval: '(() => { const rows = [...document.querySelectorAll(".web-side [role=list] [role=listitem], .web-side [role=list] [data-folder], .web-side [role=list] > div > button.web-row, .web-side [role=list] button.web-row")].filter((r) => r.getBoundingClientRect().height > 0); const mid = (e) => { const b = e.getBoundingClientRect(); return b.top + b.height / 2; }; return JSON.stringify(rows.map((r) => { const m = mid(r); const parts = [...r.querySelectorAll("svg, img, .web-mark, .web-title, .web-count, [id] > *, input, button:not([data-nav]), span.tabular-nums")].filter((e) => e.getBoundingClientRect().height > 0 && !e.closest(".web-mark-badge")); const dev = parts.map((e) => Math.abs(mid(e) - m)); return { text: r.textContent.trim().slice(0, 18), h: Math.round(r.getBoundingClientRect().height * 10) / 10, maxDev: Math.round(Math.max(0, ...dev) * 10) / 10 }; })); })()' }]),
    job("empty-tabs", "web-folders", [click(`[...document.querySelectorAll(".web-side [role=tree] button, .web-side [role=tree] [role=treeitem]")].find((e) => e.textContent.includes("Applications"))`), { wait: 900 }, read('({ header: [...document.querySelectorAll(".web-side .web-section")[0].querySelectorAll("button")].map((b) => b.getAttribute("aria-label")), belowDivider: document.querySelector(".web-side [role=separator]")?.nextElementSibling?.textContent })')]),
    job("open", "web-folders", opened),
    job("open-long", "web-folders", [...opened, click(`${folder("Reading list")}`), { wait: 900 }]),
    job("hover-tab", "web-folders", [...opened, { eval: `${tab("c2")}.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" })); 0` }, { wait: 900 }]),
    job("unsupported-open", "web-folders", [...opened, click(`${folder("Reading list")}`), { wait: 600 }, click(tab("c5")), { wait: 900 }]),
    job("file-open", "web-folders", [...opened, click(tab("c2")), { wait: 900 }]),
    job("menu-folder", "web-folders", [context(folder("Scratch"))]),
    job("menu-tab-terminal", "web-folders", [...opened, context(tab("c3"))]),
    job("menu-tab-page", "web-folders", [...opened, context(tab("c1"))]),
    job("new-folder", "web-folders", [{ eval: 'document.querySelector(".web-side button[aria-label=\'New folder\']").click(); 0' }, { wait: 900 }, read('({ field: document.activeElement?.getAttribute("aria-label"), value: document.activeElement?.value, selected: document.activeElement?.selectionStart === 0 && document.activeElement?.selectionEnd === document.activeElement?.value?.length })')]),
    job("rename", "web-folders", [focus(`${folder("Scratch")}`), key("F2"), { wait: 600 }, read('({ field: document.activeElement?.getAttribute("aria-label"), value: document.activeElement?.value })')]),
    job("focus", "web-folders", [...opened, focus(`${folder("Course project")}`), key("ArrowDown"), key("ArrowDown"), { wait: 400 }, read('document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.textContent')]),
    job("drag-tab-folder", "web-folders", [{ eval: dragTo(tab("c7"), folder("Scratch")) }, { wait: 500 }, read('({ hot: [...document.querySelectorAll("[data-drop-hot]")].map((e) => e.textContent.trim().slice(0, 20)), edge: [...document.querySelectorAll("[data-drop-gap]")].map((e) => e.dataset.dropGap + ":" + e.textContent.trim().slice(0, 16)), hint: document.querySelector("[aria-live=polite]")?.textContent })')]),
    job("drag-tab-between", "web-folders", [...opened, { eval: dragTo(tab("c7"), tab("c2"), 0.8) }, { wait: 500 }, read('({ hot: [...document.querySelectorAll("[data-drop-hot]")].map((e) => e.textContent.trim().slice(0, 20)), edge: [...document.querySelectorAll("[data-drop-gap]")].map((e) => e.dataset.dropGap + ":" + e.textContent.trim().slice(0, 16)), hint: document.querySelector("[aria-live=polite]")?.textContent })')]),
    job("drag-folder", "web-folders", [{ eval: dragTo(folder("Course project"), folder("Reading list"), 0.8) }, { wait: 500 }, read('({ hot: [...document.querySelectorAll("[data-drop-hot]")].map((e) => e.textContent.trim().slice(0, 20)), edge: [...document.querySelectorAll("[data-drop-gap]")].map((e) => e.dataset.dropGap + ":" + e.textContent.trim().slice(0, 16)), hint: document.querySelector("[aria-live=polite]")?.textContent })')]),
    job("drag-folder-refused", "web-folders", [{ eval: dragTo(folder("Course project"), tab("c7"), 0.8) }, { wait: 500 }, read('({ hot: [...document.querySelectorAll("[data-drop-hot]")].map((e) => e.textContent.trim().slice(0, 20)), edge: [...document.querySelectorAll("[data-drop-gap]")].length, hint: document.querySelector("[aria-live=polite]")?.textContent })')]),
    job("drag-tab-out", "web-folders", [...opened, { eval: dragTo(tab("c2"), tab("c7"), 0.8) }, { wait: 500 }, read('({ hot: [...document.querySelectorAll("[data-drop-hot]")].map((e) => e.textContent.trim().slice(0, 20)), edge: [...document.querySelectorAll("[data-drop-gap]")].map((e) => e.dataset.dropGap + ":" + e.textContent.trim().slice(0, 16)), hint: document.querySelector("[aria-live=polite]")?.textContent })')]),
    job("drag-session-root", "web-folders", [...opened, { eval: dragTo(tab("c4"), tab("t2"), 0.8) }, { wait: 500 }, read('({ hot: [...document.querySelectorAll("[data-drop-hot]")].map((e) => e.textContent.trim().slice(0, 20)), edge: [...document.querySelectorAll("[data-drop-gap]")].map((e) => e.dataset.dropGap + ":" + e.textContent.trim().slice(0, 16)), hint: document.querySelector("[aria-live=polite]")?.textContent })')]),
    job("drag-folder-dropped", "web-folders", [{ eval: dragTo(tab("c7"), folder("Scratch")) }, { wait: 300 }, { eval: release }, { wait: 900 }, read('[...document.querySelectorAll("[data-folder]")].map((f) => f.textContent.trim())')]),
    job("agents", "web-agents", [{ eval: 'document.querySelector(".web-side [data-agent-folder] [aria-expanded]")?.click(); 0' }, { wait: 500 }, click(row("button[data-agent]", "finance")), { wait: 700 }]),
    job("local", "web-local", [{ wait: 300 }]),
    job("empty", "web-empty", [{ wait: 300 }]),
    job("loading", "loading", [{ wait: 200 }]),
    job("offline", "offline", [{ wait: 300 }]),
    job("failed", "errors", [{ wait: 300 }]),
  ];
}

/**
 * The new workspace card (`--flow web-new-workspace`): the Workspaces header with its plus at rest, the card in naming mode (the default name selected; then a typed name), creating (the box is not
 * answering, so the card stays pending), failed (the box refuses, so the card carries Retry), created (the card is chosen, a blank tab open), Escape (the card goes), and the empty box (a button, no list).
 */
function webNewWorkspaceJobs(home) {
  const field = '.web-side input[aria-label="Workspace name"]';
  const type = (text) => ({ eval: `(() => { const el = document.querySelector(${JSON.stringify(field)}); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(el, ${JSON.stringify(text)}); el.dispatchEvent(new Event("input", { bubbles: true })); })(); 0` });
  const submit = { eval: `document.querySelector(${JSON.stringify(field)}).form.requestSubmit(); 0` };
  const escape = { eval: `document.querySelector(${JSON.stringify(field)}).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); 0` };
  const read = { eval: `JSON.stringify({ focused: document.activeElement?.getAttribute("aria-label"), selected: (() => { const el = document.querySelector(${JSON.stringify(field)}); return el ? el.value.slice(el.selectionStart, el.selectionEnd) : null; })(), field: !!document.querySelector(${JSON.stringify(field)}), modal: !!document.querySelector("[role=dialog]"), header: document.querySelector(".web-side .web-section")?.textContent, cards: [...document.querySelectorAll(".web-side [role=tree] button[aria-label], .web-side [role=tree] input")].map((b) => (b.getAttribute("aria-label") ?? "") + (b.value ? "=" + b.value : "") + (b.hasAttribute("aria-current") ? "*" : "")) })` };
  const job = (name, scenario, steps) => ({ name: `flow-web-new-workspace-${name}`, url: home(scenario), width: 1440, height: 900, settleMs: 2500, steps: [...steps, { shot: `flow-web-new-workspace-${name}.png` }, read] });
  const open = { eval: `(document.querySelector('.web-side button[aria-label="New workspace"]') ?? [...document.querySelectorAll(".web-side button")].find((b) => b.textContent.includes("New workspace")))?.click(); 0` };
  return [
    job("idle", "normal", [{ wait: 300 }]),
    job("naming", "normal", [open, { wait: 700 }]),
    job("typed", "normal", [open, { wait: 500 }, type("Taxes 2026"), { wait: 200 }]),
    job("escaped", "normal", [open, { wait: 500 }, escape, { wait: 500 }]),
    job("creating", "web-flaky", [open, { wait: 500 }, type("Taxes 2026"), submit, { wait: 700 }]),
    job("failed", "web-refused", [open, { wait: 500 }, type("Taxes 2026"), submit, { wait: 900 }]),
    job("created", "normal", [open, { wait: 500 }, type("Taxes 2026"), submit, { wait: 900 }]),
    job("empty", "web-empty", [open, { wait: 500 }]),
  ];
}

/** The Agents folder of the sidebar (`--flow web-agents`); `home` and `row` are the web flow's helpers. */
function webAgentsJobs(home, row) {
  const toggle = { eval: 'document.querySelector(".web-side [data-agent-folder] [aria-expanded]")?.click(); 0' };
  const shown = `Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" }); document.dispatchEvent(new Event("visibilitychange"));`;
  const tabRow = (text) => row("[role=listitem][data-agent]", text);
  const pick = (text) => ({ eval: `${row("button[data-agent]", text)}?.click(); 0` });
  const readList = `JSON.stringify({ expanded: document.querySelector(".web-side [data-agent-folder] [aria-expanded]")?.getAttribute("aria-expanded"), agentWorkspaces: [...document.querySelectorAll(".web-side button[data-agent]")].map((r) => r.getAttribute("aria-label") + (r.hasAttribute("aria-current") ? "*" : "")), tabs: [...document.querySelectorAll("[role=listitem][data-agent]")].map((r) => r.getAttribute("aria-label")), draggable: document.querySelectorAll("[data-agent][data-drop]").length, closeButtons: document.querySelectorAll("[data-agent] .web-close").length, empty: document.body.innerText.includes("No agent is browsing"), noTabs: document.body.innerText.includes("No live tabs") })`;
  const readOpen = `JSON.stringify({ modal: !!document.querySelector("[role=dialog]"), region: !!document.querySelector(".web-region[data-agent]"), regionBox: (() => { const r = document.querySelector(".web-region")?.getBoundingClientRect(); return r && [Math.round(r.left), Math.round(r.width)]; })(), interrupt: document.querySelector(".web-interrupt")?.hasAttribute("data-shown") ?? null, scrimOpacity: (() => { const e = document.querySelector(".web-interrupt"); return e ? getComputedStyle(e).opacity : null; })(), takeover: [...document.querySelectorAll("button")].map((b) => b.textContent.trim()).filter((t) => /take over|return|hand back/i.test(t)) })`;
  const hover = { eval: `document.querySelector("[data-viewport]").dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerId: 1 })); document.querySelector("[data-viewport]").dispatchEvent(new PointerEvent("pointerenter", { pointerId: 1 })); 0` };
  const job = (name, scenario, width, steps) => ({ name: `flow-web-agents-${name}`, url: home(scenario), width, height: 900, settleMs: 2500, steps: [...steps, { shot: `flow-web-agents-${name}.png` }] });
  return [
    job("collapsed", "normal", 1440, [{ wait: 500 }, { eval: readList }]),
    job("list", "normal", 1440, [toggle, { wait: 700 }, { eval: readList }]),
    job("select", "normal", 1440, [toggle, { wait: 700 }, pick("finance"), { wait: 700 }, { eval: readList }]),
    job("menu", "normal", 1440, [toggle, { wait: 700 }, pick("finance"), { wait: 600 }, { eval: `(() => { const r = ${tabRow("")}; r.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: r.getBoundingClientRect().left + 40, clientY: r.getBoundingClientRect().top + 12, button: 2 })); })(); 0` }, { wait: 500 }, { eval: `[...document.querySelectorAll("[role=menuitem]")].map((r) => r.textContent.trim()).join(" | ")` }]),
    job("open", "web-viewer", 1440, [toggle, { wait: 700 }, pick("finance"), { wait: 500 }, { eval: `${shown} ${tabRow("")}.click(); 0` }, { wait: 1800 }, { eval: readOpen }]),
    job("interrupt", "web-viewer", 1440, [toggle, { wait: 700 }, pick("application"), { wait: 500 }, { eval: `${shown} ${tabRow("")}.click(); 0` }, { wait: 1800 }, hover, { wait: 500 }, { eval: 'document.querySelector(".web-interrupt").style.transition = "none"; 0' }, { wait: 300 }, { eval: readOpen }]),
    job("interrupted", "web-viewer", 1440, [toggle, { wait: 700 }, pick("application"), { wait: 500 }, { eval: `${shown} ${tabRow("")}.click(); 0` }, { wait: 1800 }, hover, { wait: 400 }, { eval: 'document.querySelector(".web-interrupt")?.click(); 0' }, { wait: 1200 }, { eval: readOpen }]),
    job("empty", "web-no-agents", 1440, [toggle, { wait: 700 }, { eval: readList }]),
    job("many", "web-agents", 1440, [toggle, { wait: 700 }, { eval: readList }]),
  ];
}

/**
 * The browsing sidebar as drawn and the page region beside it (`--flow web-look`): the sidebar at rest at 1280, 1440 and 1920, a tab open as the page region at
 * 1280 and 1440, a pinned tab dragged down over the temporary tabs. Reads back the page
 * region's and the sidebar's widths so the 720 px minimum is seen holding.
 */
function webLookJobs() {
  const home = (scenario) => `${ORIGIN}/?fixtures=${scenario}`;
  const shown = `Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" }); document.dispatchEvent(new Event("visibilitychange"));`;
  const open = (id) => ({ eval: `${shown} ${tabRow(id)}.click(); 0` });
  const widths = `JSON.stringify({ side: document.querySelector(".web-side")?.getBoundingClientRect().width, region: document.querySelector(".web-region")?.getBoundingClientRect().width ?? null, rail: document.querySelector(".rail")?.getBoundingClientRect().width })`;
  const rect = (el) => `(() => { const r = ${el}.getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`;
  const job = (name, width, steps, scenario = "web-viewer", height = width === 1920 ? 1080 : 900) => ({ name: `flow-web-look-${name}-${width}`, url: home(scenario), width, height, settleMs: 4000, steps: [...steps, { shot: `flow-web-look-${name}-${width}.png` }] });
  return [
    ...[1280, 1440, 1920].map((width) => job("rest", width, [{ wait: 800 }, { eval: widths }])),
    ...[1280, 1440].map((width) => job("page", width, [open("t2"), { wait: 1800 }, { eval: widths }])),
    job("drag-unpin", 1440, [
      { wait: 600 },
      { eval: `(() => { const a = ${rect(tabRow("t12"))}; const b = ${rect(tabRow("t4"))}; const fire = (type, x, y, target) => (target ?? window).dispatchEvent(new PointerEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0, pointerId: 1, isPrimary: true })); fire("pointerdown", a.x, a.y, ${tabRow("t12")}); for (const f of [0.25, 0.6, 1]) { window.__drag = { x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }; fire("pointermove", window.__drag.x, window.__drag.y); } })(); 0` },
      { wait: 500 },
    ]),
  ];
}

/**
 * The sidebar's tab rows and tooltip card (`--flow tabs`; `SNAP_DARK=1` for dark): rows at rest, a loaded row hovered (dot slid left, minus), an unloaded row hovered (red X), a pinned row away from its pin
 * hovered with its card, a pinned row at its pin, a temporary tab near expiry and a long title, each with the card shown.
 */
function tabsJobs() {
  const mark = (id) => ({ eval: `document.querySelectorAll("[data-probe]").forEach((el) => el.removeAttribute("data-probe")); ${tabRow(id)}?.setAttribute("data-probe", ""); 0` });
  const dark = process.env.SNAP_DARK === "1" ? "dark" : "light";
  /** WKWebView's synthetic mouse moves set neither :hover nor pointer events, so the flow mirrors every `.web-row:hover` / `:focus-within` rule onto the marked row and raises the pointer event the tooltip listens to. */
  const hoverIt = `(() => { const mirror = (rules) => { for (const rule of [...rules]) { if (rule.cssRules && !rule.selectorText) mirror(rule.cssRules); else if (rule.selectorText && /\\.web-row(:hover|:focus-within)/.test(rule.selectorText)) { const sel = rule.selectorText.split(",").filter((x) => /\\.web-row(:hover|:focus-within)/.test(x)).map((x) => x.replace(/\\.web-row(:hover|:focus-within)/, ".web-row[data-probe]")).join(","); try { (rule.parentRule ?? rule.parentStyleSheet).insertRule(sel + " {" + rule.style.cssText + "}", (rule.parentRule ?? rule.parentStyleSheet).cssRules.length); } catch {} } } }; if (!window.__mirrored) { window.__mirrored = true; for (const sheet of document.styleSheets) { try { mirror(sheet.cssRules); } catch {} } } const el = document.querySelector("[data-probe]"); el?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" })); return !!el; })()`;
  const at = (tag, id) => [mark(id), { eval: hoverIt }, { wait: 1000 }, { eval: `(() => { const t = document.querySelector("[role=tooltip]"); if (!t) { console.error("flow: no tab card on hover"); return "no card"; } const side = document.querySelector("[data-region=sidebar]").getBoundingClientRect(), r = t.getBoundingClientRect(); if (r.left < side.left - 0.5 || r.right > side.right + 0.5) console.error("flow: the tab card leaves the sidebar column: " + JSON.stringify([r.left, r.right, side.left, side.right])); const c = getComputedStyle(t).backgroundColor; if (!/^rgb\\(/.test(c)) console.error("flow: the tab card surface is not solid: " + c); return c; })()` }, { shot: `flow-tabs-${tag}-${dark}.png` }];
  return [
    {
      name: "flow-tabs",
      url: `${ORIGIN}/?fixtures=web-states`,
      width: 1440,
      height: 900,
      settleMs: 3000,
      steps: [{ shot: `flow-tabs-rest-${dark}.png` }, ...at("loaded-hover", "s0"), ...at("unloaded-hover", "s1"), ...at("pinned-away", "s8"), ...at("pinned-at-pin", "s7"), ...at("near-expiry", "s9"), ...at("github", "github-mark")],
    },
  ];
}

/**
 * Full screen (`--flow fullscreen`; `SNAP_DARK=1` for dark), on the `web-local` scenario, whose pages the dev mock draws where the engine would put
 * the native page view (above everything, so a frame shows what the page covers): the page menu's item (off and on, the gallery's copy of the overlay menu), the
 * tab between the sidebars, part of the way through the slide, at rest with both sidebars away (header and bar whole, the page the window's width), an address
 * being typed there, another tab chosen with it still on, and after leaving. Each frame reads back the two sidebars, the header, the bar and where the page view is; the last
 * compares the page's place with the one it left. The window is windowed in every frame: the system full screen is his own and is not asked for.
 */
function fullscreenJobs() {
  const dark = process.env.SNAP_DARK === "1" ? "dark" : "light";
  const read = `(() => { const box = (el) => { if (!el || getComputedStyle(el).display === "none") return null; const r = el.getBoundingClientRect(); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height)].join(","); }; const q = (s) => document.querySelector(s); const out = { rail: box(q(".rail")), sidebar: box(q(".web-side")), header: box(q(".cmd-head")), headerHidden: q(".cmd-headwrap")?.hidden ?? null, bar: box(q(".cmd-bar")), page: box(q("[data-mock-page-view]")), exit: !!q("[aria-label='Exit full screen']"), hide: !!q("[aria-label='Hide tab']") }; if (out.headerHidden) console.error("flow: the header is hidden in full screen"); return JSON.stringify(out); })()`;
  const chord = `window.dispatchEvent(new KeyboardEvent("keydown", { key: "f", metaKey: navigator.platform.startsWith("Mac"), ctrlKey: !navigator.platform.startsWith("Mac"), shiftKey: true, bubbles: true, cancelable: true })); 0`;
  const frame = (name) => [{ shot: `flow-fullscreen-${name}-${dark}.png` }, { eval: read }];
  const menu = (name) => ({ name: `flow-fullscreen-menu-${name}`, url: `${ORIGIN}/?fixtures=normal&gallery=web.menu.${name}`, width: 320, height: 520, settleMs: 1200, steps: [{ shot: `flow-fullscreen-menu-${name}-${dark}.png` }, { eval: `[...document.querySelectorAll("[role=menuitem]")].map((r) => r.textContent.trim()).join(" | ")` }] });
  const away = `(() => { const rail = document.querySelector(".rail").getBoundingClientRect(), side = document.querySelector(".web-side").getBoundingClientRect(), head = document.querySelector(".cmd-head").getBoundingClientRect(); const ok = rail.right <= 0 && side.left >= innerWidth && Math.round(head.width) === innerWidth; if (!ok) console.error("flow: the sidebars are not away in full screen"); return ok ? "sidebars away, header the window's width" : "SIDEBARS NOT AWAY"; })()`;
  return [
    menu("local"),
    menu("fullscreen"),
    {
      name: "flow-fullscreen",
      url: `${ORIGIN}/?fixtures=web-local`,
      width: 1440,
      height: 900,
      settleMs: 5000,
      steps: [
        { eval: `${tabRow("tl1")}.click(); 0` },
        // The dev server has no default-browser check to answer, and says so in a toast: the frames wait for it to go.
        { wait: 7500 },
        { eval: `window.__fsBefore = (() => { const r = document.querySelector("[data-mock-page-view]").getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round).join(","); })(); window.__fsBefore` },
        ...frame("windowed"),
        { eval: chord },
        { wait: 120 },
        ...frame("sliding"),
        { wait: 900 },
        ...frame("rest"),
        { eval: away },
        { eval: `document.querySelector(".cmd-bar .cmd-disp").click(); 0` },
        { wait: 600 },
        ...frame("address"),
        { eval: `document.activeElement?.blur?.(); window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", code: "Tab", ctrlKey: true, bubbles: true, cancelable: true })); 0` },
        { wait: 1500 },
        ...frame("other-tab"),
        { eval: away },
        { eval: `document.querySelector("[aria-label='Exit full screen']").click(); 0` },
        { wait: 900 },
        ...frame("exit"),
        { eval: `(() => { const r = document.querySelector("[data-mock-page-view]").getBoundingClientRect(); const now = [r.left, r.top, r.width, r.height].map(Math.round).join(","); if (now !== window.__fsBefore) console.error("flow: the page did not return to its place: " + now + " was " + window.__fsBefore); return now === window.__fsBefore ? "page back where it was" : "PAGE MOVED"; })()` },
      ],
    },
  ];
}

/**
 * The composers' + menu and the camera (`--flow plus`): the thread composer's menu and Talk to Dadi's, open; the camera
 * modal with a painted stream (live, then the shot) and with the camera refused. Each reads back the menu's rows.
 */
function plusJobs() {
  const rows = `[...document.querySelectorAll("[role=menuitem]")].map((r) => r.textContent.trim()).join(" | ") || "no menu"`;
  return [
    { name: "flow-plus-thread", url: `${ORIGIN}/?fixtures=normal`, width: 1440, height: 900, settleMs: 2500, steps: [{ eval: sidebarRow("schedule-specialist") }, { wait: 1200 }, { eval: 'document.querySelector("button[aria-label=Attach]").click(); 0' }, { wait: 500 }, { shot: "flow-plus-thread-menu.png" }, { eval: rows }] },
    { name: "flow-plus-dock", url: `${ORIGIN}/?fixtures=normal`, width: 1440, height: 900, settleMs: 2500, steps: [{ eval: 'document.querySelector("button[aria-label=\'Talk to Dadi\']").click(); 0' }, { wait: 700 }, { eval: 'document.querySelector("button[aria-label=Add]").click(); 0' }, { wait: 500 }, { shot: "flow-plus-dock-menu.png" }, { eval: rows }] },
    { name: "flow-plus-camera", url: `${ORIGIN}/?fixtures=normal&gallery=camera.modal`, width: 1100, height: 760, settleMs: 2000, steps: [{ shot: "flow-plus-camera-live.png" }, { eval: clickText("button", "Take photo") }, { wait: 600 }, { shot: "flow-plus-camera-shot.png" }, { eval: '[...document.querySelectorAll("button")].map((b) => b.textContent).filter(Boolean).join(" | ")' }] },
    { name: "flow-plus-camera-denied", url: `${ORIGIN}/?fixtures=normal&gallery=camera.modal.denied`, width: 1100, height: 760, settleMs: 1500, steps: [{ shot: "flow-plus-camera-denied.png" }] },
  ];
}

/**
 * What woke a block (`--flow wake`): the cause line sits directly above the pill, for a reminder, another agent's message and Hath's
 * notice alike, and never under it; no line under Ankur's own message. Each pill is checked against its line (read back).
 */
function wakeJobs() {
  const read = `[...document.querySelectorAll("[data-work]")].map((row) => { const cause = row.querySelector("[data-wake-cause]"); const pill = row.querySelector(".work-pill"); const c = cause?.getBoundingClientRect(); const p = pill?.getBoundingClientRect(); return (cause ? cause.textContent + (c.bottom <= p.top + 1 ? " [above]" : " [NOT ABOVE]") : "no line"); }).join(" | ")`;
  const job = (name, agent, route) => ({ name: `flow-wake-${name}`, url: `${ORIGIN}/?fixtures=normal&wake=1`, width: 1440, height: 1100, settleMs: 2500, steps: [{ eval: sidebarRow(agent) }, { wait: 1500 }, { eval: `document.querySelector('[placeholder="Message agent"]') ? 0 : ${sidebarRow(agent)}` }, { wait: 1500 }, { shot: `flow-wake-${name}.png` }, { eval: read }] });
  /** A cause line far wider than its closed pill: the pill is its own content width (read back as the pill's and the line's widths). */
  const widths = `JSON.stringify([...document.querySelectorAll("[data-work]")].map((row) => { const cause = row.querySelector("[data-wake-cause]"); const pill = row.querySelector(".work-pill"); const word = pill?.querySelector(".work-pill__word + .work-pill__quiet, .work-pill__word"); const face = pill?.querySelector(".work-pill__head > span"); return { cause: cause ? Math.round(cause.getBoundingClientRect().width) : null, pill: Math.round(pill.getBoundingClientRect().width), face: Math.round(face.getBoundingClientRect().width), column: Math.round(row.getBoundingClientRect().width) }; }))`;
  return [job("finance", "finance-specialist"), job("schedule", "schedule-specialist"), { ...job("long", "finance-specialist"), name: "flow-wake-long", url: `${ORIGIN}/?fixtures=normal&wake=1&longWake=1`, steps: [{ eval: `localStorage.setItem("thaali.railWidth", "560"); 0` }, { eval: "location.reload(); 0" }, { wait: 2500 }, { eval: sidebarRow("finance-specialist") }, { wait: 1500 }, { eval: `document.querySelector("[data-work]")?.scrollIntoView({ block: "center" }); 0` }, { wait: 400 }, { shot: "flow-wake-long.png" }, { eval: widths }, { eval: `JSON.stringify([...document.querySelectorAll("[data-pill-column]")].map((c) => { const cause = c.querySelector("[data-wake-cause]"); const pill = c.querySelector(".work-pill--float"); return cause && pill ? { liveCause: Math.round(cause.getBoundingClientRect().width), livePill: Math.round(pill.getBoundingClientRect().width) } : null; }).filter(Boolean))` }, { eval: `(() => { const row = [...document.querySelectorAll("[data-work]")].find((r) => r.querySelector("[data-wake-cause]")); window.__row = row; row.querySelector(".work-pill__head--button").click(); return 0; })()` }, { wait: 700 }, { eval: `window.__row.querySelector(".work-pill__head--button").click(); 0` }, { wait: 120 }, { eval: `Math.round(window.__row.querySelector(".work-pill").getBoundingClientRect().width) + " during close"` }, { wait: 700 }, { eval: `Math.round(window.__row.querySelector(".work-pill").getBoundingClientRect().width) + (Math.abs(window.__row.querySelector(".work-pill").getBoundingClientRect().width - window.__row.querySelector(".work-pill__head > span").getBoundingClientRect().width - 28) <= 2 ? " after close: OWN WIDTH" : " after close: WIDER THAN ITS CONTENT") + " data-open " + window.__row.querySelector(".work-pill").hasAttribute("data-open") + " wrapper " + window.__row.querySelector(".work-pill").parentElement.className` }, { wait: 1500 }, { eval: `Math.round(window.__row.querySelector(".work-pill").getBoundingClientRect().width) + " later"` }, { shot: "flow-wake-long-closed.png" }] }];
}

/**
 * Going and attended answers (`--flow rsvp`): every going x attended x time combination on the Day grid and the Home widget at 13:00
 * (`planner-states`), and the plan card before the plan ends (Going / Not going) and after (Attended / Didn't attend).
 */
function rsvpJobs() {
  const open = (title) => `[...document.querySelectorAll("[data-plan], button")].find((el) => el.textContent.trim().startsWith(${JSON.stringify(title)}))?.click(); 0`;
  const read = `[...document.querySelectorAll("[role=radio], [role=group] button")].map((el) => el.textContent.trim() + ":" + (el.getAttribute("aria-checked") ?? el.getAttribute("aria-pressed"))).join(" | ")`;
  const scrollUp = `(() => { let el = document.querySelector("[data-look]"); while (el && el.scrollHeight <= el.clientHeight + 1) el = el.parentElement; if (el) el.scrollTop = Math.max(0, el.scrollTop - 330); return el ? el.scrollTop : -1; })()`;
  const job = (tag, route, steps) => ({ name: `flow-rsvp-${tag}`, url: `${ORIGIN}${route}`, width: 1440, height: 900, settleMs: 3000, steps });
  return [
    job("day", "/planner?view=day&clock=13:00&fixtures=planner-states", [{ wait: 600 }, { eval: scrollUp }, { wait: 500 }, { shot: "flow-rsvp-day.png" }]),
    job("week", "/planner?view=week&clock=13:00&fixtures=planner-states", [{ wait: 600 }, { shot: "flow-rsvp-week.png" }]),
    job("widget", "/?clock=13:00&fixtures=planner-states", [{ wait: 600 }, { shot: "flow-rsvp-widget.png" }]),
    job("card-future", "/planner?view=day&clock=13:00&fixtures=planner-states", [{ eval: open("Later, going unanswered") }, { wait: 900 }, { eval: read }, { shot: "flow-rsvp-card-future.png" }]),
    job("card-past", "/planner?view=day&clock=13:00&fixtures=planner-states", [{ eval: open("Past, attended unanswered, going yes") }, { wait: 900 }, { eval: read }, { shot: "flow-rsvp-card-past.png" }]),
  ];
}

/**
 * The plan card's Link row (`--flow join`): a Zoom call from Yaad's join_url (hovered to show its address, then right-clicked for
 * its menu), a Teams call on a plan that also has a room (both rows), and a Zoom call whose passcode is only written in the body.
 */
function joinJobs() {
  const open = (title) => `[...document.querySelectorAll("[data-plan], button")].find((el) => el.textContent.trim().startsWith(${JSON.stringify(title)}))?.click(); 0`;
  const read = `[...document.querySelectorAll("dl > div")].map((row) => row.textContent.trim().replace(/\\s+/g, " ")).join(" | ")`;
  const hover = `(() => { const a = document.querySelector("dl a[href]"); a?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" })); return a?.getAttribute("href") ?? "no link"; })()`;
  const menu = `(() => { const a = document.querySelector("dl a[href]"); const r = a.getBoundingClientRect(); a.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + 20, clientY: r.top + 8 })); return "menu"; })()`;
  const job = (tag, route, title, extra = []) => ({ name: `flow-join-${tag}`, url: `${ORIGIN}${route}`, width: 1440, height: 900, settleMs: 3000, steps: [{ eval: open(title) }, { wait: 900 }, { shot: `flow-join-${tag}.png` }, { eval: read }, { eval: hover }, { wait: 900 }, { shot: `flow-join-${tag}-hover.png` }, ...extra] });
  return [
    job("zoom", "/planner?view=day&clock=14:00&fixtures=normal", "Advisor meeting", [{ eval: menu }, { wait: 500 }, { shot: "flow-join-zoom-menu.png" }]),
    job("teams-and-room", "/planner?view=day&clock=09:00&fixtures=planner-edges", "Design review"),
    job("passcode", "/planner?view=day&clock=14:00&fixtures=planner-edges", "Recruiter screen"),
  ];
}

/**
 * The Home System tile's device list (`--flow system-nodes`): the plain answer Nas gives today, one that also says system,
 * version and route, many devices (the "+N more" row), one, none, loading, offline, a failed read, and a narrow window; a row
 * is hovered in the first two and the rows' words are read back.
 */
function systemNodesJobs() {
  const read = `[...document.querySelectorAll("[aria-label=System] [data-tip*=' · ']")].map((row) => row.textContent + " => " + row.getAttribute("data-tip")).join(" | ") + " || " + (document.querySelector("[aria-label=System]")?.textContent.match(/\\+\\d+ more/)?.[0] ?? "no overflow")`;
  const hover = (index) => `(() => { const row = document.querySelectorAll("[aria-label=System] [data-tip*=' · ']")[${index}]; row?.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, pointerType: "mouse" })); return row?.getAttribute("data-tip") ?? "no row"; })()`;
  const job = (tag, scenario, width, height, hovered) => ({ name: `flow-system-nodes-${tag}`, url: `${ORIGIN}/?fixtures=${scenario}`, width, height, settleMs: 3000, steps: [{ eval: read }, ...(hovered === undefined ? [] : [{ eval: hover(hovered) }, { wait: 800 }]), { shot: `flow-system-nodes-${tag}.png` }] });
  return [
    job("plain", "normal", 1440, 900, 2),
    job("rich", "nodes-rich", 1440, 900, 0),
    job("many", "nodes-many", 1440, 900),
    job("one", "nodes-one", 1440, 900),
    job("none", "nodes-none", 1440, 900),
    job("loading", "loading", 1440, 900),
    job("offline", "offline", 1440, 900),
    job("error", "nodes-error", 1440, 900),
    job("narrow", "nodes-many", 900, 700),
  ];
}

/**
 * Yaad's kind menu beside the search (`--flow yaad-kind`): closed, open, narrowed to People, nothing matching (Tasks plus a
 * search nobody matches) and a narrow window; the button's words and the URL are read back.
 */
function yaadKindJobs() {
  const read = `document.querySelector(".menu-select")?.getAttribute("aria-label") + " | " + location.search`;
  const job = (tag, route, steps, width = 1440, height = 900) => ({ name: `flow-yaad-kind-${tag}`, url: `${ORIGIN}${route}`, width, height, settleMs: 3500, steps: [...steps, { shot: `flow-yaad-kind-${tag}.png` }, { eval: read }] });
  return [
    job("closed", "/yaad?fixtures=normal", []),
    job("open", "/yaad?fixtures=normal", [{ eval: 'document.querySelector(".menu-select").click(); 0' }, { wait: 500 }]),
    job("people", "/yaad?fixtures=normal", [{ eval: 'document.querySelector(".menu-select").click(); 0' }, { wait: 400 }, { eval: clickText("[role=menuitem]", "People") }, { wait: 900 }]),
    job("none", "/yaad?fixtures=normal&kind=task", [{ eval: typeInto("input[aria-label='Search memory']", "zzqx") }, { wait: 700 }]),
    job("narrow", "/yaad?fixtures=normal&kind=place", [], 1000, 700),
  ];
}

/**
 * The Planner widget's motion, read from frames: the progress line's scale and the live ring's opacity a second and four
 * seconds after load (both must change), the loading skeleton once the tiles have risen, and a run across the end of a plan
 * (11:39 for a minute) whose frames show the list advancing.
 */
function plannerWidgetJobs() {
  const job = (name, route, steps, settleMs = 2500) => ({ name: `flow-planner-widget-${name}`, url: `${ORIGIN}${route}`, width: 1440, height: 900, settleMs, steps });
  /** Records the top of the widget row titled `title` each time it moves, so the report shows whether it glided or jumped. */
  const sampleRow = (title) =>
    `(() => { window.__rowSamples = []; let last = null; const tick = () => { const row = [...document.querySelectorAll("[data-plan]")].find((el) => el.textContent.includes(${JSON.stringify(title)})); const top = row ? Math.round(row.getBoundingClientRect().top * 10) / 10 : null; if (top !== last) { window.__rowSamples.push([performance.now() | 0, top]); last = top; } requestAnimationFrame(tick); }; tick(); })(); 0`;
  const read = `(() => { const fill = document.querySelector(".planner-progress__fill"); const dot = document.querySelector(".planner-live--on"); return JSON.stringify({ at: performance.now() | 0, scale: fill && getComputedStyle(fill).transform, ring: dot && getComputedStyle(dot, "::after").opacity }); })()`;
  const frames = (tag, times) => times.flatMap((t, i) => [{ wait: i === 0 ? t : t - times[i - 1] }, { shot: `flow-planner-widget-${tag}~${t}ms.png` }, { eval: read }]);
  return [
    job("motion", "/?clock=11:00&fixtures=normal", frames("motion", [1000, 1700, 4000])),
    job("loading", "/?clock=11:00&fixtures=loading", frames("loading", [1500])),
    job("tasks-failed", "/?clock=11:00&fixtures=planner-tasks-error", frames("tasks-failed", [12000])),
    job("advance", "/?clock=11:39&fixtures=normal", [{ eval: sampleRow("Study block") }, ...frames("advance", [1000, 62000]), { eval: "JSON.stringify(window.__rowSamples)" }], 2500),
  ];
}

/** Scripted flows: each opens something, then captures its frames and runs the checks. */
function flowJobs(scenario) {
  const job = (name, route, steps, settleMs = 2500, height = 900, width = 1440) => ({ name: `flow-${name}~${scenario}`, url: `${ORIGIN}${route}${route.includes("fixtures=") ? "" : `${route.includes("?") ? "&" : "?"}fixtures=${scenario}`}`, width, height, settleMs, steps });
  const frames = (tag, times) => times.flatMap((t, i) => [{ wait: i === 0 ? t : t - times[i - 1] }, { shot: `flow-${tag}~${scenario}~${t}ms.png` }]);
  return [
    job("agent-sheet", "/hath", [
      { eval: sidebarRow("finance-specialist") },
      { wait: 900 },
      { shot: `flow-agent-thread~${scenario}.png` },
      { eval: "window.__mountSince = performance.now(); 0" },
      { click: '[aria-label$=" details"]' },
      ...frames("agent-sheet-open", [80, 300, 900]),
      { checks: "sheet-open" },
      { eval: '[...document.querySelectorAll("[aria-expanded=\'false\']")].slice(0, 2).forEach((b) => b.click()); 0' },
      ...frames("agent-sheet-expand", [100, 400, 1000]),
      { checks: "sheet-expanded" },
      { eval: "window.__mountSince = performance.now(); 0" },
      { click: '[aria-label^="Open browser task"]' },
      ...frames("takeover-open", [80, 300, 900]),
      { checks: "takeover-open" },
    ]),
    job("toasts", "/system", [
      { eval: "window.__mountSince = performance.now(); 0" },
      { eval: emit(message(3001, "Both pending charges are expected: Spotify and the gym, nothing else due before Friday.")) },
      ...frames("toast-info", [80, 320, 900]),
      { eval: emit({ type: "router_failed", run_id: "00000000-0000-4000-9000-000000000008", message: "dwar returned 529: overloaded" }) },
      { eval: emit({ type: "router_failed", run_id: "00000000-0000-4000-9000-000000000008", message: "dwar returned 529: overloaded" }) },
      ...frames("toast-error-folded", [1300]),
      { checks: "toasts" },
    ]),
    job("system-logs", "/system", [
      { eval: "window.__mountSince = performance.now(); 0" },
      { eval: 'document.querySelector("[data-log-key] > button")?.click(); 0' },
      ...frames("system-log-pinned", [100, 450]),
      { checks: "log-pinned" },
      { eval: 'document.querySelector("[aria-haspopup=menu]")?.click(); 0' },
      ...frames("system-log-services", [200]),
      { eval: '[...document.querySelectorAll("[role=menuitem]")].find((b) => b.textContent.includes("hath"))?.click(); 0' },
      ...frames("system-log-service-chosen", [900]),
      { checks: "log-service" },
    ]),
    job("system-errors", "/system", [
      { eval: expectText("Open in logs") },
      { eval: expectText("request_id", true) },
      { eval: 'document.querySelector("button[title^=\'Show this line\']")?.click(); 0' },
      ...frames("system-error-opened", [200, 900]),
      { eval: expectText("request_id") },
      { eval: expectText("1 lines") },
    ]),
    job("chaavi-folders", "/chaavi", [
      { eval: toggleTitled("Development") },
      { wait: 500 },
      { shot: `flow-chaavi-folders-resting~${scenario}.png` },
      { hover: "[data-drop]" },
      { wait: 400 },
      { shot: `flow-chaavi-folders-hover~${scenario}.png` },
      { eval: '(() => { const row = [...document.querySelectorAll("[data-drop]")].find((r) => r.textContent.includes("Development")); const b = row.getBoundingClientRect(); row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: b.x + 60, clientY: b.y + 20 })); })(); 0' },
      { wait: 500 },
      { shot: `flow-chaavi-folders-menu~${scenario}.png` },
    ]),
    job("chaavi-browse", "/chaavi", [
      { eval: clickText("button", "Checking account") },
      ...frames("chaavi-open-item", [120, 500]),
      { checks: "item-open" },
      { eval: '[...document.querySelectorAll("button[aria-label^=\'Reveal\']")].at(-2)?.click(); 0' },
      ...frames("chaavi-reveal-refused", [400, 900]),
      { eval: clickText("button", "Favorites") },
      ...frames("chaavi-favorites", [300]),
      { eval: typeInto("input[aria-label='Search items']", "apple") },
      ...frames("chaavi-search", [300]),
      { eval: typeInto("input[aria-label='Search items']", "zzz") },
      ...frames("chaavi-search-none", [300]),
      { checks: "search-none" },
    ]),
    job("chaavi-sheet", "/chaavi", [
      { eval: "window.__mountSince = performance.now(); 0" },
      { eval: clickText("button", "New item") },
      ...frames("chaavi-sheet-open", [80, 320, 700]),
      { checks: "sheet-open" },
      { eval: clickText("button", "Create") },
      ...frames("chaavi-sheet-refused", [400]),
      { eval: clickText(".segmented button", "Bank account") },
      ...frames("chaavi-sheet-bank", [300]),
      { eval: typeInto("input[aria-label='Name']", "Savings") },
      { eval: clickText("button", "Create") },
      ...frames("chaavi-sheet-create-failed", [900]),
      { eval: '[...document.querySelectorAll("button[aria-label=Close]")].at(-2)?.click(); 0' },
      ...frames("chaavi-sheet-close", [100, 250, 600]),
    ]),
    job("chaavi-delete", "/chaavi", [
      { eval: '[...document.querySelectorAll("button[aria-label=\'Delete item\']")].at(-2)?.click(); 0' },
      ...frames("chaavi-delete-open", [80, 320]),
      { checks: "delete-open" },
      { eval: clickText("button", "Cancel") },
      ...frames("chaavi-delete-cancel", [100, 250, 600]),
    ]),
    job("hath-reminders", "/hath?agent=career-manager", [
      ...frames("hath-reminders-open", [500]),
      { eval: expectText("Application sweep") },
      { eval: expectText("Weekdays 9:00 AM, 1:00 PM, 7:00 PM") },
      { eval: rightClick("[role=dialog] [data-context]", "Application sweep") },
      { wait: 300 },
      { eval: clickText("[role=menuitem]", "Stop repeating") },
      ...frames("hath-reminders-confirm", [400]),
      { eval: expectText("It will not run again.") },
      { eval: clickText("button", "Stop repeating") },
      ...frames("hath-reminders-cancelled", [700]),
      { eval: expectText("Application sweep", true) },
    ]),
    ...["health-specialist", "cse-300-specialist", "efficiency-specialist", "coding-manager", "networking-specialist"].map((agent) => job(`hath-state-${agent}`, `/hath?agent=${agent}`, [{ wait: 700 }, { shot: `flow-hath-state-${agent}~${scenario}.png` }])),
    job("hath-popover-open", "/hath", [
      { eval: `document.querySelector('circle[aria-label="Open finance-specialist"]').dispatchEvent(new MouseEvent("click", { bubbles: true })); 0` },
      ...frames("hath-popover-open", [50, 160, 320, 520, 800, 1400]),
    ]),
    job("hath-about", "/hath?agent=career-manager", [
      { eval: `document.querySelector("[role=dialog] .scroll").scrollTop = 99999; 0` },
      ...frames("hath-about-shut", [700]),
      { eval: clickText("[role=dialog] button", "Charter") },
      { eval: `document.querySelector("[role=dialog] .scroll").scrollTop = 99999; 0` },
      ...frames("hath-about-open", [900]),
    ]),
    job("hath-long", "/hath?agent=application-wells-fargo-technology-summer-internship-software-engineering&fixtures=long", [{ wait: 800 }, { shot: "flow-hath-long~long.png" }]),
    job("hath-narrow", "/hath?agent=finance-specialist", [{ wait: 800 }, { shot: `flow-hath-narrow~${scenario}.png` }], 2500, 640, 760),
    job("folder-someday", "/planner?someday=1&clock=11:00", [
      { wait: 600 },
      { eval: toggleTitled("Gym training split") },
      ...frames("folder-someday-open", [120, 300, 900]),
      { eval: toggleTitled("Weekly weigh-in") },
      ...frames("folder-someday-two", [900]),
    ]),
    job("folder-chaavi", "/chaavi", [
      { wait: 500 },
      { eval: `document.querySelector("button[aria-label='Collapse Development']")?.click(); 0` },
      ...frames("folder-chaavi-shut", [120, 300, 800]),
      { eval: `document.querySelector("button[aria-label='Expand Development']")?.click(); 0` },
      ...frames("folder-chaavi-open", [80, 200, 500, 900]),
    ]),
    job("hath-reminder-open", "/hath?agent=finance-specialist", [
      { wait: 600 },
      { eval: `(() => { const b = [...document.querySelectorAll("[role=dialog] button[aria-expanded][aria-labelledby]")].find((x) => document.getElementById(x.getAttribute("aria-labelledby")).textContent === "Morning money check"); b?.click(); b?.scrollIntoView({ block: "center" }); })(); 0` },
      ...frames("hath-reminder-open", [500]),
    ]),
    job("hath-popover-list", "/hath?view=list", [
      { eval: `[...document.querySelectorAll(".agent-row")].find((b) => b.textContent.includes("finance-specialist")).click(); 0` },
      ...frames("hath-popover-list", [50, 160, 320, 520, 800, 1400]),
    ]),
    job("hath-search", "/hath", [
      { eval: typeInto("[data-page=hath] input[aria-label='Search agents']", "finance") },
      ...frames("hath-search-typed", [400]),
      { eval: pressKey("[data-page=hath] input[aria-label='Search agents']", "Enter") },
      ...frames("hath-search-picked", [700]),
      { eval: expectText("Open thread") },
    ]),
    job("yaad-sheet", "/yaad?focus=y0000000-0000-4000-8000-000000000198", [
      ...frames("yaad-sheet-open", [900]),
      { checks: "yaad-sheet" },
      { eval: expectText("Coming up") },
      { eval: expectText("Remembered") },
      { eval: expectText("Connections") },
      { eval: expectText("from schedule-specialist") },
      { eval: 'document.querySelector("[data-page=yaad] button[aria-label=Close]").click(); 0' },
      ...frames("yaad-sheet-closed", [700]),
      { eval: expectText("Coming up", true) },
    ]),
    job("planner-tick", `/planner?view=day&clock=11:00&fixtures=${scenario}`, [
      { eval: "window.__mountSince = performance.now(); 0" },
      { eval: 'document.querySelector("[role=checkbox][aria-label$=\\"Reply to the Northwind recruiter\\"]").click(); 0' },
      ...frames("planner-tick", [120, 400, 1100]),
      { eval: expectText("Checked off") },
      { eval: clickText("button", "Undo") },
      ...frames("planner-tick-undone", [600]),
    ]),
    job("planner-someday", `/planner?view=day&clock=11:00&someday=1&fixtures=${scenario}`, [
      ...frames("planner-someday-open", [900]),
      { eval: expectText("Gym training split") },
      { eval: clickText("button[aria-expanded=false]", "Gym training split") },
      ...frames("planner-someday-group", [500]),
    ], 2500, 900),
    ...["many", "empty", "loading", "errors", "long"].map((state) => job(`planner-someday-state-${state}`, `/planner?view=day&clock=11:00&someday=1&fixtures=${state}`, [...frames(`planner-someday-${state}`, [state === "many" ? 4500 : 1200])], 2500, 900)),
    job("planner-someday-narrow-long", "/planner?view=day&clock=11:00&someday=1&fixtures=long", [...frames("planner-someday-narrow-long", [900])], 2500, 700, 700),
    job("planner-someday-narrow", `/planner?view=day&clock=11:00&someday=1&fixtures=${scenario}`, [...frames("planner-someday-narrow", [900])], 2500, 640, 640),
    job("planner-someday-drag", `/planner?view=day&clock=11:00&someday=1&fixtures=${scenario}`, [
      { wait: 700 },
      { eval: dragCard("Plan a weekend trip to Detroit", 2, false) },
      ...frames("planner-someday-drag", [500]),
      { eval: dragRelease(2) },
      ...frames("planner-someday-dropped", [600]),
      { eval: dragCard("Organize the garage", 1, true) },
      ...frames("planner-someday-nobody", [500]),
      { eval: dragRelease(1) },
    ]),
    job("planner-someday-tick", `/planner?view=day&clock=11:00&someday=1&fixtures=${scenario}`, [
      { wait: 700 },
      { eval: `document.querySelector("[role=checkbox][aria-label='Mark done: Organize the garage']").click(); 0` },
      ...frames("planner-someday-tick", [150, 450, 1300]),
      { eval: expectText("Checked off") },
    ]),
    job("planner-someday-keys", `/planner?view=day&clock=11:00&someday=1&fixtures=${scenario}`, [
      { wait: 700 },
      { eval: `[...document.querySelectorAll("[data-card]")].find((c) => c.getAttribute("aria-label") === "Plan a weekend trip to Detroit").focus(); 0` },
      { eval: pressActive("s") },
      ...frames("planner-someday-armed", [400]),
      { eval: expectText("press 1 to 7") },
      { eval: pressActive("3") },
      ...frames("planner-someday-armed-done", [400]),
      { eval: expectText("Sent to") },
      ...frames("planner-someday-asked", [500]),
      { eval: expectText("to schedule") },
    ]),
    job("planner-plan", `/planner?view=day&clock=11:00&fixtures=${scenario}`, [
      { eval: clickText("button[aria-haspopup=dialog]", "Study block") },
      ...frames("planner-plan-card", [700]),
      { eval: expectText("Date") },
    ]),
    job("planner-task", `/planner?view=day&clock=11:00&fixtures=${scenario}`, [
      { eval: 'document.querySelector("section[aria-label=\'Past due\'] button[aria-haspopup=dialog]").click(); 0' },
      ...frames("planner-task-card", [700]),
      { eval: expectText("Past due by") },
      { eval: expectText("Last confirmed") },
    ]),
    job("planner-where", `/planner?view=day&clock=11:00&fixtures=${scenario}`, [
      { eval: clickText("button[aria-haspopup=dialog]", "Coffee with Maya") },
      { wait: 500 },
      { eval: 'document.querySelector("button[aria-label=\\"Copy address\\"]").dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); 0' },
      ...frames("planner-where-hover", [400]),
      { eval: 'document.querySelector("button[aria-label=\\"Copy address\\"]").click(); 0' },
      ...frames("planner-where-copied", [300]),
    ]),
    job("planner-join", `/planner?view=day&clock=11:00&fixtures=${scenario}`, [
      { eval: clickText("button[aria-haspopup=dialog]", "Advisor meeting") },
      { wait: 500 },
      { eval: 'document.querySelector("button[aria-label^=\\"Join\\"]").dispatchEvent(new MouseEvent("mouseover", { bubbles: true })); 0' },
      ...frames("planner-join-hover", [400]),
      { eval: 'document.querySelector("button[aria-label=\\"Copy link\\"]").click(); 0' },
      ...frames("planner-join-copied", [300]),
    ]),
    job("planner-widget-menu", `/?clock=11:00&fixtures=${scenario}`, [
      { eval: 'const row = document.querySelector("[data-plan]"); const box = row.getBoundingClientRect(); row.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: box.left + 80, clientY: box.top + 20 })); 0' },
      ...frames("planner-widget-menu", [500]),
      { eval: expectText("Show in Yaad") },
    ]),
    job("planner-day-more", `/planner?view=month&fixtures=${scenario}`, [
      { eval: clickText("button", "more") },
      ...frames("planner-day-card", [700]),
      { eval: expectText("Open day") },
    ]),
    ...(scenario === "normal"
      ? [
          job("onboarding-power-states", `/?gallery=onboarding.frame&fixtures=connecting&link=disconnected&os=macos`, [
            { wait: 2400 },
            { shot: "flow-onboarding-power-rest.png" },
            { eval: `(() => { document.querySelector(".power-glass").setAttribute("data-hover", ""); return "hover"; })()` },
            { wait: 400 },
            { shot: "flow-onboarding-power-hover.png" },
            { eval: `(() => { document.querySelector(".power-glass").setAttribute("data-press", ""); return "press"; })()` },
            { wait: 200 },
            { shot: "flow-onboarding-power-press.png" },
          ]),
          job("onboarding-power-rail", `/?gallery=onboarding.frame&fixtures=connecting&link=connected&os=macos`, [
            { wait: 1500 },
            { shot: "flow-onboarding-power-rail-rest.png" },
            { eval: `(() => { document.querySelector(".power-glass").setAttribute("data-hover", ""); return "hover"; })()` },
            { wait: 400 },
            { shot: "flow-onboarding-power-rail-hover.png" },
          ]),
          ...["macos", "windows"].map((os) =>
            job(`onboarding-markfont-${os}`, `/?gallery=onboarding.frame&fixtures=connecting&link=disconnected&os=${os}`, [
              { wait: 2400 },
              { shot: `flow-onboarding-markfont-${os}-bundled.png` },
              {
                // Probe first, with the real stack: the family in use and whether the bundled face loads.
                eval: `(() => { const slot = document.querySelector("[aria-hidden].invisible.font-gujarati"); window.__mf = { family: getComputedStyle(slot).fontFamily, bundled: slot.getBoundingClientRect().width, load: "pending" }; document.fonts.load('500 20px "Noto Sans Gujarati"', "દાદી").then((r) => { window.__mf.load = r.length + " face(s) " + r.map((f) => f.status).join(","); }, (e) => { window.__mf.load = "error " + e; }); return "probing"; })()`,
              },
              { wait: 800 },
              { eval: `(() => { window.__mf.faces = [...document.fonts].map((f) => f.family.replace(/"/g, "") + f.weight + ":" + f.status).join(","); const style = document.createElement("style"); style.textContent = ".font-gujarati, .titlebar-mark, .dglyph { font-family: sans-serif !important; }"; document.head.append(style); return "forced the system fallback"; })()` },
              { wait: 400 },
              { eval: `(() => { const slot = document.querySelector("[aria-hidden].invisible.font-gujarati"); const w = slot.getBoundingClientRect().width; const ok = window.__mf.load.includes("loaded") && !window.__mf.faces.includes("error"); return (ok ? "PASS loaded: " : "FAIL not loaded: ") + "family " + window.__mf.family + "; load " + window.__mf.load + "; faces " + window.__mf.faces + "; width bundled " + window.__mf.bundled.toFixed(1) + " vs system fallback " + w.toFixed(1); })()` },
              { wait: 500 },
              { shot: `flow-onboarding-markfont-${os}-forced-fallback.png` },
            ], 1000),
          ),
          ...["macos", "windows"].flatMap((os) =>
            ["checking", "connecting", "disconnected", "failed", "off", "connected"].map((link) =>
              job(`onboarding-${link}-${os}`, `/?gallery=onboarding.frame&fixtures=connecting&link=${link}&os=${os}`, [
                { wait: 2400 },
                { shot: `flow-onboarding-${link}-${os}.png` },
                {
                  eval: `(() => {
                    const has = (label) => document.querySelector("[aria-label='" + label + "']");
                    const forget = document.body.innerText.includes("Forget this device");
                    const power = has("Power off dadi");
                    const glyph = power?.querySelector("svg path")?.getAttribute("d") === "M12 3v9M6.4 7.2a8 8 0 1011.2 0" && Number(power.querySelector("svg").getAttribute("width")) >= 13;
                    const side = power ? (power.getBoundingClientRect().left > window.innerWidth / 2 ? "right" : "left") : "none";
                    const pb = has("Connect to dadi")?.getBoundingClientRect(); const fb = [...document.querySelectorAll("button")].find((b) => b.textContent.includes("Forget this device"))?.getBoundingClientRect();
                    const mk = document.querySelector("[aria-hidden].invisible.font-gujarati")?.getBoundingClientRect();
                    const groupMid = pb && mk ? (Math.min(mk.top, pb.top) + pb.bottom) / 2 : 0;
                    const layout = pb && fb ? (Math.abs(pb.left + pb.width / 2 - window.innerWidth / 2) < 4 && pb.width >= 100 && fb.top > window.innerHeight * 0.8 && Math.abs(groupMid - window.innerHeight / 2) < 6 ? "layout-ok mid" + Math.round(groupMid - window.innerHeight / 2) : "layout-bad " + Math.round(pb.left + pb.width / 2) + "," + Math.round(pb.width) + "," + Math.round(fb.top) + " mid" + Math.round(groupMid - window.innerHeight / 2)) : "";
                    const seen = { connect: !!has("Connect to dadi"), reconnect: !!has("Reconnect to dadi"), forget, power: side };
                    const want = ${JSON.stringify(link)} === "connected" ? { connect: false, reconnect: false, forget: false, power: ${JSON.stringify(os)} === "macos" ? "right" : "left" }
                      : ["connecting", "checking"].includes(${JSON.stringify(link)}) ? { connect: false, reconnect: true, forget: false, power: "none" }
                      : { connect: true, reconnect: true, forget: true, power: "none" };
                    return (JSON.stringify(seen) === JSON.stringify(want) && layout !== "layout-bad" && !layout.startsWith("layout-bad") && !(power && !glyph) ? "PASS " : "FAIL ") + JSON.stringify(seen) + " " + layout + (power ? (glyph ? " glyph-ok" : " glyph-bad") : "");
                  })()`,
                },
              ], 1000),
            ),
          ),
        ]
      : []),
    ...(scenario === "normal"
      ? [
          job("ghar-menus-home", "/?fixtures=normal", [
            { wait: 600 },
            { eval: rightClick(".ghar-group [data-context]") },
            ...frames("ghar-home-light-menu", [500]),
            { eval: expectText("Open in Ghar") },
            { eval: escape },
            { wait: 400 },
            { eval: rightClick(".ghar-group") },
            ...frames("ghar-home-tag-menu", [500]),
            { eval: escape },
          ]),
        ]
      : []),
    job("chat-thread", "/", [
      { eval: sidebarRow("finance-specialist") },
      ...frames("chat-open", [120, 600]),
      { checks: "thread" },
    ]),
  ];
}

/** A click at a viewport point on the first button whose text holds `text`, as a pointer press does, so a popover opens beside that point. */
const clickAt = (text, x, y) =>
  `(() => { const b = [...document.querySelectorAll("button")].find((el) => el.textContent.includes(${JSON.stringify(text)})); b.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, clientX: ${x}, clientY: ${y}, detail: 1 })); })(); 0`;
/** A right-click on the centre of the first element matching `selector` (and holding `text`), as a pointer does. */
const rightClick = (selector, text = "") => `(() => { const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.textContent.includes(${JSON.stringify(text)})); if (!el) return console.error("no ${selector.replace(/"/g, "")}"); const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 })); })(); 0`;
const escape = `document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); 0`;

/** The refinement captures: one job each, at the sizes the checks call for. */
function polishJobs() {
  const job = (name, route, steps, width = 1440, height = 900, settleMs = 3000) => ({ name: `polish-${name}`, url: `${ORIGIN}${route}${route.includes("?") ? "&" : "?"}fixtures=${route.includes("fixtures=") ? "" : "normal"}`.replace(/fixtures=$/, ""), width, height, settleMs, steps });
  const edges = (tag, width, height) =>
    Object.entries({ tl: [10, 10], tr: [width - 10, 10], bl: [10, height - 10], br: [width - 10, height - 10], l: [10, height / 2], r: [width - 10, height / 2], c: [width / 2, height / 2] }).flatMap(([edge, [x, y]]) => [
      { eval: clickAt("Study block", Math.round(x), Math.round(y)) },
      { wait: 700 },
      { shot: `polish-popover-${tag}-${edge}.png` },
      { eval: `(() => { const d = document.querySelector("[role=dialog]"); if (!d) return console.error("no popover at ${edge}"); const r = d.getBoundingClientRect(); const body = d.querySelector("[data-selectable]"); if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight || d.scrollWidth > d.clientWidth + 1) console.error("popover ${tag} ${edge} out of window: " + [r.left, r.top, r.right, r.bottom, innerWidth, innerHeight].map(Math.round).join(",")); })(); 0` },
      { eval: escape },
      { wait: 500 },
    ]);
  return [
    job("home", "/?fixtures=normal", [
      { shot: "polish-home.png" },
      { eval: `document.querySelector('circle[aria-label="Open career-manager"]')?.focus(); 0` },
      { wait: 700 },
      { shot: "polish-hath-hover.png" },
    ]),
    job("thread", "/?fixtures=normal", [
      { eval: sidebarRow("finance-specialist") },
      { wait: 900 },
      { eval: emit({ type: "work_changed", agent_id: "finance-specialist" }) },
      { wait: 900 },
      { shot: "polish-thread-pill.png" },
    ]),
    ...[["working", "finance-specialist"], ["waiting", "networking-specialist"], ["idle", "health-specialist"]].flatMap(([state, agent]) =>
      [[1440, 900, ""], [640, 760, "-narrow"]].map(([width, height, tag]) =>
        job(`pill-${state}${tag}`, "/?fixtures=normal", [{ eval: sidebarRow(agent) }, { wait: 1200 }, { shot: `polish-pill-${state}${tag}.png` }], width, height),
      ),
    ),
    job("thread-edges", "/?fixtures=chat-rich", [
      { eval: sidebarRow("schedule-specialist") },
      { wait: 1200 },
      { eval: `(() => { const el = document.querySelector("aside .scroll.overflow-y-auto.overscroll-contain"); el.scrollTop = 1100; })(); 0` },
      { wait: 400 },
      { shot: "polish-thread-edges.png" },
    ]),
    ...[[1440, 900, ""], [640, 760, "-narrow"]].map(([width, height, tag]) =>
      job(`thread-reply${tag}`, "/?fixtures=chat-rich", [
        { eval: sidebarRow("schedule-specialist") },
        { wait: 1200 },
        { shot: `polish-thread-replies${tag}.png` },
        { eval: `[...document.querySelectorAll("[data-message-key] button[aria-label='Show the quoted message']")].at(-2)?.click(); 0` },
        { wait: 500 },
        { shot: `polish-thread-jump${tag}.png` },
        { wait: 1200 },
        { eval: `[...document.querySelectorAll("[data-message-key]")].find((r) => r.textContent.includes("Both pending charges are expected"))?.scrollIntoView({ block: "center" }); 0` },
        { wait: 400 },
        { eval: rightClick("[data-message-key]", "Both pending charges are expected") },
        { wait: 500 },
        { shot: `polish-thread-reply-menu${tag}.png` },
        { eval: clickText("[role=menuitem]", "Reply") },
        { wait: 700 },
        { shot: `polish-thread-compose-quote${tag}.png` },
        { eval: `(() => { const pane = document.querySelector("aside .scroll.overflow-y-auto.overscroll-contain"); pane.scrollTop = pane.scrollHeight; })(); 0` },
        { wait: 500 },
        { eval: rightClick("[data-message-key]", "Great, thank you") },
        { wait: 400 },
        { eval: clickText("[role=menuitem]", "Reply") },
        { wait: 700 },
        { shot: `polish-thread-compose-user-quote${tag}.png` },
      ], width, height),
    ),
    job("day-1440", "/planner?view=day&fixtures=many", [{ shot: "polish-day-1440.png" }, { hover: "[role=radio][aria-checked=false]" }, { wait: 300 }, { shot: "polish-segmented-hover.png" }]),
    job("day-960", "/planner?view=day&fixtures=many", [{ shot: "polish-day-960.png" }], 960, 640),
    job("day-narrow", "/planner?view=day&fixtures=many", [{ shot: "polish-day-narrow.png" }], 700, 900),
    job("month", "/planner?view=month&fixtures=normal", [{ shot: "polish-month.png" }]),
    job("popover-1440", "/planner?view=day&fixtures=long", edges("1440", 1440, 900)),
    job("popover-960", "/planner?view=day&fixtures=long", edges("960", 960, 640), 960, 640),
    job("system", "/system?fixtures=normal", [{ shot: "polish-system.png" }]),
  ];
}

function plan(opts, outDir) {
  if (opts.polish) {
    return { outDir: join(outDir, "shots"), hookScript: join(here, "hook.js"), checksScript: join(here, "checks.js"), jobs: polishJobs().filter((j) => typeof opts.job !== "string" || j.name.startsWith(`polish-${opts.job}`)) };
  }
  const pages = opts["flows-only"] || typeof opts.flow === "string" ? [] : list(opts.pages, Object.keys(PAGES));
  for (const page of pages) if (!(page in PAGES)) throw new Error(`unknown page "${page}"; use one of ${Object.keys(PAGES).join(", ")}`);
  const scenarios = list(opts.scenarios, SCENARIOS);
  const sizes = list(opts.widths, ["1440"]);
  const jobs = [];
  for (const page of pages) {
    for (const scenario of scenarios) {
      for (const size of sizes) {
        const [width, height] = SIZES[size] ?? size.split("x").map(Number);
        const tag = `${page}~${scenario}~${size}`;
        const steps = [{ shot: `${tag}.png` }, { checks: "settled" }];
        if (opts.interact) steps.push(...interactionSteps(tag));
        jobs.push({ name: tag, url: `${ORIGIN}${PAGES[page]}${PAGES[page].includes("?") ? "&" : "?"}fixtures=${scenario}`, width, height, settleMs: SETTLE_MS[scenario] ?? 4000, steps });
      }
    }
  }
  if (opts.flows || opts["flows-only"] || typeof opts.flow === "string") { for (const scenario of ["normal", "asking", "long"]) jobs.push(...flowJobs(scenario)); jobs.push(...presenceJobs(), ...pillJobs(), ...pillStackJobs(), ...plannerWidgetJobs(), ...nowJobs(), ...threadSearchJobs(), ...threadRhythmJobs(), ...tooltipJobs(), ...disclosureJobs(), ...helperStopJobs(), ...agentMenuJobs(), ...remindersJobs(), ...messageMenuJobs(), ...linksJobs(), ...fileDividerJobs(), ...yaadFilterJobs(), ...newestJobs(), ...bottomFadeJobs(), ...pillStatesJobs(), ...emptyThreadJobs(), ...threadWorkJobs(), ...threadHistoryJobs(), ...hathSortJobs(), ...gharJobs(), ...plusJobs(), ...webJobs(), ...fileTabJobs(), ...terminalTabJobs(), ...webLookJobs(), ...tabsJobs(), ...fullscreenJobs(), ...fillJobs(), ...viewerJobs(), ...joinJobs(), ...rsvpJobs(), ...wakeJobs(), ...systemNodesJobs(), ...yaadKindJobs(), ...commandJobs(), ...linkMenuJobs(), ...completionJobs(), ...dragJobs(), ...inPlaceJobs(), ...composedJobs()); }
  if (typeof opts.flow === "string") {
    return { outDir: join(outDir, "shots"), hookScript: join(here, "hook.js"), checksScript: join(here, "checks.js"), jobs: jobs.filter((job) => job.name.startsWith(`flow-${opts.flow}`)) };
  }
  return {
    outDir: join(outDir, "shots"),
    hookScript: join(here, "hook.js"),
    checksScript: join(here, "checks.js"),
    jobs,
  };
}

function report(results) {
  const lines = ["# Visual loop report", "", "| capture | errors | " + "findings |", "|---|---|---|"];
  const byType = new Map();
  for (const r of results) {
    const counts = {};
    for (const c of r.checks) for (const [k, v] of Object.entries(c.counts)) counts[k] = Math.max(counts[k] ?? 0, v);
    lines.push(`| ${r.name} | ${r.errors.length} | ${Object.entries(counts).map(([k, v]) => `${k}:${v}`).join(", ") || "none"} |`);
    for (const c of r.checks) {
      for (const [type, items] of Object.entries(c.found)) {
        for (const item of items) {
          const key = `${type}|${item.el}|${item.text}`;
          const entry = byType.get(key) ?? { type, item, captures: new Set() };
          entry.captures.add(r.name);
          byType.set(key, entry);
        }
      }
    }
  }
  lines.push("", "## Findings by type", "");
  const grouped = new Map();
  for (const entry of byType.values()) grouped.set(entry.type, [...(grouped.get(entry.type) ?? []), entry]);
  for (const [type, entries] of [...grouped].sort((a, b) => b[1].length - a[1].length)) {
    lines.push(`### ${type} (${entries.length})`, "");
    for (const e of entries.slice(0, 25)) lines.push(`- \`${e.item.el}\` "${e.item.text}" ${e.item.detail} — ${[...e.captures].slice(0, 3).join(", ")}${e.captures.size > 3 ? ` +${e.captures.size - 3}` : ""}`);
    lines.push("");
  }
  const errors = new Map();
  for (const r of results) for (const e of r.errors.filter((message) => !/vite/i.test(message))) errors.set(e, [...(errors.get(e) ?? []), r.name]);
  lines.push("## Console errors and warnings", "");
  for (const [message, captures] of errors) lines.push(`- ${message.slice(0, 220)} — ${captures.length} captures (${captures.at(-2)})`);
  return lines.join("\n");
}

const opts = args();
const outDir = resolve(opts.out);
mkdirSync(outDir, { recursive: true });
const server = await ensureServer({ prod: opts.prod === true });
try {
  const bin = ensureTool("snap.swift", "snap");
  const planFile = join(outDir, "plan.json");
  const resultsFile = join(outDir, "results.json");
  writeFileSync(planFile, JSON.stringify(plan(opts, outDir), null, 1));
  const run = spawnSync(bin, [planFile, resultsFile], { stdio: "inherit" });
  if (run.status !== 0) throw new Error(`snapshot tool exited ${run.status}`);
  writeFileSync(join(outDir, "report.md"), report(JSON.parse(readFileSync(resultsFile, "utf8"))));
  console.log(`wrote ${join(outDir, "report.md")}`);
  const failed = JSON.parse(readFileSync(resultsFile, "utf8")).filter((r) => r.checks.some((c) => (c.counts["viewer-error"] ?? 0) > 0));
  if (failed.length > 0) {
    process.exitCode = 1;
    console.error(`viewer error text on: ${failed.map((r) => r.name).join(", ")}`);
  }
} finally {
  if (server) process.kill(-server.pid);
}
