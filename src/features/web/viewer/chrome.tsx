import { useQueryClient } from "@tanstack/react-query";
import { classifyAddress, nextEditText, useSearchEngine } from "../address";
import { onPageDown } from "../local/store";
import { focusApp } from "../../../shared/desktop/browser";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { setOpenTab } from "../../../contexts/webTab";
import { WEB_TREE_KEY } from "../data/keys";
import { fetchSuggestions, searchUrl, suggestionList, type Suggestion } from "../suggest";
import { useDismiss } from "../../../shared/interaction/dismiss";
import { Tooltip } from "../../../shared/overlay/Tooltip";
import { IconButton } from "../../../shared/ui/Button";
import { Icon } from "../../../shared/ui/Icon";
import { Truncate } from "../../../shared/ui/Truncate";
import type { NasWebDownload, NasWebTab, NasWebTree } from "../../../types/nas";

/** What the address bar says about where the page came from. */
export type Identity = { kind: "secure" | "insecure" | "local" | "none"; host: string; rest: string; words: string };

/** Reads a tab's address as the identity the bar shows: the host the page is served from, the rest of the address, and whether the connection is encrypted. A page's own claims never enter into it. */
export function identityOf(url: string): Identity {
  if (url === "" || url === "about:blank") {
    return { kind: "none", host: "", rest: "", words: "A blank page" };
  }
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { kind: "none", host: url, rest: "", words: "This address could not be read" };
  }
  const rest = `${parsed.pathname === "/" ? "" : parsed.pathname}${parsed.search}`;
  const local = parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  if (parsed.protocol === "https:") {
    return { kind: "secure", host: parsed.host, rest, words: "The connection is encrypted" };
  }
  return { kind: local ? "local" : "insecure", host: parsed.host, rest, words: local ? "A page on this machine" : "The connection is not encrypted: what you send can be read" };
}

