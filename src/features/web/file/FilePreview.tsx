import { lazy, Suspense, useEffect, useState, type ReactElement } from "react";
import { useQuery, type UseQueryResult } from "@tanstack/react-query";
import { nas } from "../../../shared/api";
import { CopyButton } from "../../../shared/ui/CopyButton";
import { Segmented } from "../../../shared/ui/Segmented";
import { IconButton } from "../../../shared/ui/Button";
import { MarkdownBody } from "../../../shared/components/Markdown";
import { attachmentSizeLabel } from "../../../shared/lib/content/attachments";
import { saveFile } from "../../../shared/desktop/download";
import type { NasFileEntry } from "../../../types/nas";
import { extensionOf, viewKind } from "./viewers/kinds";
import { ImageView } from "./viewers/Image";
import { MediaView } from "./viewers/Media";
import { OpenWithButton, ViewerBoundary, ViewerNotice } from "./viewers/Notice";

const PdfView = lazy(() => import("./viewers/Pdf"));
const DocxView = lazy(() => import("./viewers/Docx"));
const SheetView = lazy(() => import("./viewers/Sheet"));
const PptxView = lazy(() => import("./viewers/Pptx"));
const ArchiveView = lazy(() => import("./viewers/Archive"));
const NotebookView = lazy(() => import("./viewers/Notebook"));

/** The color themes the viewer highlights with, in light and dark. */
const THEMES = { light: "github-light", dark: "github-dark" } as const;

/** Longest text the viewer colors; past it the file shows as plain text, since highlighting would stall the window. */
const HIGHLIGHT_MAX_CHARS = 400_000;

/** Grammars for extensions Shiki does not alias itself. */
const EXT_LANG: Record<string, string> = {
  h: "c",
  hpp: "cpp",
  env: "shellscript",
  txt: "text",
};

/** Grammars for files whose extension names no grammar (or that have none), by media type. */
const MEDIA_LANG: Record<string, string> = {
  "application/json": "json",
  "application/xml": "xml",
  "application/yaml": "yaml",
  "application/x-yaml": "yaml",
  "application/toml": "toml",
  "application/javascript": "javascript",
  "application/x-sh": "shellscript",
  "text/javascript": "javascript",
  "text/markdown": "markdown",
  "text/html": "html",
  "text/css": "css",
  "text/csv": "csv",
};

/** Markdown files read rendered by default and can flip to their source. */
type MarkdownMode = "rendered" | "source";

const MARKDOWN_MODES: Array<{ value: MarkdownMode; label: string }> = [
  { value: "rendered", label: "Rendered" },
  { value: "source", label: "Source" },
];

import type { FileSource } from "./viewers/source";
import type { ViewKind } from "./viewers/kinds";

export type { FileSource };

/** A file on the box as a {@link FileSource}; the key carries its modified time, so a file replaced in place is read again. */
export function boxSource(entry: NasFileEntry): FileSource {
  return {
    key: `box:${entry.path}:${entry.modified}`,
    name: entry.name,
    mediaType: entry.media_type,
    size: entry.size,
    url: () => nas.fileUrl(entry.path),
    loadText: () => nas.getFileText(entry.path),
    loadBlob: () => nas.getFileBlob(entry.path),
  };
}

/** The own value of `table` at `key`: a file named like an Object property (`constructor`, `toString`) has no entry. */
function own<Value>(
  table: Record<string, Value>,
  key: string,
): Value | undefined {
  return Object.prototype.hasOwnProperty.call(table, key)
    ? table[key]
    : undefined;
}

/**
 * Color `text` as HTML with Shiki, picking the grammar from the extension, then the media
 * type, else plain text. Shiki loads on first use, with only the grammar this file needs.
 */
export async function highlight(
  text: string,
  filename: string,
  mediaType: string,
): Promise<string> {
  const { bundledLanguages, codeToHtml } = await import("shiki");
  const ext = extensionOf(filename);
  const lang =
    own(EXT_LANG, ext) ??
    (Object.prototype.hasOwnProperty.call(bundledLanguages, ext)
      ? ext
      : (own(MEDIA_LANG, mediaType) ?? "text"));
  return codeToHtml(text, {
    lang,
    themes: THEMES,
    defaultColor: false,
  });
}

