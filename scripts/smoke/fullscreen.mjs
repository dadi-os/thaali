// Full screen probe for the launch smoke: the native steps full screen rests on, exercised on the built app on each platform.
//
// Each finding is printed as a `fullscreen:` line and reported, not failed on: a headless runner's window manager may refuse full screen, and the caller
// fails only if the app exits. What is checked:
//   window   the window enters and leaves the system's full screen (his own, independent of the app's full screen, which never asks for it) and says so;
//   drawers  the app's full screen only slides the sidebars away, so the page view grows step by step from between them to the region's width and back:
//            the page's viewport is the size last asked for after each run of steps, in a windowed window and in a full-screen one;
//   nesting  a page's own full screen is reported to the app on the way in and out, and leaves a window that was already full screen as it was.
import http from "node:http";

const BAR = 44;
const TITLEBAR = 40;
/** The widths of the two sidebars the page view sits between, and how many moves the slide is sent in. */
const SIDES = { left: 320, right: 260 };
const STEPS = 12;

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

    // The sidebars sliding away and back: the page view is resized once a frame, and ends the size of the last move.
    const slide = async (label, width, height) => {
      const at = (share) => ({ x: Math.round(SIDES.left * (1 - share)), y: TITLEBAR + BAR, width: Math.round(width - (SIDES.left + SIDES.right) * (1 - share)), height });
      const run_ = async (from, to) => {
        for (let i = 1; i <= STEPS; i++) {
          await call("browser_set_rect", { rect: at(from + ((to - from) * i) / STEPS), seq: ++seq });
          await sleep(16);
        }
        await sleep(400);
        return JSON.parse(await run("JSON.stringify([innerWidth, innerHeight])"));
      };
      await call("browser_set_rect", { rect: at(0), seq: ++seq });
      const grown = await run_(0, 1);
      const back = await run_(1, 0);
      const ok = grown[0] === at(1).width && back[0] === at(0).width && grown[1] === height && back[1] === height;
      note(`drawers (${label}): page viewport ${grown} with the sidebars away (asked ${at(1).width}x${height}), ${back} with them back (asked ${at(0).width}x${height}): ${ok ? "followed" : "DID NOT FOLLOW"}`);
    };
    const before = await isFull();
    await slide(`windowed ${before ? "(already full screen)" : ""}`.trim(), size.width, size.height - TITLEBAR - BAR);

    const asked = Date.now();
    await call("plugin:window|set_fullscreen", { label: "main", value: true });
    const entered = await until(isFull, true);
    note(`window: was ${before ? "full screen" : "windowed"}; set_fullscreen(true) ${entered ? `reported full screen after ${Date.now() - asked} ms` : "was never reported as full screen"}`);
    await sleep(1500);

    const full = JSON.parse(await evaluate("JSON.stringify({ width: innerWidth, height: innerHeight })"));
    await slide("with system full screen", full.width, full.height - TITLEBAR - BAR);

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
