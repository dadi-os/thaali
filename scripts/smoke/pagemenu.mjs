// Page-menu probe: a right click in a page must reach the app as a `page_menu` event describing what was clicked (a link, a picture, selected text, a field,
// the page), at the pointer, in a frame and under zoom, with Chrome's own menu never shown; a page that takes `contextmenu` itself must not be asked about;
// and the answers (an engine command, a spelling replacement, a download, a cancel) must do what they say. The app's menu is then opened at a point through
// the overlay as the viewer opens it, to check where it lands, that the arrow keys and Escape work in it, and how it looks light and dark.
//
// THAALI_SMOKE_CLIPBOARD=1 says the caller keeps and restores the system clipboard itself, so the copy, paste and copy-image checks run whatever it holds.
// Driven against a static page served from here. Screenshots go to THAALI_SMOKE_SHOTS when it names a folder.
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { nativeOpLines } from "./pageopen.mjs";
import { appWindows } from "./windowopen.mjs";

// A 2x2 red PNG.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAABAAAAAQCAYAAAAf8/9hAAAAGUlEQVR4nGPQqAj4TwlmGDVg1IBRA4aLAQCIZO8Q01MegQAAAABJRU5ErkJggg==", "base64");

const PAGE = `<!doctype html><title>menu page</title>
<style>body{margin:0;font:16px sans-serif}div,a,img,input,p,iframe{position:absolute;left:20px;width:260px;height:30px;margin:0;border:0}
#plain{top:10px}#link{top:50px}#img{top:90px;width:60px}#words{top:130px}#field{top:170px;border:1px solid #888}#own{top:210px;background:#ddd}#frame{top:250px;height:60px}#linkimg{top:320px}#rich{top:360px;border:1px solid #888}</style>
<div id=plain>nothing here</div>
<a id=link href="/landing?c=link">a link</a>
<img id=img src="/p.png">
<p id=words>some words to select</p>
<input id=field value="helo wrld" spellcheck=true>
<div id=own oncontextmenu="event.preventDefault(); window.ownMenus = (window.ownMenus || 0) + 1">the page's own menu</div>
<iframe id=frame src="/frame"></iframe>
<a id=linkimg href="/landing?c=linkimg"><img src="/p.png" style="position:static;width:60px;height:30px"></a>
<div id=rich contenteditable=true>rich text</div>
<script>window.menus = 0; addEventListener('contextmenu', () => { window.menus += 1 })</script>`;

const FRAME = `<!doctype html><style>body{margin:0}</style><a id=inner href="/landing?c=inner" style="position:absolute;left:10px;top:10px;width:200px;height:30px">a link in a frame</a>`;

async function until(seconds, probe) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    try {
      const value = await probe();
      if (value) return value;
    } catch {
      /* not yet */
    }
    await new Promise((r) => setTimeout(r, 100));
  }
  return null;
}

async function cdp(target) {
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
      waiting.set(i, (d) => (d.error ? reject(new Error(JSON.stringify(d.error))) : resolve(d.result)));
      ws.send(JSON.stringify({ id: i, method, params }));
      setTimeout(() => reject(new Error(`no answer to ${method}`)), 20000);
    });
  return { send, eval: async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true, userGesture: true })).result?.value };
}

/** The system's menu windows the process has on screen (a context menu is one): macOS only, elsewhere none are counted. */
const menuWindows = (pid) => (appWindows(pid) ?? []).filter((w) => w.onscreen && w.layer >= 100 && w.w > 40 && w.h > 20);

