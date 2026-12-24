import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import { hath, isMeshOnline, nas } from "../../../shared/api";
import { AGENTS_QUERY_KEY } from "../../../shared/hooks/useEvents";
import { useConnection } from "../../../shared/hooks/useConnection";
import { useMenuAction, runMenuAction } from "../../../shared/desktop/menu";
import { BOX_HOME } from "../../../shared/lib/content/fileLink";
import type { ActionList } from "../../../shared/interaction/actions";
import { AnchoredMenu } from "../../../shared/overlay/AnchoredMenu";
import { ConfirmDialog } from "../../../shared/overlay/ConfirmDialog";
import { FADE } from "../../../shared/motion";
import { AgentName } from "../../../shared/ui/AgentName";
import { Button } from "../../../shared/ui/Button";
import { pushToast } from "../../../contexts/toasts";
import { setOpenTab } from "../../../contexts/webTab";
import type { NasWebTab } from "../../../types/nas";
import { webOutbox } from "../data/webOutbox";
import { failureWords, useWebActions } from "../data/useWebActions";
import { Loading, Notice } from "../file/Notice";
import { FieldDialog, type FieldAsk } from "../sidebar/dialogs";
import { folderIdOf, isSystemOwned } from "../tree";
import { Attachment, RECONNECT_MS } from "./attachment";
import { clampSize } from "./frames";
import { handBack, noteTyped } from "./handBack";
import { HELPER_WORD, helperOf, helperTask } from "./helper";
import { openPty } from "./link";
import type { ScreenControls } from "./Screen";
import { useLinkOpener } from "./useLinkOpener";
import type { NasWebTree } from "../../../types/nas";

const Screen = lazy(() => import("./Screen").then((module) => ({ default: module.Screen })));

const encoder = new TextEncoder();

/** The shell's directory as a person reads it: the box home is `~`. */
function shortCwd(cwd: string | undefined): string {
  if (cwd === undefined) {
    return "";
  }
  return cwd === BOX_HOME ? "~" : cwd.startsWith(`${BOX_HOME}/`) ? `~${cwd.slice(BOX_HOME.length)}` : cwd;
}

/** Props of {@link TerminalTab}. */
export type TerminalTabProps = {
  tab: NasWebTab;
  tree: NasWebTree;
};

/**
 * The surface of a `terminal` tab: the shell fills the area, with one quiet strip above it for the title, the directory, whether a command runs and who holds the shell.
 * The screen is attached over the box's socket while the tab is on show and detached when it is not (Nas keeps the scrollback and replays it on return), so a background tab holds nothing.
 * It states what it is waiting on in its own words: starting, connecting, reconnecting, offline, the shell ended, the session gone, refused. A helper's shell shows who has it; typing takes it and Hand back returns it.
 */
