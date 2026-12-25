import { recordUndo } from "../contexts/undo";
import { useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { PageHeader } from "../shared/layout/shell/PageHeader";
import { itemActions } from "../features/chaavi/actions";
import { draftFromItem, emptyDraft, createBody, inScope, searchItems, updateBody, type ItemDraft, type VaultScope } from "../features/chaavi/draft";
import { dropChange, useItemDrag, type DropTarget } from "../features/chaavi/drag";
import { FolderPane } from "../features/chaavi/FolderPane";
import { isWithin, subtreeRenames } from "../features/chaavi/folders";
import { ItemDetail } from "../features/chaavi/ItemDetail";
import { DragGhost, ItemList } from "../features/chaavi/ItemList";
import { orderItems } from "../features/chaavi/usage";
import { ItemForm } from "../features/chaavi/ItemForm";
import { chaavi, isMeshOnline } from "../shared/api";
import { CHAAVI_FOLDERS_KEY, CHAAVI_HEALTH_KEY, CHAAVI_ITEMS_KEY } from "../shared/api/chaavi";
import { Button } from "../shared/ui/Button";
import { Card } from "../shared/ui/Card";
import { StaleBanner, StateView } from "../shared/states/ModuleState";
import { Skeleton } from "../shared/ui/Skeleton";
import { useConnection } from "../shared/hooks/useConnection";
import { useModuleState } from "../shared/hooks/useModuleState";
import { Page } from "../shared/layout/Page";
import { failureProps } from "../shared/lib/ux/moduleState";
import { formatRelative } from "../shared/lib/ux/time";
import { pushToast } from "../contexts/toasts";
import { failureFacts } from "../shared/states/failure";
import type { ChaaviFolder, ChaaviItem, ChaaviUpdateItem } from "../types/chaavi";

/** The page is narrower than this before the folder pane goes and the list and the open item share it. */
const FOLDER_PANE_FROM = 800;

/** The page is at least this wide before the list takes 400 px instead of 300. */
const WIDE_LIST_FROM = 1500;

/** The page is narrower than this before the list stands over the open item instead of beside it. */
const SIDE_BY_SIDE_FROM = 640;

/** How long a sheet or dialog takes to leave, in ms. */

/** What is open over the page. */
type Overlay = { kind: "create"; draft: ItemDraft } | { kind: "edit"; item: ChaaviItem };

/** The page while the vault answers: cards of the loaded page's widths and row heights, so nothing shifts when it arrives. */
function Loading({ narrow, wide }: { narrow: boolean; wide: boolean }) {
  const list = (width: number) => (
    <Card style={{ width, flex: "none", minHeight: 0 }}>
      <div style={{ padding: "12px 12px 8px", flex: "none" }}>
        <Skeleton width="100%" height={40} radius={12} />
      </div>
      <div style={{ flex: 1, minHeight: 0, padding: "0 8px 8px" }}>
        {Array.from({ length: 7 }, (_, i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", gap: 12, height: 56, padding: "0 10px" }}>
            <Skeleton width={36} height={36} radius={11} />
            <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
              <Skeleton width={100 + ((i * 23) % 50)} height={14} />
              <Skeleton width={150} height={11} />
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
  const detail = (
    <Card style={{ flex: 1, minWidth: 0, minHeight: 0, padding: 0 }}>
      <div style={{ display: "flex", alignItems: "center", gap: 14, padding: "20px 22px 14px", flex: "none" }}>
        <Skeleton width={52} height={52} radius={16} />
        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <Skeleton width={180} height={22} />
          <Skeleton width={120} height={12} />
        </div>
      </div>
      <div style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0, padding: "0 22px 22px", gap: 10 }}>
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} width="100%" height={56} radius={14} />
        ))}
      </div>
    </Card>
  );
  if (narrow) {
    return (
      <div style={{ display: "flex", alignItems: "stretch", flex: 1, minWidth: 0, gap: 12, minHeight: 0 }}>
        {list(300)}
        {detail}
      </div>
    );
  }
  return (
    <div style={{ display: "flex", alignItems: "stretch", flex: 1, minWidth: 0, gap: 14, minHeight: 0 }}>
      <Card style={{ width: 232, flex: "none", padding: 8, gap: 2, minHeight: 0 }}>
        {Array.from({ length: 9 }, (_, i) => (
          <div key={i} style={{ display: "flex", alignItems: "center", height: 38, padding: "0 12px", gap: 10 }}>
            <Skeleton width={15} height={15} radius={4} />
            <Skeleton width={`${40 + ((i * 17) % 30)}%`} height={14} />
            <Skeleton width={14} height={13} style={{ marginLeft: "auto" }} />
          </div>
        ))}
      </Card>
      {list(wide ? 400 : 300)}
      {detail}
    </div>
  );
}

