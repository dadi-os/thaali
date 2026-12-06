import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ghar, isMeshOnline } from "../../shared/api";
import { GHAR_DEVICES_KEY } from "../../shared/api/ghar";
import { failureTarget, pushToast } from "../../contexts/toasts";
import { useConnection } from "../../shared/hooks/useConnection";
import type { GharDevice } from "../../types/ghar";
import { applyCommand, type DeviceCommand } from "./model";

/** First sentence of a transport or Ghar error, for the sheet. */
export function shownError(err: unknown): string {
  if (!(err instanceof Error)) {
    return String(err);
  }
  const match = err.message.match(/"message":"((?:\\.|[^"\\])*)"/);
  if (!match?.[1]) {
    return err.message;
  }
  return match[1].replace(/\\"/g, '"');
}

/**
 * The house as the Ghar page and the Home tile use it: devices (each with its tags) under the shared
 * Ghar key (kept live by Ghar's /changes stream), commands that run per device in order and
 * show their result as soon as Ghar accepts them, and registry writes. A command or write Ghar refuses, or that times out, is an
 * error toast naming the device or the write and Ghar's reason; a single device's toast opens that device.
 */
export function useHouse() {
  const { state: connection } = useConnection();
  const connected = isMeshOnline(connection);
  const queryClient = useQueryClient();
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set());

  const devicesQuery = useQuery({
    queryKey: GHAR_DEVICES_KEY,
    queryFn: () => ghar.listDevices(),
    enabled: connected,
  });

  const accept = (id: string, command: DeviceCommand["command"]) => {
    queryClient.setQueryData<{ devices: GharDevice[] }>(GHAR_DEVICES_KEY, (current) =>
      current ? { devices: current.devices.map((device) => (device.id === id ? applyCommand(device, command) : device)) } : current,
    );
  };

  /** Sends each device its commands in order, every device at once; resolves when all have settled. */
  async function run(commands: DeviceCommand[]): Promise<void> {
    if (commands.length === 0) {
      return;
    }
    const byDevice = new Map<string, DeviceCommand["command"][]>();
    for (const { id, command } of commands) {
      byDevice.set(id, [...(byDevice.get(id) ?? []), command]);
    }
    const ids = [...byDevice.keys()];
    setPending((current) => new Set([...current, ...ids]));
    const results = await Promise.allSettled(
      ids.map(async (id) => {
        for (const command of byDevice.get(id)!) {
          await ghar.command(id, command);
          accept(id, command);
        }
      }),
    );
    setPending((current) => new Set([...current].filter((id) => !byDevice.has(id))));
    const names = new Map(devicesQuery.data?.devices.map((device) => [device.id, device.name]));
    const failed = results.flatMap((result, index) => (result.status === "rejected" ? [{ id: ids[index]!, name: names.get(ids[index]!) ?? "A device", reason: shownError(result.reason) }] : []));
    const [first] = failed;
    if (first !== undefined && failed.length === 1) {
      pushToast({ key: `ghar:command:${first.id}`, tone: "error", title: `${first.name} command failed`, body: first.reason, target: { kind: "ghar", deviceId: first.id } });
    } else if (first !== undefined) {
      const reasons = new Set(failed.map((failure) => failure.reason));
      pushToast({ key: "ghar:commands", tone: "error", title: `${failed.length} device commands failed`, body: reasons.size === 1 ? `${failed.map((failure) => failure.name).join(", ")}: ${first.reason}` : failed.map((failure) => `${failure.name}: ${failure.reason}`).join(" · ") });
    }
    void queryClient.invalidateQueries({ queryKey: GHAR_DEVICES_KEY });
  }

  /**
   * Runs one registry write (a rename, tags); true when Ghar accepted it.
   * @param label what is being done, as the failure toast titles it: "Renaming reading"
   */
  async function write(label: string, action: () => Promise<unknown>): Promise<boolean> {
    try {
      await action();
      return true;
    } catch (err) {
      pushToast({ key: "ghar:write", tone: "error", title: `${label} failed`, body: shownError(err), target: failureTarget(err) });
      return false;
    } finally {
      void queryClient.invalidateQueries({ queryKey: ["ghar"] });
    }
  }

  return {
    connected,
    devicesQuery,
    pending,
    run,
    write,
  };
}

/** What {@link useHouse} returns. */
export type House = ReturnType<typeof useHouse>;
