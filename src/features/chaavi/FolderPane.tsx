import { useEffect, useState, type ReactElement } from "react";
import { useContextActions } from "../../shared/interaction/contextMenu";
import { Button, ButtonGroup, IconButton } from "../../shared/ui/Button";
import { Card } from "../../shared/ui/Card";
import { InlineName } from "../../shared/ui/InlineName";
import { Tree, type TreeRowData } from "../../shared/components/Tree";
import { Icon, type IconName } from "../../shared/ui/Icon";
import { Truncate } from "../../shared/ui/Truncate";
import type { ChaaviFolder, ChaaviItem, ChaaviItemType } from "../../types/chaavi";
import { ITEM_TYPES, TYPE_META, type VaultScope } from "./draft";
import { folderActions } from "./actions";
import { buildFolderTree, joinPath, parentPath, type FolderNode } from "./folders";

/** "New folder", or "New folder 2", 3…: the first that no sibling is called. */
function freeName(taken: readonly string[]): string {
  let name = "New folder";
  for (let n = 2; taken.includes(name); n += 1) {
    name = `New folder ${n}`;
  }
  return name;
}

/** The washed background and halo of a row an item is dragged over, or has just landed on. */
const HOT_STYLE = { background: "var(--sage-active)", boxShadow: "0 0 0 3px var(--sage-faint)" } as const;

/** What the pane is asking the person for in place of a row. */
type FolderEdit = { mode: "create"; parent: string | null } | { mode: "rename"; path: string } | { mode: "delete"; path: string };

type ScopeRowProps = {
  icon: IconName;
  name: string;
  count: number;
  selected: boolean;
  /** The key a dragged item lands on, when the row takes drops. */
  drop?: string;
  /** An item is over the row or has just landed on it. */
  hot?: boolean;
  onClick: () => void;
};

/** One row of the pane: a glyph, a name and how many items it holds; the chosen scope's row is washed in sage. */
function ScopeRow({ icon, name, count, selected, drop, hot = false, onClick }: ScopeRowProps) {
  return (
    <button
      type="button"
      data-drop={drop}
      aria-current={selected ? "true" : "false"}
      onClick={onClick}
      className={`ui-trans ui-hover-fill flex h-10 w-full flex-none items-center gap-2.5 rounded-[12px] px-3 ${selected ? "hl-on font-semibold" : "bg-transparent font-medium"}`}
      style={hot ? HOT_STYLE : undefined}
    >
      <span className={`flex ${selected ? "text-sage-text" : "text-ink-muted"}`}>
        <Icon name={icon} size={16} />
      </span>
      <Truncate text={name} className="min-w-0 flex-1 text-[14px]" />
      <span className="text-[13px] text-ink-muted tabular-nums">{count}</span>
    </button>
  );
}

/** The label above a group of rows. */
function GroupLabel({ children }: { children: string }) {
  return (
    <span className="ui-label px-3 pt-3.5 pb-1.5">
      {children}
    </span>
  );
}

export type FolderPaneProps = {
  /** Every item in the vault, which the counts are of. */
  items: ChaaviItem[];
  folders: ChaaviFolder[];
  scope: VaultScope;
  /** A folder change is in flight. */
  busy: boolean;
  /** The key of the drop target a dragged item is over. */
  hot: string | null;
  onScope: (scope: VaultScope) => void;
  /** Create the folder at this full path; a rejection is said under its name. */
  onCreate: (path: string) => Promise<unknown>;
  /** Move the folder at `from`, with the folders under it, to the path `to`; a rejection is said under its name. */
  onRename: (from: string, to: string) => Promise<unknown>;
  /** Delete the vault folder with this id; folders under it stay. */
  onDelete: (id: string) => void;
};

/**
 * The pane that narrows the list: all items, the favorites, each kind of item, the folder tree (collapse; add a subfolder, rename and
 * delete from its right-click menu) and No folder, every row with its count. A new folder stands in the tree as "New folder" with its name
 * chosen (Escape keeps it) and a rename types over the row, both through the shared InlineName. Favorites, each folder and No folder take a dragged item.
 */
