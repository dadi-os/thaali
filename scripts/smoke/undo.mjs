// Undo probe: the app's Edit ▸ Undo, sent to the tab's page as `browser_control` `{ op: "undo" }` (what the menu does while a page has the keyboard), must undo the
// text of what was typed in: a field of the page itself, and a field inside a frame of another origin, which no script of the top document can reach. With
// nothing typed in, the page hands the key back to the app (`mod+z` as a `key` event) and no text changes.
//
// Driven against two static origins served from here: the page on 127.0.0.1 and the frame on localhost.
import http from "node:http";

const OUTER = (frame) => `<!doctype html><title>undo page</title>
<style>body{margin:0}input,iframe,div{position:absolute;left:20px;width:300px;height:30px;margin:0}#outer{top:20px}#frame{top:80px;height:60px;border:0}#rest{top:200px}</style>
<input id=outer><iframe id=frame src="${frame}"></iframe><div id=rest>nothing to type in</div>`;
const INNER = `<!doctype html><title>undo frame</title><style>body{margin:0}</style><input id=inner style="position:absolute;left:10px;top:10px;width:200px;height:30px">`;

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

export async function undoProbe({ call, targets, evaluate, siteOrigins, sleep }) {
  const serve = (body, host) =>
    new Promise((resolve) => {
      const server = http.createServer((_, res) => (res.setHeader("content-type", "text/html"), res.end(body())));
      server.listen(0, host, () => resolve(server));
    });
  const inner = await serve(() => INNER, "localhost");
  const frameUrl = `http://localhost:${inner.address().port}/`;
  const outer = await serve(() => OUTER(frameUrl), "127.0.0.1");
  const origin = `http://127.0.0.1:${outer.address().port}`;
  siteOrigins.push(origin, frameUrl);
  const failures = [];
  const check = (ok, what) => {
    console.log(`${ok ? "ok" : "FAIL"}: ${what}`);
    if (!ok) failures.push(what);
  };
  const RECT = { x: 0, y: 0, width: 600, height: 420 };
  let seq = 80;
  try {
    const show = () => call("browser_open", { tab: "undo", workspace: "smoke", url: `${origin}/`, rect: RECT, seq: ++seq });
    await show();
    const target = await until(30, async () => (await targets()).find((t) => t.url === `${origin}/` && t.type === "page"));
    if (!target) throw new Error("the page never opened");
    const page = await cdp(target);
    await until(30, async () => (await page.eval("document.readyState")) === "complete");
    const frameTarget = await until(30, async () => (await targets()).find((t) => t.url === frameUrl));
    // A frame of another origin is a target of its own; in an engine that keeps it in the page's process it is read through the page instead.
    const frame = frameTarget ? await cdp(frameTarget) : null;
    console.log(`note: the frame is ${frame ? "its own target" : "in the page's process"}`);
    const innerValue = () => (frame ? frame.eval("document.getElementById('inner').value") : page.eval("document.getElementById('frame').contentDocument.getElementById('inner').value"));
    const outerValue = () => page.eval("document.getElementById('outer').value");

    await evaluate(`(() => {
      window.__undoKeys = 0;
      const cb = window.__TAURI_INTERNALS__.transformCallback((e) => { if (e.payload && e.payload.kind === 'key' && e.payload.key === 'mod+z') window.__undoKeys += 1; });
      return window.__TAURI_INTERNALS__.invoke('plugin:event|listen', { event: 'browser-event', target: { kind: 'Any' }, handler: cb }).then(() => true);
    })()`);
    const handedBack = () => evaluate("window.__undoKeys");
    const click = async (x, y) => {
      // The UI knows nothing of this tab and may take its view away; a hidden page takes no press.
      await show();
      await until(10, async () => (await page.eval("document.visibilityState")) === "visible");
      for (const type of ["mouseMoved", "mousePressed", "mouseReleased"]) await page.send("Input.dispatchMouseEvent", { type, x, y, button: type === "mouseMoved" ? "none" : "left", clickCount: 1 });
      await sleep(200);
    };
    const type = async (text) => {
      await page.send("Input.insertText", { text });
      await sleep(200);
    };
    const undo = async () => {
      await call("browser_control", { tab: "undo", control: { op: "undo" } });
      await sleep(400);
    };

    // Nothing typed in: the key is the app's.
    await click(170, 215);
    let before = await handedBack();
    await undo();
    check((await handedBack()) === before + 1, "nothing typed in: the page hands the key back to the app");

    // A field of the page.
    await click(170, 35);
    await type("outer words");
    check((await outerValue()) === "outer words", `the page's field took the typing (${JSON.stringify(await outerValue())})`);
    before = await handedBack();
    await undo();
    check((await outerValue()) === "", `the page's field: undo takes the typing back (${JSON.stringify(await outerValue())})`);
    check((await handedBack()) === before, "the page's field: the key is not handed back");

    // A field in a frame of another origin.
    await click(130, 105);
    await type("inner words");
    check((await innerValue()) === "inner words", `the frame's field took the typing (${JSON.stringify(await innerValue())})`);
    await type(" again");
    before = await handedBack();
    await undo();
    const after = await innerValue();
    check(after !== "inner words again" && "inner words again".startsWith(after), `the frame's field: undo takes typing back (${JSON.stringify(after)})`);
    check((await handedBack()) === before, "the frame's field: the key is not handed back");
    check((await outerValue()) === "", "the frame's field: the page's own field is left alone");
  } finally {
    await call("browser_close", { tab: "undo" }).catch(() => undefined);
    outer.close();
    inner.close();
  }
  if (failures.length > 0) throw new Error(`${failures.length} undo checks failed: ${failures.join("; ")}`);
}
