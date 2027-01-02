/**
 * The tab stage (`--flow slab`): the one header and the command bar in every state, driven in the whole app on the `web-command` scenarios (an invented home, two pages, a file, a busy shell and an
 * idle one). Each state is captured and what the list and the foot say is read back as text, so a frame that did nothing is caught. `SNAP_DARK=1` for the dark scheme.
 */
import { ORIGIN } from "./harness.mjs";

const FIELD = ".cmd-bar input";
/** Types `value` into the bar the way a person does: the field is focused first, so the bar opens as it does under a press. */
const type = (value) => ({
  eval: `(() => { const el = document.querySelector(${JSON.stringify(FIELD)}); el.focus(); Object.getOwnPropertyDescriptor(el.constructor.prototype, "value").set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event("input", { bubbles: true })); })(); 0`,
});
const key = (name, extra = {}) => ({ eval: `document.querySelector(${JSON.stringify(FIELD)}).dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(name)}, bubbles: true, cancelable: true, ...${JSON.stringify(extra)} })); 0` });
const focus = { eval: `document.querySelector(${JSON.stringify(FIELD)}).focus(); 0` };
const blankTab = [{ eval: `document.querySelector("[data-blank-tab]").click(); 0` }, { waitFor: `document.querySelector(".cmd-bar[data-place=hero] input")` }, { wait: 900 }];
const open = (text) => [{ eval: `[...document.querySelectorAll("[role=listitem]")].find((el) => el.textContent.includes(${JSON.stringify(text)}))?.click(); 0` }, { waitFor: `document.querySelector(".cmd-bar[data-place=dock]")` }, { wait: 2600 }];
/** What the bar shows, as text: its kind, its field, each row, the foot, and where the tab is. */
const read = {
  eval: `(() => { const bar = document.querySelector(".cmd-bar"); const rows = [...document.querySelectorAll(".cmd-sheet[data-open] .cmd-row")].map((r) => (r.getAttribute("aria-selected") === "true" ? "> " : "") + r.textContent.trim().replace(/\\s+/g, " ")); return JSON.stringify({ place: bar.dataset.place, mode: bar.dataset.mode ?? null, text: bar.querySelector("input").value, rows, none: document.querySelector(".cmd-sheet[data-open] .cmd-none")?.textContent ?? null, foot: document.querySelector(".cmd-sheet[data-open] .cmd-foot")?.textContent.replace(/\\s+/g, " ") ?? null, shows: document.querySelector(".cmd-disp")?.textContent.replace(/\\s+/g, " ") ?? null, tabs: [...document.querySelectorAll("[role=listitem]")].map((row) => row.textContent.trim().slice(0, 24)) }); })()`,
};

/**
 * Puts the bar, its list and the header in the state their motion ends in, so a shot is the state reached and not a moment on the way to it: the harness's window may be behind another, and WebKit
 * holds the animations of a page that is not seen at their first frame. Motions that have an end are ended, then the stage's transitions and animations are switched off (the glyph that was leaving
 * the key goes with them). The travel itself is shot by the film job, which sets each animation's time.
 */
const ended = {
  eval: `(() => { document.getAnimations().forEach((one) => { try { one.finish(); } catch { /* it has no end */ } }); if (!document.getElementById("slab-settled")) { const style = document.createElement("style"); style.id = "slab-settled"; style.textContent = ".cmd-stage *, .cmd-sheet, .cmd-sheet * { transition: none !important; animation: none !important; } .cmd-roll > [data-flap=out] { display: none !important; }"; document.head.append(style); } return 0; })()`,
};

