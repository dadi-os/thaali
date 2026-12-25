import type { PtyEvent } from "../features/web/terminal/frames";
import { installPtyOpener, PtyRefusal, type PtyLink } from "../features/web/terminal/link";

declare global {
  interface Window {
    /** Dev controls over the mock terminal sockets: drop a live one, or what the next attachments are told. */
    __pty?: {
      drop: (tab: string) => void;
      /** Makes later attachments to `tab` refuse with `code` (null lets them in again). */
      refuse: (tab: string, code: string | null) => void;
      /** Writes text to a live tab as the shell's output. */
      emit: (tab: string, text: string) => void;
    };
  }
}

const ESC = "\x1b[";
const green = (text: string) => `${ESC}32m${text}${ESC}0m`;
const blue = (text: string) => `${ESC}34m${text}${ESC}0m`;
const faint = (text: string) => `${ESC}90m${text}${ESC}0m`;
const red = (text: string) => `${ESC}31m${text}${ESC}0m`;
const yellow = (text: string) => `${ESC}33m${text}${ESC}0m`;
const prompt = `${green("dadi@box")} ${blue("~/projects/thaali")} $ `;

/** What a fixture tab's shell shows on attach: the replay Nas sends first. */
function replayOf(tab: string): string {
  const build = [
    `${prompt}git status -sb`,
    `## main...origin/main [ahead 6]`,
    ` ${yellow("M")} src/features/web/sidebar/index.tsx`,
    ` ${green("A")} src/features/web/terminal/index.tsx`,
    `${faint("??")} src/shared/desktop/pty.ts`,
    `${prompt}npm run build`,
    ``,
    `> thaali@0.0.0 build`,
    `> tsc && vite build`,
    ``,
    `${blue("vite v6.4.1")} building for production...`,
    `${green("✓")} 1874 modules transformed.`,
    `dist/assets/index-DxK2.js   ${yellow("1,204.51 kB")} ${faint("│ gzip: 372.18 kB")}`,
    `${red("error")} src/dev/fixtures/hath.ts(88,14): Type 'string' is not assignable to type 'TaskStatus'.`,
    `  see https://example.com/docs/errors#TS2322 or /var/home/ankur/projects/thaali/src/dev/fixtures/hath.ts:88:14`,
    ``,
  ];
  const long = Array.from({ length: 1200 }, (_, i) => `${faint(String(i + 1).padStart(5, " "))}  ${i % 50 === 49 ? red("ERROR") : green("info ")} worker-${i % 8} handled request ${(i * 7919) % 100000} in ${(i * 13) % 97} ms`);
  const lines = tab === "pt-long" ? long : build;
  return `${ESC}2J${ESC}H${lines.join("\r\n")}\r\n${tab === "pt-long" ? "" : prompt}`;
}

/** Puts a mock terminal socket where the native one goes: a replay, an echo of what is typed, and the endings a flow needs, driven by the tab's id. */
export function installMockPty(): void {
  const open = new Map<string, Array<(event: PtyEvent) => void>>();
  const refusals = new Map<string, string>();
  const send = (tab: string, text: string) => open.get(tab)?.forEach((listener) => listener({ kind: "output", bytes: new TextEncoder().encode(text) }));
  window.__pty = {
    drop: (tab) => open.get(tab)?.forEach((listener) => listener({ kind: "dropped", reason: "the socket ended" })),
    refuse: (tab, code) => void (code === null ? refusals.delete(tab) : refusals.set(tab, code)),
    emit: send,
  };
  installPtyOpener(async (tab, _cols, _rows, onEvent) => {
    const code = refusals.get(tab) ?? (tab === "pt-gone" ? "terminal_gone" : tab === "pt-failed" ? "tab_not_terminal" : tab === "pt-unsupported" ? "pty_http_501" : tab === "pt-reconnect" ? "pty_dial_failed" : null);
    await new Promise((resolve) => setTimeout(resolve, 120));
    if (code !== null) {
      throw new PtyRefusal(code, code === "pty_dial_failed" ? "nas.dadi did not answer in 10s" : `the box answered ${code}`);
    }
    open.set(tab, [...(open.get(tab) ?? []), onEvent]);
    queueMicrotask(() => {
      onEvent({ kind: "output", bytes: new TextEncoder().encode(replayOf(tab)) });
      if (tab === "pt-ended") {
        setTimeout(() => onEvent({ kind: "closed", reason: "terminal_ended" }), 400);
      }
    });
    const link: PtyLink = {
      input: (bytes) => {
        const text = new TextDecoder().decode(bytes);
        send(tab, text === "\r" ? `\r\n${prompt}` : text === "\x7f" ? "\b \b" : text);
      },
      resize: () => undefined,
      close: () => void open.set(tab, (open.get(tab) ?? []).filter((listener) => listener !== onEvent)),
    };
    return link;
  });
}