/**
 * The Chaavi page: the vault as a folder pane, a searchable list of items and the open item. Chaavi is the vault (a Vaultwarden fork that
 * also serves /v1); the Bitwarden extension fills the browser. `?item=` names the item to open on. A new or edited item is a sheet from
 * the right edge and a delete asks twice in place; a failure of either toasts through the app's mutation cache. Secrets are asked for only when shown or copied.
 */
export function ChaaviPage() {
  const { state: connection } = useConnection();
  const connected = isMeshOnline(connection);
  const queryClient = useQueryClient();
  const [params] = useSearchParams();
  const page = useRef<HTMLDivElement>(null);
  const [pickedId, setPickedId] = useState<string | null>(params.get("item"));
  const [scope, setScope] = useState<VaultScope>({ kind: "all" });
  const [query, setQuery] = useState("");
  const [overlay, setOverlay] = useState<Overlay | null>(null);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const health = useQuery({ queryKey: CHAAVI_HEALTH_KEY, queryFn: () => chaavi.getHealth(), enabled: connected });
  const open = health.data?.vault === "ready";
  const itemsQuery = useQuery({ queryKey: CHAAVI_ITEMS_KEY, queryFn: () => chaavi.listItems(), enabled: connected && open });
  const foldersQuery = useQuery({ queryKey: CHAAVI_FOLDERS_KEY, queryFn: () => chaavi.listFolders(), enabled: connected && open });
  const healthState = useModuleState(health, () => false);
  const itemsState = useModuleState(itemsQuery, (answer) => answer.items.length === 0);
  const foldersState = useModuleState(foldersQuery, () => false);
  const failed = [healthState, itemsState, foldersState].find((state) => state.kind === "error" || state.kind === "module-offline");
  const state = failed ?? itemsState;
  const retry = () => void [health, itemsQuery, foldersQuery].find((query_) => query_.isError)?.refetch();
  const unconfigured = health.data?.vault === "unconfigured";

  const items = itemsState.kind === "ready" ? itemsState.data.items : [];
  const folders = foldersState.kind === "ready" ? foldersState.data.folders : [];
  const activeScope: VaultScope = scope.kind === "folder" && !folders.some((folder) => isWithin(folder.name, scope.path)) ? { kind: "all" } : scope;
  const listed = useMemo(
    () => orderItems(searchItems(items, query).filter((item) => inScope(item, activeScope, folders))),
    [items, query, activeScope, folders],
  );
  const selected = listed.find((item) => item.id === pickedId) ?? listed[0] ?? null;

  const invalidate = () => Promise.all([queryClient.invalidateQueries({ queryKey: CHAAVI_ITEMS_KEY }), queryClient.invalidateQueries({ queryKey: CHAAVI_FOLDERS_KEY })]);

  const close = () => setOverlay(null);

  const patch = useMutation({
    mutationFn: (input: { id: string; body: ChaaviUpdateItem }) => chaavi.updateItem(input.id, input.body),
    onMutate: async (input) => {
      await queryClient.cancelQueries({ queryKey: CHAAVI_ITEMS_KEY });
      const previous = queryClient.getQueryData<{ items: ChaaviItem[] }>(CHAAVI_ITEMS_KEY);
      queryClient.setQueryData<{ items: ChaaviItem[] }>(CHAAVI_ITEMS_KEY, (current) =>
        current === undefined
          ? current
          : { items: current.items.map((item) => (item.id === input.id ? { ...item, favorite: input.body.favorite ?? item.favorite, folderId: input.body.folderId === undefined ? item.folderId : input.body.folderId } : item)) },
      );
      return { previous };
    },
    onError: (_err, _input, context) => {
      if (context?.previous) {
        queryClient.setQueryData(CHAAVI_ITEMS_KEY, context.previous);
      }
    },
    onSettled: () => void invalidate(),
  });

  const save = useMutation({
    mutationFn: (input: { mode: "create"; draft: ItemDraft } | { mode: "edit"; item: ChaaviItem; draft: ItemDraft }) => {
      if (input.mode === "create") {
        return chaavi.createItem(createBody(input.draft));
      }
      const body = updateBody(input.item, input.draft);
      return body === null ? Promise.resolve(input.item) : chaavi.updateItem(input.item.id, body);
    },
    onSuccess: async (item) => {
      await invalidate();
      setPickedId(item.id);
      close();
    },
  });

  const folderOp = useMutation({
    meta: { inline: true },
    mutationFn: (input: { op: "create"; path: string } | { op: "rename"; from: string; to: string } | { op: "delete"; id: string }): Promise<unknown> => {
      if (input.op === "create") {
        return chaavi.createFolder(input.path);
      }
      if (input.op === "rename") {
        return Promise.all(subtreeRenames(folders, input.from, input.to).map((entry) => chaavi.renameFolder(entry.id, entry.name)));
      }
      return chaavi.deleteFolder(input.id);
    },
    onSettled: () => invalidate(),
  });

  /** Stars or files an item, taken back by Cmd+Z. */
  const change = (item: ChaaviItem, body: ChaaviUpdateItem) => {
    const before: ChaaviUpdateItem = body.favorite === undefined ? { folderId: item.folderId } : { favorite: item.favorite };
    const forget = recordUndo({
      label: body.favorite === undefined ? `move ${item.name}` : `${body.favorite ? "star" : "unstar"} ${item.name}`,
      undo: () => chaavi.updateItem(item.id, before).finally(invalidate),
    });
    patch.mutate({ id: item.id, body }, { onError: forget });
  };

  const drag = useItemDrag({
    container: page,
    onSelect: setPickedId,
    onDrop: (item: ChaaviItem, target: DropTarget) => {
      const moved = dropChange(item, target);
      if (moved !== null) {
        change(item, moved);
      }
    },
  });

  /** Deletes an item once its menu row or trash button has asked in place; Chaavi keeps it in its trash, out of reach of this app. */
  const remove = useMutation({
    mutationFn: (id: string) => chaavi.deleteItem(id),
    onSuccess: async () => {
      await invalidate();
      setPickedId(null);
    },
  });

  const ready = state.kind === "ready";
  const canAdd = ready || state.kind === "empty";

  // A new or edited item takes the page's body until it is saved or left.
  const form =
    overlay?.kind === "create" || overlay?.kind === "edit" ? (
      <ItemForm
        key={overlay.kind === "edit" ? `edit-${overlay.item.id}` : "create"}
        mode={overlay.kind}
        initial={overlay.kind === "create" ? overlay.draft : draftFromItem(overlay.item)}
        itemId={overlay.kind === "edit" ? overlay.item.id : null}
        folders={folders}
        pending={save.isPending}
        onClose={close}
        onSubmit={(draft) => save.mutate(overlay.kind === "create" ? { mode: "create", draft } : { mode: "edit", item: overlay.item, draft })}
      />
    ) : null;

  const itemMenu = (item: ChaaviItem) =>
    itemActions(item, {
      edit: () => setOverlay({ kind: "edit", item }),
      toggleFavorite: () => change(item, { favorite: !item.favorite }),
      remove: () => remove.mutate(item.id),
    });

  const renderBody = (width: number) => {
    const narrow = width < FOLDER_PANE_FROM;
    const stacked = width < SIDE_BY_SIDE_FROM;
    const wideList = width >= WIDE_LIST_FROM;
    let body;
    if (form !== null) {
      body = form;
    } else if (unconfigured) {
      body = (
        <Card style={{ flex: 1, minWidth: 0 }}>
          <StateView kind="empty" title="Vault unconfigured" detail="On the box, run dadi keys set CHAAVI_EMAIL and CHAAVI_PASSWORD" />
        </Card>
      );
    } else if (state.kind === "loading" || (state.kind === "ready" && foldersState.kind === "loading")) {
      body = <Loading narrow={narrow} wide={wideList} />;
    } else if (state.kind === "offline") {
      body = (
        <Card style={{ flex: 1, minWidth: 0 }}>
          <StateView kind="offline" title="dadi is unreachable" detail="Waiting for the mesh to reconnect" />
        </Card>
      );
    } else if (state.kind === "module-offline") {
      body = (
        <Card style={{ flex: 1, minWidth: 0 }}>
          <StateView kind="module-offline" title="Chaavi isn’t answering" detail="The vault service is down. Your other modules still work." service={`${state.error.service}.dadi`} status={state.error.status} onRetry={retry} />
        </Card>
      );
    } else if (state.kind === "error") {
      body = (
        <Card style={{ flex: 1, minWidth: 0 }}>
          <StateView kind="error" title="Chaavi failed to answer" {...failureProps(state.error)} onRetry={retry} />
        </Card>
      );
    } else if (state.kind === "empty") {
      body = (
        <Card style={{ flex: 1, minWidth: 0 }}>
          <StateView kind="empty" title="The vault is empty" detail="Create your first login or secure note." />
        </Card>
      );
    } else {
      const list = <ItemList items={listed} selectedId={selected?.id ?? null} query={query} onQuery={setQuery} onSelect={setPickedId} draggingId={drag.draggingId} drag={drag.handlers} actions={itemMenu} now={now} width={stacked ? null : wideList ? 400 : 300} />;
      const detail =
        selected === null ? (
          <Card style={{ flex: 1, minWidth: 0 }}>
            <StateView kind="empty" title="No item open" detail="Nothing in the list to open." />
          </Card>
        ) : (
          <ItemDetail
            key={selected.id}
            item={selected}
            folders={folders}
            busy={patch.isPending || remove.isPending}
            onEdit={() => setOverlay({ kind: "edit", item: selected })}
            onToggleFavorite={() => change(selected, { favorite: !selected.favorite })}
            onDelete={() => remove.mutate(selected.id)}
            onScope={setScope}
            now={now}
          />
        );
      body = stacked ? (
        <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-3">
          <div className="flex min-h-0 flex-[2_1_0]">{list}</div>
          <div className="flex min-h-0 flex-[3_1_0]">{detail}</div>
        </div>
      ) : narrow ? (
        <div style={{ display: "flex", alignItems: "stretch", flex: 1, minWidth: 0, gap: 12, minHeight: 0 }}>
          {list}
          {detail}
        </div>
      ) : (
        <div style={{ display: "flex", alignItems: "stretch", flex: 1, minWidth: 0, gap: 14, minHeight: 0 }}>
          <FolderPane
            items={items}
            folders={folders}
            scope={activeScope}
            busy={folderOp.isPending}
            hot={drag.hot}
            onScope={setScope}
            onCreate={async (path) => {
              const made = (await folderOp.mutateAsync({ op: "create", path })) as ChaaviFolder;
              recordUndo({ label: `make ${path}`, undo: () => chaavi.deleteFolder(made.id).finally(invalidate) });
            }}
            onRename={(from, to) => {
              if (activeScope.kind === "folder" && isWithin(activeScope.path, from)) {
                setScope({ kind: "folder", path: to + activeScope.path.slice(from.length) });
              }
              const names = subtreeRenames(folders, from, to).map(({ id }) => ({ id, name: folders.find((folder) => folder.id === id)!.name }));
              const forget = recordUndo({ label: "rename the folder", undo: () => Promise.all(names.map(({ id, name }) => chaavi.renameFolder(id, name))).finally(invalidate) });
              return folderOp.mutateAsync({ op: "rename", from, to }).catch((failure: unknown) => {
                forget();
                throw failure;
              });
            }}
            onDelete={(id) => folderOp.mutateAsync({ op: "delete", id }).catch((failure: unknown) => pushToast({ key: `chaavi-folder-delete:${id}`, tone: "error", title: "Couldn’t delete the folder", body: failureFacts(failure).message }))}
          />
          {list}
          {detail}
        </div>
      );
    }
    return body;
  };

  return (
    <Page name="chaavi" ref={page}>
      {(room) => (
        <>
          <PageHeader
            title="Chaavi"
            meta={ready ? `${items.length} items` : undefined}
            trailing={
              canAdd && form === null ? (
                <Button tone="fill" size="lg" icon="plus" onClick={() => setOverlay({ kind: "create", draft: emptyDraft("login", activeScope.kind === "folder" ? (folders.find((folder) => folder.name === activeScope.path)?.id ?? null) : null) })}>
                  New item
                </Button>
              ) : undefined
            }
          />
          {ready && state.stale !== null && connection === "connected" ? <StaleBanner text={`Showing what Chaavi reported ${formatRelative(new Date(state.stale.since).toISOString())}`} onRetry={retry} /> : null}
          {renderBody(room.width)}
          {drag.ghost === null ? null : <DragGhost name={drag.ghost.item.name} type={drag.ghost.item.type} x={drag.ghost.x} y={drag.ghost.y} />}
        </>
      )}
    </Page>
  );
}
