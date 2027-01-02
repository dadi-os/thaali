import { useEffect, useRef, useState } from "react";

const WORDS: Record<string, string> = {
  camera: "use your camera",
  microphone: "use your microphone",
  geolocation: "know your location",
  notifications: "show notifications",
  clipboardread: "read your clipboard",
  displaycapture: "share your screen",
  windowmanagement: "see all your screens",
  keyboardlock: "take every key you press",
  pointerlock: "hold your pointer",
  midi: "use your MIDI devices",
  sensors: "use motion sensors",
  localfonts: "see your fonts",
  automaticdownloads: "download several files",
  filesystemaccess: "change files you choose",
  mediakeysystemaccess: "play protected video",
  idledetection: "know when you are away",
  storageaccess: "use its cookies here",
  identityprovider: "sign you in",
  localnetwork: "reach devices on your network",
  protocolhandler: "open its own kind of link",
};

/** What the page wants, in words. A permission this build has no wording for is named as it came. */
export function permissionWords(permission: string): string {
  return WORDS[permission] ?? `use ${permission}`;
}

/** Everything one request asks for, as one phrase: "use your camera and microphone", "know your location and show notifications". */
export function requestWords(permissions: string[]): string {
  const call = permissions.includes("camera") && permissions.includes("microphone");
  const words = [...(call ? ["use your camera and microphone"] : []), ...permissions.filter((name) => !call || (name !== "camera" && name !== "microphone")).map(permissionWords)];
  return words.length <= 1 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;
}

/** Where the operating system's own switch for a device is, for when it refuses the app what a page was allowed. */
export function systemRefusal(permission: string): { title: string; body: string } {
  const device = permission === "camera" ? "camera" : "microphone";
  return { title: `Dadi may not use the ${device}`, body: `Allow Dadi under System Settings, Privacy & Security, ${device === "camera" ? "Camera" : "Microphone"}, then ask the page again.` };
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
