import { lazy, Suspense, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import type { EditorState } from "@codemirror/state";
import { nas } from "../../../../shared/api";
import { failureProps } from "../../../../shared/lib/ux/moduleState";
import { baseName } from "../../../../shared/lib/content/fileLink";
import { surfaceOf } from "../dispatch";
import { Loading, Notice } from "../Notice";
import { Header } from "../ide/Header";

const Editor = lazy(() => import("../editor"));
const NONE: never[] = [];

/** A file git says is deleted: its text as it was at the last commit, read-only, drawn as the lines that were removed. */
export function DeletedFile({ path }: { path: string }) {
  const held = useRef(new Map<string, EditorState>());
  const original = useQuery({ queryKey: ["nas", "git", "show", path], queryFn: ({ signal }) => nas.gitShow(path, signal), staleTime: Infinity, retry: false });
  const surface = surfaceOf("", baseName(path));
  const ext = surface.body === "text" ? surface.ext : "";
  return (
    <>
      <Header path={path} entry={null} status="Deleted since the last commit" />
      {original.isError ? (
        <Notice title="Its last version can’t be shown" detail={failureProps(original.error).detail} subject={path} />
      ) : original.data === undefined ? (
        <Loading label="Reading the last commit" />
      ) : (
        <div className="min-h-0 flex-1">
          <Suspense fallback={<Loading label="Opening" />}>
            <Editor path={`git-head:${path}`} text="" ext={ext} held={held.current} unsaved={false} base="" readOnly compare={original.data} viewState={undefined} reveal={null} onDirty={() => undefined} onEdit={() => undefined} onBlur={() => undefined} onView={() => undefined} hunks={NONE} onHover={null} onDefine={null} server={null} onPeek={() => undefined} handle={null} />
          </Suspense>
        </div>
      )}
    </>
  );
}
