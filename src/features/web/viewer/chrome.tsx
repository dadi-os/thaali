import { useEffect, useRef, useState, type FormEvent } from "react";
import { useDismiss } from "../../../shared/interaction/dismiss";
import { Tooltip } from "../../../shared/overlay/Tooltip";
import { IconButton } from "../../../shared/ui/Button";
import { Icon } from "../../../shared/ui/Icon";
import { Truncate } from "../../../shared/ui/Truncate";
import type { NasWebDownload, NasWebTab } from "../../../types/nas";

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

/** The address a person typed, as one the tab may go to: with a scheme, or `https://` put before a bare host; a search is not guessed at. Null when it names nothing. */
export function addressFrom(text: string): string | null {
  const typed = text.trim();
  if (typed === "") {
    return null;
  }
  if (/^[a-z][a-z0-9+.-]*:/i.test(typed) && !/^[^/]+:\d+(\/|$)/.test(typed)) {
    return typed;
  }
  return /^[^\s/]+\.[^\s/]+|^localhost(:\d+)?(\/|$)/i.test(typed) ? `https://${typed}` : null;
}

/** The address bar: the identity of the page (a lock for an encrypted connection, a warning for one that is not) and its address, editable in place. Enter goes there, Escape puts the old address back. */
export function AddressBar({ tab, editable, reason, editRequest, onGo }: { tab: NasWebTab; editable: boolean; reason: string | null; editRequest: number; onGo: (url: string) => Promise<void> }) {
  const identity = identityOf(tab.url);
  const [text, setText] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const editing = text !== null;
  useDismiss({ open: editing, onDismiss: () => setText(null) });
  useEffect(() => {
    if (editing) {
      input.current?.select();
    }
  }, [editing]);
  useEffect(() => setText(null), [tab.id]);
  useEffect(() => {
    if (editRequest > 0 && editable) {
      setText(tab.url);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editRequest]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const url = addressFrom(text ?? "");
    if (url === null) {
      setError("That is not an address");
      return;
    }
    setText(null);
    setError(null);
    await onGo(url);
  };
  const tone = identity.kind === "insecure" ? "var(--due-ink)" : identity.kind === "secure" ? "var(--sage-text)" : "var(--ink-muted)";
  return (
    <form onSubmit={submit} className="web-address ui-trans" data-bare="" data-invalid={error === null ? undefined : ""} data-editing={editing ? "" : undefined}>
      <Tooltip content={identity.words} className="flex-none">
        <span className="flex size-[22px] items-center justify-center" style={{ color: tone }} aria-label={identity.words}>
          <Icon name={identity.kind === "secure" ? "lock" : identity.kind === "insecure" ? "alert" : "globe"} size={14} />
        </span>
      </Tooltip>
      {editing ? (
        <input ref={input} aria-label="Address" value={text} onChange={(event) => { setText(event.target.value); setError(null); }} spellCheck={false} autoComplete="off" autoCapitalize="off" data-selectable className="cinp min-w-0 flex-1 text-[14px] text-ink" />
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
  /** Leaves the page region for the app behind it; the tab stays open in the sidebar. */
  onLeave: () => void;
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

/** Back, forward and reload (stop while loading), the address bar, and on its right the zoom (only while zoomed), the fill key, downloads, the menu and, last, the X that returns to Dadi. A thin bar under it runs while the page loads. */
export function Toolbar({ tab, downloads, blocked, zoom, fillReady, editRequest, onNavigate, onGo, onFit, onFill, onDownloads, onMenu, onLeave }: ToolbarProps) {
  return (
    <div className="relative flex h-11 flex-none items-center gap-0.5 px-2">
      <IconButton icon="back" label="Back" disabled={blocked !== null || !tab.can_back} title={blocked ?? "Back"} onClick={() => onNavigate("back")} />
      <IconButton icon="chevron" label="Forward" disabled={blocked !== null || !tab.can_forward} title={blocked ?? "Forward"} onClick={() => onNavigate("forward")} />
      <IconButton icon={tab.loading ? "close" : "retry"} label={tab.loading ? "Stop loading" : "Reload"} disabled={blocked !== null} title={blocked ?? (tab.loading ? "Stop loading" : "Reload")} onClick={() => onNavigate(tab.loading ? "stop" : "reload")} />
      <AddressBar tab={tab} editable={blocked === null} reason={blocked} editRequest={editRequest} onGo={onGo} />
      {zoom === 1 ? null : (
        <button type="button" aria-label={`Zoom ${Math.round(zoom * 100)} percent: fit to width`} title="Fit to width" onClick={onFit} className="ui-trans ui-hover-fill h-8 flex-none rounded-[8px] px-2 font-numeric text-[12.5px] text-ink-muted outline-none">
          {`${Math.round(zoom * 100)}%`}
        </button>
      )}
      {fillReady ? <IconButton icon="key" label="Fill from Chaavi" onClick={onFill} /> : null}
      {downloads.length === 0 ? null : <DownloadButton downloads={downloads} onOpen={onDownloads} />}
      <IconButton icon="dots" label="Page menu" iconSize={20} className="bg-[var(--hl-hover)] text-ink" onClick={(event) => onMenu(event.currentTarget.getBoundingClientRect())} />
      <IconButton icon="close" label="Back to Dadi" iconSize={16} className="ml-1" onClick={onLeave} />
      {tab.loading ? <span className="web-loadbar" aria-hidden /> : null}
    </div>
  );
}
