import { useQuery } from "@tanstack/react-query";
import { isMeshOnline, nas } from "../../shared/api";
import type { NasStatus, NasTask } from "../../shared/api/nas";
import { Badge } from "../../shared/ui/Badge";
import { Icon } from "../../shared/ui/Icon";
import { Skeleton } from "../../shared/ui/Skeleton";
import { Truncate } from "../../shared/ui/Truncate";
import { FooterPill, FooterStrip, MeterRow, SectionHeader, TileList, TileRow } from "../../shared/components/Module";
import { Measured } from "../../shared/layout/Measured";
import { useConnection } from "../../shared/hooks/useConnection";
import { useModuleState } from "../../shared/hooks/useModuleState";
import { POLL_MS } from "../../shared/lib/ux/poll";
import { tileNotice } from "../home/notice";
import { Tile, type TileGeometry } from "../home/Tile";
import { diskName } from "./HealthCard";
import { useWebTree } from "../web/data/useWebTree";
import type { NasWebTree } from "../../types/nas";
import { browsing, tileTasks } from "./taskList";

type Meter = { name: string; percent: number };

/** A task row's height. */
const TASK_ROW = 28;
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
  tasks: NasTask[];
  clients: Device[];
  /** Nas's live browsing tree, when it has been read. */
  web: NasWebTree | null;
  geometry: TileGeometry;
};

/** "All healthy", or the names of the modules that are down: "Gmail down", "Gmail, Chaavi down". */
export function healthSummary(status: NasStatus): string {
  const down = status.services.filter((service) => !service.healthy).map((service) => service.name);
  return down.length === 0 ? "All healthy" : `${down.join(", ")} down`;
}

/** A device on dadi, as Nas lists it. */
type Device = { node_name: string; online: boolean; pending?: boolean; ip_addresses?: string[] };

/** The devices the footer shows: only the ones online now, by name. */
export function onlineDevices(clients: Device[]): Device[] {
  return clients.filter((client) => client.online).sort((a, b) => a.node_name.localeCompare(b.node_name));
}

/** One online device, in the pill language of the other tiles' footers: a quiet network glyph in sage and its name; hovering says its addresses. */
function DeviceChip({ node_name, ip_addresses = [] }: Device) {
  return (
    <FooterPill tone="muted" title={[`${node_name} is on dadi`, ...ip_addresses].join(" · ")}>
      <span className="flex text-sage-text">
        <Icon name="wifi" size={14} />
      </span>
      <span className="font-medium text-ink">{node_name}</span>
    </FooterPill>
  );
}

/** As many meters as fit, the helper tasks that fit after them, and the devices online on dadi in a footer that scrolls sideways. */
function Body({ status, tasks, clients, web, geometry }: BodyProps) {
  const meters = metersOf(status).slice(0, Math.max(1, Math.min(4, Math.floor((geometry.bh + 12) / 42))));
  const { title, tasks: sorted } = tileTasks(tasks);
  const online = onlineDevices(clients);
  const open = web === null ? null : browsing(web, tasks);
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col" style={{ gap: BLOCK_GAP }}>
      <div className="flex flex-none flex-col gap-3">
        {meters.map((meter) => (
          <MeterRow key={meter.name} label={meter.name} value={`${Math.round(meter.percent)}%`} percent={meter.percent} />
        ))}
      </div>
      {open === null || open.tabs === 0 ? null : (
        <span className="flex-none text-[13px] text-ink-muted" title="Agent tabs close an hour after their last use">
          {`${open.tabs} agent ${open.tabs === 1 ? "tab" : "tabs"} open${open.working > 0 ? ` · ${open.working} working` : ""}`}
        </span>
      )}
      {sorted.length > 0 ? (
        <Measured style={{ overflow: "hidden" }}>
          {(size) => (
            <div className="flex flex-col">
              <SectionHeader title={title} count={sorted.length} />
              <TileList>
                {sorted.slice(0, Math.max(0, Math.floor((size.height - 24) / TASK_ROW))).map((task) => (
                  <TileRow key={task.task} size="sm" ruled={false} lead={<Icon name={task.kind === "browser" ? "browser" : "terminal"} size={14} />} trail={<Badge status={task.status} />}>
                    <Truncate text={task.owner} />
                  </TileRow>
                ))}
              </TileList>
            </div>
          )}
        </Measured>
      ) : (
        <div className="flex-1" />
      )}
      <FooterStrip>
        {online.length === 0 ? <span className="text-[13px] text-ink-muted">No devices online</span> : null}
        {online.map((client) => (
          <DeviceChip key={client.node_name} {...client} />
        ))}
      </FooterStrip>
    </div>
  );
}

/** Home's System tile: which modules answer, how loaded the box is, the agents' open browser tabs and helper tasks, and the devices on dadi. */
export function SystemTile({ order }: { order: number }) {
  const { state: connection } = useConnection();
  const connected = isMeshOnline(connection);
  const statusQuery = useQuery({ queryKey: ["nas", "status"], queryFn: () => nas.getStatus(), enabled: connected, refetchInterval: POLL_MS });
  const clientsQuery = useQuery({ queryKey: ["nas", "clients"], queryFn: () => nas.listClients(), enabled: connected, refetchInterval: POLL_MS });
  const tasksQuery = useQuery({ queryKey: ["nas", "tasks"], queryFn: () => nas.listTasks(), enabled: connected });
  const statusState = useModuleState(statusQuery, () => false);
  const clientsState = useModuleState(clientsQuery, () => false);
  const tasksState = useModuleState(tasksQuery, () => false);
  const web = useWebTree().state;
  const reads = [
    { state: statusState, query: statusQuery, request: "GET /status" },
    { state: clientsState, query: clientsQuery, request: "GET /clients" },
    { state: tasksState, query: tasksQuery, request: "GET /tasks" },
  ];
  const failed = reads.find((read) => read.state.kind === "error" || read.state.kind === "module-offline");
  const shown = failed ?? reads[0]!;
  const ready = statusState.kind === "ready" && clientsState.kind === "ready" && tasksState.kind === "ready";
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
      {(g) => (statusState.kind === "ready" && clientsState.kind === "ready" && tasksState.kind === "ready" ? <Body status={statusState.data} tasks={tasksState.data} clients={clientsState.data.clients} web={web.kind === "ready" ? web.data : null} geometry={g} /> : null)}
    </Tile>
  );
}
