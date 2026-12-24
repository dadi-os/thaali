import type { HeadscalePublishStatus, NasLogEntry, NasNode, NasStatus } from "../../shared/api/nas";
import type { Scenario } from "../scenario";
import { ago, DAY, HOUR, MIN } from "./time";

const SERVICES = ["chaavi", "dwar", "ghar", "hath", "nas", "yaad"] as const;

const GB = 1_000_000_000;

/** Nas `GET /status`; in `module-offline` three modules are down and say why. */
export function status(scenario: Scenario): NasStatus {
  const down: readonly string[] = scenario === "module-offline" ? ["ghar", "yaad", "chaavi"] : [];
  return {
    uptime_seconds: 11 * 86_400 + 4 * 3600,
    services: SERVICES.map((name) => ({ name, healthy: !down.includes(name) })),
    disk: { free_bytes: 211 * GB, total_bytes: 248 * GB, used_percent: 14.9 },
    disks: [
      { name: "nvme0n1", model: "KINGSTON RBUSNS8154P3256GJ3", transport: "nvme", mount: "/sysroot", free_bytes: 211 * GB, total_bytes: 248 * GB, used_percent: 14.9 },
      { name: "sda", model: "ST1000LM035-1RK172", transport: "sata", mount: "/var/home", free_bytes: 904 * GB, total_bytes: 983 * GB, used_percent: scenario === "many" ? 91.3 : 8.0 },
    ],
    cpu: { name: "AMD Ryzen 7 3750H with Radeon Vega Mobile Gfx", used_percent: scenario === "many" ? 83.4 : 6.2 },
    memory: { name: "System memory", used_bytes: 26.8 * GB, total_bytes: 33.5 * GB, used_percent: 80.1 },
    gpu: [{ name: "AMD Radeon Vega Mobile", used_percent: 3 }],
    errors: down.map((name) => `${name}: health check failed: connection refused`),
  };
}

/** Nas `GET /logs/services`. */
export function logServices(): string[] {
  return [...SERVICES];
}

const MESSAGES: Array<[NasLogEntry["level"], string]> = [
  ["info", "request"],
  ["info", "run finished"],
  ["info", "lane started"],
  ["warn", "slow response from dwar: 4.2s"],
  ["error", "lane_failed: dwar returned 529 overloaded"],
  ["info", "ingest applied 3 operations"],
  ["debug", "poll"],
  ["error", "helper task task/browser/3f2a91 closed with an unfinished job"],
];

/** What the overloaded-lane error carries beyond the bare line: the provider's dump as the services log it, and the request it came from. */
function errorFields(msg: string): object {
  return msg.startsWith("lane_failed")
    ? { err: { message: "Error code: 529 - {'type': 'error', 'error': {'type': 'overloaded_error', 'message': 'Overloaded'}}" }, method: "POST", path: "/wake", status: 529, duration_ms: 4210 }
    : {};
}

/** Nas `GET /logs`: a spread of services and levels, newest first. */
export function logEntries(scenario: Scenario): NasLogEntry[] {
  if (scenario === "empty") {
    return [];
  }
  return Array.from({ length: 160 }, (_, i): NasLogEntry => {
    const service = SERVICES[i % SERVICES.length]!;
    const [level, msg] = MESSAGES[i % MESSAGES.length]!;
    const time = ago(i * 47_000 + 12_000);
    const long = scenario === "long" && i % 9 === 0;
    const text = long ? `${msg}: ${"upstream said ".repeat(30)}` : msg;
    return {
      time,
      service,
      level,
      msg: text,
      raw: JSON.stringify({ level, msg: text, service, time, request_id: `req-${i.toString(16).padStart(8, "0")}`, ...errorFields(msg) }),
    };
  });
}

const PLAIN_NODES: NasNode[] = [
  { node_name: "mac", online: true, pending: false, last_seen: ago(2 * MIN), ip_addresses: ["100.64.0.8", "fd7a:115c:a1e0::8"] },
  { node_name: "os", online: true, pending: false, last_seen: null, ip_addresses: ["100.64.0.1", "fd7a:115c:a1e0::1"] },
  { node_name: "phone", online: false, pending: false, last_seen: ago(3 * HOUR), ip_addresses: ["100.64.0.5", "fd7a:115c:a1e0::5"] },
  { node_name: "ipad", online: false, pending: true, last_seen: ago(2 * DAY), ip_addresses: [] },
];

const RICH_NODES: NasNode[] = [
  { node_name: "os", online: true, pending: false, last_seen: null, ip_addresses: ["100.64.0.1", "fd7a:115c:a1e0::1"], os: "linux", self: true, relay: null, tags: ["tag:box"], version: "1.80.2" },
  { node_name: "mac", online: true, pending: false, last_seen: ago(2 * MIN), ip_addresses: ["100.64.0.8", "fd7a:115c:a1e0::8"], os: "macOS", relay: null, version: "1.80.2" },
  { node_name: "phone", online: true, pending: false, last_seen: ago(MIN), ip_addresses: ["100.64.0.5", "fd7a:115c:a1e0::5"], os: "iOS", relay: "nyc", version: "1.80.0" },
  { node_name: "ipad", online: false, pending: true, last_seen: null, ip_addresses: [] },
  { node_name: "desk", online: false, pending: false, last_seen: ago(3 * HOUR), ip_addresses: ["100.64.0.11"], os: "windows", relay: null, version: "1.78.1" },
];

const MORE_NODES: NasNode[] = ["laptop", "studio", "watch", "tv", "kitchen", "garage", "guest"].map((node_name, i) => ({
  node_name,
  online: i % 3 !== 2,
  pending: i === 5,
  last_seen: i % 3 !== 2 ? ago((i + 1) * MIN) : ago((i + 1) * HOUR),
  ip_addresses: i === 5 ? [] : [`100.64.0.${20 + i}`],
  os: ["macOS", "iOS", "windows", "linux", "android", "linux", "iOS"][i],
}));

/** Nas `GET /clients`: the devices on dadi; the `nodes-*` scenarios vary how many and how much Nas says about each. */
export function clients(scenario: Scenario): { clients: NasNode[] } {
  switch (scenario) {
    case "nodes-rich":
      return { clients: RICH_NODES };
    case "nodes-many":
      return { clients: [...RICH_NODES, ...MORE_NODES] };
    case "nodes-one":
      return { clients: RICH_NODES.slice(0, 1) };
    case "nodes-none":
      return { clients: [] };
    default:
      return { clients: PLAIN_NODES };
  }
}

/** Nas `GET /headscale/publish`. */
export function headscalePublish(): HeadscalePublishStatus {
  return { control_url: "https://dadi.example.test", hostname: "dadi.example.test" };
}
