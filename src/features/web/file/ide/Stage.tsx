import { useEffect, useSyncExternalStore } from "react";
import { useQuery } from "@tanstack/react-query";
import { nas } from "../../../../shared/api";
import { pushToast } from "../../../../contexts/toasts";
import { parentPath } from "../../../../shared/lib/content/fileLink";
import { failureProps } from "../../../../shared/lib/ux/moduleState";
import { failureFacts } from "../../../../shared/states/failure";
import { Button } from "../../../../shared/ui/Button";
import type { NasFileEntry } from "../../../../types/nas";
import { surfaceOf, TEXT_MAX_BYTES, type Surface } from "../dispatch";
import { saveEntry } from "../fileActions";
import { boxSource, RenderedBody } from "../FilePreview";
import { Loading, Notice } from "../Notice";
import { useEntry } from "../useEntry";
import { OpenWithButton } from "../viewers/Notice";
import { bytesLabel } from "../viewers/useBytes";
import { targetOf } from "../target";
import { DeletedFile } from "../git/DeletedFile";
import { useIde } from "./context";
import { Folder } from "./Folder";
import { Header } from "./Header";
import { TextDoc } from "./TextDoc";

/** A file the editor does not open: a viewer for its format, or, when nothing reads it or it is too big, its facts with the two ways out: download it, or open it in the computer's own app. */
function Other({ entry, surface, tooLarge }: { entry: NasFileEntry; surface: Exclude<Surface, { body: "text" }>; tooLarge: boolean }) {
  const source = boxSource(entry);
  const notebook = useQuery({ queryKey: ["nas", "text", entry.path, "notebook"], queryFn: source.loadText, enabled: surface.kind === "notebook", staleTime: Infinity, gcTime: 0 });
  const info = tooLarge || surface.body === "info";
  return (
    <>
      <Header path={entry.path} entry={entry} facts={bytesLabel(entry.size)} />
      {info ? (
        <Notice
          title={tooLarge ? "Too large to open here" : "Nothing here can show this file"}
          detail={tooLarge ? `It is ${bytesLabel(entry.size)}; text opens up to ${bytesLabel(TEXT_MAX_BYTES)}, so the editor never stalls on it.` : `${entry.media_type || "Unknown type"} · ${bytesLabel(entry.size)} · changed ${new Date(entry.modified).toLocaleString()}`}
          subject={entry.path}
        >
          <OpenWithButton source={source} labeled />
          <Button tone="quiet" size="md" onClick={() => void saveEntry(entry).catch((failure: unknown) => pushToast({ key: `download:${entry.path}`, tone: "error", title: "Couldn’t download it", body: failureFacts(failure).message }))}>
            Download
          </Button>
        </Notice>
      ) : (
        <div className="scroll min-h-0 flex-1 overflow-auto">
          <RenderedBody source={source} kind={surface.kind} text={notebook.data} />
        </div>
      )}
    </>
  );
}

/**
 * What the IDE tab shows in its main area: the selected folder or file, found by what the session shows. It states what it waits on or cannot do in its own words: loading, offline, failed, gone,
 * no permission, too large, and, inside a file, changed under unsaved edits and refused saves.
 */
export function Stage() {
  const { tab, session, git } = useIde();
  useSyncExternalStore(session.subscribe, session.snapshot);
  const path = session.current;
  const { query, state, gone, forbidden } = useEntry(path);
  const own = (() => {
    const target = targetOf(tab);
    return !target.folder && target.path === path;
  })();
  const shown = state.kind === "ready" ? state.data : null;
  useEffect(() => {
    // A link may name a folder without its closing slash: what it is is known once it is read.
    if (shown?.kind === "folder" && shown.path === session.place && session.place !== session.root) {
      session.enter(shown.path);
    }
  }, [session, shown?.path, shown?.kind]);
  if (gone && git?.files.get(path) === "deleted") {
    return <DeletedFile path={path} />;
  }
  if (gone) {
    const held = session.doc(path);
    return (
      <>
        <Header path={path} entry={null} />
        <Notice title="This is gone" detail={held?.dirty === true ? "It was moved, renamed or deleted. Your unsaved edits are still here." : "It was moved, renamed or deleted. Nothing is lost from the tab; it stays pointed here in case it comes back."} subject={path}>
          {held?.dirty === true ? (
            <Button tone="fill" size="md" onClick={() => void nas.writeFile(path, session.editors.get(path)!.doc.toString()).then(() => query.refetch()).catch((failure: unknown) => pushToast({ key: `save:${path}`, tone: "error", title: "Couldn’t save it", body: failureFacts(failure).message }))}>
              Save my edits as a new file
            </Button>
          ) : null}
          <Button tone="sage" size="md" pill onClick={() => (path === session.place || path === session.root ? session.enter(parentPath(path)) : session.look(parentPath(path)))}>
            Open its folder
          </Button>
        </Notice>
      </>
    );
  }
  if (forbidden) {
    return (
      <>
        <Header path={path} entry={null} />
        <Notice tone="error" title="dadi may not read this" detail="The box refused access to this path." subject={path} />
      </>
    );
  }
  switch (state.kind) {
    case "loading":
      return (
        <>
          <Header path={path} entry={null} />
          <Loading label="Opening" />
        </>
      );
    case "offline":
      return (
        <>
          <Header path={path} entry={null} />
          <Notice title="dadi is unreachable" detail="This opens when the computer is back on the network." subject={path} />
        </>
      );
    case "module-offline":
    case "error":
      return (
        <>
          <Header path={path} entry={null} />
          <Notice tone="error" title={state.kind === "error" ? "This path didn’t open" : "Files aren’t available"} detail={failureProps(state.error).detail} subject={path}>
            <Button tone="sage" size="md" pill onClick={() => void query.refetch()}>
              Retry
            </Button>
          </Notice>
        </>
      );
    case "empty":
      return null;
    case "ready": {
      const entry = state.data;
      if (entry.kind === "folder") {
        return <Folder path={path} entry={entry} />;
      }
      const surface = surfaceOf(entry.media_type, entry.name);
      if (surface.body === "text" && entry.size <= TEXT_MAX_BYTES) {
        return <TextDoc entry={entry} surface={surface} own={own} />;
      }
      return <Other entry={entry} surface={surface.body === "text" ? { body: "info", kind: "binary", editable: false } : surface} tooLarge={surface.body === "text"} />;
    }
  }
}
