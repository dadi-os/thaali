import { useSyncExternalStore } from "react";
import type { ConnectionState } from "../api/transport";
import {
  connectTransport,
  disconnectTransport,
  getConnectionState,
  getLinkState,
  subscribeConnection,
  subscribeLink,
  type LinkState,
} from "../../contexts/connection";

export function useConnection(): {
  state: ConnectionState;
  /** Connected, connecting, failed or off: the one shared state of the link to dadi. */
  link: LinkState;
  connect: () => Promise<void>;
  disconnect: () => Promise<void>;
} {
  const state = useSyncExternalStore(
    subscribeConnection,
    getConnectionState,
    getConnectionState,
  );

  const link = useSyncExternalStore(subscribeLink, getLinkState, getLinkState);

  return {
    state,
    link,
    connect: connectTransport,
    disconnect: disconnectTransport,
  };
}
