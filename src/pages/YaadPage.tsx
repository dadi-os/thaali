import { useEffect, useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useLocation, useSearchParams } from "react-router-dom";
import { PageHeader } from "../shared/layout/shell/PageHeader";
import { createMemorySimulation, KIND_TOKEN, mergeGraph, type GraphData } from "../features/memory/graph";
import { MemoryGraph3D } from "../features/memory/MemoryGraph3D";
import { NodeSheet } from "../features/memory/NodeSheet";
import { isMeshOnline, yaad } from "../shared/api";
import { MenuSelect } from "../shared/overlay/MenuSelect";
import type { ActionList } from "../shared/interaction/actions";
import { Card } from "../shared/ui/Card";
import { syncForceSimulation } from "../shared/components/Graph/ForceGraph";
import { Icon } from "../shared/ui/Icon";
import { StateView, StaleBanner } from "../shared/states/ModuleState";
import { useConnection } from "../shared/hooks/useConnection";
import { agentsQueryOptions } from "../shared/hooks/useEvents";
import { useModuleState } from "../shared/hooks/useModuleState";
import { useRetained } from "../shared/hooks/useRetained";
import { useDismiss } from "../shared/interaction/dismiss";
import { Measured } from "../shared/layout/Measured";
import { Page } from "../shared/layout/Page";
import { failureProps } from "../shared/lib/ux/moduleState";
import { formatRelative } from "../shared/lib/ux/time";
import type { NodeKind } from "../types/yaad";

/** The page is wider than this before the sheet sits beside the graph; narrower, it is a drawer over it. */
const DOCK_ABOVE = 900;

/** The node sheet's width in px. */
const SHEET_WIDTH = 344;

/** The kinds after Everything, in the order the menu lists them. */
const KINDS = Object.keys(KIND_TOKEN) as NodeKind[];
/** The name each kind goes by in the menu. */
const KIND_CHIP = { person: "People", place: "Places", memory: "Memories", plan: "Plans", task: "Tasks" } as const satisfies Record<NodeKind, string>;
const KIND_ICON = { person: "people", place: "map", memory: "brain", plan: "cal", task: "checklist" } as const satisfies Record<NodeKind, string>;
/** The graph before Yaad has answered. */
const EMPTY: GraphData = { nodes: [], edges: [] };

/**
 * Yaad page: everything Yaad remembers as a live 3D graph, and the focused node's sheet docked beside it, or a drawer over it
 * when the page is narrow. A kind menu beside the search box (Everything, People, Places, Memories, Plans, Tasks, each with
 * its count) and the search narrow the graph to the nodes matching both, saying so when nothing does. `?focus=` names the node
 * to open on and `?kind=` the kind shown (kept as it changes), so the planner's links and a link open the page on a node.
 */
