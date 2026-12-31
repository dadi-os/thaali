import { useEffect, useRef, useState, type RefObject } from "react";
import "@xterm/xterm/css/xterm.css";
import { Terminal, type ILink } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import { SearchAddon } from "@xterm/addon-search";
import { AnimatePresence, motion } from "motion/react";
import { copyText, readText } from "../../../shared/desktop/clipboard";
import { useMenuAction } from "../../../shared/desktop/menu";
import { logLine } from "../../../shared/lib/log";
import { pushToast } from "../../../contexts/toasts";
import { clampSize, OutputQueue } from "./frames";
import { findLinks, type TerminalLink } from "./links";
import { terminalTheme, terminalType } from "./theme";
import { Find } from "./Find";

/** What the attachment drives on the screen. */
export type ScreenControls = {
  /** Draws output; the first bytes of an attachment (`replay`) start the screen over. */
  write: (bytes: Uint8Array, replay: boolean) => void;
  /** The viewport in cells, for the attachment's size. */
  size: () => { cols: number; rows: number };
  /** Clears the screen and its scrollback. */
  clear: () => void;
  focus: () => void;
};

/** Props of {@link Screen}. */
export type ScreenProps = {
  controls: RefObject<ScreenControls | null>;
  /** The screen is ready: the attachment may start. */
  onReady: () => void;
  /** What the person typed, as the terminal reports it (`binary` for the few non-UTF-8 reports such as mouse events). */
  onInput: (data: string, binary: boolean) => void;
  onResize: (cols: number, rows: number) => void;
  /** Output is piling up faster than it can be drawn: the attachment should start over rather than grow without bound. */
  onOverflow: () => void;
  /** A link was activated with Cmd (Ctrl) held. */
  onLink: (link: TerminalLink) => void;
  /** Whether input reaches the shell: false dims the screen and shows a not-allowed cursor. */
  typing: boolean;
};

/** Output waiting to be drawn past this many bytes means the page cannot keep up; the attachment starts over (Nas drops a slow viewer for the same reason). */
const MAX_PENDING = 4 * 1024 * 1024;
const SCROLLBACK = 5000;

const isMac = /Mac/.test(navigator.platform);

/** A Cmd-chord or Option-arrow the shell wants as a line-editing key: Cmd-Left/Right to the line's ends, Cmd-Backspace to delete the line, Option-Left/Right by word. */
function lineEditing(event: KeyboardEvent): string | null {
  if (!isMac) {
    return null;
  }
  if (event.metaKey && !event.altKey) {
    return event.key === "ArrowLeft" ? "\x01" : event.key === "ArrowRight" ? "\x05" : event.key === "Backspace" ? "\x15" : null;
  }
  if (event.altKey && !event.metaKey && !event.ctrlKey) {
    return event.key === "ArrowLeft" ? "\x1bb" : event.key === "ArrowRight" ? "\x1bf" : null;
  }
  return null;
}

/**
 * The xterm.js screen of a terminal tab. Cmd-chords (and, off the Mac, Ctrl-Shift ones) belong to the app and plain keys and Ctrl chords to the shell; selection, copy and paste are the system's;
 * links open on Cmd-click; Cmd-F searches the scrollback. Output is batched into one write per animation frame. The WebGL renderer draws it when the machine has one.
 */
