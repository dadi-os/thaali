// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const order: string[] = [];
vi.mock("../../../shared/desktop/browser", async (original) => ({ ...(await original<typeof import("../../../shared/desktop/browser")>()), focusApp: async () => void order.push("app") }));

import { fixtureTab } from "../../../dev/fixtures/web";
import { AddressBar } from "./chrome";

let root: Root;
let host: HTMLElement;
beforeEach(() => {
  order.length = 0;
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

const render = async (url: string, editRequest = 0) => {
  await act(async () => {
    root.render(
      <QueryClientProvider client={new QueryClient()}>
        <AddressBar tab={{ ...fixtureTab("t", "w", 0, false, "T", url), where: "local" }} editable ready reason={null} editRequest={editRequest} onGo={async () => undefined} />
      </QueryClientProvider>,
    );
  });
  await act(async () => {
    await new Promise((resolve) => requestAnimationFrame(() => resolve(undefined)));
  });
};

describe("the address bar takes the keyboard", () => {
  it("a new blank tab opens with the field focused and empty, after the app's webview has the keyboard", async () => {
    await render("about:blank");
    const field = host.querySelector("input");
    expect(order).toEqual(["app"]);
    expect(field?.value).toBe("");
    expect(document.activeElement).toBe(field);
  });

  it("Cmd+L on a page focuses the field with its address selected", async () => {
    await render("https://page.example/");
    expect(host.querySelector("input")).toBeNull();
    await render("https://page.example/", 1);
    const field = host.querySelector("input")!;
    expect(document.activeElement).toBe(field);
    expect(field.value).toBe("https://page.example/");
    expect([field.selectionStart, field.selectionEnd]).toEqual([0, "https://page.example/".length]);
  });
});
