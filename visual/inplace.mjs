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
  ];
}
