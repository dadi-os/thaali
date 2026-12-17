import { nas } from "../../../shared/api";
import { createChunkedSession, createWebCodecsDecoder } from "./chunkedSession";
import { installedSessionFactory, type Session } from "./session";

/** Opens the live view of a tab: the installed factory's (the dev fixtures put a mock there), else the chunked stream and REST input of the contract. */
export function openSession(tab: string): Session {
  const installed = installedSessionFactory();
  if (installed !== null) {
    return installed(tab);
  }
  return createChunkedSession({
    openStream: (signal) => nas.web.openStream(tab, signal),
    sendInput: (messages) => nas.web.sendInput(tab, messages),
    createDecoder: createWebCodecsDecoder,
    now: () => performance.now(),
  });
}