/** What {@link useFileView} reads of a file: its kind, its text and colored text when it has any, and the Markdown view chosen. */
export type FileView = {
  source: FileSource;
  kind: ViewKind;
  /** Whether the file is read as text (code or Markdown). */
  textual: boolean;
  mode: MarkdownMode;
  setMode: (mode: MarkdownMode) => void;
  text: UseQueryResult<string>;
  html: UseQueryResult<string>;
  /** The head's second line: extension, line count and size. */
  meta: string;
};

/** Read `source` for the viewer: its text (when it is text) and the Shiki-colored text of code and Markdown source. */
export function useFileView(source: FileSource): FileView {
  const kind = viewKind(source.mediaType, source.name);
  const textual = kind === "text" || kind === "markdown" || kind === "notebook";
  const [mode, setMode] = useState<MarkdownMode>("rendered");
  const text = useQuery({
    queryKey: ["file-text", source.key],
    queryFn: source.loadText,
    staleTime: Infinity,
    enabled: textual,
  });
  const colored = kind === "text" || (kind === "markdown" && mode === "source");
  const html = useQuery({
    queryKey: ["file-html", THEMES.light, source.key],
    queryFn: () => {
      if (text.data === undefined) {
        throw new Error("file text not loaded");
      }
      return highlight(text.data, source.name, source.mediaType);
    },
    staleTime: Infinity,
    enabled:
      colored &&
      text.data !== undefined &&
      text.data.length <= HIGHLIGHT_MAX_CHARS,
  });
  const lines = text.data === undefined ? null : text.data.split("\n").length;
  const meta = [
    extensionOf(source.name).toUpperCase(),
    lines === null
      ? null
      : `${lines.toLocaleString()} ${lines === 1 ? "line" : "lines"}`,
    attachmentSizeLabel(source.mediaType, source.size),
  ].filter((part) => part !== null);
  return {
    source,
    kind,
    textual,
    mode,
    setMode,
    text,
    html,
    meta: meta.join(" · "),
  };
}

/** The viewer's controls: the Markdown rendered/source switch, copy for text and download. */
export function FileViewActions({ view }: { view: FileView }) {
  const { source, kind, mode, setMode, text } = view;
  return (
    <>
      {kind === "markdown" ? (
        <Segmented
          options={MARKDOWN_MODES}
          value={mode}
          onChange={setMode}
          label="Markdown view"
          size="sm"
        />
      ) : null}
      <div className="flex shrink-0 items-center gap-1">
        {view.textual && text.data !== undefined ? (
          <CopyButton
            text={text.data}
            label={`Copy ${source.name}`}
            size={36}
          />
        ) : null}
        <OpenWithButton source={source} />
        <DownloadButton source={source} text={text.data} />
      </div>
    </>
  );
}

/** The panel while a viewer's code loads. */
function ViewerLoading({ name }: { name: string }) {
  return (
    <span
      aria-label={`Loading ${name}`}
      className="m-6 block h-40 animate-pulse rounded bg-rule/60"
    />
  );
}

/** What each kind that is not read as text is called in a failure message. */
const KIND_WORD = {
  image: "image",
  video: "video",
  audio: "audio",
  pdf: "PDF",
  docx: "document",
  sheet: "spreadsheet",
  pptx: "presentation",
  archive: "archive",
  notebook: "notebook",
} as const;

/** The body of a file that is not read as text: its image, video or audio, PDF, document, spreadsheet, slides, archive listing or notebook, each loaded when first opened, or a notice with the default-app button for a format nothing here reads. */
export function RenderedBody({ source, kind, text }: { source: FileSource; kind: ViewKind; text?: string }) {
  const lazyBody = (body: ReactElement) => (
    <ViewerBoundary source={source} what={KIND_WORD[kind as keyof typeof KIND_WORD]}>
      <Suspense fallback={<ViewerLoading name={source.name} />}>{body}</Suspense>
    </ViewerBoundary>
  );
  switch (kind) {
    case "image":
      return <ImageView source={source} />;
    case "video":
    case "audio":
      return <MediaView source={source} kind={kind} />;
    case "pdf":
      return lazyBody(<PdfView source={source} />);
    case "docx":
      return lazyBody(<DocxView source={source} />);
    case "sheet":
      return lazyBody(<SheetView source={source} />);
    case "pptx":
      return lazyBody(<PptxView source={source} />);
    case "archive":
      return lazyBody(<ArchiveView source={source} />);
    case "notebook":
      return lazyBody(<NotebookView source={source} text={text!} />);
    default:
      return <ViewerNotice source={source} title={`No preview for ${source.mediaType || "this kind of file"}`} detail="The viewer does not read this format." />;
  }
}

