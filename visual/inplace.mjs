/**
 * The in-place flows (`--flow inplace-…`): names typed where they stand, things made under a default name, refusals, undo and
 * the row's landing glow, each captured mid-motion and settled with what the page says read back, so a frame that did nothing is caught.
 */
import { ORIGIN } from "./harness.mjs";

const typeInto = (selector, value) =>
  `(() => { const el = document.querySelector(${JSON.stringify(selector)}); Object.getOwnPropertyDescriptor(el.constructor.prototype, "value").set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event("input", { bubbles: true })); })(); 0`;
const press = (selector, key) => `document.querySelector(${JSON.stringify(selector)}).dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(key)}, bubbles: true, cancelable: true })); 0`;
const rightClick = (selector) =>
  `(() => { const el = document.querySelector(${JSON.stringify(selector)}); if (!el) return console.error("nothing at ${selector.replace(/"/g, "")}"); const r = el.getBoundingClientRect(); el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: r.left + Math.min(40, r.width / 2), clientY: r.top + r.height / 2 })); })(); 0`;
const menu = (label) => `[...document.querySelectorAll("[role=menuitem]")].find((r) => r.textContent.trim().startsWith(${JSON.stringify(label)}))?.click(); 0`;
const read = (selector) => `[...document.querySelectorAll(${JSON.stringify(selector)})].map((r) => (r.value ?? "") + r.textContent.trim().replace(/\\s+/g, " ")).join(" | ") || "none"`;
const field = "input[aria-label$='name']";
/**
 * Where a name's text stands and in what type: `"field"` reads the editable name (focused), `"label"` the shown text equal to
 * `text`. Stored under `key`; `same` compares the two, to the pixel, so a name that moves as it becomes editable is caught.
 */
const measure = (key, kind, text = "", scope = "body") =>
  `(() => { const m = (window.__m ??= {}); const at = (el, rect) => { const cs = getComputedStyle(el); return { x: Math.round(rect.left * 2) / 2, cy: Math.round((rect.top + rect.height / 2) * 2) / 2, font: [cs.fontSize, cs.fontWeight, cs.letterSpacing, cs.fontFamily.split(",")[0]].join(" ") }; };
    if (${JSON.stringify(kind)} === "field") { const el = document.activeElement; const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); m[${JSON.stringify(key)}] = at(el, { left: r.left + parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth), top: r.top, height: r.height }); }
    else { let node = null; for (const root of document.querySelectorAll(${JSON.stringify(scope)})) { const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT); while ((node = walk.nextNode())) { if (node.textContent.trim() === ${JSON.stringify(text)} && node.parentElement.getClientRects().length > 0 && !node.parentElement.closest("[role=menu],[role=alert],header")) break; } if (node) break; } if (!node) return "no label " + ${JSON.stringify(text)}; const range = document.createRange(); range.selectNodeContents(node); m[${JSON.stringify(key)}] = at(node.parentElement, range.getBoundingClientRect()); }
    return JSON.stringify(m[${JSON.stringify(key)}]); })()`;
const same = (a, b) => `(() => { const m = window.__m ?? {}; const p = m[${JSON.stringify(a)}], q = m[${JSON.stringify(b)}]; if (!p || !q) return "unmeasured"; return JSON.stringify({ dx: q.x - p.x, dy: q.cy - p.cy, font: p.font === q.font ? "same" : p.font + " vs " + q.font }); })()`;

