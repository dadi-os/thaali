// Tab full screen probe for the launch smoke: the native steps a tab in full screen rests on, exercised on the built app on each platform.
//
// Each finding is printed as a `fullscreen:` line and reported, not failed on: a headless runner's window manager may refuse full screen, and the caller
// fails only if the app exits. What is checked:
//   window   the window enters and leaves the system's full screen (his own, independent of tab full screen: the app no longer asks for it) and says so;
//   bar      moving the page view between its tucked and revealed places changes where it is and not its size, in a windowed window (tab full screen alone,
//            under the 40 px title bar) and in a full-screen one (both on);
//   nesting  a page's own full screen is reported to the app on the way in and out, and leaves a window that was already full screen as it was.
import http from "node:http";

const BAR = 44;
const EDGE = 1;
const TITLEBAR = 40;

export async function fullscreenProbe(ctx) {
  const { call, targets, connect, evaluate, siteOrigins, sleep } = ctx;
  const note = (line) => console.log(`fullscreen: ${line}`);
  const site = http.createServer((_req, res) => (res.setHeader("content-type", "text/html"), res.end(`<!doctype html><title>FS</title><body style="margin:0;background:#204060">`))).listen(0, "127.0.0.1");
  await new Promise((resolve) => site.once("listening", resolve));
  const origin = `http://127.0.0.1:${site.address().port}`;
  siteOrigins.push(origin);
  let seq = 2000;
  const isFull = async () => JSON.parse(await call("plugin:window|is_fullscreen", { label: "main" })) === true;
  const until = async (what, want, ms = 10000) => {
    const end = Date.now() + ms;
    while (Date.now() < end) {
      if ((await what()) === want) return true;
      await sleep(200);
    }
    return false;
  };

  try {
    const url = `${origin}/page`;
    const size = JSON.parse(await evaluate("JSON.stringify({ width: innerWidth, height: innerHeight })"));
    await call("browser_open", { tab: "fs-a", workspace: "smoke", url, rect: { x: 0, y: BAR, width: size.width, height: size.height - BAR }, seq: ++seq });
    let run = null;
    for (let i = 0; i < 100 && run === null; i++) {
      const target = (await targets()).find((t) => t.type === "page" && t.url === url);
      if (target === undefined) await sleep(100);
      else run = await connect(target);
    }
    if (run === null) throw new Error("the probe page never appeared");

    // Tab full screen alone: the window stays windowed, the region starts under the title bar and the page moves between TITLEBAR+EDGE and TITLEBAR+BAR.
    const moveBar = async (label, width, height) => {
      const view = { x: 0, width, height };
      await call("browser_set_rect", { rect: { ...view, y: TITLEBAR + BAR }, seq: ++seq });
      await sleep(400);
      const revealed = await run("JSON.stringify([innerWidth, innerHeight])");
      await call("browser_set_rect", { rect: { ...view, y: TITLEBAR + EDGE }, seq: ++seq });
      await sleep(400);
      const tucked = await run("JSON.stringify([innerWidth, innerHeight])");
      note(`bar (${label}): page viewport with the bar up ${revealed}, tucked ${tucked}: ${revealed === tucked ? "moved, not resized" : "RESIZED"}`);
    };
    const before = await isFull();
    await moveBar(`windowed ${before ? "(already full screen)" : ""}`.trim(), size.width, size.height - TITLEBAR - EDGE);

    const asked = Date.now();
    await call("plugin:window|set_fullscreen", { label: "main", value: true });
    const entered = await until(isFull, true);
    note(`window: was ${before ? "full screen" : "windowed"}; set_fullscreen(true) ${entered ? `reported full screen after ${Date.now() - asked} ms` : "was never reported as full screen"}`);
    await sleep(1500);

    const full = JSON.parse(await evaluate("JSON.stringify({ width: innerWidth, height: innerHeight })"));
    await moveBar("with system full screen", full.width, full.height - TITLEBAR - EDGE);

    await evaluate(`(() => { window.__fsSeen = []; return window.__TAURI_INTERNALS__.invoke("plugin:event|listen", { event: "browser-event", target: { kind: "Any" }, handler: window.__TAURI_INTERNALS__.transformCallback((e) => { if (e.payload.kind === "page_fullscreen") window.__fsSeen.push(e.payload.tab + ":" + e.payload.on); }) }).then(() => 0); })()`);
    const seen = () => evaluate("window.__fsSeen.join(' ')");
    const went = await run("document.documentElement.requestFullscreen().then(() => 'entered', (e) => 'refused: ' + e.message)", true);
    const on = await until(async () => (await seen()).includes("fs-a:true"), true, 8000);
    const during = await isFull();
    const left = await run("document.fullscreenElement ? document.exitFullscreen().then(() => 'left', (e) => 'refused: ' + e.message) : 'was not in it'");
    const off = await until(async () => (await seen()).includes("fs-a:false"), true, 8000);
    await sleep(1500);
    const after = await isFull();
    note(`nesting: the page's own full screen ${went}, reported to the app ${on ? "yes" : "NO"}; window full screen during ${during}; ${left}, reported ${off ? "yes" : "NO"}; window still full screen after ${after}${entered && !after ? " (THE PAGE TOOK THE WINDOW OUT OF FULL SCREEN)" : ""}`);

    await call("plugin:window|set_fullscreen", { label: "main", value: false });
    const back = await until(isFull, false);
    await sleep(1500);
    const end = JSON.parse(await evaluate("JSON.stringify({ width: innerWidth, height: innerHeight })"));
    note(`window: set_fullscreen(false) ${back ? "reported windowed" : "was never reported as windowed"}; window ${end.width}x${end.height}, was ${size.width}x${size.height}${end.width === size.width && end.height === size.height ? " (restored)" : ""}`);
  } catch (error) {
    note(`not completed (${error instanceof Error ? error.message : String(error)})`);
  } finally {
    await call("plugin:window|set_fullscreen", { label: "main", value: false }).catch(() => undefined);
    await call("browser_hide_all", { seq: ++seq }).catch(() => undefined);
    await call("browser_close", { tab: "fs-a" }).catch(() => undefined);
    site.close();
  }
}
