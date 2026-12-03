/// <reference types="vitest/config" />
import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import process from "node:process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = dirname(fileURLToPath(import.meta.url));
const packageJson = JSON.parse(
  readFileSync(join(root, "package.json"), "utf8"),
) as { version: string };

/** Set by `tauri dev` / `tauri build` — keep existing Tauri Vite wiring untouched. */
const tauriHost = process.env.TAURI_DEV_HOST;
const isTauriCli = Boolean(
  process.env.TAURI_ENV_PLATFORM || process.env.TAURI_DEV_HOST,
);

export default defineConfig(() => ({
  plugins: [react(), tailwindcss()],
  clearScreen: false,
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          // Shiki and the highlighter built on it (@streamdown/code) form an import cycle when the splitter puts them in
          // separate chunks: @streamdown/code then runs before Shiki's tables exist and every file fails to color. One chunk has no cycle.
          groups: [{ name: "shiki", test: /node_modules[\\/](shiki|@shikijs|@streamdown[\\/]code)[\\/]/ }],
        },
      },
    },
  },
  define: {
    __THAALI_APP_VERSION__: JSON.stringify(packageJson.version),
  },
  test: {
    environment: "node",
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
    setupFiles: ["src/testSetup.ts"],
  },
  server: isTauriCli
    ? {
        port: 1420,
        strictPort: true,
        host: tauriHost || false,
        hmr: tauriHost
          ? {
              protocol: "ws",
              host: tauriHost,
              port: 1421,
            }
          : undefined,
        watch: {
          ignored: ["**/src-tauri/**"],
        },
      }
    : {
        host: "0.0.0.0",
        port: 8080,
        strictPort: true,
        allowedHosts: ["thaali.dadi"],
        hmr: {
          clientPort: 80,
        },
        watch: {
          ignored: ["**/src-tauri/**"],
        },
      },
}));
