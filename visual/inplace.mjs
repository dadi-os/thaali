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
      { eval: press(field, "Enter") },
      { wait: 260 },
      shot("ide-new-folder-landed"),
      { wait: 1400 },
      shot("ide-new-folder-settled"),
      { eval: read("[role=treeitem]") },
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
      { eval: rightClick(treeRow("/package.json")) },
      { wait: 400 },
      { eval: menu("Rename") },
      { wait: 450 },
      shot("ide-rename-open"),
      { eval: `[document.activeElement?.selectionStart, document.activeElement?.selectionEnd].join("-")` },
      { eval: typeInto(field, "README.md") },
      { eval: press(field, "Enter") },
      { wait: 110 },
      shot("ide-rename-shaking"),
      { wait: 500 },
      shot("ide-rename-refused"),
      { eval: read("[role=alert]") },
      { eval: typeInto(field, "package.jsonc") },
      { eval: press(field, "Enter") },
      { wait: 900 },
      shot("ide-rename-kept"),
    ]),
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
        { eval: press(field, "Enter") },
        { wait: 1200 },
        shot("chaavi-new-folder-kept"),
        { eval: read("[role=treeitem]") },
      ],
      `${ORIGIN}/chaavi?fixtures=normal`,
    ),
    job(
      "ghar-tag-rename",
      [
        { eval: rightClick(".ghar-row") },
        { wait: 400 },
        { eval: menu("Rename") },
        { wait: 450 },
        shot("ghar-tag-rename-open"),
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
        { eval: press(sideField, "Enter") },
        { wait: 900 },
        shot("side-tab-rename-kept"),
        { eval: `JSON.stringify({ focused: document.activeElement?.getAttribute("aria-label"), rows: [...document.querySelectorAll(".web-side [role=listitem]")].map((r) => r.getAttribute("aria-label")).join(" | "), alerts: [...document.querySelectorAll("[role=alert]")].map((a) => a.textContent).join(" | ") })` },
      ],
      shells,
    ),
    job(
      "side-workspace-rename",
      [
        { eval: `${row(".web-side .web-section button.web-row", "School")}.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 200, clientY: 700 })); 0` },
        { wait: 400 },
        { eval: menu("Rename") },
        { wait: 450 },
        shot("side-workspace-rename-open"),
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
        { eval: typeInto(sideField, "Taxes") },
        { wait: 200 },
        { eval: readSide },
        { eval: press(sideField, "Escape") },
        { wait: 1200 },
        shot("side-new-workspace-kept"),
        { eval: readSide },
      ],
      url,
    ),
  ];
}
