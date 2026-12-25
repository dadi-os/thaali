import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type RefObject } from "react";
import { AnimatePresence, motion } from "motion/react";
import { useQuery } from "@tanstack/react-query";
import { WEB_TREE_KEY } from "../../../features/web/data/keys";
import { isMeshOnline, nas } from "../../api";
import { useConnection } from "../../hooks/useConnection";
import { agentsQueryOptions } from "../../hooks/useEvents";
import { useDismiss } from "../../interaction/dismiss";
import { onLinkDrop } from "../../interaction/linkDrag";
import { nearEnd, useListNav, type ListNav } from "../../interaction/useListNav";
import { MENU, SPRING_GLIDE } from "../../motion";
import { useSettledEnter } from "../../interaction/useSettledEnter";
import { useFoundFiles } from "../Files/useFoundFiles";
import { CandidateLine, GroupHeading } from "./CandidateLine";
import { linkCandidates, type LinkCandidate } from "./candidates";
import { findTrigger, insertAtCaret, insertLink, type Trigger } from "./trigger";

/** What {@link useLinkMenu} hands the composer: wire `field` onto its textarea, call `onKeyDown` first from its key handler, and draw `<LinkMenu menu={...} />` above it. */
export type LinkMenuState = {
  /** The menu is showing: an `@` word is being typed and has not been dismissed. */
  open: boolean;
  query: string;
  items: Array<LinkCandidate & { group: string }>;
  nav: ListNav;
  /** What is missing from the list, in words, or null when nothing is. */
  note: string | null;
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

const LIST_ID = "link-menu-list";

/**
 * The `@` link menu's behaviour for a composer's draft: it follows the caret, opens when an `@` word is being typed (see {@link findTrigger}), lists what can be linked (see {@link linkCandidates}),
 * and picking a row replaces the word with a plain Markdown link `[name](target)` and puts the caret after it. Escape closes it until the word is started again.
 */
export function useLinkMenu(draft: string, setDraft: (text: string) => void, textareaRef: RefObject<HTMLTextAreaElement | null>): LinkMenuState {
  const [caret, setCaret] = useState(0);
  const [closed, setClosed] = useState<number | null>(null);
  const trigger: Trigger | null = useMemo(() => findTrigger(draft, caret), [draft, caret]);
  const open = trigger !== null && trigger.start !== closed;
  useEffect(() => {
    if (trigger === null) {
      setClosed(null);
    }
  }, [trigger]);
  const { state: connection } = useConnection();
  const online = isMeshOnline(connection);
  const agents = useQuery({ ...agentsQueryOptions, enabled: open && online });
  const tree = useQuery({ queryKey: WEB_TREE_KEY, queryFn: () => nas.web.tree(), enabled: open && online });
  const query = trigger?.query ?? "";
  const files = useFoundFiles(open ? { query } : null);
  const items = useMemo(() => (open ? linkCandidates(query, { agents: agents.data ?? [], tabs: tree.data?.tabs ?? [], entries: files.entries }) : []), [open, query, agents.data, tree.data, files.entries]);
  const pick = (index: number) => {
    const item = items[index];
    const field = textareaRef.current;
    if (item === undefined || trigger === null || field === null) {
      return;
    }
    const next = insertLink(draft, trigger, field.selectionStart, item.markdown);
    setDraft(next.text);
    setCaret(next.caret);
    requestAnimationFrame(() => {
      field.focus();
      field.setSelectionRange(next.caret, next.caret);
    });
  };
  const insert = (markdown: string) => {
    const field = textareaRef.current;
    const at = field === null ? draft.length : field.selectionStart;
    const next = insertAtCaret(draft, at, markdown);
    setDraft(next.text);
    setCaret(next.caret);
    requestAnimationFrame(() => {
      field?.focus();
      field?.setSelectionRange(next.caret, next.caret);
    });
  };
  const latestInsert = useRef(insert);
  latestInsert.current = insert;
  useEffect(() => onLinkDrop((markdown) => latestInsert.current(markdown)), []);
  const nav = useListNav(items.length, query, (index) => pick(index));
  const waits = useSettledEnter(!open || files.settled, query, () => pick(0));
  useDismiss({ open, onDismiss: () => setClosed(trigger?.start ?? null) });
  const loading = files.looking || agents.isFetching || tree.isFetching;
  const note =
    !open ? null
    : !online ? "dadi is unreachable: only what was loaded shows."
    : files.status === "failed" ? "Your files didn’t load."
    : items.length > 0 ? null
    : loading ? "Looking…"
    : `Nothing to link matches “${query}”.`;
  return {
    open,
    query,
    items,
    nav,
    note,
    pick,
    onNearEnd: files.loadMore,
    insert,
    field: {
      onSelect: (event) => setCaret(event.currentTarget.selectionStart),
      role: "combobox",
      "aria-expanded": open,
      "aria-controls": LIST_ID,
      "aria-activedescendant": open && items.length > 0 ? `link-menu-${nav.active}` : undefined,
    },
    onKeyDown: (event) => {
      if (!open || event.nativeEvent.isComposing || (event.shiftKey && event.key === "Enter")) {
        return false;
      }
      if (waits(event, nav.active)) {
        return true;
      }
      if (items.length === 0) {
        return false;
      }
      if (event.key === "Tab" && !event.shiftKey) {
        event.preventDefault();
        pick(nav.active);
        return true;
      }
      if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Enter" || (event.ctrlKey && (event.key === "n" || event.key === "p"))) {
        nav.onKeyDown(event);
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
 * The `@` link menu: every agent, open tab and file that matches, in groups that scroll, and a pasted website, opening above its parent (position the parent `relative`) with the shared menu motion and the
 * highlight gliding between rows. Each row is its mark, its name and where it lives.
 */
export function LinkMenu({ menu }: LinkMenuProps) {
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (menu.nav.active === 0) {
      list.current?.scrollTo?.({ top: 0 });
    } else {
      list.current?.querySelector("[aria-selected=true]")?.scrollIntoView({ block: "nearest" });
    }
  }, [menu.nav.active, menu.query, menu.open]);
  return (
    <AnimatePresence>
      {menu.open ? (
        <motion.div key="link-menu" {...MENU} style={{ transformOrigin: "bottom left", animation: "none" }} onMouseDown={(event) => event.preventDefault()} className="floating absolute inset-x-0 bottom-full z-30 mb-2 flex max-h-[340px] flex-col overflow-hidden rounded-[18px] p-1.5">
          <div ref={list} id={LIST_ID} role="listbox" aria-label="Link to" onScroll={(event) => nearEnd(event.currentTarget) && menu.onNearEnd()} className="scroll min-h-0 flex-1 overflow-auto">
            {menu.items.map((item, index) => (
              <div key={item.key}>
                <GroupHeading group={item.group} previous={menu.items[index - 1]?.group} />
                <div
                  id={`link-menu-${index}`}
                  role="option"
                  aria-selected={index === menu.nav.active}
                  onPointerMove={() => menu.nav.setActive(index)}
                  onClick={() => menu.pick(index)}
                  className="relative flex h-9 cursor-default items-center gap-3 rounded-[10px] px-3 text-[14px] text-ink"
                >
                  {index === menu.nav.active ? <motion.span layoutId="link-menu-active" transition={SPRING_GLIDE} className="absolute inset-0 rounded-[10px] bg-[var(--hl-on)]" /> : null}
                  <CandidateLine mark={item.mark} label={item.label} at={item.at} detail={item.detail} detailIsPath={item.detailIsPath} />
                </div>
              </div>
            ))}
          </div>
          <p role="status" className="flex-none px-3 pt-1.5 pb-1 text-[11.5px] text-ink-faint">
            {menu.note ?? (menu.query === "" ? "Search, or paste an address" : "↵ insert · esc close")}
          </p>
        </motion.div>
      ) : null}
    </AnimatePresence>
  );
}
