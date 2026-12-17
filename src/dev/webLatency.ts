import { logLine } from "../shared/lib/log";
import { createMockSession } from "./mockSession";
import { measureSession, type LatencyRun } from "../features/web/viewer/latencyRun";
import { openTransport, type WebTransportChoice } from "../features/web/viewer/openSession";

/** What a comparison can run: the dev mock, or any of the real transports. */
export type LatencyTransport = "mock" | WebTransportChoice;

/** One transport's result, or why it could not run. */
export type LatencyRow = { transport: LatencyTransport; run?: LatencyRun; error?: string };

declare global {
  interface Window {
    /** Dev only: measures click-to-photon on tab sessions, one transport after another. */
    __webLatency?: {
      compare: (tab: string, transports?: readonly LatencyTransport[], options?: { clicks?: number; gapMs?: number }) => Promise<LatencyRow[]>;
    };
  }
}

/**
 * Installs `window.__webLatency.compare(tab, transports?, {clicks?, gapMs?})` for the dev app. For each transport it opens a session on `tab`, clicks the centre of the page `clicks` times (20) and logs
 * and returns p50, p95, max and the clicks that never saw their picture, as `console.table` shows them. The tab has to be a live page that repaints on a press (the page `rtcprobe -url` opens
 * does). Nothing here names a box: the window's own connection to Nas is used, so it runs wherever the app is connected. `mock` needs no connection.
 */
export function installWebLatency(): void {
  window.__webLatency = {
    async compare(tab, transports = ["mock", "chunked", "rtc-video", "rtc-datachannel"], options = {}) {
      const rows: LatencyRow[] = [];
      for (const transport of transports) {
        try {
          const session = transport === "mock" ? createMockSession(tab) : openTransport(tab, transport);
          const run = await measureSession(session, {
            clicks: options.clicks ?? 20,
            gapMs: options.gapMs ?? 250,
            timeoutMs: 10_000,
            viewport: { width: 1280, height: 720, dpr: window.devicePixelRatio || 1 },
            now: () => performance.now(),
            sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
          });
          logLine("info", `click-to-photon ${transport}: p50 ${run.p50} ms, p95 ${run.p95} ms, max ${run.max} ms over ${run.count} inputs (${run.lost} lost)`, "browser_latency_compare");
          rows.push({ transport, run });
        } catch (error) {
          rows.push({ transport, error: error instanceof Error ? error.message : String(error) });
        }
      }
      console.table(rows.map((row) => ({ transport: row.transport, ...row.run, error: row.error })));
      return rows;
    },
  };
}
