import { boxSource } from "../../../shared/components/Files/FilePreview";
import { OpenWithButton } from "../../../shared/components/Files/viewers/Notice";
import { RenderedBody } from "../../../shared/components/Files/FilePreview";
import { attachmentSizeLabel } from "../../../shared/lib/content/attachments";
import { bytesLabel } from "../../../shared/components/Files/viewers/useBytes";
import { useQuery } from "@tanstack/react-query";
import { pushToast } from "../../../contexts/toasts";
import { saveEntry } from "../../../shared/components/Files/fileActions";
import { failureFacts } from "../../../shared/states/failure";
import { Button } from "../../../shared/ui/Button";
import type { NasFileEntry, NasWebTab } from "../../../types/nas";
import type { Surface } from "./dispatch";
import { TEXT_MAX_BYTES } from "./dispatch";
import { FileFrame } from "./FileFrame";
import { Notice } from "./Notice";

/** Props of {@link OtherFile}. */
export type OtherFileProps = {
  tab: NasWebTab;
  entry: NasFileEntry;
  surface: Exclude<Surface, { body: "text" }>;
  /** The text kinds are only here when too large for the editor. */
  tooLarge: boolean;
};

/** A file the editor does not open: a viewer for its format, or, when nothing here reads it or it is too big, its facts with the two ways out: download it, or open it in the computer's own app. */
export function OtherFile({ tab, entry, surface, tooLarge }: OtherFileProps) {
  const source = boxSource(entry);
  const notebook = useQuery({ queryKey: ["nas", "text", entry.path, "notebook"], queryFn: source.loadText, enabled: surface.kind === "notebook", staleTime: Infinity, gcTime: 0 });
  const info = tooLarge || surface.body === "info";
  return (
    <FileFrame tab={tab} entry={entry} status={<span>{attachmentSizeLabel(entry.media_type, entry.size)}</span>}>
      {info ? (
        <Notice
          title={tooLarge ? "Too large to open here" : "Nothing here can show this file"}
          detail={tooLarge ? `It is ${bytesLabel(entry.size)}; text opens up to ${bytesLabel(TEXT_MAX_BYTES)}.` : `${entry.media_type || "Unknown type"} · ${bytesLabel(entry.size)} · changed ${new Date(entry.modified).toLocaleString()}`}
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
    </FileFrame>
  );
}
