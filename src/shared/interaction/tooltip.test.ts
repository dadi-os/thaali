import { describe, expect, it } from "vitest";
import { TOOLTIP_DELAY_MS, TOOLTIP_WARM_MS, TOOLTIP_WARM_WINDOW_MS, TooltipController, type TooltipClock } from "./tooltip";

/** A clock whose time only moves when the test says. */
function fakeClock(): TooltipClock & { advance: (ms: number) => void } {
  let now = 0;
  let next = 1;
  const timers = new Map<number, { at: number; run: () => void }>();
  return {
    now: () => now,
    set: (run, ms) => {
      timers.set(next, { at: now + ms, run });
      return next++;
    },
    clear: (id) => {
      timers.delete(id);
    },
    advance(ms) {
      const end = now + ms;
      for (;;) {
        const due = [...timers.entries()].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
        if (due === undefined) break;
        timers.delete(due[0]);
        now = due[1].at;
        due[1].run();
      }
      now = end;
    },
  };
}

function setup() {
  const clock = fakeClock();
  const changes: Array<string | null> = [];
  const tips = new TooltipController<string>(clock, (shown) => changes.push(shown));
  return { clock, tips, changes };
}

describe("TooltipController", () => {
  it("shows only after a deliberate rest on the target", () => {
    const { clock, tips } = setup();
    tips.enter("a");
    clock.advance(TOOLTIP_DELAY_MS - 1);
    expect(tips.shown).toBeNull();
    clock.advance(1);
    expect(tips.shown).toBe("a");
  });

  it("never shows after the pointer has left, however the timer falls", () => {
    const { clock, tips, changes } = setup();
    tips.enter("a");
    clock.advance(200);
    tips.leave("a");
    clock.advance(TOOLTIP_DELAY_MS * 2);
    expect(changes).toEqual([]);
  });

  it("closes on a click and a double click, and stays quiet until the pointer leaves and comes back", () => {
    const { clock, tips } = setup();
    tips.enter("a");
    clock.advance(TOOLTIP_DELAY_MS);
    tips.press("a");
    tips.press("a");
    expect(tips.shown).toBeNull();
    tips.enter("a");
    clock.advance(TOOLTIP_DELAY_MS * 2);
    expect(tips.shown).toBeNull();
    tips.leave("a");
    clock.advance(TOOLTIP_DELAY_MS * 2);
    expect(tips.shown).toBeNull();
    tips.enter("a");
    clock.advance(TOOLTIP_DELAY_MS + TOOLTIP_WARM_WINDOW_MS);
    expect(tips.shown).toBe("a");
  });

  it("cancels a pending tooltip on a press before it shows", () => {
    const { clock, tips, changes } = setup();
    tips.enter("a");
    clock.advance(100);
    tips.press("a");
    clock.advance(TOOLTIP_DELAY_MS);
    expect(changes).toEqual([]);
  });

  it("shows the next tooltip warm while moving along neighbours, and cold again after a pause", () => {
    const { clock, tips } = setup();
    tips.enter("a");
    clock.advance(TOOLTIP_DELAY_MS);
    tips.leave("a");
    tips.enter("b");
    clock.advance(TOOLTIP_WARM_MS);
    expect(tips.shown).toBe("b");
    tips.leave("b");
    clock.advance(TOOLTIP_WARM_WINDOW_MS + 1);
    tips.enter("c");
    clock.advance(TOOLTIP_WARM_MS);
    expect(tips.shown).toBeNull();
    clock.advance(TOOLTIP_DELAY_MS - TOOLTIP_WARM_MS);
    expect(tips.shown).toBe("c");
  });

  it("closes on scroll, Escape or the window losing focus, and drops what was pending", () => {
    const { clock, tips } = setup();
    tips.enter("a");
    clock.advance(TOOLTIP_DELAY_MS);
    tips.dismiss();
    expect(tips.shown).toBeNull();
    tips.leave("a");
    clock.advance(TOOLTIP_WARM_WINDOW_MS + 1);
    tips.enter("b");
    tips.dismiss();
    clock.advance(TOOLTIP_DELAY_MS);
    expect(tips.shown).toBeNull();
  });

  it("shows keyboard focus at once, and keeps a stay target open through its click to say Copied", () => {
    const { clock, tips } = setup();
    tips.focus("a");
    expect(tips.shown).toBe("a");
    tips.blur("a");
    expect(tips.shown).toBeNull();
    tips.press("copy", true);
    expect(tips.shown).toBe("copy");
    clock.advance(TOOLTIP_DELAY_MS);
    expect(tips.shown).toBe("copy");
  });

  it("stays closed after Escape while the pointer is still on the target, and shows again once it has left and come back", () => {
    const { clock, tips } = setup();
    tips.enter("a");
    clock.advance(TOOLTIP_DELAY_MS);
    tips.escape();
    expect(tips.shown).toBeNull();
    // Crossing from one child of the row to another raises pointerover on the same target again.
    tips.enter("a");
    clock.advance(TOOLTIP_DELAY_MS);
    expect(tips.shown).toBeNull();
    tips.leave("a");
    tips.enter("a");
    clock.advance(TOOLTIP_DELAY_MS);
    expect(tips.shown).toBe("a");
  });

  it("does not bring a tooltip back after a scroll until the pointer moves onto a target again", () => {
    const { clock, tips } = setup();
    tips.enter("a");
    clock.advance(TOOLTIP_DELAY_MS);
    tips.dismiss();
    tips.leave("a");
    tips.enter("b");
    clock.advance(TOOLTIP_WARM_MS);
    expect(tips.shown).toBe("b");
  });
});
