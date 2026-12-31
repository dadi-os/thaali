/**
 * The `@` link menu (`--flow linkmenu`): each state captured and the list read back as text, so a frame that did nothing is caught. The menu is the thread composer of `schedule-specialist` on the
 * `normal` scenario. The blank page and the bar are `--flow slab` (`command.mjs`).
 */
import { ORIGIN } from "./harness.mjs";

/** The sidebar row of the user's tab `id` (a fixture id), as a page expression. A row is named by its domain, file or directory, not its title, so names repeat. */
export const tabRow = (id) => `document.querySelector('.web-side [role=listitem][data-drop="tab:${id}"]')`;

/** Types `value` into the first element matching `selector` the way a person does, so React sees it. */
const typeInto = (selector, value) =>
  `(() => { const el = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(el.constructor.prototype, "value").set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event("input", { bubbles: true })); })(); 0`;
/** Presses `key` on the element matching `selector`. */
const press = (selector, key, extra = {}) => `document.querySelector(${JSON.stringify(selector)}).dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true, ...${JSON.stringify(extra)} })); 0`;
const sidebarRow = (agent) => `[...document.querySelectorAll("button")].find((b) => b.textContent.includes("${agent}"))?.click()`;
const read = (selector) => `[...document.querySelectorAll(${JSON.stringify(selector)})].map((r) => r.textContent.trim().replace(/\\s+/g, " ")).join(" | ") || "none"`;

export function linkMenuJobs() {
  const area = "textarea";
  const job = (name, steps) => ({
    name: `flow-linkmenu-${name}`,
    url: `${ORIGIN}/?fixtures=normal`,
    width: 1440,
    height: 900,
    settleMs: 2500,
    steps: [{ eval: sidebarRow("schedule-specialist") }, { wait: 2000 }, { eval: `document.querySelector(${JSON.stringify(area)}).focus(); 0` }, ...steps, { wait: 1800 }, { shot: `flow-linkmenu-${name}.png` }, { eval: `(() => { const m = document.querySelector(".cmd-sheet[data-up][data-open]"); if (!m) return "no menu"; const r = m.getBoundingClientRect(); const c = getComputedStyle(m); return [Math.round(r.left), Math.round(r.top), Math.round(r.width), Math.round(r.height), c.opacity, c.transform, c.visibility].join(" "); })()` }, { eval: `${read(".cmd-sheet[data-up][data-open] [role=option], .cmd-sheet[data-up][data-open] .cmd-none, .cmd-sheet[data-up][data-open] .cmd-foot")}` }],
  });
  const type = (text) => ({ eval: typeInto(area, text) });
  return [
    job("open", [type("Please look at @")]),
    job("filtered", [type("Please look at @card")]),
    job("agents", [type("ask @sch")]),
    job("selected", [type("Please look at @"), { wait: 500 }, { eval: press(area, "ArrowDown") }, { eval: press(area, "ArrowDown") }, { wait: 300 }]),
    job("inserted", [type("Please look at @card"), { wait: 500 }, { eval: press(area, "Enter") }, { wait: 300 }, { eval: `document.querySelector(${JSON.stringify(area)}).value` }]),
    job("website", [type("read @https://example.com/docs(v2)")]),
    job("kinds", [type("see @:")]),
    job("kind-completed", [type("see @:fi"), { wait: 400 }, { eval: press(area, "Tab") }, { wait: 300 }, { eval: `document.querySelector(${JSON.stringify(area)}).value` }]),
    job("kind-file", [type("Follow @:file card")]),
    job("kind-shell", [type("in @:shell ")]),
    job("kind-web", [type("on @:web ")]),
    job("empty", [type("see @zzqx")]),
    job("escaped", [type("see @card"), { wait: 400 }, { eval: press(area, "Escape") }]),
    ...["@", "@card", "@zzqx"].map((words, index) => ({
      name: `flow-linkmenu-dock-${index}`,
      url: `${ORIGIN}/?fixtures=normal`,
      width: 1440,
      height: 900,
      settleMs: 2500,
      steps: [
        { eval: `document.querySelector("[data-dock] .d-idle").click(); 0` },
        { wait: 600 },
        { eval: typeInto("[data-dock] textarea", `ask ${words}`) },
        { wait: 1800 },
        { shot: `flow-linkmenu-dock-${index}.png` },
        { eval: `(() => { const list = document.querySelector(".cmd-sheet[data-up][data-open]"); const row = list?.querySelector("[role=option]"); if (!list) return "no menu"; const r = (row ?? list).getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return (list.parentElement.contains(hit) ? "PASS seen" : "FAIL covered or clipped") + ", rows " + list.children.length; })()` },
        { eval: press("[data-dock] textarea", "Enter") },
        { wait: 400 },
        { eval: `document.querySelector("[data-dock] textarea").value` },
      ],
    })),
  ];
}

