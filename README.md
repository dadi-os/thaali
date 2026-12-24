# Thaali

The desktop app for dadi: macOS, Windows, and Linux. Thaali is its internal name; people see **dadi** (app name, window title, wordmark). Future modules ship as pages inside Thaali; the iPhone has its own native client (Khisso). Thaali has no application-level authentication — reaching mesh services requires a provisioned tailnet node.

## Dependencies

- Nas (`http://nas.dadi`) — provision, status, logs, module config, helper tasks (`/tasks`) and their live browser and terminal views, and the box's files (`/fs/list`, `stat`, `raw`, `upload`, `mkdir`, `move`, `trash`: the explorer and `box://` links; no change feed, so the explorer reloads its listings after its own writes)
- Hath (`http://hath.dadi`) — agents, messages, events
- Yaad (`http://yaad.dadi`) — memory graph
- Chaavi (`http://chaavi.dadi` API, `https://chaavi.dadi` Bitwarden) — full password manager over Chaavi's `/v1` (logins with TOTP and passkeys, notes, cards, identities, SSH keys, custom fields, folders); extension for browser autofill
- Ghar (`http://ghar.dadi`) — Matter devices and their tags
- Dwar (indirect via Hath/Yaad)
- The dadi network (system `tailscaled` TUN + MagicDNS)
- Fonts: Inter, Geist Mono and Noto Sans Gujarati (the દાદી wordmark) are bundled as local woff2 files in `src/assets/fonts` (never a system font), with `font-display: block`; the Gujarati 500 and 600 are preloaded in `index.html`. Noto Sans Gujarati is under the SIL Open Font License 1.1, whose text is [OFL-NotoSansGujarati.txt](src/assets/fonts/OFL-NotoSansGujarati.txt) next to the font
- File viewer libraries, each lazy-loaded on first use of its kind: `pdfjs-dist` (PDF, Apache-2.0), `docx-preview` (Word, Apache-2.0), `pptx-preview` (PowerPoint, ISC), `@e965/xlsx` (the SheetJS 0.20.3 release, Apache-2.0; npm's own `xlsx` is stale and has known parsing CVEs, so this republished mirror of SheetJS's CDN build is used), `fflate` (gzip, MIT). `scripts/make-viewer-fixtures.mjs` regenerates the small sample files the gallery cases open
- Markdown: `streamdown` with `@streamdown/code` (Shiki), `@streamdown/math` (KaTeX, whose CSS is imported directly) and `@streamdown/mermaid`, pinned to exact versions; `react-markdown` + `remark-gfm` for one-line previews

## Layout

A page is a composition of shared parts: a fix in `shared/` reaches every page. `pages/` and `features/` hold what is specific to one place.

```
thaali/
  src/
    App.tsx, main.tsx       routes + boot (installs the interaction layer)
    pages/                  route construction sites: Page + a header + nouns
    features/<domain>/      data hooks, derivations and flows owned by one place: agents, chat (the chat rail), chaavi, ghar, home (the Tile frame), logs, memory, onboarding (setup code, provisioning, forget device), system, planner
    contexts/               app-wide state every layer assumes: connection, what each agent is running, chat, drafts, toasts, the undo stack, warning lights and the quiet note, takeover, the box path the file explorer is open at (`files`), dock requests, the desktop shell
    shared/
      ui/                   primitives with no domain knowledge: Button, IconButton, Pill, Segmented, Chip, Switch, Icon (the one icon set), Card, Badge, Skeleton, Truncate, AgentName (an agent's name, its only identity: no icon), CalmLine (one quiet line that crossfades, held at least 2.2 s), Expandable, CopyButton
      overlay/              everything that floats, on one dismiss stack: Modal (the one centred frame, with a frosting scrim, that Dialog, ConfirmDialog and PreviewModal are built on; no side sheets), MenuSurface (the one menu), AnchoredMenu, ContextMenuHost, Popover, Tooltip, Toast
      interaction/          the desktop input system: scroll edge fades, scoped select all, the one context menu (useContextActions), Action lists, shortcuts, the dismiss stack
      motion/               the only place a duration, easing, spring or enter/exit shape is chosen
      layout/               Page (frame, side panel dock or drawer), Measured, shell/ (AppShell, TitleBar, WindowControls, PageHeader, StatusLights, Toaster), Wordmark, FieldBloom
      states/               loading, offline, module-offline, error, empty and stale views, ErrorBoundary
      components/           domain nouns drawn once and varied by props: Task (TaskView, TaskRow, TaskStatus), Thread (conversation list, messages, composer), Graph, Markdown (renders `box://` links as FileLink), Files (FileModal: the explorer opened at a box path; FileLink; `fileActions`; `Explorer/`, the folder tree on the shared folder Expandable, the sortable list and the move picker)
      desktop/              every operating-system call: clipboard, opener, downloads, notifications, owner check, tray, updater, device remote, OS detection
      api/                  transport + domain clients (hath/, yaad/, nas/, chaavi/, ghar/, planner/); nas/ also holds the file calls (list, stat, raw as `fileUrl` or a blob, multipart upload, mkdir, move, trash); mesh-transport.ts is the production transport
      hooks/ lib/           shared hooks and pure TypeScript (content, ux helpers, time)
      theme/                the only CSS: tokens, base (input policy), scroll fades, primitives and a file per module
    dev/                    dev-only fixture transport, typed fixtures and the gallery the fidelity gate renders (never in the production bundle)
    types/                  API contracts per service (hath, yaad, chaavi, ghar, planner) + d3-force-3d.d.ts
  src-tauri/                Rust shell + logutil
  net/                      Tailscale CLI build for the desktop mesh
  visual/                   the visual loop (WKWebView snapshot tool, DOM checks, runner) and fidelity/, the gate that holds the app to the design
  Dockerfile                web container (dev Vite / production static): scheduled for removal with the browser build
