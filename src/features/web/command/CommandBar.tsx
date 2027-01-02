import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent, type RefObject } from "react";
import { useQuery } from "@tanstack/react-query";
import { openAgent } from "../../../contexts/chat";
import { pushToast } from "../../../contexts/toasts";
import { setOpenTab } from "../../../contexts/webTab";
import { isMeshOnline, nas } from "../../../shared/api";
import { ApiError } from "../../../shared/api/errors";
import { webErrorType } from "../../../shared/api/nas/web";
import { useFoundFiles } from "../../../shared/components/Files";
import { focusApp } from "../../../shared/desktop/browser";
import { useMenuAction } from "../../../shared/desktop/menu";
import { tilde } from "../../../shared/lib/content/fileLink";
import { startSwitch } from "../../../shared/diagnostics/flash";
import { useConnection } from "../../../shared/hooks/useConnection";
import { agentsQueryOptions } from "../../../shared/hooks/useEvents";
import { Icon, type IconName } from "../../../shared/ui/Icon";
import type { NasWebTab, NasWebTree } from "../../../types/nas";
import { classifyAddress, useSearchEngine } from "../address";
import { folderMirror, useFolders } from "../data/useFolders";
import { failureWords, useWebActions } from "../data/useWebActions";
import { placeFileTab } from "../file/open";
import type { FileTarget } from "../file/target";
import { onPageDown } from "../local/store";
import { SELECTED_KEY, selectedWorkspace } from "../sidebar/state";
import { fetchSuggestions } from "./suggest";
import { leaveBlank } from "../paging";
import { isSystemOwned, visualTabs, workspacesOf } from "../tree";
import { ANY_PLACEHOLDER, BAR_KINDS, addressOf, barKind, blankHere, endWords, hereOf, kindsBegun, planFor, takeVerb, type BarKind, type BarMode } from "./grammar";
import { ROOM, askFor, barRows, mergeRows, noneWords, type BarAction, type BarRow } from "./rows";
import { ProgressLine, useProgress } from "./progress";
import { Sheet, type SheetModel } from "./Sheet";
import type { CommandEvent, StageHost, StageMark } from "./stage";

/** What the stage can ask of the bar. */
export type BarHandle = { focus: () => void };

/** Props of {@link CommandBar}. */
export type CommandBarProps = {
  /** The tab the bar is the address of, or null on the blank page. */
  tab: NasWebTab | null;
  /** The tab's id; on the blank page, the id the tab made from it will carry. */
  id: string;
  /** The workspace the tab is in, or the one a tab made from the blank page goes to, after `after` when that names a tab. */
  workspace: string;
  after?: string;
  tree: NasWebTree;
  /** Centred on the blank page, or docked in the header as the tab's address. */
  place: "hero" | "dock";
  /** Where the bar is, in the stage. */
  frame: { left: number; top: number; width: number; height: number };
  /** This placing is not travel (the first one, a resize, another tab): it happens at once. */
  still: boolean;
  /** Why the tab cannot be changed from here, or null. */
  blocked: string | null;
  /** What the key shows while the bar rests in the header, in place of the kind's glyph: a page's lock or warning. */
  mark: StageMark | null;
  /** The tab is loading what it shows: the bar's line runs. */
  loading: boolean;
  /** How far that load has come, 0 to 1, or null when nothing counts it. */
  loaded: number | null;
  host: RefObject<StageHost>;
  /** Takes the element the surface draws the resting address into. */
  display: (element: HTMLElement | null) => void;
  /** Hears whether the bar has risen to make room for its list. */
  onLift: (lifted: boolean) => void;
};

/** How long dadi may take before the list says it is far, in ms. */
const FAR_MS = 1_200;
/** How long after the last key the search engine is asked what it suggests, in ms. */
const SUGGEST_MS = 150;
/** How long the bar waits, once the window has lost the keyboard to the sheet's own view, for that view to say what was pressed, in ms. */
const OVER_PRESS_MS = 220;

/** Makes the file or folder unless something already has the path (nothing there may be written over), and says what is there now. */
async function createAt(path: string, folder: boolean): Promise<FileTarget> {
  try {
    const held = await nas.statFile(path);
    return { path, folder: held.kind === "folder" };
  } catch (error) {
    if (!(error instanceof ApiError) || error.status !== 404) {
      throw error;
    }
  }
  if (folder) {
    await nas.makeFolder(path);
  } else {
    await nas.writeFile(path, "");
  }
  return { path, folder };
}

