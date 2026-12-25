import { useQuery } from "@tanstack/react-query";
import { chaavi, isMeshOnline } from "../../shared/api";
import { CHAAVI_FOLDERS_KEY, CHAAVI_HEALTH_KEY, CHAAVI_ITEMS_KEY } from "../../shared/api/chaavi";
import { Icon } from "../../shared/ui/Icon";
import { Skeleton } from "../../shared/ui/Skeleton";
import { FooterPill, FooterStrip, FOOTER_STRIP_HEIGHT, Meter } from "../../shared/components/Module";
import { Tree, treeRows, type TreeNode } from "../../shared/components/Tree";
import { useConnection } from "../../shared/hooks/useConnection";
import { useModuleState } from "../../shared/hooks/useModuleState";
import type { ChaaviFolder, ChaaviItem, ChaaviItemType } from "../../types/chaavi";
import { tileNotice } from "../home/notice";
import { Tile, type TileGeometry } from "../home/Tile";
import { ITEM_TYPES, TYPE_META } from "./draft";
import { buildFolderTree, type FolderNode } from "./folders";

const FOLDER_ROW = 28;

type BodyProps = {
  items: ChaaviItem[];
  folders: ChaaviFolder[];
  geometry: TileGeometry;
};

/** The folders as tree nodes, leaving out those that hold nothing; the bar of each top-level folder is measured against the fullest. */
function nodesOf(folders: FolderNode[], widest: number, top = true): TreeNode[] {
  return folders
    .filter((node) => node.count > 0)
    .map((node) => ({
      id: node.path,
      label: node.name,
      icon: <Icon name="folder" size={14} />,
      muted: !top,
      trailing: (
        <>
          <Meter percent={(node.count / widest) * 100} width={56} />
          <span className="min-w-[3ch] text-right">{node.count}</span>
        </>
      ),
      children: nodesOf(node.children, widest, false),
    }));
}

/** The folder tree with subfolders indented under their parent, over a footer of what the vault holds by kind (a distinct glyph and a count each) that scrolls sideways. */
function Body({ items, folders, geometry }: BodyProps) {
  const types = new Map<ChaaviItemType, number>();
  for (const item of items) {
    types.set(item.type, (types.get(item.type) ?? 0) + 1);
  }
  const tree = buildFolderTree(folders, items);
  const rows = treeRows(nodesOf(tree, Math.max(...tree.map((node) => node.count), 1)), () => true);
  const room = Math.max(1, Math.floor((geometry.bh - FOOTER_STRIP_HEIGHT - 24) / FOLDER_ROW));
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
      <Tree inert chevrons={false} label="Folders" rows={rows.slice(0, room)} />
      <div className="flex-1" />
      <FooterStrip>
        {ITEM_TYPES.filter((type) => types.has(type)).map((type) => {
          const count = types.get(type)!;
          const name = count === 1 ? TYPE_META[type].one : TYPE_META[type].many;
          return (
            <FooterPill key={type} tone="muted" title={`${count} ${name}`}>
              <Icon name={TYPE_META[type].icon} size={14} />
              <span className="font-semibold text-ink tabular-nums">{count}</span>
              <span>{name}</span>
            </FooterPill>
          );
        })}
      </FooterStrip>
    </div>
  );
}

/** Home's Chaavi tile: what the vault holds by kind and the folders it is filed in. */
export function ChaaviTile({ order }: { order: number }) {
  const { state: connection } = useConnection();
  const connected = isMeshOnline(connection);
  const health = useQuery({ queryKey: CHAAVI_HEALTH_KEY, queryFn: () => chaavi.getHealth(), enabled: connected });
  const open = health.data?.vault === "ready";
  const items = useQuery({ queryKey: CHAAVI_ITEMS_KEY, queryFn: () => chaavi.listItems(), enabled: connected && open });
  const folders = useQuery({ queryKey: CHAAVI_FOLDERS_KEY, queryFn: () => chaavi.listFolders(), enabled: connected && open });
  const healthState = useModuleState(health, () => false);
  const itemsState = useModuleState(items, (answer) => answer.items.length === 0);
  const foldersState = useModuleState(folders, () => false);
  const failed = [healthState, itemsState, foldersState].find((state) => state.kind === "error" || state.kind === "module-offline");
  const state = failed ?? itemsState;
  const retry = () => void [health, items, folders].find((query) => query.isError)?.refetch();
  const unconfigured = health.data?.vault === "unconfigured";
  const ready = state.kind === "ready" && foldersState.kind === "ready";
  const answer = state.kind === "ready" ? state.data.items : [];
  return (
    <Tile
      area="chaavi"
      title="Chaavi"
      to="/chaavi"
      order={order}
      summary={ready && answer.length > 0 ? `${answer.length} items` : undefined}
      loading={!unconfigured && (state.kind === "loading" || (state.kind === "ready" && foldersState.kind === "loading"))}
      notice={
        unconfigured
          ? { kind: "empty", title: "Vault unconfigured", detail: "On the box, run dadi keys set CHAAVI_EMAIL and CHAAVI_PASSWORD" }
          : tileNotice(state, { name: "Chaavi", request: "GET /v1/items", empty: ["The vault is empty", "Logins and notes appear here once you add them."] }, retry)
      }
      skeleton={() => (
        <div className="flex min-w-0 flex-1 flex-col justify-between gap-3">
          <div className="flex items-center gap-4">
            {Array.from({ length: 3 }, (_, i) => (
              <Skeleton key={i} width={64 + i * 12} height={16} />
            ))}
          </div>
          <div className="flex flex-col gap-3">
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="flex items-center gap-3">
                <Skeleton width="42%" height={16} />
                <div className="flex-1" />
                <Skeleton width={56} height={6} />
                <Skeleton width={16} height={16} />
              </div>
            ))}
          </div>
        </div>
      )}
    >
      {(g) => <Body items={answer} folders={foldersState.kind === "ready" ? foldersState.data.folders : []} geometry={g} />}
    </Tile>
  );
}
