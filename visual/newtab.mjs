/**
 * The new tab page (`--flow newtab`) and the `@` link menu (`--flow linkmenu`): each state captured and the list read back as text, so a frame that did nothing is caught.
 * The page is the gallery's `newtab.page` against the fixture box; the menu is the thread composer of `schedule-specialist` on the `normal` scenario.
 */
import { ORIGIN } from "./harness.mjs";

/** Types `value` into the first element matching `selector` the way a person does, so React sees it. */
const typeInto = (selector, value) =>
  `(() => { const el = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(el.constructor.prototype, "value").set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event("input", { bubbles: true })); })(); 0`;
/** Presses `key` on the element matching `selector`. */
const press = (selector, key, extra = {}) => `document.querySelector(${JSON.stringify(selector)}).dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true, ...${JSON.stringify(extra)} })); 0`;
const sidebarRow = (agent) => `[...document.querySelectorAll("button")].find((b) => b.textContent.includes("${agent}"))?.click()`;
const read = (selector) => `[...document.querySelectorAll(${JSON.stringify(selector)})].map((r) => r.textContent.trim().replace(/\\s+/g, " ")).join(" | ") || "none"`;

export function newTabJobs() {
  const field = "[data-new-tab] input";
  const job = (name, steps, { query = "gallery=newtab.page", scenario = "normal" } = {}) => ({
    name: `flow-newtab-${name}`,
    url: `${ORIGIN}/?${scenario === "" ? "" : `fixtures=${scenario}&`}${query}`,
    width: 1000,
    height: 640,
    settleMs: 2500,
    steps: [{ waitFor: `document.querySelector(${JSON.stringify(field)})` }, ...steps, { wait: 600 }, { shot: `flow-newtab-${name}.png` }, { eval: read("[data-new-tab] [role=option]") }],
  });
  const typed = (text, more = []) => [{ eval: typeInto(field, text) }, { wait: 500 }, ...more];
  return [
    job("empty", []),
    job("bare", [], { query: "gallery=newtab.page.bare" }),
    job("typing-tabs", typed("thaali")),
    job("files", typed("card")),
    job("folder-path", typed("~/projects/th")),
    job("address", typed("example.com")),
    job("search", typed("best pizza near me")),
    job("terminal", typed("term")),
    job("none", typed("zzqx")),
    job("keys", typed("notes", [{ eval: press(field, "ArrowDown") }, { eval: press(field, "Tab") }, { wait: 300 }])),
    job("offline", [], { query: "gallery=newtab.page.offline" }),
    job("offline-typing", typed("thaali"), { query: "gallery=newtab.page.offline" }),
  ];
}

export function linkMenuJobs() {
  const area = "textarea";
  const job = (name, steps) => ({
    name: `flow-linkmenu-${name}`,
    url: `${ORIGIN}/?fixtures=normal`,
    width: 1440,
    height: 900,
    settleMs: 2500,
    steps: [{ eval: sidebarRow("schedule-specialist") }, { wait: 2000 }, { eval: `document.querySelector(${JSON.stringify(area)}).focus(); 0` }, ...steps, { wait: 1800 }, { shot: `flow-linkmenu-${name}.png` }, { eval: `(() => { const m = document.querySelector("#link-menu-list")?.parentElement; if (!m) return "no menu"; const r = m.getBoundingClientRect(); const c = getComputedStyle(m); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height), c.opacity, c.transform, c.visibility].join(" "); })()` }, { eval: `${read("[role=listbox][aria-label='Link to'] [role=option]")}` }],
  });
  const type = (text) => ({ eval: typeInto(area, text) });
  return [
    job("open", [type("Please look at @")]),
    job("filtered", [type("Please look at @card")]),
    job("agents", [type("ask @sch")]),
    job("selected", [type("Please look at @"), { wait: 500 }, { eval: press(area, "ArrowDown") }, { eval: press(area, "ArrowDown") }, { wait: 300 }]),
    job("inserted", [type("Please look at @card"), { wait: 500 }, { eval: press(area, "Enter") }, { wait: 300 }, { eval: `document.querySelector(${JSON.stringify(area)}).value` }]),
    job("website", [type("read @https://example.com/docs(v2)")]),
    job("empty", [type("see @zzqx")]),
    job("escaped", [type("see @card"), { wait: 400 }, { eval: press(area, "Escape") }]),
  ];
}

/** The editor's completion popup (`--flow completion`): typed into the fixture-backed editor the way a person does, Ctrl-Space opening it where typing alone would not. */
export function completionJobs() {
  const content = ".cm-content";
  const type = (text) => ({ eval: `document.execCommand("insertText", false, ${JSON.stringify(text)}); 0` });
  const ctrlSpace = { eval: `document.querySelector(${JSON.stringify(content)}).dispatchEvent(new KeyboardEvent("keydown", { key: " ", code: "Space", ctrlKey: true, bubbles: true, cancelable: true })); 0` };
  const options = `[...document.querySelectorAll(".cm-tooltip-autocomplete li")].map((li) => li.textContent.trim()).slice(0, 12).join(" | ") + (() => { const t = document.querySelector(".cm-tooltip-autocomplete"); if (!t) return ""; const r = t.getBoundingClientRect(); return " @ " + [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height), getComputedStyle(t).opacity].join(" "); })()`;
  const job = (name, query, steps) => ({
    name: `flow-completion-${name}`,
    url: `${ORIGIN}/?fixtures=normal&gallery=${query}`,
    width: 900,
    height: 460,
    settleMs: 2500,
    steps: [{ waitFor: `document.querySelector(${JSON.stringify(content)})` }, { eval: `document.querySelector(${JSON.stringify(content)}).focus(); 0` }, { wait: 300 }, ...steps, { wait: 900 }, { shot: `flow-completion-${name}.png` }, { eval: options }],
  });
  return [
    job("words", "completion.code", [type("\nrend")]),
    job("keywords", "completion.code", [type("\nexpo")]),
    job("path", "completion.path", [type("onents/"), { wait: 600 }]),
    job("markdown-path", "completion.markdown", [ctrlSpace, { wait: 600 }]),
    job("explicit", "completion.code", [type("\nrend"), ctrlSpace]),
  ];
}
