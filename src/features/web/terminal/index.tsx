import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { motion } from "motion/react";
import { isMeshOnline } from "../../../shared/api";
import { useConnection } from "../../../shared/hooks/useConnection";
import { useMenuAction, runMenuAction } from "../../../shared/desktop/menu";
import type { ActionList } from "../../../shared/interaction/actions";
import { shortcutLabel } from "../../../shared/interaction/shortcuts";
import { AnchoredMenu } from "../../../shared/overlay/AnchoredMenu";
import { FADE } from "../../../shared/motion";
import { AgentName } from "../../../shared/ui/AgentName";
import { Button, IconButton } from "../../../shared/ui/Button";
import { NOTE_MS, note } from "../../../contexts/note";
import { pushToast } from "../../../contexts/toasts";
import { setOpenTab } from "../../../contexts/webTab";
import type { NasWebTab } from "../../../types/nas";
import { webOutbox } from "../data/webOutbox";
import { failureWords, useWebActions } from "../data/useWebActions";
import { copyTabLink, DELETE_TAB_CHORD, UNLOAD_TAB_CHORD, unloadAsks } from "../actions";
import { StageDisplay, StageRight, useStageHost } from "../command/stage";
import { webErrorType } from "../../../shared/api/nas/web";
import { places } from "../file/places";
import { leaveTab } from "../paging";
import { Loading, Notice } from "../file/Notice";
import { useInterrupt } from "../viewer/interrupt";
import { tilde } from "../../../shared/lib/content/fileLink";
import { tabName, folderIdOf, isSystemOwned } from "../tree";
import { Attachment, RECONNECT_MS } from "./attachment";
import { clampSize } from "./frames";
import { HELPER_WORD, helperOf, helperTask } from "./helper";
import { openPty } from "./link";
import type { ScreenControls } from "./Screen";
import { useLinkOpener } from "./useLinkOpener";
import type { NasWebTree } from "../../../types/nas";

const Screen = lazy(() => import("./Screen").then((module) => ({ default: module.Screen })));

const encoder = new TextEncoder();


/** Props of {@link TerminalTab}. */
export type TerminalTabProps = {
  tab: NasWebTab;
  tree: NasWebTree;
};

/**
 * The surface of a `terminal` tab: the shell fills the area, with one quiet strip above it for the title, the directory, whether a command runs and who holds the shell.
 * The screen is attached over the box's socket while the tab is on show and detached when it is not (Nas keeps the scrollback and replays it on return), so a background tab holds nothing.
 * It states what it is waiting on in its own words: starting, connecting, reconnecting, offline, the shell ended, the session gone, refused. A helper's shell shows who is working in it, and the same Interrupt sign as a browser tab stops it; typing always reaches the shell.
 */
