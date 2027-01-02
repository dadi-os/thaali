import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { nas } from "../../../../shared/api";
import { MarkdownBody } from "../../../../shared/components/Markdown";
import { runMenuAction, useMenuAction } from "../../../../shared/desktop/menu";
import type { ActionList } from "../../../../shared/interaction/actions";
import { failureFacts } from "../../../../shared/states/failure";
import { Button } from "../../../../shared/ui/Button";
import { formatAge } from "../../../../shared/lib/ux/time";
import type { NasCodePosition, NasCodeTarget, NasFileEntry, NasFileView, NasFsChanged, NasGitHunk } from "../../../../types/nas";
import type { EditorHandle } from "../editor";
import { byWords, comparisonOf, openDoc, type Change } from "../doc";
import type { Surface } from "../dispatch";
import { fsChangeKey } from "../events";
import { RenderedBody, textSource } from "../FilePreview";
import { pageDocument } from "../viewers/page";
import { statKey } from "../explorer";
import { Loading, Notice } from "../Notice";
import { isFileConflict, readVersion } from "../read";
import { GIT_KEY } from "../git/useGit";
import { Peek, type Peeked } from "../git/Peek";
import type { HoverAnswer } from "../editor/hover";
import { languageOf, serverOf, useCodeLanguages } from "../languages";
import { useOpenFile } from "../useOpenFile";
import { ApiError } from "../../../../shared/api/errors";
import { logLine } from "../../../../shared/lib/log";
import { chosenLines, hunkStaging, revertEdit } from "../git/patch";
import { gitWords } from "../git/status";
import { useIde } from "./context";
import { Header } from "./Header";
import { bytesLabel } from "../viewers/useBytes";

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
  const openFile = useOpenFile();
  const code = useCodeLanguages();
  const language = code == null ? null : languageOf(code.languages, entry.path);
  const server = code == null || language === null ? null : serverOf(code.servers, language.id, entry.path);
  useSyncExternalStore(session.subscribe, session.snapshot);
  const queryClient = useQueryClient();
  const path = entry.path;
  const doc = session.doc(path)!;
  const editor = useRef<EditorHandle>(null);
  // What the rendered view draws: the buffer as it stood when that view was last turned to, or was changed under it.
  const [snapshot, setSnapshot] = useState(() => session.editors.get(path)?.doc.toString() ?? text);
  const [failure, setFailure] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const [edits, setEdits] = useState(0);
  const following = useRef(false);
  const comparison = comparisonOf(doc, byWords);
  const [head, setHead] = useState<string | null>(null);
  const [peek, setPeek] = useState<Peeked | null>(null);
  const [acting, setActing] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const changed = git?.files.get(path);
  const hunks = useQuery({ queryKey: [...GIT_KEY, "hunks", path], queryFn: ({ signal }) => nas.gitHunks(path, signal), enabled: changed !== undefined && changed !== "deleted", staleTime: Infinity, retry: false });
  // What of the file is staged is asked only while a change is being looked at; git_changed reads it again. Null from a box without staging.
  const staging = useQuery({ queryKey: [...GIT_KEY, "staging", path], queryFn: ({ signal }) => nas.gitStaging(path, signal), enabled: peek !== null, staleTime: Infinity, retry: false });
  const diffing = head !== null || (session.modes.get(path) === "diff" && comparison !== null);
  const closePeek = () => {
    setPeek(null);
    setRefusal(null);
  };
  /** Stages a patch of the looked-at change, or takes it back out of what is staged. The panel stays, now saying what is staged. */
  const stage = async (patch: string, reverse: boolean) => {
    const rev = staging.data?.rev;
    if (rev === undefined) {
      return;
    }
    setActing(true);
    setRefusal(null);
    try {
      queryClient.setQueryData([...GIT_KEY, "staging", path], await nas.gitStage(path, rev, patch, reverse));
      void queryClient.invalidateQueries({ queryKey: [...GIT_KEY, "status"] });
    } catch (error) {
      setRefusal(gitWords(error));
      void queryClient.invalidateQueries({ queryKey: [...GIT_KEY, "staging", path] });
    } finally {
      setActing(false);
    }
  };
  /** Puts the looked-at change (or its chosen lines) back as the last commit had it. It is an edit like any other: undo takes it back and it is saved as edits are. */
  const revert = async () => {
    if (peek === null) {
      return;
    }
    const { hunk, chosen } = peek;
    const count = hunk.old_count ?? hunk.removed?.length ?? 0;
    setActing(true);
    setRefusal(null);
    try {
      // A long stretch comes with only its first removed lines; the rest is read from the last commit.
      const before = hunk.kind === "added" || hunk.removed?.length === count ? (hunk.removed ?? []) : (await nas.gitShow(path)).split("\n").slice(hunk.old_start - 1, hunk.old_start - 1 + count);
      const edit = revertEdit(hunk, before, chosen ?? undefined);
      editor.current?.replaceLines(edit.from, edit.count, edit.insert);
      closePeek();
      editor.current?.focus();
    } catch (error) {
      setRefusal(gitWords(error));
    } finally {
      setActing(false);
    }
  };
  const showHead = async () => {
    try {
      const original = changed === "added" ? "" : await nas.gitShow(path);
      setSnapshot(editor.current?.text() ?? snapshot);
      closePeek();
      setHead(original);
    } catch (error) {
      setFailure(failureFacts(error).message);
    }
  };
  const previews = surface.renders !== "none";
  const view = previews ? session.viewOf(path) : "edit";
  const rendered = view === "view" && !diffing;
  const [everRendered, setEverRendered] = useState(rendered);
  const codeBox = useRef<HTMLDivElement>(null);
  const renderedBox = useRef<HTMLDivElement>(null);
  const carried = useRef<number | null>(null);
  const scrollerOf = (which: NasFileView) => (which === "edit" ? (codeBox.current?.querySelector<HTMLElement>(".cm-scroller") ?? null) : renderedBox.current);
  /** Turns to the other view, which takes the whole stage; it opens as far down as the one left was. The buffer, its undo history and its unsaved edits stay as they are. */
  const showView = (next: NasFileView) => {
    const from = scrollerOf(view);
    carried.current = from === null || from.scrollHeight <= from.clientHeight ? null : from.scrollTop / (from.scrollHeight - from.clientHeight);
    session.setView(path, next);
    if (next === "edit") {
      setTimeout(() => editor.current?.focus());
    }
  };
  useLayoutEffect(() => {
    if (rendered) {
      setSnapshot((held) => editor.current?.text() ?? held);
      setEverRendered(true);
    }
  }, [rendered]);
  useEffect(() => {
    const share = carried.current;
    carried.current = null;
    if (share === null) {
      return undefined;
    }
    const frame = requestAnimationFrame(() => {
      const to = scrollerOf(rendered ? "view" : "edit");
      if (to !== null) {
        to.scrollTop = share * (to.scrollHeight - to.clientHeight);
      }
    });
    return () => cancelAnimationFrame(frame);
    // Only a turn made here carries the place across.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rendered]);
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
      // The gutter's marks are of the saved file: they are read again now, ahead of the box's git_changed.
      void queryClient.invalidateQueries({ queryKey: [...GIT_KEY, "hunks", target] });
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

  /** What the box's language server says of a place in the file. It knows the file as it is saved, so edits are saved first and nothing is asked while they cannot be. */
  const hover = async (line: number, character: number): Promise<HoverAnswer> => {
    if (session.doc(path)?.dirty) {
      await save();
      if (session.doc(path)?.dirty) {
        return null;
      }
    }
    try {
      return await nas.codeHover(path, line, character);
    } catch (error) {
      logLine("warn", `code hover ${path}: ${String(error)}`, "code_hover_failed");
      // A server that did not start or answer is worth a quiet line where the answer would be; anything else (the file just went) is not.
      return error instanceof ApiError && (error.status === 503 || error.status === 504) ? { trouble: failureFacts(error).message } : null;
    }
  };

  /** Goes where a symbol is defined: the place the hover already named, else what the box says of `place`. In this file the editor scrolls there; another file opens as a tab at that line. */
  const define = async (place: NasCodePosition, known?: NasCodeTarget) => {
    let target = known;
    if (target === undefined) {
      if (session.doc(path)?.dirty) {
        await save();
        if (session.doc(path)?.dirty) {
          return;
        }
      }
      try {
        target = (await nas.codeDefinition(path, place.line, place.character)).targets[0];
      } catch (error) {
        logLine("warn", `code definition ${path}: ${String(error)}`, "code_definition_failed");
        return;
      }
    }
    if (target === undefined) {
      return;
    }
    const line = target.range.start.line + 1;
    if (target.path === path) {
      session.look(path, { line, col: target.range.start.character + 1 });
    } else {
      void openFile(target.path, false, { line: { from: line, to: line } });
    }
  };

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

  const extra: ActionList = [
    ...(previews && !diffing
      ? [
          { id: "doc.view.rendered", label: "Rendered", icon: "eye" as const, selected: rendered, run: () => showView("view") },
          { id: "doc.view.code", label: "Code", icon: "code" as const, selected: !rendered, run: () => showView("edit") },
        ]
      : []),
    ...(rendered
      ? []
      : [
          { id: "doc.find", label: "Find and replace", icon: "search" as const, quick: true, shortcut: "mod+f", run: () => void runMenuAction("find.open") },
          { id: "doc.goto", label: "Go to line…", icon: "target" as const, shortcut: "ctrl+g", run: () => editor.current?.goToLine() },
          { id: "doc.wrap", label: "Soft wrap", icon: "wrap" as const, selected: editor.current?.wrapped() ?? false, keepOpen: true, run: () => editor.current?.toggleWrap() },
        ]),
    ...(doc.dirty ? [{ id: "doc.save", label: "Save now", icon: "check" as const, shortcut: "mod+s", run: () => void save() }] : []),
    ...(comparison !== null && !diffing ? [{ id: "doc.changes", label: "Show changes", icon: "list" as const, run: showChanges }] : []),
    ...(changed !== undefined && changed !== "deleted" && head === null ? [{ id: "doc.head", label: "Show uncommitted changes", icon: "pulse" as const, run: () => void showHead() }] : []),
  ];
  const stamp = useRef(0);
  const source = useMemo(() => textSource(entry, snapshot, (stamp.current += 1)), [entry, snapshot]);

  return (
    <>
      <Header path={path} entry={entry} status={status} facts={bytesLabel(entry.size)} extra={extra} />
      {banner}
      {diffing ? (
        <div className="flex flex-none items-center gap-3 border-b border-rule px-4 py-1.5 text-[12.5px] text-ink-muted">
          <span className="min-w-0 flex-1 truncate">{head !== null ? "Changes since the last commit" : comparison?.label}</span>
          {head !== null ? <Button tone="quiet" size="sm" onClick={keepEditing}>Back to editing</Button> : null}
        </div>
      ) : null}
      {/* One view at a time, each the whole stage. The editor stays mounted under the rendered view, out of sight and out of reach, so the buffer, its saves and a helper's change carry on; each view keeps its own scroll. */}
      <div className="relative min-h-0 flex-1">
        <div ref={codeBox} inert={rendered} aria-hidden={rendered} className="absolute inset-0 flex flex-col" style={rendered ? { visibility: "hidden" } : undefined}>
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
              onHover={language !== null && !diffing ? hover : null}
              onDefine={language !== null && !diffing ? (place, known) => void define(place, known) : null}
              server={language === null ? null : { name: language.name, state: server === null || server.state === "stopped" ? "idle" : server.state, ...(server?.reason === undefined ? {} : { reason: server.reason }) }}
              onPeek={(hunk, at, now, selection) => (setRefusal(null), setPeek(at === null ? null : { hunk, now, top: at.bottom, left: at.left, chosen: chosenLines(hunk, selection) }))}
              viewState={own ? initialView : undefined}
              reveal={session.reveal}
              onDirty={(dirty) => session.send(path, { type: "edited", dirty })}
              onEdit={() => setEdits((count) => count + 1)}
              onBlur={() => void save()}
              onView={(change) => own && saveView(change)}
            />
          </Suspense>
        </div>
        {everRendered ? (
          <div ref={renderedBox} inert={!rendered} aria-hidden={!rendered} data-rendered={surface.renders} className="scroll absolute inset-0 overflow-auto" style={rendered ? undefined : { visibility: "hidden" }}>
            {surface.renders === "markdown" ? (
              <div data-selectable className="mx-auto max-w-[760px] px-8 py-8 text-[15px] leading-[1.65] text-ink">
                <MarkdownBody content={snapshot} />
              </div>
            ) : surface.renders === "page" ? (
              <iframe title={entry.name} sandbox="" srcDoc={pageDocument(snapshot)} className="block size-full border-0 bg-white" />
            ) : (
              <RenderedBody source={source} kind={surface.kind} />
            )}
          </div>
        ) : null}
      </div>
      <Peek
        peek={peek}
        actions={{
          ext: surface.ext,
          // While edits wait to be saved the lines git knows are not the buffer's, so nothing is offered until they are.
          staging: peek === null || doc.dirty || staging.data == null ? null : hunkStaging(staging.data, peek.hunk, peek.chosen ?? undefined),
          onStage: (patch, reverse) => void stage(patch, reverse),
          onRevert: () => void revert(),
          busy: acting || doc.dirty,
          failure: refusal,
        }}
        onShow={() => void showHead()}
        onClose={closePeek}
      />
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
