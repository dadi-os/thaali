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

/** Find in the page: Enter goes to the next match, Shift+Enter the previous, Escape closes it. */
export function FindBar({ onFind, onClose }: { onFind: (query: string, backwards: boolean) => void; onClose: () => void }) {
  const [query, setQuery] = useState("");
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);
  return (
    <div role="search" className="flex flex-none items-center gap-2 border-b border-rule px-4 py-1.5">
      <input
        ref={input}
        value={query}
        placeholder="Find in page"
        aria-label="Find in page"
        className="min-w-0 flex-1 bg-transparent text-[13px] outline-none"
        onChange={(event) => setQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            onClose();
          } else if (event.key === "Enter" && query !== "") {
            onFind(query, event.shiftKey);
          }
        }}
      />
    </div>
  );
}