/** The key's four kinds in the order they unfold: anything, then each kind. */
const KEY_KINDS: ReadonlyArray<{ mode: BarMode; icon: IconName; name: string; verb: string; takes: string }> = [
  { mode: null, icon: "search", name: "Anything", verb: "", takes: "search, an address, a file or a folder" },
  ...BAR_KINDS.map((info) => ({ mode: info.kind, icon: info.icon, name: info.name, verb: `:${info.verb}`, takes: info.says })),
];

/** The key's glyph, which turns over like a split-flap when the kind changes. */
function Roll({ icon }: { icon: IconName }) {
  const [shown, setShown] = useState({ now: icon, before: null as IconName | null });
  // Until the bar has been seen there is nothing to turn over from: a tab's mark, told as the tab mounts, is simply what the key shows.
  const seen = useRef(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => (seen.current = true));
    return () => cancelAnimationFrame(frame);
  }, []);
  if (shown.now !== icon) {
    setShown({ now: icon, before: seen.current ? shown.now : null });
  }
  return (
    <span className="cmd-roll" aria-hidden>
      {shown.before === null ? null : (
        <span key={`out-${shown.before}`} data-flap="out" onAnimationEnd={() => setShown((held) => ({ ...held, before: null }))}>
          <Icon name={shown.before} size={18} />
        </span>
      )}
      <span key={shown.now} data-flap={shown.before === null ? undefined : "in"}>
        <Icon name={shown.now} size={18} />
      </span>
    </span>
  );
}

/**
 * The one bar: the blank page's field and every tab's address. Its key, at the left, is the kind selector: a press unfolds it inside the bar into the four kinds (no menu, and the list under the bar stays as it is), Option+Down and Option+Up turn it folded, and typing `:web`, `:file` or `:shell` sets it; what is typed filters at once from what this device
 * holds (open tabs, agents, its copy of the box's folders, files seen before), and the box's own answer settles in under the cursor when it lands, never moving the row Enter is on. The first row is
 * what Enter does and the foot says it in words. On a tab, pressing the bar shows its address selected: typing replaces it and keeps the tab's kind. Enter follows one rule ({@link planFor}): the bar
 * acts on the tab it is in. The blank page makes a tab, the same kind changes in place and another kind turns the tab into it where it stands; a shell that is running something is ended only by a
 * second Enter, which the foot asks for. Cmd+Enter opens another tab beside. Under the idle blank page's bar the grammar is said once, on a line that comes out from under the bar. Tab completes, arrows (or Ctrl+N/P, Ctrl+J/K) move, Backspace at the start
 * drops the kind, Ctrl+U clears, Escape puts everything back.
 */