export function commandJobs() {
  const job = (name, steps, { scenario = "web-command", width = 1440, height = 900 } = {}) => ({
    name: `flow-slab-${name}`,
    url: `${ORIGIN}/?fixtures=${scenario}`,
    width,
    height,
    settleMs: 2500,
    steps: [...steps, { wait: 700 }, ended, { wait: 200 }, ended, { wait: 200 }, { shot: `flow-slab-${name}.png` }, read],
  });
  const typed = (text, more = []) => [...blankTab, type(text), { wait: 500 }, ...more];
  /** The bar docking: `:shell resume`, Enter, then every animation held at each moment of the travel in turn, so a frame is that moment whatever the capture costs. */
  const film = [0, 120, 240, 360, 480, 640, 900].reduce(
    (steps, at) => [...steps, { eval: `document.getAnimations().forEach((one) => { one.pause(); one.currentTime = ${at}; }); 0` }, { wait: 120 }, { shot: `flow-slab-film-${String(at).padStart(4, "0")}.png` }],
    [...typed(":shell resume"), key("Enter"), { wait: 60 }],
  );
  return [
    job("01-blank-tab-idle", blankTab),
    job("02-typing", typed("res")),
    job("03-shell-resume", typed(":shell resume")),
    job("04-tab-web", open("docs.fernway")),
    job("05-tab-file", open("App.tsx")),
    job("06-tab-terminal", open("npm run dev")),
    job("07-terminal-focused-path-selected", [...open("tidepool"), focus, { wait: 300 }]),
    job("08-type-selector-open", [...blankTab, { eval: `document.querySelector(".cmd-seg[data-cur]").click(); 0` }, { wait: 500 }]),
    job("08b-type-selector-docked", [...open("docs.fernway"), { eval: `document.querySelector(".cmd-seg[data-cur]").click(); 0` }, { wait: 500 }]),
    job("08c-type-selector-over-list", [...typed("res"), { eval: `document.querySelector(".cmd-seg[data-cur]").click(); 0` }, { wait: 500 }]),
    job("10-web-can-pigs-fly", typed(":web can pigs fly")),
    job("11-kinds", typed(":")),
    job("11b-kind-file", typed(":file resume")),
    job("11c-go-to-file", typed(":file ", [{ wait: 800 }])),
    job("11d-file-name-to-make", typed(":file fresh", [{ wait: 800 }])),
    job("12-dadi-far", typed("resume", [{ wait: 1500 }]), { scenario: "web-command-far" }),
    job("13-no-match", typed(":shell zzqx", [{ wait: 1500 }]), { scenario: "web-command-far" }),
    job("14-path-with-spaces", typed("~/School/Semester 5/BIO")),
    job("14b-shell-empty", typed(":shell ")),
    job("15-terminal-edit-cd", [...open("tidepool"), type("paper"), { wait: 500 }]),
    job("15b-terminal-cd-done", [...open("tidepool"), type("paper"), { wait: 500 }, key("Enter"), { wait: 1200 }]),
    job("16-idle-terminal-to-web-here", [...open("tidepool"), type(":web fernway"), { wait: 500 }, key("Enter"), { wait: 1800 }]),
    job("16a-busy-terminal-asks-twice", [...open("npm run dev"), type(":web fernway"), { wait: 500 }, key("Enter"), { wait: 500 }]),
    job("16aa-busy-terminal-ended", [...open("npm run dev"), type(":web fernway"), { wait: 500 }, key("Enter"), { wait: 500 }, key("Enter"), { wait: 1800 }]),
    job("16b-terminal-busy-other-folder", [...open("npm run dev"), type("tide"), { wait: 500 }]),
    job("16c-web-edit", [...open("docs.fernway"), focus, { wait: 300 }]),
    job("16d-file-edit", [...open("App.tsx"), type("sched"), { wait: 500 }]),
    job("17-at-agent-message", typed("@sch can you look at this")),
    job("18-at-anything", typed("@")),
    job("19-keys-down-tab", typed(":shell res", [key("ArrowDown"), key("ArrowDown"), { wait: 300 }, key("Tab"), { wait: 400 }])),
    job("20-narrow", typed(":shell resume"), { width: 900, height: 640 }),
    job("21-narrow-terminal", open("npm run dev"), { width: 900, height: 640 }),
    { name: "flow-slab-film", url: `${ORIGIN}/?fixtures=web-command`, width: 1440, height: 900, settleMs: 2500, steps: [...film, ended, { wait: 1500 }, ended, { wait: 200 }, { shot: "flow-slab-film-done.png" }, read] },
    { name: "flow-slab-becomes-web", url: `${ORIGIN}/?fixtures=web-command`, width: 1440, height: 900, settleMs: 2500, steps: [...typed("fernway.example"), key("Enter"), { wait: 2500 }, ended, { wait: 200 }, ended, { wait: 200 }, { shot: "flow-slab-becomes-web.png" }, read] },
    { name: "flow-slab-becomes-file", url: `${ORIGIN}/?fixtures=web-command`, width: 1440, height: 900, settleMs: 2500, steps: [...typed(":file plan"), key("Enter"), { wait: 2500 }, ended, { wait: 200 }, ended, { wait: 200 }, { shot: "flow-slab-becomes-file.png" }, read] },
  ];
}