/** The address bar: the identity of the page (a lock for an encrypted connection, a warning for one that is not) and its address, editable in place. Enter goes there, Escape puts the old address back. */
export function AddressBar({ tab, editable, ready = false, reason, editRequest, onGo, onEditing }: { tab: NasWebTab; editable: boolean; ready?: boolean; reason: string | null; editRequest: number; onGo: (url: string) => Promise<void>; onEditing?: (editing: boolean) => void }) {
  const identity = identityOf(tab.url);
  const engine = useSearchEngine();
  const blank = tab.url === "" || tab.url === "about:blank";
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const editing = text !== null;
  // Whoever holds the bar (the full-screen bar keeps itself up while an address is typed) hears when typing starts and ends, and that it ended when the bar goes.
  useEffect(() => {
    onEditing?.(editing);
    return () => onEditing?.(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing]);
  const client = useQueryClient();
  const [remote, setRemote] = useState<string[]>([]);
  const [at, setAt] = useState(-1);
  const list = editing ? suggestionList(text, client.getQueryData<NasWebTree>(WEB_TREE_KEY)?.tabs ?? [], tab.id, remote) : [];
  // Suggestions for what is being typed, while Google is the chosen engine and the text reads as a search; a short pause after the last key, and a newer key withdraws the older ask.
  useEffect(() => {
    setAt(-1);
    const typed = text?.trim() ?? "";
    if (!editing || engine !== "google" || typed.length < 2 || classifyAddress(typed, engine)?.kind !== "search") {
      setRemote([]);
      return undefined;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => void fetchSuggestions(typed, controller.signal).then((found) => !controller.signal.aborted && setRemote(found)), 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [text, editing, engine]);
  const choose = (entry: Suggestion) => {
    setText(null);
    setError(null);
    if (entry.kind === "tab") {
      setOpenTab(entry.tab);
    } else {
      void onGo(searchUrl(entry.text, engine));
    }
  };
  const form = useRef<HTMLFormElement>(null);
  // Escape, or a press outside the field and its suggestions, puts the edit away; so does a press on the native page (it never reaches this document) and the window losing focus.
  useDismiss({ open: editing, onDismiss: () => setText((held) => nextEditText(held, "escape", tab.url)), surface: form, outside: true });
  useEffect(() => {
    if (!editing) {
      return undefined;
    }
    const away = () => setText((held) => nextEditText(held, "away", tab.url));
    window.addEventListener("blur", away);
    const stop = onPageDown(away);
    return () => {
      window.removeEventListener("blur", away);
      stop();
    };
  }, [editing, tab.url]);
  // Editing starts with the field focused and its text selected (a new tab, Cmd+L, Cmd+T): the app's webview takes the keyboard first, from a page view that may hold it,
  // and the field is focused on the frame after, so a view that is still being shown cannot take it back.
  useEffect(() => {
    if (!editing) {
      return undefined;
    }
    let current = true;
    void focusApp()
      .catch(() => undefined)
      .then(() =>
        requestAnimationFrame(() => {
          if (current) {
            input.current?.focus();
            input.current?.select();
          }
        }),
      );
    return () => {
      current = false;
    };
  }, [editing, tab.id]);
  // A new tab that has no page of its own to type into (in full screen, or streamed from the box) opens with the address ready to type; elsewhere the new tab page holds the focus.
  useEffect(() => setText(blank && editable && (ready || tab.where !== "local") ? "" : null), [tab.id]);
  useEffect(() => {
    if (editRequest > 0 && editable) {
      setText((held) => nextEditText(held, "chord", tab.url));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editRequest]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const destination = classifyAddress(text ?? "", engine);
    if (destination === null) {
      return;
    }
    setText(null);
    setError(null);
    await onGo(destination.url);
  };
  const tone = identity.kind === "insecure" ? "var(--due-ink)" : identity.kind === "secure" ? "var(--sage-text)" : "var(--ink-muted)";
  return (
    <form ref={form} onSubmit={submit} style={{ position: "relative" }} className="web-address ui-trans" data-bare="" data-invalid={error === null ? undefined : ""} data-editing={editing ? "" : undefined}>
      <Tooltip content={identity.words} className="flex-none">
        <span className="flex size-[22px] items-center justify-center" style={{ color: tone }} aria-label={identity.words}>
          <Icon name={identity.kind === "secure" ? "lock" : identity.kind === "insecure" ? "alert" : "globe"} size={14} />
        </span>
      </Tooltip>
      {editing ? (
        <input ref={input} aria-label="Address" placeholder="Search or enter an address" value={text} onChange={(event) => { setText(event.target.value); setError(null); }} role="combobox" aria-expanded={list.length > 0} aria-controls="address-suggestions" aria-activedescendant={at >= 0 ? `address-suggestion-${at}` : undefined} onKeyDown={(event) => {
          if ((event.key === "ArrowDown" || event.key === "ArrowUp") && list.length > 0) {
            event.preventDefault();
            setAt((current) => (event.key === "ArrowDown" ? (current + 1) % list.length : (current <= 0 ? list.length - 1 : current - 1)));
          } else if (event.key === "Enter" && at >= 0 && list[at] !== undefined) {
            event.preventDefault();
            choose(list[at]!);
          }
        }} spellCheck={false} autoComplete="off" autoCapitalize="off" data-selectable className="cinp min-w-0 flex-1 text-[14px] text-ink" />
      ) : (
        <button type="button" disabled={!editable} title={editable ? undefined : (reason ?? undefined)} onClick={() => setText(tab.url)} className="flex min-w-0 flex-1 items-baseline gap-0 text-left text-[14px] outline-none disabled:cursor-default" aria-label={`Address ${tab.url}`}>
          {identity.kind === "none" ? (
            <span className="text-ink-muted">{tab.url === "" ? "Search or enter an address" : identity.host || "A blank page"}</span>
          ) : (
            <>
              <span className="flex-none font-medium text-ink">{identity.host}</span>
              <Truncate text={identity.rest} className="min-w-0 text-ink-muted" />
            </>
          )}
          {identity.kind === "insecure" ? <span className="ml-2 flex-none text-[12px]" style={{ color: tone }}>Not secure</span> : null}
        </button>
      )}
      {error === null ? null : <span role="alert" className="flex-none text-[12px] text-error">{error}</span>}
      {list.length === 0 ? null : (
        <div id="address-suggestions" role="listbox" aria-label="Suggestions" className="floating menu-panel" style={{ position: "absolute", top: "calc(100% + 6px)", left: 0, right: 0, width: "auto", zIndex: "var(--z-menu)", padding: 4 }}>
          {list.map((entry, index) => (
            <button
              key={entry.kind === "tab" ? `tab-${entry.tab}` : `search-${entry.text}`}
              id={`address-suggestion-${index}`}
              type="button"
              role="option"
              aria-selected={index === at}
              tabIndex={-1}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => choose(entry)}
              className="web-row ui-trans ui-hover-fill outline-none data-[active]:bg-sage-fill"
              data-active={index === at ? "" : undefined}
            >
              <Icon name={entry.kind === "tab" ? "globe" : "search"} size={14} />
              <Truncate text={entry.kind === "tab" ? entry.title : entry.text} className="min-w-0 flex-1 text-[13.5px] text-ink" />
              {entry.kind === "tab" ? <span className="flex-none text-[12px] text-ink-muted">Switch to tab</span> : null}
            </button>
          ))}
        </div>
      )}
    </form>
  );
}

/** What the toolbar needs from the viewer. */
export type ToolbarProps = {
  tab: NasWebTab;
  downloads: NasWebDownload[];
  /** Why navigation is off (a helper is working in the tab, it is frozen), or null while it works. */
  blocked: string | null;
  /** How far the picture is zoomed, as a multiple of the fitted size. */
  zoom: number;
  fillReady: boolean;
  /** Counts requests to start typing an address (`mod+l`). */
  editRequest: number;
  onNavigate: (action: "back" | "forward" | "reload" | "stop") => void;
  onGo: (url: string) => Promise<void>;
  onFit: () => void;
  onFill: () => void;
  onDownloads: (anchor: DOMRect) => void;
  onMenu: (anchor: DOMRect) => void;
  /** Leaves the page region for the app behind it; the tab stays open in the sidebar. In full screen it leaves full screen instead. */
  onLeave: () => void;
  /** The bar is the one over a full-screen tab: its last button reads Exit full screen. */
  fullscreen?: boolean;
  /** Hears whether an address is being typed. */
  onEditing?: (editing: boolean) => void;
  /** The tab shows the new tab page, whose own field is the address field: the bar has no address of its own. */
  pageField?: boolean;
};

/** The download glyph with the share of the one in flight, or the count of the finished ones. */
function DownloadButton({ downloads, onOpen }: { downloads: NasWebDownload[]; onOpen: (anchor: DOMRect) => void }) {
  const live = downloads.find((download) => download.state === "started" || download.state === "progress");
  const failed = downloads.some((download) => download.state === "failed");
  return (
    <button type="button" aria-label={live === undefined ? "Downloads" : `Downloading ${live.name}`} title="Downloads" className="icon-btn ui-trans ui-hover-fill relative" style={{ width: 32, height: 32 }} onClick={(event) => onOpen(event.currentTarget.getBoundingClientRect())}>
      <Icon name="download" size={16} style={{ color: failed ? "var(--error)" : undefined }} />
      {live === undefined ? null : (
        <span className="absolute right-1 bottom-1 left-1 h-[2px] overflow-hidden rounded-full bg-rule" aria-hidden>
          <span className="block h-full rounded-full bg-sage-deep ui-trans" style={{ width: `${Math.round((live.progress ?? 0.15) * 100)}%` }} />
        </span>
      )}
    </button>
  );
}

/** Back, forward and reload (stop while loading), the address bar, and on its right the zoom (only while zoomed), the fill key, downloads, the menu and, last, the X that returns to Dadi (over a full-screen tab, the way out of full screen). A thin bar under it runs while the page loads. */
export function Toolbar({ tab, downloads, blocked, zoom, fillReady, editRequest, onNavigate, onGo, onFit, onFill, onDownloads, onMenu, onLeave, fullscreen = false, onEditing, pageField = false }: ToolbarProps) {
  return (
    <div data-web-toolbar="" className="relative flex h-11 flex-none items-center gap-0.5 px-2">
      <IconButton icon="back" label="Back" disabled={blocked !== null || !tab.can_back} title={blocked ?? "Back"} onClick={() => onNavigate("back")} />
      <IconButton icon="chevron" label="Forward" disabled={blocked !== null || !tab.can_forward} title={blocked ?? "Forward"} onClick={() => onNavigate("forward")} />
      <IconButton icon={tab.loading ? "close" : "retry"} label={tab.loading ? "Stop loading" : "Reload"} disabled={blocked !== null} title={blocked ?? (tab.loading ? "Stop loading" : "Reload")} onClick={() => onNavigate(tab.loading ? "stop" : "reload")} />
      {pageField ? <span className="flex-1" /> : <AddressBar tab={tab} editable={blocked === null} ready={fullscreen} reason={blocked} editRequest={editRequest} onGo={onGo} onEditing={onEditing} />}
      {zoom === 1 ? null : (
        <button type="button" aria-label={`Zoom ${Math.round(zoom * 100)} percent: fit to width`} title="Fit to width" onClick={onFit} className="ui-trans ui-hover-fill h-8 flex-none rounded-[8px] px-2 font-numeric text-[12.5px] text-ink-muted outline-none">
          {`${Math.round(zoom * 100)}%`}
        </button>
      )}
      {fillReady ? <IconButton icon="key" label="Fill from Chaavi" onClick={onFill} /> : null}
      {downloads.length === 0 ? null : <DownloadButton downloads={downloads} onOpen={onDownloads} />}
      <IconButton icon="dots" label="Page menu" iconSize={20} className="more-btn" onClick={(event) => onMenu(event.currentTarget.getBoundingClientRect())} />
      {fullscreen ? <IconButton icon="restore" label="Exit full screen" iconSize={16} className="ml-1" onClick={onLeave} /> : <IconButton icon="close" label="Back to Dadi" iconSize={16} className="ml-1" onClick={onLeave} />}
      {tab.loading ? <span className="web-loadbar" aria-hidden /> : null}
    </div>
  );
}
