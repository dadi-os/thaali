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
    width: 1440,
    height: 900,
    settleMs: 2500,
    steps: [{ waitFor: `document.querySelector(${JSON.stringify(field)})` }, ...steps, { wait: 1500 }, { shot: `flow-newtab-${name}.png` }, { eval: read("[data-new-tab] [role=option]") }],
  });
  /** The whole app: `+ New tab`, then `text` and Enter, with the sidebar's rows read before and after so the place it keeps is seen. */
  const order = `[...document.querySelectorAll("[role=listitem]")].map((row) => row.textContent.trim().slice(0, 22)).join(" | ")`;
  const becomes = (kind, text) => ({
    name: `flow-newtab-becomes-${kind}`,
    url: `${ORIGIN}/?fixtures=web-files`,
    width: 1440,
    height: 900,
    settleMs: 2500,
    steps: [
      { eval: `[...document.querySelectorAll("button")].find((b) => b.textContent.trim().startsWith("New tab")).click(); 0` },
      { waitFor: `document.querySelector(${JSON.stringify(field)})` },
      { wait: 1500 },
      { eval: `[...document.querySelectorAll("[role=listitem]")].pop().scrollIntoView({ block: "end" }); 0` },
      { wait: 300 },
      { shot: `flow-newtab-becomes-${kind}-before.png` },
      { eval: order },
      { eval: typeInto(field, text) },
      { wait: 600 },
      { eval: press(field, "Enter") },
      { wait: 2000 },
      { shot: `flow-newtab-becomes-${kind}.png` },
      { eval: order },
    ],
  });
  const typed = (text, more = []) => [{ eval: typeInto(field, text) }, { wait: 500 }, ...more];
  return [
    job("empty", []),
    job("bare", [], { query: "gallery=newtab.page.bare" }),
    job("many", [], { query: "gallery=newtab.page.many" }),
    job("resume", typed("resume")),
    job("resume-slash", typed("/resume")),
    job("everything", typed("card")),
    job("folder-path", typed("~/projects/th")),
    job("make-file", typed("~/projects/new-note.md")),
    job("address", typed("example.com")),
    job("search", typed("best pizza near me")),
    job("kinds", typed(":")),
    job("kind-prefix", typed(":f")),
    ...["web", "file", "folder", "term"].flatMap((verb) => [job(`kind-${verb}`, typed(`:${verb}`)), job(`kind-${verb}-words`, typed(`:${verb} ${{ web: "linear", file: "card", folder: "resume", term: "resume" }[verb]}`))]),
    job("agents", typed("@")),
    job("agents-end", typed("@", [{ eval: `(() => { const list = document.querySelector("#new-tab-list"); list.scrollTop = list.scrollHeight; })(); 0` }])),
    job("none", typed(":zz")),
    job("keys", typed("notes", [{ eval: press(field, "ArrowDown") }, { eval: press(field, "Tab") }, { wait: 300 }])),
    job("looking", typed(":file card"), { scenario: "find-slow" }),
    job("indexing", typed("card"), { scenario: "find-indexing" }),
    job("failed", typed("card"), { scenario: "errors" }),
    job("offline", [], { query: "gallery=newtab.page.offline" }),
    job("offline-typing", typed("card"), { query: "gallery=newtab.page.offline" }),
    ...[["web", "example.com"], ["file", ":file card"], ["folder", "resume"], ["term", ":term resume"]].map(([kind, text]) => becomes(kind, text)),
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
        { eval: `(() => { const list = document.querySelector("#link-menu-list"); const row = list?.querySelector("[role=option]"); if (!list) return "no menu"; const r = (row ?? list.parentElement).getBoundingClientRect(); const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return (list.parentElement.contains(hit) ? "PASS seen" : "FAIL covered or clipped") + ", rows " + list.children.length; })()` },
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
  const composer = "[data-link-drop]";
  const centre = (find) => `(() => { const el = ${find}; if (!el) throw new Error("no source"); const r = el.getBoundingClientRect(); return { el, x: r.left + Math.min(r.width / 2, 60), y: r.top + r.height / 2 }; })()`;
  const target = `(() => { const r = document.querySelector("${composer}").getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`;
  const pointer = (type, x, y) => `new PointerEvent("${type}", { bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId: 1, pointerType: "mouse", clientX: ${x}, clientY: ${y} })`;
  const row = (selector) => `document.querySelector(${JSON.stringify(selector)})`;
  const listItem = (text) => `[...document.querySelectorAll("[role=listitem]")].find((el) => el.textContent.includes(${JSON.stringify(text)}))`;
  const grab = (find, to = "composer") => ({ eval: `(() => { const s = ${centre(find)}; const t = ${to === "composer" ? target : to}; window.__drag = { s, t }; s.el.dispatchEvent(${pointer("pointerdown", "s.x", "s.y")}); window.dispatchEvent(${pointer("pointermove", "s.x + 12", "s.y + 12")}); window.dispatchEvent(${pointer("pointermove", "(s.x + t.x) / 2", "(s.y + t.y) / 2")}); window.dispatchEvent(${pointer("pointermove", "t.x", "t.y")}); return "held"; })()` });
  const release = { eval: `(() => { const { t } = window.__drag; window.dispatchEvent(${pointer("pointerup", "t.x", "t.y")}); return "released"; })()` };
  const escape = { eval: `window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); 0` };
  const draft = { eval: `document.querySelector("${composer} textarea").value` };
  const state = { eval: `[document.querySelector("${composer}")?.innerText.includes("Drop to link") ? "overlay" : "no overlay", document.body.textContent.includes("Drop to link") ? "ghost-or-overlay" : "none", [...document.querySelectorAll("[role=listitem]")].map((el) => el.textContent.trim().slice(0, 14)).join(",")].join(" ; ")` };
  const job = (name, steps, url = "web-files") => ({
    name: `flow-drag-${name}`,
    url: `${ORIGIN}/?fixtures=${url}`,
    width: 1440,
    height: 900,
    settleMs: 2500,
    steps: [{ eval: `[...document.querySelectorAll("button")].find((b) => b.textContent.includes("schedule-specialist"))?.click(); 0` }, { wait: 2000 }, { eval: `${listItem("schedule.ts")}?.click(); 0` }, { wait: 1500 }, ...steps],
  });
  const dropped = (name, find, extra = []) => job(name, [...extra, grab(find), { wait: 400 }, { shot: `flow-drag-${name}-over.png` }, state, release, { wait: 500 }, { shot: `flow-drag-${name}-dropped.png` }, draft]);
  const tree = row('[role=treeitem][data-path$="/src/App.tsx"]');
  return [
    dropped("tree", tree),
    dropped("tab-web", listItem("Mitochondria")),
    dropped("tab-file", listItem("dadi-notes.md")),
    job("tab-terminal", [grab(listItem("flaky link")), { wait: 400 }, { shot: "flow-drag-tab-terminal-over.png" }, release, { wait: 500 }, { shot: "flow-drag-tab-terminal-dropped.png" }, draft], "web-terminals"),
    job("cancel", [grab(tree), { wait: 300 }, state, escape, { wait: 400 }, state, { eval: `window.dispatchEvent(${pointer("pointerup", "window.__drag.t.x", "window.__drag.t.y")}); 0` }, { wait: 300 }, { shot: "flow-drag-cancel.png" }, draft]),
    job("search", [{ eval: `[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Search")?.click(); 0` }, { wait: 500 }, { eval: typeInto("input[placeholder*=earch]", "rooms") }, { wait: 1200 }, grab(row("[role=option] .font-mono")?.toString() ? 'document.querySelector("[role=option]")' : 'document.querySelector("[role=option]")'), { wait: 400 }, { shot: "flow-drag-search-over.png" }, release, { wait: 500 }, { shot: "flow-drag-search-dropped.png" }, draft]),
    job("editor-selection", [
      { eval: `(() => { const lines = document.querySelectorAll(".cm-line"); const a = lines[7].getBoundingClientRect(); const b = lines[8].getBoundingClientRect(); const at = (type, x, y, target) => target.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, button: 0, buttons: 1, clientX: x, clientY: y, detail: 1 })); const content = document.querySelector(".cm-content"); content.focus(); at("mousedown", a.left + 4, a.top + a.height / 2, lines[7]); at("mousemove", b.left + 300, b.top + b.height / 2, document); at("mouseup", b.left + 300, b.top + b.height / 2, document); return "selected"; })()` },
      { wait: 500 },
      { eval: `(() => { const dt = new DataTransfer(); window.__dt = dt; document.querySelector(".cm-content").dispatchEvent(new DragEvent("dragstart", { bubbles: true, cancelable: true, dataTransfer: dt })); const form = document.querySelector("[data-link-drop]"); form.dispatchEvent(new DragEvent("dragover", { bubbles: true, cancelable: true, dataTransfer: dt })); return dt.types.join(","); })()` },
      { wait: 500 },
      { shot: "flow-drag-editor-selection-over.png" },
      { eval: `document.querySelector("[data-link-drop]").dispatchEvent(new DragEvent("drop", { bubbles: true, cancelable: true, dataTransfer: window.__dt })); 0` },
      { wait: 500 },
      { shot: "flow-drag-editor-selection-dropped.png" },
      draft,
    ]),
    job("landing", [
      { eval: typeInto("[data-link-drop] textarea", "[Card.tsx:2-4](file:///var/home/ankur/projects/thaali/src/components/Card.tsx#L2-L4)") },
      { wait: 300 },
      { eval: press("[data-link-drop] textarea", "Enter") },
      { wait: 1500 },
      { eval: `[...document.querySelectorAll(".chat-link")].filter((b) => b.textContent.includes("Card.tsx")).pop()?.click(); 0` },
      { wait: 2500 },
      { shot: "flow-drag-landing.png" },
      { eval: `[document.body.innerText.match(/Ln \\d+, Col \\d+/)?.[0], document.querySelector(".cm-activeLine")?.textContent].join(" | ")` },
    ]),
    job("reorder", [grab(listItem("grades.csv"), `(() => { const r = ${listItem("notes.json")}.getBoundingClientRect(); return { x: r.left + 60, y: r.top + 4 }; })()`), { wait: 400 }, { shot: "flow-drag-reorder-over.png" }, release, { wait: 800 }, { shot: "flow-drag-reorder-dropped.png" }, state, draft]),
  ];
}
