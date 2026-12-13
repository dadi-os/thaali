import { AnimatePresence, motion } from "motion/react";
import { useContextActions } from "../../shared/interaction/contextMenu";
import type { ActionList } from "../../shared/interaction/actions";
import { RISE } from "../../shared/motion";
import { Card } from "../../shared/ui/Card";
import { Icon } from "../../shared/ui/Icon";
import { StateView } from "../../shared/states/ModuleState";
import { Truncate } from "../../shared/ui/Truncate";
import { Segmented } from "../../shared/ui/Segmented";
import type { PointerEvent as ReactPointerEvent } from "react";
import type { ChaaviItem, ChaaviItemType } from "../../types/chaavi";
import { glyphFit } from "../../shared/lib/agentIcon/glyphFit";
import { itemSubtitle, TYPE_META } from "./draft";
import { isStale, usedExact, usedShort, type ListOrder } from "./usage";

const ORDERS = [
  { value: "name", label: "Name" },
  { value: "recent", label: "Recent" },
  { value: "idle", label: "Idle" },
] as const;

export type ItemTileProps = {
  type: ChaaviItemType;
  /** Width and height in px. */
  size: number;
};

/** An item's icon by its type, in a soft rounded tile: the glyph is fitted to the middle of the tile with the same inset on every side, as an agent's avatar is. */
export function ItemTile({ type, size }: ItemTileProps) {
  const name = TYPE_META[type].icon;
  const glyph = Math.round((size * 0.8) / 2) * 2;
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size, borderRadius: Math.round((size * 0.36) / 2) * 2, background: "var(--sage-active)", color: "var(--sage-text)", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}
    >
      <Icon name={name} size={glyph} fit={glyphFit(name)} />
    </span>
  );
}

export type DragGhostProps = {
  /** The name of the dragged item. */
  name: string;
  type: ChaaviItemType;
  /** Where the pointer is in the page, in px. */
  x: number;
  y: number;
};

/** The lifted copy of a dragged item, at the pointer. */
export function DragGhost({ name, type, x, y }: DragGhostProps) {
  return (
    <div style={{ position: "absolute", left: x, top: y, display: "flex", alignItems: "center", gap: 10, padding: "6px 14px 6px 6px", borderRadius: 12, background: "var(--bone)", border: "1px solid var(--glass-border)", boxShadow: "var(--shadow-deep)", pointerEvents: "none", zIndex: 40, transform: "translate(-18px, -18px)" }}>
      <ItemTile type={type} size={30} />
      <Truncate text={name} style={{ fontSize: 14, fontWeight: 600, maxWidth: 180 }} />
    </div>
  );
}

/** The pointer handlers that make a row draggable. */
export type RowDragHandlers = {
  onPointerDown: (event: ReactPointerEvent<HTMLElement>, item: ChaaviItem) => void;
  onPointerMove: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerUp: (event: ReactPointerEvent<HTMLElement>) => void;
  onPointerCancel: () => void;
};

type ItemRowProps = {
  item: ChaaviItem;
  selected: boolean;
  /** The row is being dragged, so it shows lifted out. */
  dragging: boolean;
  drag: RowDragHandlers;
  actions: (item: ChaaviItem) => ActionList;
  onSelect: (id: string) => void;
  /** The current time in ms, for ages. */
  now: number;
};

