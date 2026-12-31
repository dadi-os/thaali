import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { useQuery } from "@tanstack/react-query";
import { BAR_KINDS, barKind, kindsBegun, takeVerb, type BarKind } from "../../../features/web/command/grammar";
import { askFor, barRows, mergeRows } from "../../../features/web/command/rows";
import { Sheet, type SheetModel, type SheetRow } from "../../../features/web/command/Sheet";
import { WEB_TREE_KEY } from "../../../features/web/data/keys";
import { folderMirror, useFolders } from "../../../features/web/data/useFolders";
import { isMeshOnline, nas } from "../../api";
import { useConnection } from "../../hooks/useConnection";
import { agentsQueryOptions } from "../../hooks/useEvents";
import { useDismiss } from "../../interaction/dismiss";
import { tilde } from "../../lib/content/fileLink";
import { onLinkDrop } from "../../interaction/linkDrag";
import type { NasFindEntry } from "../../../types/nas";
import { useFoundFiles } from "../Files/useFoundFiles";
import { linkCandidates } from "./candidates";
import { findTrigger, insertAtCaret, insertLink, type Trigger } from "./trigger";

/** A row of the `@` menu: what the sheet draws, what Enter will do in words, and what choosing it writes: a Markdown link in place of the `@` word, or (a kind) the rest of the command after the `@`. */
export type LinkRow = SheetRow & { enter: string; take: { link: string } | { complete: string } };

/** What {@link useLinkMenu} hands the composer: wire `field` onto its textarea, call `onKeyDown` first from its key handler, and draw `<LinkMenu menu={...} />` above it. */
export type LinkMenuState = {
  /** The menu is showing: an `@` word is being typed and has not been dismissed. */
  open: boolean;
  /** The id of the list, which the field names as what it controls. */
  id: string;
  /** The list as the sheet draws it. */
  model: SheetModel;
  /** Puts the cursor on a row. */
  setActive: (index: number) => void;
  pick: (index: number) => void;
  /** The list is scrolled near its end: more files are read. */
  onNearEnd: () => void;
  /** Attributes for the textarea: follows the caret (also call `onSelect` from its change handler, so the caret and the text move together), and tells assistive tech about the list. */
  field: {
    onSelect: (event: { currentTarget: HTMLTextAreaElement }) => void;
    role: "combobox";
    "aria-expanded": boolean;
    "aria-controls": string;
    "aria-activedescendant": string | undefined;
  };
  /** Puts `markdown` (a dropped link) in the draft at the caret and leaves the caret after it. */
  insert: (markdown: string) => void;
  /** Takes the arrows, Enter and Tab while the menu is open; true when it did, so the composer does not also act on the key. Escape is the dismiss stack's. */
  onKeyDown: (event: KeyboardEvent<HTMLTextAreaElement>) => boolean;
};

/** What each kind narrows the `@` list to. */
const KIND_LINKS: Record<BarKind, string> = { web: "an open page, or an address", file: "a file or folder", shell: "an open terminal" };

const kindRows = (begun: string): LinkRow[] =>
  (begun === "" ? BAR_KINDS.map((info) => info.kind) : kindsBegun(begun)).map((kind): LinkRow => {
    const info = barKind(kind);
    return { key: `kind:${kind}`, group: "Kinds", mark: { kind: "command", icon: info.icon }, label: `:${info.verb}`, labelMono: true, at: info.verb.startsWith(begun.toLowerCase()) ? Array.from({ length: begun.length + 1 }, (_, index) => index) : [], detail: KIND_LINKS[kind], enter: `Link ${KIND_LINKS[kind]}`, take: { complete: `:${info.verb} ` } };
  });

/**
 * The `@` link menu's behaviour for a composer's draft: it follows the caret, opens when an `@` word is being typed (see {@link findTrigger}), lists what can be linked (see {@link linkCandidates}),
 * and picking a row replaces the word with a plain Markdown link `[name](target)` and puts the caret after it. It reads the bar's commands: `@:` lists the kinds, and `@:file res` lists only files and
 * folders. Folders and remembered files are found on this device at once and the box's answer settles in under the cursor, so Enter never waits. Escape closes it until the word is started again.
 */
