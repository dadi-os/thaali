// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const setWarning = vi.fn();

/** A fresh connection module over a mesh transport that fails `failures` joins before it connects (Infinity: never). */
async function setup(failures: number, savedOff = false, tunnelUp = true) {
  vi.resetModules();
  localStorage.clear();
  if (savedOff) {
    localStorage.setItem("thaali.powerOff", "1");
  }
  let remaining = failures;
  const listeners = new Set<(state: string) => void>();
  let state = "disconnected";
  const emit = (next: string) => {
    state = next;
    for (const listener of listeners) {
      listener(next);
    }
  };
  const mesh = {
    needs: false,
    tunnelUp: vi.fn(async () => tunnelUp),
    connect: vi.fn(async () => {
      if (remaining > 0) {
        remaining -= 1;
        throw new Error("the box is not answering");
      }
      emit("connected");
    }),
    disconnect: vi.fn(async () => emit("disconnected")),
    prepareProvisioning: vi.fn(async () => undefined),
    needsProvisioningKey: () => mesh.needs,
    connectionState: () => state,
    onConnectionChange: (listener: (state: string) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  vi.doMock("../shared/api", () => ({ transport: mesh, usingMesh: true }));
  vi.doMock("../shared/lib/log", () => ({ logLine: () => undefined }));
  vi.doMock("./health", () => ({ setWarning, clearWarning: () => undefined }));
  const connection = await import("./connection");
  return { mesh, connection, emit };
}

describe("the link to dadi", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    setWarning.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.doUnmock("../shared/api");
  });

  it("starts checking, and an up tunnel goes straight to connected without an attempt", async () => {
    const { mesh, connection } = await setup(0);
    expect(connection.getLinkState()).toBe("checking");
    await connection.bootstrapMesh();
    await vi.advanceTimersByTimeAsync(0);
    expect(mesh.tunnelUp).toHaveBeenCalled();
    expect(mesh.connect).toHaveBeenCalledWith(undefined, false);
    expect(connection.getLinkState()).toBe("connected");
  });

  it("a down tunnel stops on disconnected without trying to connect", async () => {
    const { mesh, connection } = await setup(0, false, false);
    await connection.bootstrapMesh();
    await vi.advanceTimersByTimeAsync(0);
    expect(connection.getLinkState()).toBe("disconnected");
    await vi.advanceTimersByTimeAsync(30_000);
    expect(mesh.connect).not.toHaveBeenCalled();
    expect(connection.getLinkState()).toBe("disconnected");
  });

  it("a check that never answers counts as down after 3 s", async () => {
    const { mesh, connection } = await setup(0);
    mesh.tunnelUp.mockImplementation(() => new Promise<boolean>(() => undefined));
    await connection.bootstrapMesh();
    await vi.advanceTimersByTimeAsync(connection.CHECK_MS - 100);
    expect(connection.getLinkState()).toBe("checking");
    await vi.advanceTimersByTimeAsync(200);
    expect(connection.getLinkState()).toBe("disconnected");
  });

  it("an up tunnel that will not join falls back to disconnected", async () => {
    const { connection } = await setup(Infinity);
    await connection.bootstrapMesh();
    await vi.advanceTimersByTimeAsync(0);
    expect(connection.getLinkState()).toBe("disconnected");
  });

  it("pressing power from disconnected connects, with a connecting state between", async () => {
    const { mesh, connection } = await setup(0, false, false);
    await connection.bootstrapMesh();
    await vi.advanceTimersByTimeAsync(0);
    const seen: string[] = [];
    connection.subscribeLink(() => seen.push(connection.getLinkState()));
    connection.powerOn();
    await vi.advanceTimersByTimeAsync(0);
    expect(seen).toEqual(["connecting", "connected"]);
    expect(mesh.connect).toHaveBeenCalledTimes(1);
  });

  it("retries inside one attempt, then reads failed after 20 s, with its warning lit and nothing persisted", async () => {
    const { mesh, connection } = await setup(Infinity, false, false);
    await connection.bootstrapMesh();
    await vi.advanceTimersByTimeAsync(0);
    connection.powerOn();
    expect(connection.getLinkState()).toBe("connecting");
    await vi.advanceTimersByTimeAsync(connection.ATTEMPT_MS - 1_000);
    expect(connection.getLinkState()).toBe("connecting");
    expect(mesh.connect.mock.calls.length).toBeGreaterThan(2);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(connection.getLinkState()).toBe("failed");
    expect(setWarning).toHaveBeenCalledWith(expect.objectContaining({ label: "Can’t connect" }));
    const tries = mesh.connect.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(mesh.connect).toHaveBeenCalledTimes(tries);
    expect(localStorage.getItem("thaali.powerOff")).toBeNull();
  });

  it("the power button starts a fresh attempt from failed", async () => {
    const { mesh, connection } = await setup(Infinity, false, false);
    await connection.bootstrapMesh();
    await vi.advanceTimersByTimeAsync(0);
    connection.powerOn();
    await vi.advanceTimersByTimeAsync(connection.ATTEMPT_MS + 1_000);
    expect(connection.getLinkState()).toBe("failed");
    const before = mesh.connect.mock.calls.length;
    connection.powerOn();
    expect(connection.getLinkState()).toBe("connecting");
    await vi.advanceTimersByTimeAsync(0);
    expect(mesh.connect.mock.calls.length).toBe(before + 1);
  });

  it("powering off disconnects, is remembered, and the next launch stays off without trying", async () => {
    const first = await setup(0);
    await first.connection.bootstrapMesh();
    await vi.advanceTimersByTimeAsync(0);
    await first.connection.powerOff();
    expect(first.connection.getLinkState()).toBe("off");
    expect(first.mesh.disconnect).toHaveBeenCalled();
    expect(localStorage.getItem("thaali.powerOff")).toBe("1");

    vi.resetModules();
    const next = await import("./connection");
    await next.bootstrapMesh();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(next.getLinkState()).toBe("off");
    expect(first.mesh.connect).toHaveBeenCalledTimes(1);
  });

  it("a failed leave still reads off and does not throw", async () => {
    const { mesh, connection } = await setup(0);
    await connection.bootstrapMesh();
    await vi.advanceTimersByTimeAsync(0);
    mesh.disconnect.mockRejectedValueOnce(new Error("mesh_stop failed"));
    await expect(connection.powerOff()).resolves.toBeUndefined();
    expect(connection.getLinkState()).toBe("off");
    expect(localStorage.getItem("thaali.powerOff")).toBe("1");
  });

  it("powering on after an off clears it and joins", async () => {
    const { mesh, connection } = await setup(0, true);
    await connection.bootstrapMesh();
    expect(connection.getLinkState()).toBe("off");
    expect(mesh.connect).not.toHaveBeenCalled();
    connection.powerOn();
    await vi.advanceTimersByTimeAsync(0);
    expect(connection.getLinkState()).toBe("connected");
    expect(localStorage.getItem("thaali.powerOff")).toBeNull();
  });

  it("the mark's request clears off, and re-establishes the path", async () => {
    const { mesh, connection } = await setup(0, true);
    await connection.bootstrapMesh();
    connection.requestReconnect();
    await vi.advanceTimersByTimeAsync(0);
    expect(mesh.connect).toHaveBeenLastCalledWith(undefined, true);
    expect(connection.getLinkState()).toBe("connected");
  });

  it("a connection that drops after it was up starts a new attempt", async () => {
    const { mesh, connection, emit } = await setup(0);
    await connection.bootstrapMesh();
    await vi.advanceTimersByTimeAsync(0);
    emit("disconnected");
    await vi.advanceTimersByTimeAsync(0);
    expect(mesh.connect).toHaveBeenCalledTimes(2);
  });

  it("does not join a device with no setup code", async () => {
    const { mesh, connection } = await setup(0);
    mesh.needs = true;
    await connection.bootstrapMesh();
    connection.powerOn();
    connection.requestReconnect();
    await vi.advanceTimersByTimeAsync(5_000);
    expect(mesh.connect).not.toHaveBeenCalled();
  });

  it("retries reading the saved setup code instead of failing", async () => {
    const { mesh, connection } = await setup(0);
    mesh.prepareProvisioning.mockRejectedValueOnce(new Error("credentials file is locked"));
    const boot = connection.bootstrapMesh();
    await vi.advanceTimersByTimeAsync(1_000);
    await boot;
    expect(mesh.prepareProvisioning).toHaveBeenCalledTimes(2);
  });
});