/** The viewer's body for the file's kind: {@link RenderedBody} for the formats that are not text, else the code colored by its language with line numbers or rendered Markdown (or its source). */
export function FileViewBody({ view }: { view: FileView }) {
  const { source, kind, mode, text, html } = view;
  const rendered = kind !== "text" && kind !== "markdown" && kind !== "notebook";
  return (
    <div className="scroll min-h-0 flex-1 overflow-auto">
      {rendered ? (
        <RenderedBody source={source} kind={kind} />
      ) : text.isError ? (
        <ViewerNotice source={source} title="Could not read this file" detail={text.error.message} />
      ) : text.data === undefined ? (
        <div aria-label={`Loading ${source.name}`} className="flex flex-col gap-2.5 px-6 py-6">
          {[72, 54, 88, 40, 66].map((width) => (
            <span key={width} className="h-2.5 animate-pulse rounded-full bg-rule/60" style={{ width: `${width}%` }} />
          ))}
        </div>
      ) : kind === "notebook" ? (
        <RenderedBody source={source} kind={kind} text={text.data} />
      ) : kind === "markdown" && mode === "rendered" ? (
        <div data-selectable className="max-w-[780px] px-6 py-6 text-[15px] leading-[1.65] text-ink">
          <MarkdownBody content={text.data} />
        </div>
      ) : html.isError ? (
        <p data-selectable className="px-5 py-4 text-[13px] text-error">
          Could not color this file: {html.error.message}
        </p>
      ) : html.data !== undefined ? (
        <div data-selectable className={`code-view font-mono ${kind === "markdown" ? "code-view--wrap" : ""}`} dangerouslySetInnerHTML={{ __html: html.data }} />
      ) : (
        <pre data-selectable className="code-view__plain font-mono">
          {text.data}
        </pre>
      )}
    </div>
  );
}

/** Props of {@link DownloadButton}. */
type DownloadButtonProps = {
  source: FileSource;
  /** The text already loaded for a text file, saved as is instead of fetched again. */
  text: string | undefined;
};

/** Saves the file (see saveFile); the icon turns into a check on success, and a failure shows its error beside it. */
export function DownloadButton({ source, text }: DownloadButtonProps) {
  const [state, setState] = useState<"idle" | "saving" | "saved">("idle");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (state !== "saved") {
      return;
    }
    const timer = window.setTimeout(() => setState("idle"), 1_400);
    return () => window.clearTimeout(timer);
  }, [state]);

  const save = async () => {
    setError(null);
    setState("saving");
    try {
      const blob =
        text !== undefined
          ? new Blob([text], { type: source.mediaType })
          : await source.loadBlob();
      await saveFile(source.name, blob);
      setState("saved");
    } catch (err: unknown) {
      setState("idle");
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <span className="inline-flex items-center gap-1">
      {error ? (
        <span
          role="alert"
          data-selectable
          className="max-w-[16rem] truncate text-[11px] text-error"
          title={error}
        >
          Download failed: {error}
        </span>
      ) : null}
      <IconButton
        icon={state === "saved" ? "check" : "download"}
        label={state === "saved" ? "Saved" : `Download ${source.name}`}
        size={36}
        iconSize={15}
        disabled={state === "saving"}
        onClick={() => void save()}
        className={
          state === "saved" ? "text-sage-deep" : error ? "text-error" : ""
        }
      />
    </span>
  );
}

/** The selected file's preview under the list: its name over its kind and size, the controls, and the body for its kind. */
export function FilePane({ entry }: { entry: NasFileEntry }) {
  const view = useFileView(boxSource(entry));
  return (
    <>
      <div className="flex min-h-12 flex-none items-center gap-3 border-b border-rule px-4 py-1.5">
        <div className="flex min-w-0 flex-1 flex-col">
          <span data-selectable className="truncate text-[13px] font-semibold text-ink" title={entry.name}>
            {entry.name}
          </span>
          <span className="truncate text-[12px] text-ink-muted">{view.meta}</span>
        </div>
        <FileViewActions view={view} />
      </div>
      <FileViewBody view={view} />
    </>
  );
}
