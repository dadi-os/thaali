import { lazy, Suspense, useEffect, useReducer, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { nas } from "../../../shared/api";
import { RenderedBody } from "../../../shared/components/Files/FilePreview";
import { boxSource } from "../../../shared/components/Files/FilePreview";
import { MarkdownBody } from "../../../shared/components/Markdown";
import { statKey } from "../../../shared/components/Files/Explorer";
import { useShortcut } from "../../../shared/interaction/shortcuts";
import { failureFacts } from "../../../shared/states/failure";
import { Button } from "../../../shared/ui/Button";
import { Segmented } from "../../../shared/ui/Segmented";
import { formatAge } from "../../../shared/lib/ux/time";
import type { NasFileEntry, NasFsChanged, NasWebTab, NasWebViewState } from "../../../types/nas";
import { byWords, comparisonOf, openDoc, stepDoc, type Change, type Version } from "./doc";
import type { Surface } from "./dispatch";
import { fsChangeKey } from "./events";
import { FileFrame } from "./FileFrame";
import { Loading, Notice } from "./Notice";
import { isFileConflict, readVersion } from "./read";
import { readViewState, useViewStateSaver } from "./viewState";
import type { EditorHandle } from "./editor";

const Editor = lazy(() => import("./editor"));

type Mode = NonNullable<NasWebViewState["mode"]>;

/** Who changed the file last, from the event that said so; a change seen only by reading (the stream was down) is credited to nobody. */
function changeOf(event: NasFsChanged | undefined): Change {
  return event === undefined ? { by: "unknown", at: new Date().toISOString() } : { by: event.by, at: event.at };
}

/** `a helper, 2 min ago` for a change. */
function whenWords(change: Change): string {
  return `${byWords(change.by)}, ${formatAge(change.at, Date.now())} ago`;
}

/** Props of {@link TextFile}. */
export type TextFileProps = {
  tab: NasWebTab;
  entry: NasFileEntry;
  surface: Extract<Surface, { body: "text" }>;
};

/** Reads a text file once, with the etag that names those bytes, and hands it to {@link TextBuffer}. */
export function TextFile({ tab, entry, surface }: TextFileProps) {
  const read = useQuery({ queryKey: ["nas", "text", entry.path], queryFn: () => readVersion(entry.path), staleTime: Infinity, gcTime: 0, retry: false, refetchOnWindowFocus: false });
  return read.data === undefined ? (
    <FileFrame tab={tab} entry={entry}>
      {read.isError ? (
        <Notice tone="error" title="This file didn’t load" detail={failureFacts(read.error).message}>
          <Button tone="sage" size="md" pill onClick={() => void read.refetch()}>
            Retry
          </Button>
        </Notice>
      ) : (
        <Loading label={`Loading ${entry.name}`} />
      )}
    </FileFrame>
  ) : (
    <TextBuffer key={entry.path} tab={tab} entry={entry} surface={surface} version={read.data} />
  );
}

type TextBufferProps = TextFileProps & { version: Version };

/**
 * One text file open for reading and editing. The buffer lives in the editor; this holds the document's state against the box (see `doc.ts`):
 * unsaved edits are never replaced by a change on the box, a clean buffer follows the box live, and a save is refused (never forced) when the file moved on.
 */
function TextBuffer({ tab, entry, surface, version }: TextBufferProps) {
  const queryClient = useQueryClient();
  const [doc, dispatch] = useReducer(stepDoc, version, openDoc);
  const editor = useRef<EditorHandle>(null);
  const saveView = useViewStateSaver(tab.id);
  const [initialView] = useState(() => readViewState(tab));
  const [mode, setMode] = useState<Mode>(initialView?.mode ?? "view");
  const [snapshot, setSnapshot] = useState(version.text);
  const [failure, setFailure] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);
  const following = useRef(false);

  const changeEvent = () => queryClient.getQueryData<NasFsChanged>(fsChangeKey(entry.path));
  const comparison = comparisonOf(doc, byWords);
  const diffing = mode === "diff" && comparison !== null;
  const rendered = surface.renders !== "none" && mode === "view";
  const take = (next: Mode) => {
    setSnapshot(editor.current?.text() ?? snapshot);
    setMode(next);
    saveView({ mode: next });
    if (next === "edit") {
      setTimeout(() => editor.current?.focus());
    }
  };

  useEffect(() => {
    if (entry.etag === undefined || entry.etag === doc.base.etag || doc.saving || following.current) {
      return;
    }
    const change = changeOf(changeEvent());
    if (doc.dirty) {
      dispatch({ type: "changed", etag: entry.etag, change });
      return;
    }
    following.current = true;
    readVersion(entry.path)
      .then((next) => {
        editor.current?.replace(next.text);
        setSnapshot(next.text);
        dispatch({ type: "followed", version: next, change });
      })
      .catch((error: unknown) => setFailure(failureFacts(error).message))
      .finally(() => {
        following.current = false;
      });
    // The stat is the signal: the effect runs when it or the document's base moves.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entry.etag, doc.base.etag, doc.dirty, doc.saving]);

  const save = async () => {
    if (!doc.dirty || doc.saving || doc.conflict !== null) {
      return;
    }
    const text = editor.current?.text() ?? snapshot;
    setFailure(null);
    dispatch({ type: "saving" });
    try {
      const written = await nas.writeFile(entry.path, text, doc.base.etag);
      queryClient.setQueryData<NasFileEntry>(statKey(entry.path), { ...entry, etag: written.etag, size: new Blob([text]).size, modified: new Date().toISOString() });
      dispatch({ type: "saved", version: { text, etag: written.etag } });
      setSavedAt(Date.now());
    } catch (error) {
      if (isFileConflict(error)) {
        await review();
      } else {
        dispatch({ type: "failed" });
        setFailure(failureFacts(error).message);
      }
    }
  };

  const review = async () => {
    try {
      const theirs = await readVersion(entry.path);
      dispatch({ type: "refused", theirs, change: changeOf(changeEvent()) });
      setMode("diff");
    } catch (error) {
      dispatch({ type: "failed" });
      setFailure(failureFacts(error).message);
    }
  };

  useShortcut("mod+e", () => take(mode === "view" ? "edit" : "view"));

  useEffect(() => {
    if (savedAt === null) {
      return;
    }
    const timer = setTimeout(() => setSavedAt(null), 2200);
    return () => clearTimeout(timer);
  }, [savedAt]);

  const status = doc.saving ? "Saving…" : doc.conflict !== null ? "Not saved" : doc.dirty ? "Unsaved" : savedAt !== null ? "Saved" : doc.followed !== null ? `Changed by ${byWords(doc.followed.change.by)}` : undefined;

  const banner =
    doc.conflict !== null ? (
      <Bar tone="warn" text={`The file changed on the box (by ${byWords(doc.conflict.by)}) so your save was not made. Nothing of yours is lost.`}>
        <Button tone="quiet" size="sm" onClick={() => take("diff")}>
          Show changes
        </Button>
        <Button
          tone="quiet"
          size="sm"
          onClick={() => {
            editor.current?.replace(doc.conflict!.theirs.text);
            dispatch({ type: "reloaded", version: doc.conflict!.theirs });
            setMode("view");
          }}
        >
          Take theirs
        </Button>
        <Button tone="fill" size="sm" onClick={() => {
            dispatch({ type: "kept" });
            take("edit");
          }}>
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

  const modes: Array<{ value: Mode; label: string }> = [
    { value: "view", label: "View" },
    { value: "edit", label: "Edit" },
    ...(comparison === null ? [] : [{ value: "diff" as const, label: "Changes" }]),
  ];

  return (
    <FileFrame
      tab={tab}
      entry={entry}
      status={status}
      banner={banner}
      controls={<Segmented options={modes} value={diffing || mode !== "diff" ? mode : "view"} onChange={take} label="Mode" size="sm" />}
    >
      {diffing ? <div className="flex-none border-b border-rule px-4 py-1.5 text-[12.5px] text-ink-muted">{comparison.label}</div> : null}
      {rendered ? (
        <div className="scroll min-h-0 flex-1 overflow-auto">
          {surface.renders === "markdown" ? (
            <div data-selectable className="mx-auto max-w-[760px] px-8 py-8 text-[15px] leading-[1.65] text-ink">
              <MarkdownBody content={snapshot} />
            </div>
          ) : (
            <RenderedBody source={boxSource({ ...entry, modified: String(doc.base.etag) })} kind={surface.kind} />
          )}
        </div>
      ) : null}
      <div className={rendered ? "hidden" : "min-h-0 flex-1"}>
        <Suspense fallback={<Loading label={`Loading ${entry.name}`} />}>
          <Editor
            handle={editor}
            text={version.text}
            base={doc.base.text}
            ext={surface.ext}
            readOnly={mode !== "edit"}
            compare={diffing ? comparison.original : null}
            viewState={initialView}
            onDirty={(dirty) => dispatch({ type: "edited", dirty })}
            onSave={() => void save()}
            onView={saveView}
          />
        </Suspense>
      </div>
    </FileFrame>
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
