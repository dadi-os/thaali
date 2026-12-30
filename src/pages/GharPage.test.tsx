// @vitest-environment happy-dom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MotionGlobalConfig } from "motion/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { devices } from "../dev/fixtures/ghar";
import { GHAR_DEVICES_KEY } from "../shared/api/ghar";
import type { GharDevice } from "../types/ghar";

const api = vi.hoisted(() => ({ createTag: vi.fn(), addTagDevices: vi.fn(), renameTag: vi.fn(), deleteTag: vi.fn() }));

vi.mock("../shared/api", () => ({
  isMeshOnline: (state: string) => state === "connected",
  ghar: {
    createTag: api.createTag,
    addTagDevices: api.addTagDevices,
    renameTag: api.renameTag,
    deleteTag: api.deleteTag,
  },
}));
vi.mock("../shared/hooks/useConnection", () => ({ useConnection: () => ({ state: "connected" }) }));
vi.mock("../shared/layout/Page", () => ({
  Page: ({ children, aside, asideOpen }: { children: (room: { width: number; height: number; docked: boolean }) => ReactNode; aside?: ReactNode; asideOpen?: boolean }) => (
    <div>
      {children({ width: 1200, height: 800, docked: true })}
      {asideOpen ? <aside>{aside}</aside> : null}
    </div>
  ),
}));
vi.mock("../features/ghar/useHouse", () => ({ useHouse: () => house }));

import { GharPage } from "./GharPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
MotionGlobalConfig.skipAnimations = true;

const query = (list: GharDevice[], patch: object = {}) => ({ data: { devices: list }, status: "success", isPending: false, isError: false, error: null, errorUpdatedAt: 0, dataUpdatedAt: Date.now(), refetch: vi.fn(), ...patch });
const house = {
  connected: true,
  devicesQuery: query(devices("normal")),
  run: vi.fn(),
  write: vi.fn(async (_label: string, action: () => Promise<unknown>) => {
    try {
      await action();
      return true;
    } catch (error) {
      refusals.push((error as Error).message);
      return false;
    }
  }),
};
const refusals: string[] = [];
let root: Root;
let host: HTMLElement;