export const CommandBar = forwardRef<BarHandle, CommandBarProps>(function CommandBar({ tab, id, workspace, after, tree, place, frame, still, blocked, mark, loading, loaded, host, display, onLift }, handle) {
  const web = useWebActions();
  const engine = useSearchEngine();
  const { state: connection } = useConnection();
  const agents = useQuery({ ...agentsQueryOptions, enabled: isMeshOnline(connection) });
  const mirror = useFolders();
  const mine = tab === null || !isSystemOwned(tree, tab.workspace_id);
  const here = useMemo(() => (tab === null ? blankHere(id) : hereOf(tab, mine)), [tab, id, mine]);
  const own: BarMode = here.kind === "web" || here.kind === "file" || here.kind === "shell" ? here.kind : null;
  const hero = place === "hero";

  const input = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState(false);
  const [text, setText] = useState("");
  const [mode, setMode] = useState<BarMode>(own);
  /** The key is unfolded into the four kinds, by a press on it. Typing a command (`:`, `:sh`) unfolds it too, for as long as the command is being typed. */
  const [unfolded, setUnfolded] = useState(false);
  /** The kind the pointer is over in the unfolded key. */
  const [hot, setHot] = useState<BarMode | undefined>(undefined);
  const [active, setActive] = useState(0);
  const [peek, setPeek] = useState(false);
  /** How many places this device lists for the text: more each time the list's end is reached, and the first lot again for another text. */
  const [room, setRoom] = useState(ROOM);
  /** The field has been changed since it was pressed; until then a tab's bar shows its address and no list. */
  const [touched, setTouched] = useState(false);
  /** The path being made, from the key press until the box has answered; a second press makes nothing more. */
  const [creating, setCreating] = useState<string | null>(null);
  const creatingNow = useRef(false);
  /** The row Enter was pressed on once, where acting on it ends what the shell is running: the foot asks for Enter again. */
  const [armed, setArmed] = useState<string | null>(null);
  /** What a first Enter armed: the row and the command it would end, so a second Enter never ends a command that started since. */
  const armKey = (row: string) => `${row}\u0000${tab?.terminal?.command ?? ""}`;
  /** The kind the tab is being turned into, from Enter until the tab is that kind: the key at rest already shows it, and never the old kind again. */
  const [turning, setTurning] = useState<BarMode>(null);
  const turn = async (kind: BarMode, done: Promise<unknown>) => {
    setTurning(kind);
    try {
      await done;
    } catch (error) {
      setTurning(null);
      throw error;
    }
  };
  // The tab became something: the bar is that kind's, at rest.
  const wasOwn = useRef(own);
  if (wasOwn.current !== own) {
    wasOwn.current = own;
    setTurning(null);
    setMode(own);
    setText("");
    setTouched(false);
    setUnfolded(false);
    setArmed(null);
  }

  const listed: BarMode = text.trimStart().startsWith(":") ? null : mode;
  const request = useMemo(() => {
    const ask = focus && (hero || touched) ? askFor(listed, text) : null;
    return ask === null || host.current?.near === undefined || listed !== "file" ? ask : { ...ask, near: host.current.near };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, hero, touched, listed, text]);
  const files = useFoundFiles(request);
  useEffect(() => {
    if (files.settled && request !== null) {
      folderMirror.noteFiles(files.entries);
    }
  }, [files.settled, files.entries, request]);

  // What the search engine suggests, for a web bar whose text reads as a search: a short pause after the last key, and a newer key withdraws the older ask.
  const [suggestions, setSuggestions] = useState<string[]>([]);
  useEffect(() => {
    const typed = text.trim();
    if (!focus || listed !== "web" || engine !== "google" || typed.length < 2 || classifyAddress(typed, engine)?.kind !== "search") {
      setSuggestions([]);
      return undefined;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => void fetchSuggestions(typed, controller.signal).then((found) => !controller.signal.aborted && setSuggestions(found), () => undefined), SUGGEST_MS);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [text, focus, listed, engine]);

  // The tabs at hand: this workspace's, and what he has pinned in his others. Typed words reach the rest of his other workspaces' tabs too.
  const others = useMemo(() => workspacesOf(tree).filter((other) => other.id !== workspace).flatMap((other) => visualTabs(tree, other.id)), [tree, workspace]);
  const siblings = useMemo(() => [...visualTabs(tree, workspace), ...others.filter((one) => one.pinned)], [tree, workspace, others]);
  const away = useMemo(() => others.filter((one) => !one.pinned), [others]);
  const spaces = useMemo(() => new Map(tree.workspaces.map((space) => [space.id, space.name])), [tree]);
  const boxSettled = request === null || (files.settled && files.status === "ready" && !files.indexing);
  const next = useMemo(() => {
    if (!focus || (!hero && !touched)) {
      return [];
    }
    const recent = host.current?.recent ?? [];
    const folders = new Set(mirror.folders);
    return barRows(listed, text, {
      here,
      running: tab?.terminal?.command,
      tabs: siblings,
      away,
      workspace,
      spaces,
      agents: agents.data ?? [],
      engine,
      folders: mirror.folders,
      files: [...recent.filter((path) => !folders.has(path)), ...mirror.files.filter((path) => !recent.includes(path))],
      box: files.settled ? files.entries : [],
      boxSettled,
      suggestions,
      peek,
      room,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, hero, touched, listed, text, here, tab?.terminal?.command, siblings, away, workspace, spaces, agents.data, engine, mirror, files.settled, files.entries, boxSettled, suggestions, peek, room]);

  // The same text answered again (the box landed, the mirror moved): rows down to the cursor stay where they are.
  // What is at hand, shown for ArrowDown on the empty bar, is another list than the empty bar's none: putting it away keeps no row of it.
  const listKey = `${listed ?? ""}|${peek ? "at hand" : ""}|${text}`;
  const held = useRef<{ key: string; rows: BarRow[]; fresh: Set<string> }>({ key: "", rows: [], fresh: new Set() });
  const activeNow = useRef(active);
  activeNow.current = active;
  const list = useMemo(() => {
    const before = held.current;
    const merged = before.key === listKey && before.rows.length > 0 ? mergeRows(before.rows, activeNow.current, next) : { rows: next, fresh: new Set<string>() };
    held.current = { key: listKey, rows: merged.rows, fresh: merged.fresh };
    return held.current;
  }, [next, listKey]);
  const rows = list.rows;
  const at = Math.min(active, Math.max(0, rows.length - 1));
  const roomFor = useRef(listKey);
  if (roomFor.current !== listKey) {
    roomFor.current = listKey;
    setRoom(ROOM);
  }
  /** The list's end is near: the box is asked for its next page, and this device lists more of what it holds when it held some back. */
  const more = () => {
    files.loadMore();
    setRoom((held) => (rows.length >= held ? held + ROOM : held));
  };

  // dadi is asked for what this device may not hold; the list says so only while that matters.
  const [far, setFar] = useState(false);
  const indexing = request !== null && files.status === "ready" && files.settled && files.indexing;
  const asking = request !== null && files.status !== "offline" && files.status !== "failed" && !files.settled;
  useEffect(() => {
    setFar(false);
    if (!asking) {
      return undefined;
    }
    const timer = setTimeout(() => setFar(true), FAR_MS);
    return () => clearTimeout(timer);
  }, [asking, listKey]);
  const unreachable = request !== null && (files.status === "offline" || files.status === "failed");
  const typed = text.trim() !== "";
  const none = rows.length === 0 && typed && (hero || touched) && !(listed === null && /^[:@?]$/.test(text.trim())) ? noneWords(listed, text, asking || indexing ? "asking" : unreachable ? "unreachable" : request === null ? "unused" : "answered") : null;
  const row = rows[at];
  /** The command being typed at the start of the field, before its space: `:`, `:sh`. */
  const command = focus ? (/^:(\S*)$/.exec(text.trimStart())?.[1] ?? null) : null;
  const spread = unfolded || command !== null;
  /** The kinds a command typed so far leaves out, which fade in the key. */
  const dim: BarMode[] = command === null || command === "" ? [] : KEY_KINDS.map((one) => one.mode).filter((one) => one === null || !kindsBegun(command).includes(one));
  const hovered = spread && hot !== undefined ? KEY_KINDS.find((one) => one.mode === hot) : undefined;
  const says = hovered === undefined ? null : { name: hovered.verb === "" ? hovered.name : `${hovered.name} (${hovered.verb})`, takes: hovered.takes };
  const model: SheetModel = {
    rows,
    active: at,
    fresh: [...list.fresh],
    none,
    ...(says === null ? {} : { says }),
    enter: creating !== null ? `Creating ${creating}…` : row !== undefined && armed === armKey(row.key) ? endWords(tab?.terminal?.command) : (row?.enter ?? null),
    hints: { complete: row?.complete !== undefined, beside: row !== undefined && row.action.kind !== "mode" && row.action.kind !== "agent" && row.action.kind !== "tab" },
    status:
      request !== null && files.status === "failed" ? "Your files didn’t load. This Mac’s own list"
      : unreachable ? "dadi is unreachable. This Mac’s own list"
      : indexing ? "dadi is still reading your files. This Mac’s own list so far"
      : asking && far ? "dadi is far. This Mac’s own list so far" : asking ? "Asking dadi" : null,
    pending: asking,
  };
  // The bar's one line: dadi reading the files (which it counts), dadi being asked, or the tab's page loading.
  // A page the engine counts as all there has no more of the line to fill, though what it still fetches keeps it loading.
  const arriving = loading && (loaded ?? 0) < 1;
  const progress = useProgress(asking || indexing || arriving, indexing && !asking ? files.read : arriving && !asking ? loaded : null);
  const open = focus && (rows.length > 0 || none !== null);
  // The bar rises to make room for its list when the keyboard asks for one (something typed, ArrowDown on the empty bar), and stays up until it is cleared with Escape or left empty.
  // The kind selector is in the bar itself, here as on any tab: unfolding it and picking from it change nothing under the bar, so neither moves the bar or its list.
  const [risen, setRisen] = useState(false);
  const rising = hero && (typed || peek);
  if (rising ? !risen : risen && !focus && mode === null) {
    setRisen(rising);
  }
  const lifted = rising || risen;
  useEffect(() => onLift(lifted), [lifted, onLift]);
  const idle = hero && !typed && !open;
  // The grammar's line comes out from under the bar once the bar is up, on the blank page's first frame too: it is never simply there.
  const [up, setUp] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setUp(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  useEffect(() => {
    const editing = focus && !hero;
    host.current?.onEditing?.(editing);
    return () => host.current?.onEditing?.(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, hero]);

  const pressed = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** The keyboard has left the field: a tab's bar shows its address again. */
  const leave = () => {
    clearTimeout(pressed.current);
    setFocus(false);
    setUnfolded(false);
    setPeek(false);
    setArmed(null);
    if (!hero) {
      setText("");
      setMode(own);
      setTouched(false);
    }
  };
  /** Puts the bar back as it was: a tab's shows its address again, the blank page's is emptied only by `clear`. */
  const rest = (clear: boolean) => {
    setUnfolded(false);
    setPeek(false);
    setTouched(false);
    setActive(0);
    if (!hero || clear) {
      setText("");
      setMode(own);
    }
    input.current?.blur();
    // A press on the sheet's own view had already taken the keyboard from the field, so no blur comes now: the bar is left here.
    leave();
  };
  /** Brings the keyboard to the field. */
  const take = () => {
    void focusApp()
      .catch(() => undefined)
      .then(() =>
        requestAnimationFrame(() => {
          input.current?.focus();
          input.current?.select();
        }),
      );
  };
  useImperativeHandle(handle, () => ({ focus: () => take() }));
  // A press on the resting address opens the bar. What rests there is drawn by the tab's surface through a portal, and React hands a portal's events to the surface, not to this field: the press is heard on the element itself.
  const shown = useRef<HTMLDivElement | null>(null);
  const pressShown = useRef<(event: MouseEvent) => void>(() => undefined);
  pressShown.current = (event) => (event.target instanceof Element && event.target.closest("button,input,a") === null && blocked === null ? take() : undefined);
  const setShown = useCallback(
    (element: HTMLDivElement | null) => {
      shown.current = element;
      display(element);
    },
    [display],
  );
  useEffect(() => {
    const element = shown.current;
    const press = (event: MouseEvent) => pressShown.current(event);
    element?.addEventListener("click", press);
    return () => element?.removeEventListener("click", press);
  }, []);
  // The blank page comes up with the keyboard in its bar, and Blank Tab asked for again puts it back there.
  useEffect(() => {
    if (hero) {
      take();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hero]);
  useMenuAction("tab.openLocation", () => take(), blocked === null);
  useMenuAction("tab.focusAddress", () => take(), blocked === null);
  useMenuAction("tab.new", () => take(), hero);
  // A press on the native page never reaches this document: it puts the bar back all the same.
  useEffect(() => (focus && !hero ? onPageDown(() => rest(false)) : undefined));

  const beside = async (made: Promise<NasWebTab>) => setOpenTab((await made).id);
  /** Where a tab made from here goes: from the blank page, where that says, under its id; beside a tab, right after it, or into his own workspace when the tab on show is an agent's. */
  const madeIn = (): { workspace: string; after: string | undefined; id?: string } =>
    tab === null ? { workspace, after, id } : mine ? { workspace: tab.workspace_id, after: tab.id } : { workspace: selectedWorkspace(tree, localStorage.getItem(SELECTED_KEY)) ?? tab.workspace_id, after: undefined };
  /** What Enter does with a destination of `kind` here; Cmd+Enter (`keep`) leaves the tab alone and opens another. */
  const howTo = (kind: BarKind, keep: boolean) => (keep && tab !== null ? "beside" : planFor(kind, here));
  const openFile = async (target: FileTarget, keep: boolean, end: boolean) => {
    const to = madeIn();
    const how = howTo("file", keep);
    const { tab: shown } = placeFileTab(tree, to.workspace, target, tab?.id ?? null);
    if (shown !== null && shown.id !== here.id && (how === "open" || how === "beside")) {
      setOpenTab(shown.id);
    } else if (tab !== null && (how === "turn" || how === "turn-busy")) {
      await turn("file", web.become(tab, { kind: "file", target }, end));
    } else if (how === "inplace" && host.current?.go !== undefined) {
      await host.current.go({ kind: "file", target });
    } else {
      await beside(web.createFileTab(to.workspace, target, { after: to.after, id: to.id }));
    }
  };
  /** Does what a row says. `end`: he has said, with a second Enter, that what the shell on show is running may end. */
  const run = async (action: BarAction, keep: boolean, end: boolean) => {
    const to = madeIn();
    switch (action.kind) {
      case "agent":
        openAgent(action.id);
        return;
      case "tab":
        setOpenTab(action.id);
        return;
      case "file":
        await openFile({ path: action.path, folder: action.folder }, keep, end);
        return;
      case "create":
        creatingNow.current = true;
        setCreating(`${tilde(action.path)}${action.folder ? "/" : ""}`);
        try {
          await openFile(await createAt(action.path, action.folder), keep, end);
        } finally {
          creatingNow.current = false;
          setCreating(null);
        }
        return;
      case "web": {
        const how = howTo("web", keep);
        if (tab !== null && (how === "turn" || how === "turn-busy")) {
          await turn("web", web.become(tab, { kind: "web", url: action.url }, end));
        } else if (how === "inplace" && host.current?.go !== undefined) {
          await host.current.go({ kind: "web", url: action.url });
        } else {
          await beside(web.createTab(to.workspace, action.url, to.after, to.id));
        }
        return;
      }
      case "shell": {
        const how = howTo("shell", keep);
        if (tab !== null && how === "turn") {
          await turn("shell", web.become(tab, { kind: "terminal", cwd: action.cwd }));
        } else if (how === "cd" && action.cwd !== undefined && host.current?.go !== undefined) {
          await host.current.go({ kind: "shell", cwd: action.cwd });
        } else {
          await beside(web.createTerminal(to.workspace, { after: to.after, id: to.id }, action.cwd));
        }
        return;
      }
      case "mode":
        return;
    }
  };
  const choose = (index: number, keep: boolean) => {
    const chosen = rows[index];
    if (chosen === undefined || blocked !== null || (chosen.action.kind === "create" && creatingNow.current)) {
      return;
    }
    if (chosen.action.kind === "mode") {
      setMode(chosen.action.mode);
      setText("");
      setActive(0);
      setTouched(true);
      // The keyboard may be in the sheet's own view, which was pressed: it is brought back to the field.
      take();
      return;
    }
    const action = chosen.action;
    const opens = action.kind === "web" || action.kind === "shell" || action.kind === "file" || action.kind === "create";
    // Turning a shell that is running something into another kind ends what it runs, which nothing brings back: the foot says so, and Enter again does it.
    const how = opens ? howTo(action.kind === "web" ? "web" : action.kind === "shell" ? "shell" : "file", keep) : null;
    const confirmed = armed === armKey(chosen.key);
    if (how === "turn-busy" && !confirmed) {
      setArmed(armKey(chosen.key));
      return;
    }
    setArmed(null);
    // The tab made here is the one shown next: the time from here to its page being up is logged as a switch to it.
    if (here.kind === "blank" && opens) {
      startSwitch(here.id);
    }
    const failed = (error: unknown) => pushToast({ key: "command-open", tone: "error", title: "Couldn’t do that", body: failureWords(error) });
    if (action.kind === "create") {
      // Making waits for the box, which decides whether something is there already; the foot says so meanwhile.
      void run(action, keep, confirmed).then(() => rest(true), failed);
      return;
    }
    if (tab?.kind === "terminal" && (how === "turn" || how === "turn-busy")) {
      // Turning a shell waits for the box, which looks at the shell itself: one that holds a job the tab did not show as running is refused, and is asked about here as a running command is.
      void run(action, keep, confirmed).then(
        () => rest(true),
        (error) => (webErrorType(error) === "terminal_busy" ? setArmed(armKey(chosen.key)) : failed(error)),
      );
      return;
    }
    if (here.kind === "blank" && opens) {
      // The tab is about to be made: the bar keeps what it holds and travels to the header as it is.
      input.current?.blur();
    } else {
      // The bar is put back first: what is chosen shows at once, and the write follows it.
      rest(true);
    }
    void run(action, keep, confirmed).catch(failed);
  };

  // Enter pressed before anything is listed, while dadi is still being asked: it takes the first row once there is one.
  const waiting = useRef<{ key: string; keep: boolean } | null>(null);
  useEffect(() => {
    const wait = waiting.current;
    if (wait === null) {
      return;
    }
    if (wait.key !== listKey) {
      waiting.current = null;
    } else if (rows.length > 0 || !asking) {
      waiting.current = null;
      choose(0, wait.keep);
    }
  });

  // A tab's bar rests on its own address, read as the tab's kind. Once the field is changed it is the blank page's bar: what is typed is read as anything, with the same rows, until a kind is typed or picked.
  const atRest = !hero && !touched;
  const change = (value: string) => {
    const verb = takeVerb(value);
    setMode(verb !== null ? verb.mode : atRest ? null : mode);
    setText(verb === null ? value : verb.rest);
    setActive(0);
    setPeek(false);
    setTouched(true);
    setUnfolded(false);
    setArmed(null);
  };
  const move = (by: 1 | -1) => {
    setArmed(null);
    if (rows.length === 0) {
      setPeek(true);
      if (atRest) {
        setMode(null);
      }
      setTouched(true);
      return;
    }
    setActive((at + by + rows.length) % rows.length);
  };
  const complete = () => {
    if (row?.complete === undefined) {
      return;
    }
    change(row.complete);
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) {
      return;
    }
    const field = event.currentTarget;
    const ctrl = event.ctrlKey && !event.metaKey && !event.altKey;
    const key = event.key;
    if (event.altKey && !event.ctrlKey && !event.metaKey && (key === "ArrowDown" || key === "ArrowUp")) {
      // Option (Alt) with an arrow turns the key to the next kind without unfolding it.
      event.preventDefault();
      const order = KEY_KINDS.map((one) => one.mode);
      turnTo(order[(order.indexOf(mode) + (key === "ArrowDown" ? 1 : order.length - 1)) % order.length]!);
    } else if (key === "ArrowDown" || (ctrl && (key === "n" || key === "j"))) {
      event.preventDefault();
      move(1);
    } else if (key === "ArrowUp" || (ctrl && (key === "p" || key === "k"))) {
      event.preventDefault();
      move(-1);
    } else if (key === "Tab" && !event.shiftKey && open) {
      event.preventDefault();
      complete();
    } else if (key === "Enter") {
      event.preventDefault();
      // A held key is one press: its repeats never choose again, which would confirm ending a running command.
      if (event.repeat) {
        return;
      }
      const keep = event.metaKey || event.ctrlKey;
      if (!hero && !touched) {
        // The address as it stands: a page loads it again, and the bar is put back. Any other tab is where it says already.
        if (!keep) {
          const again = own === "web" && blocked === null ? classifyAddress(text.trim(), engine) : null;
          rest(false);
          if (again !== null) {
            void Promise.resolve(host.current?.go?.({ kind: "web", url: again.url })).catch((error: unknown) => pushToast({ key: "command-open", tone: "error", title: "Couldn’t do that", body: failureWords(error) }));
          }
        }
      } else if (rows.length === 0 && asking) {
        waiting.current = { key: listKey, keep };
      } else {
        choose(at, keep);
      }
    } else if (ctrl && key === "u") {
      event.preventDefault();
      change("");
    } else if (key === "Backspace" && mode !== null && field.selectionStart === 0 && field.selectionEnd === 0) {
      event.preventDefault();
      setMode(null);
      setTouched(true);
      setActive(0);
    } else if (key === "Escape") {
      event.stopPropagation();
      if (unfolded) {
        setUnfolded(false);
      } else if (armed !== null) {
        setArmed(null);
      } else if (hero && (typed || peek || risen)) {
        setText("");
        setPeek(false);
        setRisen(false);
        setActive(0);
      } else if (hero && mode !== null) {
        setMode(null);
        setActive(0);
      } else if (hero) {
        // Nothing is left to put back: Escape leaves the blank page, as Hide Tab does at once.
        leaveBlank(tree);
      } else {
        rest(false);
      }
    }
  };
  /** The pointer on a row: the cursor follows it, and a row left is not asked about any more. */
  const hover = (index: number) => {
    setActive(index);
    if (index !== at) {
      setArmed(null);
    }
  };
  /** Sets the bar to `picked`, as its key shows at once; what is typed stays, and a command being typed is spent. */
  const turnTo = (picked: BarMode) => {
    setArmed(null);
    setMode(picked);
    setActive(0);
    setTouched(true);
    if (!hero && picked === own && !touched) {
      setTouched(false);
    }
    if (command !== null) {
      setText("");
    }
  };
  /** A press on one of the key's kinds: the folded key unfolds, the kind it is on folds it again, another kind is picked and it folds on that. */
  const press = (pressed: BarMode) => {
    if (!spread) {
      setUnfolded(true);
      if (!focus) {
        take();
      }
      return;
    }
    if (pressed !== mode || command !== null) {
      turnTo(pressed);
    }
    setArmed(null);
    setUnfolded(false);
    setHot(undefined);
    input.current?.focus();
  };

  // Above a running page the sheet is drawn in a view of its own: the app's drawing cannot cover the page.
  const over = !hero ? (host.current?.over ?? null) : null;
  const overNow = useRef(over);
  overNow.current = over;
  const onOver = useRef<(event: CommandEvent) => void>(() => undefined);
  onOver.current = (event) => {
    clearTimeout(pressed.current);
    if (event.op === "hover") {
      hover(event.index);
    } else if (event.op === "choose") {
      choose(event.index, event.beside);
    } else {
      more();
    }
  };
  const view = JSON.stringify(open ? { is: "list", model, listId: "command-list" } : null);
  useLayoutEffect(() => {
    if (over === null) {
      return undefined;
    }
    const box = root.current?.getBoundingClientRect();
    if (view === "null" || box === undefined) {
      over.hide();
      return undefined;
    }
    over.show(JSON.parse(view), { left: Math.round(box.left), top: Math.round(box.bottom) - 1, width: Math.round(box.width) }, (event) => onOver.current(event));
    return undefined;
  }, [over, view, frame.left, frame.width]);
  useEffect(() => () => overNow.current?.hide(), []);

  const turningTo = !hero && !focus && turning !== null && turning !== own ? turning : null;
  const info = turningTo !== null ? barKind(turningTo) : mode === null ? null : barKind(mode);
  // A tab on its way to another kind shows that kind's glyph, not the mark of the page it is leaving.
  const resting = !hero && !focus && turningTo === null ? mark : null;
  return (
    <div
      ref={root}
      className="cmd-bar"
      role="search"
      aria-label={hero ? "Search, go to an address, open or make anything" : "Address"}
      data-place={place}
      data-still={still ? "" : undefined}
      data-focus={focus ? "" : undefined}
      data-mode={mode ?? undefined}
      data-unfold={spread ? "" : undefined}
      data-sheet={open && over === null ? "" : undefined}
      data-off={blocked === null || loading ? undefined : ""}
      data-warn={resting?.warn === true ? "" : undefined}
      title={blocked ?? undefined}
      style={frame}
    >
      <div className="cmd-key" role="radiogroup" aria-label={`Kind of tab: ${info?.name ?? "Anything"}`} title={spread ? undefined : resting?.words} onPointerLeave={() => setHot(undefined)}>
        {KEY_KINDS.map((one, i) => {
          const current = one.mode === (turningTo ?? mode);
          return (
            <button
              key={one.name}
              type="button"
              role="radio"
              aria-checked={current}
              aria-label={one.name}
              aria-hidden={spread || current ? undefined : true}
              title={spread ? (one.verb === "" ? one.name : `${one.name} (${one.verb})`) : undefined}
              className="cmd-seg"
              style={{ "--i": i } as CSSProperties}
              data-cur={current ? "" : undefined}
              data-hot={spread && hot === one.mode ? "" : undefined}
              data-dim={dim.includes(one.mode) ? "" : undefined}
              disabled={blocked !== null}
              tabIndex={-1}
              onMouseDown={(event) => event.preventDefault()}
              onPointerEnter={() => setHot(one.mode)}
              onClick={() => press(one.mode)}
            >
              {current ? <Roll icon={(spread ? undefined : resting?.icon) ?? one.icon} /> : <Icon name={one.icon} size={18} />}
            </button>
          );
        })}
      </div>
      <div className="cmd-field" data-bare-field="">
        <div ref={setShown} className="cmd-disp" />
        <input
          ref={input}
          role="combobox"
          aria-expanded={open}
          aria-controls="command-list"
          aria-activedescendant={open && rows.length > 0 ? `command-list-${at}` : undefined}
          aria-label={hero ? "Search, go to an address, open or make anything" : "Address"}
          autoComplete="off"
          autoCapitalize="off"
          spellCheck={false}
          data-selectable
          disabled={blocked !== null}
          placeholder={info?.placeholder ?? ANY_PLACEHOLDER}
          value={text}
          onChange={(event) => change(event.target.value)}
          onKeyDown={onKeyDown}
          onFocus={(event) => {
            clearTimeout(pressed.current);
            if (!focus) {
              setFocus(true);
              folderMirror.wanted();
              if (!hero) {
                // A tab's bar opens on its address, all of it selected: typing replaces it.
                const address = host.current?.address ?? (tab === null ? "" : addressOf(tab));
                setText(address);
                setMode(own);
                setTouched(false);
                const field = event.currentTarget;
                requestAnimationFrame(() => field.select());
              }
            }
          }}
          onBlur={() => {
            // The sheet's own view took the keyboard for a press on it: what was pressed arrives a moment later.
            if (overNow.current !== null && open) {
              pressed.current = setTimeout(leave, OVER_PRESS_MS);
            } else {
              leave();
            }
          }}
        />
      </div>
      {over !== null ? null : (
        <Sheet model={model} open={open} id="command-list" place={place} onHover={hover} onChoose={choose} onNearEnd={more} />
      )}
      <ProgressLine progress={progress} words={asking || indexing ? "Searching" : "Loading"} />
      {hero ? (
        <div className="cmd-teach" data-shown={idle && up ? "" : undefined} aria-hidden>
          <p>
            <span>
              <kbd className="cmd-kbd">:</kbd>web, file, shell
            </span>
            <span>
              <kbd className="cmd-kbd">~</kbd>a path
            </span>
            <span>
              <kbd className="cmd-kbd">@</kbd>an agent
            </span>
          </p>
        </div>
      ) : null}
    </div>
  );
});
