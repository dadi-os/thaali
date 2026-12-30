// @vitest-environment happy-dom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { devices } from "../../dev/fixtures/ghar";
import type { GharDevice } from "../../types/ghar";
import { levelCommand, switchCommand } from "./model";
import { useHouse, type House } from "./useHouse";

const api = vi.hoisted(() => ({ command: vi.fn(), pushToast: vi.fn() }));

vi.mock("../../shared/api", () => ({
  isMeshOnline: (state: string) => state === "connected",
  ghar: { listDevices: async () => ({ devices: devices("normal") }), command: api.command },
}));
vi.mock("../../shared/hooks/useConnection", () => ({ useConnection: () => ({ state: "connected" }) }));
vi.mock("../../contexts/toasts", () => ({ pushToast: api.pushToast, failureTarget: () => null }));

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const [desk, bedside] = devices("normal");
let client: QueryClient;
let root: Root;
let host: HTMLElement;
let house: House;

function Probe() {
  house = useHouse();
  return null;
}

beforeEach(async () => {
  vi.clearAllMocks();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <Probe />
      </QueryClientProvider>,
    );
  });
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
});

describe("a failed command or write", () => {
  it("is a toast naming the one device and Ghar's reason, which opens that device", async () => {
    api.command.mockRejectedValue(new Error('HTTP 409 {"error":{"type":"command_rejected","message":"The device refused the command."}}'));
    await act(() => house.run([{ id: desk!.id, command: switchCommand(false) }]));
    expect(api.pushToast).toHaveBeenCalledWith({ key: `ghar:command:${desk!.id}`, tone: "error", title: "Desk Lamp command failed", body: "The device refused the command.", target: { kind: "ghar", deviceId: desk!.id } });
  });

  it("is one toast for a tag whose devices failed for the same reason, and none when Ghar accepts", async () => {
    api.command.mockResolvedValue(undefined);
    await act(() => house.run([{ id: desk!.id, command: switchCommand(false) }]));
    expect(api.pushToast).not.toHaveBeenCalled();
    api.command.mockRejectedValue(new Error("timed out after 5000 ms"));
    await act(() => house.run([desk!, bedside!].map((device) => ({ id: device.id, command: switchCommand(true) }))));
    expect(api.pushToast).toHaveBeenCalledTimes(1);
    expect(api.pushToast).toHaveBeenCalledWith(expect.objectContaining({ key: "ghar:commands", title: "2 device commands failed", body: "Desk Lamp, Bedside Lamp: timed out after 5000 ms" }));
  });

  it("is a toast titled with the write that failed, and the write answers false", async () => {
    let accepted = true;
    await act(async () => {
      accepted = await house.write("Renaming reading", async () => {
        throw new Error("tag name already exists");
      });
    });
    expect(accepted).toBe(false);
    expect(api.pushToast).toHaveBeenCalledWith(expect.objectContaining({ key: "ghar:write", tone: "error", title: "Renaming reading failed", body: "tag name already exists" }));
  });
});

describe("a command on its way", () => {
  const tick = () => act(async () => void (await new Promise((resolve) => setTimeout(resolve, 0))));
  const on = (id: string) => house.devicesQuery.data!.devices.find((device) => device.id === id)!.state.on!.value;
  /** Holds each command until the test answers it, in the order they were sent. */
  const held = () => {
    const answers: { accept: () => void; refuse: (error: Error) => void }[] = [];
    api.command.mockImplementation(() => new Promise<void>((accept, reject) => answers.push({ accept: () => accept(), refuse: reject })));
    return answers;
  };

  it("shows on the device before Ghar answers, stays over a read that lands meanwhile, and stays once accepted", async () => {
    const answers = held();
    expect(on(desk!.id)).toBe(true);
    let done!: Promise<void>;
    act(() => void (done = house.run([{ id: desk!.id, command: switchCommand(false) }])));
    await tick();
    expect(on(desk!.id)).toBe(false);
    await act(() => client.refetchQueries({ queryKey: ["ghar"] }));
    await tick();
    expect(on(desk!.id)).toBe(false);
    expect(client.getQueryData<{ devices: GharDevice[] }>(["ghar", "devices"])!.devices[0]!.state.on!.value).toBe(true);
    await act(async () => {
      answers[0]!.accept();
      await done;
    });
    await tick();
    expect(api.pushToast).not.toHaveBeenCalled();
  });

  it("is put back with a toast when Ghar refuses it", async () => {
    const answers = held();
    let done!: Promise<void>;
    act(() => void (done = house.run([{ id: desk!.id, command: switchCommand(false) }])));
    await tick();
    expect(on(desk!.id)).toBe(false);
    await act(async () => {
      answers[0]!.refuse(new Error("timed out"));
      await done;
    });
    await tick();
    expect(on(desk!.id)).toBe(true);
    expect(api.pushToast).toHaveBeenCalledWith(expect.objectContaining({ key: `ghar:command:${desk!.id}`, title: "Desk Lamp command failed", body: "timed out" }));
  });

  it("waits its turn behind the device's earlier one, while another device's goes at once", async () => {
    const answers = held();
    act(() => void house.run([{ id: desk!.id, command: switchCommand(false) }]));
    act(() => void house.run([{ id: desk!.id, command: levelCommand(20) }]));
    act(() => void house.run([{ id: bedside!.id, command: switchCommand(true) }]));
    await tick();
    expect(api.command.mock.calls.map(([id, command]) => [id, command.command])).toEqual([
      [desk!.id, "off"],
      [bedside!.id, "on"],
    ]);
    expect(on(desk!.id)).toBe(true);
    await act(async () => answers[0]!.refuse(new Error("timed out")));
    await tick();
    expect(api.command.mock.calls[2]).toEqual([desk!.id, levelCommand(20)]);
    await act(async () => {
      answers.forEach((answer) => answer.accept());
    });
  });
});