/** The editor's completion popup (`--flow completion`): typed into the fixture-backed editor the way a person does, Ctrl-Space opening it where typing alone would not. */
export function completionJobs() {
  const content = ".cm-content";
  const type = (text) => ({ eval: `document.execCommand("insertText", false, ${JSON.stringify(text)}); 0` });
  const ctrlSpace = { eval: `document.querySelector(${JSON.stringify(content)}).dispatchEvent(new KeyboardEvent("keydown", { key: " ", code: "Space", ctrlKey: true, bubbles: true, cancelable: true })); 0` };
  const key = (name) => ({ eval: `document.querySelector(${JSON.stringify(content)}).dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(name)}, bubbles: true, cancelable: true })); 0` });
  const lineText = (index) => `document.querySelectorAll(".cm-line")[${index}].textContent`;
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
    job("latex", "completion.latex", [type("c")]),
    job("tab-accepts", "completion.path", [type("onents/"), { wait: 600 }, key("Tab"), { wait: 400 }, { eval: lineText(1) }]),
    job("enter-accepts", "completion.code", [type("\nrend"), { wait: 600 }, key("Enter"), { wait: 400 }, { eval: lineText(9) }]),
    job("escape-closes", "completion.code", [type("\nrend"), { wait: 600 }, key("Escape"), { wait: 400 }]),
  ];
}

