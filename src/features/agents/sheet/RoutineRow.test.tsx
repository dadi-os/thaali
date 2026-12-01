// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MotionGlobalConfig } from "motion/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Reminder, Routine } from "../../../types/hath";
import { RoutineRow } from "./RoutineRow";
import { installContextMenu, type ContextRequest } from "../../../shared/interaction/contextMenu";
import type { Action } from "../../../shared/interaction/actions";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
MotionGlobalConfig.skipAnimations = true;

const NOW = Date.parse("2026-11-15T12:00:00Z");
const routine: Routine = { id: "r1", agent_id: "finance", title: "Morning money check", procedure: "Read the pending charges.", at: "07:30", days: null, next_run_at: "2026-11-16T12:30:00Z", last_run_at: null, last_job_id: null, active: true, created_at: "2026-10-01T00:00:00Z" };
const reminder: Reminder = { id: "q1", agent_id: "finance", job_id: "12", note: "Check the charges settled", run_at: "2026-11-15T12:20:00Z" };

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

/** The button whose text is `text`. */
function button(text: string): HTMLButtonElement {
  const found = [...host.querySelectorAll("button")].find((candidate) => candidate.textContent === text);
  if (found === undefined) {
    throw new Error(`no button ${text}`);
  }
  return found;
}

function mount(item: Parameters<typeof RoutineRow>[0]["item"], onCancel = vi.fn(() => Promise.resolve())) {
  act(() => root.render(<RoutineRow item={item} onCancel={onCancel} now={NOW} />));
  return onCancel;
}

/** The row's right-click menu. */
function menu(): Action[] {
  let request: ContextRequest | null = null;
  const stop = installContextMenu((next) => (request = next));
  act(() => {
    host.querySelector("[data-context]")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 4, clientY: 4 }));
  });
  stop();
  return ((request as ContextRequest | null)?.actions ?? []).filter((entry): entry is Action => entry !== "separator");
}

/** Chooses Cancel from the row's right-click menu. */
function chooseCancel() {
  const cancel = menu().find((action) => action.id === "routine.cancel")!;
  act(() => void cancel.run());
}

/** Opens the card: its summary row is the button that carries `aria-expanded`. */
function open() {
  act(() => (host.querySelector("button[aria-expanded]") as HTMLButtonElement).click());
}

describe("RoutineRow", () => {
  it("shut, says what the routine is and when: title, cadence, next and last run; nothing else is shown", () => {
    mount({ kind: "routine", routine });
    expect(host.textContent).toContain("Morning money check");
    expect(host.textContent).toContain("Every day at 7:30 AM");
    expect(host.textContent).toContain("never ran");
    expect(host.textContent).not.toContain("Read the pending charges.");
    expect([...host.querySelectorAll("button")].map((b) => b.getAttribute("aria-label") ?? b.textContent)).not.toContain("Cancel Morning money check");
    expect((host.querySelector("button[aria-expanded]") as HTMLButtonElement).getAttribute("aria-expanded")).toBe("false");
  });

  it("opens to the whole procedure, the days it runs and when it was made; Cancel is only in the right-click menu; there is no editor", () => {
    mount({ kind: "routine", routine });
    open();
    expect(host.textContent).toContain("Read the pending charges.");
    expect(host.textContent).toContain("Every day");
    expect(host.textContent).toContain("Created");
    expect([...host.querySelectorAll("button")].some((b) => /cancel/i.test(b.textContent ?? ""))).toBe(false);
    expect(menu().map((action) => action.label)).toContain("Cancel routine");
    expect(host.querySelector("input, textarea, select")).toBeNull();
  });

  it("asks once before cancelling a routine, and cancels by its id", async () => {
    const onCancel = mount({ kind: "routine", routine });
    open();
    chooseCancel();
    expect(onCancel).not.toHaveBeenCalled();
    expect(host.textContent).toContain("It will not run again.");
    await act(async () => button("Cancel routine").click());
    expect(onCancel).toHaveBeenCalledWith("r1");
  });

  it("lets Keep back out of a cancel", () => {
    const onCancel = mount({ kind: "routine", routine });
    open();
    chooseCancel();
    act(() => button("Keep").click());
    expect(onCancel).not.toHaveBeenCalled();
    expect(menu().map((action) => action.label)).toContain("Cancel routine");
  });

  it("cancels a reminder by its own id", async () => {
    const onCancel = mount({ kind: "reminder", reminder });
    expect(host.textContent).toContain("Check the charges settled");
    open();
    chooseCancel();
    await act(async () => button("Cancel reminder").click());
    expect(onCancel).toHaveBeenCalledWith("q1");
  });

  it("shows hath's reason when a cancel fails, and offers it again", async () => {
    mount({ kind: "routine", routine }, vi.fn(() => Promise.reject(new Error("routine_not_found"))));
    open();
    chooseCancel();
    await act(async () => button("Cancel routine").click());
    expect(host.textContent).toContain("routine_not_found");
    expect(menu().map((action) => action.label)).toContain("Cancel routine");
  });
});
