import { defineConfig, mergeConfig } from "vite";
import base from "./vite.config.ts";
import { LIVE_HOSTS, liveAllowed } from "./src/dev/liveAllow.ts";

/**
 * The dev server the visual loop screenshots: the app's own config with the host list and
 * Tauri-era hot-reload port removed, so it serves plain localhost with a working client. It also proxies `/__live/<host>/…` to the real
 * Yaad and Hath for `?fixtures=live`, answering 404 to anything that is not a read (see `src/dev/liveAllow.ts`).
 */
export default defineConfig((env) => {
  const merged = mergeConfig(base(env), {
    server: {
      host: "127.0.0.1",
      port: Number(process.env.VISUAL_PORT ?? 5174),
      strictPort: true,
      proxy: Object.fromEntries([
        ...(process.env.NAS_LIVE_URL
          ? [["/__nas", { target: process.env.NAS_LIVE_URL, changeOrigin: true, ws: false, rewrite: (path: string) => path.replace("/__nas", "") }]]
          : []),
        ...LIVE_HOSTS.map((host) => [
          `/__live/${host}`,
          {
            target: `http://${host}.dadi`,
            changeOrigin: true,
            rewrite: (path: string) => path.replace(`/__live/${host}`, ""),
            bypass: (req: { method?: string; url?: string }) => (liveAllowed(host, req.method ?? "", (req.url ?? "").replace(`/__live/${host}`, "")) ? undefined : false),
          },
        ]),
      ]),
    },
  });
  // Set after the merge: the base config sets `hmr: { clientPort: 80 }` (Vite 8 reads it as `server.ws.clientPort`) and a merged `hmr: false` does not clear it, so the page dials a socket nothing serves and shows the recovery screen.
  merged.server = { ...merged.server, hmr: undefined, ws: false };
  return merged;
});
