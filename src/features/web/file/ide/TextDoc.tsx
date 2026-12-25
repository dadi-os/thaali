import { lazy, Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { nas } from "../../../../shared/api";
import { MarkdownBody } from "../../../../shared/components/Markdown";
import { runMenuAction, useMenuAction } from "../../../../shared/desktop/menu";
import type { ActionList } from "../../../../shared/interaction/actions";
import { failureFacts } from "../../../../shared/states/failure";
import { Button } from "../../../../shared/ui/Button";
import { formatAge } from "../../../../shared/lib/ux/time";
import type { NasFileEntry, NasFsChanged, NasGitHunk } from "../../../../types/nas";
import type { EditorHandle } from "../editor";
import { byWords, comparisonOf, openDoc, type Change } from "../doc";
import type { Surface } from "../dispatch";
import { fsChangeKey } from "../events";
import { boxSource, RenderedBody } from "../FilePreview";
import { statKey } from "../explorer";
import { Loading, Notice } from "../Notice";
import { isFileConflict, readVersion } from "../read";
import { GIT_KEY } from "../git/useGit";
import { Peek } from "../git/Peek";
import { useIde } from "./context";
import { Header } from "./Header";
import { languageLabel } from "../editor/languages";
import { bytesLabel } from "../viewers/useBytes";
import { extensionOf } from "../viewers/kinds";

const NONE: readonly NasGitHunk[] = [];

const Editor = lazy(() => import("../editor"));

/** How long editing must be quiet before the file is saved. */
const AUTOSAVE_MS = 800;

/** Who changed the file last, from the event that said so; a change seen only by reading (the stream was down) is credited to nobody. */
function changeOf(event: NasFsChanged | undefined): Change {
  return event === undefined ? { by: "unknown", at: new Date().toISOString() } : { by: event.by, at: event.at };
}

/** `a helper, 2 min ago` for a change. */
function whenWords(change: Change): string {
  return `${byWords(change.by)}, ${formatAge(change.at, Date.now())} ago`;
}

/** Props of {@link TextDoc}. */
export type TextDocProps = {
  entry: NasFileEntry;
  surface: Extract<Surface, { body: "text" }>;
  /** Whether this is the file the tab was opened at, whose scroll, cursor and mode the box remembers. */
  own: boolean;
};

/** Reads a text file once, with the etag that names those bytes, then shows it in {@link Document}. */
export function TextDoc({ entry, surface, own }: TextDocProps) {
  const read = useQuery({ queryKey: ["nas", "text", entry.path], queryFn: () => readVersion(entry.path), staleTime: Infinity, gcTime: 0, retry: false, refetchOnWindowFocus: false });
  const { session } = useIde();
  if (read.data === undefined) {
    return (
      <>
        <Header path={entry.path} entry={entry} />
        {read.isError ? (
          <Notice tone="error" title="This file didn’t load" detail={failureFacts(read.error).message}>
            <Button tone="sage" size="md" pill onClick={() => void read.refetch()}>
              Retry
            </Button>
          </Notice>
        ) : (
          <Loading label={`Loading ${entry.name}`} />
        )}
      </>
    );
  }
  session.adopt(entry.path, openDoc(read.data));
  return <Document entry={entry} surface={surface} own={own} text={read.data.text} />;
}

/**
 * One text file open for reading and editing. The buffer lives in the editor, the document's state against the box in the session (see `doc.ts`):
 * unsaved edits are never replaced by a change on the box, a clean buffer follows the box live, and a save is refused (never forced) when the file moved on.
 */
function Document({ entry, surface, own, text }: TextDocProps & { text: string }) {
  const { session, saveView, initialView, git } = useIde();
  useSyncExternalStore(session.subscribe, session.snapshot);
  const queryClient = useQueryClient();
  const path = entry.path;
  const doc = session.doc(path)!;
  const editor = useRef<EditorHandle>(null);
  const [snapshot, setSnapshot] = useState(text);
  const [failure, setFailure] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [edits, setEdits] = useState(0);
  const following = useRef(false);
  const comparison = comparisonOf(doc, byWords);
  const [head, setHead] = useState<string | null>(null);
  const [peek, setPeek] = useState<{ hunk: NasGitHunk; top: number; left: number } | null>(null);
  const changed = git?.files.get(path);
  const hunks = useQuery({ queryKey: [...GIT_KEY, "hunks", path], queryFn: ({ signal }) => nas.gitHunks(path, signal), enabled: changed !== undefined && changed !== "deleted", staleTime: Infinity, retry: false });
  const diffing = head !== null || (session.modes.get(path) === "diff" && comparison !== null);
  const showHead = async () => {
    try {
      const original = changed === "added" ? "" : await nas.gitShow(path);
      setSnapshot(editor.current?.text() ?? snapshot);
      setPeek(null);
      setHead(original);
    } catch (error) {
      setFailure(failureFacts(error).message);
    }
  };
  const [preview, setPreview] = useState(false);
  const changeEvent = () => queryClient.getQueryData<NasFsChanged>(fsChangeKey(path));
  const showChanges = () => {
    setSnapshot(editor.current?.text() ?? snapshot);
    session.setMode(path, "diff");
  };
  const keepEditing = () => {
    setHead(null);
    session.setMode(path, "edit");
    setTimeout(() => editor.current?.focus());
  };

  useEffect(() => {
    if (entry.etag === undefined || entry.etag === doc.base.etag || doc.saving || following.current) {
      return;
    }
    const change = changeOf(changeEvent());
    if (doc.dirty) {
      session.send(path, { type: "changed", etag: entry.etag, change });
      return;
    }
    following.current = true;
    readVersion(path)
      .then((next) => {
        editor.current?.replace(next.text);
        setSnapshot(next.text);
        session.send(path, { type: "followed", version: next, change });
      })
      .catch((error: unknown) => setFailure(failureFacts(error).message))
      .finally(() => {
        following.current = false;
      });
    // The stat is the signal: the effect runs when it or the document's base moves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry.etag, doc.base.etag, doc.dirty, doc.saving]);

  const persist = async (target: string, written: string) => {
    const now = session.doc(target);
    if (now === undefined || !now.dirty || now.saving || now.conflict !== null || now.pending !== null) {
      return;
    }
    setFailure(null);
    session.send(target, { type: "saving" });
    try {
      const result = await nas.writeFile(target, written, now.base.etag);
      const stat = queryClient.getQueryData<NasFileEntry>(statKey(target));
      if (stat !== undefined) {
        queryClient.setQueryData<NasFileEntry>(statKey(target), { ...stat, etag: result.etag, size: new Blob([written]).size, modified: new Date().toISOString() });
      }
      session.send(target, { type: "saved", version: { text: written, etag: result.etag } });
      setSavedAt(Date.now());
    } catch (error) {
      if (isFileConflict(error)) {
        await review(target);
      } else {
        session.send(target, { type: "failed" });
        setFailure(failureFacts(error).message);
      }
    }
  };
  const save = () => (editor.current === null ? Promise.resolve() : persist(path, editor.current.text()));
  session.flusher = save;

  useEffect(() => {
    if (!doc.dirty || diffing || doc.saving || doc.conflict !== null || doc.pending !== null || failure !== null) {
      return;
    }
    const wait = setTimeout(() => void save(), AUTOSAVE_MS);
    return () => clearTimeout(wait);
    // Each edit restarts the wait; it fires once the editing has gone quiet.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [edits, doc.dirty, doc.saving, doc.conflict, doc.pending, diffing, failure]);

  useEffect(() => {
    const left = path;
    return () => {
      const held = session.editors.get(left);
      if (held !== undefined) {
        void persist(left, held.doc.toString());
      }
    };
    // Leaving a file saves it: switching files or closing the view never loses an edit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path]);

  const review = async (target: string = path) => {
    try {
      const theirs = await readVersion(target);
      session.send(target, { type: "refused", theirs, change: changeOf(queryClient.getQueryData<NasFsChanged>(fsChangeKey(target))) });
      session.setMode(target, "diff");
    } catch (error) {
      session.send(target, { type: "failed" });
      setFailure(failureFacts(error).message);
    }
  };

  useMenuAction("file.save", () => void save());

  useEffect(() => {
    if (savedAt === null) {
      return;
    }
    const timer = setTimeout(() => setSavedAt(null), 2200);
    return () => clearTimeout(timer);
  }, [savedAt]);

  const status = doc.saving ? "Saving…" : doc.conflict !== null ? "Not saved" : doc.dirty ? (failure !== null ? "Not saved" : "Editing") : savedAt !== null ? "Saved" : doc.followed !== null ? `Changed by ${byWords(doc.followed.change.by)}` : undefined;
  const banner =
    doc.conflict !== null ? (
      <Bar tone="warn" text={`The file changed on the box (by ${byWords(doc.conflict.by)}) so your save was not made. Nothing of yours is lost.`}>
        <Button tone="quiet" size="sm" onClick={showChanges}>
          Show changes
        </Button>
        <Button
          tone="quiet"
          size="sm"
          onClick={() => {
            editor.current?.replace(doc.conflict!.theirs.text);
            session.send(path, { type: "reloaded", version: doc.conflict!.theirs });
            session.setMode(path, "edit");
          }}
        >
          Take theirs
        </Button>
        <Button
          tone="fill"
          size="sm"
          onClick={() => {
            session.send(path, { type: "kept" });
            keepEditing();
          }}
        >
          Keep mine
        </Button>
      </Bar>
    ) : doc.pending !== null ? (
      <Bar tone="warn" text={`Changed on the box by ${whenWords(doc.pending)}. Your unsaved edits are kept as they are.`}>
        <Button tone="fill" size="sm" onClick={() => void review()}>
          Review
        </Button>
      </Bar>
    ) : failure !== null ? (
      <Bar tone="error" text={failure}>
        <Button tone="quiet" size="sm" onClick={() => void save()}>
          Try again
        </Button>
      </Bar>
    ) : null;

  const previews = surface.renders !== "none";
  const extra: ActionList = [
    { id: "doc.find", label: "Find and replace", icon: "search", shortcut: "mod+f", run: () => void runMenuAction("find.open") },
    { id: "doc.goto", label: "Go to line…", shortcut: "ctrl+g", run: () => editor.current?.goToLine() },
    { id: "doc.wrap", label: "Soft wrap", selected: editor.current?.wrapped() ?? false, keepOpen: true, run: () => editor.current?.toggleWrap() },
    ...(previews ? [{ id: "doc.preview", label: "Preview beside the text", icon: "eye" as const, selected: preview, run: () => (setSnapshot(editor.current?.text() ?? snapshot), setPreview(!preview)) }] : []),
    ...(doc.dirty ? [{ id: "doc.save", label: "Save now", icon: "check" as const, shortcut: "mod+s", run: () => void save() }] : []),
    ...(comparison !== null && !diffing ? [{ id: "doc.changes", label: "Show changes", run: showChanges }] : []),
    ...(changed !== undefined && changed !== "deleted" && head === null ? [{ id: "doc.head", label: "Show changes since the last commit", icon: "pulse" as const, run: () => void showHead() }] : []),
  ];
  const source = useMemo(() => boxSource({ ...entry, modified: String(doc.base.etag) }), [entry, doc.base.etag]);

  return (
    <>
      <Header path={path} entry={entry} status={status} facts={`${languageLabel(extensionOf(entry.name))} · ${bytesLabel(entry.size)}`} factsTip={`${(doc.base.text.split("\n").length).toLocaleString()} lines when last saved`} extra={extra} />
      {banner}
      {diffing ? (
        <div className="flex flex-none items-center gap-3 border-b border-rule px-4 py-1.5 text-[12.5px] text-ink-muted">
          <span className="min-w-0 flex-1 truncate">{head !== null ? "Changes since the last commit" : comparison?.label}</span>
          {head !== null ? <Button tone="quiet" size="sm" onClick={keepEditing}>Back to editing</Button> : null}
        </div>
      ) : null}
      <div className="flex min-h-0 flex-1">
        <div className="min-h-0 min-w-0 flex-1">
          <Suspense fallback={<Loading label={`Loading ${entry.name}`} />}>
            <Editor
              handle={editor}
              path={path}
              text={text}
              ext={surface.ext}
              held={session.editors}
              unsaved={doc.dirty}
              base={doc.base.text}
              readOnly={diffing}
              compare={head !== null ? head : diffing ? comparison!.original : null}
              hunks={hunks.data ?? NONE}
              onPeek={(hunk, at) => setPeek(at === null ? null : { hunk, top: at.bottom, left: at.left })}
              viewState={own ? initialView : undefined}
              reveal={session.reveal}
              onDirty={(dirty) => session.send(path, { type: "edited", dirty })}
              onEdit={() => {
                setEdits((count) => count + 1);
                if (preview) {
                  setSnapshot(editor.current?.text() ?? snapshot);
                }
              }}
              onBlur={() => void save()}
              onView={(change) => own && saveView(change)}
            />
          </Suspense>
        </div>
        {peek === null ? null : <Peek hunk={peek.hunk} top={peek.top} left={peek.left} onShow={() => void showHead()} onClose={() => setPeek(null)} />}
        {preview && previews ? (
          <div className="scroll min-h-0 w-1/2 flex-none overflow-auto border-l border-rule">
            {surface.renders === "markdown" ? (
              <div data-selectable className="mx-auto max-w-[760px] px-8 py-8 text-[15px] leading-[1.65] text-ink">
                <MarkdownBody content={snapshot} />
              </div>
            ) : (
              <RenderedBody source={source} kind={surface.kind} />
            )}
          </div>
        ) : null}
      </div>
    </>
  );
}

/** One line under the header that asks something of the person, with its choices at the end. */
function Bar({ tone, text, children }: { tone: "warn" | "error"; text: string; children: React.ReactNode }) {
  return (
    <div role={tone === "error" ? "alert" : "status"} className={`flex flex-none items-center gap-3 border-b border-rule px-4 py-2 text-[13px] ${tone === "error" ? "bg-error-fill text-error" : "bg-[var(--due-fill)] text-ink"}`}>
      <span data-selectable className="min-w-0 flex-1 [overflow-wrap:anywhere]">
        {text}
      </span>
      <span className="flex flex-none items-center gap-2">{children}</span>
    </div>
  );
}