export function inPlaceJobs() {
  const job = (name, steps, url = `${ORIGIN}/?fixtures=web-files`) => ({ name: `flow-inplace-${name}`, url, width: 1440, height: 900, settleMs: 2500, steps });
  const shot = (name) => ({ shot: `flow-inplace-${name}.png` });
  const project = [{ eval: `[...document.querySelectorAll("[role=listitem]")].find((el) => el.textContent.includes("thaali"))?.click(); 0` }, { wait: 1400 }];
  const treeRow = (suffix) => `[role=treeitem][data-path$="${suffix}"]`;
  return [
    job("ide-new-folder", [
      ...project,
      { eval: rightClick(treeRow("/src")) },
      { wait: 400 },
      { eval: menu("New folder") },
      { wait: 70 },
      shot("ide-new-folder-opening"),
      { wait: 400 },
      shot("ide-new-folder-open"),
      { eval: read(field) },
      { eval: `[document.activeElement?.getAttribute("aria-label"), document.activeElement?.selectionStart, document.activeElement?.selectionEnd].join(" ")` },
      { eval: typeInto(field, "drafts") },
      { eval: measure("edit", "field") },
      { eval: press(field, "Enter") },
      { wait: 260 },
      shot("ide-new-folder-landed"),
      { wait: 1400 },
      shot("ide-new-folder-settled"),
      { eval: read("[role=treeitem]") },
      { eval: measure("shown", "label", "drafts", "aside[aria-label=Files]") },
      { eval: same("edit", "shown") },
    ]),
    job("ide-new-file-escape", [
      ...project,
      { eval: rightClick("aside[aria-label=Files] [role=tree]") },
      { wait: 400 },
      { eval: menu("New file") },
      { wait: 450 },
      shot("ide-new-file-open"),
      { eval: `document.activeElement?.getAttribute("aria-label") ?? "nothing focused"` },
      { eval: press(field, "Escape") },
      { wait: 900 },
      shot("ide-new-file-kept"),
      { eval: read("header nav") },
    ]),
    job("ide-rename-refused", [
      ...project,
      { eval: measure("shown", "label", "package.json", "aside[aria-label=Files]") },
      { eval: rightClick(treeRow("/package.json")) },
      { wait: 400 },
      { eval: menu("Rename") },
      { wait: 450 },
      shot("ide-rename-open"),
      { wait: 600 },
      shot("ide-rename-open-later"),
      { eval: `[document.activeElement?.tagName, document.activeElement?.selectionStart, document.activeElement?.selectionEnd, document.hasFocus()].join(" ")` },
      { eval: measure("edit", "field") },
      { eval: same("shown", "edit") },
      { eval: `[document.activeElement?.selectionStart, document.activeElement?.selectionEnd].join("-")` },
      { eval: typeInto(field, "README.md") },
      { eval: press(field, "Enter") },
      { wait: 110 },
      shot("ide-rename-shaking"),
      { wait: 500 },
      shot("ide-rename-refused"),
      { eval: read("[role=alert]") },
      { eval: `JSON.stringify({ field: document.querySelector("${field.replace(/"/g, '\\"')}")?.getBoundingClientRect(), why: document.querySelector("[role=alert].tooltip-bubble")?.getBoundingClientRect(), line: (() => { const l = document.querySelector(".inline-name-line"); if (!l) return null; const cs = getComputedStyle(l); return { rect: l.getBoundingClientRect(), deco: cs.textDecoration, opacity: cs.opacity, transform: cs.transform, color: getComputedStyle(document.activeElement).color }; })() })` },
      { eval: typeInto(field, "package.jsonc") },
      { eval: press(field, "Enter") },
      { wait: 900 },
      shot("ide-rename-kept"),
    ]),
    job("ide-move-panel", [
      ...project,
      { eval: rightClick(treeRow("/package.json")) },
      { wait: 400 },
      { eval: menu("Move") },
      { wait: 120 },
      shot("ide-move-opening"),
      { wait: 600 },
      shot("ide-move-open"),
      { eval: read("[role=dialog]") },
    ]),
    ...addressJobs(job, shot, project, treeRow),
    ...menuJobs(job, shot, project, treeRow),
    job("ide-trash-undo", [
      ...project,
      { eval: rightClick(treeRow("/tsconfig.json")) },
      { wait: 400 },
      { eval: menu("Move to trash") },
      { wait: 90 },
      shot("ide-trash-arriving"),
      { wait: 700 },
      shot("ide-trash-undo-row"),
      { eval: read("[data-undo-row]") },
      { eval: `[...document.querySelectorAll("[data-undo-row] button")].find((b) => b.textContent === "Undo")?.click(); 0` },
      { wait: 300 },
      shot("ide-trash-put-back"),
      { wait: 900 },
      { eval: `JSON.stringify({ undoRow: !!document.querySelector("[data-undo-row]"), back: !!document.querySelector('${treeRow("/tsconfig.json")}') })` },
    ]),
    ...sidebarJobs(job, shot),
    ...promptJobs(job, shot),
    job(
      "chaavi-new-folder",
      [
        { eval: `document.querySelector("button[aria-label='New folder']").click(); 0` },
        { wait: 80 },
        shot("chaavi-new-folder-opening"),
        { wait: 400 },
        shot("chaavi-new-folder-open"),
        { eval: read(field) },
        { eval: typeInto(field, "Banking") },
        { eval: press(field, "Enter") },
        { wait: 400 },
        shot("chaavi-new-folder-refused"),
        { eval: read("[role=alert]") },
        { eval: typeInto(field, "Travel") },
        { eval: measure("edit", "field") },
        { eval: press(field, "Enter") },
        { wait: 1200 },
        shot("chaavi-new-folder-kept"),
        { eval: read("[role=treeitem]") },
        { eval: measure("shown", "label", "Travel", "[role=tree]") },
        { eval: same("edit", "shown") },
      ],
      `${ORIGIN}/chaavi?fixtures=normal`,
    ),
    job(
      "chaavi-item-delete-asks",
      [
        { eval: `document.querySelector("button[aria-current]")?.dispatchEvent(new MouseEvent("click", { bubbles: true, detail: 0 })); 0` },
        { wait: 700 },
        { eval: `document.querySelector("button[aria-label='Delete item']").click(); 0` },
        { wait: 110 },
        shot("chaavi-item-delete-arming"),
        { wait: 1200 },
        shot("chaavi-item-delete-armed"),
        { eval: `JSON.stringify({ armed: document.querySelector("button[data-armed]")?.textContent ?? null, focused: document.activeElement?.getAttribute("aria-label") })` },
      ],
      `${ORIGIN}/chaavi?fixtures=normal`,
    ),
    job(
      "ghar-tag-delete-undo",
      [
        { eval: rightClick(".ghar-row") },
        { wait: 400 },
        { eval: menu("Delete tag") },
        { wait: 900 },
        shot("ghar-tag-delete-undo"),
        { eval: read("[data-undo-row]") },
      ],
      `${ORIGIN}/ghar?fixtures=normal`,
    ),
    job(
      "system-forget-asks",
      [
        { eval: `[...document.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Forget this device")?.scrollIntoView({ block: "center" }); 0` },
        { wait: 300 },
        { eval: `[...document.querySelectorAll("button")].find((b) => b.getAttribute("aria-label") === "Forget this device")?.click(); 0` },
        { wait: 450 },
        shot("system-forget-armed"),
        { wait: 1200 },
        shot("system-forget-armed-later"),
        { eval: `(() => { const b = document.querySelector("button[data-armed]"); if (!b) return "not armed"; const cs = getComputedStyle(b); return JSON.stringify({ label: b.getAttribute("aria-label"), bg: cs.backgroundColor, color: cs.color, inline: b.getAttribute("style"), cls: b.className }); })()` },
      ],
      `${ORIGIN}/system?fixtures=normal`,
    ),
    job(
      "system-add-device",
      [
        { eval: `[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Add a device")?.click(); 0` },
        { wait: 120 },
        shot("system-add-device-opening"),
        { wait: 700 },
        shot("system-add-device-open"),
        { eval: read("[role=region][aria-label='Add a device']") },
      ],
      `${ORIGIN}/system?fixtures=normal`,
    ),
    job(
      "ghar-side-panels",
      [
        { eval: `[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "New tag")?.click(); 0` },
        { wait: 900 },
        shot("ghar-new-tag-panel"),
        { eval: `[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Add device")?.click(); 0` },
        { wait: 900 },
        shot("ghar-add-device-panel"),
        { eval: `JSON.stringify([...document.querySelectorAll("[role=region]")].map((el) => el.getAttribute("aria-label")).concat([...document.querySelectorAll("[role=dialog]")].map(() => "dialog")))` },
      ],
      `${ORIGIN}/ghar?fixtures=normal`,
    ),
    job(
      "chat-camera",
      [
        { eval: `[...document.querySelectorAll("button")].find((b) => b.textContent.includes("Talk to Dadi"))?.click(); 0` },
        { wait: 900 },
        { eval: `[...document.querySelectorAll("button[aria-label=Add]")].at(-1)?.click(); 0` },
        { wait: 500 },
        { eval: `[...document.querySelectorAll("[role=menuitem]")].find((b) => b.textContent.includes("Take a photo"))?.click(); 0` },
        { wait: 140 },
        shot("chat-camera-opening"),
        { wait: 1100 },
        shot("chat-camera"),
        { eval: `JSON.stringify({ panel: document.querySelector(".camera-panel")?.getBoundingClientRect() ?? null, add: [...document.querySelectorAll("button[aria-label=Add]")].at(-1)?.getBoundingClientRect() ?? null })` },
      ],
      `${ORIGIN}/?fixtures=normal`,
    ),
    job(
      "planner-someday",
      [
        { eval: `[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "Someday")?.click(); 0` },
        { wait: 140 },
        shot("planner-someday-swapping"),
        { wait: 1100 },
        shot("planner-someday"),
        { eval: `JSON.stringify({ dialogs: document.querySelectorAll("[role=dialog]").length, url: location.search, pressed: document.querySelector("button[aria-pressed=true]")?.textContent ?? null })` },
        { eval: `document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); 0` },
        { wait: 900 },
        { eval: `location.search` },
      ],
      `${ORIGIN}/planner?view=week&clock=11:00&fixtures=normal`,
    ),
    job(
      "chaavi-item-form",
      [
        { eval: `[...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "New item")?.click(); 0` },
        { wait: 1000 },
        shot("chaavi-new-item"),
        { eval: `JSON.stringify({ form: document.querySelector("[role=form]")?.getAttribute("aria-label") ?? null, dialogs: document.querySelectorAll("[role=dialog]").length, focused: document.activeElement?.getAttribute("aria-label") ?? document.activeElement?.tagName })` },
        { eval: `document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); 0` },
        { wait: 700 },
        { eval: `document.querySelector("[role=form]") === null ? "left" : "still open"` },
      ],
      `${ORIGIN}/chaavi?fixtures=normal`,
    ),
    job(
      "chaavi-columns",
      [
        shot("chaavi-columns-default"),
        { eval: `(() => { const key = (label) => document.querySelector("[role=separator][aria-label='" + label + "']").dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true, cancelable: true })); key("Resize folders"); key("Resize items"); [...document.querySelectorAll("button")].find((b) => b.textContent.trim() === "New item").click(); })(); 0` },
        { wait: 700 },
        shot("chaavi-columns-narrowed"),
        { eval: `JSON.stringify({ folders: localStorage.getItem("thaali.chaaviFoldersWidth"), list: localStorage.getItem("thaali.chaaviListWidth"), form: Math.round(document.querySelector("[role=form]").getBoundingClientRect().width), chosen: [...document.querySelectorAll("[data-page=chaavi] [aria-current=true], main [aria-current=true]")].map((row) => row.textContent.slice(0, 20) + " " + getComputedStyle(row).backgroundColor) })` },
        { eval: `(() => { for (const label of ["Resize folders", "Resize items"]) document.querySelector("[role=separator][aria-label='" + label + "']").dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true, cancelable: true })); })(); 0` },
        { wait: 300 },
        shot("chaavi-columns-widest"),
        { eval: `(() => { for (const label of ["Resize folders", "Resize items"]) document.querySelector("[role=separator][aria-label='" + label + "']").dispatchEvent(new MouseEvent("dblclick", { bubbles: true })); return JSON.stringify({ reset: localStorage.getItem("thaali.chaaviListWidth") === null }); })()` },
      ],
      `${ORIGIN}/chaavi?fixtures=normal`,
    ),
    job(
      "ghar-tag-rename",
      [
        { eval: measure("shown", "label", "all lights", ".ghar-row") },
        { eval: rightClick(".ghar-row") },
        { wait: 400 },
        { eval: menu("Rename") },
        { wait: 450 },
        shot("ghar-tag-rename-open"),
        { eval: measure("edit", "field") },
        { eval: same("shown", "edit") },
        { eval: read("input[aria-label='Tag name']") },
        { eval: press("input[aria-label='Tag name']", "Escape") },
        { wait: 500 },
        shot("ghar-tag-rename-left"),
      ],
      `${ORIGIN}/ghar?fixtures=normal`,
    ),
  ];
}

