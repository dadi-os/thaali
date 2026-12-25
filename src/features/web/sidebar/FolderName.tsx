import { useEffect, useRef } from "react";
import { focusApp } from "../../../shared/desktop/browser";
import { onPageDown } from "../local/store";

/** The folder's name as a field, selected so typing replaces it. Enter or leaving it keeps what was typed, Escape keeps the old name; it takes the keyboard the way the new workspace's field does. */
export function FolderName({ name, onName }: { name: string; onName: (name: string | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const settled = useRef(false);
  const settle = (value: string | null) => {
    if (!settled.current) {
      settled.current = true;
      onName(value);
    }
  };
  useEffect(() => {
    let current = true;
    const leave = () => settle(input.current?.value ?? null);
    window.addEventListener("blur", leave);
    const stop = onPageDown(leave);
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
      window.removeEventListener("blur", leave);
      stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <input
      ref={input}
      type="text"
      defaultValue={name}
      autoComplete="off"
      spellCheck={false}
      maxLength={80}
      aria-label="Folder name"
      onClick={(event) => event.stopPropagation()}
      onBlur={(event) => settle(event.currentTarget.value)}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.key === "Enter") {
          event.preventDefault();
          settle(event.currentTarget.value);
        } else if (event.key === "Escape") {
          event.preventDefault();
          settle(null);
        }
      }}
      className="pointer-events-auto relative z-10 -mx-1 min-w-0 flex-1 rounded-[6px] bg-[var(--hl-press)] px-1 text-[13.5px] font-medium text-ink outline-none"
      data-selectable
    />
  );
}
