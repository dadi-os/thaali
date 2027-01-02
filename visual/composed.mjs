/**
 * Composed tabs (`--flow composed`): several panes in one tab, driven in the whole app on the `web-composed` scenario (a pinned tab of three panes away from its pinned arrangement, a temporary one of two
 * pages, a full one of four, and ordinary tabs beside them). Each state is captured and what the view holds is read back as text, so a frame that did nothing is caught. `SNAP_DARK=1` for the dark scheme.
 */
import { ORIGIN } from "./harness.mjs";
import { tabRow } from "./links.mjs";

const FIELD = ".cmd-bar input";
const type = (value) => ({
  eval: `(() => { const el = document.querySelector(${JSON.stringify(FIELD)}); el.focus(); Object.getOwnPropertyDescriptor(el.constructor.prototype, "value").set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event("input", { bubbles: true })); })(); 0`,
});
const key = (name, extra = {}) => ({ eval: `document.querySelector(${JSON.stringify(FIELD)}).dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(name)}, bubbles: true, cancelable: true, ...${JSON.stringify(extra)} })); 0` });
/** The stand-in engine has no default-browser answer, and says so once: that toast is put away so it is not in every frame. */
const quiet = { eval: `document.querySelector("[role=alert] button[aria-label], .toast button")?.click(); 0` };
const open = (id) => [{ eval: `${tabRow(id)}?.click(); 0` }, { waitFor: `document.querySelector(".cmd-bar[data-place=dock]")` }, { wait: 2200 }, quiet, { wait: 400 }];
const pointer = (kind, x, y, extra = "") => `new PointerEvent("${kind}", { bubbles: true, cancelable: true, button: 0, buttons: 1, pointerId: 1, pointerType: "mouse", clientX: ${x}, clientY: ${y}${extra} })`;
/** Where in an element, as fractions of its box. */
const at = (find, fx = 0.5, fy = 0.5) => `(() => { const el = ${find}; if (!el) throw new Error("nothing at " + ${JSON.stringify(find)}); const r = el.getBoundingClientRect(); return { el, x: r.left + r.width * ${fx}, y: r.top + r.height * ${fy} }; })()`;
/** Picks up what `from` finds and carries it to `to`, held there. */
const carry = (from, to) => ({
  eval: `(() => { const s = ${from}; const t = ${to}; window.__drag = { s, t }; s.el.dispatchEvent(${pointer("pointerdown", "s.x", "s.y")}); window.dispatchEvent(${pointer("pointermove", "s.x + 12", "s.y + 12")}); window.dispatchEvent(${pointer("pointermove", "(s.x + t.x) / 2", "(s.y + t.y) / 2")}); window.dispatchEvent(${pointer("pointermove", "t.x", "t.y")}); window.dispatchEvent(${pointer("pointermove", "t.x + 1", "t.y")}); return "held"; })()`,
});
const release = { eval: `(() => { const { t } = window.__drag; window.dispatchEvent(${pointer("pointerup", "t.x + 1", "t.y")}); return "released"; })()` };
const row = (id) => at(tabRow(id), 0.3, 0.5);
const cap = (id) => at(`document.querySelector('.pane[data-pane="${id}"] .pane-cap')`, 0.3, 0.5);
const view = (fx, fy) => at(`document.querySelector(".panes")`, fx, fy);
const pane = (id, fx, fy) => at(`document.querySelector('.pane[data-pane="${id}"]')`, fx, fy);
const rightClick = (find) => ({ eval: `(() => { const p = ${find}; p.el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: p.x, clientY: p.y })); })(); 0` });
const press = (find) => ({ eval: `(() => { const p = ${find}; p.el.dispatchEvent(${pointer("pointerdown", "p.x", "p.y")}); p.el.dispatchEvent(${pointer("pointerup", "p.x", "p.y")}); p.el.click(); })(); 0` });
/** What the view holds, as text: each pane with its box, the focused one, the bed, and the sidebar's rows. */
const read = {
  eval: `(() => { const box = (el) => { const r = el.getBoundingClientRect(); return [r.left, r.top, r.width, r.height].map(Math.round).join(","); }; return JSON.stringify({ panes: [...document.querySelectorAll(".pane")].map((el) => (el.hasAttribute("data-focused") ? "> " : "") + (el.getAttribute("aria-label") ?? el.dataset.pane) + " " + box(el)), bed: document.querySelector(".pane-bed") ? box(document.querySelector(".pane-bed")) : null, seams: document.querySelectorAll(".pane-seam").length, bar: document.querySelector(".cmd-bar")?.dataset.mode ?? null, field: document.querySelector(".cmd-bar input")?.value ?? null, says: document.querySelector(".cmd-says, .cmd-foot")?.textContent?.trim() ?? null, pages: [...document.querySelectorAll("[data-mock-page-view]")].filter((el) => el.style.display !== "none").map((el) => el.dataset.mockPageView + " " + box(el)), rows: [...document.querySelectorAll(".web-side [role=listitem]")].map((el) => el.textContent.trim().slice(0, 18)) }); })()`,
};
/** Ends the motions that have an end, so a shot is the state reached. A window that is not seen lays nothing out until it is pictured, so each state is pictured twice: what follows a layout (a page view moving to its pane) is in the second. */
const ended = { eval: `document.getAnimations().forEach((one) => { try { one.finish(); } catch { /* it has no end */ } }); 0` };