/** The workspace sidebar: a terminal tab renamed by F2 in its row (`web-terminals`), and on `web-folders` a workspace renamed from its menu, a new workspace kept by Escape. */
function sidebarJobs(job, shot) {
  const url = `${ORIGIN}/?fixtures=web-folders`;
  const shells = `${ORIGIN}/?fixtures=web-terminals`;
  const row = (selector, text) => `[...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.textContent.includes(${JSON.stringify(text)}))`;
  const opened = [{ eval: `${row("[data-folder]", "Course project")}?.click(); 0` }, { wait: 900 }];
  const sideField = ".web-side input";
  const focusedKey = (k) => `document.activeElement.dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(k)}, bubbles: true, cancelable: true })); 0`;
  const readSide = `JSON.stringify({ field: document.activeElement?.getAttribute("aria-label") ?? null, value: document.activeElement?.value ?? null, heading: document.querySelector(".web-side header")?.textContent?.trim() ?? null, workspaces: [...document.querySelectorAll(".web-side .web-section .web-title, .web-side .web-section input")].map((e) => e.value || e.textContent).join(" | ") })`;
  const buildRow = `document.querySelector('.web-side [role=listitem][aria-label="build"]')`;
  return [
    job(
      "side-shell-end-asks",
      [
        { eval: `${buildRow}.dispatchEvent(new PointerEvent("pointerover", { bubbles: true })); 0` },
        { eval: `JSON.stringify({ danger: ${buildRow}.querySelector(".web-close").hasAttribute("data-danger"), label: ${buildRow}.querySelector(".web-close").getAttribute("aria-label") })` },
        { eval: `${buildRow}.querySelector(".web-close").click(); 0` },
        { wait: 400 },
        { eval: `${buildRow}.querySelector(".web-close").click(); 0` },
        { wait: 90 },
        shot("side-shell-end-arming"),
        { wait: 400 },
        shot("side-shell-end-armed"),
        { eval: `JSON.stringify({ armed: ${buildRow}?.hasAttribute("data-armed"), text: ${buildRow}?.textContent, label: ${buildRow}?.querySelector(".web-close").getAttribute("aria-label") })` },
        { eval: `${buildRow}.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); 0` },
        { wait: 400 },
        { eval: `JSON.stringify({ armedAfterEscape: ${buildRow}?.hasAttribute("data-armed") })` },
        { eval: `${buildRow}.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 2700 / 2, clientY: 400 })); 0` },
        { wait: 400 },
        { eval: menu("Delete tab") },
        { wait: 120 },
        shot("side-shell-menu-arming"),
        { wait: 400 },
        shot("side-shell-menu-armed"),
        { eval: `JSON.stringify({ row: document.querySelector("[role=menuitem][data-armed]")?.textContent ?? null })` },
      ],
      shells,
    ),
    job(
      "side-drag-move",
      [
        {
          eval: `(() => {
            const from = ${row(".web-side [role=listitem]", "Gradebook")};
            const to = ${row(".web-side .web-section button.web-row", "Literature")};
            const a = from.getBoundingClientRect(), b = to.getBoundingClientRect();
            const at = (x, y) => ({ bubbles: true, cancelable: true, clientX: x, clientY: y, pointerId: 1, button: 0, isPrimary: true, pointerType: "mouse" });
            from.dispatchEvent(new PointerEvent("pointerdown", at(a.left + 40, a.top + a.height / 2)));
            const steps = 12;
            for (let i = 1; i <= steps; i++) window.dispatchEvent(new PointerEvent("pointermove", at(a.left + 40, a.top + a.height / 2 + ((b.top + b.height / 2 - a.top - a.height / 2) * i) / steps)));
            window.__drop = () => window.dispatchEvent(new PointerEvent("pointerup", at(b.left + 40, b.top + b.height / 2)));
            return 0;
          })()`,
        },
        { wait: 1600 },
        shot("side-drag-carrying-early"),
        { wait: 1500 },
        shot("side-drag-carrying"),
        { eval: `JSON.stringify({ targets: [...document.querySelectorAll(".web-side [data-target]")].map((el) => el.textContent.trim().slice(0, 14)), hot: [...document.querySelectorAll(".web-side [data-hot]")].map((el) => el.textContent.trim().slice(0, 14)), agentsInert: document.querySelector("[data-agent-folder]")?.hasAttribute("data-inert") ?? null })` },
        { eval: `window.__drop(); 0` },
        { wait: 900 },
        shot("side-drag-dropped"),
        { eval: `${row(".web-side .web-section button.web-row", "Literature")}.click(); 0` },
        { wait: 900 },
        shot("side-drag-arrived"),
        { eval: `JSON.stringify([...document.querySelectorAll(".web-side [role=listitem]")].map((el) => el.textContent.trim().slice(0, 24)))` },
      ],
      url,
    ),
    job(
      "side-workspace-delete-asks",
      [
        { eval: `${row(".web-side .web-section button.web-row", "School")}.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 2600 / 2, clientY: 700 })); 0` },
        { wait: 400 },
        { eval: menu("Delete workspace") },
        { wait: 120 },
        shot("side-workspace-delete-arming"),
        { wait: 400 },
        shot("side-workspace-delete-armed"),
        { eval: `JSON.stringify({ row: document.querySelector("[role=menuitem][data-armed]")?.textContent ?? null })` },
        { eval: `document.querySelector("[role=menuitem][data-armed]").click(); 0` },
        { wait: 900 },
        shot("side-workspace-deleted"),
        { eval: readSide },
      ],
      url,
    ),
    job(
      "side-tab-rename",
      [
        { eval: `document.querySelector(".web-side [role=listitem][data-kind=terminal]").focus(); 0` },
        { eval: focusedKey("F2") },
        { wait: 70 },
        shot("side-tab-rename-opening"),
        { wait: 400 },
        shot("side-tab-rename-open"),
        { eval: readSide },
        { eval: typeInto(sideField, "Build shell") },
        { eval: measure("edit", "field") },
        { eval: press(sideField, "Enter") },
        { wait: 900 },
        shot("side-tab-rename-kept"),
        { eval: measure("shown", "label", "Build shell", ".web-side") },
        { eval: same("edit", "shown") },
        { eval: `JSON.stringify({ focused: document.activeElement?.getAttribute("aria-label"), rows: [...document.querySelectorAll(".web-side [role=listitem]")].map((r) => r.getAttribute("aria-label")).join(" | "), alerts: [...document.querySelectorAll("[role=alert]")].map((a) => a.textContent).join(" | ") })` },
      ],
      shells,
    ),
    job(
      "side-workspace-rename",
      [
        { eval: measure("shown", "label", "School", ".web-side .web-ws") },
        { eval: `${row(".web-side .web-section button.web-row", "School")}.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 200, clientY: 700 })); 0` },
        { wait: 400 },
        { eval: menu("Rename") },
        { wait: 450 },
        shot("side-workspace-rename-open"),
        { eval: measure("edit", "field") },
        { eval: same("shown", "edit") },
        { eval: readSide },
        { eval: press(sideField, "Escape") },
        { wait: 600 },
        shot("side-workspace-rename-left"),
        { eval: readSide },
      ],
      url,
    ),
    job(
      "side-new-workspace",
      [
        { eval: `document.querySelector(".web-side button[aria-label='New workspace']").click(); 0` },
        { wait: 80 },
        shot("side-new-workspace-opening"),
        { wait: 400 },
        shot("side-new-workspace-open"),
        { eval: measure("edit", "field") },
        { eval: typeInto(sideField, "Taxes") },
        { wait: 200 },
        { eval: readSide },
        { eval: press(sideField, "Escape") },
        { wait: 1200 },
        shot("side-new-workspace-kept"),
        { eval: readSide },
        { eval: measure("shown", "label", "New workspace", ".web-side .web-ws") },
        { eval: same("edit", "shown") },
      ],
      url,
    ),
  ];
}