/** Dragging to link (`--flow drag`): synthetic pointer drags from each kind of source onto the thread composer of `schedule-specialist`, shot over the composer and after the drop, with the draft read back. */
export function dragJobs() {
  const composer = "[data-drop^=composer]";
  const centre = (find) => `(() => { const el = ${find}; if (!el) throw new Error("no source"); const r = el.getBoundingClientRect(); return { el, x: r.left + Math.min(r.width / 2, 60), y: r.top + r.height / 2 }; })()`;
  const target = `(() => { const r = document.querySelector("${composer}").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`;
  const pointer = (type, x, y) => `new PointerEvent("${type}", { bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId: 1, pointerType: "mouse", clientX: ${x}, clientY: ${y} })`;
  const row = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
  const grab = (find, to = "composer") => ({ eval: `(() => { const s = ${centre(find)}; const t = ${to === "composer" ? target : to}; window.__drag = { s, t }; s.el.dispatchEvent(${pointer("pointerdown", "s.x", "s.y")}); window.dispatchEvent(${pointer("pointermove", "s.x + 12", "s.y + 12")}); window.dispatchEvent(${pointer("pointermove", "(s.x + t.x) / 2", "(s.y + t.y) / 2")}); window.dispatchEvent(${pointer("pointermove", "t.x", "t.y")}); return "held"; })()` });
  const release = { eval: `(() => { const { t } = window.__drag; window.dispatchEvent(${pointer("pointerup", "t.x", "t.y")}); return "released"; })()` };
  const escape = { eval: `window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); 0` };
  const draft = { eval: `document.querySelector("${composer} textarea").value` };
  const state = { eval: `[document.querySelector("${composer}")?.hasAttribute("data-drop-hot") ? "composer marked" : "composer unmarked", document.querySelector(".drag-carry")?.dataset.state ?? "nothing carried", [...document.querySelectorAll("[role=listitem]")].map((el) => el.textContent.trim().slice(0, 14)).join(",")].join(" ; ")` };
  const job = (name, steps, url = "web-files") => ({
    name: `flow-drag-${name}`,
    url: `${ORIGIN}/?fixtures=${url}`,
    width: 1440,
    height: 900,
    settleMs: 2500,
    steps: [{ eval: `[...document.querySelectorAll("button")].find((b) => b.textContent.includes("schedule-specialist"))?.click(); 0` }, { wait: 2000 }, { eval: `${tabRow("f1")}?.click(); 0` }, { wait: 1500 }, ...steps],
  });
  const dropped = (name, find, extra = []) => job(name, [...extra, grab(find), { wait: 400 }, { shot: `flow-drag-${name}-over.png` }, state, release, { wait: 500 }, { shot: `flow-drag-${name}-dropped.png` }, draft]);
  const tree = row('[role=treeitem][data-path$="/src/App.tsx"]');
  return [
    dropped("tree", tree),
    dropped("tab-web", tabRow("c7")),
    dropped("tab-file", tabRow("f2")),
    job("tab-terminal", [grab(tabRow("pt-reconnect")), { wait: 400 }, { shot: "flow-drag-tab-terminal-over.png" }, release, { wait: 500 }, { shot: "flow-drag-tab-terminal-dropped.png" }, draft], "web-terminals"),
    job("cancel", [grab(tree), { wait: 300 }, state, escape, { wait: 400 }, state, { eval: `window.dispatchEvent(${pointer("pointerup", "window.__drag.t.x", "window.__drag.t.y")}); 0` }, { wait: 300 }, { shot: "flow-drag-cancel.png" }, draft]),
    job("search", [{ eval: `window.dispatchEvent(new KeyboardEvent("keydown", { key: "f", metaKey: true, altKey: true, bubbles: true })); 0` }, { wait: 500 }, { eval: typeInto("input[aria-label='Search in files']", "rooms") }, { wait: 1200 }, grab(row("[role=option]")), { wait: 400 }, { shot: "flow-drag-search-over.png" }, release, { wait: 500 }, { shot: "flow-drag-search-dropped.png" }, draft]),
    job("editor-selection", [
      { eval: `(() => { const lines = document.querySelectorAll(".cm-line"); const a = lines[7].getBoundingClientRect(); const b = lines[8].getBoundingClientRect(); const at = (type, x, y, target) => target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: x, clientY: y, detail: 1 })); const content = document.querySelector(".cm-content"); content.focus(); at("mousedown", a.left + 4, a.top + a.height / 2, lines[7]); at("mousemove", b.left + 300, b.top + b.height / 2, document); at("mouseup", b.left + 300, b.top + b.height / 2, document); return "selected"; })()` },
      { wait: 500 },
      { eval: `(() => { const dt = new DataTransfer(); window.__dt = dt; document.querySelector(".cm-content").dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: dt })); const form = document.querySelector("[data-drop^=composer]"); const r = form.getBoundingClientRect(); window.__at = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }; form.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt, ...window.__at })); return dt.types.join(","); })()` },
      { wait: 500 },
      { shot: "flow-drag-editor-selection-over.png" },
      { eval: `document.querySelector("[data-drop^=composer]").dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: window.__dt, ...window.__at })); 0` },
      { wait: 500 },
      { shot: "flow-drag-editor-selection-dropped.png" },
      draft,
    ]),
    job("landing", [
      { eval: typeInto("[data-drop^=composer] textarea", "[Card.tsx:2-4](file:///var/home/ankur/projects/thaali/src/components/Card.tsx#L2-L4)") },
      { wait: 300 },
      { eval: press("[data-drop^=composer] textarea", "Enter") },
      { wait: 1500 },
      { eval: `[...document.querySelectorAll(".chat-link")].filter((b) => b.textContent.includes("Card.tsx")).pop()?.click(); 0` },
      { wait: 2500 },
      { shot: "flow-drag-landing.png" },
      { eval: `[document.body.innerText.match(/Ln \\d+, Col \\d+/)?.[0], document.querySelector(".cm-activeLine")?.textContent].join(" | ")` },
    ]),
    job("reorder", [{ eval: `${tabRow("f5")}.scrollIntoView({ block: "center" }); 0` }, { wait: 300 }, grab(tabRow("f5"), `(() => { const r = ${tabRow("f4")}.getBoundingClientRect(); return { x: r.left + 60, y: r.top + 4 }; })()`), { wait: 400 }, { shot: "flow-drag-reorder-over.png" }, release, { wait: 800 }, { shot: "flow-drag-reorder-dropped.png" }, state, draft]),
  ];
}
