import { useQuery } from "@tanstack/react-query";
import { isMeshOnline, nas } from "../../shared/api";
import type { NasNode, NasStatus } from "../../shared/api/nas";
import { Skeleton } from "../../shared/ui/Skeleton";
import { Truncate } from "../../shared/ui/Truncate";
import { MeterRow, SectionHeader, TileList, TileRow } from "../../shared/components/Module";
import { Measured } from "../../shared/layout/Measured";
import { useConnection } from "../../shared/hooks/useConnection";
import { useModuleState } from "../../shared/hooks/useModuleState";
import { POLL_MS } from "../../shared/lib/ux/poll";
import { tileNotice } from "../home/notice";
import { Tile, type TileGeometry } from "../home/Tile";
import { diskName } from "./HealthCard";
import { formatAge } from "../../shared/lib/ux/time";

type Meter = { name: string; percent: number };

/** A device row's height. */
const NODE_ROW = 28;
/** The gap between the tile's blocks. */
const BLOCK_GAP = 16;

/** The meters Nas reported, CPU then memory then GPU then each disk; one it did not report is left out. */
function metersOf(status: NasStatus): Meter[] {
  const meters: Meter[] = [];
  if (status.cpu) {
    meters.push({ name: "CPU", percent: status.cpu.used_percent });
  }
  if (status.memory) {
    meters.push({ name: "Memory", percent: status.memory.used_percent });
  }
  const gpu = status.gpu?.[0];
  if (gpu?.used_percent !== undefined) {
    meters.push({ name: "GPU", percent: gpu.used_percent });
  }
  for (const disk of status.disks ?? []) {
    meters.push({ name: diskName(disk.mount), percent: disk.used_percent });
  }
  return meters;
}

type BodyProps = {
  status: NasStatus;
  nodes: NasNode[];
  geometry: TileGeometry;
};

/** "All healthy", or the names of the modules that are down: "Gmail down", "Gmail, Chaavi down". */
export function healthSummary(status: NasStatus): string {
  const down = status.services.filter((service) => !service.healthy).map((service) => service.name);
  return down.length === 0 ? "All healthy" : `${down.join(", ")} down`;
}

function nodeRank(node: NasNode): number {
  return node.online ? 0 : node.pending ? 1 : 2;
}

/** The nodes in the order the tile lists them: online first (the box leading), then the ones waiting to join, then the offline by most recent sighting; names break ties. */
export function orderNodes(nodes: NasNode[]): NasNode[] {
  const seen = (node: NasNode) => (node.last_seen === null ? 0 : Date.parse(node.last_seen));
  return [...nodes].sort((a, b) => {
    const byRank = nodeRank(a) - nodeRank(b);
    if (byRank !== 0) {
      return byRank;
    }
    if (a.online && a.self !== b.self) {
      return a.self ? -1 : 1;
    }
    return (!a.online && !a.pending ? seen(b) - seen(a) : 0) || a.node_name.localeCompare(b.node_name);
  });
}

/** What a node row's trailing word says: its system while online, "Waiting" while it has yet to join, or when it was last seen. */
export function nodeTrail(node: NasNode, now = Date.now()): string {
  if (node.online) {
    return node.os ?? "";
  }
  if (node.pending) {
    return "Waiting";
  }
  return node.last_seen === null ? "Offline" : `${formatAge(node.last_seen, now)} ago`;
}

/** Everything the mesh says about a node, for its hover: state, addresses, last seen, system, version, route and tags; a field Nas did not send is left out. */
export function nodeTitle(node: NasNode, now = Date.now()): string {
  const state = node.online ? "Online" : node.pending ? "Waiting to join" : "Offline";
  const lastSeen = node.last_seen === null || node.online ? [] : [`Last seen ${formatAge(node.last_seen, now)} ago`];
  const route = node.relay === undefined || !node.online ? [] : [node.relay === null ? "Direct" : `Relayed via ${node.relay}`];
  const facts = [node.self ? `${node.node_name} · the box` : node.node_name, state, ...lastSeen, ...(node.os === undefined ? [] : [node.os]), ...(node.version === undefined ? [] : [`v${node.version}`]), ...route, ...(node.tags ?? []), ...node.ip_addresses];
  return facts.join(" · ");
}

const NODE_DOT = ["bg-sage", "bg-clay", "bg-ink-ghost"] as const;