export function YaadPage() {
  const { state: connection } = useConnection();
  const location = useLocation();
  const [params] = useSearchParams();
  const [focusId, setFocusId] = useState<string | null>(params.get("focus"));
  // The kind is only how the built graph is drawn: it lives in state and is written to the URL behind the router's back, so a
  // change never makes a new location (which would read the graph again and build a new simulation, re-laying out the map).
  const [kind, setKindState] = useState<NodeKind | null>(() => KINDS.find((k) => k === params.get("kind")) ?? null);
  const setKind = (next: NodeKind | null) => {
    setKindState(next);
    const url = new URL(window.location.href);
    if (next === null) url.searchParams.delete("kind");
    else url.searchParams.set("kind", next);
    window.history.replaceState(window.history.state, "", url);
  };
  const [query, setQuery] = useState("");

  const graphQuery = useQuery({
    queryKey: ["yaad", "graph", location.key],
    queryFn: () => yaad.graph({}),
    enabled: isMeshOnline(connection),
  });
  const agents = useQuery({ ...agentsQueryOptions, enabled: isMeshOnline(connection) });
  const state = useModuleState(graphQuery, (data) => data.nodes.length === 0);
  const sim = useMemo(() => createMemorySimulation(), [location.key]);
  const graph = useMemo(() => {
    const data = graphQuery.data ? mergeGraph(EMPTY, graphQuery.data) : EMPTY;
    return syncForceSimulation(sim, data.nodes, data.edges);
  }, [sim, graphQuery.data]);
  useEffect(() => {
    // The harness reads the laid-out graph to check that a kind change leaves every node where it was.
    if (import.meta.env.DEV) (window as Window & { __yaadGraph?: unknown }).__yaadGraph = graph;
  }, [graph]);

  const focused = focusId === null ? null : (graph.nodes.find((n) => n.id === focusId) ?? null);
  useDismiss({ open: focused !== null, onDismiss: () => setFocusId(null) });

  const matches = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle && kind === null) {
      return null;
    }
    return new Set(graph.nodes.filter((n) => (kind === null || n.kind === kind) && (!needle || n.title.toLowerCase().includes(needle))).map((n) => n.id));
  }, [graph.nodes, query, kind]);
  const counts = useMemo(() => {
    const byKind = new Map<NodeKind, number>();
    for (const n of graph.nodes) {
      byKind.set(n.kind, (byKind.get(n.kind) ?? 0) + 1);
    }
    return byKind;
  }, [graph.nodes]);
  const kindActions: ActionList = [
    { id: "kind.all", label: "Everything", icon: "graph", selected: kind === null, count: graph.nodes.length, run: () => setKind(null) },
    "separator",
    ...KINDS.map((k) => ({ id: `kind.${k}`, label: KIND_CHIP[k], icon: KIND_ICON[k], selected: kind === k, count: counts.get(k) ?? 0, run: () => setKind(k) })),
  ];
  const picked = matches?.size === 1 ? [...matches][0]! : (graph.nodes.find((n) => n.title.toLowerCase() === query.trim().toLowerCase())?.id ?? null);

  let content;
  if (state.kind === "loading") {
    content = (
      <Card style={{ flex: 1, minWidth: 0, alignItems: "center", justifyContent: "center", gap: 14 }}>
        <svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true">
          <circle cx="32" cy="32" r="22" fill="none" stroke="#c9d4bf" strokeWidth="1.2" />
          <circle cx="32" cy="32" r="22" fill="none" stroke="#8fa382" strokeWidth="1.6" strokeLinecap="round" strokeDasharray="22 116" style={{ transformOrigin: "32px 32px", animation: "ui-spin 2.4s linear infinite" }} />
          <circle cx="32" cy="32" r="5" fill="#8fa382" />
        </svg>
        <span className="ui-label">Loading memory</span>
      </Card>
    );
  } else if (state.kind === "offline") {
    content = (
      <Card style={{ flex: 1, minWidth: 0 }}>
        <StateView kind="offline" title="dadi is unreachable" detail="Waiting for the mesh to reconnect" />
      </Card>
    );
  } else if (state.kind === "module-offline") {
    content = (
      <Card style={{ flex: 1, minWidth: 0 }}>
        <StateView
          kind="module-offline"
          title="Yaad isn’t answering"
          detail="Memory comes from Yaad. Your other modules still work."
          service={`${state.error.service}.dadi`}
          status={state.error.status}
          onRetry={() => void graphQuery.refetch()}
        />
      </Card>
    );
  } else if (state.kind === "error") {
    content = (
      <Card style={{ flex: 1, minWidth: 0 }}>
        <StateView kind="error" title="Yaad failed to answer" {...failureProps(state.error)} onRetry={() => void graphQuery.refetch()} />
      </Card>
    );
  } else if (state.kind === "empty") {
    content = (
      <Card style={{ flex: 1, minWidth: 0 }}>
        <StateView kind="empty" title="Nothing remembered yet" detail="Memory fills in as agents learn about your world." />
      </Card>
    );
  } else {
    content = (
      <Card style={{ flex: 1, minWidth: 0, minHeight: 0, position: "relative" }}>
        <Measured style={{ position: "absolute", inset: 0 }}>{() => <MemoryGraph3D sim={sim} graph={graph} focusId={focusId} matches={matches} onFocus={setFocusId} />}</Measured>
        {matches !== null && matches.size === 0 ? (
          <div style={{ position: "absolute", inset: 0, display: "flex", alignItems: "center", justifyContent: "center", pointerEvents: "none" }}>
            <div style={{ background: "var(--glass-solid)", borderRadius: 18, padding: "16px 8px", display: "flex", width: 340 }}>
              <StateView dense kind="empty" title="Nothing matches" detail={kind === null ? `No memory is called “${query.trim()}”.` : `No ${KIND_CHIP[kind].toLowerCase()} ${query.trim() === "" ? "yet" : `match “${query.trim()}”`}.`} />
            </div>
          </div>
        ) : null}
      </Card>
    );
  }

  const ready = state.kind === "ready";
  const shownNode = useRetained(focused);
  const sheet =
    shownNode === null ? undefined : (
      <NodeSheet node={shownNode} links={graph.links} agentName={(agentId) => agents.data?.find((agent) => agent.id === agentId)?.name} onSelect={setFocusId} onClose={() => setFocusId(null)} />
    );
  return (
    <Page name="yaad" aside={sheet} asideOpen={focused !== null} onAsideClose={() => setFocusId(null)} asideWidth={SHEET_WIDTH} dockAbove={DOCK_ABOVE}>
      <PageHeader
        title="Yaad"
        meta={ready ? `${graph.nodes.length} things remembered · ${graph.links.length} connections` : undefined}
        trailing={
          ready ? (
            <div style={{ display: "flex", alignItems: "center", gap: 8, flex: "0 1 auto", minWidth: 0 }}>
              <MenuSelect
                actions={kindActions}
                value={kind === null ? "Everything" : KIND_CHIP[kind]}
                label={`Show: ${kind === null ? "Everything" : KIND_CHIP[kind]}`}
                icon="filter"
                narrowed={kind !== null}
                folds
                style={{ width: 148 }}
              />
              <div style={{ flex: "0 1 260px", minWidth: 120 }}>
              <label className="search-field">
                <Icon name="search" size={15} />
                <input
                  type="search"
                  className="sfi"
                  placeholder="Search memory"
                  aria-label="Search memory"
                  value={query}
                  onChange={(event) => setQuery(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Escape") {
                      setQuery("");
                    } else if (event.key === "Enter" && picked !== null) {
                      setFocusId(picked);
                    }
                  }}
                />
              </label>
              </div>
            </div>
          ) : undefined
        }
      />
      {ready && state.stale !== null && connection === "connected" ? <StaleBanner text={`Showing what Yaad reported ${formatRelative(new Date(state.stale.since).toISOString())}`} onRetry={() => void graphQuery.refetch()} /> : null}
      {content}
    </Page>
  );
}
