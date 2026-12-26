// Window-open probe: pages that open a window in two steps (`window.open("about:blank")`, then a location set on the window) must open the
// address as an ordinary tab, no stray window may be seen, a sized blank window (the sign-in pattern) is a real window, and a window the page
// only writes into is shown, not lost. Driven against a static page served from here, never a real site.
//
// Each case is checked by the app's own log lines (`window_open_request`, `popup_created`, `engine_log`), by the `popup` events the UI receives,
// by the pages the engine lists (CDP), and on macOS by the windows the app has on screen.
import http from "node:http";
import { execFileSync } from "node:child_process";
import { nativeOpLines } from "./pageopen.mjs";

const PAGE = `<!doctype html><title>opener</title>
<style>button,a{display:block;width:240px;height:30px;margin:4px}</style>
<button id=two onclick="const a = window.open('about:blank', '_blank'); a.opener = null; a.location.replace(base + '/landing?c=two'); r.two = !!a">two-step, opener null</button>
<button id=empty onclick="const a = window.open(''); a.location = base + '/landing?c=empty'; r.empty = !!a">empty target, location set</button>
<button id=sized onclick="w = window.open('about:blank', 'sign', 'width=420,height=380'); w.location = base + '/landing?c=sized'; r.sized = !!w">sized blank window</button>
<a id=link target=_blank href="/landing?c=link">target=_blank link</a>
<a id=linkopener target=_blank rel=opener href="/landing?c=linkopener">target=_blank rel=opener link</a>
<button id=noargs onclick="const a = window.open(); a.location = base + '/landing?c=noargs'; r.noargs = !!a">no arguments, location set</button>
<a id=noopener target=_blank rel="noopener noreferrer" href="/landing?c=noopener">target=_blank noopener link</a>
<a id=onclick target=_blank href="/landing?c=onclick" onclick="r.work = (r.work || 0) + 1">link whose onClick does work</a>
<a id=middle href="/landing?c=middle">middle-click link</a>
<a id=cmd href="/landing?c=cmd">command-click link</a>
<a id=same target=_self href="#same">same-tab link</a>
<form target=_blank action="/landing" method=get><input type=hidden name=c value=form><button id=form type=submit>form target=_blank</button></form>
<button id=late onclick="const a = window.open('about:blank'); setTimeout(() => { a.location = base + '/landing?c=late' }, 3000); r.late = !!a">address set after 3 s</button>
<button id=write onclick="const a = window.open('about:blank'); a.document.write('<title>print</title><p>preview</p>'); a.document.close(); r.write = !!a">document.write only</button>
<script>var base = location.origin, r = {}, w = null, clicks = [], endOfDispatch = {}; window.addEventListener('click', (e) => { endOfDispatch[e.target.id] = e.defaultPrevented }); document.addEventListener('click', (e) => { clicks.push(e.target.id + ':' + e.isTrusted); setTimeout(() => clicks.push(e.target.id + ' defaultPrevented=' + e.defaultPrevented)) }, true)</script>`;

/** The app's windows from the window server: `{ onscreen, layer, w, h }` for each of the process's windows. macOS only; elsewhere null. */
export function appWindows(pid) {
  if (process.platform !== "darwin") return null;
  const script = `ObjC.import('CoreGraphics'); ObjC.import('Foundation');
    const all = ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionAll, $.kCGNullWindowID)));
    JSON.stringify(all.filter((w) => w.kCGWindowOwnerPID === ${pid}).map((w) => ({ onscreen: !!w.kCGWindowIsOnscreen, layer: w.kCGWindowLayer, w: Math.round(w.kCGWindowBounds.Width), h: Math.round(w.kCGWindowBounds.Height), alpha: w.kCGWindowAlpha })))`;
  return JSON.parse(execFileSync("osascript", ["-l", "JavaScript", "-e", script], { encoding: "utf8" }));
}

/** The windows a person could see: on screen, drawn, and big enough to be a window rather than a view's shadow. */
const visible = (windows) => windows.filter((w) => w.onscreen && w.alpha > 0 && w.layer === 0 && w.w > 100 && w.h > 100);