/** As many meters as fit, then the devices on dadi in the room left: online, waiting, then offline with when they were seen, and a quiet "+N more" when the list is longer than the room. */
function Body({ status, nodes, geometry }: BodyProps) {
  const ordered = orderNodes(nodes);
  const reserved = BLOCK_GAP + 24 + Math.max(1, Math.min(ordered.length, 2)) * NODE_ROW;
  const meters = metersOf(status).slice(0, Math.max(1, Math.min(4, Math.floor((geometry.bh - reserved + 12) / 42))));
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" style={{ gap: BLOCK_GAP }}>
      <div className="flex flex-none flex-col gap-3">
        {meters.map((meter) => (
          <MeterRow key={meter.name} label={meter.name} value={`${Math.round(meter.percent)}%`} percent={meter.percent} />
        ))}
      </div>
      <Measured style={{ overflow: "hidden" }}>
        {(size) => {
          const room = Math.max(0, Math.floor((size.height - 24) / NODE_ROW));
          const shown = ordered.length > room ? ordered.slice(0, Math.max(0, room - 1)) : ordered;
          const more = ordered.length - shown.length;
          return (
            <div className="flex flex-col">
              <SectionHeader title="Devices" count={ordered.length === 0 ? undefined : `${ordered.filter((node) => node.online).length} online`} />
              {ordered.length === 0 ? (
                <span className="text-[13px] text-ink-muted">No devices have joined dadi yet</span>
              ) : (
                <TileList>
                  {shown.map((node) => (
                    <TileRow key={node.node_name} size="sm" ruled={false} lead={<span className={`size-[7px] flex-none rounded-full ${NODE_DOT[nodeRank(node)]}`} />} trail={<span className="flex-none text-[12px] text-ink-muted">{nodeTrail(node)}</span>}>
                      <span title={nodeTitle(node)} className={`flex min-w-0 items-baseline gap-1.5 ${node.online ? "" : "text-ink-muted"}`}>
                        <Truncate text={node.node_name} />
                        {node.self ? <span className="flex-none text-[12px] text-ink-muted">box</span> : null}
                      </span>
                    </TileRow>
                  ))}
                  {more > 0 ? (
                    <TileRow key="more" size="sm" ruled={false}>
                      <span className="text-[13px] text-ink-muted">{`+${more} more`}</span>
                    </TileRow>
                  ) : null}
                </TileList>
              )}
            </div>
          );
        }}
      </Measured>
    </div>
  );
}

/** Home's System tile: which modules answer, how loaded the box is, and the devices on dadi. */
export function SystemTile({ order }: { order: number }) {
  const { state: connection } = useConnection();
  const connected = isMeshOnline(connection);
  const statusQuery = useQuery({ queryKey: ["nas", "status"], queryFn: () => nas.getStatus(), enabled: connected, refetchInterval: POLL_MS });
  const clientsQuery = useQuery({ queryKey: ["nas", "clients"], queryFn: () => nas.listClients(), enabled: connected, refetchInterval: POLL_MS });
  const statusState = useModuleState(statusQuery, () => false);
  const clientsState = useModuleState(clientsQuery, () => false);
  const reads = [
    { state: statusState, query: statusQuery, request: "GET /status" },
    { state: clientsState, query: clientsQuery, request: "GET /clients" },
  ];
  const failed = reads.find((read) => read.state.kind === "error" || read.state.kind === "module-offline");
  const shown = failed ?? reads[0]!;
  const ready = statusState.kind === "ready" && clientsState.kind === "ready";
  return (
    <Tile
      area="system"
      title="System"
      to="/system"
      order={order}
      summary={statusState.kind === "ready" && ready ? healthSummary(statusState.data) : undefined}
      loading={failed === undefined && !ready && shown.state.kind === "loading"}
      notice={failed === undefined && !ready && shown.state.kind === "loading" ? null : tileNotice(shown.state, { name: "Nas", request: shown.request, empty: ["Nothing reported", ""] }, () => void shown.query.refetch())}
      skeleton={(g) => (
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <div className="flex flex-col gap-3">
            {Array.from({ length: Math.max(3, Math.min(5, Math.floor((g.bh - 40) / 36))) }, (_, i) => (
              <div key={i} className="flex flex-col gap-1">
                <Skeleton width="100%" height={16} />
                <Skeleton width="100%" height={6} />
              </div>
            ))}
          </div>
        </div>
      )}
    >
      {(g) => (statusState.kind === "ready" && clientsState.kind === "ready" ? <Body status={statusState.data} nodes={clientsState.data.clients} geometry={g} /> : null)}
    </Tile>
  );
}