export async function pageMenuProbe({ call, targets, evaluate, siteOrigins, home, sleep, pid }) {
  const shots = process.env.THAALI_SMOKE_SHOTS;
  const site = http.createServer((req, res) => {
    if (req.url.startsWith("/p.png")) {
      res.setHeader("content-type", "image/png");
      return res.end(PNG);
    }
    res.setHeader("content-type", "text/html");
    res.end(req.url.startsWith("/frame") ? FRAME : req.url.startsWith("/landing") ? "<!doctype html><title>landing</title>" : PAGE);
  });
  await new Promise((resolve) => site.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${site.address().port}`;
  siteOrigins.push(origin);
  const failures = [];
  const check = (ok, what) => {
    console.log(`${ok ? "ok" : "FAIL"}: ${what}`);
    if (!ok) failures.push(what);
  };
  const RECT = { x: 0, y: 0, width: 600, height: 420 };
  let seq = 40;
  try {
    await call("browser_open", { tab: "pm", workspace: "smoke", url: `${origin}/`, rect: RECT, seq: ++seq });
    const target = await until(30, async () => (await targets()).find((t) => t.url === `${origin}/` && t.type === "page"));
    if (!target) throw new Error("the page never opened");
    const page = await cdp(target);
    await until(30, async () => (await page.eval("document.readyState")) === "complete" && (await page.eval("typeof menus")) === "number");

    await evaluate(`(() => {
      window.__pm = [];
      const cb = window.__TAURI_INTERNALS__.transformCallback((e) => { if (e.payload && ['page_menu', 'page_scroll', 'download'].includes(e.payload.kind)) window.__pm.push(e.payload); });
      return window.__TAURI_INTERNALS__.invoke('plugin:event|listen', { event: 'browser-event', target: { kind: 'Any' }, handler: cb }).then(() => true);
    })()`);
    const events = (kind) => evaluate("JSON.stringify(window.__pm)").then((raw) => JSON.parse(raw).filter((e) => e.kind === kind));
    const answer = (id, body) => call("browser_page_menu_answer", { id, answer: body });
    /** How the app refuses an answer ("ran" when it does not). */
    const refusal = (args) => evaluate(`window.__TAURI_INTERNALS__.invoke("browser_page_menu_answer", ${JSON.stringify(args)}).then(() => "ran", (e) => "refused " + JSON.stringify(e))`);

    const centre = async (id) => JSON.parse(await page.eval(`(() => { const b = document.getElementById(${JSON.stringify(id)}).getBoundingClientRect(); return JSON.stringify([Math.round(b.x + b.width / 2), Math.round(b.y + b.height / 2)]) })()`));
    /** Right-clicks the page at `x`, `y` (CSS px) and answers the `page_menu` event it brought, or null when none came. */
    const rightClick = async (x, y, wait = 3) => {
      // The UI knows nothing of this tab and may take its view away; a hidden page takes no press.
      await call("browser_open", { tab: "pm", workspace: "smoke", url: `${origin}/`, rect: RECT, seq: ++seq });
      await until(10, async () => (await page.eval("document.visibilityState")) === "visible");
      const before = (await events("page_menu")).length;
      for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "right", clickCount: 1 });
      return (await until(wait, async () => (await events("page_menu"))[before])) ?? null;
    };
    const quiet = menuWindows(pid).length;
    const noStockMenu = (label) => check(menuWindows(pid).length === quiet, `${label}: no system menu window is on screen`);

    // What was clicked.
    let [x, y] = await centre("plain");
    let got = await rightClick(x, y);
    check(got !== null && got.tab === "pm", "the page: a right click reaches the app as a page_menu event for the tab");
    check(got?.link === "" && got?.media === "none" && got?.editable === false && got?.selection === "", "the page: nothing in particular is under the pointer");
    check(got?.x === x && got?.y === y, `the page: the event is at the pointer (${got?.x},${got?.y} for ${x},${y})`);
    check(got?.page_url === `${origin}/`, "the page: the page's address is told");
    await sleep(400);
    noStockMenu("the page");
    if (got) await answer(got.id, { op: "cancel" });

    [x, y] = await centre("link");
    got = await rightClick(x, y);
    check(got?.link === `${origin}/landing?c=link` && got?.media === "none", "a link: its address is told");
    noStockMenu("a link");
    // A click that is not answered holds the page's menu open, and Chrome takes no further right click in the page until it is closed.
    [x, y] = await centre("img");
    check((await rightClick(x, y, 1.5)) === null, "while a click is held, the page asks for no second menu");
    const older = got?.id;
    if (got) await answer(got.id, { op: "cancel" });

    got = await rightClick(x, y);
    check(got?.media === "image" && got?.source === `${origin}/p.png` && got?.has_image === true && got?.link === "", `a picture: its address is told, and that it can be copied (${JSON.stringify(got)})`);
    check(older !== undefined && (await refusal({ id: older, answer: { op: "command", command: "copy" } })).includes("not_found"), "a click that was answered is no longer held");
    const downloadsBefore = (await events("download")).length;
    if (got) await answer(got.id, { op: "save", url: got.source });
    const download = await until(10, async () => (await events("download")).slice(downloadsBefore).find((e) => e.state === "done" || e.state === "failed"));
    check(download?.state === "done" && download.path !== null && fs.existsSync(download.path) && download.path.startsWith(home), `a picture: Save puts it in the downloads folder (${download?.state} ${download?.path})`);

    [x, y] = await centre("linkimg");
    got = await rightClick(x - 100, y);
    check(got?.media === "image" && got?.link === `${origin}/landing?c=linkimg`, "a linked picture: both the link and the picture are told");
    if (got) await answer(got.id, { op: "cancel" });

    await page.eval("getSelection().selectAllChildren(document.getElementById('words'))");
    [x, y] = await centre("words");
    got = await rightClick(x - 60, y);
    check(got?.selection === "some words to select" && got?.editable === false, `selected text: it is told (${JSON.stringify(got?.selection)})`);
    if (got) await answer(got.id, { op: "cancel" });
    await page.eval("getSelection().removeAllRanges()");

    // A field: what it can do now, and the engine's commands on it.
    [x, y] = await centre("field");
    await page.eval("document.getElementById('field').focus(); document.getElementById('field').setSelectionRange(0, 0)");
    got = await rightClick(x, y);
    check(got?.editable === true, "a field: it is told as editable");
    // On a Mac the right click itself selects the word under the pointer, so cut and copy are offered at once.
    check(got !== null && (got.edit & 16) !== 0 && (got.edit & 64) !== 0, `a field: it can paste and select all (flags ${got?.edit})`);
    console.log(`a field: misspelled ${JSON.stringify(got?.misspelled)}, suggestions ${JSON.stringify(got?.suggestions)}`);
    if (got) await answer(got.id, { op: "command", command: "select_all" });
    check((await until(3, async () => (await page.eval("(() => { const f = document.getElementById('field'); return f.selectionEnd - f.selectionStart })()")) === 9)) === true, `a field: Select all selects its text (${await page.eval("(() => { const f = document.getElementById('field'); return f.selectionStart + '-' + f.selectionEnd + ' of ' + JSON.stringify(f.value) + ' active ' + document.activeElement.id })()")})`);
    got = await rightClick(x, y);
    check(got !== null && (got.edit & 4) !== 0 && (got.edit & 8) !== 0, `a field with a selection: it can cut and copy (flags ${got?.edit})`);
    check(got?.selection === "helo wrld", `a field with a selection: the selection is told (${JSON.stringify(got?.selection)})`);
    // Copy and paste go through the system clipboard: only tried when it holds plain text (or nothing), which is put back after.
    const info = process.platform === "darwin" ? execFileSync("osascript", ["-e", "clipboard info"], { encoding: "utf8" }).trim() : "skip";
    const textOnly = process.env.THAALI_SMOKE_CLIPBOARD === "1" || info === "" || info.split(/, (?=«|[a-zA-Z])/).every((kind) => /string|text|utf8|ut16/i.test(kind));
    if (process.platform === "darwin" && textOnly) {
      const kept = execFileSync("pbpaste", { encoding: "utf8" });
      try {
        if (got) await answer(got.id, { op: "command", command: "copy" });
        check((await until(3, () => execFileSync("pbpaste", { encoding: "utf8" }) === "helo wrld")) === true, "a field: Copy puts the selection on the clipboard");
        await page.eval("(() => { const f = document.getElementById('field'); f.setSelectionRange(9, 9) })()");
        got = await rightClick(x, y);
        if (got) await answer(got.id, { op: "command", command: "paste" });
        check((await until(3, async () => (await page.eval("document.getElementById('field').value")) === "helo wrldhelo wrld")) === true, `a field: Paste types the clipboard at the caret (${await page.eval("document.getElementById('field').value")})`);
        got = await rightClick(x, y);
        check(got !== null && (got.edit & 1) !== 0, `a field after a paste: it can undo (flags ${got?.edit})`);
        if (got) await answer(got.id, { op: "command", command: "undo" });
        check((await until(3, async () => (await page.eval("document.getElementById('field').value")) === "helo wrld")) === true, "a field: Undo takes the paste back");
      } finally {
        execFileSync("pbcopy", { input: kept });
      }
    } else {
      console.log(`skipped: copy, paste and undo (the clipboard holds ${info || "something that is not plain text"}, which is left alone)`);
      if (got) await answer(got.id, { op: "cancel" });
    }
    // A misspelled word, when the dictionary offers anything for it here.
    await page.eval("(() => { const f = document.getElementById('field'); f.value = 'helo wrld '; f.focus(); f.setSelectionRange(10, 10) })()");
    await page.send("Input.insertText", { text: "x" });
    await sleep(1500);
    const fieldBox = JSON.parse(await page.eval("(() => { const b = document.getElementById('field').getBoundingClientRect(); return JSON.stringify([b.x, b.y + b.height / 2]) })()"));
    got = await rightClick(Math.round(fieldBox[0] + 16), Math.round(fieldBox[1]));
    if (got !== null && got.misspelled !== "" && got.suggestions.length > 0) {
      await answer(got.id, { op: "replace", word: got.suggestions[0] });
      check((await until(3, async () => (await page.eval("document.getElementById('field').value")).startsWith(got.suggestions[0]))) === true, `a misspelled word: choosing a suggestion replaces it (${got.misspelled} -> ${got.suggestions[0]})`);
    } else {
      console.log(`unproven: spelling (misspelled ${JSON.stringify(got?.misspelled)}, suggestions ${JSON.stringify(got?.suggestions)}); the dictionary offered nothing for a synthetic click`);
      if (got) await answer(got.id, { op: "cancel" });
    }

    [x, y] = await centre("rich");
    await page.eval("document.getElementById('rich').focus()");
    got = await rightClick(x, y);
    check(got?.editable === true && (got.edit & 256) !== 0, `rich text: it is told as rich, so plain paste is offered (flags ${got?.edit})`);
    if (got) await answer(got.id, { op: "cancel" });

    // A page with a menu of its own keeps it.
    [x, y] = await centre("own");
    const ownBefore = Number(await page.eval("window.ownMenus || 0"));
    got = await rightClick(x, y, 1.5);
    check(got === null && Number(await page.eval("window.ownMenus || 0")) === ownBefore + 1, "a page that takes the right click itself is not asked about: its own menu is left to it");

    // A frame: the pointer is told in the page view's coordinates, not the frame's.
    const frameBox = JSON.parse(await page.eval("(() => { const b = document.getElementById('frame').getBoundingClientRect(); return JSON.stringify([b.x, b.y]) })()"));
    got = await rightClick(frameBox[0] + 60, frameBox[1] + 25);
    check(got?.link === `${origin}/landing?c=inner`, "a frame: the link inside it is told");
    check(got?.x === frameBox[0] + 60 && got?.y === frameBox[1] + 25, `a frame: the pointer is in the page view's coordinates (${got?.x},${got?.y} for ${frameBox[0] + 60},${frameBox[1] + 25})`);
    check(got?.frame_url === `${origin}/frame` && got?.page_url === `${origin}/`, "a frame: its own address and the page's are both told");
    if (got) await answer(got.id, { op: "cancel" });

    // Zoom: the pointer is told in the view's own px, where the overlay is placed, whatever the page's zoom.
    await call("browser_control", { tab: "pm", control: { op: "zoom", scale: 1.5 } });
    await until(5, async () => Math.abs(Number(await page.eval("window.innerWidth")) - RECT.width / 1.5) < 2);
    [x, y] = await centre("link");
    got = await rightClick(x, y);
    console.log(`zoom 1.5: clicked CSS ${x},${y}; told ${got?.x},${got?.y}; view px would be ${Math.round(x * 1.5)},${Math.round(y * 1.5)}`);
    check(got !== null && Math.abs(got.x - x * 1.5) <= 2 && Math.abs(got.y - y * 1.5) <= 2, "zoom: the pointer is told in the view's px, not the zoomed page's");
    check(got?.link === `${origin}/landing?c=link`, "zoom: the link under the pointer is still the one told");
    if (got) await answer(got.id, { op: "cancel" });
    await call("browser_control", { tab: "pm", control: { op: "zoom", scale: 1 } });
    await until(5, async () => Math.abs(Number(await page.eval("window.innerWidth")) - RECT.width) < 2);

    // The wheel is told, so a menu at the pointer can be put away.
    const scrollsBefore = (await events("page_scroll")).length;
    await page.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: 100, y: 100, deltaX: 0, deltaY: 40 });
    check((await until(3, async () => (await events("page_scroll")).length > scrollsBefore)) === true, "a turn of the wheel over the page is told to the app");

    // An unknown command is refused.
    [x, y] = await centre("plain");
    got = await rightClick(x, y);
    const refused = got === null ? "" : await refusal({ id: got.id, answer: { op: "command", command: "IDC_EXIT" } });
    check(refused.includes("invalid_request"), `a command the app does not offer is refused (${refused})`);

    // Copy image puts the picture on the system clipboard: only tried when the clipboard holds plain text (or nothing), which is put back after.
    {
      const held = process.platform === "darwin" ? execFileSync("osascript", ["-e", "clipboard info"], { encoding: "utf8" }).trim() : "skip";
      if (process.platform === "darwin" && (process.env.THAALI_SMOKE_CLIPBOARD === "1" || held === "" || held.split(/, (?=«|[a-zA-Z])/).every((kind) => /string|text|utf8|ut16/i.test(kind)))) {
        const kept = execFileSync("pbpaste", { encoding: "utf8" });
        try {
          [x, y] = await centre("img");
          got = await rightClick(x, y);
          if (got) await answer(got.id, { op: "command", command: "copy_image" });
          const kinds = await until(5, () => (/PNG|TIFF/.test(execFileSync("osascript", ["-e", "clipboard info"], { encoding: "utf8" })) ? true : null));
          check(kinds === true, "a picture: Copy image puts it on the clipboard");
        } finally {
          execFileSync("pbcopy", { input: kept });
        }
      } else {
        console.log(`unproven: Copy image (the clipboard holds ${held || "something that is not plain text"}, which is left alone)`);
      }
    }

    // Inspect opens DevTools on what was clicked.
    [x, y] = await centre("link");
    got = await rightClick(x, y);
    check(got?.inspect === true, "a debug build offers Inspect");
    if (got) await answer(got.id, { op: "command", command: "inspect" });
    check((await until(8, async () => ((await targets()).some((t) => t.url.startsWith("devtools://")) ? true : null))) === true, "Inspect opens DevTools");

    // The app's menu over the page, opened at a point as the viewer opens it.
    const rows = [
      { id: "back", label: "Back", icon: "back", quick: true, shortcut: "mod+[", disabledReason: "No earlier page" },
      { id: "forward", label: "Forward", icon: "chevron", quick: true, shortcut: "mod+]" },
      { id: "reload", label: "Reload", icon: "retry", quick: true, shortcut: "mod+r" },
      "separator",
      { id: "copy-address", label: "Copy address", icon: "copy" },
      { id: "undo", label: "Undo", icon: "back", shortcut: "mod+z", disabledReason: "Nothing to undo" },
      { id: "save-page", label: "Save page", icon: "download", shortcut: "mod+s" },
    ];
    const win = { width: RECT.width, height: RECT.height };
    const openAt = async (point) => {
      const since = new Date().toISOString();
      await call("overlay_close", { id: "tab-pm" });
      await call("overlay_open", { id: "tab-pm", surface: JSON.stringify({ kind: "menu", actions: rows, width: 200, frame: { anchor: null, point, win } }), rect: RECT });
      const placed = await until(10, () => nativeOpLines(home, since).map((l) => l.msg).find((m) => m.startsWith("overlay_place tab-pm")));
      const m = /(\d+(?:\.\d+)?)x(\d+(?:\.\d+)?) at (-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/.exec(placed ?? "");
      return m === null ? null : { width: Number(m[1]), height: Number(m[2]), x: Number(m[3]), y: Number(m[4]) };
    };
    await evaluate(`(() => {
      window.__ov = [];
      const cb = window.__TAURI_INTERNALS__.transformCallback((e) => { if (e.payload && e.payload.id === 'tab-pm') window.__ov.push(e.payload); });
      return window.__TAURI_INTERNALS__.invoke('plugin:event|listen', { event: 'overlay-event', target: { kind: 'Any' }, handler: cb }).then(() => true);
    })()`);
    const overlayEvents = () => evaluate("JSON.stringify(window.__ov)").then(JSON.parse);
    let view = await openAt({ x: 100, y: 80 });
    const overlayTarget = await until(10, async () => (await targets()).find((t) => t.type === "page" && t.url.includes("overlay=tab-pm")));
    const menu = overlayTarget ? await cdp(overlayTarget) : null;
    if (menu === null) {
      check(false, "the menu's view is a page the probe can reach");
    } else {
      await until(5, async () => (await menu.eval("document.querySelectorAll('[role=menuitem]').length")) === 6);
      /** Where an element of the menu's view is in the window: the view's place plus its own inside the view. */
      const boxOf = async (selector, placed) => {
        const b = JSON.parse(await menu.eval(`(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (!e) return "null"; const b = e.getBoundingClientRect(); return JSON.stringify({ x: b.x, y: b.y, width: b.width, height: b.height }) })()`));
        return b === null ? null : { x: placed.x + b.x, y: placed.y + b.y, width: b.width, height: b.height };
      };
      await sleep(700);
      check((await menu.eval("document.querySelector('[role=tooltip]') === null")) === true, "opening the menu shows no tooltip");
      let panel = await boxOf(".menu-panel", view);
      check(view !== null && panel !== null && Math.abs(panel.x - 100) <= 1 && Math.abs(panel.y - 80) <= 1, `the menu opens at the pointer, down and to the right (menu ${JSON.stringify(panel)} in view ${JSON.stringify(view)})`);
      const shot = async (name, dark) => {
        if (!shots) return;
        await menu.send("Emulation.setEmulatedMedia", { features: [{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }] });
        await sleep(400);
        const { data } = await menu.send("Page.captureScreenshot", { format: "png" });
        fs.mkdirSync(shots, { recursive: true });
        fs.writeFileSync(path.join(shots, name), Buffer.from(data, "base64"));
        console.log(`shot: ${path.join(shots, name)}`);
      };
      const drawn = JSON.parse(await menu.eval("JSON.stringify([...document.querySelectorAll('[role=menuitem]')].map((b) => [b.textContent, b.className, b.disabled, getComputedStyle(b).opacity, getComputedStyle(b).color]))"));
      console.log(`menu: ${JSON.stringify(drawn)}`);
      check(JSON.stringify(drawn.filter((d) => d[1].includes("menu-glyph")).map((d) => d[0])) === JSON.stringify(["Back", "Forward", "Reload"]), "the quick actions are a strip of glyphs; the rest are rows of words");
      check(drawn[0][2] === true && Number(drawn[0][3]) < 0.6 && drawn[1][2] === false && Number(drawn[1][3]) === 1, "a glyph that cannot run is disabled and dimmed; one that can is not");
      check(drawn[4][2] === true && drawn[4][4] !== drawn[3][4], "a row that cannot run is disabled and fainter than one that can");
      check(!/[⌘⇧⌥]|Ctrl/.test(await menu.eval("document.querySelector('[role=menu]').textContent")), "no shortcut is printed in the menu");
      const active = () => menu.eval("document.activeElement?.textContent ?? ''");
      check((await active()) === "Forward", "the keyboard starts on the first glyph that can run");
      const key = async (k) => {
        for (const type of ["keyDown", "keyUp"]) await menu.send("Input.dispatchKeyEvent", { type, key: k, code: k, ...(k === "Enter" && type === "keyDown" ? { text: "\r" } : {}), windowsVirtualKeyCode: { ArrowDown: 40, ArrowUp: 38, ArrowRight: 39, ArrowLeft: 37, Enter: 13, Escape: 27 }[k] });
      };
      const tip = async () => {
        const text = await until(3, () => menu.eval("document.querySelector('[role=tooltip]')?.textContent ?? ''"));
        await sleep(350);
        return { text: text ?? "", box: await boxOf("[role=tooltip]", view) };
      };
      // A glyph says its name and shortcut in the app's tooltip, above the menu.
      await key("ArrowRight");
      check((await active()) === "Reload", "the right arrow moves along the strip");
      let said = await tip();
      panel = await boxOf(".menu-panel", view);
      check(/^Reload \((⌘R|Ctrl\+R)\)$/.test(said.text), `a glyph's tooltip names it with its shortcut (${JSON.stringify(said.text)})`);
      check(said.box !== null && said.box.y + said.box.height <= panel.y && said.box.y >= view.y && said.box.x >= view.x, `the glyph's tooltip is drawn above the menu, inside the view (${JSON.stringify(said.box)} over ${JSON.stringify(panel)})`);
      await shot("page-menu-glyph-tip-light.png", false);
      await shot("page-menu-glyph-tip-dark.png", true);
      await menu.send("Emulation.setEmulatedMedia", { features: [] });
      await key("ArrowDown");
      check((await active()) === "Copy address", "the down arrow goes from the strip to the first row");
      await key("ArrowDown");
      check((await active()) === "Save page", "the down arrow passes the row that cannot run");
      said = await tip();
      const row = await boxOf(".menu-item:focus", view);
      check(/^(⌘S|Ctrl\+S)$/.test(said.text), `a row's tooltip says its shortcut (${JSON.stringify(said.text)})`);
      check(said.box !== null && row !== null && (said.box.x >= panel.x + panel.width || said.box.x + said.box.width <= panel.x) && said.box.x + said.box.width <= view.x + view.width, `the row's tooltip is beside the menu, off the row, inside the view (${JSON.stringify(said.box)} beside ${JSON.stringify(panel)})`);
      await shot("page-menu-row-tip-light.png", false);
      await shot("page-menu-row-tip-dark.png", true);
      await menu.send("Emulation.setEmulatedMedia", { features: [] });
      await key("ArrowDown");
      check((await active()) === "Reload", "down from the last row is the strip again, on the glyph it was left at");
      await key("ArrowUp");
      check((await active()) === "Save page", "up from the strip is the last row");
      const beforeKeys = (await overlayEvents()).length;
      await key("Enter");
      const chosen = await until(3, async () => ((await overlayEvents()).slice(beforeKeys).some((e) => e.type === "action" && e.action === "save-page") ? true : null));
      check(chosen === true, "Enter on a row reports it to the window that opened the menu");
      view = await openAt({ x: 590, y: 410 });
      await sleep(300);
      panel = await boxOf(".menu-panel", view);
      check(panel !== null && panel.x + panel.width <= 590 + 1 && panel.y + panel.height <= 410 + 1 && panel.x >= 8 && panel.y >= 8, `at the window's bottom right corner the menu flips to the other side of the pointer and stays inside (menu ${JSON.stringify(panel)} in view ${JSON.stringify(view)})`);
      await key("ArrowDown");
      await key("ArrowDown");
      said = await tip();
      check(said.box !== null && said.box.x + said.box.width <= panel.x && said.box.x >= 0, `at the right edge the row's tooltip goes to the menu's left (${JSON.stringify(said.box)})`);
      await shot("page-menu-corner-light.png", false);
      await menu.send("Emulation.setEmulatedMedia", { features: [] });
      const beforeEscape = (await overlayEvents()).length;
      await key("Escape");
      await key("Escape");
      check((await until(3, async () => ((await overlayEvents()).slice(beforeEscape).some((e) => e.type === "dismiss") ? true : null))) === true, "Escape asks for the menu to be put away");
    }
    await call("overlay_close", { id: "tab-pm" });
    noStockMenu("after everything");
  } finally {
    site.close();
  }
  if (failures.length > 0) throw new Error(`${failures.length} page-menu check(s) failed:\n  ${failures.join("\n  ")}`);
}
