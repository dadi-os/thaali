// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MotionGlobalConfig } from "motion/react";
import { InlineName, type InlineNameProps } from "./InlineName";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
MotionGlobalConfig.skipAnimations = true;

let root: Root | null = null;

async function mount(props: Partial<InlineNameProps> & Pick<InlineNameProps, "onSubmit" | "onCancel">): Promise<HTMLInputElement> {
  const host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  await act(async () => {
    root!.render(<InlineName value="report.pdf" label="File name" {...props} />);
  });
  await act(async () => new Promise((resolve) => requestAnimationFrame(() => resolve(undefined))));
  return host.querySelector("input")!;
}

const type = async (field: HTMLInputElement, value: string) =>
  act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, value);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
const key = async (field: HTMLInputElement, name: string) =>
  act(async () => {
    field.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true }));
  });

afterEach(() => {
  act(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
});

describe("InlineName", () => {
  it("opens focused with the name before its extension chosen, so typing replaces only the name", async () => {
    const field = await mount({ select: "stem", onSubmit: vi.fn(), onCancel: vi.fn() });
    expect(document.activeElement).toBe(field);
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, 6]);
  });

  it("keeps the trimmed name on Enter, and the keys never reach the row around it", async () => {
    const onSubmit = vi.fn();
    const outer = vi.fn();
    document.addEventListener("keydown", outer);
    const field = await mount({ onSubmit, onCancel: vi.fn() });
    await type(field, "  notes.md ");
    await key(field, "Enter");
    expect(onSubmit).toHaveBeenCalledWith("notes.md");
    expect(outer).not.toHaveBeenCalled();
    document.removeEventListener("keydown", outer);
  });

  it("leaves a rename on Escape or an unchanged name, but keeps the default of something new", async () => {
    const onCancel = vi.fn();
    const renamed = await mount({ onSubmit: vi.fn(), onCancel });
    await type(renamed, "other");
    await key(renamed, "Escape");
    expect(onCancel).toHaveBeenCalledTimes(1);
    act(() => root?.unmount());

    const onSubmit = vi.fn();
    const made = await mount({ create: true, value: "New folder", onSubmit, onCancel: vi.fn() });
    await key(made, "Escape");
    expect(onSubmit).toHaveBeenCalledWith("New folder");
  });

  it("says why a name is refused, before sending it or after the box refuses, and stays open until it is right", async () => {
    const onSubmit = vi.fn().mockRejectedValueOnce(new Error("The name is taken.")).mockResolvedValueOnce(undefined);
    const field = await mount({ onSubmit, onCancel: vi.fn(), validate: (name) => (name.includes("/") ? "No slashes." : null) });
    await type(field, "a/b");
    await key(field, "Enter");
    expect(onSubmit).not.toHaveBeenCalled();
    expect(document.querySelector("[role=alert]")?.textContent).toBe("No slashes.");
    expect(field.getAttribute("aria-invalid")).toBe("true");

    await type(field, "taken");
    await key(field, "Enter");
    expect(onSubmit).toHaveBeenCalledWith("taken");
    expect(document.querySelector("[role=alert]")?.textContent).toBe("The name is taken.");
    expect(document.body.contains(field)).toBe(true);

    await type(field, "free");
    await key(field, "Enter");
    expect(onSubmit).toHaveBeenLastCalledWith("free");
  });
});