export function TerminalTab({ tab, tree }: TerminalTabProps) {
  const controls = useRef<ScreenControls | null>(null);
  const [attachment] = useState(() => new Attachment({ tab: tab.id, open: openPty, size: () => controls.current?.size() ?? { cols: 80, rows: 24 }, onOutput: (bytes, replay) => controls.current?.write(bytes, replay) }));
  const phase = useSyncExternalStore(attachment.subscribe, attachment.getState);
  useSyncExternalStore(webOutbox.subscribe.bind(webOutbox), webOutbox.snapshot.bind(webOutbox));
  const starting = webOutbox.creating().some((held) => held.id === tab.id);
  const { state: connection } = useConnection();
  const web = useWebActions();
  const openLink = useLinkOpener();
  const [ready, setReady] = useState(false);
  const started = useRef(false);
  const [size, setSize] = useState<{ cols: number; rows: number } | null>(null);
  const [menu, setMenu] = useState<DOMRect | null>(null);
  const [field, setField] = useState<FieldAsk | null>(null);
  const [ending, setEnding] = useState<"shell" | "task" | null>(null);
  const [pending, setPending] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const mine = !isSystemOwned(tree, tab.workspace_id);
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
    if (tab.state === "gone") {
      attachment.markGone();
    }
  }, [attachment, tab.state]);

  const queryClient = useQueryClient();
  const refreshTasks = async () => {
    await Promise.all([queryClient.invalidateQueries({ queryKey: ["nas", "tasks"] }), queryClient.invalidateQueries({ queryKey: AGENTS_QUERY_KEY })]);
  };
  const failed = (title: string) => (error: unknown) => pushToast({ key: `terminal:${title}`, tone: "error", title, body: failureWords(error) });
  const giveBack = () => {
    if (task !== null) {
      void handBack(task).catch(failed("The helper wasn’t handed its shell back"));
    }
  };
  const close = () => {
    setProblem(null);
    setEnding("shell");
  };
  const endShell = async () => {
    setPending(true);
    try {
      await web.deleteTab(tab);
      setOpenTab(null);
      setEnding(null);
    } catch (error) {
      setProblem(failureWords(error));
    } finally {
      setPending(false);
    }
  };
  const stopTask = async () => {
    setPending(true);
    try {
      await hath.haltSession(owner!, `task/terminal/${task}`);
      await refreshTasks();
      setEnding(null);
    } catch (error) {
      setProblem(failureWords(error));
    } finally {
      setPending(false);
    }
  };
  const startAnother = () => {
    void web
      .createTerminal(tab.workspace_id, folderIdOf(tab))
      .then(async (made) => {
        await web.deleteTab(tab);
        setOpenTab(made.id);
      })
      .catch(failed("Couldn’t start a new terminal"));
  };
  useMenuAction("tab.close", close);

  const actions = useMemo<ActionList>(
    () => [
      ...(mine ? [{ id: "rename", label: "Rename…", run: () => setField({ title: "Rename terminal", label: "Name", initial: tab.title, confirm: "Rename", submit: (value: string) => web.renameTab(tab.id, value) }) }] : []),
      { id: "find", label: "Find in scrollback", shortcut: "mod+f", run: () => void runMenuAction("find.open") },
      { id: "clear", label: "Clear screen", detail: "The shell and its history are untouched", run: () => controls.current?.clear() },
      "separator" as const,
      ...(helper !== null && helper !== "paused" ? [{ id: "pause", label: "Take the shell", detail: "The helper stops at its next step until you hand it back", run: () => nas.pauseTask({ kind: "terminal", id: task! }).then(refreshTasks) }] : []),
      ...(helper !== null ? [{ id: "stop", label: "Stop task…", detail: "Ends the task for good; its agent is told", destructive: true, run: () => (setProblem(null), setEnding("task")) }] : []),
      { id: "end", label: "End shell…", detail: helper === null ? "Closes the tab and everything running in it" : "The helper starts a new shell at its next step", destructive: true, run: close },
    ],
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [mine, helper, task, tab.id, tab.title],
  );

  const band = (() => {
    if (phase.phase === "reconnecting") {
      return { text: `Reconnecting, try ${phase.attempt} of ${RECONNECT_MS.length}`, detail: phase.reason, action: null };
    }
    if (phase.phase === "offline") {
      return { text: "dadi is unreachable", detail: "This terminal reattaches when the computer is back on the network.", action: null };
    }
    if (phase.phase === "ended") {
      return { text: "This shell ended", detail: "Its last output is above.", action: mine ? { label: "Start a new one", run: startAnother } : { label: "Close tab", run: close } };
    }
    return null;
  })();

  return (
    <div className="flex min-h-0 flex-1 flex-col" style={{ background: "var(--term-bg)" }}>
      <header className="group flex h-10 flex-none items-center gap-3 border-b border-rule pr-3 pl-4">
        <div className="flex min-w-0 flex-1 items-baseline gap-3">
          <span data-selectable className="truncate text-[13px] font-semibold text-ink">
            {tab.title === "" ? "Terminal" : tab.title}
          </span>
          <span data-selectable title={tab.terminal?.cwd} className="truncate font-numeric text-[11.5px] text-ink-faint">
            {shortCwd(tab.terminal?.cwd)}
          </span>
        </div>
        <span className="flex flex-none items-center gap-2.5 text-[12.5px] text-ink-muted" role="status">
          {helper !== null && owner !== null ? (
            <>
              <span aria-hidden className={`dot size-2 ${helper === "working" ? "dot-pulse" : ""}`} style={{ background: helper === "working" ? "var(--sage)" : helper === "asking" ? "var(--tide)" : helper === "paused" ? "var(--sage-deep)" : "var(--ink-faint)" }} />
              <AgentName name={owner} className="text-ink-muted" />
              <span className={helper === "paused" ? "font-semibold text-ink" : undefined}>{HELPER_WORD[helper]}</span>
            </>
          ) : phase.phase === "connecting" || starting ? (
            <span>{starting ? "Starting" : "Connecting"}</span>
          ) : tab.terminal?.busy === true ? (
            <span>Running</span>
          ) : null}
          {size === null || !live ? null : <span className="font-numeric text-[11px] text-ink-ghost">{`${size.cols}×${size.rows}`}</span>}
        </span>
        {helper === "paused" ? (
          <Button tone="fill" size="sm" onClick={giveBack}>
            Hand back
          </Button>
        ) : null}
        <Button tone="quiet" size="sm" aria-haspopup="menu" className="opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100" onClick={(event) => setMenu(event.currentTarget.getBoundingClientRect())}>
          Actions
        </Button>
      </header>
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
                if (attachment.input(bytes) && task !== null && !binary) {
                  noteTyped(task, data);
                }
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
        <AnimatePresence>{helper === "paused" ? <motion.span key="held" {...FADE} className="pointer-events-none absolute inset-0 shadow-[inset_0_0_0_2px_var(--sage-deep)]" /> : null}</AnimatePresence>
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
            <Notice title="This terminal’s session is gone" detail="Its shell no longer exists on the box: it was ended elsewhere or the box restarted. Nothing it ran can be shown again.">
              {mine ? (
                <Button tone="sage" size="md" pill onClick={startAnother}>
                  Start a new one
                </Button>
              ) : null}
              <Button tone="quiet" size="md" onClick={close}>
                Close this tab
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
      <FieldDialog ask={field} onClose={() => setField(null)} />
      <ConfirmDialog
        open={ending === "shell"}
        title="End this shell?"
        detail={helper === null ? "Closing the tab ends its shell and everything running in it." : "Closing the tab ends the helper’s shell. The helper starts a new one at its next step."}
        confirmLabel="End shell"
        icon="close"
        pending={pending}
        error={problem}
        onCancel={() => setEnding(null)}
        onConfirm={() => void endShell()}
      />
      <ConfirmDialog open={ending === "task"} title="Stop this task?" detail="Ends the task for good; its agent is told." confirmLabel="Stop task" icon="power" pending={pending} error={problem} onCancel={() => setEnding(null)} onConfirm={() => void stopTask()} />
    </div>
  );
}
