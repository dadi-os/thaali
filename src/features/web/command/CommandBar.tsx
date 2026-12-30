import { forwardRef, useCallback, useEffect, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { useQuery } from "@tanstack/react-query";
import { openAgent } from "../../../contexts/chat";
import { pushToast } from "../../../contexts/toasts";
import { setOpenTab } from "../../../contexts/webTab";
import { isMeshOnline, nas } from "../../../shared/api";
import { ApiError } from "../../../shared/api/errors";
import { useFoundFiles } from "../../../shared/components/Files";
import { focusApp } from "../../../shared/desktop/browser";
import { useMenuAction } from "../../../shared/desktop/menu";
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
import { fetchSuggestions } from "../suggest";
import { isSystemOwned, visualTabs } from "../tree";
import { ANY_PLACEHOLDER, addressOf, barKind, hereOf, planFor, takeVerb, tilde, type BarMode } from "./grammar";
import { askFor, barRows, mergeRows, noneWords, type BarAction, type BarRow } from "./rows";
import { KindSheet, Sheet, type SheetModel } from "./Sheet";
import type { CommandEvent, StageHost, StageMark } from "./stage";

/** What the stage can ask of the bar. */
export type BarHandle = { focus: () => void };

/** Props of {@link CommandBar}. */
export type CommandBarProps = {
  tab: NasWebTab;
  tree: NasWebTree;
  /** Centred on the new tab page, or docked in the header as the tab's address. */
  place: "hero" | "dock";
  /** Where the bar is, in the stage. */
  frame: { left: number; top: number; width: number; height: number };
  /** This placing is not travel (the first one, a resize, another tab): it happens at once. */
  still: boolean;
  /** Why the tab cannot be changed from here, or null. */
  blocked: string | null;
  /** What the key shows while the bar rests in the header, in place of the kind's glyph: a page's lock or warning. */
  mark: StageMark | null;
  host: RefObject<StageHost>;
  /** Takes the element the surface draws the resting address into. */
  display: (element: HTMLElement | null) => void;
  /** Hears whether the bar has risen to make room for its list. */
  onLift: (lifted: boolean) => void;
  /** Hears whether the bar is empty and set to nothing, which is when the grammar is said under it. */
  onIdle: (idle: boolean) => void;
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

/** The key's glyph, which turns over like a split-flap when the kind changes. */
function Roll({ icon }: { icon: IconName }) {
  const [shown, setShown] = useState({ now: icon, before: null as IconName | null });
  if (shown.now !== icon) {
    setShown({ now: icon, before: shown.now });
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
 * The one bar: the new tab page's field and every tab's address. A kind selector sits at its left and typing `:web`, `:file` or `:shell` sets it; what is typed filters at once from what this device
 * holds (open tabs, agents, its copy of the box's folders, files seen before), and the box's own answer settles in under the cursor when it lands, never moving the row Enter is on. The first row is
 * what Enter does and the foot says it in words. On a tab, pressing the bar shows its address selected: typing replaces it and keeps the tab's kind. Enter follows one rule ({@link planFor}): a new
 * tab becomes what is chosen, the same kind changes in place, another kind opens beside; Cmd+Enter always opens beside. Tab completes, arrows (or Ctrl+N/P, Ctrl+J/K) move, Backspace at the start
 * drops the kind, Ctrl+U clears, Escape puts everything back.
 */
export const CommandBar = forwardRef<BarHandle, CommandBarProps>(function CommandBar({ tab, tree, place, frame, still, blocked, mark, host, display, onLift, onIdle }, handle) {
  const web = useWebActions();
  const engine = useSearchEngine();
  const { state: connection } = useConnection();
  const agents = useQuery({ ...agentsQueryOptions, enabled: isMeshOnline(connection) });
  const mirror = useFolders();
  const mine = !isSystemOwned(tree, tab.workspace_id);
  const here = useMemo(() => hereOf(tab, mine), [tab, mine]);
  const own: BarMode = here.kind === "web" || here.kind === "file" || here.kind === "shell" ? here.kind : null;
  const hero = place === "hero";

  const input = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState(false);
  const [text, setText] = useState("");
  const [mode, setMode] = useState<BarMode>(own);
  const [menu, setMenu] = useState(false);
  const [active, setActive] = useState(0);
  const [peek, setPeek] = useState(false);
  /** The field has been changed since it was pressed; until then a tab's bar shows its address and no list. */
  const [touched, setTouched] = useState(false);
  /** The path being made, from the key press until the box has answered; a second press makes nothing more. */
  const [creating, setCreating] = useState<string | null>(null);
  const creatingNow = useRef(false);
  // The tab became something (or went back to a new tab): the bar is that kind's, at rest.
  const wasOwn = useRef(own);
  if (wasOwn.current !== own) {
    wasOwn.current = own;
    setMode(own);
    setText("");
    setTouched(false);
    setMenu(false);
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

  const siblings = useMemo(() => visualTabs(tree, tab.workspace_id), [tree, tab.workspace_id]);
  const boxSettled = request === null || (files.settled && files.status === "ready" && !files.indexing);
  const next = useMemo(() => {
    if (!focus || (!hero && !touched)) {
      return [];
    }
    const recent = host.current?.recent ?? [];
    const folders = new Set(mirror.folders);
    return barRows(listed, text, {
      here,
      running: tab.terminal?.command,
      tabs: siblings,
      agents: agents.data ?? [],
      engine,
      folders: mirror.folders,
      files: [...recent.filter((path) => !folders.has(path)), ...mirror.files.filter((path) => !recent.includes(path))],
      box: files.settled ? files.entries : [],
      boxSettled,
      suggestions,
      peek,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focus, hero, touched, listed, text, here, tab.terminal?.command, siblings, agents.data, engine, mirror, files.settled, files.entries, boxSettled, suggestions, peek]);

  // The same text answered again (the box landed, the mirror moved): rows down to the cursor stay where they are.
  const listKey = `${listed ?? ""}|${text}`;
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
  const model: SheetModel = {
    rows,
    active: at,
    fresh: [...list.fresh],
    none,
    enter: creating !== null ? `Creating ${creating}…` : (row?.enter ?? null),
    hints: { complete: row?.complete !== undefined, beside: row !== undefined && row.action.kind !== "mode" && row.action.kind !== "agent" && row.action.kind !== "tab" },
    status:
      request !== null && files.status === "failed" ? "Your files didn’t load. This Mac’s own list"
      : unreachable ? "dadi is unreachable. This Mac’s own list"
      : indexing ? "dadi is still reading your files. This Mac’s own list so far"
      : asking && far ? "dadi is far. This Mac’s own list so far" : asking ? "Asking dadi" : null,
    pending: asking,
  };
  const open = focus && !menu && (rows.length > 0 || none !== null);
  const lifted = hero && (open || menu || typed || mode !== null);
  useEffect(() => onLift(lifted), [lifted, onLift]);
  const idle = hero && !typed && mode === null && !menu && !open;
  useEffect(() => onIdle(idle), [idle, onIdle]);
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
    setMenu(false);
    setPeek(false);
    if (!hero) {
      setText("");
      setMode(own);
      setTouched(false);
    }
  };
  /** Puts the bar back as it was: a tab's shows its address again, the new tab page's is emptied only by `clear`. */
  const rest = (clear: boolean) => {
    setMenu(false);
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
  useImperativeHandle(handle, () => ({ focus: take }));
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
  // A new tab opens with the keyboard in its bar.
  useEffect(() => {
    if (hero) {
      take();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hero]);
  useMenuAction("tab.openLocation", take, blocked === null);
  useMenuAction("file.quickOpen", take, blocked === null && (here.kind === "file" || here.kind === "new"));
  // A press on the native page never reaches this document: it puts the bar back all the same.
  useEffect(() => (focus && !hero ? onPageDown(() => rest(false)) : undefined));

  const beside = async (made: Promise<NasWebTab>) => setOpenTab((await made).id);
  /** The workspace a tab opened beside this one goes to: this one's, or his own when the tab on show is an agent's. */
  const besideIn = () => (mine ? { workspace: tab.workspace_id, after: tab.id as string | undefined } : { workspace: selectedWorkspace(tree, localStorage.getItem(SELECTED_KEY)) ?? tab.workspace_id, after: undefined });
  const switchTo = async (id: string, keep: boolean) => {
    setOpenTab(id);
    if (here.kind === "new" && mine && !keep) {
      await web.deleteTab(tab);
    }
  };
  const openFile = async (target: FileTarget, keep: boolean) => {
    const to = besideIn();
    const how = keep ? "beside" : planFor("file", here);
    const { tab: shown } = placeFileTab(tree, to.workspace, target, tab.id);
    if (shown !== null && shown.id !== tab.id && how !== "inplace") {
      await switchTo(shown.id, keep);
    } else if (how === "become") {
      await web.become(tab, { kind: "file", target });
    } else if (how === "inplace" && host.current?.go !== undefined) {
      await host.current.go({ kind: "file", target });
    } else {
      await beside(web.createFileTab(to.workspace, target, { after: to.after }));
    }
  };
  const run = async (action: BarAction, keep: boolean) => {
    const to = besideIn();
    switch (action.kind) {
      case "agent":
        openAgent(action.id);
        return;
      case "tab":
        await switchTo(action.id, keep);
        return;
      case "file":
        await openFile({ path: action.path, folder: action.folder }, keep);
        return;
      case "create":
        creatingNow.current = true;
        setCreating(`${tilde(action.path)}${action.folder ? "/" : ""}`);
        try {
          await openFile(await createAt(action.path, action.folder), keep);
        } finally {
          creatingNow.current = false;
          setCreating(null);
        }
        return;
      case "web": {
        const how = keep ? "beside" : planFor("web", here);
        if (how === "become") {
          await web.become(tab, { kind: "web", url: action.url });
        } else if (how === "inplace" && host.current?.go !== undefined) {
          await host.current.go({ kind: "web", url: action.url });
        } else {
          await beside(web.createTab(to.workspace, action.url, to.after));
        }
        return;
      }
      case "shell": {
        const how = keep ? "beside" : planFor("shell", here);
        if (how === "become") {
          await web.become(tab, { kind: "terminal", cwd: action.cwd });
        } else if (how === "cd" && action.cwd !== undefined && host.current?.go !== undefined) {
          await host.current.go({ kind: "shell", cwd: action.cwd });
        } else {
          await beside(web.createTerminal(to.workspace, { after: to.after }, action.cwd));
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
    // This tab becoming what was chosen is a switch to it: the time from here to its page being up is logged as one.
    if (!keep && here.kind === "new" && chosen.action.kind !== "agent" && chosen.action.kind !== "tab") {
      startSwitch(tab.id);
    }
    const action = chosen.action;
    const failed = (error: unknown) => pushToast({ key: "command-open", tone: "error", title: "Couldn’t do that", body: failureWords(error) });
    if (action.kind === "create") {
      // Making waits for the box, which decides whether something is there already; the foot says so meanwhile.
      void run(action, keep).then(() => rest(true), failed);
      return;
    }
    if (!keep && here.kind === "new" && mine && (action.kind === "web" || action.kind === "shell" || action.kind === "file")) {
      // The tab is about to become this: the bar keeps what it holds and travels to the header as it is. Should the box refuse, the text is still here.
      input.current?.blur();
    } else {
      // The bar is put back first: what is chosen shows at once, and the write follows it.
      rest(true);
    }
    void run(action, keep).catch(failed);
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

  const change = (value: string) => {
    const verb = takeVerb(value);
    setMode(verb === null ? mode : verb.mode);
    setText(verb === null ? value : verb.rest);
    setActive(0);
    setPeek(false);
    setTouched(true);
    setMenu(false);
  };
  const move = (by: 1 | -1) => {
    if (rows.length === 0) {
      setPeek(true);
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
    if (key === "ArrowDown" || (ctrl && (key === "n" || key === "j"))) {
      event.preventDefault();
      move(1);
    } else if (key === "ArrowUp" || (ctrl && (key === "p" || key === "k"))) {
      event.preventDefault();
      move(-1);
    } else if (key === "Tab" && !event.shiftKey && (open || menu)) {
      event.preventDefault();
      complete();
    } else if (key === "Enter") {
      event.preventDefault();
      const keep = event.metaKey || event.ctrlKey;
      if (rows.length === 0 && asking) {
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
      if (menu) {
        setMenu(false);
      } else if (hero && (typed || mode !== null || peek)) {
        setText("");
        setMode(null);
        setPeek(false);
        setActive(0);
      } else {
        rest(false);
      }
    }
  };
  const pick = (picked: BarMode) => {
    setMode(picked);
    setMenu(false);
    setActive(0);
    setTouched(true);
    if (!hero && picked === own && !touched) {
      setTouched(false);
    }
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
      setActive(event.index);
    } else if (event.op === "choose") {
      choose(event.index, event.beside);
    } else {
      pick(event.mode);
      take();
    }
  };
  const view = JSON.stringify(menu ? { is: "kinds", mode } : open ? { is: "list", model, listId: "command-list" } : null);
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

  const info = mode === null ? null : barKind(mode);
  const verbShown = info !== null && (hero || focus);
  const resting = !hero && !focus ? mark : null;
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
      data-verb={verbShown ? "" : undefined}
      data-menu={menu ? "" : undefined}
      data-sheet={(open || menu) && over === null ? "" : undefined}
      data-off={blocked === null ? undefined : ""}
      data-warn={resting?.warn === true ? "" : undefined}
      title={blocked ?? undefined}
      style={frame}
    >
      <button
        type="button"
        className="cmd-key"
        aria-haspopup="menu"
        aria-expanded={menu}
        aria-label={`Kind of tab: ${info?.name ?? "Anything"}`}
        title={resting?.words}
        disabled={blocked !== null}
        tabIndex={-1}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          setMenu(!menu);
          if (!focus) {
            take();
          }
        }}
      >
        <Roll icon={resting?.icon ?? info?.icon ?? "search"} />
        <span className="cmd-verb">{info === null ? "" : `:${info.verb}`}</span>
        <span className="cmd-chev" aria-hidden>
          <Icon name="chevDown" size={11} />
        </span>
      </button>
      <div className="cmd-field">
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
                const address = host.current?.address ?? addressOf(tab);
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
            if (overNow.current !== null && (open || menu)) {
              pressed.current = setTimeout(leave, OVER_PRESS_MS);
            } else {
              leave();
            }
          }}
        />
      </div>
      {over !== null ? null : (
        <>
          <Sheet model={model} open={open} id="command-list" place={place} onHover={setActive} onChoose={choose} onNearEnd={files.loadMore} />
          <KindSheet mode={mode} open={menu} onPick={pick} />
        </>
      )}
    </div>
  );
});