beforeEach(() => {
  vi.clearAllMocks();
  refusals.length = 0;
  house.devicesQuery = query(devices("normal"));
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

async function mount(path = "/ghar") {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(GHAR_DEVICES_KEY, house.devicesQuery.data);
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[path]}>
          <GharPage />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
  return client;
}

const group = (name: string) => host.querySelector<HTMLElement>(`section[aria-label="${name}"]`)!;
const button = (within: ParentNode, text: string) => [...within.querySelectorAll<HTMLButtonElement>("button")].find((candidate) => candidate.textContent?.trim() === text);
const typeInto = (input: HTMLInputElement, value: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
};

describe("the Ghar page", () => {
  it("sums the house up and lists it by tag, widest first, with the untagged last and no devices until a tag is opened", async () => {
    await mount();
    expect(host.textContent).toContain("3 lights on · 1 unreachable");
    expect([...host.querySelectorAll("section.ghar-card")].map((section) => section.getAttribute("aria-label"))).toEqual([
      "all lights",
      "ankur's room lights",
      "reading",
      "climate",
      "ankur's bed lights",
      "kitchen lights",
      "living room lights",
      "Untagged",
    ]);
    expect(host.querySelectorAll(".ghar-grid .ghar-cell")).toHaveLength(0);
    expect([...group("ankur's room lights").querySelectorAll(".ghar-row__lights .ghar-pebble")].map((pebble) => [pebble.getAttribute("aria-label"), pebble.getAttribute("data-state")])).toEqual([
      ["Switch off Desk Lamp", "on"],
      ["Switch on Bedside Lamp", "off"],
      ["Open Ceiling Light", "unreachable"],
    ]);
    expect(host.textContent).not.toContain("Evening");
    expect(host.querySelector("[role=toolbar]")).toBeNull();
  });

  it("reads each tag's partial state on its row and its switch, and one press switches the whole tag", async () => {
    await mount();
    const all = group("all lights");
    expect(all.textContent).toContain("3 of 5 on");
    expect(all.textContent).toContain("1 unreachable");
    const power = all.querySelector<HTMLButtonElement>("[role=switch]")!;
    expect(power.getAttribute("aria-checked")).toBe("mixed");
    expect(group("kitchen lights").querySelector("[role=switch]")!.getAttribute("aria-checked")).toBe("true");
    expect(group("ankur's bed lights").querySelector("[role=switch]")!.getAttribute("aria-checked")).toBe("false");
    expect(group("climate").querySelector("[role=switch]")).toBeNull();
    expect([...group("climate").querySelectorAll(".ghar-row__lights .ghar-pebble")].map((pebble) => pebble.getAttribute("aria-label"))).toEqual(["Open Window Blind", "Open Thermostat"]);
    expect(group("climate").textContent).toContain("2 devices");
    act(() => power.click());
    expect(house.run.mock.calls[0]![0].map((sent: { command: { command: string } }) => sent.command.command)).toEqual(["off", "off", "off"]);
  });

  it("opens a tag onto its devices as pebbles: a press switches one, one out of reach opens instead, and a name opens the inspector", async () => {
    await mount();
    const room = group("ankur's room lights");
    const head = room.querySelector<HTMLButtonElement>("button[aria-expanded]")!;
    expect(head.getAttribute("aria-expanded")).toBe("false");
    act(() => head.click());
    expect(head.getAttribute("aria-expanded")).toBe("true");
    expect([...room.querySelectorAll(".ghar-grid .ghar-cell")].map((cell) => cell.textContent)).toEqual(["Desk Lamp100%", "Bedside LampOff", "Ceiling LightUnreachable", "Add"]);
    expect(host.querySelector("aside")).toBeNull();
    act(() => room.querySelector<HTMLButtonElement>('.ghar-grid [aria-label="Switch on Bedside Lamp"]')!.click());
    expect(house.run.mock.calls[0]![0]).toEqual([{ id: "d0000000-0000-4000-8000-000000000002", command: { capability: "on_off", command: "on" } }]);
    expect(host.querySelector("aside")).toBeNull();
    act(() => room.querySelector<HTMLButtonElement>('.ghar-grid [aria-label="Open Ceiling Light"]')!.click());
    expect(host.querySelector("aside")!.textContent).toContain("Unreachable");
    act(() => button(room, "Desk Lamp")!.click());
    expect(host.querySelector("aside")!.textContent).toContain("Colour temperature");
  });

  it("opens the tag a link names, and the device a link names", async () => {
    await mount("/ghar?tag=climate&device=d0000000-0000-4000-8000-000000000007");
    expect(group("climate").querySelector("button[aria-expanded]")!.getAttribute("aria-expanded")).toBe("true");
    expect(group("climate").textContent).toContain("21.5° · heat to 21°");
    expect(host.querySelector("aside")!.textContent).toContain("Thermostat");
  });

  it("offers All off only while a light is on, and it turns off just the lit lights Ghar can reach", async () => {
    await mount();
    act(() => button(host, "All off")!.click());
    expect(house.run.mock.calls[0]![0].map((sent: { id: string }) => sent.id.slice(-1))).toEqual(["1", "3", "5"]);
    act(() => root.unmount());
    root = createRoot(host);
    house.devicesQuery = query(devices("normal").map((device) => ({ ...device, state: { ...device.state, on: { value: false, changed_at: "" } } })));
    await mount();
    expect(button(host, "All off")).toBeUndefined();
    expect(host.textContent).toContain("All lights are off");
  });

  it("groups devices with no tag as Untagged and starts a tag from them in the side panel; with none untagged the group is gone", async () => {
    await mount();
    api.createTag.mockResolvedValue({ id: "t-new", name: "hallway" });
    act(() => button(group("Untagged"), "Tag")!.click());
    const dialog = document.querySelector<HTMLElement>("[role=region][aria-label=\"New tag\"]")!;
    expect([...dialog.querySelectorAll("[role=checkbox][aria-checked=true]")].map((row) => row.textContent)).toEqual(["Hallway SensorNot occupied", "Garage LightOff"]);
    expect(button(dialog, "Create tag")!.disabled).toBe(true);
    act(() => typeInto(dialog.querySelector<HTMLInputElement>("input")!, "reading"));
    expect(dialog.textContent).toContain("A tag has that name");
    act(() => typeInto(dialog.querySelector<HTMLInputElement>("input")!, "hallway"));
    await act(async () => button(dialog, "Create tag")!.click());
    expect(api.createTag).toHaveBeenCalledWith("hallway", ["d0000000-0000-4000-8000-000000000008", "d0000000-0000-4000-8000-000000000009"]);
    act(() => root.unmount());
    root = createRoot(host);
    house.devicesQuery = query(devices("normal").filter((device) => device.tags.length > 0));
    await mount();
    expect(host.querySelector('section[aria-label="Untagged"]')).toBeNull();
  });

  it("keeps the last answer under a stale strip when a later request failed", async () => {
    house.devicesQuery = query(devices("normal"), { status: "error", isError: true, error: new Error("HTTP 500"), errorUpdatedAt: Date.now() });
    await mount();
    expect(host.querySelector("[role=status]")!.textContent).toContain("Showing what Ghar reported");
    expect(host.querySelector("[role=alert]")).toBeNull();
    expect(host.querySelectorAll("section.ghar-card").length).toBe(8);
  });

  it("with room for it, shows every tag open on its devices with nothing to expand, and marks the cell of the device in the inspector", async () => {
    const size = { clientWidth: 1100, clientHeight: 760 };
    const restore = (["clientWidth", "clientHeight"] as const).map((key) => {
      const before = Object.getOwnPropertyDescriptor(HTMLElement.prototype, key);
      Object.defineProperty(HTMLElement.prototype, key, { configurable: true, get: () => size[key] });
      return () => (before === undefined ? delete (HTMLElement.prototype as unknown as Record<string, unknown>)[key] : Object.defineProperty(HTMLElement.prototype, key, before));
    });
    house.devicesQuery = query(devices("ghar-2"));
    await mount();
    restore.forEach((undo) => undo());
    expect(host.querySelector(".ghar-house")!.getAttribute("data-mode")).toBe("open");
    expect(host.querySelectorAll("button[aria-controls]")).toHaveLength(0);
    expect(host.querySelectorAll(".ghar-row__lights")).toHaveLength(0);
    expect([...group("bedroom").querySelectorAll(".ghar-cell__name")].map((name) => name.textContent)).toEqual(["Desk Lamp", "Bedside Lamp", "Ceiling Light", "Add"]);
    expect(group("living room").querySelector('[role="switch"]')!.getAttribute("aria-checked")).toBe("mixed");
    await act(async () => button(group("living room"), "Sofa Lamp")!.click());
    expect([...host.querySelectorAll(".ghar-cell[data-selected]")].map((cell) => cell.querySelector(".ghar-cell__name")!.textContent)).toEqual(["Sofa Lamp"]);
    expect(host.querySelector("aside")!.textContent).toContain("Sofa Lamp");
  });

  it("shows an empty house as empty, with Add device still there and nothing to tag", async () => {
    house.devicesQuery = query([]);
    await mount();
    expect(host.textContent).toContain("No devices yet");
    expect(button(host, "Add device")).toBeDefined();
    expect(button(host, "New tag")).toBeUndefined();
  });

  const rename = async (tag: string, name: string) => {
    act(() => host.querySelector<HTMLButtonElement>(`[aria-label="${tag} options"]`)!.click());
    await act(async () => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((item) => item.textContent?.includes("Rename tag"))!.click());
    const input = host.querySelector<HTMLInputElement>('input[aria-label="Tag name"]')!;
    act(() => typeInto(input, name));
    await act(async () => void input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })));
  };
  const tagsIn = (client: QueryClient) => [...new Set(client.getQueryData<{ devices: GharDevice[] }>(GHAR_DEVICES_KEY)!.devices.flatMap((device) => device.tags.map((tag) => tag.name)))];

  it("renames a tag before Ghar answers, and puts the name back when it refuses", async () => {
    let refuse!: (error: Error) => void;
    api.renameTag.mockReturnValue(new Promise((_resolve, reject) => (refuse = reject)));
    const client = await mount();
    await rename("reading", "study");
    expect(api.renameTag).toHaveBeenCalledWith(expect.any(String), "study");
    expect(tagsIn(client)).toContain("study");
    expect(tagsIn(client)).not.toContain("reading");
    await act(async () => refuse(new Error("timed out")));
    expect(tagsIn(client)).toContain("reading");
    expect(tagsIn(client)).not.toContain("study");
    expect(refusals).toEqual(["timed out"]);
  });

  it("refuses a name another tag has in Ghar's words, sending nothing", async () => {
    const client = await mount();
    await rename("reading", "climate");
    expect(api.renameTag).not.toHaveBeenCalled();
    expect(house.write).toHaveBeenCalledWith("Renaming reading", expect.any(Function));
    expect(refusals).toEqual(["tag name already exists: climate"]);
    expect(tagsIn(client)).toContain("reading");
  });

  it("deletes a tag before Ghar answers, with its Undo, and takes both back when it refuses", async () => {
    let refuse!: (error: Error) => void;
    api.deleteTag.mockReturnValue(new Promise((_resolve, reject) => (refuse = reject)));
    const client = await mount();
    act(() => host.querySelector<HTMLButtonElement>('[aria-label="reading options"]')!.click());
    const item = () => [...document.querySelectorAll<HTMLElement>("[role=menuitem]")].find((candidate) => candidate.textContent?.includes("Delete tag"))!;
    await act(async () => item().click());
    expect(tagsIn(client)).not.toContain("reading");
    expect(host.querySelector("[data-undo-row]")!.textContent).toContain("Deleted reading");
    await act(async () => refuse(new Error("timed out")));
    expect(tagsIn(client)).toContain("reading");
    expect(host.querySelector("[data-undo-row]")).toBeNull();
    expect(refusals).toEqual(["timed out"]);
  });
});