/** A page's questions (`web-viewer`, tab Lab 4): each asked in the sheet under the toolbar, caught as it drops and settled. */
function promptJobs(job, shot) {
  const shown = `Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "visible" }); document.dispatchEvent(new Event("visibilitychange"));`;
  const open = { eval: `${shown} [...document.querySelectorAll("[role=listitem]")].find((el) => el.textContent.includes("Lab 4"))?.click(); 0` };
  const ask = (kind, payload) => ({ eval: `window.__fixtures.emit("nas", "/events?v=4", ${JSON.stringify({ type: "tab_prompt", tab: "t4", prompt: { id: `p-${kind}`, kind, created_at: "2026-12-24T12:00:00Z", payload } })}); 0` });
  const one = (name, kind, payload) =>
    job(
      `prompt-${name}`,
      [open, { wait: 1500 }, ask(kind, payload), { wait: 110 }, shot(`prompt-${name}-dropping`), { wait: 700 }, shot(`prompt-${name}`), { eval: `JSON.stringify({ sheet: document.querySelector(".sheet")?.getBoundingClientRect() ?? null, focused: document.activeElement?.tagName + ":" + (document.activeElement?.textContent ?? "").slice(0, 20) })` }],
      `${ORIGIN}/?fixtures=web-viewer`,
    );
  return [
    one("confirm", "dialog", { type: "confirm", message: "Delete this draft?" }),
    one("auth", "auth", { origin: "https://canvas.example.edu", scheme: "Basic", realm: "Biology 201", proxy: false }),
    one("files", "file_chooser", { multiple: true, accept: [".pdf", "image/*"] }),
  ];
}

