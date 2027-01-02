import { createChaaviClient, type ChaaviClient } from "./chaavi";
import { createHathClient, type HathClient } from "./hath";
import { createGharClient, type GharClient } from "./ghar";
import { createNasClient, type NasClient } from "./nas";
import { NasLink, type LinkDial } from "./nas/link";
import { CHAAVI, HATH, GHAR, NAS, YAAD } from "./constants";
import { isTauriRuntime } from "../desktop/runtime";
import { APP_VERSION } from "../desktop/deviceCommands";
import { logLine } from "../lib/log";
import { deviceId } from "../../features/web/file/sync";
import type { Transport } from "./transport";
import { createPlannerClient, type PlannerClient } from "./planner";
import { createYaadClient, type YaadClient } from "./yaad";

export { createChaaviClient, type ChaaviClient } from "./chaavi";
export { createGharClient, type GharClient } from "./ghar";
export { createPlannerClient, type PlannerClient } from "./planner";
export {
  CHAAVI as CHAAVI_URL,
  CHAAVI_VAULT as CHAAVI_VAULT_URL,
  HATH as HATH_URL,
  YAAD as YAAD_URL,
  NAS as NAS_URL,
  GHAR as GHAR_URL,
} from "./constants";
export { CHAAVI, CHAAVI_VAULT, HATH, YAAD, NAS, GHAR } from "./constants";
export { isTauriRuntime } from "../desktop/runtime";
export type { Transport, ConnectionState } from "./transport";
export { isMeshOnline } from "./transport";

/** Singleton transport — set by {@link initApi} before the app mounts. */
export let transport!: Transport;

/** True when the mesh (Tauri) transport is active. */
export let usingMesh = false;

/** Shared Hath client bound to {@link HATH} and {@link transport}. */
export let hath!: HathClient;

/** Shared Yaad client bound to {@link YAAD} and {@link transport}. */
export let yaad!: YaadClient;

/** Shared planner client bound to {@link YAAD} and {@link transport}. */
export let planner!: PlannerClient;

/** Shared Nas client bound to {@link NAS} and {@link transport}. */
export let nas!: NasClient;

/** This device's sync link to Nas (`GET /sync`): what it mirrors of the box comes down it and its changes go up it. `useLiveQueries` keeps it up while the mesh is online. */
export let nasLink!: NasLink;

/** Shared Chaavi client bound to {@link CHAAVI} and {@link transport}. */
export let chaavi!: ChaaviClient;

/** Shared Ghar client bound to {@link GHAR} and {@link transport}. */
export let ghar!: GharClient;

/**
 * Select and wire the Transport + domain clients.
 * Tauri loads MeshTransport. A dev server URL with `?fixtures=<scenario>` wires the fixture
 * transport instead (dev builds in a window only; production bundles drop the branch, and
 * a test environment without a window has no URL to read).
 */
export async function initApi(): Promise<void> {
  const fixtures =
    import.meta.env.DEV && typeof window !== "undefined"
      ? (await import("../../dev/scenario")).readScenario(window.location.search)
      : null;
  let dial: LinkDial;
  if (fixtures !== null) {
    (await import("../../dev/clock")).installClock(window.location.search);
    const { FixtureTransport } = await import("../../dev/fixtureTransport");
    transport = new FixtureTransport(fixtures);
    if (fixtures !== "nas-live") {
      (await import("../../dev/mockSession")).installMockSessions();
      (await import("../../dev/mockPty")).installMockPty();
    }
    // In the desktop app the real engine draws these pages (scripts/smoke/bench.mjs serves them); only a plain browser needs the stand-in.
    if ((fixtures === "web-local" || fixtures === "web-composed") && !isTauriRuntime()) {
      (await import("../../dev/mockEngine")).installMockEngine((await import("../desktop/browser")).setBrowserEngine);
    }
    dial = (await import("../../dev/fixtureLink")).fixtureLinkDial(transport, NAS);
    usingMesh = false;
  } else if (isTauriRuntime()) {
    const { MeshTransport } = await import("./mesh-transport");
    transport = new MeshTransport();
    dial = (await import("../desktop/boxLink")).nativeLinkDial(new URL(NAS).hostname);
    usingMesh = true;
  } else {
    throw new Error("Thaali runs in the dadi desktop app; for development open the dev server with ?fixtures=<scenario>");
  }
  hath = createHathClient(transport, HATH);
  yaad = createYaadClient(transport, YAAD);
  planner = createPlannerClient(transport, YAAD);
  nasLink = new NasLink({
    dial,
    client: deviceId(),
    version: APP_VERSION,
    baseUrl: NAS,
    now: () => Date.now(),
    setTimeout: (run, ms) => setTimeout(run, ms),
    clearTimeout: (timer) => clearTimeout(timer as ReturnType<typeof setTimeout>),
    random: Math.random,
    log: logLine,
  });
  nas = createNasClient(transport, NAS, nasLink);
  chaavi = createChaaviClient(transport, CHAAVI);
  ghar = createGharClient(transport, GHAR);
}
