import { useCallback } from "react";
import { MutationObserver, useMutationState, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import { ghar, isMeshOnline } from "../../shared/api";
import { GHAR_DEVICES_KEY } from "../../shared/api/ghar";
import { failureTarget, pushToast } from "../../contexts/toasts";
import { useConnection } from "../../shared/hooks/useConnection";
import type { GharCommand, GharDevice } from "../../types/ghar";
import { applyCommand, type DeviceCommand } from "./model";

/** The mutation key of the commands on their way to Ghar. They are held in the query client, so a page opened while one is still travelling shows it too. */
const COMMAND_KEY = ["ghar", "command"] as const;

/** The commands one device was given together, in order. */
type Sending = { id: string; commands: GharCommand[] };

/** Each device's latest send. The next one waits for it, so a device gets its commands in the order they were given. */
const queues = new WeakMap<QueryClient, Map<string, Promise<unknown>>>();

/** The devices with these commands applied over them, in the order they were given. */
function withSending(answer: { devices: GharDevice[] }, sending: Sending[]): { devices: GharDevice[] } {
  if (sending.length === 0) {
    return answer;
  }
  return { devices: answer.devices.map((device) => sending.filter((send) => send.id === device.id).flatMap((send) => send.commands).reduce(applyCommand, device)) };
}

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
 * Ghar key (kept live by Ghar's /changes stream), commands that show on the device at once and are sent
 * per device in order, and registry writes. What shows is what Ghar last reported with the commands still on their way
 * applied over it, so a read that lands meanwhile does not undo them. A command Ghar refuses, or that times out, stops
 * being applied, which puts the device back. That, like a failed write, is an error toast naming the device or the write
 * and Ghar's reason; a single device's toast opens that device.
 */
export function useHouse() {
  const { state: connection } = useConnection();
  const connected = isMeshOnline(connection);
  const queryClient = useQueryClient();
  const sending = useMutationState({ filters: { mutationKey: COMMAND_KEY, status: "pending" }, select: (mutation) => mutation.state.variables as Sending });

  const devicesQuery = useQuery({
    queryKey: GHAR_DEVICES_KEY,
    queryFn: () => ghar.listDevices(),
    enabled: connected,
    select: useCallback((answer: { devices: GharDevice[] }) => withSending(answer, sending), [sending]),
  });

  /** Writes a command Ghar accepted into the cached answer. A read already under way may be from before it, so it is dropped. */
  const accept = async (id: string, command: GharCommand) => {
    await queryClient.cancelQueries({ queryKey: GHAR_DEVICES_KEY });
    queryClient.setQueryData<{ devices: GharDevice[] }>(GHAR_DEVICES_KEY, (current) =>
      current ? { devices: current.devices.map((device) => (device.id === id ? applyCommand(device, command) : device)) } : current,
    );
  };

  /** Sends one device its commands after those it was already given. */
  const send = (variables: Sending): Promise<void> => {
    const queue = queues.get(queryClient) ?? new Map<string, Promise<unknown>>();
    queues.set(queryClient, queue);
    const before = queue.get(variables.id);
    const sender = new MutationObserver<void, Error, Sending>(queryClient, {
      mutationKey: COMMAND_KEY,
      // Sent whatever the browser thinks of the network, and `run` says why one failed.
      networkMode: "always",
      meta: { inline: true },
      mutationFn: async ({ id, commands }) => {
        await before;
        for (const command of commands) {
          await ghar.command(id, command);
          await accept(id, command);
        }
      },
    });
    const sent = sender.mutate(variables);
    queue.set(
      variables.id,
      // Nothing watches the sender once it has settled, so the cache can let its mutation go.
      sent.catch(() => undefined).finally(() => sender.reset()),
    );
    return sent;
  };

  /** Shows the commands at once and sends each device its own in order, every device at once; resolves when all have settled. */
  async function run(commands: DeviceCommand[]): Promise<void> {
    if (commands.length === 0) {
      return;
    }
    const byDevice = new Map<string, GharCommand[]>();
    for (const { id, command } of commands) {
      byDevice.set(id, [...(byDevice.get(id) ?? []), command]);
    }
    const ids = [...byDevice.keys()];
    const results = await Promise.allSettled(ids.map((id) => send({ id, commands: byDevice.get(id)! })));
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
    run,
    write,
  };
}

/** What {@link useHouse} returns. */
export type House = ReturnType<typeof useHouse>;
