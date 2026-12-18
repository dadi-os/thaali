import { useEffect, useRef, useState } from "react";
import { Button } from "../../../shared/ui/Button";
import type { PermissionAsk } from "./store";

const WORDS: Record<string, string> = {
  camera: "use your camera",
  microphone: "use your microphone",
  geolocation: "know your location",
  notifications: "show notifications",
  clipboard: "read your clipboard",
  displaycapture: "share your screen",
};

/** What the page wants, in words. A permission this build has no wording for is named as it came. */
export function permissionWords(permission: string): string {
  return WORDS[permission] ?? `use ${permission}`;
}

/**
 * The strip a page's permission request opens under the toolbar. It sits in the layout, above the page region, so the native page is never drawn over it. The answer is
 * saved for the site in this workspace; Allow reloads the page so the request is made again with the answer in place.
 */
export function PermissionBar({ ask, onAnswer }: { ask: PermissionAsk; onAnswer: (allowed: boolean) => void }) {
  return (
    <div role="alertdialog" aria-label="Site permission" className="flex flex-none items-center gap-3 border-b border-rule px-4 py-2 text-[13px]">
      <span className="min-w-0 flex-1 truncate" data-selectable>
        <strong>{ask.origin.replace(/^https?:\/\//, "")}</strong> wants to {permissionWords(ask.permission)}
      </span>
      <Button tone="quiet" size="md" onClick={() => onAnswer(false)}>
        Block
      </Button>
      <Button tone="fill" size="md" onClick={() => onAnswer(true)}>
        Allow
      </Button>
    </div>
  );
}

/** The strip offered after a page submits a login Chaavi does not hold. Saving sends the password from this device's process straight to Chaavi; it never reaches this screen. */
export function LoginBar({ offer, onSave, onDecline }: { offer: { host: string; username: string }; onSave: () => void; onDecline: () => void }) {
  return (
    <div role="alertdialog" aria-label="Save login" className="flex flex-none items-center gap-3 border-b border-rule px-4 py-2 text-[13px]">
      <span className="min-w-0 flex-1 truncate" data-selectable>
        Save the login for <strong>{offer.host}</strong>
        {offer.username === "" ? "" : ` (${offer.username})`} in Chaavi?
      </span>
      <Button tone="quiet" size="md" onClick={onDecline}>
        Not now
      </Button>
      <Button tone="fill" size="md" onClick={onSave}>
        Save
      </Button>
    </div>
  );
}

/** A page script that counts the visible matches of `query`, ignoring case. The count is of text in the document, the same text `window.find` walks. */
export function countScript(query: string): string {
  return `(()=>{const q=${JSON.stringify(query.toLowerCase())};if(!q)return 0;let n=0;const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT,{acceptNode:(t)=>{const p=t.parentElement;if(!p||/^(SCRIPT|STYLE|NOSCRIPT)$/.test(p.tagName))return NodeFilter.FILTER_REJECT;const s=getComputedStyle(p);return s.display==="none"||s.visibility==="hidden"?NodeFilter.FILTER_REJECT:NodeFilter.FILTER_ACCEPT}});for(let t=w.nextNode();t;t=w.nextNode()){const x=t.nodeValue.toLowerCase();for(let i=x.indexOf(q);i>=0;i=x.indexOf(q,i+q.length))n++}return n})()`;
}

/** The count line: "3 of 12", "No matches", or nothing before a search. */
export function countWords(count: number | null, index: number): string {
  return count === null ? "" : count === 0 ? "No matches" : `${index + 1} of ${count}`;
}

/** Find in the page: Enter goes to the next match, Shift+Enter the previous, Escape closes it. `count` says how many matches the page holds for a query. */
export function FindBar({ onFind, onCount, onClose }: { onFind: (query: string, backwards: boolean) => void; onCount: (query: string) => Promise<number>; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const [count, setCount] = useState<number | null>(null);
  const [index, setIndex] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  const search = async (backwards: boolean) => {
    const total = count ?? (await onCount(query));
    setCount(total);
    setIndex((at) => (total === 0 ? 0 : count === null ? 0 : (at + (backwards ? -1 : 1) + total) % total));
    if (total > 0) {
      onFind(query, backwards);
    }
  };
  return (
    <div role="search" className="flex flex-none items-center gap-2 border-b border-rule px-4 py-1.5">
      <input
        ref={input}
        value={query}
        placeholder="Find in page"
        aria-label="Find in page"
        className="min-w-0 flex-1 bg-transparent text-[13px] outline-none"
        onChange={(event) => {
          setQuery(event.target.value);
          setCount(null);
          setIndex(0);
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            onClose();
          } else if (event.key === "Enter" && query !== "") {
            void search(event.shiftKey);
          }
        }}
      />
      <span aria-live="polite" className="flex-none text-[12px] text-ink-faint">
        {countWords(count, index)}
      </span>
    </div>
  );
}