/** One item of the list: its mark, name and public line, a star, passkey and one-time code glyph where it has them; draggable onto a folder, with the item's menu on right click. */
function ItemRow({ item, selected, dragging, drag, actions, onSelect, now }: ItemRowProps) {
  const context = useContextActions(() => actions(item));
  return (
    <motion.div layout="position" {...RISE} {...context}>
      <button
        type="button"
        className="ui-trans ui-hover-fill"
        aria-current={selected ? "true" : "false"}
        onPointerDown={(event) => drag.onPointerDown(event, item)}
        onPointerMove={drag.onPointerMove}
        onPointerUp={drag.onPointerUp}
        onPointerCancel={drag.onPointerCancel}
        onClick={(event) => {
          if (event.detail === 0) {
            onSelect(item.id);
          }
        }}
        style={{ display: "flex", alignItems: "center", gap: 12, width: "100%", height: 56, padding: "0 10px", borderRadius: 12, background: selected ? "var(--sage-active)" : "transparent", cursor: "grab", touchAction: "none", ...(dragging ? { opacity: 0.35, scale: 0.97 } : {}) }}
      >
        <ItemTile type={item.type} size={36} />
        <div style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0, gap: 2 }}>
          <Truncate text={item.name} style={{ fontSize: 15, fontWeight: 600 }} />
          <Truncate text={itemSubtitle(item)} style={{ fontSize: 13, color: "var(--ink-muted)" }} />
        </div>
        <div style={{ display: "flex", alignItems: "center", gap: 6, color: "var(--ink-muted)", flex: "none" }}>
          <span title={item.lastUsed ? `Last used ${usedExact(item.lastUsed)}` : "Never used"} className="text-[12px] tabular-nums" style={{ color: isStale(item, now) ? "var(--ink-faint)" : "var(--ink-muted)" }}>
            {usedShort(item, now)}
          </span>
          {item.favorite ? (
            <span style={{ color: "var(--clay)", display: "flex" }}>
              <Icon name="star" size={14} />
            </span>
          ) : null}
          {item.type === "login" && item.login.passkeys.length > 0 ? <Icon name="key" size={14} /> : null}
          {item.type === "login" && item.login.hasTotp ? <Icon name="clock" size={14} /> : null}
        </div>
      </button>
    </motion.div>
  );
}

export type ItemListProps = {
  /** The items to list, in the order to show them. */
  items: ChaaviItem[];
  selectedId: string | null;
  query: string;
  /** What the search box holds is why an empty list is empty. */
  onQuery: (query: string) => void;
  onSelect: (id: string) => void;
  /** The row being dragged, which shows lifted out. */
  draggingId: string | null;
  drag: RowDragHandlers;
  /** What a right click on a row offers. */
  actions: (item: ChaaviItem) => ActionList;
  /** How the list is ordered. */
  order: ListOrder;
  onOrder: (order: ListOrder) => void;
  /** The current time in ms, for ages. */
  now: number;
  /** The card's width in px. */
  width: number;
};

/** The search box over the scrolling list of items: a mark, the name and one public line each, the time since its last use, and a star, passkey and one-time code glyph where the item has them. */
export function ItemList({ items, selectedId, query, onQuery, onSelect, draggingId, drag, actions, order, onOrder, now, width }: ItemListProps) {
  return (
    <Card style={{ width, flex: "none", minHeight: 0 }}>
      <div style={{ padding: "12px 12px 8px", flex: "none" }}>
        <label className="search-field">
          <Icon name="search" size={15} />
          <input
            type="search"
            className="sfi"
            placeholder="Search items"
            aria-label="Search items"
            value={query}
            onChange={(event) => onQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "Escape") {
                onQuery("");
              } else if (event.key === "Enter" && items.length === 1) {
                onSelect(items[0]!.id);
              }
            }}
          />
        </label>
        <div style={{ marginTop: 8 }}>
          <Segmented size="sm" label="Order items" options={ORDERS} value={order} onChange={onOrder} />
        </div>
      </div>
      <div className="scroll" style={{ flex: 1, minHeight: 0, padding: "0 8px 8px" }}>
        {items.length === 0 ? (
          <StateView kind="empty" title="No matches" detail="Nothing in the vault fits that." dense />
        ) : (
          <AnimatePresence initial={false}>
            {items.map((item) => (
              <ItemRow key={item.id} item={item} selected={item.id === selectedId} dragging={item.id === draggingId} drag={drag} actions={actions} onSelect={onSelect} now={now} />
            ))}
          </AnimatePresence>
        )}
      </div>
    </Card>
  );
}