export function useLinkMenu(draft: string, setDraft: (text: string) => void, textareaRef: RefObject<HTMLTextAreaElement | null>): LinkMenuState {
  const id = useId();
  const [caret, setCaret] = useState(0);
  const [closed, setClosed] = useState<number | null>(null);
  const trigger: Trigger | null = useMemo(() => findTrigger(draft, caret), [draft, caret]);
  const open = trigger !== null && trigger.start !== closed;
  useEffect(() => {
    if (trigger === null) {
      setClosed(null);
    }
  }, [trigger]);
  useEffect(() => {
    if (open) {
      folderMirror.wanted();
    }
  }, [open]);
  const { state: connection } = useConnection();
  const online = isMeshOnline(connection);
  const agents = useQuery({ ...agentsQueryOptions, enabled: open && online });
  const tree = useQuery({ queryKey: WEB_TREE_KEY, queryFn: () => nas.web.tree(), enabled: open && online });
  const mirror = useFolders();

  const typed = trigger?.query ?? "";
  const verb = takeVerb(typed);
  const only = verb?.mode ?? null;
  const query = verb === null ? typed : verb.rest;
  const naming = verb === null && typed.startsWith(":");
  const filed = open && !naming && (only === null || only === "file");
  const request = useMemo(() => (filed ? (askFor("file", query) ?? { query: "" }) : null), [filed, query]);
  const files = useFoundFiles(request);
  useEffect(() => {
    if (files.settled && request !== null) {
      folderMirror.noteFiles(files.entries);
    }
  }, [files.settled, files.entries, request]);

  const next = useMemo((): LinkRow[] => {
    if (!open) {
      return [];
    }
    if (naming) {
      return kindRows(typed.slice(1));
    }
    // Files and folders as the bar finds them: what this device holds first, then what only the box found.
    const entries: readonly NasFindEntry[] =
      !filed ? []
      : query.trim() === "" ? (files.entries.length > 0 ? files.entries : mirror.files.slice(0, 6).map((path) => ({ path, is_dir: false })))
      : barRows("file", query, { here: { id: "", kind: "other", busy: false, mine: true }, tabs: [], agents: [], engine: "google", folders: mirror.folders, files: mirror.files, box: files.settled ? files.entries : [], boxSettled: false, suggestions: [] }).flatMap((row) => (row.action.kind === "file" ? [{ path: row.action.path, is_dir: row.action.folder }] : []));
    return linkCandidates(query, { agents: agents.data ?? [], tabs: tree.data?.tabs ?? [], entries }, only).map(
      (item): LinkRow => ({ key: item.key, group: item.group, mark: item.mark, label: item.label, at: item.at, detail: item.detail, detailPath: item.detailIsPath, enter: item.open.kind === "agent" ? `Mention ${item.label}` : `Link ${item.open.kind === "path" ? `${tilde(item.open.path)}${item.open.folder ? "/" : ""}` : item.label}`, take: { link: item.markdown } }),
    );
  }, [open, naming, typed, filed, query, only, files.entries, files.settled, mirror, agents.data, tree.data]);

  const pick = (index: number) => {
    const row = held.current.rows[index];
    const field = textareaRef.current;
    if (row === undefined || trigger === null || field === null) {
      return;
    }
    const at = field.selectionStart;
    const done = "link" in row.take ? insertLink(draft, trigger, at, row.take.link) : { text: `${draft.slice(0, trigger.start + 1)}${row.take.complete}${draft.slice(at)}`, caret: trigger.start + 1 + row.take.complete.length };
    setDraft(done.text);
    setCaret(done.caret);
    requestAnimationFrame(() => {
      field.focus();
      field.setSelectionRange(done.caret, done.caret);
    });
  };
  const insert = (markdown: string) => {
    const field = textareaRef.current;
    const at = field === null ? draft.length : field.selectionStart;
    const done = insertAtCaret(draft, at, markdown);
    setDraft(done.text);
    setCaret(done.caret);
    requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(done.caret, done.caret);
    });
  };
  const latestInsert = useRef(insert);
  latestInsert.current = insert;
  useEffect(() => onLinkDrop((markdown) => latestInsert.current(markdown)), []);

  // The same word answered again (the box landed, the mirror moved): rows down to the cursor stay where they are.
  const held = useRef<{ key: string; rows: LinkRow[]; fresh: Set<string> }>({ key: "", rows: [], fresh: new Set() });
  const [cursor, setCursor] = useState(0);
  useEffect(() => setCursor(0), [typed]);
  const activeNow = useRef(cursor);
  activeNow.current = cursor;
  const listKey = `${trigger?.start ?? ""}|${typed}`;
  const list = useMemo(() => {
    const before = held.current;
    const merged = before.key === listKey && before.rows.length > 0 ? mergeRows(before.rows, activeNow.current, next) : { rows: next, fresh: new Set<string>() };
    held.current = { key: listKey, rows: merged.rows, fresh: merged.fresh };
    return held.current;
  }, [next, listKey]);
  const rows = list.rows;
  const active = Math.min(cursor, Math.max(0, rows.length - 1));
  useDismiss({ open, onDismiss: () => setClosed(trigger?.start ?? null) });

  const asking = request !== null && online && files.status !== "failed" && !files.settled;
  const row = rows[active];
  const model: SheetModel = {
    rows,
    active,
    fresh: [...list.fresh],
    none:
      rows.length > 0 ? null
      : query.trim() === "" ? (only === "shell" ? "No terminal is open." : only === "web" ? "No page is open." : "Nothing to link yet.")
      : asking || agents.isFetching || tree.isFetching ? `Nothing on this Mac matches “${query}” yet.`
      : `Nothing to link matches “${query}”.`,
    enter: row?.enter ?? null,
    hints: { complete: row !== undefined && "complete" in row.take, beside: false },
    status: !online ? "dadi is unreachable. Only what this Mac holds" : request !== null && files.status === "failed" ? "Your files didn’t load" : null,
    pending: asking || (open && !naming && (agents.isFetching || tree.isFetching)),
  };
  return {
    open,
    id,
    model,
    setActive: setCursor,
    pick,
    onNearEnd: files.loadMore,
    insert,
    field: {
      onSelect: (event) => setCaret(event.currentTarget.selectionStart),
      role: "combobox",
      "aria-expanded": open,
      "aria-controls": id,
      "aria-activedescendant": open && rows.length > 0 ? `${id}-${active}` : undefined,
    },
    onKeyDown: (event) => {
      if (!open || event.nativeEvent.isComposing || (event.shiftKey && event.key === "Enter")) {
        return false;
      }
      if (rows.length === 0) {
        // Enter while the answer is still on its way is kept from sending the message with the half-typed word in it.
        if (event.key === "Enter" && model.pending) {
          event.preventDefault();
          return true;
        }
        return false;
      }
      if ((event.key === "Tab" && !event.shiftKey) || event.key === "Enter") {
        event.preventDefault();
        pick(active);
        return true;
      }
      const down = event.key === "ArrowDown" || (event.ctrlKey && (event.key === "n" || event.key === "j"));
      const up = event.key === "ArrowUp" || (event.ctrlKey && (event.key === "p" || event.key === "k"));
      if (down || up) {
        event.preventDefault();
        setCursor((active + (down ? 1 : -1) + rows.length) % rows.length);
        return true;
      }
      return false;
    },
  };
}

/** Props of {@link LinkMenu}. */
export type LinkMenuProps = {
  menu: LinkMenuState;
};

/**
 * The `@` link menu: the bar's own list (see {@link Sheet}) opening above its parent (position the parent `relative`), with every agent, open tab, file and folder that matches under quiet headings, a
 * pasted website, and a foot that says what Enter will write.
 */
export function LinkMenu({ menu }: LinkMenuProps) {
  return <Sheet model={menu.model} open={menu.open} id={menu.id} label="Link to" hang="up" onHover={menu.setActive} onChoose={(index) => menu.pick(index)} onNearEnd={menu.onNearEnd} />;
}
