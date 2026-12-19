import { useEffect, useRef, useState } from "react";
import { Icon } from "../../../shared/ui/Icon";
import { Truncate } from "../../../shared/ui/Truncate";
import { onChipKey } from "../../../shared/desktop/overlay";
import type { NasWebFillItem } from "../../../types/nas";

/** The most logins the suggestion beside a field lists; the rest are one click away in the Chaavi button. */
export const CHIP_LIMIT = 4;

/** The logins the suggestion offers: this site's own first, then siblings of the same registrable domain. */
export function chipItems(items: NasWebFillItem[]): NasWebFillItem[] {
  const rank = { exact: 0, parent: 1, other: 2 } as const;
  return items
    .filter((item) => item.type === "login" && item.match !== "other")
    .sort((a, b) => rank[a.match] - rank[b.match])
    .slice(0, CHIP_LIMIT);
}

/** Moves the highlight by one key; `null` for a key that does not move it. */
export function moveHighlight(at: number, key: string, count: number): number | null {
  if (count === 0) {
    return null;
  }
  if (key === "down") {
    return at < 0 ? 0 : (at + 1) % count;
  }
  return key === "up" ? (at <= 0 ? count - 1 : at - 1) : null;
}

/**
 * The suggestion beside a sign-in field. It never holds focus: the page keeps the keyboard, and the arrow keys, Enter and Escape pressed in its
 * field arrive here as events. Nothing is highlighted until an arrow is pressed, so a plain Enter still submits the page's own form.
 */
export function ChipList({ items, onChoose }: { items: NasWebFillItem[]; onChoose: (item: NasWebFillItem) => void }) {
  const [at, setAt] = useState(-1);
  const current = useRef(-1);
  useEffect(() => {
    const stop = onChipKey((key) => {
      if (key === "enter") {
        const item = items[current.current];
        if (item !== undefined) {
          onChoose(item);
        }
        return;
      }
      const next = moveHighlight(current.current, key, items.length);
      if (next !== null) {
        current.current = next;
        setAt(next);
      }
    });
    return () => void stop.then((off) => off());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items]);
  return (
    <div role="listbox" aria-label="Chaavi logins for this site" className="floating menu-panel" style={{ width: 280 }}>
      {items.map((item, index) => (
        <button key={item.id} type="button" role="option" aria-selected={index === at} tabIndex={-1} data-active={index === at ? "" : undefined} onMouseDown={(event) => event.preventDefault()} onClick={() => onChoose(item)} className="web-row ui-trans ui-hover-fill outline-none data-[active]:bg-sage-fill" style={{ height: 44 }}>
          <span className="flex size-7 flex-none items-center justify-center rounded-[9px] bg-sage-fill text-sage-text">
            <Icon name="key" size={14} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <Truncate text={item.name} className="text-[13px] font-medium text-ink" />
            {item.username === undefined ? null : <Truncate text={item.username} className="text-[12px] text-ink-muted" />}
          </span>
        </button>
      ))}
    </div>
  );
}
