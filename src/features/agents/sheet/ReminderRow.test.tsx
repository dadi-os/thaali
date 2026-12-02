// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MotionGlobalConfig } from "motion/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Reminder } from "../../../types/hath";
import { ReminderRow } from "./ReminderRow";
import { installContextMenu, type ContextRequest } from "../../../shared/interaction/contextMenu";
import type { Action } from "../../../shared/interaction/actions";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
MotionGlobalConfig.skipAnimations = true;

const NOW = Date.parse("2026-11-15T12:00:00Z");
const base: Omit<Reminder, "id" | "title" | "note" | "recurrence" | "next_run_at"> = { agent_id: "finance", runs: 0, job_id: null, last_run_at: null, last_job_id: null, active: true, created_at: "2026-10-01T00:00:00Z" };
const repeating: Reminder = { ...base, id: "r1", title: "Morning money check", note: "Read the pending charges.", recurrence: { kind: "daily", at_local: ["07:30", "19:30"], days: null, every_minutes: null, max_runs: null }, next_run_at: "2026-11-15T19:30:00Z", runs: 12, last_run_at: "2026-11-15T07:30:00Z" };
const once: Reminder = { ...base, id: "q1", title: null, note: "Check the charges settled\nthen tell Ankur.", recurrence: null, next_run_at: "2026-11-15T12:20:00Z", job_id: "12" };

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

function button(text: string): HTMLButtonElement {
  const found = [...host.querySelectorAll("button")].find((candidate) => candidate.textContent === text);
  if (found === undefined) throw new Error(`no button ${text}`);
  return found;
}

function mount(reminder: Reminder, onCancel = vi.fn(() => Promise.resolve())) {
  act(() => root.render(<ReminderRow reminder={reminder} onCancel={onCancel} now={NOW} />));
  return onCancel;
}

function menu(): Action[] {
  let request: ContextRequest | null = null;
  const stop = installContextMenu((next) => (request = next));
  act(() => {
    host.querySelector("[data-context]")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 4, clientY: 4 }));
  });
  stop();
  return ((request as ContextRequest | null)?.actions ?? []).filter((entry): entry is Action => entry !== "separator");
}

function chooseCancel() {
  const cancel = menu().find((action) => action.id === "reminder.cancel")!;
  act(() => void cancel.run());
}

function open() {
  act(() => (host.querySelector("button[aria-expanded]") as HTMLButtonElement).click());
}

describe("ReminderRow", () => {
  it("shut, says its title with the repeat glyph, when it runs next and how it repeats", () => {
    mount(repeating);
    expect(host.textContent).toContain("Morning money check");
    expect(host.textContent).toContain("Daily 7:30 AM, 7:30 PM");
    expect(host.textContent).toContain("in 7h");
    expect(host.querySelector("[title='Repeats']")).not.toBeNull();
    expect(host.textContent).not.toContain("Read the pending charges.");
  });

  it("calls an untitled one-shot by its note's first line, Once, with no repeat glyph", () => {
    mount(once);
    expect(host.textContent).toContain("Check the charges settled");
    expect(host.textContent).not.toContain("then tell Ankur");
    expect(host.textContent).toContain("Once");
    expect(host.querySelector("[title='Repeats']")).toBeNull();
  });

  it("opens to the next run, how it repeats, when it last ran, how often, and its whole note; never says routine", () => {
    mount(repeating);
    open();
    for (const words of ["Next run", "Repeats", "Last ran", "12 times", "Starts fresh", "Read the pending charges."]) {
      expect(host.textContent).toContain(words);
    }
    expect(host.textContent?.toLowerCase()).not.toContain("routine");
    expect([...host.querySelectorAll("button")].some((b) => /cancel|stop/i.test(b.textContent ?? ""))).toBe(false);
  });

  it("offers Stop repeating for a repeating reminder and Cancel reminder for a one-shot, each asking first", async () => {
    const onRepeat = mount(repeating);
    expect(menu().map((action) => action.label)).toEqual(["Copy note", "Stop repeating"]);
    chooseCancel();
    expect(onRepeat).not.toHaveBeenCalled();
    expect(host.textContent).toContain("It will not run again.");
    await act(async () => button("Stop repeating").click());
    expect(onRepeat).toHaveBeenCalledWith("r1");
    const onOnce = mount(once);
    expect(menu().map((action) => action.label)).toEqual(["Copy note", "Cancel reminder"]);
    chooseCancel();
    act(() => button("Keep").click());
    expect(onOnce).not.toHaveBeenCalled();
  });

  it("shows hath's reason when a cancel fails", async () => {
    mount(once, vi.fn(() => Promise.reject(new Error("not_found"))));
    chooseCancel();
    await act(async () => button("Cancel reminder").click());
    expect(host.textContent).toContain("not_found");
  });
});