export function TerminalTab({ tab, tree }: TerminalTabProps) {
  const controls = useRef<ScreenControls | null>(null);
  const [attachment] = useState(() => new Attachment({ tab: tab.id, open: openPty, size: () => controls.current?.size() ?? { cols: 80, rows: 24 }, onOutput: (bytes, replay) => controls.current?.write(bytes, replay) }));
  const phase = useSyncExternalStore(attachment.subscribe, attachment.getState);
  useSyncExternalStore(webOutbox.subscribe.bind(webOutbox), webOutbox.snapshot.bind(webOutbox));
  const mine = !isSystemOwned(tree, tab.workspace_id);
  /** An unloaded terminal that is opened is loaded: the box starts its shell again where it was left. */
  const [loading, setLoading] = useState(tab.state === "gone" && mine);
  const starting = loading || webOutbox.shown().some((op) => (op.kind === "create" || op.kind === "become") && op.id === tab.id);
  const { state: connection } = useConnection();
  const web = useWebActions();
  const openLink = useLinkOpener();
  const [ready, setReady] = useState(false);
  const started = useRef(false);
  const [size, setSize] = useState<{ cols: number; rows: number } | null>(null);
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const interrupt = useInterrupt(tab);
  const helper = helperOf(tab);
  const task = helperTask(tab);
  const owner = tab.created_by.startsWith("agent:") ? tab.created_by.slice("agent:".length) : null;
  const live = phase.phase === "live";

  useEffect(() => {
    if (ready && !starting && !started.current) {
      started.current = true;
      attachment.start();
    }
  }, [ready, starting, attachment]);
  useEffect(() => () => attachment.dispose(), [attachment]);
  useEffect(() => attachment.setOnline(isMeshOnline(connection)), [attachment, connection]);
  useEffect(() => {
    if (tab.state === "gone" && !loading) {
      attachment.markGone();
    }
  }, [attachment, tab.state, loading]);

  const failed = (title: string) => (error: unknown) => pushToast({ key: `terminal:${title}`, tone: "error", title, body: failureWords(error) });
  /** Ends the shell and closes the tab. The menu row asks first in itself while the shell runs something; a gone shell just closes. */
  const close = () =>
    void web
      .deleteTab(tab)
      .then(() => leaveTab(tab, tree))
      .catch(failed("Couldn’t end the shell"));
  const startAnother = () => {
    void web
      .createTerminal(tab.workspace_id, { folder: folderIdOf(tab) })
      .then(async (made) => {
        await web.deleteTab(tab);
        setOpenTab(made.id);
      })
      .catch(failed("Couldn’t start a new terminal"));
  };
  const asked = useRef(0);
  /** Loads the tab: the box starts a shell in the folder it was left in, with its history, and the screen attaches to it. */
  const load = () => {
    setLoading(true);
    void web
      .loadTerminal(tab.id)
      .then(() => (started.current ? attachment.restart() : undefined))
      .catch(failed("Couldn’t load the terminal"))
      .finally(() => setLoading(false));
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => (loading ? load() : undefined), []);
  /**
   * Unloads the tab: its shell ends with everything running in it, and the tab stays where it was left, its history kept. One that is running something is unloaded only by a second press while the
   * note that asks for it stands. A helper's shell is never unloaded from here: Unload Tab only hides it (see `useTabKeys`).
   */
  const unload = () => {
    if (unloadAsks(tab) !== undefined) {
      const now = Date.now();
      if (now - asked.current >= NOTE_MS) {
        asked.current = now;
        note(`${shortcutLabel(UNLOAD_TAB_CHORD)} again to unload, ending ${tab.terminal?.command ?? "what is running"}`);
        return;
      }
    }
    asked.current = 0;
    void web.unloadTerminal(tab.id).catch(failed("Couldn’t unload the terminal"));
    places.hide(tab.id);
    leaveTab(tab, tree, true);
  };
  /** Sends the shell to `cwd`, from the bar. The box types the `cd` only while the shell is idle at its prompt; one that turns out to be running something is left alone and a terminal opens beside it. */
  const changeDir = async (cwd: string) => {
    try {
      await web.changeDir(tab, cwd);
    } catch (error) {
      if (webErrorType(error) === "terminal_busy") {
        setOpenTab((await web.createTerminal(tab.workspace_id, { after: tab.id }, cwd)).id);
      } else {
        throw error;
      }
    }
  };
  useStageHost({ go: (to) => (to.kind === "shell" ? changeDir(to.cwd) : undefined) });
  useMenuAction("tab.close", unload, mine);
  useEffect(() => places.show(tab.id), [tab.id]);
  useMenuAction("tab.copyTabLink", () => void copyTabLink(tab.id));
  useMenuAction("terminal.clear", () => controls.current?.clear());

  const actions = useMemo<ActionList>(
    () => [
      { id: "find", label: "Find in scrollback", icon: "search" as const, quick: true, shortcut: "mod+f", run: () => void runMenuAction("find.open") },
      { id: "clear", label: "Clear screen", icon: "eraser", detail: "The shell and its history are untouched", shortcut: "mod+alt+k", run: () => controls.current?.clear() },
      { id: "copy-link", label: "Copy tab link", icon: "link" as const, quick: true, shortcut: "mod+shift+l", run: () => void copyTabLink(tab.id) },
      "separator" as const,
      { id: "end", label: mine ? "Delete tab" : "End shell", icon: mine ? "trash" : "power", detail: helper === null ? undefined : "The helper starts a new shell at its next step", destructive: true, confirm: phase.phase === "live" ? (mine ? "Press again to delete" : "Press again to end it") : undefined, ...(mine ? { shortcut: DELETE_TAB_CHORD } : {}), run: close },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [helper, task, tab.id, phase.phase],
  );

  const band = (() => {
    if (phase.phase === "reconnecting") {
      return { text: `Reconnecting, try ${phase.attempt} of ${RECONNECT_MS.length}`, detail: phase.reason, action: null };
    }
    if (phase.phase === "offline") {
      return { text: "dadi is unreachable", detail: "This terminal reattaches when the computer is back on the network.", action: null };
    }
    if (phase.phase === "ended") {
      return { text: "This shell ended", detail: "Its last output is above.", action: mine ? { label: "Start a new one", run: startAnother } : { label: "Delete tab", run: close } };
    }
    return null;
  })();

  return (
    <div className="flex min-h-0 flex-1 flex-col" style={{ background: "var(--term-bg)" }}>
      <StageDisplay>
        <span data-selectable title={tab.terminal?.cwd} className="cmd-disp__strong cmd-disp__mono">
          {tab.terminal?.cwd === undefined ? tabName(tab) : tilde(tab.terminal.cwd)}
        </span>
        {tab.terminal?.busy === true && tab.terminal.command !== undefined && tab.terminal.command !== "" ? <span className="cmd-disp__cmd">{tab.terminal.command}</span> : null}
      </StageDisplay>
      <StageRight>
        {helper !== null && owner !== null ? (
          <span className="cmd-fact" role="status">
            <span aria-hidden className={`cmd-fact__dot ${helper === "working" ? "dot-pulse" : ""}`} style={{ background: helper === "working" ? "var(--sage)" : helper === "asking" ? "var(--tide)" : "var(--ink-faint)" }} />
            <AgentName name={owner} className="text-ink-muted" />
            <span>{HELPER_WORD[helper]}</span>
          </span>
        ) : phase.phase === "connecting" || starting ? (
          <span className="cmd-fact" role="status">
            <span className="late-in">{starting ? "Starting" : "Connecting"}</span>
          </span>
        ) : tab.terminal?.busy === true ? (
          <span className="cmd-fact" role="status" title={size === null ? undefined : `${size.cols}×${size.rows}`}>
            <span aria-hidden className="cmd-fact__dot dot-pulse" />
            Running
          </span>
        ) : null}
        {interrupt.state === "interactive" ? null : (
          <button
            type="button"
            aria-label={interrupt.state === "stopping" ? "Stopping the helper" : "Interrupt the helper"}
            title={interrupt.state === "stopping" ? "Stopping after this action" : "Interrupt the helper"}
            disabled={interrupt.state === "stopping"}
            onClick={interrupt.interrupt}
            className="web-interrupt ui-trans mr-1 flex h-8 flex-none items-center gap-2 rounded-full pr-3.5 pl-3 text-[12.5px] font-medium outline-none"
            data-shown=""
            data-stopping={interrupt.state === "stopping" ? "" : undefined}
          >
            <span className={`size-2.5 rounded-[3px] bg-current ${interrupt.state === "stopping" ? "dot-pulse" : ""}`} aria-hidden />
            {interrupt.state === "stopping" ? "Stopping" : "Interrupt"}
          </button>
        )}
        <IconButton icon="dots" label="Terminal menu" iconSize={20} className="more-btn" title={size === null || !live ? undefined : `Terminal menu · ${size.cols}×${size.rows}`} onClick={(event) => setMenu(event.currentTarget.getBoundingClientRect())} />
      </StageRight>
      <div className="relative flex min-h-0 flex-1 flex-col">
        {starting ? (
          <Loading label="Starting the shell" />
        ) : (
          <Suspense fallback={<Loading label="Opening the terminal" />}>
            <Screen
              controls={controls}
              onReady={() => setReady(true)}
              onInput={(data, binary) => {
                const bytes = binary ? Uint8Array.from(data, (char) => char.charCodeAt(0)) : encoder.encode(data);
                attachment.input(bytes);
              }}
              onResize={(cols, rows) => {
                const next = clampSize(cols, rows);
                setSize(next);
                attachment.resize(next.cols, next.rows);
              }}
              onOverflow={() => attachment.resync("the screen could not keep up with the output")}
              onLink={openLink}
              typing={live}
            />
          </Suspense>
        )}
        {band === null ? null : (
          <motion.div key={phase.phase} {...FADE} role="status" className="absolute inset-x-0 bottom-0 flex items-center gap-3 border-t border-rule bg-[var(--bone-95)] px-4 py-2 text-[13px] backdrop-blur-md">
            <span className="font-semibold text-ink">{band.text}</span>
            <span data-selectable className="min-w-0 flex-1 truncate text-ink-muted">
              {band.detail}
            </span>
            {band.action === null ? null : (
              <Button tone="sage" size="sm" onClick={band.action.run}>
                {band.action.label}
              </Button>
            )}
          </motion.div>
        )}
        {phase.phase === "gone" ? (
          <div className="absolute inset-0 flex flex-col" style={{ background: "var(--term-bg)" }}>
            <Notice title="This terminal is unloaded" detail="Its shell ended. Loading it starts one in the folder it was left in, with its history.">
              {mine ? (
                <Button tone="sage" size="md" pill onClick={load}>
                  Load
                </Button>
              ) : null}
              <Button tone="quiet" size="md" onClick={close}>
                Delete tab
              </Button>
            </Notice>
          </div>
        ) : phase.phase === "unsupported" ? (
          <div className="absolute inset-0 flex flex-col" style={{ background: "var(--term-bg)" }}>
            <Notice title="This box can’t attach live terminals yet" detail="Its software is older than this version of dadi. The tab keeps its place and attaches once the box is updated.">
              <Button tone="sage" size="md" pill onClick={() => attachment.retry()}>
                Try again
              </Button>
            </Notice>
          </div>
        ) : phase.phase === "failed" ? (
          <div className="absolute inset-0 flex flex-col" style={{ background: "var(--term-bg)" }}>
            <Notice tone="error" title="The terminal didn’t attach" detail={phase.message} subject={phase.code}>
              <Button tone="sage" size="md" pill onClick={() => attachment.retry()}>
                Retry
              </Button>
            </Notice>
          </div>
        ) : null}
      </div>
      <AnchoredMenu actions={actions} anchor={menu} onClose={() => setMenu(null)} width={250} />
    </div>
  );
}
