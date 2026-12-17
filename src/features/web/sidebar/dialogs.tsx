import { useEffect, useState, type FormEvent } from "react";
import { ConfirmDialog } from "../../../shared/overlay/ConfirmDialog";
import { Dialog } from "../../../shared/overlay/Dialog";
import { Button, ButtonGroup } from "../../../shared/ui/Button";
import { Icon } from "../../../shared/ui/Icon";
import { TextField } from "../../../shared/ui/Field";
import { Truncate } from "../../../shared/ui/Truncate";
import { failureWords } from "../data/useWebActions";
import type { NasWebTab, NasWebTree, NasWebWorkspace } from "../../../types/nas";
import { favoritesLost } from "../tips";
import { tabHost, tabName, workspacesOf } from "../tree";

/** What the field dialog is asking for. */
export type FieldAsk = { title: string; label: string; initial: string; confirm: string; submit: (value: string) => Promise<unknown>; placeholder?: string };

/** One field, one verb: the name of a new workspace, a rename, or the address of a new tab. It stays open with the reason when Nas refuses. */
export function FieldDialog({ ask, onClose }: { ask: FieldAsk | null; onClose: () => void }) {
  const [value, setValue] = useState("");
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    setValue(ask?.initial ?? "");
    setPending(false);
    setError(null);
  }, [ask]);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (ask === null || pending) return;
    setPending(true);
    setError(null);
    try {
      await ask.submit(value.trim());
      onClose();
    } catch (failure) {
      setError(failureWords(failure));
      setPending(false);
    }
  };
  return (
    <Dialog scoped={false} open={ask !== null} onClose={onClose} title={ask?.title ?? ""} locked={pending}>
      <form onSubmit={submit} style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <TextField label={ask?.label} value={value} onChange={setValue} autoFocus placeholder={ask?.placeholder} invalid={error !== null} disabled={pending} data-selectable />
        {error === null ? null : (
          <span role="alert" data-selectable style={{ fontSize: 13, color: "var(--error)", lineHeight: "18px", overflowWrap: "anywhere" }}>
            {error}
          </span>
        )}
        <ButtonGroup justify="flex-end">
          <Button tone="quiet" size="xl" disabled={pending} onClick={onClose}>
            Cancel
          </Button>
          <Button tone="fill" size="xl" type="submit" disabled={pending || value.trim() === ""}>
            {ask?.confirm ?? ""}
          </Button>
        </ButtonGroup>
      </form>
    </Dialog>
  );
}

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? "" : "s"}`;

/** The sentence that names the favorites a delete takes with it: "Its 2 favorites go with it: Inbox and Canvas."; empty when it takes none. */
function favoritesSentence(tree: NasWebTree, workspaces: readonly string[], owner: string): string {
  const lost = favoritesLost(tree, workspaces);
  if (lost.length === 0) {
    return "";
  }
  const names = lost.slice(0, 4).map(tabName);
  const listed = lost.length > 4 ? `${names.join(", ")} and ${lost.length - 4} more` : names.length > 1 ? `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}` : names[0]!;
  return `${owner} ${plural(lost.length, "favorite")} go${lost.length === 1 ? "es" : ""} with it: ${listed}. `;
}

/** What deleting a workspace names that is lost, from the tree as it stands: its tabs, its sign-ins and profile, and the favorites that live in it. */
export function deleteWords(tree: NasWebTree, workspace: NasWebWorkspace): { title: string; detail: string; confirm: string } {
  const tabs = tree.tabs.filter((tab) => tab.workspace_id === workspace.id).length;
  return {
    title: `Delete ${workspace.name}?`,
    detail: `${tabs === 0 ? "It has no tabs open" : `Its ${plural(tabs, "tab")} will close`}, and its cookies, sign-ins and saved profile are erased from the box. ${favoritesSentence(tree, [workspace.id], "Its")}This cannot be undone.`,
    confirm: "Delete workspace",
  };
}

/** The destructive confirmation for a workspace: names what is lost, waits for Nas, and keeps the reason if Nas refuses. */
export function DeleteDialog({ tree, ask, onClose, onDelete }: { tree: NasWebTree; ask: NasWebWorkspace | null; onClose: () => void; onDelete: (workspace: NasWebWorkspace) => Promise<unknown> }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kept, setKept] = useState(ask);
  useEffect(() => {
    if (ask !== null) setKept(ask);
    setPending(false);
    setError(null);
  }, [ask]);
  const words = kept === null ? { title: "", detail: "", confirm: "" } : deleteWords(tree, kept);
  return (
    <ConfirmDialog
      scoped={false}
      open={ask !== null}
      title={words.title}
      detail={words.detail}
      confirmLabel={words.confirm}
      pending={pending}
      error={error}
      onCancel={onClose}
      onConfirm={async () => {
        if (ask === null) return;
        setPending(true);
        setError(null);
        try {
          await onDelete(ask);
          onClose();
        } catch (failure) {
          setError(failureWords(failure));
          setPending(false);
        }
      }}
    />
  );
}

/** The tab being moved, and the workspace chosen so far. */
export type MoveAsk = { tab: NasWebTab; to?: string };

/**
 * Choose which of the user's workspaces a tab goes to. A tab moved to another workspace is reopened there, so the dialog says in plain words, before the confirm button, that
 * the page will be signed out and loses its form data and back history.
 */
export function MoveDialog({ tree, ask, onClose, onMove }: { tree: NasWebTree; ask: MoveAsk | null; onClose: () => void; onMove: (tab: NasWebTab, to: string) => Promise<unknown> }) {
  const [to, setTo] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [kept, setKept] = useState(ask);
  useEffect(() => {
    if (ask !== null) setKept(ask);
    setTo(ask?.to ?? null);
    setPending(false);
    setError(null);
  }, [ask]);
  const tab = kept?.tab ?? null;
  const options = tab === null ? [] : workspacesOf(tree).filter((workspace) => workspace.id !== tab.workspace_id);
  const title = "Move to which workspace?";
  return (
    <Dialog scoped={false} open={ask !== null} onClose={onClose} title={title} locked={pending} width={420}>
      <div className="scroll flex max-h-[260px] flex-col gap-1" role="radiogroup" aria-label={title}>
        {options.map((option) => (
          <button
            key={option.id}
            type="button"
            role="radio"
            aria-checked={to === option.id}
            disabled={pending}
            onClick={() => setTo(option.id)}
            className={`ui-trans ui-hover-fill flex h-10 w-full min-w-0 items-center gap-3 rounded-[12px] px-3 text-left ${to === option.id ? "hl-on" : ""}`}
          >
            <Truncate text={option.name} className="min-w-0 flex-1 text-[14px] font-medium" />
            {to === option.id ? <Icon name="check" size={15} /> : null}
          </button>
        ))}
      </div>
      <div className="flex items-start gap-2.5 rounded-[12px] bg-sage-fill p-3 text-[13px] leading-[19px] text-ink-muted">
        <Icon name="alert" size={15} style={{ marginTop: 2 }} />
        <span>
          {tab === null
            ? ""
            : `It reopens in the other workspace, which has its own profile: you will be signed out of ${tabHost(tab)}, and the page loses its form data and back history.${tab.favorite ? " It stays a favorite, and the tile now opens that workspace's profile." : ""}`}
        </span>
      </div>
      {error === null ? null : (
        <span role="alert" data-selectable style={{ fontSize: 13, color: "var(--error)", lineHeight: "18px", overflowWrap: "anywhere" }}>
          {error}
        </span>
      )}
      <ButtonGroup justify="flex-end">
        <Button tone="quiet" size="xl" disabled={pending} onClick={onClose}>
          Cancel
        </Button>
        <Button
          tone="fill"
          size="xl"
          disabled={pending || to === null}
          onClick={async () => {
            if (tab === null || to === null) return;
            setPending(true);
            setError(null);
            try {
              await onMove(tab, to);
              onClose();
            } catch (failure) {
              setError(failureWords(failure));
              setPending(false);
            }
          }}
        >
          Move and reopen
        </Button>
      </ButtonGroup>
    </Dialog>
  );
}