/** The file tab's address: its header in a folder, a text file and an image, then the finder opened from it (recents, a name, a path, nothing). */
function addressJobs(job, shot, project, treeRow) {
  const open = (suffix) => ({ eval: `document.querySelector(${JSON.stringify(treeRow(suffix))})?.click(); 0` });
  const type = (text) => ({ eval: `(() => { const i = document.querySelector("input[aria-label='Find a file or folder']"); if (!i) return "no field"; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(i, ${JSON.stringify(text)}); i.dispatchEvent(new Event("input", { bubbles: true })); return 0; })()` });
  const rows = { eval: `JSON.stringify([...document.querySelectorAll("#place-finder [role=option], #place-finder [role=status]")].slice(0, 6).map((r) => r.textContent.trim()))` };
  const head = { eval: `JSON.stringify((() => { const h = document.querySelector(".file-head header"); const bar = document.querySelector(".file-address").getBoundingClientRect(); return { bar: [Math.round(bar.left), Math.round(bar.width)], hint: (() => { const h = document.querySelector(".file-address__hint"); return h === null ? "none" : getComputedStyle(h).visibility + " " + h.scrollWidth + "/" + h.clientWidth; })(), facts: document.querySelector(".file-head__facts")?.textContent ?? null, branch: document.querySelector(".file-head__branch")?.textContent ?? null, tip: document.querySelector(".file-head__branch")?.title ?? null, height: h.getBoundingClientRect().height }; })())` };
  const views = (suffix) => [
    { wait: 2500 },
    ...project,
    open("/src"),
    { wait: 2600 },
    shot(`address-folder${suffix}`),
    head,
    open("/src/App.tsx"),
    { wait: 2600 },
    shot(`address-text${suffix}`),
    head,
    open("/docs"),
    { wait: 900 },
    open("/docs/diagram.svg"),
    { wait: 2600 },
    shot(`address-image${suffix}`),
    head,
  ];
  const go = (text) => [
      { eval: `(document.querySelector(".file-address__hint") ?? document.querySelector(".file-address"))?.click(); 0` },
      { wait: 400 },
      type(text),
      { wait: 500 },
      { eval: `document.querySelector("input[aria-label='Find a file or folder']")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })); 0` },
      { wait: 2600 },
    ];
  const narrow = [...project, ...go("src/"), shot("address-folder-narrow"), head, ...go("App.tsx"), shot("address-text-narrow"), head, ...go("diagram.svg"), shot("address-image-narrow"), head];
  return [
    job("address-views", views("")),
    { ...job("address-narrow", narrow), width: 900 },
    job("address-finder", [
      ...project,
      open("/src"),
      { wait: 1200 },
      { eval: `document.querySelector(".file-address__hint")?.click(); 0` },
      { wait: 900 },
      shot("address-recents"),
      rows,
      type("card"),
      { wait: 900 },
      shot("address-matches"),
      rows,
      type("thaali/src/co"),
      { wait: 900 },
      shot("address-path-query"),
      rows,
      type("qqqzz"),
      { wait: 900 },
      shot("address-no-match"),
      rows,
      { eval: `document.querySelector("input[aria-label='Find a file or folder']")?.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); 0` },
      { wait: 600 },
      { eval: `document.querySelector("nav[aria-label=Path]")?.textContent ?? "no address"` },
    ]),
  ];
}