export function composedJobs() {
  const job = (name, steps, { width = 1440, height = 900, still = true } = {}) => ({
    name: `flow-composed-${name}`,
    url: `${ORIGIN}/?fixtures=web-composed`,
    width,
    height,
    settleMs: 2500,
    steps: [...steps, quiet, { wait: 700 }, ...(still ? [ended, { wait: 200 }] : []), { shot: `flow-composed-${name}.png` }, { wait: 300 }, { shot: `flow-composed-${name}.png` }, read],
  });
  const seam = (index) => at(`document.querySelectorAll(".pane-seam")[${index}]`);
  return [
    job("01-three-panes", open("cw1")),
    job("02-two-pages", open("cw2")),
    job("03-four-panes", open("cw3")),
    job("04-focus-second", [...open("cw1"), press(pane("cp2", 0.5, 0.5)), { wait: 400 }]),
    job("05-split-typing", [...open("k1"), type(":spl"), { wait: 500 }]),
    job("06-split-open", [...open("k1"), type(":split "), { wait: 900 }]),
    job("07-split-shell", [...open("k1"), type(":split "), { wait: 700 }, type(":shell "), { wait: 900 }]),
    job("08-split-chosen", [...open("k1"), type(":split "), { wait: 700 }, type(":shell "), { wait: 700 }, key("Enter"), { wait: 2200 }]),
    job("09-split-escape", [...open("k1"), type(":split "), { wait: 700 }, key("Escape"), { wait: 900 }]),
    job("10-split-full", [...open("cw3"), type(":split ")]),
    job("11-drop-right", [...open("k1"), carry(row("k2"), view(0.85, 0.5)), { wait: 700 }]),
    job("12-drop-bottom", [...open("k1"), carry(row("k5"), view(0.5, 0.88)), { wait: 700 }]),
    job("13-dropped", [...open("k1"), carry(row("k2"), view(0.85, 0.5)), { wait: 500 }, release, { wait: 1500 }]),
    job("14-drop-into-three", [...open("cw1"), carry(row("k2"), pane("cp1", 0.5, 0.85)), { wait: 700 }]),
    job("15-drop-refused", [...open("cw3"), carry(row("k2"), view(0.85, 0.5)), { wait: 700 }]),
    job("16-swap", [...open("cw1"), carry(cap("cp2"), cap("cp3")), { wait: 700 }]),
    job("17-arrange", [...open("cw1"), carry(cap("cp3"), pane("cp1", 0.5, 0.9)), { wait: 700 }]),
    job("17b-arrange-no-room", [...open("cw1"), carry(cap("cp3"), pane("cp1", 0.1, 0.5)), { wait: 700 }]),
    job("18-pane-out", [...open("cw1"), carry(cap("cp3"), at(tabRow("k2"), 0.3, 0.9)), { wait: 700 }]),
    job("19-pane-out-dropped", [...open("cw1"), carry(cap("cp3"), at(tabRow("k2"), 0.3, 0.9)), { wait: 500 }, release, { wait: 1500 }]),
    job("20-row-beside", [...open("k1"), carry(row("k5"), at(tabRow("k2"), 0.7, 0.5)), { wait: 400 }]),
    job("21-seam-hover", [...open("cw1"), { eval: `(() => { const p = ${seam(0)}; p.el.dispatchEvent(new PointerEvent("pointerover", { bubbles: true, clientX: p.x, clientY: p.y })); p.el.focus(); })(); 0` }, { wait: 400 }]),
    job("22-seam-dragged", [...open("cw1"), { eval: `(() => { const p = ${seam(0)}; p.el.dispatchEvent(${pointer("pointerdown", "p.x", "p.y")}); p.el.dispatchEvent(${pointer("pointermove", "p.x - 180", "p.y")}); window.__seam = p; })(); 0` }, { wait: 500 }]),
    job("23-menu", [...open("cw1"), { eval: `document.querySelector(".cmd-layout").click(); 0` }, { wait: 500 }]),
    job("24-row-menu", [...open("k1"), rightClick(row("cw1")), { wait: 500 }]),
    // Not stilled: ending the field's own motions takes the field with them.
    job("25-renaming", [...open("cw2"), rightClick(row("cw2")), { wait: 400 }, { eval: `[...document.querySelectorAll("[role=menuitem]")].find((r) => r.textContent.trim().startsWith("Rename"))?.click(); 0` }, { wait: 600 }], { still: false }),
    job("26-row-card", [...open("k1"), { eval: `(() => { const el = ${tabRow("cw1")}; const r = el.getBoundingClientRect(); const at = { bubbles: true, clientX: r.left + 40, clientY: r.top + r.height / 2, pointerType: "mouse" }; el.dispatchEvent(new PointerEvent("pointerover", at)); el.dispatchEvent(new PointerEvent("pointerenter", at)); el.dispatchEvent(new PointerEvent("pointermove", at)); el.dispatchEvent(new MouseEvent("mouseover", at)); el.dispatchEvent(new MouseEvent("mouseenter", at)); })(); 0` }, { wait: 1500 }], { still: false }),
    job("27-filled", [...open("cw1"), { eval: `document.querySelector('.pane[data-pane="cp2"] .pane-cap__fill').click(); 0` }, { wait: 800 }]),
    job("28-narrow", open("cw1"), { width: 760, height: 700 }),
    job("29-narrow-four", open("cw3"), { width: 760, height: 700 }),
    job("30-fullscreen", [...open("cw1"), { eval: `window.dispatchEvent(new KeyboardEvent("keydown", { key: "f", metaKey: navigator.platform.startsWith("Mac"), ctrlKey: !navigator.platform.startsWith("Mac"), shiftKey: true, bubbles: true, cancelable: true })); 0` }, { wait: 900 }]),
  ];
}