export function Screen({ controls, onReady, onInput, onResize, onOverflow, onLink, typing }: ScreenProps) {
  const host = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState<SearchAddon | null>(null);
  const [finding, setFinding] = useState(false);
  const [belled, setBelled] = useState(0);
  const latest = useRef({ onReady, onInput, onResize, onOverflow, onLink });
  latest.current = { onReady, onInput, onResize, onOverflow, onLink };
  const find = useRef<() => void>(() => undefined);
  find.current = () => setFinding(true);
  useMenuAction("find.open", () => find.current());

  useEffect(() => {
    let cancelled = false;
    let disposeAll = () => undefined;
    void (async () => {
      await document.fonts.load('500 13px "Geist Mono"');
      const element = host.current;
      if (cancelled || element === null) {
        return;
      }
      const term = new Terminal({ ...terminalType(), theme: terminalTheme(), scrollback: SCROLLBACK, cursorStyle: "bar", cursorBlink: false, cursorInactiveStyle: "outline", minimumContrastRatio: 3, allowProposedApi: false, macOptionIsMeta: false, convertEol: false });
      const fit = new FitAddon();
      const finder = new SearchAddon();
      term.loadAddon(fit);
      term.loadAddon(finder);
      term.open(element);
      try {
        const { WebglAddon } = await import("@xterm/addon-webgl");
        const gl = new WebglAddon();
        gl.onContextLoss(() => {
          logLine("warn", "terminal: the WebGL context was lost; the screen is drawn by the DOM renderer", "pty_webgl_lost");
          gl.dispose();
        });
        term.loadAddon(gl);
      } catch (error) {
        logLine("warn", `terminal: no WebGL renderer, using the DOM one: ${error instanceof Error ? error.message : String(error)}`, "pty_webgl_unavailable");
      }
      const refit = () => {
        const proposed = fit.proposeDimensions();
        if (proposed !== undefined && Number.isFinite(proposed.cols) && Number.isFinite(proposed.rows) && (proposed.cols !== term.cols || proposed.rows !== term.rows)) {
          const { cols, rows } = clampSize(proposed.cols, proposed.rows);
          term.resize(cols, rows);
        }
      };
      refit();

      const queue = new OutputQueue();
      let pending = 0;
      let frame = 0;
      let startOver = false;
      const flush = () => {
        frame = 0;
        if (startOver) {
          term.reset();
          startOver = false;
        }
        const chunk = queue.take();
        if (chunk.byteLength > 0) {
          term.write(chunk, () => void (pending -= chunk.byteLength));
        }
      };
      controls.current = {
        write: (bytes, replay) => {
          if (replay) {
            queue.take();
            pending = 0;
            startOver = true;
          }
          queue.push(bytes);
          pending += bytes.byteLength;
          if (pending > MAX_PENDING) {
            logLine("warn", `terminal: ${pending} bytes waiting to be drawn; starting over`, "pty_overflow");
            queue.take();
            pending = 0;
            latest.current.onOverflow();
            return;
          }
          if (frame === 0) {
            frame = requestAnimationFrame(flush);
          }
        },
        size: () => ({ cols: term.cols, rows: term.rows }),
        clear: () => {
          term.clear();
          term.write("\x1b[2J\x1b[H");
        },
        focus: () => term.focus(),
      };

      const subscriptions = [
        term.onData((data) => latest.current.onInput(data, false)),
        term.onBinary((data) => latest.current.onInput(data, true)),
        term.onResize(({ cols, rows }) => latest.current.onResize(cols, rows)),
        term.onBell(() => setBelled((count) => count + 1)),
        term.registerLinkProvider({
          provideLinks: (row, done) => {
            const buffer = term.buffer.active;
            let first = row - 1;
            while (first > 0 && buffer.getLine(first)?.isWrapped === true) {
              first -= 1;
            }
            let last = row - 1;
            while (buffer.getLine(last + 1)?.isWrapped === true) {
              last += 1;
            }
            let text = "";
            for (let at = first; at <= last; at += 1) {
              text += buffer.getLine(at)!.translateToString(at === last);
            }
            const spot = (index: number) => ({ x: (index % term.cols) + 1, y: first + Math.floor(index / term.cols) + 1 });
            const links: ILink[] = findLinks(text)
              .map((match) => ({ match, range: { start: spot(match.start), end: spot(match.end - 1) } }))
              .filter(({ range }) => range.start.y <= row && range.end.y >= row)
              .map(({ match, range }) => ({
                range,
                text: text.slice(match.start, match.end),
                decorations: { pointerCursor: true, underline: true },
                activate: (event: MouseEvent) => {
                  if (event.metaKey || event.ctrlKey) {
                    latest.current.onLink(match.link);
                  }
                },
              }));
            done(links.length === 0 ? undefined : links);
          },
        }),
      ];
      term.attachCustomKeyEventHandler((event) => {
        if (event.type !== "keydown") {
          return true;
        }
        const editing = lineEditing(event);
        if (editing !== null) {
          event.preventDefault();
          latest.current.onInput(editing, false);
          return false;
        }
        if (isMac) {
          return !event.metaKey;
        }
        if (event.ctrlKey && event.shiftKey && event.code === "KeyC") {
          const picked = term.getSelection();
          if (picked !== "") {
            copyText(picked).catch((error: unknown) => pushToast({ key: "terminal:copy", tone: "error", title: "Couldn’t copy", body: error instanceof Error ? error.message : String(error) }));
          }
          return false;
        }
        if (event.ctrlKey && event.shiftKey && event.code === "KeyV") {
          readText().then((text) => term.paste(text), (error: unknown) => pushToast({ key: "terminal:paste", tone: "error", title: "Couldn’t paste", body: error instanceof Error ? error.message : String(error) }));
          return false;
        }
        return true;
      });

      let refitting = 0;
      const watching = new ResizeObserver(() => {
        cancelAnimationFrame(refitting);
        refitting = requestAnimationFrame(refit);
      });
      watching.observe(element);
      const scheme = matchMedia("(prefers-color-scheme: dark)");
      const recolour = () => void (term.options.theme = terminalTheme());
      scheme.addEventListener("change", recolour);
      setSearch(finder);
      // A terminal that comes up while he is typing somewhere (the address bar, opened before it connected) leaves the keyboard there.
      if (!(document.activeElement instanceof HTMLInputElement || document.activeElement instanceof HTMLTextAreaElement)) {
        term.focus();
      }
      latest.current.onReady();
      disposeAll = () => {
        cancelAnimationFrame(frame);
        cancelAnimationFrame(refitting);
        watching.disconnect();
        scheme.removeEventListener("change", recolour);
        for (const subscription of subscriptions) {
          subscription.dispose();
        }
        controls.current = null;
        term.dispose();
      };
    })();
    return () => {
      cancelled = true;
      disposeAll();
    };
  }, [controls]);

  return (
    <div className="relative min-h-0 flex-1" style={{ background: "var(--term-bg)" }}>
      <div ref={host} data-selectable aria-label="Terminal" role="application" className="absolute inset-0 px-4 py-3 transition-opacity duration-200" style={{ opacity: typing ? 1 : 0.62, cursor: typing ? undefined : "not-allowed" }} />
      <AnimatePresence>
        {belled === 0 ? null : <motion.span key={belled} initial={{ opacity: 0.7 }} animate={{ opacity: 0 }} transition={{ duration: 0.5 }} className="pointer-events-none absolute inset-0 shadow-[inset_0_0_0_2px_var(--tide)]" />}
      </AnimatePresence>
      <AnimatePresence>
        {finding && search !== null ? (
          <Find
            search={search}
            onLeave={() => {
              setFinding(false);
              controls.current?.focus();
            }}
          />
        ) : null}
      </AnimatePresence>
    </div>
  );
}
