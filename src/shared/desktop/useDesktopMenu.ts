import { useEffect, useEffectEvent, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { isMeshOnline } from "../api";
import { useConnection } from "../hooks/useConnection";
import { useChords } from "../interaction/shortcuts";
import { agentsQueryOptions } from "../hooks/useEvents";
import { getChatState, openAgent, subscribeChat } from "../../contexts/chat";
import { subscribeDesktopShell } from "../../contexts/desktopShell";
import { requestDock } from "../../contexts/dock";
import { SEARCH_ENGINES, setSearchEngine, useSearchEngine } from "../../features/web/address";
import { toggleDiagnostics } from "../diagnostics/flash";
import { toggleLayered } from "./layered";
import { pushToast } from "../../contexts/toasts";
import { logLine } from "../lib/log";
import { CHORDS, listenMenu, runChord, setMenuLabel, setMenuReady, setMenuRows, useMenuAction } from "./menu";
import { setTrayUnread } from "./trayMark";
import { useDesktopUpdate } from "./useDesktopUpdate";
import type { AgentPresence } from "../../types/hath";

/** The agents the Agents menu lists: those whose loop is running, since the rest have nothing to show. */
export function workingAgents<T extends { presence: { state: AgentPresence["state"] } }>(agents: T[]): T[] {
  return agents.filter((agent) => agent.presence.state === "working");
}

/** Cap on the Agents menu's rows (the full list is on the Hath page). */
const AGENT_ROWS_MAX = 16;

const ALL_CHORDS = [...new Set(CHORDS.values())];

/**
 * The page's half of the native menu (see `shared/desktop/menu.ts`): reports that the page is up, runs the menu's global actions
 * (pages, Talk to Dadi, provisioning, forgetting this device, opening a working agent), runs a menu chord's handler from the
 * keyboard, and keeps the Agents menu's rows and the Windows tray's unread dot current. Update, disconnect, reload, logs and quit are not here:
 * they run in Rust and need nothing from the page.
 */
export function useDesktopMenu(opts: { onProvision: () => void; onForget: () => void; onShortcuts: () => void }): void {
  const navigate = useNavigate();
  const { state } = useConnection();
  const online = isMeshOnline(state);
  const unread = useSyncExternalStore(subscribeChat, () => Object.values(getChatState().unread).some((count) => count > 0));
  const agentsQuery = useQuery({ ...agentsQueryOptions, enabled: online });
  const onForget = useEffectEvent(opts.onForget);

  useDesktopUpdate();
  useChords(ALL_CHORDS, runChord);

  useEffect(() => {
    setMenuReady(true);
    let stop: (() => void) | undefined;
    let gone = false;
    void listenMenu().then((unlisten) => (gone ? unlisten() : (stop = unlisten)));
    const stopShell = subscribeDesktopShell((action) => {
      if (action.type === "forget_device") {
        onForget();
      }
    });
    return () => {
      gone = true;
      stop?.();
      stopShell();
      setMenuReady(false);
    };
  }, []);

  useMenuAction("nav.home", () => navigate("/"));
  useMenuAction("nav.hath", () => navigate("/hath"));
  useMenuAction("nav.yaad", () => navigate("/yaad"));
  useMenuAction("nav.planner", () => navigate("/planner"));
  useMenuAction("nav.chaavi", () => navigate("/chaavi"));
  useMenuAction("nav.ghar", () => navigate("/ghar"));
  useMenuAction("nav.system", () => navigate("/system"));
  useMenuAction("dock.open", requestDock);
  useMenuAction("device.provision", opts.onProvision, online);
  useMenuAction("device.forget", opts.onForget);
  useMenuAction("agent.open", (agentId) => {
    if (agentId !== undefined) {
      navigate("/");
      openAgent(agentId);
    }
  });
  const engine = useSearchEngine();
  useMenuAction("search.google", () => setSearchEngine("google"));
  useMenuAction("search.duckduckgo", () => setSearchEngine("duckduckgo"));
  useMenuAction("search.bing", () => setSearchEngine("bing"));
  useMenuAction("search.brave", () => setSearchEngine("brave"));
  useEffect(() => {
    for (const [id, { name }] of Object.entries(SEARCH_ENGINES)) {
      setMenuLabel(`search.${id}`, id === engine ? `✓ ${name}` : null);
    }
  }, [engine]);
  useMenuAction("help.shortcuts", opts.onShortcuts);
  useMenuAction("help.diagnostics", () => {
    const on = toggleDiagnostics();
    pushToast({ key: "diagnostics", tone: "info", title: on ? "Diagnostics on" : "Diagnostics off", body: on ? "A region that remounts is outlined in red for a moment. Every show, hide and remount is in the log." : undefined });
  });

  useMenuAction("help.layered", () => {
    const on = toggleLayered();
    pushToast({ key: "layered", tone: "info", title: on ? "Layered page on after restart" : "Layered page off after restart", body: on ? "macOS only. Menus and dialogs are drawn over the live page, which keeps playing." : undefined });
  });

  useEffect(() => {
    const working = agentsQuery.isSuccess && agentsQuery.data !== undefined ? workingAgents(agentsQuery.data).slice(0, AGENT_ROWS_MAX) : [];
    setMenuRows(
      "agents",
      working.map((agent) => ({ arg: agent.id, text: agent.name })),
    );
  }, [agentsQuery.data, agentsQuery.isSuccess]);

  useEffect(() => {
    setTrayUnread(unread).catch((err: unknown) => logLine("error", `tray mark was not updated: ${err instanceof Error ? err.message : String(err)}`, "tray_update_rejected"));
  }, [unread]);
}