export async function windowOpenProbe({ call, targets, connect, evaluate, siteOrigins, home, sleep, pid }) {
  const site = http.createServer((req, res) => {
    res.setHeader("content-type", "text/html");
    res.end(req.url.startsWith("/landing") ? `<!doctype html><title>landing ${req.url}</title><p>landed</p>` : PAGE);
  });
  await new Promise((resolve) => site.listen(0, "127.0.0.1", resolve));
  const origin = `http://127.0.0.1:${site.address().port}`;
  siteOrigins.push(origin);
  const failures = [];
  const check = (ok, what) => {
    console.log(`${ok ? "ok" : "FAIL"}: ${what}`);
    if (!ok) failures.push(what);
  };
  try {
    await call("browser_open", { tab: "wo", workspace: "smoke", url: `${origin}/`, rect: { x: 0, y: 0, width: 600, height: 400 }, seq: 20 });
    const target = await until(30, async () => (await targets()).find((t) => t.url === `${origin}/` && t.type === "page"));
    const page = await cdp(target);
    await until(30, async () => (await page.eval("document.readyState")) === "complete" && (await page.eval("typeof r") === "object"));

    // The UI's side: every `popup` event the engine sends, with its address, kept in the UI page.
    await evaluate(`(() => {
      window.__wo = [];
      const cb = window.__TAURI_INTERNALS__.transformCallback((e) => { if (e.payload && (e.payload.kind === 'popup' || (e.payload.kind === 'state' && e.payload.tab === 'wo'))) window.__wo.push(e.payload); });
      return window.__TAURI_INTERNALS__.invoke('plugin:event|listen', { event: 'browser-event', target: { kind: 'Any' }, handler: cb }).then(() => true);
    })()`);

    let seq = 20;
    const press = async (id, { button = "left", modifiers = 0 } = {}) => {
      // The UI knows nothing of this tab and may take its view away between cases; a hidden page takes no press, so it is shown again first.
      await call("browser_open", { tab: "wo", workspace: "smoke", url: `${origin}/`, rect: { x: 0, y: 0, width: 600, height: 400 }, seq: ++seq });
      await until(10, async () => (await page.eval("document.visibilityState")) === "visible");
      const box = await page.eval(`(() => { document.getElementById(${JSON.stringify(id)}).scrollIntoView({ block: 'center' }); const b = document.getElementById(${JSON.stringify(id)}).getBoundingClientRect(); return JSON.stringify([b.x + b.width / 2, b.y + b.height / 2]) })()`);
      const [x, y] = JSON.parse(box);
      for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : button, clickCount: 1, modifiers });
    };
    const allEvents = () => evaluate("JSON.stringify(window.__wo)").then(JSON.parse);
    const popupEvents = () => allEvents().then((events) => events.filter((e) => e.kind === "popup"));
    const requests = (since) => nativeOpLines(home, since, "window_open_request").map((l) => l.msg);
    const engineLines = (since) => nativeOpLines(home, since, "engine_log").map((l) => l.msg);
    const urlsOfPages = async () => (await targets()).filter((t) => t.type === "page" && t.url.startsWith(origin)).map((t) => t.url);

    check((await evaluate("window.__TAURI_INTERNALS__.metadata.currentWebview.label")) === "main", "the app's own web view is the one the link script keys on (label main)");
    check((await page.eval("String(window.__TAURI_INTERNALS__?.metadata?.currentWebview?.label)")) !== "main", "a page's web view is not");
    const baseline = appWindows(pid);
    console.log(`windows before: ${JSON.stringify(baseline)}`);
    const seen = async (label) => {
      const now = appWindows(pid);
      if (now === null) return;
      console.log(`windows after ${label}: ${JSON.stringify(now)}`);
      check(visible(now).length === visible(baseline).length, `${label}: no window appeared on screen`);
    };

    const cases = [
      ["two", {}], ["empty", {}], ["noargs", {}], ["late", { wait: 7000 }],
      ["link", {}], ["linkopener", { rel: true }], ["noopener", {}], ["onclick", {}], ["form", {}],
      ["middle", { button: "middle" }], ["cmd", { modifiers: process.platform === "darwin" ? 4 : 2 }],
    ];
    for (const [id, opts] of cases) {
      const since = new Date().toISOString();
      const before = (await popupEvents()).length;
      await press(id, opts);
      await sleep(opts.wait ?? 3500);
      const asked = requests(since);
      const query = id === "linkopener" ? "linkopener" : id;
      const events = (await popupEvents()).slice(before);
      console.log(`${id}: clicks seen by the page ${await page.eval("JSON.stringify(clicks.slice(-4))")}`);
      console.log(`${id}: requests ${JSON.stringify(asked)}; popup events ${JSON.stringify(events.map((e) => [e.url, e.background]))}`);
      if (["two", "empty", "noargs", "late"].includes(id)) {
        check(await page.eval(`r.${id}`) === true, `${id}: the page was given a window object`);
        check(asked.some((m) => m.includes("url=about:blank") && m.includes("sized=false") && m.includes("decision=allow:held")), `${id}: the blank request was held and logged`);
      }
      if (id.includes("link") || ["noopener", "onclick"].includes(id)) check(await page.eval(`endOfDispatch[${JSON.stringify(id)}] === false`), `${id}: nothing cancelled the click (no injected script prevented it)`);
      check(asked.filter((m) => m.includes(`/landing?c=${query}`) && /decision=allow:(tab|background_tab)/.test(m)).length === 1, `${id}: the address was decided as a tab once, through the usual path, and logged`);
      check(events.filter((e) => e.url.startsWith(`${origin}/landing`) && e.url.includes(`c=${query}`) && e.opener === "wo").length === 1, `${id}: the UI was told to open exactly one tab beside its opener`);
      check(!(await urlsOfPages()).some((u) => u.includes(`c=${query}`)), `${id}: the engine has no window of its own on that address`);
      console.log(`${id}: engine lines ${JSON.stringify(engineLines(since).filter((m) => m.includes("new tab")))}`);
      if (id === "late") check(engineLines(since).some((m) => m.includes("given no address")), "late: the window was shown while it waited, then closed when the address came");
      await seen(id);
    }

    // A same-tab link under the same press navigates (the probe's press reaches links), and nothing is asked of the new-window path.
    {
      const since = new Date().toISOString();
      await press("same");
      await sleep(500);
      check((await page.eval("location.hash")) === "#same" && requests(since).length === 0, "a same-tab link navigates under the same press and makes no window request");
    }

    // The same address asked again within the repeat window is the first request repeated: the press above used it, so open it twice at once.
    {
      const since = new Date().toISOString();
      const before = (await popupEvents()).length;
      await press("two");
      await sleep(300);
      await press("two");
      await sleep(3500);
      const events = (await popupEvents()).slice(before);
      const repeats = requests(since).filter((m) => m.includes("/landing?c=two"));
      console.log(`repeat: ${JSON.stringify(repeats)}`);
      check(events.length === 1 && repeats.some((m) => m.includes("deny:repeat")), "a second identical two-step open within the repeat window opens one tab and logs the repeat");
      await seen("repeat");
    }

    // A blank window with a size is a real, visible window (the sign-in pattern): not held.
    {
      const since = new Date().toISOString();
      const before = (await popupEvents()).length;
      await press("sized");
      await sleep(3500);
      const asked = requests(since);
      console.log(`sized: requests ${JSON.stringify(asked)}`);
      check(asked.some((m) => m.includes("url=about:blank") && m.includes("sized=true") && m.includes("decision=allow:popup")), "sized: the sized blank window was allowed as a real window and logged");
      check(!asked.some((m) => m.includes("allow:held")), "sized: it was not held");
      const leaked = (await allEvents()).filter((e) => e.kind === "state" && e.url && e.url.includes("/landing"));
      console.log(`sized: state events of the opener tab naming a landing address: ${JSON.stringify(leaked.map((e) => e.url))}`);
      check(leaked.length === 0, "sized: the window's own navigations were not reported as the opener tab's");
      check((await popupEvents()).length === before, "sized: no tab was opened for it");
      const now = appWindows(pid);
      if (now !== null) {
        console.log(`windows with the sized window: ${JSON.stringify(now)}`);
        check(visible(now).length === visible(baseline).length + 1, "sized: the sized window is on screen");
      }
      await page.eval("w && w.close(); true");
      await sleep(1500);
    }

    // A window the page only writes into: held, then shown after the wait, never lost and never left unseen.
    {
      const since = new Date().toISOString();
      await press("write");
      await sleep(1200);
      const early = appWindows(pid);
      await sleep(3000);
      const asked = requests(since);
      console.log(`write: requests ${JSON.stringify(asked)}; engine ${JSON.stringify(engineLines(since))}`);
      check(asked.some((m) => m.includes("decision=allow:held")), "write: the blank request was held and logged");
      if (early !== null) check(visible(early).length === visible(baseline).length, "write: unseen while it waited");
      check(engineLines(since).some((m) => m.includes("given no address")), "write: the wait's end was logged");
      const now = appWindows(pid);
      if (now !== null) {
        console.log(`windows after write: ${JSON.stringify(now)}; engine ${JSON.stringify(engineLines(since))}`);
        check(visible(now).length === visible(baseline).length + 1, "write: the written window is shown once the wait ended");
      }
      check((await targets()).some((t) => t.type === "page" && t.url === "about:blank" || t.title === "print"), "write: its page is the engine's");
    }
  } finally {
    site.close();
  }
  if (failures.length > 0) throw new Error(`window-open probe: ${failures.join("; ")}`);
}

async function until(seconds, probe) {
  const end = Date.now() + seconds * 1000;
  while (Date.now() < end) {
    try {
      const value = await probe();
      if (value) return value;
    } catch {
      /* not yet */
    }
    await new Promise((r) => setTimeout(r, 300));
  }
  throw new Error("timed out");
}

/** A CDP session on a page target: `send(method, params)` and `eval(expression)` (by value, with a user gesture). */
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
      setTimeout(() => reject(new Error("no answer")), 20000);
    });
  return { send, eval: async (expression) => (await send("Runtime.evaluate", { expression, returnByValue: true, userGesture: true })).result?.value };
}
