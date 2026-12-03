import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Mesh = {
  needs: boolean;
  connect: ReturnType<typeof vi.fn>;
  prepareProvisioning: ReturnType<typeof vi.fn>;
};

/** A fresh connection module over a mesh transport that fails `failures` joins before it connects. */
async function setup(failures: number) {
  vi.resetModules();
  let remaining = failures;
  const listeners = new Set<(state: string) => void>();
  const mesh: Mesh & Record<string, unknown> = {
    needs: false,
    connect: vi.fn(async () => {
      if (remaining > 0) {
        remaining -= 1;
        throw new Error("the box is not answering");
      }
    }),
    prepareProvisioning: vi.fn(async () => undefined),
    needsProvisioningKey: () => mesh.needs,
    connectionState: () => "disconnected",
    onConnectionChange: (listener: (state: string) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  vi.doMock("../shared/api", () => ({ transport: mesh, usingMesh: true }));
  vi.doMock("../shared/lib/log", () => ({ logLine: () => undefined }));
  const connection = await import("./connection");
  return { mesh, connection };
}

describe("a provisioned device joins by itself", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.useRealTimers();
    vi.doUnmock("../shared/api");
  });

  it("joins at launch with nobody pressing anything", async () => {
    const { mesh, connection } = await setup(0);
    await connection.bootstrapMesh();
    await vi.advanceTimersByTimeAsync(0);
    expect(mesh.connect).toHaveBeenCalledTimes(1);
    expect(mesh.connect).toHaveBeenCalledWith(undefined, false);
  });

  it("keeps trying through failures with backoff and never rejects", async () => {
    const { mesh, connection } = await setup(3);
    await connection.bootstrapMesh();
    await vi.advanceTimersByTimeAsync(0);
    expect(mesh.connect).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(1_000);
    expect(mesh.connect).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(2_000);
    expect(mesh.connect).toHaveBeenCalledTimes(3);
    await vi.advanceTimersByTimeAsync(4_000);
    expect(mesh.connect).toHaveBeenCalledTimes(4);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(mesh.connect).toHaveBeenCalledTimes(4);
  });

  it("a fresh request cuts the wait short and re-establishes the path", async () => {
    const { mesh, connection } = await setup(1);
    await connection.bootstrapMesh();
    await vi.advanceTimersByTimeAsync(0);
    expect(mesh.connect).toHaveBeenCalledTimes(1);
    connection.requestReconnect();
    await vi.advanceTimersByTimeAsync(0);
    expect(mesh.connect).toHaveBeenCalledTimes(2);
    expect(mesh.connect).toHaveBeenLastCalledWith(undefined, true);
  });

  it("does not join a device with no setup code", async () => {
    const { mesh, connection } = await setup(0);
    mesh.needs = true;
    await connection.bootstrapMesh();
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