```

### Rules the structure keeps (src/architecture.test.ts holds the mechanical ones)

- The window is chrome: text is not selectable unless it is marked `data-selectable` (content people read or copy) or is a text field. Select all selects the region under the pointer, never the interface.
- Every control gets its pointer, hover, focus and pressed state from `theme/base.css`; no component re-implements them.
- A right-click menu is offered only through `useContextActions`; each noun declares its actions once (`planActions`, `deviceActions`, `itemActions`, `taskActions`, `agentActions`) and the same list serves the context menu and any click menu.
- Escape and outside presses close only the topmost overlay, through `useDismiss`.
- Anything that appears or disappears after the first paint animates through the presets in `shared/motion`; no component writes a duration or easing.
- No scrollbar draws; a scrolling region (`className="scroll"`) fades the edge that has more content.
- The type scale is 11, 12, 13, 14, 15, 17, 20, 28, 34 px and radii are even.

## Config vs env

Mesh addresses are **constants** in `shared/api/constants.ts` — no URL env fallbacks. The desktop OS (window chrome) comes from `@tauri-apps/plugin-os`. Optional `THAALI_LOG_FILE` appends Rust JSON logs for Alloy (Tauri only).

Browser picture transport is an explicit per-device setting, `thaali.webTransport` in localStorage (`features/web/viewer/openSession.ts`): absent or `chunked` uses the chunked H.264 stream (measured best in-app, p50 24-27 ms) and `rtc-video` or `rtc-datachannel` selects WebRTC. There is no fallback between them and no settings screen for it yet; set it with `localStorage.setItem("thaali.webTransport", "rtc-video")` and reopen the tab.

Signing / release secrets live in `.env.github` for CI only — not application runtime.

## Local run

Prerequisites once: `npm install`, then `cd net && ./build-tailscale.sh && cd ..`.

### Desktop (Tauri)

```sh
npm run tauri dev
```

`device_get_location`: macOS asks for Always (`NSLocationAlwaysAndWhenInUseUsageDescription` in [src-tauri/Info.plist](src-tauri/Info.plist)); Windows uses WinRT Geolocator (coords + coarse civic address, no Maps API key).

### Visual loop

Every page can be loaded against typed fixtures instead of the mesh, and captured in the engine the desktop app uses (WKWebView on macOS).

```sh
npm run dev -- --config vite.visual.config.ts   # then open http://127.0.0.1:5174/hath?fixtures=asking
npm run visual -- --out /tmp/thaali-visual       # every page x scenario at 1440 wide, with DOM checks
npm run visual -- --out <dir> --pages hath,system --scenarios normal,asking --widths 900,1440,1920,1080x1920 --interact
npm run visual -- --out <dir> --flow fullscreen   # a tab in full screen (windowed window, under the title bar) on `web-local`: the page menu item, the tab in its slot, entering (bar up), at rest, the bar revealed, an address typed, and back (SNAP_DARK=1 for dark); the dev mock engine (`src/dev/mockEngine.ts`) draws the page where the native view would be
npm run visual -- --out <dir> --flow tabs         # one scoped scenario: the sidebar tab rows hovered, the pinned-away row and the tab tooltip card (SNAP_DARK=1 for dark); the dev server serves no hot-reload socket, so pages render, not the recovery screen
npm run visual -- --out <dir> --flow chaavi      # the scripted flows whose name starts with chaavi: browse, the new-item modal, the delete dialog
npm run visual -- --out <dir> --flow planner-widget   # the Planner tile's motion read from frames, its skeleton, failed tasks and the list advancing past a plan's end
npm run visual -- --out <dir> --flow disclosure       # every Expandable (sheet cards and rows, Chaavi folders, the Done fold, the gallery's states) with each caret's offset from its title's x-height centre read back in px (SNAP_DARK=1 for dark)
npm run visual -- --out <dir> --flow yaad-filter      # every Yaad kind chosen in turn: same canvas (no remount) and no node moved, read back at each step
npm run visual -- --out <dir> --flow yaad-kind        # Yaad's kind menu closed, open, narrowed to People, nothing matching and in a narrow window, the button and URL read back
npm run visual -- --out <dir> --flow system-footer    # the System tile's footer wide and narrow, a device pill hovered, the pills read back
npm run visual -- --out <dir> --flow join             # the plan card's Link row: a Zoom join_url (hovered, then right-clicked), a Teams call beside a room, a passcode written in the body; rows read back
npm run visual -- --out <dir> --flow plus             # the + menu in a thread and in Talk to Dadi, and the camera modal (a painted stream: live and shot; refused) (SNAP_DARK=1 for dark)
npm run visual -- --out <dir> --flow hath-sort        # the Hath list in tree order and sorted by each column, aria-sort and the first rows read back, and a click on State
npm run visual -- --out <dir> --flow helper-modal     # a browser and a terminal helper opened from System at 1440x900 and 1024x680, with the panel's size read back
npm run visual -- --out <dir> --flow message-menu     # a message's right-click menu on its text, a code block, a table, its time (no tooltip) and his bubble, rows read back
npm run visual -- --out <dir> --flow links            # chat links: sage text at rest, a line drawn left to right and the ink colour on hover and focus, wrapped over two lines, in a table, a box:// file link
npm run visual -- --out <dir> --flow reminders        # the popover's Reminders card: a one-shot and 24 repeating (five, then Show all), a repeating one opened, and an interval with a run limit and an end day opened
npm run visual -- --out <dir> --flow agent-menu       # the agent popover with no Stop anywhere, a helper opening its modal, the Reminders card; Stop from a Now card's menu with what follows (the row stopping, the note, a helper not halted); Last active on a working and an idle agent; the popover as tall as its content for a short agent and a long one
npm run visual -- --out <dir> --flow helper-stop      # the agent popover's helper row: no Stop button, its right-click menu with Stop task, then the ask under the row
npm run visual -- --out <dir> --flow tooltip          # the one tooltip: not yet at 300 ms, shown after the rest, the warm move, a double click then leaving (it must stay gone), a long link wrapping; each step reads back what shows (SNAP_DARK=1 for dark)
npm run visual -- --out <dir> --flow thread-work      # the thread's work: each finished block an inset Worked for pill (shut, hovered with its model-call and tool-call tooltip, opened in place at 1440 and 900, a failed one, a call opened), and the status pill above the composer hovered, opened onto the live thinking under scripted events, and shut; widths read back
npm run visual -- --out <dir> --flow thread-history   # pages of 24 units (`?threadUnits=24`): View more at the top, pressed, the older page merged in above and the reader's place read back before and after
npm run visual -- --out <dir> --flow newest           # the Newest button: a long thread opened (none), scrolled up by the reader (beside the chip), and after pressing it (back at the newest)
npm run visual -- --out <dir> --flow thread-rhythm    # the thread's spacing at 300 and 560 px: newest and middle, every gap between blocks and around each time row read back in px
npm run visual -- --out <dir> --flow thread-search    # search in a thread at 260, 300 and 560 px: closed, growing mid-motion, open (focus and width read back), matches, a current match stepped older and newer, No matches, closed by Escape, with the highlight counts read back (SNAP_DARK=1 for dark)
npm run visual -- --out <dir> --flow rail-idle        # the rail with 0, 1, 3 and 6 pinned at 300 px and 6 at 260 and 560 px (legacy frame names; no heading is expected)
npm run visual -- --out <dir> --flow ghar            # the Ghar page by tag: loaded, a tag opened onto its pebbles, the inspector, the tag and device menus, the tag dialog, narrow, long, many, loading, empty, offline, Ghar down, failed, stale, a refused command's toast, houses of 1, 2, 3, 6 and 12 tags at 1440 and 960 px, and the gallery's parts (every kind's glyph, each partial state); the summary line, each tag's switch reading and the pebble count read back (SNAP_DARK=1 for dark)
npm run visual -- --out <dir> --flow now              # the rail's Now grid: 0-12 tiles at 260, 300 and 560 px, long names, the reflow with a tile's position sampled per frame, hover, arrow-key focus, the menu and Stop's dialog (SNAP_DARK=1 for dark)
```

- `?fixtures=<scenario>` (dev server only) swaps the transport for `src/dev/fixtureTransport.ts`. Scenarios: `normal`, `loading` (requests never answer), `offline`, `connecting` (the join never settles: the onboarding gallery case `?gallery=onboarding.frame` shows the mark alone, one frame per link state and per platform title bar via `&link=connecting|failed|off|connected&os=macos|windows`; `--flow onboarding` captures them and prints PASS/FAIL), `blip` (connected, then the mesh drops after 4 s), `module-offline` (Ghar, Yaad and Chaavi answer 502), `errors` (every request fails), `empty`, `long` (long names, messages and paths), `many` (about 120 agents, 40 tasks, 1,800 memory nodes), `asking` (a helper task waiting on its agent), `planner-busy` (twelve plans today), `planner-done` (every task done), `planner-week` (a fuller week), `planner-free` (no plans today, only tasks), `planner-states` (every going x attended x time combination on one day: run with `clock=13:00`), `planner-edges` (all-day plans, plans crossing midnight both ways, long titles, attended, missed and declined plans, a video call), `planner-tasks-error` (only Yaad's task list fails), `tasks-error` (only Nas's task list fails), `errors-error` (only Nas's recent errors fail), `refused` (Ghar refuses every device command) and `ghar-stale` (Ghar's device list answers once and fails after, so the page keeps its last answer under the stale strip), and `ghar-1`, `ghar-2`, `ghar-3`, `ghar-6`, `ghar-12` (a house of that many tags, for the Ghar page's layout).
- `?threadUnits=<n>` (with `?fixtures=`) caps a thread page at n units (a message or an entry each), so "View more" and a work block spanning pages can be looked at.
- Fixture data is typed against `src/types` and the API client types, so a changed contract fails `tsc`. Strings take their length and shape from real responses read from the box; the committed fixtures are synthetic.
- A request no fixture route answers throws, so a missing fixture shows as a console error in the report. `window.__fixtures.emit(host, path, event)` pushes an event onto a fixture event stream (a toast, a live refetch).
- `visual/snap.swift` loads each URL in a WKWebView at a size, runs steps (click, hover, wait, screenshot, checks) and records console errors. `visual/checks.js` reports text clipped without an ellipsis or a title, flex children missing `min-w-0`, content spilling its box, elements past their parent, targets under 32 px, controls with no accessible name, text under WCAG contrast, percentage `max-height`s, nested scroll containers, interactive elements with no transition, and elements that mount with no motion after `__mountSince`.
- The output directory gets `shots/*.png` (2x), `results.json` and `report.md`. `--interact` also captures an expand at 120 ms and 640 ms and a hover.
- Limits: WKWebView snapshots do not render `backdrop-filter`, so glass blur (popovers, toasts, the sidebar) shows as plain translucency; judge glass legibility in the running app. The capture window sits on screen at 1% opacity because a hidden window stops animations. The mesh-only dialogs (onboarding, provisioning, forget device), the tray menu and live browser frames (the H.264 stream is not synthesized; the frame shows its caption) are not captured.

### Fidelity gate

The app is held to the Thaali design artifact rather than to a description of it. The design's generator (outside this repo) writes one plain-HTML reference page per case, a primitive in one state or a whole page board; the app renders the same case from `src/dev/gallery` (a primitive) or its own route (a page). The gate loads both in a WKWebView at 2x and compares them.

```sh
DESIGN_REF_DIR=<the generator's site/ directory> npm run fidelity -- --out <dir>
DESIGN_REF_DIR=<...> npm run fidelity -- --out <dir> --cases button.,toast.info
```

- `DESIGN_REF_DIR` is required: the generator's `site/` directory, which holds `gate/manifest.json`, `gate/<case>.html` and `fonts/`. The machine must be in a zone that follows America/New_York (the design pins it). Exits 1 when any case frame fails.
- A frame passes when no pixel differs by more than `channelTolerance` (2 of 255: the gradient animations differ by that much between two renders of the same CSS) and the element trees match: tag, own text, accessible attributes, box (x, y, width, height within `boxTolerance`) and every computed style in `visual/fidelity/hook.js`'s list, element by element, with `::before` and `::after` content. `ignoreProps` in `visual/fidelity/thresholds.json` lists what is excluded and why: `backdrop-filter` (the design's renders cannot draw glass, the app's cards blur) and `animation-name` (keyframe names are namespaced per codebase; the keyframes are compared by the frames below).
- A case may force `:hover`, `:active` and focus states (the gate copies those rules onto classes and puts the class on the element and its ancestors), add a class to start a transition (`toggle`), and name `times` in ms: the gate then seeks every running animation and transition to each time, deterministically, and compares a frame at each. Animations are otherwise finished (infinite ones held at their start) before a frame is taken.
- `--out` gets `report.md` and `report.json` (every case frame with its pixel diff, its DOM differences and console errors), `shots/` (design, app and heatmap images) and `failures/` (the design and app images of every failing frame). A page case's `appPath` is the app route (with its `?fixtures=` scenario) and `root` names the element to compare on each side (the pixel comparison covers only that element's rect, so a case that names the rail compares the rail and not the page around it; a page gets 5 s to load and settle, since four snapshot tools at once slow it); `__clock` in the URL pins `Date` on both sides to the instant the case names, and `__rail=<px>` saves the rail width a page case starts with.
- The gate is dev tooling like the visual loop: `visual/fidelity/` and `src/dev/gallery` are not in the production bundle.

### Container (Dockerfile)

| Target | Role |
| --- | --- |
| `dev` | Vite on `0.0.0.0:8080`; source bind-mounted by Nas with `node_modules` preserved |
| `production` | `npm run build`, then `serve` static `dist` on 8080 with SPA fallback |

```sh
docker build --target production -t thaali .
```

## CI / CD

Push once per batch. Every push to `main` queues a full run of its own (three platform legs on macOS, Windows and Linux runners; macOS queues for minutes), each in a concurrency group per commit, so none is replaced or cancelled by a later push, and a release promotes only when its run passes all three platforms and the feed check. A pull request's run is replaced by a newer push to it.

| Workflow | When | What |
| --- | --- | --- |
| `ci.yml` → `ci` | PR + push to `main` | `npm test`, Timeline tests again in `America/New_York` for daylight saving transitions, `npm run build` |
| `ci.yml` → `container` | PR + push to `main` | `docker build --target production` |
| `ci.yml` → `publish` | `main` after `container` | `ghcr.io/dadi-os/thaali:latest` + sha tag |
| `ci.yml` → `release-desktop` | `main` after `ci` | AppImage / DMG / NSIS (+ macOS `.app.tar.gz` for updater) → GitHub Release `thaali-<sha>`; SemVer `0.0.<run_number>`. Go modules for the Tailscale build are cached per OS, keyed on `net/build-tailscale.sh` (which pins `TS_VER`) |
| `ci.yml` → `release-updater-manifest` | `main` after all three `release-desktop` legs (each with its launch check) succeeded | `latest.json` on this run's pre-release (`.sig` files stay off the release). Each leg uploads to a pre-release that is not latest; re-running only a failed leg completes it. `promote-release` (after `verify-update-feed`) makes it latest, so a failed run leaves the previous good release as latest |
| `ci.yml` → `verify-update-feed` | `main` after `release-updater-manifest` | Release gate on a Linux runner (`scripts/verifyUpdateFeed.ts`): the published `latest.json` has this run's version, newer than the previous release, a `darwin-aarch64` entry, every URL answers 200 with the release asset's size, every signature verifies against the pubkey in `tauri.conf.json`, and the macOS bundle unpacks to an app reporting that version. Fails the run if not |

### Testing the update path

- Unit (`npm test`): `src/shared/desktop/menu.test.ts` (update words) and `src/shared/desktop/updateFeed.test.ts` (minisign verification, version compare, feed rules). The check, download and install run in Rust (`src-tauri/src/shell.rs`, 20 s bound on the feed, 10 min on the download) and only start from a click, the native menu or the recovery panel.
- Release gate: `verify-update-feed` above, on every release.
- Not covered: the real Tauri updater's `check()` and `downloadAndInstall` running inside an installed previous build, and the menu click itself. They need a signed previous build on a desktop session; the gate proves the feed and the artifacts the updater would consume.

## Logging / error codes

Rust `logutil` emits nas-contract JSON (`time` RFC3339, `level`, `service=thaali`, `msg`, optional `code`) to stdout and optional `THAALI_LOG_FILE`. Frontend uses `shared/lib/platform/log.ts` for the same shape. Thaali’s Log explorer queries Nas → Loki.

## Addressing

| Constant | Address |
| --- | --- |
| `YAAD` | `http://yaad.dadi` |
| `HATH` | `http://hath.dadi` |
| `NAS` | `http://nas.dadi` |
| `CHAAVI` | `http://chaavi.dadi` (`/v1` API) |
| `CHAAVI_VAULT` | `https://chaavi.dadi` (Bitwarden clients; mesh CA) |

Plain HTTP on the WireGuard mesh. No localhost fallback.

## Provisioning

On the box: `dadi devices add NAME` mints a Nas `POST /provision` setup code (add `--qr` to draw it as a QR). The bundle embeds the live LAN Headscale URL (`http://<lan>:8080`). New Tauri Thaali: paste the code (or scan it with the camera) on that LAN → connect to dadi. Credentials store in app data. Browser Thaali has no provisioning.

Upgrading from the app when it was named Hath: the bundle ID is now `com.dadi.thaali`, so its app data (credentials) starts empty; add this computer as a device again. The first connect boots out and deletes the old `com.dadi.hath.sysmesh` LaunchDaemon so only one `tailscaled` owns the TUN.

## Menus, recovery and version skew

The menu is one table, `src/shared/desktop/menu.json` (names, nesting, accelerators). Rust builds it (`menu.rs`); the page reads the same table for its chords, so a menu item and its shortcut run one handler. Native items (Check for Updates, Disconnect, Reload Dadi, Open Logs, Recovery Options, Quit, window and full screen) run in Rust and never depend on the page, the tunnel or the box. Every other item is enabled only while the page has registered a handler for it (`useMenuAction`), so none is dead. Windows has no menu bar: the same tree is the tray menu.

| Menu | Items |
| --- | --- |
| Dadi | About, Check for Updates… (with a status line under it), Settings… (System), Provision Client…, Disconnect from Dadi, Forget This Device…, Services, Hide, Hide Others, Show All, Quit |
| File | New Tab, New Workspace…, Open Location…, Close Tab (unloads a loaded tab; it never deletes), Close Window, Reopen Closed Tab, Print… |
| Edit (macOS) | Undo, Redo, Cut, Copy, Paste, Paste and Match Style, Delete, Select All, Find…, Emoji & Symbols, Start Dictation |
| View | Reload Page, Stop Loading, Zoom In, Zoom Out, Actual Size, Enter Full Screen, Enter Tab Full Screen (Cmd+Shift+F on macOS, Ctrl+Shift+F on Windows and Linux; reads Exit Tab Full Screen while it is on), Reload Dadi |
| Go | Home, Hath, Yaad, Planner, Chaavi, Ghar |
| Browser | Back, Forward, Pin/Unpin Tab, Copy Tab Address (Cmd+Shift+C on macOS, Ctrl+Shift+C on Windows and Linux: Dadi has no inspect-element binding, so the Chrome chord is free; with text selected in a field it copies that text instead, and a page field with a selection keeps its own copy), Move Tab to Workspace ▸, Site Permissions…, Next/Previous Tab, Select Tab ▸ (1 to 8, Last) |
| Agents | Talk to Dadi, Open Working Agent ▸, Return Control to Agent |
| Window | Minimize, Zoom, Show Dadi, Bring All to Front |
| Help | Keyboard Shortcuts…, Open Logs, Recovery Options… |

`menu.test.ts` checks that ids and accelerators are unique per platform, that every UI action has a handler in the page, that every native item is handled in `menu.rs`, and that the browser chords are among the chords a focused page hands back. Not offered because the app has no such capability: New Window, Duplicate Tab, Developer Tools and View Source, Clear Site Data, Hard Reload, Find Next/Previous.

Failure isolation: the sidebar, the page, the browser and the browser sidebar each have an error boundary with a Reload button, and a last one around the app opens the recovery panel in `index.html` (plain HTML, outside React: Check for Updates, Reload, Disconnect, Open Logs, Quit). The panel also opens when the app has not started in 30 s. Logs are `thaali.log` (and last run's `thaali.log.1`) in the machine-local data folder, `com.dadi.thaali/logs`.

Version skew: `shared/api/decode.ts` reads thread pages and the web tree at the boundary. An unknown work entry, tab state or tab place is shown as unsupported; an item or message that cannot be placed is left out; either one raises the strip "This version of Dadi is out of date. Update". A payload without its envelope throws a `ContractError` and does the same. Nas and Hath carry no contract version today, so decoding is the only signal.

## Window, menus and background

Closing the window hides it; the app keeps running so this device stays online for Hath's `device_*` tools, and the webview is never suspended while hidden (`backgroundThrottling: "disabled"`, macOS 14+). Reopen it from the Dock on macOS, the tray on Windows, or by launching dadi again (single-instance). Quit (Cmd/Ctrl+Q) exits the app; the system `tailscaled` stays connected either way, so `*.dadi` and `ssh os.dadi` keep working. Only Leave mesh (Dadi menu or tray) takes this device off dadi.

macOS and Linux get the dadi menu bar (Edit is macOS-only); Windows, which has no menu bar, gets the notification-area tray.

## Transport / the dadi network

Service data stays fresh from event streams, not timers: Hath's `/events` refetches agents, reminders, the thread and open work (`useEvents`), and each service in `LIVE_SOURCES` (`shared/hooks/useLiveQueries.ts`; Yaad, Chaavi, Ghar and Nas) has its stream say `changed`, which refetches the queries under its keys, with a refetch on every reopen and when the window becomes visible again since the streams have no replay. Chaavi and Ghar are followed the same way, and Nas announces only its browser and terminal lists; the System page's status, clients and logs, a busy agent's activity and the live terminal capture are live readings and still poll. All network calls go through a `Transport` (`shared/api/`). Tauri loads `MeshTransport` (dynamic import); the dev server's `?fixtures=` mode loads the fixture transport for the visual loop, and any other start outside Tauri fails loudly. Media the webview loads itself (file previews) takes its URL from `Transport.mediaUrl` (the `/@host` proxy under Tauri). Nas's H.264 browser stream is read through `Transport.openStream` (Tauri's HTTP client, so it never queues behind the webview's per-host connection limit) by `features/agents/browserStream.ts`: one watched connection per browser and profile shared by every view with it (960 px at 5 fps to watch, 1280 px at 30 fps in the expanded view), split into frames by `features/agents/h264.ts`, decoded with WebCodecs (macOS and Windows webviews; Linux WebKitGTK may not decode it, and then the preview shows the error) and drawn on canvases, reconnecting on a logged, bounded backoff when it errors, ends or stalls.

While joined and on AC power, macOS holds a `PreventUserIdleSystemSleep` assertion (`src-tauri/src/power.rs`, started in `mesh_start`, dropped in `mesh_stop`), so idle sleep does not drop the tunnel. A watcher thread follows the IOKit power-source notification: the hold is released on battery and taken again when AC returns (logged as `sleep_hold_released_battery` / `sleep_hold_taken_ac`; a desktop Mac counts as AC). The display may still sleep and a closed lid still sleeps the computer. A failed assertion is logged as `sleep_assertion_failed` and the join still succeeds. Other platforms hold nothing. tailscaled's log (`sysmesh/tailscaled.log`) is non-verbose and, when a start script runs as root, a log over 5 MiB moves to `tailscaled.log.1` (replacing any older one).

Lifecycle (Tauri):

- Onboarding (`features/onboarding/`, stages in `stage.ts`) covers the rail and pages on the field bloom (`shared/layout/FieldBloom.tsx`) until this device is on dadi, with one દાદી (`shared/layout/Wordmark.tsx`) laid out once at its largest size that glides and scales between stages and never re-lays out. Launch → the wordmark breathes while the saved code is read (an unreadable `credentials.json` is retried quietly)
- Unprovisioned → દાદી resolves cluster by cluster, then the glass paste card (Join dadi, a dashed setup-code field, Join; paste anywhere also joins), with Scan the code instead for the camera; a join that fails returns to the card with its error
- Provisioned → launch shows the breathing mark and tries to join (`startAttempt` in `contexts/connection.ts`: tries with a short growing wait for 20 s). If that runs out the link reads `failed`, and a power button ("Connect to dadi") appears with Forget this device under the mark; so does a remembered power-off. Pressing power starts a fresh attempt (the mark breathes again). There is no error card. The wordmark is also a plain button (VoiceOver "Reconnect to dadi", no visible hint) that cuts an attempt short and re-runs it with `refresh`: a path tailscaled still calls Running is taken down and up again on its saved login, which also happens whenever the health watch finds Hath unreachable. Reduced motion holds the field still and skips the resolve, breath and glide
- Connected → app UI, with a power button ("Power off dadi") in the title bar on the side opposite the window controls (right on macOS, left on Windows and Linux; `?os=macos|windows|linux` on the dev server shows each). It powers off: the mesh disconnects, the mark screen returns with the power button and Forget, and the off state is remembered across launches (`thaali.powerOff` in localStorage); a failed attempt is never remembered, so the next launch tries again. The tray's Disconnect from dadi is the secondary route. One store (`LinkState`: connected, connecting, failed, off; `publishLink` and `LinkDriver` in `contexts/connection.ts`) holds it, so another way of reaching dadi (a system VPN) can drive it later
- Power on starts bundled `tailscaled` (TUN + MagicDNS `--accept-dns`) against the provisioned Headscale control URL — same model as the Nas host node `os`. Thaali reaches `*.dadi` through a local `/@host` proxy that queries MagicDNS (`100.100.100.100`) so Compose `/etc/hosts` loopbacks cannot hijack service names. On macOS, join also writes `/etc/resolver/dadi` → `100.100.100.100` so Terminal `ssh user@os.dadi` uses MagicDNS (libc will not). macOS prompts for admin (osascript); Linux uses `pkexec`/`sudo`; Windows elevates via UAC for Wintun.
- Forget, power off and refresh all use `tailscale down` through thaali's own socket; no administrator password
- Forget this device (Dadi menu on macOS/Linux, the tray on Windows, and the mark screen when joining failed or dadi is off; always confirmed) → `mesh_forget`: `tailscale down` through thaali's own socket, the proxy stops and `credentials.json` is deleted, so onboarding asks for a fresh setup code. It never runs `tailscale logout`, which asks the control server and fails for a node the box already deleted; the next join's `up --force-reauth --reset` replaces the old identity. A `down` that fails is shown on the confirmation and nothing is cleared.

The title bar's notice reads Reconnecting to dadi… while the mesh reconnects,.

Connect on desktop is device-wide: after join, a normal terminal `ssh user@os.dadi` works.

### Desktop success check

**macOS / Windows / Linux** (the Connect button → `tailscaled` TUN):

1. Fresh Thaali → provision → Connect (approve admin / UAC / polkit once if prompted).
2. MagicDNS works: `ping os.dadi` (or `ping os.dadi` from PowerShell / `Get-Command` DNS resolve).
3. `ssh user@os.dadi` from a terminal while Thaali is connected.
4. Thaali header ONLINE against mesh services; Leave mesh → SSH to `os.dadi` fails again.

**Windows notes:** CI bundles `tailscale.exe`, `tailscaled.exe`, and `wintun.dll`. First join triggers UAC so Wintun can create the adapter.

### Desktop system mesh binaries

```sh
cd net && ./build-tailscale.sh          # host platform → src-tauri/bin/<target>/
cd net && ./build-tailscale.sh all      # all desktop targets (CI)
```

Pin is `TS_VER` (default `v1.82.0`). Required before `tauri build` / `tauri dev` on desktop.

## Capabilities

What the desktop app does today, read from the code (paths are from the repository root). States: L loading, E empty, O dadi unreachable, M module down (service answers 502), X error with Retry, S stale last answer kept with a Retry banner, - not applicable. Counts: 135 capabilities across 16 surfaces; every `nas`/`hath`/`yaad`/`chaavi`/`ghar`/`planner` call is in `shared/api/`.

### Shell

| Capability | What the user can do | Where in code | Backend / API | States |
| --- | --- | --- | --- | --- |
| Title bar | Drag the window by a 40 px glass strip; click the dadi wordmark to go Home; Windows and Linux double-click toggles maximize | `src/shared/layout/shell/TitleBar.tsx` | none | - |
| Window controls (Windows/Linux) | Minimize, maximize/restore, close; macOS keeps native traffic lights (Overlay title bar) | `src/shared/layout/shell/WindowControls.tsx`, `src/shared/desktop/window.ts` | Tauri window API | - |
| Warning lights | A light beside the wordmark for each thing wrong with dadi itself (reconnecting, a live stream that keeps dropping, chats not refreshing, browser changes waiting, sign-ins not syncing, an update downloading or failed, notifications refused), put out when it recovers; a light opens its detail and log | `src/shared/layout/shell/StatusLights.tsx`, `src/contexts/health.ts` | transport state, event streams, `shell-update` | - |
| Routing | Routes /, /hath, /yaad, /planner, /system, /chaavi, /ghar; /timeline and /calendar redirect to /planner, /logs to /system, unknown paths to / | `src/App.tsx` | none | - |
| Per-page error boundary | A render failure shows the thrown message with Retry inside that page; the rail and title bar keep working; page changes rise in | `src/shared/layout/shell/AppShell.tsx`, `src/shared/states/ErrorBoundary.tsx` | none | X |
| Page frame with side panel | A page's side panel (Yaad node sheet, Ghar inspector) docks beside the main column above 800 px and floats as a drawer below it; Esc or an outside press closes the drawer | `src/shared/layout/Page.tsx` | none | - |
| Page header | Back control to Home, page title, one meta line, trailing actions | `src/shared/layout/shell/PageHeader.tsx` | none | - |
| Module states | Every page and tile says unreachable, service down (service host and status), failed (with request id and Retry), empty, or stale (Showing what X reported N ago, Retry) | `src/shared/states/ModuleState.tsx`, `src/shared/hooks/useModuleState.ts`, `src/features/home/notice.ts` | all | O M X E S |
| Live refresh from event streams | Pages update with no manual refresh: Hath events and each module stream refetch the active queries; streams reopen with backoff (1 s doubling to 30 s) and refetch on reconnect and on window return | `src/shared/hooks/useEvents.ts`, `src/shared/hooks/useLiveQueries.ts` | Hath GET /events; Yaad GET /events; Chaavi GET /v1/events; Ghar GET /changes; Nas GET /events | O X |
| Failed-action toast | Any failed mutation toasts Action failed with the real error, folded per message | `src/App.tsx` | any mutation | X |
| Open Talk to Dadi | Press Cmd/Ctrl+K anywhere to open the router dock | `src/shared/layout/shell/AppShell.tsx`, `src/contexts/dock.ts` | none | - |

### Onboarding / connection

| Capability | What the user can do | Where in code | Backend / API | States |
| --- | --- | --- | --- | --- |
| Launch gate | Until this device is on dadi, onboarding covers the rail and page under the title bar; an unreadable saved setup code is retried quietly | `src/features/onboarding/index.tsx`, `src/contexts/connection.ts` | Tauri mesh_load_credentials | L X |
| Paste a setup code | Wordmark resolves, then a Join dadi card takes a pasted setup code (paste anywhere also joins); a failed join returns to the card with the real error | `src/features/onboarding/index.tsx`, `src/features/onboarding/stage.ts` | Tauri mesh_save_credentials, mesh_start | X |
| Scan the setup code | Scan the box's QR with the camera (jsQR), with retry and cancel | `src/features/onboarding/QrScanner.tsx` | getUserMedia | X |
| Joining dadi | Provisioned device: tries to join at launch; on failure or after a power-off a power button and Forget appear; the title bar's power button powers off, remembered across launches; the wordmark button asks for a fresh attempt | `src/features/onboarding/index.tsx`, `src/contexts/connection.ts`, `src/shared/layout/shell/PowerButton.tsx` | Tauri mesh_start (tailscaled) | L X |
| Forget this device | Confirmed removal of saved credentials; offered under the mark when joining failed or dadi is off, and from the Dadi menu / tray | `src/features/onboarding/ForgetDevice.tsx` | Tauri mesh_forget | X |
| Provision client | Name a new device and mint a single-use setup code shown as branded QR and text, with Copy | `src/features/onboarding/ProvisionOverlay.tsx`, `src/features/system/ProvisionDevice.tsx` | Nas POST /provision | X |
| Leave mesh | Disconnect from Dadi (Dadi menu, native, or the recovery panel): the mesh goes down (bounded at 5 s), power-off is remembered and the page reloads onto the connect screen | `src-tauri/src/shell.rs` (`shell_disconnect`), `src-tauri/src/menu.rs` | Tauri mesh_stop | - |

### Home

| Capability | What the user can do | Where in code | Backend / API | States |
| --- | --- | --- | --- | --- |
| Tile grid | Six tiles (Hath, Yaad, Planner, Ghar, Chaavi, System): 4 x 4 on a wide page, 2 x 3 when the page container is 951 px or narrower, five rows in portrait; each tile measures itself and draws as many rows as fit; a click opens its page; tiles rise in 60 ms apart | `src/pages/HomePage.tsx`, `src/features/home/Tile.tsx`, `src/shared/theme/tokens.css` | none | L E O M X |
| Agent presence | An agent is identified by its name alone (Hath still sends an `icon`; Thaali ignores it). Every agent shows what Hath says it is doing: working, waiting, stopped or idle from `presence`, never derived here. Working agents show their live activity (`Reading piazza.com`, else `Working`) on their pinned row's tooltip and in the rail's rows, in the Hath list's Now column and under a hovered graph node; the rail knows only working, waiting and idle (a stopped agent reads as idle there). No surface shows the agent's live thinking (`agent_thought` is the thread's run row); what it did reads from its runs in the thread; the thread pill stays `working` or `waiting`. | `src/contexts/presence.ts`, `src/features/chat/work/NameStatus.tsx`, `src/features/chat/now.ts`, `src/features/agents/agentState.ts`, `src/features/agents/sheet/facts.ts` | Hath GET /agents (`presence`), SSE `agent_presence` | L E O X |
| Hath tile | See the active agents as a live graph with a N working / M agents summary; click a node for the agent popover | `src/features/agents/HathTile.tsx` | Hath GET /agents (+ SSE) | L E O X |
| Yaad tile | See counts of People, Places, Plans, Tasks (click opens /yaad?kind=) and the most-used memories | `src/features/memory/YaadTile.tsx` | Yaad POST /graph, GET /counts | L E O M X |
| Planner tile | Answers now, next and due at a glance with nothing behind a control: a lead (the plan on now with time left and a line that fills continuously, the free stretch to the next plan, Up next before the first, Done for today with a recap, or Nothing planned), the all-day titles, the next few plans with Free gaps of 30 min or more, the plan that just ended receding (attended, didn't attend, declined), and a Due block (past due, today's open tasks, N of M done today, all done, or tasks failed to load). The tile's height decides how much of each shows (`fitWidget`); the Planner page holds the rest. Right-click a plan for its actions, a due task to tick it or message its agent | `src/features/planner/PlannerWidget.tsx`, `src/features/planner/widget.ts`, `src/shared/theme/home.css` | Yaad POST /planner/plans, POST /planner/tasks, PUT /planner/tasks/done | L E O M X |
| Ghar tile | See a card per tag with lights on of total; tap a card or light to switch it; header summary N of M on; right-click a light or tag card for its actions | `src/features/ghar/GharTile.tsx` | Ghar GET /devices, POST /devices/:id/command | L E O M X |
| Chaavi tile | See the vault's folder tree with counts and item-type pills; says Vault unconfigured when Chaavi has no account | `src/features/chaavi/ChaaviTile.tsx` | Chaavi GET /health, GET /v1/items, GET /v1/folders | L E O M X |
| System tile | See which modules answer, CPU/memory/GPU/disk meters, helper tasks (click opens the live view) and, in the footer, only the devices online on dadi, each a pill with a sage network glyph and its name (hover: its addresses), or "No devices online"; offline and waiting devices are not listed here | `src/features/system/SystemTile.tsx` | Nas GET /status, /clients, /tasks (polled) | L E O M X |

### Planner

| Capability | What the user can do | Where in code | Backend / API | States |
| --- | --- | --- | --- | --- |
| Day / Week / Month views | Switch with the segmented control or d / w / m; Today button; Previous/Next or Left/Right arrows; title shows the range; views glide in the direction of travel; URL holds view and date | `src/pages/PlannerPage.tsx` | Yaad POST /planner/plans | L E O M X S |
| Day timeline | Timed plans on an hour grid with now line, free gaps, overlap lanes and an all-day band. Day view opens at now: on today the now line sits a third of the way down (held inside the day), instantly on opening and gently when moving to today, once per shown day, so a scroll the person makes is never undone; another day opens at the hour before its first plan. No Now ↓/↑ jump control (Ankur: no Now-down-arrow on the day view) | `src/features/planner/DayView.tsx`, `src/features/planner/TimeGrid.tsx`, `src/features/planner/AllDayBand.tsx`, `src/features/planner/layout.ts` | Yaad POST /planner/plans | L E X |
| Day rail | Now and Up next cards for today beside (or under) the timeline | `src/features/planner/DayRail.tsx` | Yaad POST /planner/plans | L |
| Week view | Seven columns with day bubbles carrying open-task dot and count, overlap lanes with +N, multi-day bars; click a bubble to open the day | `src/features/planner/WeekView.tsx`, `src/features/planner/WeekBlock.tsx`, `src/features/planner/weekLayout.ts` | Yaad POST /planner/plans, POST /planner/tasks | L X |
| Month view | Month grid with up to 3 plans per tile, +N more (opens a day card), a task badge per day (count, past-due dot, all-done check); click a day to open Day | `src/features/planner/MonthView.tsx`, `src/features/planner/DayCard.tsx` | Yaad POST /planner/plans, POST /planner/tasks | L X |
| Checklist | Day's tasks grouped Past due / Open / Done; tick a task or take the tick back (optimistic, rolled back on failure); completion moment | `src/features/planner/Checklist.tsx`, `src/features/planner/tasks.ts`, `src/features/planner/useTaskTick.ts` | Yaad PUT /planner/tasks/done | L E O M X |
| Plan popover | Click a plan: situation, when, where (click copies the address), link, passcode, course, kept by, going, attended, notes; actions inline | `src/features/planner/PlanCard.tsx`, `src/features/planner/useDetailsPopover.tsx`, `src/features/planner/CopyValue.tsx` | none (data from plans) | - |
| Task popover | Click a task: situation chip, opens, closes, course, kept by, last confirmed, notes; Mark done, Message agent, Show in Yaad | `src/features/planner/TaskCard.tsx` | Yaad PUT /planner/tasks/done | - |
| Join video call | A plan's call is Yaad's `join_url` when it has one (a normalized https link; any host, named by its service or "Video call"), else a link of a known service (Meet, Zoom, Teams, Webex, Whereby, FaceTime and others) found in the place's address or title, the body or the notes. In the plan card it is a Link row like Where: the video glyph and the platform's name ("Zoom", "Microsoft Teams", "Video call"), an inline sage link sized to its words, whose tooltip shows the full address; a click or Return opens it, and right-click offers Open link and Copy link. The address is opened and copied exactly as given (a Zoom `pwd` kept). When the address carries no `pwd` but the plan's title, place, body or notes write a numeric passcode ("Passcode: 482913"), a Passcode row shows it and copies it on click. The Day rail's Up next offers Join Zoom instead of Directions for a call; week blocks and timeline blocks keep only the small video glyph | `src/features/planner/meeting.ts`, `src/features/planner/JoinLink.tsx`, `src/features/planner/CopyValue.tsx`, `src/features/planner/PlanCard.tsx`, `src/features/planner/DayRail.tsx` | opener / clipboard; Yaad `join_url` (optional until Yaad serves it) | X |
| Attended | Answer Were you there? (Attended / Didn't attend / clear) once a plan has ended (a plan with no end, once it has begun; never an all-day plan), whatever was said of going; optimistic with rollback and a toast | `src/features/planner/attended.ts`, `src/features/planner/PlanCard.tsx` | Yaad PUT /planner/plans/attended | X |
| Going / Not going | Answer Going / Not going until a plan ends (a plan with no end stays answerable); the same tap clears it; written straight to Yaad, optimistic with rollback and a toast (409 plan_ended when Yaad has the plan over), refetched after; tells no agent and never changes attended | `src/features/planner/rsvp.ts`, `src/features/planner/PlanCard.tsx`, `src/features/planner/planActions.ts` | Yaad PUT /planner/plans/rsvp | X |
| Plan right-click / actions | Going, Not going (until it ends) or Attended, Didn't attend (after), Join call, Copy link, Message agent, Show in Yaad, Plan details (one list serves right-click and popover) | `src/features/planner/planActions.ts` | Yaad PUT /planner/plans/rsvp, PUT /planner/plans/attended | - |
| Task right-click actions | Mark done / Take back done, Message agent | `src/features/planner/taskActions.tsx` | Yaad PUT /planner/tasks/done | - |
| Someday board | Modal of tasks with no close date and plans with a day but no end, repeats folded, search, keyboard moves between cards, Schedule... with S | `src/features/planner/Someday.tsx`, `src/features/planner/SomedayCard.tsx`, `src/features/planner/somedayBoard.ts` | Yaad POST /planner/tasks {someday}, POST /planner/plans | L E O X |
| Drag to ask | Drag a Someday card onto one of seven day tiles (or pick Schedule... then a tile or another date) to message the keeping agent Please schedule X for DAY; duplicate asks within 10 min are blocked | `src/features/planner/somedayDrag.ts`, `src/features/planner/SomedayDock.tsx`, `src/features/planner/somedayAsk.ts` | Hath POST /messages | X |
| Window timezone/clock | Day boundaries use the device zone; the clock refreshes every 30 s and when the window returns | `src/pages/PlannerPage.tsx`, `src/features/planner/zones.ts` | none | - |

Plan looks (`src/features/planner/planLook.ts`, drawn on Day blocks, Week blocks, the Home widget's lines and the plan card's chip; frames: `npm run visual -- --out <dir> --flow rsvp` on the `planner-states` scenario). The attended answer wins when there is one, then going, then the clock. Setting one never changes the other.

| Going | Attended | Past | Now | Later |
| --- | --- | --- | --- | --- |
| unanswered | unanswered | bright, dashed edge asking for attendance | bright, accent rim and progress line (no wash) | bright |
| yes | unanswered | quiet grey (muted text, no shadow) | same as above | bright |
| no | unanswered | voided: grey, diagonal hatching, dashed edge, "Not going" | same | same |
| any | yes | green tint, check, "Attended" | n/a | n/a |
| yes or unanswered | no | red tint, "Didn't attend" | n/a | n/a |
| no | no | voided (hatched), "Didn't attend" | n/a | n/a |

Attended is asked only after the plan ends and going only until it ends, so an attended answer on a plan that is now or later does not arise.

### Wake-cause line (Thaali and Khisso)

A block's cause line sits directly above its status pill, centred, 12 pt ghost ink, one line, and nowhere else: never under the pill, never inside it, never above something else. It reads as the header of the work it started. One rule for every cause (`wakeOf` / `wakeHeader` in `src/features/chat/work/wake.ts`, drawn in `src/features/chat/thread/index.tsx`):

| What woke the block | Where it is read | Line above the pill |
| --- | --- | --- |
| Ankur's own message, directly above the block | the item above is a message from Ankur | none (the message is the cause) |
| A reminder | the block's first entry is a message of kind `reminder` | the reminder's trimmed title, or "Reminder" without one |
| Another agent's message | the first entry is a message with a `from_agent_id` | "Woken by <agent id>" |
| One of Hath's reports | the first entry is a message of kind `helper_result`, `tool_result`, `watch` or `failure` | "Helper reported", "Tool result", "Wait timed out", or "Stopped: <reason>" in a muted red (the same quiet line, no card, badge or toast); the report's whole text is the first row inside the block |
| Its first entries are on an older page (first entry's `ord` is not 0) | not known yet | none, until the older page loads |
| Consecutive wakes (a block directly under another block, or under the agent's own message) | each block is read on its own | each block carries its own line above its own pill |

The cause is read from the block's first entry only, and Ankur's message wins over any entry. Before this rule a reminder read above the pill and an agent or Hath wake read under it, so the same kind of line flipped sides. Frames: `npm run visual -- --out <dir> --flow wake` (fixtures `?wake=1`).

### Chat / threads

| Capability | What the user can do | Where in code | Backend / API | States |
| --- | --- | --- | --- | --- |
| Conversation rail | Resizable (260-560 px, arrow keys, double-click reset, width kept between launches): search, then the pinned group while anything is unread (only agents with an unread message; one row each, with its unread count in a bubble on the right), then every other agent in one list under no heading, working and waiting agents included, newest message first (by name on a tie, so a row never moves as an agent starts or finishes); a working or waiting agent keeps its place and carries the dots mark in a slot before its name (the name slides right as the slot opens; also on a pinned row; reduced motion: no slide, working a static pass and waiting parked) and its activity or what it waits on (`presence`, same words as the status pill) in place of its last message, an idle one its last message; there are no day headings, since each row's time says when it last wrote (today's time, Yesterday, else the day) (full name, time and the last message, the name and message in one text size, the name semibold). An agent is pinned or in the list, never both | `src/features/chat/index.tsx`, `src/features/chat/list.tsx`, `src/features/chat/ResizeHandle.tsx`, `src/shared/components/Thread/ConversationRow.tsx` | Hath GET /threads (+ 30 s refresh, SSE message) | L E X |
| Pinned rows | Under the search, a row for each agent Ankur has an unread message from (the pinned group: newest message first, by name on a tie; working or waiting does not pin): its full name (wraps, never cut) with the status slot before it while it works or waits, and a bubble on the right edge holding the unread count (1 to 99, then 99+). The pin is driven by the unread count alone. What the agent is doing (`presence.activity`, or what it waits on) is the row's tooltip; the screen reader hears name, status and count. The group is there only while something is unread: an agent pins itself as a reply arrives and unpins back into its place once read; with nothing unread the rail is the plain list. Click or Enter opens the thread; the group is one Tab stop and Up, Down, Home and End move between rows; right-click, the context-menu key or Shift+F10 opens the row's menu; reduced motion moves at once | `src/features/chat/NowGrid.tsx`, `src/features/chat/now.ts`, `src/features/chat/work/NameStatus.tsx` | Hath GET /threads (unread), GET /agents (`presence`), SSE `agent_presence`, `thread_read` | E X |
| Search agents | Filter Now and the list by name; Esc clears, Enter opens a lone match | `src/features/chat/list.tsx` | none | E |
| Open a thread | History loads the last 200 messages, shown 40 at a time with Show N earlier; opens on the newest; live rows animate in; floating header shows the agent's name and opens its details | `src/features/chat/thread/index.tsx`, `src/shared/components/Thread/ThreadHeader.tsx` | Hath GET /agents/:id/messages (+ 30 s refresh) | L E X |
| Markdown messages | CommonMark+GFM, KaTeX math, Shiki code fences, Mermaid diagrams; http(s) and box:// links read as sage text at rest (no underline, fill, chip or border; the favicon or file glyph faint and grey before it, the same hovered or focused: the icon is never recoloured) and, hovered or keyboard-focused, a thin sage line is drawn under them from left to right over 280 ms while the text turns to the ink colour (white in dark, the dark gray in light) over 160 ms, the line being the element's own background so nothing reflows, one per line when a link wraps, instantly under reduced motion and on touch (no hover; focus shows it); right-click keeps its menu; http(s) links open in the system browser; single-dollar math is off so prices stay text | `src/shared/components/Markdown/index.tsx`, `src/shared/components/Markdown/ChatLink.tsx` | opener | - |
| box:// file links | A box:// link shows the file icon and name, opens the Files explorer at that path, and shows File removed when the path is gone | `src/shared/components/Files/FileLink.tsx`, `src/shared/lib/content/boxLink.ts` | Nas GET /fs/stat | X |
| Send to an agent | Enter sends, Shift+Enter adds a line; a message stays pending, can be retried or removed when it fails, and a failed send copies its text and toasts | `src/features/chat/index.tsx`, `src/features/chat/sendFailure.ts`, `src/shared/components/Thread/Message.tsx` | Hath POST /messages | X |
| Thread rhythm | Messages sit at one even rhythm: every block (his bubble with its time under it, an agent message) is `--thread-gap` (20 px) from the one before. An agent message opens with its time (no name, no time under it); after another agent message that time sits on a 1 px line fading to the right (`--thread-line`, at most 320 px) midway between the two, the same gap above and below; two agent one-liners (one short paragraph, at most 80 characters) under 2 minutes apart use `--thread-gap-tight` (12 px) both sides. Never a line above the first agent message after his bubble or after the last. The flow `thread-rhythm` reads every gap back in px | `src/features/chat/thread/rhythm.ts`, `src/features/chat/thread/index.tsx`, `src/shared/components/Thread/Message.tsx`, `src/shared/theme/index.css`, `src/shared/theme/tokens.css` | none | - |
| Search in a thread | One living control: the magnifier at the right of the thread header (or Cmd/Ctrl+F) grows in place leftwards over the header into the search field in 260 ms on the disclosure's ease, its glyph riding the leading edge to become the field's icon, the glass thickening as it grows, while the name bubble fades and slides aside (below a 380 px header Back steps aside too, so the words keep room); the field takes the focus at once and the count, older, newer and close fade in inside the same capsule; Escape or close runs the same motion back and returns the focus to the magnifier (`aria-expanded`); nothing under the header moves, and reduced motion is instant: live, case-insensitive matches across his bubbles and the agent's Markdown (bold, lists, code, links, tables) are washed in sage without rewriting the rendered text (CSS Custom Highlight API), the current one stronger; it opens on the newest match, Enter goes to the next older and Shift+Enter (or the arrows) to the next newer, wrapping; N of M or No matches is announced politely; the current match glides to the middle of the pane (at once under reduced motion); every loaded message is drawn while searching and stays drawn after; Escape or close clears it. Works in the narrow and wide rail; a webview without the highlight API counts and scrolls but does not paint (logged once as `thread_search_no_highlight`) | `src/features/chat/thread/search.ts`, `src/features/chat/thread/SearchBar.tsx` (the field's contents), `src/shared/components/Thread/ThreadHeader.tsx` (the capsule), `src/features/chat/index.tsx` | none | E |
| Reply via right-click | Right-click a message (agent's or his, or Shift+F10 on it): Reply (quotes it above the composer, drop or Esc), Copy text (as it reads) and Copy markdown (its source). Inside a code block Copy code comes first (that block's exact source, no fences or language); inside a table Copy table comes first (tab-separated text plus its HTML, so it pastes into a spreadsheet or a document); selected text adds Copy selection above all. There are no copy buttons on code blocks (the hover-revealed one is gone) or tables, and a message's time has no tooltip and is never selected by a right-click, so nothing copies it. Click a quote to jump to the original | `src/shared/components/Thread/actions.ts` (messageActions), `src/shared/components/Thread/Message.tsx`, `src/shared/components/Markdown/index.tsx`, `src/shared/interaction/contextMenu.ts`, `src/shared/desktop/clipboard.ts` (copyRich), `src/shared/components/Thread/Quote.tsx`, `src/shared/components/Thread/replyQuote.ts`, `src/contexts/reply.ts` | none | - |
| Attachments | The + in a thread's composer and in Talk to Dadi opens a menu (never a picker by itself), in Khisso's order: Take a photo (the device's camera in a centred modal: live view, shutter, Retake or Use photo; the camera stops on every exit; a refused, missing or busy camera says so with Try again), Upload from this device… (the file picker), Link from box… (the Files explorer in pick mode at this month's Inbox, inserting box:// links). Photos and files, and pasted or dropped ones, upload to this month's Inbox on send and are sent as box:// links; a long paste becomes a text file. Khisso also has Photos (the photo library), which a Mac has no separate picker for | `src/shared/components/Thread/actions.ts` (attachActions), `src/shared/components/Thread/Composer.tsx`, `src/features/chat/Dock.tsx`, `src/shared/components/Thread/CameraModal.tsx`, `src/features/chat/inbox.ts`, `src/shared/lib/content/attachments.ts` | Nas POST /fs/upload, GET /fs/list | X |
| Drafts | Each thread (and the dock) keeps its unsent text between switches | `src/contexts/drafts.ts` | none | - |
| Status pill | One pill for working and waiting (WorkPill.md is the spec Khisso ports): a glass capsule over the composer whose dots flow while the agent works and glide to rest (parked) while it waits, the word changing working / waiting (it fades in; same width) and nothing else; waiting is never a separate pill or view. Open (press; Escape or an outside press closes), it grows up into a card whose top is pinned and whose body scrolls under it: the pinned top says Now with Hath's activity sentence while working, or Waiting on with each agent or helper on its own row (name, then its page and status), and the time in the state at its right; the body (entries, thoughts, calls) is the same working or waiting, and a waiting agent keeps the block it ended with in the pill, not the thread, until it stops. The wake-cause line sits directly above it, as above its block in the thread. When the agent stops the pill leaves and its block lands in the thread, rewriting "working" into "Worked for ..." (deleted from the end, then typed; plain text with reduced motion). It never names a tool. The same dots mark a working agent's corner badge on the rail row and tile, parked for a waiting one | `src/features/chat/ActivityChip.tsx`, `src/features/chat/work/WorkPill.tsx`, `src/features/chat/work/StatusDetail.tsx`, `src/features/chat/work/ProcessingMark.tsx`, `src/features/chat/work/Retype.tsx` | Hath presence, GET /agents/:id/thread | - |
| Scroll to newest | As Khisso: a plain round glass button with a down chevron (32 px, the status pill's height) floats beside the pill in one centred row above the composer, so the two never overlap and neither moves the composer. It shows only once the reader has scrolled the thread themselves (wheel, keys, the scroll bar; never on opening it, a search or a quote jump) to more than one screen above the newest message, and leaves under 0.9 of one; it fades and scales in and out in 160 ms (at once under reduced motion); hidden while searching. A click or Enter scrolls smoothly to the newest message (at once under reduced motion) and the thread sticks to the bottom again, also while the agent is still writing; its tooltip says Newest. No unread count, as Khisso shows none | `src/features/chat/ThreadFloat.tsx`, `src/features/chat/index.tsx` | none | - |
| Tool glyphs | In the conversation list rows, a quiet browser and/or terminal icon after the name only while one of the agent's browser or terminal tasks is working, asking or paused (`sessions.tasks` from Hath, via `toolsInUse`); fades and scales in and out (instant under Reduce Motion), tooltip "Using the browser" / "Using the terminal", not clickable; the name truncates before the glyphs, which never push the unread bubble or time | `src/shared/components/Thread/ToolGlyphs.tsx` | Hath GET /agents `sessions` | - |
| Tabs and terminals in the status pill | After the live pill's word, a stack of bare icons for every browser tab and terminal the open agent holds, working (full ink) or idle (faint), most recently steered in front and the rest tucked behind it, four at most then "+N"; pointing at it or tabbing in spreads it into buttons that open the tab (as a `tab://` link does) or the terminal's modal, each with its name and state in a tooltip; a reorder glides like a carousel. The open card lists them all under the status and links what its lines point at: files (explorer), agents (thread), helpers (tab or terminal), fetched pages. Spec in `WorkPill.md`; `npm run visual -- --out <dir> --flow pill-stack` (SNAP_DARK=1 for dark) | `src/features/chat/work/ToolStack.tsx`, `ToolList.tsx`, `links.ts`, `WorkLinkView.tsx`, `src/features/agents/sessions.ts` (`agentTools`, `toolStack`) | Hath GET /agents `sessions`; Nas GET /web/tree (+ events) | - |
| Talk to Dadi dock | Compose to the router with attachments; Cmd/Ctrl+K opens it, Esc closes; refuses a second send while the router runs and keeps the draft | `src/features/chat/Dock.tsx`, `src/contexts/dock.ts` | Hath POST /router, GET /router, SSE router_* | X |
| Unread and read marks | An agent with unread replies is in Now with N unread on its tile; the open thread is marked read while the window is visible; right-click Mark as read (a thread not yet opened reads its newest message first) | `src/features/chat/useMarkRead.ts`, `src/shared/components/Thread/actions.ts` | Hath POST /agents/:id/read, SSE thread_read | X |
| Conversation right-click | On a pinned row or a rail row: Open thread, Agent details (the agent popover beside it), Open in Hath, Mark as read (only while unread), Stop agent (while it works or waits; asks in a centred dialog: Ends its work and its helper tasks, and lists helpers it could not halt), Copy agent name | `src/shared/components/Thread/actions.ts`, `src/features/chat/list.tsx` | Hath POST /agents/:id/read, GET /agents/:id/messages, POST /agents/:id/stop | X |
| Native message notification | Window not focused: a Hath `notification` event (Hath's rule for an agent message) raises an OS notification | `src/shared/desktop/notify.ts`, `src/shared/hooks/useEvents.ts` | Hath SSE notification | X |
| Empty and starter | An agent with no messages with Ankur shows the empty state alone: its name, spawn time and starter prompts. Work the agent did for itself is not drawn above "No messages yet", and "View more" never shows with nothing to expand; while it works, the status pill sits above the composer as in any thread. Empty thread offers starter prompts; no conversations says Talk to Dadi to start one | `src/features/chat/thread/ThreadEmpty.tsx`, `src/features/chat/list.tsx` | none | E |

### Agents (Hath)

| Capability | What the user can do | Where in code | Backend / API | States |
| --- | --- | --- | --- | --- |
| Graph view | Active agents as a ring-per-depth graph with state colour, labels (roots only past 40 agents); Enter/Space picks | `src/pages/HathPage.tsx`, `src/features/agents/AgentGraph2D.tsx`, `src/features/agents/graph2d.ts` | Hath GET /agents (+ SSE) | L E O X S |
| List view | Tree list with state, activity, helper tasks and last-active time. Every column head sorts (a button with `aria-sort` and the shared caret, shown on the sorted column and hinted on hover): a click takes its first direction (names and activity A to Z, state working, waiting, idle, stopped, helpers most first, last active newest first), the next the other, the third back to the tree; ties fall back to the name so rows do not trade places; the sort is in the URL (`sort=state`, `sort=-active`); while the pointer is over the rows a live change does not reorder them under it, and the rows glide into place once it leaves. No filter chips: sorting by State puts the working agents first, and search narrows by name | `src/features/agents/AgentList.tsx`, `src/features/agents/agentSort.ts`, `src/pages/HathPage.tsx` | Hath GET /agents | L E X |
| Search and filter | Search names/ids (Esc clears, Enter picks); All / Working / Waiting / Idle pills with counts dim the rest; legend under the graph; URL holds agent, view, filter, q | `src/pages/HathPage.tsx`, `src/features/agents/search.ts`, `src/features/agents/agentState.ts` | none | E |
| Agent popover | Click an agent: its name and Open thread centred and pinned (the popover never goes under the title bar, and scrolls inside), then the same short facts for every agent: Reports to (a link, when it has a parent), Last active and Created. Last active is read from the agent's newest thread page with one message (`GET /agents/:id/thread?limit=1`, read again on `work_changed` and thread messages): Working now while it works, else the later of when its latest work ended and its newest message to Ankur ("42m ago"), Never with neither (presence has no time while idle); a bar while it loads and "Could not read" when the read fails (the agent record's `updated_at` moves only when the agent is changed, so it is not used); then helper tasks, reminders and the charter. No Stop (Ankur: Stop is a list-level right-click, never in the popover) and no run history (Ankur: no run history in the popover; runs live in the thread) | `src/features/agents/AgentPopover.tsx`, `src/features/agents/sheet/index.tsx`, `src/features/agents/sheet/Panel.tsx`, `src/features/agents/sheet/facts.ts` | Hath GET /agents/:id | L X |
| Agent work in the thread | The thread is the agent's history as Hath serves it (`GET /agents/:id/thread`, docs/thread-api.md), in pages of units (a message or an entry each), newest first: its messages with Ankur, and after each the work the agent did before the next one as one status pill centred there, with no time of its own: the same capsule as the live pill above the composer (soft glass, 13 px medium, a small filled bolt) "Worked for 3 min · 6 tool calls · 264k tokens" (Hath's active time, gaps left out; its tool calls, `yield` left out; every token its calls processed), or "Failed after 40s" in the error tone. Hovering it tells the tokens, then plainly "N model calls" and "N tool calls". Pressing it grows the same pill out to the sides and down to the column's width (width and radius over 280 ms, its content fading in behind; at once under reduced motion; the geometry and motion are specified once in `src/features/chat/work/WorkPill.md`), no dropdown: its entries on the thread's own left edge, its words, each tool call a row of its name and what it acts on that opens flat to its input and result (a cut-short result fetches in full; right-click copies), and "Work stopped on an error" where it failed. Enter or Space opens it, Escape closes it. What the agent thought is not inside the pill: each turn's thinking sits at the thread's root in time order above the block's pill, indented less than messages, on a sage rule, cut to three lines with Read more that opens it in place. What reached the agent outside the thread (another agent's message, a reminder, Hath's notice) is a quiet labelled row in the block ("statement-helper sent a message", "Reminder", "Hath's notice"), shut by default with its character count, its text on demand in the quietest ink, so a helper's long draft never reads as the agent's own words or its reply. A block whose earlier entries are on an older page is still one block with its whole summary; opening it reads older pages in place (five on its own, then a "Show earlier steps" button; `?longBlock=<n>` fixture). Entries come with the block, so nothing loads when it opens, and no skeleton shows. A block that spans pages shows the entries held; "View more" at the top of the thread reads the next page (`before=next_before`) and merges it by key (a message its seq, a block its id, an entry its block and ord), keeping the reader's place; a refetched newest page that lacks the newest unit held drops what is held (`features/chat/work/history.ts`). The running block is not drawn in the thread: the status pill above the composer carries it (`working`, with the flowing dots; `waiting` is a still pill). Hovering the pill tells the block's usage; pressing it grows it out to the sides and up into everything the agent is thinking and doing now, live (the call in flight's whole thinking from `agent_thought`, seeded from the running block's `in_flight` on each read, and its entries as they land), following the newest line unless the reader scrolled up; Escape or another press closes it; when the agent stops, the pill leaves the composer and lands in the thread as its Worked for pill (it travels from its place to the block's slot, the face crossing over; off screen the block fades in; instant under reduced motion). Opening or closing a block keeps its row where it was while it moves; then, opened, it is scrolled smoothly into view only if it ends below the fold. One set of rules (`thread/follow.ts`) moves the pane: it follows the bottom only within 48 px of it or after Newest, never moves while the reader is scrolled up, and resumes at the bottom | `src/features/chat/work/` (WorkPill, flight.ts, WorkButton, WorkBody, WorkEntries, UsageBreakdown, history.ts, useThread.ts, thread.ts), `src/features/chat/ActivityChip.tsx` (the status pill), `src/features/chat/thread/index.tsx`, `src/features/chat/thread/follow.ts`, `src/shared/hooks/useEvents.ts` (workLive), `src/shared/lib/thought.ts` | Hath GET /agents/:id/thread, /logs/:log_id; SSE message, work_changed, agent_thought, agent_presence | L E X |
| Helper tasks | List the agent's browser/terminal tasks: only the active ones while any is active, else the idle ones, never asleep or stopped, no toggle; no card at all when none is active or idle; a click (or Open live view) closes the popover first and then opens the helper modal, so they never stack, and the modal takes the focus (handing it back to what opened it on close, while that is still there); no Stop button in the rows: right-click (or the context-menu key, or Shift+F10 on the focused row) offers Open live view, Copy task id and, while it can still be stopped, Stop task, which asks under the row (Stop / Keep) first; a terminal helper's modal keeps its own Pause, Resume and Stop; a browser run has no modal, its tab opens in the page region | `src/features/agents/sheet/HelperTasks.tsx`, `src/shared/components/Task/TaskRow.tsx` | Nas GET /tasks; Hath POST /agents/:id/sessions/:task/halt | L X |
| Stop agent | Right-click (or Shift+F10 on) an agent where agents are listed, a Now card or a rail row, while it works or waits: Stop agent asks in a centred dialog, then the row reads Stopping… and a quiet note says "Stopped <name>"; a toast says which helpers could not be halted, or why the stop failed (those two stay until dismissed: the toast's `persistent` option, used nowhere else) | `src/features/chat/list.tsx`, `src/shared/components/Thread/actions.ts` | Hath POST /agents/:id/stop | X |
| Reminders | One concept (Ankur: one concept, Reminders; no routines): an agent's own later run, one-shot or repeating. The popover's Reminders N card lists the active ones next run first, the first five then Show all N; each row a repeat glyph when it repeats, its title (else its note's first line) and "in 4h · Tue 8:00 PM · Daily 9:20 AM, 1:10 PM, 7:40 PM" (or Weekdays 8:00 AM, Every 20 min, 3 runs, until Dec 20, Once; the end day is short, with its year only when it is not this year's). Opened: the next run, how it repeats (its run limit and end day included), when it last ran and how many times, when it was set, and its whole note. Right-click (or Shift+F10): Copy note and Cancel reminder (Stop repeating for a repeating one), which asks once in the open card; there is no Cancel button and no editor (a change is a message to the agent). Read again on every popover open, on `schedules_changed` and on each of the agent's runs starting or ending | `src/features/agents/sheet/ReminderRow.tsx`, `src/features/agents/sheet/reminders.ts`, `src/features/agents/actions.ts` (reminderActions), `src/features/agents/sheet/Panel.tsx` | Hath GET /agents/:id/reminders, DELETE /reminders/:id, SSE schedules_changed | L X |
| Charter | Read the agent's charter (size in tokens) in an expandable | `src/features/agents/sheet/Charter.tsx` | Hath GET /agents/:id | - |
| Agent right-click | Open thread, Show details, Copy name, Copy id | `src/features/agents/actions.ts` | none | - |
| Pause / Resume / Stop task | Menu on the takeover header: Pause, Resume, Stop task (confirmed, ends the task and tells its agent) | `src/features/agents/takeover/menu.ts`, `src/features/agents/takeover/TaskFrame.tsx` | Nas POST /tasks/:kind/:id/pause, /resume, /stop | X |
| Browser run tab | A helper's browser run works in an agent tab (1h life, `driving` on the tab while it works). Opening a run, a task row or an agent-mode row shows the tab in the page region beside the sidebar, the same surface and look as Ankur's own tabs: fitted to width with black bars, zoom and pan client-side, no modal. While a helper works, hovering the page grays it and shows an interrupt sign (`POST /tasks/browser/:run/interrupt`); with none working the tab is interactive. Owner, helper instruction, last use and expiry are in the row's tooltip | `src/features/web/viewer/`, `src/features/web/sidebar/rows.tsx`, `src/features/agents/takeover/openTask.ts` | Nas /web/tabs/:id/stream, input; POST /tasks/browser/:run/interrupt | L X |
| Terminal takeover modal | Read a helper's terminal output; after Takeover type into it (keys sent to the pane); Return hands back the commands run | `src/features/agents/takeover/TerminalModal.tsx`, `src/features/agents/takeover/TerminalPane.tsx`, `src/features/agents/takeover/terminalKeys.ts`, `src/features/agents/terminalCapture.ts` | Nas GET /terminals/:id/capture, POST /terminals/:id/keys | L X |
| Takeover shortcut and frame | Cmd/Ctrl+. leaves, or returns while in control; the modal stays through its exit animation; a control ring marks the page or pane | `src/features/agents/takeover/TaskFrame.tsx`, `src/features/agents/takeover/index.tsx`, `src/contexts/takeover.ts` | Nas GET /tasks | - |
| Task previews | Browser/terminal preview scaled to its frame (ScaledFrame at 16:9 or 80x12); whole frame is the button; shown in the pin, popover and System | `src/shared/components/Task/TaskPreview.tsx`, `src/shared/components/Task/TaskView.tsx`, `src/shared/ui/ScaledFrame.tsx` | Nas GET /browsers/:id/stream | L |
| Task rows | One row per helper task: id, owner, status, age, purpose, where it is; asking shows the agent's question; asleep rows are inert | `src/shared/components/Task/TaskRow.tsx`, `src/shared/components/Task/TaskStatus.tsx` | Nas GET /tasks | - |
| Retired agents | Inactive agents are filtered out of the graph, list and tile; there is no view of them | `src/pages/HathPage.tsx`, `src/features/agents/HathTile.tsx` | Hath GET /agents | - |

### Files

| Capability | What the user can do | Where in code | Backend / API | States |
| --- | --- | --- | --- | --- |
| File explorer modal | Open the box at any path from a box:// link or the composer picker; a missing path opens its nearest parent with a note | `src/shared/components/Files/FileModal.tsx`, `src/shared/components/Files/FileModalHost.tsx`, `src/contexts/files.ts` | Nas GET /fs/list, /fs/stat | L O M X |
| Folder tree and breadcrumb | Folder tree (collapses behind a toggle when narrow), breadcrumb with arrow keys, name filter | `src/shared/components/Files/Explorer/Explorer.tsx`, `src/shared/components/Files/Explorer/FolderTree.tsx`, `src/shared/ui/Breadcrumb.tsx` | Nas GET /fs/list | L E |
| File list | Sortable by name/modified/size, multi-select, arrows, Enter opens, Backspace goes up, Space previews, Cmd/Ctrl+C copies links, drop files from the device to upload | `src/shared/components/Files/Explorer/FileList.tsx`, `src/shared/components/Files/Explorer/listing.ts` | Nas GET /fs/list, POST /fs/upload | E X |
| File actions | Open, Copy link, Copy path, Download to this device, Rename, Move to..., New folder, Move to trash (right-click and menu button) | `src/shared/components/Files/fileActions.ts`, `src/shared/components/Files/Explorer/MovePicker.tsx` | Nas POST /fs/move, /fs/mkdir, /fs/trash, GET /fs/raw | X |
| Viewer | Opens nearly any file, each kind loading only when first opened and with no network: syntax-coloured code with line numbers and copy, Markdown rendered or source, Jupyter notebooks, images (svg, ico, heic and avif where the web view draws them), video and audio (web view player, range-streamed), PDF (pdf.js, so it reads the same on every OS), Word (docx-preview, no script runs), spreadsheets xlsx, xls, ods, csv and tsv (SheetJS: read-only grid, sheet tabs, sticky header, virtualised, 25 MB and 100,000-row caps said aloud), PowerPoint slides (pptx-preview), zip, tar and gzip listings (fflate, nothing extracted); every state, failures and unsupported formats included, names its reason and offers Open with default app, Download and Copy | `src/shared/components/Files/FilePreview.tsx`, `src/shared/components/Files/viewers/` | Nas GET /fs/raw | L X |
| Pick mode | From the composer, select files/folders and Insert links | `src/shared/components/Files/FileModal.tsx`, `src/features/chat/inbox.ts` | Nas GET /fs/list | - |

### Yaad (memory)

| Capability | What the user can do | Where in code | Backend / API | States |
| --- | --- | --- | --- | --- |
| Memory graph | 3D force graph of every node and edge; click focuses a node with its links; a kind menu beside the search (Everything, People, Places, Memories, Plans, Tasks, each with its count and a check on the one shown; the button says the kind, its glyph sage while it narrows, and folds to the glyph in a narrow window) and the search fade the rest and fly to a lone match, saying Nothing matches when nothing does; the kind is only a look on the built map: choosing one never reads the graph again, rebuilds the simulation or moves a node (the menu is the shared MenuSelect, the same as the logs' services; the kind is kept in the URL by replacing the history entry outside the router, so it never makes a new location) | `src/pages/YaadPage.tsx`, `src/shared/overlay/MenuSelect.tsx`, `src/features/memory/MemoryGraph3D.tsx`, `src/shared/components/Graph/` | Yaad POST /graph, GET /counts (+ SSE) | L E O M X S |
| Node sheet | Docked sheet: kind, body, Coming up, Remembered, Connections with edge types, Usage figures; Message the keeping agent | `src/features/memory/NodeSheet.tsx` | Yaad POST /graph | - |

### Chaavi (vault)

| Capability | What the user can do | Where in code | Backend / API | States |
| --- | --- | --- | --- | --- |
| Vault browse | Folder pane (All items, Favorites, per-type, folders, No folder), searchable item list with an icon by item type, star, passkey and one-time-code glyphs | `src/pages/ChaaviPage.tsx`, `src/features/chaavi/FolderPane.tsx`, `src/features/chaavi/ItemList.tsx`, `src/features/chaavi/siteIcon.ts` | Chaavi GET /v1/items, /v1/folders, /icons/:domain/icon.png | L E O M X |
| Vault unconfigured | Says Vault unconfigured with the dadi keys set instruction | `src/pages/ChaaviPage.tsx` | Chaavi GET /health | E |
| Item detail | Fields per type (login, note, card, bank account, identity, SSH key, driver's license, passport), custom fields, breadcrumb of its folder, open website | `src/features/chaavi/ItemDetail.tsx` | Chaavi POST /v1/items/:id/reveal | L X |
| Copy and reveal secrets | Reveal or copy a secret after an OS owner check (Touch ID / Hello / polkit); copied secrets clear from the clipboard after 30 s | `src/features/chaavi/ItemDetail.tsx`, `src/features/chaavi/clipboard.ts`, `src/shared/desktop/owner.ts` | Chaavi POST /v1/items/:id/reveal; Tauri owner_authenticate | X |
| One-time code (TOTP) | Show the current code with a countdown ring, refresh at expiry, copy | `src/features/chaavi/ItemDetail.tsx` | Chaavi POST /v1/items/:id/totp | L X |
| Create / edit item | Modal with fields per type, websites with match type, custom fields (text, hidden, boolean, linked), generate a 20-character password | `src/features/chaavi/ItemModal.tsx`, `src/features/chaavi/draft.ts` | Chaavi POST /v1/items, PATCH /v1/items/:id, POST /v1/generate | X |
| Delete item | Confirm, moves to the vault trash on every device | `src/pages/ChaaviPage.tsx` | Chaavi DELETE /v1/items/:id | X |
| Favorite | Star toggle from detail or right-click | `src/features/chaavi/actions.ts` | Chaavi PATCH /v1/items/:id | X |
| Folders | Add (nested), rename (subtree), delete (items move to No folder), all from the folder's right-click menu (or the context-menu key / Shift+F10 on the focused row; long-press on Khisso), no hover buttons | `src/features/chaavi/FolderPane.tsx`, `src/features/chaavi/folders.ts` | Chaavi POST/PATCH/DELETE /v1/folders | X |
| Drag item to folder | Drag a row onto Favorites, a folder or No folder | `src/features/chaavi/drag.ts`, `src/features/chaavi/ItemList.tsx` | Chaavi PATCH /v1/items/:id | X |
| Item right-click | Open, Edit, Favorite, Copy name/username/website, Delete | `src/features/chaavi/actions.ts` | none | - |

### Ghar (home)

| Capability | What the user can do | Where in code | Backend / API | States |
| --- | --- | --- | --- | --- |
| The house by tag | Header says how many lights are on, where (the narrowest tags that hold them) and how many devices are unreachable; one card per tag, widest first, with its partial state (3 of 5 on), its devices as small glass pebbles and the lit lights' brightness; a tag opens onto its devices as a grid of pebbles (the kind's glyph, the light's own colour, brightness as a ring, a dashed ring when unreachable); devices with no tag are an Untagged group; the cards fill the page (few tags: every card open on its devices at the largest pebbles that fit, 72 to 176 px, with each lit light's own brightness slider from 128 px; many tags: rows that open); the device in the inspector has the selected wash on its cell; `?tag=` opens a tag and `?device=` the inspector | `src/pages/GharPage.tsx`, `src/features/ghar/TagGroup.tsx`, `src/features/ghar/Pebble.tsx`, `src/features/ghar/model.ts` | Ghar GET /devices (+ /changes) | L E O M X S |
| Switch | Switch a device (press its pebble) or a whole tag (its switch, which also reads mixed); set a tag's brightness; All off while a light is on; a command or write Ghar refuses is an error toast naming the device or the write | `src/pages/GharPage.tsx`, `src/features/ghar/useHouse.ts`, `src/features/ghar/model.ts` | Ghar POST /devices/:id/command | X |
| Inspector | Rename, power, Brightness, Colour temperature, Hue, Saturation, colour presets, cover Position and open/stop/close, thermostat heat setpoint, occupancy reading, tags checklist | `src/features/ghar/Inspector.tsx`, `src/features/ghar/controls.tsx` | Ghar PATCH /devices/:id, POST /devices/:id/command | X |
| Tags | New tag from chosen devices, rename, add devices, delete a tag (devices stay), remove a device from a tag; Turn all on/off | `src/features/ghar/TagGroup.tsx`, `src/features/ghar/TagDevicesDialog.tsx`, `src/features/ghar/tagActions.ts` | Ghar POST /tags, PATCH/DELETE /tags/:id, POST/DELETE /tags/:id/devices | X |
| Identify | Flash a device to find it | `src/features/ghar/deviceActions.ts` | Ghar POST /devices/:id/identify | X |
| Pair a device | Add a device with a setup code, optional Wi-Fi credentials and tags, over the network or through this computer's Bluetooth radio | `src/features/ghar/PairingSheet.tsx`, `src/features/ghar/radio.ts` | Ghar POST /commission, GET /commission/:id, /radio/*; Tauri radio_* | X |
| Device right-click | Open, Turn on/off, Identify, Rename, Remove from tag | `src/features/ghar/deviceActions.ts` | none | - |

### System

| Capability | What the user can do | Where in code | Backend / API | States |
| --- | --- | --- | --- | --- |
| Health | Headline healthy or N services need attention, uptime, ring meters for CPU, memory, GPU and each disk | `src/pages/SystemPage.tsx`, `src/features/system/HealthCard.tsx` | Nas GET /status (polled) | L O X S |
| Services | Service chips (Healthy / Offline); click filters the logs to that service | `src/pages/SystemPage.tsx` | Nas GET /status | L |
| Drives | Each volume with usage | `src/pages/SystemPage.tsx` | Nas GET /status | L |
| Devices on dadi | Nodes with online / waiting / offline state | `src/pages/SystemPage.tsx` | Nas GET /clients (polled) | L O X |
| Helper tasks | Every browser and terminal task with filter chips, asking first; click opens the takeover | `src/features/system/TasksBlock.tsx`, `src/features/system/taskList.ts` | Nas GET /tasks (+ SSE) | L E X |
| Recent errors | Last hour's error lines as cards (service, status, cause, request) that open the line in the logs | `src/features/system/ErrorsBlock.tsx`, `src/features/logs/errorCards.ts` | Nas GET /logs | L E X |
| Log explorer | Time range 1h/6h/24h, message filter, service menu, severity pills with counts, lines open to the whole record, right-click copy line / request id / filter to service; URL service, q, at | `src/features/logs/LogsCard.tsx`, `src/features/logs/logLines.ts`, `src/features/logs/actions.ts` | Nas GET /logs, /logs/services; Hath GET /agents/:id/logs/:log_id | L E O X |

### Notifications / overlays

| Capability | What the user can do | Where in code | Backend / API | States |
| --- | --- | --- | --- | --- |
| Toasts | Top-right stack of the content area (tone info/ok/error, module mark), repeats fold into a count, hover or focus holds the timer, click goes to the chat, log line, device, planner or router dock; buttons such as Retry. A toast never takes room from the page: while a local page is shown the same stack is drawn in an overlay view above it (`src/shared/desktop/layers.ts` routes a layer by whether its rectangle meets the page view), and any popover, menu, tooltip or modal of the app that meets the page view is covered by a snapshot of the page that stands in for it while the view is hidden (`browser_snapshot`; sound keeps playing, the picture is still). Questions are not toasts (see Prompts) | `src/contexts/toasts.ts`, `src/shared/layout/shell/Toaster.tsx`, `src/shared/overlay/Toast.tsx` | none | - |
| Prompts | A question asked in place under the address bar: save this login (Save / Not now / Never for this site, gone as Not now after 20 s, held during tab full screen), a site's permission request (Allow / Block, stays until answered), and the address of a pinned tab that is not running (an editable line with Confirm; Escape or a press elsewhere cancels). Over a running page it is an overlay view of its own | `src/contexts/prompts.ts`, `src/shared/layout/shell/PromptHost.tsx`, `src/shared/overlay/PromptCard.tsx` | none | - |
| Page downloads | The download button in the address bar, for a tab on this device (opens the file's folder) and one on the box (opens it in Files); it shows the one in flight and turns red on a failure. No toast | `src/features/web/local/store.ts`, `src/features/web/viewer/chrome.tsx` | engine events, `tab_download` | - |
| Undo | Cmd/Ctrl+Z takes back the newest reversible action: check off, Going / Attended, browser tab pin, move, close, delete, workspace order and rename, pinned address, vault star, move and folder rename, file rename, move and trash. From a focused local page too, when nothing in the page is being typed in and the page did not take the key (`page_keys.js`) | `src/contexts/undo.ts`, `src/shared/interaction/undoKeys.ts` | the same writes, inverted | X |
| Tooltips | One tooltip for the whole window: every `title` becomes the target's `data-tip` as it is set (so WebKit never draws its own, which could show late after the pointer left), and rich ones (a URL, an address, Copied) register through `Tooltip`. It shows after a 520 ms rest (100 ms when moving along neighbours within 300 ms), only if the pointer is still on the target; leaving, a click or double click (quiet until the pointer leaves and returns), scrolling, Escape, the window losing focus or the target leaving the page close it; touch never shows one; keyboard focus shows it only when focus-visible; a label shown in full shows none. Translucent glass with a sage hairline, 12.5 px ink, wrapping within 260 px, 8 px from its target and below the title bar; fades in with a 3 px rise over 180 ms and out over 110 ms, fade only under reduced motion | `src/shared/interaction/tooltip.ts`, `src/shared/overlay/Tooltip.tsx` | none | - |
| Modals and dialogs | One centred modal frame with frosting scrim for dialogs, confirms and previews; Esc closes only the top overlay | `src/shared/overlay/Modal.tsx`, `src/shared/overlay/Dialog.tsx`, `src/shared/overlay/ConfirmDialog.tsx`, `src/shared/overlay/PreviewModal.tsx`, `src/shared/interaction/dismiss.ts` | none | - |
| Popovers and menus | Anchored popovers with placement, one menu surface for click and right-click, arrow-key navigation, shortcut labels | `src/shared/overlay/Menu.tsx`, `src/shared/overlay/AnchoredMenu.tsx`, `src/shared/overlay/Popover/index.tsx` | none | - |

### Keyboard / context menus

| Capability | What the user can do | Where in code | Backend / API | States |
| --- | --- | --- | --- | --- |
| Global shortcuts | Cmd/Ctrl+K (Talk to Dadi), Cmd/Ctrl+F (search the open thread), Cmd/Ctrl+. (takeover leave/return), Cmd/Ctrl+Q (quit, menu), planner d/w/m/t and Left/Right (not while typing) | `src/shared/interaction/shortcuts.ts`, `src/shared/layout/shell/AppShell.tsx`, `src/pages/PlannerPage.tsx` | none | - |
| One context menu | Right-click opens the nouns' action list; native menu never shows; text fields get Cut/Copy/Paste/Select all; selected text gets Copy | `src/shared/interaction/contextMenu.ts`, `src/shared/overlay/ContextMenuHost.tsx` | none | - |
| Selection scope | Window chrome is not selectable; data-selectable regions are; Cmd/Ctrl+A selects the region under the pointer | `src/shared/interaction/selection.ts` | none | - |

### Desktop (Tauri)

| Capability | What the user can do | Where in code | Backend / API | States |
| --- | --- | --- | --- | --- |
| Close to background | Closing hides the window; reopen from Dock (macOS), tray (Windows) or launching again (single instance); a window hidden 20 min reloads to free memory | `src-tauri/src/lib.rs` | none | - |
| Menu bar and tray | Native menu built in Rust from `src/shared/desktop/menu.json` (see Menus); Windows gets the same tree in the tray; unread dot on the tray mark | `src-tauri/src/menu.rs`, `src/shared/desktop/menu.ts`, `src/shared/desktop/useDesktopMenu.ts`, `src/shared/desktop/trayMark.ts` | Hath GET /agents | - |
| Auto-update | Check for Updates… runs natively and shows its result on the menu itself (checking, up to date, downloading %, failed with the reason), then installs and restarts (user-initiated) | `src-tauri/src/shell.rs`, `src/shared/desktop/useDesktopUpdate.ts` | GitHub releases latest.json | X |
| Mesh and sleep assertion | Bundled tailscaled joins dadi; macOS holds an idle-sleep assertion while joined and on AC power | `src-tauri/src/net.rs`, `src-tauri/src/sysmesh.rs`, `src-tauri/src/meshproxy.rs`, `src-tauri/src/power.rs` | Tauri mesh_* | X |
| Device tools for agents | This computer answers Hath's device_get_info / battery / location / network and reports presence | `src/shared/desktop/useDeviceRemote.ts`, `src/shared/desktop/deviceCommands.ts`, `src-tauri/src/device.rs` | Hath POST /devices/presence, POST /devices/commands/:id/result, GET /events (device_command) | X |
| Native services | Clipboard, open links in the system browser, save to Downloads, OS notifications, owner check | `src/shared/desktop/clipboard.ts`, `src/shared/desktop/open.ts`, `src/shared/desktop/download.ts`, `src/shared/desktop/notify.ts`, `src/shared/desktop/owner.ts` | Tauri plugins | X |
| Bluetooth radio | This computer acts as Ghar's Bluetooth radio for pairing | `src/features/ghar/radio.ts`, `src-tauri/src/radio.rs` | Ghar /radio/*; Tauri radio_* | X |

### Theme / motion / accessibility

| Capability | What the user can do | Where in code | Backend / API | States |
| --- | --- | --- | --- | --- |
| Light and dark | Follows the OS scheme (tokens swap; Shiki, Mermaid and 3D scenes re-read tokens); no in-app switch | `src/shared/theme/tokens.css`, `src/shared/hooks/useThemeTokens.ts` | none | - |
| Reduced motion | MotionConfig reducedMotion=user plus per-component checks and CSS media rules | `src/main.tsx`, `src/shared/theme/primitives.css` | none | - |
| Motion presets | All durations, easings, springs (the Now grid's reflow spring among them) and enter/exit shapes come from one module | `src/shared/motion/index.ts` | none | - |
| Keyboard focus ring | Focus ring draws only after keyboard input | `src/shared/interaction/modality.ts` | none | - |
| Accessible names and live regions | Controls carry aria-labels, status regions and roles; the harness fails controls with no accessible name and low contrast | `visual/checks.js` | none | - |

### Dev harness / tests

| Capability | What the user can do | Where in code | Backend / API | States |
| --- | --- | --- | --- | --- |
| Visual loop | npm run visual captures every page x scenario x width in WKWebView with DOM checks and scripted flows; `--prod` runs it against a minified, code-split build, and the `gallery-code-*` pages fail the run if a viewer shows its error text | `visual/run.mjs`, `visual/snap.swift`, `visual/checks.js` | typed fixtures | - |
| Fixtures | ?fixtures=<scenario> swaps the transport for typed fixtures (normal, loading, offline, connecting, blip, module-offline, errors, empty, long, many, asking, planner-busy, planner-done, planner-week, planner-free, planner-edges, planner-tasks-error, tasks-error, errors-error) | `src/dev/fixtureTransport.ts`, `src/dev/fixtures/` | none | - |
| Fidelity gate | npm run fidelity compares app and design frames pixel- and DOM-wise | `visual/fidelity/run.mjs`, `visual/fidelity/compare.mjs` | none | - |
| Parity script | npm run parity fails when an API call the baseline made is no longer made, unless listed in approved drops | `scripts/parity.mjs`, `scripts/parity-approved-drops.json` | none | - |
| Behavior tests | Vitest suite plus architecture rules (context menu, keys, dismiss, Tauri reach, link dragging) | `src/architecture.test.ts`, `src/behavior.test.ts` | none | - |

### Not supported (by design or yet)

| Area | Gap | Verified in |
| --- | --- | --- |
| Theme | No in-app light/dark switch: the scheme follows the OS only | shared/theme/tokens.css (prefers-color-scheme only), shared/hooks/useThemeTokens.ts |
| Desktop | No autostart, deep-link or global-shortcut plugin: the app starts only when launched and has no URL scheme or system-wide hotkey | src-tauri/Cargo.toml, package.json plugin lists |
| Desktop | The idle-sleep assertion is macOS only; Windows and Linux hold none | src-tauri/src/power.rs |
| Desktop | A native notification is raised only while the window is unfocused: for Hath `notification` events about messages, and for any toast (agent error, routing failure and plan heads-up events, and failures) | shared/hooks/useEvents.ts, shared/desktop/toastDelivery.ts |
| Desktop | The browser build has no onboarding, tray, updater or mesh; it is scheduled for removal | shared/api/index.ts (usingMesh), Dockerfile |
| Planner | Plans and tasks cannot be created, edited or deleted here; the only writes are task done and plan attended, everything else is a message to the keeping agent | shared/api/planner/index.ts |
| Chat | Only the last 200 messages of a thread load; older ones cannot be reached | features/chat/constants.ts (HISTORY_LOG_LIMIT), features/chat/thread/index.tsx |
| Chat | No search across threads (the rail searches agent names; a thread searches its own loaded messages), no edit or delete of a sent message | features/chat/thread/index.tsx, list.tsx |
| Agents | Retired (inactive) agents are filtered out everywhere; no view of them | pages/HathPage.tsx, features/agents/HathTile.tsx |
| Agents | Reminders can be cancelled but not created or edited (Ankur: one concept, Reminders; no routines) | features/agents/sheet/ReminderRow.tsx, scripts/parity-approved-drops.json |
| System | No UI calls for Nas restart module, stack up/down, pull updates or Headscale publish status; the client methods are unused | shared/api/nas/index.ts (restartModule, stackUp, stackDown, pullUpdates, getHeadscalePublish) |
| Yaad | Memory is read-only: no node edit or delete, and no UI for query, recall, node history or history search | shared/api/yaad/index.ts (query, recall, getNode, getNodeHistory, searchHistory unused) |
| Ghar | Device event history is not shown; no rooms (tags only) and no scenes beyond All off and Evening | shared/api/ghar/index.ts (listDeviceEvents unused), features/ghar/model.ts |
| Chaavi | Passkeys are listed but cannot be created or used; no vault trash view, import or export | features/chaavi/ItemDetail.tsx, ItemList.tsx |
| Files | No change feed from Nas: an explorer sees changes made elsewhere only after its own writes or a reopen; no create-file or text editing | shared/components/Files/Explorer/useFolder.ts, README Dependencies |
| Hath | The Hath page opens an agent as a popover; the docked sheet some older prose describes no longer exists | pages/HathPage.tsx, features/agents/AgentPopover.tsx |

### Shared UI ecosystem

| Layer | Component | What it is for |
| --- | --- | --- |
| `shared/ui` | AgentName | an agent's full name, wrapping at any character, |
| `shared/ui` | CalmLine | one fixed-height line replaced by crossfade, never faster than 2.2 s (a row's activity line); Reduced Motion swaps it with no fade |
| `shared/ui` | Badge | task status badge (asking reads as waiting on its agent) |
| `shared/ui` | Breadcrumb | keyboard-navigable path with collapsing middle steps |
| `shared/ui` | Button, IconButton, Pill, ButtonGroup, SplitButton | the controls: tones sage/quiet/fill/danger, icon-only, filter pill with count, grouped, split with menu |
| `shared/ui` | Card | bone-glass surface |
| `shared/ui` | CheckCircle | tick ring for a task |
| `shared/ui` | Chip | small tinted label (sage, solid, due, late, tide, clay) |
| `shared/ui` | CopyButton | copy with a check confirmation |
| `shared/ui` | DetailCard (Facts, InsetSection) | labelled fact rows for detail popovers |
| `shared/ui` | Expandable | the one disclosure (folder, card and row looks): one 12 px caret centred on its title's x-height and turning about its own centre on the fast ease; a card's header hover, press and focus fill the box to its border with its inner radius, square at the bottom while open |
| `shared/ui` | FadeScroll, ScrollEdge | scroll region and edge fades where more content waits |
| `shared/ui` | Field, TextField, SelectField, FieldGroup | labelled form inputs |
| `shared/ui` | Icon | the one icon set (24 px stroke paths) |
| `shared/ui` | ListRow | full-width list control with hover and press wash |
| `shared/ui` | ScaledFrame | lays content out at a fixed size and scales it to its container (task previews) |
| `shared/ui` | Segmented | single-choice control with sliding indicator |
| `shared/ui` | Skeleton | loading placeholder sized to the final content |
| `shared/ui` | Switch | on/off toggle with busy state |
| `shared/ui` | Truncate, Clamp | one-line ellipsis with full title, and N-line clamp |
| `shared/overlay` | Modal | the one centred modal frame with frosting scrim |
| `shared/overlay` | Dialog, ConfirmDialog, PreviewModal | titled dialog, destructive confirm, large preview frame, all built on Modal; a dialog is centred over its surface, or over the window (`scoped={false}`) when asked from the narrow rail |
| `shared/overlay` | Menu (MenuSurface), AnchoredMenu, ContextMenuHost | the one menu surface, its anchored form, and the right-click host |
| `shared/overlay` | Popover | anchored floating panel with placement and hover zones |
| `shared/overlay` | Toast | notice with tone, module mark, count and action |
| `shared/overlay` | Tooltip, TooltipHost, TooltipBubble | the one tooltip: rich content for a trigger, the window's single bubble the controller in `shared/interaction/tooltip.ts` shows, and the bubble alone |
| `shared/components` | Files (FileModal, FileLink, Explorer, FilePreview, viewers/, fileActions) | box explorer, box:// links, the universal viewer (a lazy viewer per kind, one notice and Open with default app for failures) and the file action list |
| `shared/components` | Graph (ForceGraph, GraphSpace) | 3D force graph with focus, reveal bloom and labels |
| `shared/components` | Markdown (MarkdownBody, ChatLink) | message and file Markdown with math, code, Mermaid and box links |
| `shared/components` | Module (Stat, MeterRow, StatusChip, TileList, FooterPill, Sheet, Anatomy) | tile and popover building blocks: counts, meters, chips, rows, headers, InsetCard |
| `shared/components` | Task (TaskRow, TaskView, TaskPreview, TaskStatus) | helper-task row, live preview and status |
| `shared/components` | Thread (Message, Composer, ConversationRow, ThreadHeader, Quote, conversationActions) | conversation list row, bubbles, composer, reply quote, and the one action list a pinned row and a row share |
| `shared/layout` | Page, Measured, PageHeader, FieldBloom, Wordmark, AppShell, TitleBar, WindowControls, Toaster, StatusLights | page frame, measurement, header and app chrome |
| `shared/states` | StateView, StaleBanner, ErrorBoundary | unreachable / down / failed / empty views, stale strip, error containment |
| `shared/interaction` | useContextActions, useShortcut, useDismiss, selection, modality, scrollEdges | right-click lists, key binding, overlay stack, select-all scope, focus-ring mode, scroll fades |
| `shared/desktop` | clipboard, open, download, notify, owner, tray, updater, device remote, window, os | every operating-system call |

## Browser viewer: contract guesses for Nas

The tab viewer (`src/features/web/viewer`) is built against `service/web/testdata/contract.md` (Nas Phases 4 and 5). What the contract freezes, Thaali follows: prompt answers (`dialog`/`beforeunload` `{accept, text?}`, `auth` `{username, password}` or `{cancel}`, `file_chooser` `{paths}` or `{cancel}`), `POST .../input` answering `{ack_seq}`, a stream at the browser-wide 1920 width scaled to fit on the client (no viewport API), `tab_meta` for the cursor, scroll and acknowledged input, `composition` input events, `snapshot?live=1` as a live tab's poster, `POST .../close` (204, or 202 with the tab when a `beforeunload` prompt keeps it open), and a stream answering 429 `stream_limit` or 503 `encoder_unavailable`, which end the session as refused and are not retried. Where the contract is silent, Thaali sends or expects the following; Nas should match it or say what differs, and Thaali changes in one place (`src/shared/api/nas/web.ts`, `src/types/nas.ts`).

- **Prompt payloads** (`tab_prompt.prompt.payload`): `dialog` `{type: "alert" | "confirm" | "prompt", message, default?}`; `beforeunload` `{message}`; `auth` `{origin, scheme, realm, proxy}`; `file_chooser` `{multiple, accept: [..]}`; `passkey` `{op: "get" | "create", rp_id, origin, candidates: [{item, username, created}]}`, answered `{action: "use" | "password" | "cancel", item?}`. A prompt dismissed with Escape or an outside press sends the refusing answer, never a confirming one.
- **Frame end.** Nas ends each frame with its two-byte access unit delimiter (contract: delimiter after every frame), so the splitter closes a frame the moment its last byte arrives and never guesses from a quiet network; a frame whose delimiter has not arrived is not decoded. A decoder failure aborts the response before the bounded retry, so Nas frees the stream at once, and the mesh proxy closes its service connection as soon as the webview hangs up. A viewer that spent its retries while the mesh was down starts over when the mesh is back.
- **Wake** (`POST /web/tabs/{id}/wake`): Thaali ignores the returned `Tab` and waits for `tab_state`. `busy` is shown as "no memory to wake it".
- **Field focus** (`tab_field_focus`): `{tab, form, field, rect: {x, y, width, height} in viewport px, gesture, kind: "login" | "signup" | "payment" | "otp"}`, per chaavi-native.md.
- **Fill** has no Nas route yet: `FillSource` (`viewer/fill.ts`) is installed only by the dev mock. Its offer is `{offer, items: [{id, name, username?, folder?, type, match: "exact" | "parent" | "other", hint?, last_used?}]}` with no secret and no lock state (no gate in v1).

## Design tokens

Bone glass — field bloom, frosted veil panels, sage accent, in the light palette the design draws (the text-bearing inks are darkened to pass 4.5:1). Tokens in `src/shared/theme/tokens.css` are the one source of values and match the Thaali design's generator exactly; `src/shared/theme/primitives.css` holds the primitives' shared classes, under Tailwind's theme and utilities without its preflight, so the base is the design's own reset. Fonts under `src/assets/fonts/`.

## Scripts

| Script | Purpose |
| --- | --- |
| `npm test` | Vitest behavior suite |
| `npm run build` | `tsc` + Vite production build |
| `npm run dev` | Vite web client (`0.0.0.0:8080`, `thaali.dadi` allowedHosts) |
| `npm run tauri dev` | Desktop Tauri app (requires `net/build-tailscale.sh` first) |
| `cd net && ./build-tailscale.sh` | Build desktop `tailscale`/`tailscaled` into `src-tauri/bin/` |
| `npx tauri icon app-icon.png` | Regenerate desktop icons from `app-icon.png` (દાદી mark) |

### Desktop auto-update

Tauri desktop builds (Windows / macOS / Linux) check `https://github.com/dadi-os/thaali/releases/latest/download/latest.json` via the updater plugin. Artifacts are signed with `TAURI_SIGNING_PRIVATE_KEY` (see `.env.github`). When a newer SemVer is available, the header shows **UPDATE** — install is explicit, then the app relaunches. Browser Hath has no native updater.

Thaali updates outside `bootc` / `podman-auto-update` as a native binary by design; the web container is for Nas compose / CI only.

## Hath thread contract the client reads

Hath groups an agent's history itself (its docs/thread-api.md): `GET /agents/:id/thread?limit&before` (`{ items, next_before }`: the newest `limit` units, an item a thread message or a work block `{ id, from_at, to_at, active_ms, tool_calls, usage, running, failed, entries, in_flight }` with its entries on the page inline; a long block spans pages under one id), SSE `message` and `work_changed` (the newest page is read again and merged by key; a block that was running and ended failed toasts), and `agent_thought` `{ agent_id, step, thinking, text, seq, reset? }` carrying the call's whole thinking, held per agent (`src/shared/lib/thought.ts`) and seeded from the running block's `in_flight` on each read. The client knows no runs and reads nothing per block. Messages carry no status, and a reminder firing is a `reminder` message that never enters Ankur's thread; presence is working, waiting or idle; agents carry no job ledger; reminders carry no job ids. The router's requests are named by `request_id` (`GET /router`, `router_started`, `router_finished`, `router_failed`), and a stop answers `was_working`.

### Local-page logins and pinned tabs

- **Suggestions.** `src-tauri/src/fields.js` runs in every frame, finds username, password and one-time-code fields (also in open shadow roots, same-origin frames and forms added late, so the second step of a two-step sign-in is seen when it takes focus) and reports the focused one's box. A field in a frame of another origin is not offered. The app shows this site's Chaavi logins (same host first, then the same registrable domain) in a small overlay view beside the field that never takes focus: Arrow keys move, Enter fills the highlighted one (nothing is highlighted until an arrow is pressed, so Enter still submits the page's form), Escape puts it away. Fill uses the same path as the toolbar button; no value reaches React or a log.
- **Pinned tabs are bookmarks.** `Tab.pinned_url` is the bookmark and `Tab.url` the page it is on. Opening a pinned pointer loads `pinned_url`; double-clicking a pinned row returns the running page to it; closing a pinned local tab on this device reports `PATCH /web/tabs/{id}/local {url: pinned_url, history: [pinned_url]}` (Nas has no close route for a local tab). Update pinned tab (context menu, Browser menu) sets the bookmark to the page it is on with an Undo toast, or, for a tab not running here, shows the bookmark in a toast to edit and Confirm; neither loads or opens the tab. A pinned tab away from its bookmark carries a quiet dot, and its row is named by the bookmark's site at home and by the page title away. While Nas does not send `pinned_url`, the current address stands in on screen and is never written. The window has no top tab strip; the sidebar row is the one place.

### Tabs: loaded, unloaded, closing, deleting and order

A tab is **loaded** while its page runs on this device (icon in full colour) and **unloaded** while it is only a pointer (the neutral letter tile in muted ink, never the site icon even if the box holds one; title in muted ink). A page takes over the middle view with a fade and a few pixels of lift (`PAGE` in `src/shared/motion`); the native page view joins only after the entrance has settled, and on the way out a picture of the page stands in while the view is hidden, so it never pops beside the fade.

| Rule | Behaviour |
| --- | --- |
| Opening | Clicking a row shows the tab (a pinned one loads its bookmark). A link opened with Cmd-click (Ctrl-click off macOS), `target=_blank` or `window.open` makes a new tab in the same workspace right after the tab it came from (first among the temporary tabs when that tab is pinned) and switches to it at once. The New tab button and Cmd/Ctrl+T do the same, a blank page with the address ready |
| Closing | The minus on a loaded row, Cmd/Ctrl+W and the menu's Close tab unload the page; the tab stays as a pointer (a pinned tab goes back to its bookmark). On a tab that is already unloaded Cmd/Ctrl+W does nothing |
| After closing | Closing never loads a tab. From the sidebar (minus, menu, delete) the page region closes if that tab was open. Cmd/Ctrl+W hands over to the nearest tab that is already loaded (right first, in the sidebar order, then left), else the page region closes |
| Deleting | The X on an unloaded row (the minus turns into it as the tab unloads, and back when it loads) and the menu's Delete tab remove the tab; Cmd+Z makes the tab again where it was. A loaded tab is closed first. An agent's tab keeps its own rules: watch, use, close |
| Switching | Ctrl+Tab and Ctrl+Shift+Tab step through the same order and wrap |

The rules live in `src/features/web/paging.ts` and are tested there and in `src/features/web/data/useWebActions.test.tsx`.

The workspaces section at the foot of the browser sidebar is as tall as its rows (workspaces, a New workspace row, the Agents folder closed), growing when the Agents folder opens and scrolling inside half the sidebar rather than eat the tab list. A workspace row shows its mark, its name and, quietly at the end, how many of its tabs are loaded; rename, icon and colour, delete and reorder are in its right-click menu, and a dragged tab still drops onto a row.

## Flash diagnostics, the change queue and the native-view lock

- Every native view operation (`show`, `hide`, `set_bounds`, `close`, overlay create/place/close, and the no-ops that were skipped) is one `native_op` line in `thaali.log`, and also appended to `native_ops.log` beside it (the last 80), so a crash in the engine leaves a trail. All of them run under one lock (`browser::native`), and a view being closed is never sent another operation.
- The app side records `ui_flash` lines (region mounts and unmounts, tree patches, no-op events, tree replacements, page-rect changes, snapshot stand-ins) and a `flash_burst` warning when 8 happen inside 500 ms. Help > Diagnostics also outlines a region red when it remounts. `tab_timing` lines time tab create, close and delete.
- Close, delete, pin and reorder apply on screen at once and go to Nas through `src/features/web/data/outbox.ts`: persistent, sent in order, idempotent (a 404 counts as sent), retried with 1 s to 15 s backoff behind one quiet "Reconnecting" notice, and reported once, with Retry, only when refused or out of attempts.
- Measuring flashes: `node scripts/diag/flash-counts.mjs --since <time>` prints the `ui_flash` and `native_op` counts and any `flash_burst` from `thaali.log` (idle should print nothing). Releases keep their macOS debug symbols as the `thaali-dsym-<sha>` CI artifact (90 days) and the binary keeps function names, so a crash report from a release can be symbolicated with `atos -o thaali.dSYM/Contents/Resources/DWARF/thaali -arch arm64 -l <load address>`.
- A shown native view goes above its siblings (vendored runtime, `vendor/README.md` item 4), so an overlay shown after it has measured itself is above the page view; operations on a view whose native view is gone are ignored there.

### The browser first, the box second

A local new tab (New tab, a link opened in a new tab, Cmd-click, reopen) is made here: it gets its own id (`t-` and 8 hex digits), is in the tree and opens at once, and the create goes to Nas through the same retry queue under that id, so a repeat makes one tab (Nas answers 200 with the existing tab). The queue is in order, so the tab's create always goes before its `opened`, local reports, pin, close or delete; deleting a tab whose create has not been sent drops the create. A tree read from the box meanwhile keeps the tab (`creating()` in `outbox.ts`), which is why the page region cannot call a new tab closed. BRIDGE: a box that refuses `id` (400, unknown field) makes the tab the old way, waiting for the box (`newTab.ts`, `createTab` in `useWebActions.ts`); delete both once every box takes client ids.

Still waiting on the box, on purpose: creating a workspace and moving a tab to another workspace (the box mints the id and the move reopens the page signed out), renaming and deleting a workspace and changing a pinned tab's bookmark (the dialog that asked shows the box's reason), bringing back a deleted tab (Undo; the box makes the tab again), and a tab on the box (the page runs there).

### Toasts

A toast is a notification: something failed, or Hath says it is worth telling (an agent's message, an agent stopped on an error, something not routed, a plan in ten minutes). Never use one to confirm a tap (show it on the control, or `note()` when there is none), to offer Undo (`recordUndo()`), or to report dadi's own health (`setWarning()`). While the window is unfocused a toast is also raised natively and its timer waits (`shared/desktop/toastDelivery.ts`).

The stack is anchored bottom-right of the content area (the middle of the app, or the page view while a local page is shown), 16 px in from its right and bottom edges, newest at the bottom, and sits just above the Talk-to-Dadi dock when the dock is drawn inside that area (`toastPlacement.ts` measures both; nothing is hard-coded). A toast enters with a fade and a 12 px rise, leaves with a fade, and the others glide to their new places (`shared/overlay/ToastStack.tsx`, the `TOAST` and `SPRING` tokens; fade only under reduced motion); the stack's box stays mounted while empty, which is what gives the first toast its entrance. It never takes room from the page. While a local page is shown the same `ToastStack` is drawn in the overlay view above the page, pinned to the same insets; when the last toast leaves, the view is told the stack is empty and is put away only once the toast has gone (`idle`, or 700 ms). The gallery case `toast.stack` shows three toasts with action buttons.

### Overlay views: kept, and cut to their cards

A surface over a running page (the page menu, the Chaavi popover, site permissions, the screen-share question, the field suggestion, the toasts) is drawn in a child webview (`overlay.rs`, `src/overlay/Overlay.tsx`). Making that view per surface took 410 to 740 ms for a menu and a median 930 ms for a toast (`overlay_create` to `overlay_place` in `thaali.log`, 0.0.399), because each one booted the app's bundle. A view is now made once per id (`page`, `toasts`, `chip`) and kept: closing a surface moves the view outside the window, still shown (a hidden view does not draw), and the next surface is drawn there and placed two frames later. The `page` and `toasts` views are made 1.5 s after the first local page shows. `overlay_open <ms> <kind> warm|cold` (`tab_timing`) is the request to the surface being on screen; the launch smoke prints the same from `native_op` lines (`overlay_create|overlay_reuse` to `overlay_place`). When a surface that had the keyboard goes, the keyboard goes back to the page (or to the app's field being typed in).

A webview cannot be see-through on stock CEF, so on macOS the view is cut instead (`views.rs`, `views.m`): the overlay's page reports its cards every frame (x, y, size, corner radius, opacity; `cardsOf`), the view's layer is masked to those rounded rectangles, and a shadow view just under it casts `--shadow-deep`. A toast or a menu then has its own corners, border and shadow, as in the DOM, in light and dark, and a toast's rise, fade and glide show against the live page. The toast view keeps 84 px of headroom and only grows while it shows, since a resized view shows a stale frame; clicks in that transparent band do not reach the page until the toasts go. On Windows and Linux there is no cut: the card fills its view square, with no frame around it, and toasts appear and go without moving. A page view that is shown goes above its siblings, so placed overlays are raised again after every reveal (`raise_placed`).

### The blank page

A new tab is a page the app draws itself (`local/BlankTab.tsx`, headed "A blank page"), in the page's slot: nothing is loaded or fetched and no native view exists while it shows, so it appears at once, follows light and dark like the rest of the app, and the tab stays a pointer (letter tile or globe, never an icon) until an address is typed or one of its links is chosen, which opens in that same tab. It offers the workspace's pinned tabs (up to 12, a gentle prompt to pin when there are none), the temporary tabs last used there (5) and links to Agents and Planner. The gallery cases `web.blank.empty` and `web.blank.pinned` show it.

### The page's slot: picture first, native view on top

The slot is drawn by React on the frame a tab is chosen: the last picture of the page (`local/snapshots.ts`, the eight most recent tabs, kept fresh every 2 s and once a load settles while the page shows), or for a tab not seen yet its mark and name. A local tab's region appears without the page lift, so nothing waits on an entrance. When a popover, menu or modal appears over the page, the layer is found in the task that draws it (`layers.ts`, a mutation microtask) and the kept picture stands in at once while the view is hidden, so nothing is asked of the engine first; the view comes back when the layer goes. `modal_cover`, `modal_restore`, `tab_content`, `tab_switch` and `tab_create` are logged as `tab_timing`. Choosing a tab shows that tab at once and never the one left: the slot draws the arriving tab's picture, or its mark over a quiet progress line on the app's own ground, on the frame of the click (`tab_content <ms> picture|waiting`), cross-fading from the tab before (`FAST_S`, opacity only, so the picture sits exactly where the page will), and the one command sent (`show` with the slot's rect for a running page, `open` for one that must load) has the engine take the page that was there off first (`present` in `browser.rs`). The arriving view is shown outside the window at the slot's size (every hidden view is parked there, and spare pages and overlays are made there, because a new view is visible and on top), the engine draws it, and once it has painted (the page's own first-contentful-paint, reported by `paint.js`; a finished load stands in; at most 10 s, during which the slot keeps its waiting state rather than show a blank view) and drawn a fresh frame (at most 150 ms) it is moved into the slot, fading in over the picture on macOS (`views.m`, `FAST_S`; none under reduced motion or on Windows and Linux). `tab_switch <ms> warm|cold` is the click to the live page. In 0.0.399 the page left stayed up until then: a median 122 ms warm (max 170) and 518 ms cold (max 2.9 s) of the wrong tab. `native_op` lines: `hide` (the page left), `prepare`, `reveal <tab> warm|cold paint_ms= total_ms= frame=`, `abandon` (a newer request won). `scripts/smoke/pageopen.mjs` measures this on the built app in CI (paint timing over CDP, screenshots of the slot, operation counts) and `tabSwitch.test.tsx` holds the UI's side (one command per switch, no remount of the region, slot or rows). Pages left behind stay lit and hidden; neighbouring tabs are not lit ahead, because lighting loads a page, against \"closing never loads\" (see Sleeping tabs below). Pictures are also kept on disk (`snapshots.rs`, 24 MiB, oldest first), read back on a cold start, dropped with their tab or workspace, and never kept for a page holding a password field. Not built: downscaling pictures.

Offscreen rendering evaluated, not built. The vendored runtime exposes it (`Offscreen`, `shared_texture_enabled`, `on_accelerated_paint`, `request_redraw`), so a page could paint into a texture inside the app's own webview and be a real layer for z-order, modals, fades and snapshots. The cost is that the app then owns everything the native view gives for free: input and IME forwarding, cursors, drag and drop, scrolling and pinch physics, accessibility (the page's tree is not in the app's), video and WebGL pacing, find and print, plus a GPU texture copy per frame and extra input latency; on this 8 GB Mac the second copy of every visible page's pixels counts. Accelerated paint (IOSurface on macOS) keeps the copy on the GPU but makes input and text entry the hard part. Recommendation: stay native and keep the picture-first slot; revisit offscreen only for transitions between pages, where a one-frame texture of the outgoing page is enough, which the kept picture already is.

### Full screen for one tab

Tab full screen (the page menu, View > Enter Tab Full Screen, Cmd/Ctrl+Shift+F) makes the open tab fill the Thaali window under the title bar so it reads as a plain browser page. It never asks the operating system for full screen: the system's own (green button, Ctrl+Cmd+F, F11) is his, independent, and combines with it either way. It is for tabs that run on this device; a tab on the box does not offer it. The design is in `browser-spec-2026-12-16/tab-fullscreen-design.md`; the rules are a reducer (`local/fullscreen.ts`: `user`, `page`), the hook is `local/useFullscreen.ts`, the layout is in `LocalViewer.tsx`.

- The page region is fixed over the window below the 40 px title bar (`.web-region[data-fullscreen=tab]`), which stays with its traffic lights or window controls; the sidebars and shell stay mounted underneath, so leaving puts back exactly what was there. Nothing is opened, hidden or remounted: the page view is only given a new rect. The window's own full screen never ends or enters the mode.
- The toolbar stays in the DOM at the top of the region and the native page view is moved over it, never resized (`pageRectFor`: tucked just under the region's top row, revealed at the slot, one height), so the page does not reflow. Two places bring the bar: the region's top pixel row and the title bar above it; resting in either `DWELL_MS` brings it up, leaving `LINGER_MS` puts it away, a press in the page puts it away at once. In system full screen on macOS the menu bar slides over the title bar at the screen's top and does not conflict: the two reveal together, and the bar sits below the title bar so needs no inset. The bar shows for `HINT_MS` on entering, and stays up while an address is typed, a find is open, a new tab has no page yet, or a layer covers the page. Its last button is Exit full screen.
- Escape never leaves full screen: pages use it. The chord is in `PAGE_CHORDS`, so it works with the keyboard in the page.
- While it is on, the app's toasts are held (`setToastQuiet` in `contexts/toasts.ts`, the gate is `toastPasses`): the failure of something just done to the page still shows, and a page's permission request, being a prompt and not a toast, is still asked (the offer to save a login waits); a held toast that asks something (it has an action or is persistent) shows on the way out, the newest per key, and one that only informed is dropped. System notifications for agent messages are not raised (`setNotificationsQuiet`).
- A page's own full screen (a video) is reported by the page (`fullscreenchange` in `page_keys.js`, the `page_fullscreen` event): that tab takes the window with no bar, inside tab full screen or outside it. The page covers the title bar too, and the runtime owns the window's system full screen for that case, giving it back only if it took it. Choosing another tab, or leaving tab full screen, asks the page to leave its own.
- The mode belongs to the window, not the tab: switching, closing and opening tabs keep it; it ends when no local page is left to show.
- Not verifiable in CI or on the harness, check by hand: the look of the macOS Space transition; the bar's pointer sensing against the native view on each platform; the bar's reach with the system full screen on, on each platform (title bar dwell under the macOS menu bar); a permission prompt's overlay view over a full-screen page; screen-share pickers. The launch smoke (`scripts/smoke/fullscreen.mjs`) reports, on all three platforms, the page view moved without a resize windowed and with the system full screen on, and a page's own full screen reported in and out.

## The layered page (macOS, experimental, off by default)

Help > Layered page (experimental) switches it on for the next launch (`thaali.layered` in localStorage). Windows and Linux, and macOS with it off, keep the overlay views and the page stand-in.

When on, `layering.m` wraps the main webview in a container view above every page view, and a mask on that container (`layer.mask`, two shape layers) cuts a hole over the page's slot. A menu, popover, tooltip, toast or dialog is drawn by React in the main webview as ordinary DOM; `layers.ts` reads the rectangles of the layers that meet the slot and reports `{ slot, shapes, scrim }` (`layering_regions`), and the hole closes under just those shapes. The page is never hidden, snapshotted or reordered, so a video keeps playing. A modal's `.modal-scrim` is reported as a dim (`scrim`), drawn natively over the live page by a scrim view under the container; while one is open the whole slot belongs to the app, so a click outside the card still dismisses it. `hitTest:` on the container asks `Regions::ui_at` (`layering.rs`, unit tested) so clicks, wheel and hover in the hole reach the page. The vendored runtime places a shown page view below the container and scrim (vendor/README.md item 5). An opening layer is sent on the second frame after the DOM changed, a closing one at once.

In the log (`tab_timing`): `layered_open N ms` (DOM change to native ack), `layered_frames` (frames drawn while a layer was open and the slow ones), `layered_stats` every 50 applies with `page_swaps` (page hides and shows since launch: opening a layer must add none; switching tabs does).

Known limits, and what has not been seen on a screen yet: glass, fades and shadows over the page blend with what the app drew in the slot (the kept picture), not the live page. The mask's vertical origin, whether the mask clips Chromium's content, cursor shapes over the hole, a one-frame mismatch on open, HTML5 drag and VoiceOver hits all need a look on a Mac. Keyboard focus is left to Chromium: a click in the hole focuses the page, a click in a shape focuses the app.

### Layered page, step 1: a see-through webview on stock CEF

At launch, with the switch on, the app tries to make its own webview truly transparent before using the mask: React empties the screen (`data-layered-probe`), `layering_transparent` sends `Emulation.setDefaultBackgroundColorOverride` (rgba 0,0,0,0) to the main webview, clears the layer backgrounds, puts a black scrim under the emptied webview and reads the window's centre pixel (`CGWindowListCreateImage`, looked up at run time). A black pixel means the page shows through: the mask and native scrim are then not used (`thaali_layering_apply(..., transparent)`), the slot paints nothing (`html[data-layered="transparent"]` in shell.css), a modal scrim is CSS over the live page, and the same `Regions::ui_at` now only decides where a click goes. Any other pixel (or a failed protocol call) undoes it and the mask path stays in use. Either way the log has one line, `layered_transparent ok=<bool> pixel=… protocol=… layers=…`, and the layer tree it found.

If stock CEF keeps the webview opaque, step 2 is a Dadi build of CEF with the codecs and the windowed-transparency patch (CarltonHere/cef `c28b84132a`, plus `c70a769250` for Windows; Alloy native children must also count as transparent in `CefBrowserHostBase::GetBackgroundColor`): fork magnetite-cef's pipeline (an M4 Pro builds everything in about 87 minutes; about 200 GB of disk per tree; a self-hosted Mac with 250 GB free, and an x86_64 Linux box with about 400 GB for Linux and the Windows cross build; an hourly job per Chromium security tag), then pin the archive and its sha256 in `scripts/cef-codec.sh`. This Mac has about 12 GiB free, so it cannot be the builder. Not started.

### The UI's log lines reach `thaali.log`

`logLine` used to write to the DevTools console only, so `ui_flash`, `tab_timing`, `layered_*` and the viewer's own lines were never in `thaali.log`. The desktop app now sends every `logLine` to the `ui_log` command (`shared/desktop/uiLog.ts`, `logutil.rs`). The viewer logs `web_viewer_connect`, `web_viewer_state`, `web_viewer_failed` (with the error) and `web_viewer_idle` (a box tab that is not live or a hidden window, which is why a viewer never connects); the chunked and WebRTC transports keep `web_stream_retry`, `web_stream_failed`, `web_stream_refused`. A failed connection shows "Could not connect to this tab" with the error and Retry; `src/features/web/viewer/pageRegion.test.tsx` opens a local, blank, pinned and box tab and checks each draws its view and that a box tab opens its session and connects.

### Sleeping tabs (discard) and the page's colour scheme

Every lit tab counts, on screen or hidden; spares and script popups do not. In 0.0.399 the limit was 6 and a tab unused for 3 minutes could go, so with seven or more tabs every cold open closed one and said so in a toast (7 in 8 minutes in `thaali.log`). Now the engine keeps two lit tabs per GiB of memory, between 8 and 32 (16 on an 8 GB Mac; `thaali.warmViews` sets a number instead), and discards one only when more are lit than that, or when the system reports critical memory pressure (macOS `kern.memorystatus_vm_pressure_level` 4, Linux under 5 % available) and more than 4 are lit; a warning level, which this Mac sits at for hours, discards nothing. It never takes the tab on screen or being opened, one on screen in the last 10 minutes, one loading, making sound, with a popup of its own, or with something typed and not sent (asked of the page); tabs that are not pinned go first, longest unused first. It looks after every open and once a minute. Nothing is announced: the tab becomes a pointer with its kept picture (`isSleeping` in `local/store.ts` for a tooltip) and loads again when chosen. Each one is a `tab_discard <tab> <reason> idle_s= pinned= heap_mb= lit= budget= mem_level= mem_critical= mem_total_mb=` line (`tab_discard_none` when every tab is in use). Not read: a page's real process footprint (only its script heap), and memory on Windows.

Pages see the app's theme as `prefers-color-scheme`, live: the UI tells the engine (`browser_set_appearance`, from the same media query the app's own theme follows, and again when it changes) and every lit page and spare gets `Emulation.setEmulatedMedia`, which stays with the page through navigations; pages made later are told as they are made. Pages are not forced dark: a site with no dark style stays light. A script popup (a sign-in window) is the engine's own window and follows the system instead. A page is never on screen before it has painted, so the slot's waiting state, on the app's ground, is what shows in place of a white view.

### Links from other apps

Dadi as the default browser gets a clicked link as `RunEvent::Opened` on macOS and as a launch argument on Windows and Linux (a cold start reads its own arguments; a second launch hands them over through the single-instance plugin, which also grants the foreground on Windows). `show_main_window` restores and shows the window and, on macOS, activates the app (`thaali_bring_forward` in `default_browser.m`), which is what brings it over the app in use and moves to its Space. Only http and https links are taken; they wait in `PendingLinks` until the page asks (`browser_take_links`), so a link that arrives during a cold start, while the window is hidden or while the page reloads opens once, as a new tab in the workspace on show, and the same link again within 1 s is the same click. The log has `links_opened`.

### Popups, redirects and new tabs

A `window.open` with a size (Google Identity Services, OAuth sign-in windows) opens as a real window of the engine in the opener's profile, so `window.opener`, `postMessage`, `BroadcastChannel` and `window.close()` work against the opener; its redirects stay in it, and it never becomes a tab or a Nas row. A plain link or `target=_blank` opens one tab after its opener. One request is one result: the same opener asking for the same address within 2 s is the same request (`browser.rs` `fresh_request`, `local/popupGate.ts`). An opener that has a popup is never discarded. No request is refused silently: every one is logged as `window_open_request` with `decision=allow:popup|allow:tab|allow:background_tab|deny:repeat|deny:no_tab` (`decide_new_window`). A request made within 5 s of a press, Enter or Space in the page (`fields.js` tells the app, `note_press`) opens in front; one no press asked for is not blocked, it opens as a tab behind and the quiet note says "Opened a new tab". A view whose tab id is not set is matched to its tab by label; when React does not hold the opener the tab opens in the workspace on show (`popup_dropped` only when there is none, or for a repeat). The log also has `popup_created`, `tab_created_for_popup` and `nav_redirect` (a second main-frame request before the first load finished). The earlier behaviour (every `window.open` denied and turned into a tab) lost `window.opener`, so Google's popup flow fell back to a redirect and the engine's retries made two tabs. Cmd/Ctrl+T opens a blank tab and focuses its empty address field once the app's webview has the keyboard (`browser_focus_app`), also when the chord came from a focused page.
