// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** A fresh connection module over a mesh transport that fails `failures` joins before it connects (Infinity: never). */
async function setup(failures: number, savedOff = false) {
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
  const connection = await import("./connection");
  return { mesh, connection, emit };
}

describe("the link to dadi", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.doUnmock("../shared/api");
  });

  it("tries to join at launch with nobody pressing anything, and reads connected", async () => {
    const { mesh, connection } = await setup(0);
    await connection.bootstrapMesh();
    await vi.advanceTimersByTimeAsync(0);
    expect(mesh.connect).toHaveBeenCalledWith(undefined, false);
    expect(connection.getLinkState()).toBe("connected");
  });

  it("retries inside one attempt, then reads failed after 20 s without persisting anything", async () => {
    const { mesh, connection } = await setup(Infinity);
    await connection.bootstrapMesh();
    await vi.advanceTimersByTimeAsync(0);
    expect(connection.getLinkState()).toBe("connecting");
    await vi.advanceTimersByTimeAsync(connection.ATTEMPT_MS - 1_000);
    expect(connection.getLinkState()).toBe("connecting");
    expect(mesh.connect.mock.calls.length).toBeGreaterThan(2);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(connection.getLinkState()).toBe("failed");
    const tries = mesh.connect.mock.calls.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(mesh.connect).toHaveBeenCalledTimes(tries);
    expect(localStorage.getItem("thaali.powerOff")).toBeNull();
  });

  it("the power button starts a fresh attempt from failed", async () => {
    const { mesh, connection } = await setup(Infinity);
    await connection.bootstrapMesh();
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
