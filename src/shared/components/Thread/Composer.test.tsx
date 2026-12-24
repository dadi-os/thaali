// @vitest-environment happy-dom
import { act, createRef } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionGlobalConfig } from "motion/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AGENTS_QUERY_KEY } from "../../hooks/useEvents";
import type { AgentRecord } from "../../../types/hath";
import type { DraftAttachment } from "../../lib/content/attachments";
vi.mock("../../hooks/useConnection", () => ({ useConnection: () => ({ state: "offline" }) }));

import { Composer, type ComposerProps } from "./Composer";

MotionGlobalConfig.skipAnimations = true;
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let host: HTMLElement;
let root: Root;

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
});

afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
});

const staged = (upload: DraftAttachment["upload"]): DraftAttachment => ({ id: 1, file: new File(["x"], "hw3.pdf"), media_type: "application/pdf", sizeBytes: 1, upload });

const client = new QueryClient();

function render(over: Partial<ComposerProps>): ComposerProps {
  const props: ComposerProps = {
    connected: true,
    draft: "file this",
    setDraft: vi.fn(),
    placeholder: "Message agent",
    canSubmit: true,
    textareaRef: createRef<HTMLTextAreaElement>(),
    fileInputRef: createRef<HTMLInputElement>(),
    onCamera: vi.fn(),
    attachments: [],
    onRemoveAttachment: vi.fn(),
    onPickFiles: vi.fn(),
    onLinkFromBox: vi.fn(),
    onSubmit: vi.fn(),
    onKeyDown: vi.fn(),
    onDropQuote: vi.fn(),
    onHeight: vi.fn(),
    fieldMaxPx: 160,
    ...over,
  };
  act(() => root.render(<QueryClientProvider client={client}><Composer {...props} /></QueryClientProvider>));
  return props;
}

describe("Composer staged files", () => {
  it("shows a failed upload's error on its chip and keeps the chip removable", () => {
    render({ attachments: [staged({ state: "failed", message: "Nas is unreachable" })] });
    expect(host.textContent).toContain("hw3.pdf");
    expect(host.textContent).toContain("Nas is unreachable");
    expect(host.querySelector<HTMLButtonElement>('button[aria-label="Remove attachment"]')!.disabled).toBe(false);
  });

  it("says Uploading and holds the chip while its upload runs", () => {
    render({ attachments: [staged({ state: "uploading" })] });
    expect(host.textContent).toContain("Uploading");
    expect(host.querySelector<HTMLButtonElement>('button[aria-label="Remove attachment"]')!.disabled).toBe(true);
  });
});

describe("Composer offline", () => {
  it("says so, and cannot attach, link or send", () => {
    render({ connected: false, canSubmit: false, attachments: [staged({ state: "staged" })] });
    expect(host.textContent).toContain("Connect to message agent");
    expect(host.querySelector<HTMLButtonElement>('button[aria-label="Attach"]')!.disabled).toBe(true);
    expect(host.querySelector<HTMLButtonElement>('button[aria-label="Send"]')!.disabled).toBe(true);
    expect(host.querySelector("textarea")!.disabled).toBe(true);
  });
});

describe("Composer + menu", () => {
  it("opens a menu, never a picker, with the camera, the device's files and the box in Khisso's order, each doing its own thing", async () => {
    const onCamera = vi.fn();
    const onLinkFromBox = vi.fn();
    const fileInputRef = createRef<HTMLInputElement>();
    render({ onCamera, onLinkFromBox, fileInputRef });
    const picker = vi.spyOn(fileInputRef.current!, "click");
    act(() => host.querySelector<HTMLButtonElement>('button[aria-label="Attach"]')!.click());
    expect(picker).not.toHaveBeenCalled();
    const items = () => [...document.querySelectorAll<HTMLElement>('[role="menuitem"]')];
    expect(items().map((item) => item.textContent?.trim())).toEqual(["Take a photo", "Upload from this device…", "Link from box…"]);
    act(() => items()[0]!.click());
    await act(async () => {});
    expect(onCamera).toHaveBeenCalledTimes(1);
    act(() => host.querySelector<HTMLButtonElement>('button[aria-label="Attach"]')!.click());
    act(() => items()[1]!.click());
    await act(async () => {});
    expect(picker).toHaveBeenCalledTimes(1);
    act(() => host.querySelector<HTMLButtonElement>('button[aria-label="Attach"]')!.click());
    act(() => items()[2]!.click());
    await act(async () => {});
    expect(onLinkFromBox).toHaveBeenCalledTimes(1);
  });
});

describe("Composer @ link menu", () => {
  const agent = (id: string, active: boolean) => ({ id, name: id, active, description: null }) as AgentRecord;
  const typeAt = (draft: string) => {
    client.setQueryData(AGENTS_QUERY_KEY, [agent("schedule-specialist", true), agent("old-one", false)]);
    const props = render({ draft });
    const field = host.querySelector("textarea")!;
    act(() => {
      field.focus();
      field.setSelectionRange(draft.length, draft.length);
      field.dispatchEvent(new KeyboardEvent("keyup", { key: "t", bubbles: true }));
    });
    return { props, field };
  };
  const key = (field: HTMLElement, name: string) => act(() => void field.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true })));

  it("opens on an @ word with the active agents only, and stays closed for an ordinary draft", () => {
    typeAt("hello there");
    expect(host.querySelector("[role=listbox]")).toBeNull();
    act(() => root.unmount());
    root = createRoot(host);
    typeAt("ask @");
    expect([...host.querySelectorAll("[role=option]")].map((row) => row.textContent)).toEqual(["schedule-specialistagent"]);
    expect(host.querySelector("textarea")!.getAttribute("aria-expanded")).toBe("true");
  });

  it("inserts a plain Markdown link at the word on Enter, without sending the message", () => {
    const { props, field } = typeAt("ask @sch");
    key(field, "Enter");
    expect(props.setDraft).toHaveBeenCalledWith("ask [schedule-specialist](agent://schedule-specialist) ");
    expect(props.onKeyDown).not.toHaveBeenCalled();
  });

  it("closes on Escape for that word", () => {
    const { field } = typeAt("ask @sch");
    key(document.body, "Escape");
    expect(field.getAttribute("aria-expanded")).toBe("false");
  });

  it("leaves Enter to the composer when nothing matches, so the message still sends", () => {
    const { props, field } = typeAt("ask @zzqx");
    key(field, "Enter");
    expect(props.setDraft).not.toHaveBeenCalled();
    expect(props.onKeyDown).toHaveBeenCalled();
  });
});