/**
 * The islands (`--flow islands`): two, three and four panes with the focus on a page, a file and a shell, one pane filling the view, the view too small for all of them, and frames held part way through
 * each motion (the focus moving, a split opening, a tab carried in, a pane carried out, a divider in the hand).
 */
export function islandJobs() {
  const job = (name, steps, { width = 1440, height = 900, still = true } = {}) => ({
    name: `flow-islands-${name}`,
    url: `${ORIGIN}/?fixtures=web-composed`,
    width,
    height,
    settleMs: 2500,
    steps: [...steps, quiet, { wait: 500 }, ...(still ? [ended, { wait: 200 }] : []), { shot: `flow-islands-${name}.png` }, { wait: 300 }, { shot: `flow-islands-${name}.png` }, read],
  });
  /** Holds every motion under way at `part` of its length. */
  const mid = (part) => ({ eval: `document.getAnimations().forEach((one) => { try { const timing = one.effect.getComputedTiming(); one.pause(); one.currentTime = (timing.delay || 0) + ${part} * Number(timing.duration); } catch { /* it has no length */ } }); 0` });
  const focus = (id) => press(pane(id, 0.5, 0.6));
  const seam = (index) => at(`document.querySelectorAll(".pane-seam")[${index}]`);
  return [
    job("01-two-page", open("cw2")),
    job("02-two-second", [...open("cw2"), focus("cq2"), { wait: 400 }]),
    job("03-three-page", open("cw1")),
    job("04-three-file", [...open("cw1"), focus("cp2"), { wait: 400 }]),
    job("05-three-shell", [...open("cw1"), focus("cp3"), { wait: 400 }]),
    job("06-four-page", open("cw3")),
    job("07-four-shell", [...open("cw3"), focus("cr2"), { wait: 400 }]),
    job("08-four-file", [...open("cw3"), focus("cr3"), { wait: 400 }]),
    job("09-filled", [...open("cw1"), { eval: `document.querySelector('.pane[data-pane="cp2"] .pane-cap__fill').click(); 0` }, { wait: 800 }]),
    job("10-narrow", open("cw1"), { width: 760, height: 700 }),
    job("11-split-open", [...open("k1"), type(":split "), { wait: 900 }]),
    job("12-drop", [...open("k1"), carry(row("k2"), view(0.85, 0.5)), { wait: 700 }]),
    job("13-seam-held", [...open("cw1"), { eval: `(() => { const p = ${seam(0)}; p.el.dispatchEvent(${pointer("pointerdown", "p.x", "p.y")}); p.el.dispatchEvent(${pointer("pointermove", "p.x - 140", "p.y")}); })(); 0` }, { wait: 500 }]),
    job("20-mid-focus", [...open("cw1"), focus("cp3"), { wait: 40 }, mid(0.5)], { still: false }),
    job("21-mid-split", [...open("k1"), type(":split "), { wait: 60 }, mid(0.45)], { still: false }),
    job("22-mid-drop", [...open("k1"), carry(row("k2"), view(0.85, 0.5)), { wait: 60 }, mid(0.45)], { still: false }),
    job("23-mid-drop-into-three", [...open("cw1"), carry(row("k2"), pane("cp1", 0.5, 0.85)), { wait: 60 }, mid(0.5)], { still: false }),
    job("24-mid-pane-out", [...open("cw1"), carry(cap("cp3"), at(tabRow("k2"), 0.3, 0.9)), { wait: 60 }, mid(0.5)], { still: false }),
    job("25-mid-fill", [...open("cw1"), { eval: `document.querySelector('.pane[data-pane="cp2"] .pane-cap__fill').click(); 0` }, { wait: 60 }, mid(0.5)], { still: false }),
    job("26-mid-escape", [...open("k1"), type(":split "), { wait: 700 }, ended, key("Escape"), { wait: 60 }, mid(0.5)], { still: false }),
  ];
}