export function FolderPane({ items, folders, scope, busy, hot, onScope, onCreate, onRename, onDelete }: FolderPaneProps) {
  const [editing, setEditing] = useState<FolderEdit | null>(null);
  const [collapsed, setCollapsed] = useState<string[]>([]);
  const [landed, setLanded] = useState<string | null>(null);
  useEffect(() => {
    if (landed === null) {
      return undefined;
    }
    const timer = setTimeout(() => setLanded(null), 1_200);
    return () => clearTimeout(timer);
  }, [landed]);
  /** The name is kept: the field goes and the row it became glows once. */
  const named = (path: string) => {
    setEditing(null);
    setLanded(path);
  };
  const kinds = new Map<ChaaviItemType, number>();
  for (const item of items) {
    kinds.set(item.type, (kinds.get(item.type) ?? 0) + 1);
  }

  const startAdding = (parent: string | null) => {
    setCollapsed((current) => current.filter((path) => path !== parent));
    setEditing({ mode: "create", parent });
  };

  const nameRow = (id: string, depth: number, body: ReactElement): TreeRowData => ({ id, depth, kind: "custom", body });
  /** Why a folder cannot be called `name` beside its siblings under `parent` (`self` is the one being renamed), before Chaavi is asked. */
  const refusal = (parent: string | null, self: string | null) => (name: string) =>
    name.includes("/") ? "A folder name can’t contain a slash; nest it inside another instead." : name !== self && siblingsOf(parent).includes(name) ? `There is already a folder named “${name}” here.` : null;

  const rowsOf = (nodes: FolderNode[], depth: number): TreeRowData[] =>
    nodes.flatMap((node): TreeRowData[] => {
      if (editing?.mode === "delete" && editing.path === node.path && node.id !== null) {
        return [
          nameRow(
            `delete:${node.path}`,
            depth,
            <div className="flex flex-none flex-col gap-2 rounded-[12px] bg-error-fill p-2.5 text-ink">
              <span className="text-[13px] leading-[18px] break-words">
                {`Delete ${node.name}? Its ${node.own} ${node.own === 1 ? "item moves" : "items move"} to No folder${node.children.length > 0 ? "; the folders inside it stay." : "."}`}
              </span>
              <ButtonGroup>
                <Button tone="quiet" size="sm" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
                <Button
                  tone="danger"
                  size="sm"
                  disabled={busy}
                  onClick={() => {
                    setEditing(null);
                    onDelete(node.id!);
                  }}
                >
                  Delete folder
                </Button>
              </ButtonGroup>
            </div>,
          ),
        ];
      }
      const adding = editing?.mode === "create" && editing.parent === node.path;
      const expandable = adding || node.children.length > 0;
      const open = expandable && !collapsed.includes(node.path);
      const here = scope.kind === "folder" && scope.path === node.path;
      return [
        {
          id: node.path,
          depth,
          label:
            editing?.mode === "rename" && editing.path === node.path ? (
              <InlineName
                value={node.name}
                label="Folder name"
                validate={refusal(parentPath(node.path), node.name)}
                onSubmit={(name) => onRename(node.path, joinPath(parentPath(node.path), name)).then(() => named(joinPath(parentPath(node.path), name)))}
                onCancel={() => setEditing(null)}
                className="text-[14px]"
              />
            ) : (
              node.name
            ),
          icon: <Icon name={open ? "folderOpen" : "folder"} size={16} />,
          trailing: node.count,
          expandable,
          open,
          selected: here,
          hot: node.id !== null && hot === `folder:${node.id}`,
        },
        ...(open ? [...(adding ? [createRow(node.path, depth + 1)] : []), ...rowsOf(node.children, depth + 1)] : []),
      ];
    });

  const createRow = (parent: string | null, depth: number): TreeRowData => ({
    id: `new:${parent ?? ""}`,
    depth,
    icon: <Icon name="folder" size={16} />,
    label: (
      <InlineName
        create
        value={freeName(siblingsOf(parent))}
        label="New folder’s name"
        validate={refusal(parent, null)}
        onSubmit={(name) => onCreate(joinPath(parent, name)).then(() => named(joinPath(parent, name)))}
        onCancel={() => setEditing(null)}
        className="text-[14px]"
      />
    ),
  });

  const nodes = buildFolderTree(folders, items);
  const byPath = new Map<string, FolderNode>();
  const index = (list: FolderNode[]) => list.forEach((node) => (byPath.set(node.path, node), index(node.children)));
  index(nodes);
  /** The names of the folders right under `parent` (null: the top level). */
  function siblingsOf(parent: string | null): string[] {
    return (parent === null ? nodes : (byPath.get(parent)?.children ?? [])).map((node) => node.name);
  }
  const rows = [...(editing?.mode === "create" && editing.parent === null ? [createRow(null, 0)] : []), ...rowsOf(nodes, 0)];
  const context = useContextActions((target) => {
    const node = byPath.get(target.closest("[data-tree-id]")?.getAttribute("data-tree-id") ?? "");
    return node === undefined ? [] : folderActions(node.name, node.id !== null, { busy, add: () => startAdding(node.path), rename: () => setEditing({ mode: "rename", path: node.path }), remove: () => setEditing({ mode: "delete", path: node.path }) });
  });

  return (
    <Card className="min-h-0 w-58 flex-none p-2">
      <div className="scroll flex min-h-0 flex-1 flex-col gap-0.5">
        <ScopeRow icon="grid" name="All items" count={items.length} selected={scope.kind === "all"} onClick={() => onScope({ kind: "all" })} />
        <ScopeRow icon="star" name="Favorites" count={items.filter((item) => item.favorite).length} selected={scope.kind === "favorites"} drop="favorites" hot={hot === "favorites"} onClick={() => onScope({ kind: "favorites" })} />
        <GroupLabel>Types</GroupLabel>
        {ITEM_TYPES.filter((type) => kinds.has(type)).map((type) => (
          <ScopeRow key={type} icon={TYPE_META[type].icon} name={TYPE_META[type].many} count={kinds.get(type)!} selected={scope.kind === "type" && scope.type === type} onClick={() => onScope({ kind: "type", type })} />
        ))}
        <div className="flex flex-none items-center justify-between pr-1">
          <GroupLabel>Folders</GroupLabel>
          <IconButton icon="plus" label="New folder" size={32} iconSize={13} disabled={busy || undefined} onClick={() => startAdding(null)} />
        </div>
        <Tree
          label="Folders"
          rows={rows}
          rowHeight={40}
          containerProps={context}
          rowProps={(row) => ({ "data-drop": byPath.get(row.id)?.id == null ? undefined : `folder:${byPath.get(row.id)!.id}`, className: row.id === landed ? "landed" : undefined })}
          onActivate={(id) => byPath.has(id) && onScope({ kind: "folder", path: id })}
          onToggle={(id, open) => setCollapsed((current) => (open ? current.filter((path) => path !== id) : [...current, id]))}
        />
        <ScopeRow icon="folder" name="No folder" count={items.filter((item) => item.folderId === null).length} selected={scope.kind === "none"} drop="none" hot={hot === "none"} onClick={() => onScope({ kind: "none" })} />
        <span className="flex-none px-3 pt-3 pb-1 text-[12px] leading-[17px] text-ink-muted">Drag an item onto a folder to move it, or onto Favorites to star it.</span>
      </div>
    </Card>
  );
}