/** The sidebar's menus once they repeat no gesture: a pinned tab away from its pin (Return to …), a temporary tab, a workspace; rows read back. */
function menuJobs(job, shot, project, treeRow) {
  const items = { eval: `JSON.stringify([...document.querySelectorAll("[role=menuitem]")].map((r) => r.textContent.trim().replace(/\\s+/g, " ")))` };
  const away = { wait: 500 };
  const escape = { eval: `document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); 0` };
  return [
    job("tree-menu", [{ wait: 3000 }, ...project, { wait: 2600 }, { eval: rightClick(treeRow("/package.json")) }, { wait: 1500 }, shot("menu-tree"), items]),
    job(
      "tab-menus",
      [
        { eval: rightClick('.web-side [role=listitem][aria-label="Pinned, gone elsewhere"]') },
        { wait: 900 },
        shot("menu-tab-pinned"),
        items,
        escape,
        away,
        { eval: rightClick('.web-side [role=listitem][aria-label="Live page"]') },
        { wait: 900 },
        shot("menu-tab-temporary"),
        items,
        escape,
        away,
        { eval: rightClick('.web-side [aria-label="Literature"]') },
        { wait: 900 },
        shot("menu-workspace"),
        items,
      ],
      `${ORIGIN}/?fixtures=web-states`,
    ),
  ];
}
