import { IconButton } from "../../../../shared/ui/Button";
import type { Upload } from "./session";

/**
 * A file from the Mac in the folder it was dropped on, before it is there: its name with a quiet pulse while it uploads, or in the error ink when it did not
 * arrive, with a way to send it again or let it go (why it failed is the row's tooltip, so a narrow tree keeps the name). `within` names the folder it is
 * headed for when the row stands in that folder's parent (dropped on a folder's row in the folder view).
 */
export function UploadRow({ upload, within, onRetry, onDismiss }: { upload: Upload; within?: string; onRetry: () => void; onDismiss: () => void }) {
  const failed = upload.failed !== null;
  const name = `${within === undefined ? "" : `${within}/`}${upload.file.name}`;
  return (
    <div role="status" data-upload={failed ? "failed" : "sending"} title={failed ? `${name} didn’t upload: ${upload.failed}` : `Uploading ${name}`} className="flex h-full min-w-0 flex-1 items-center gap-2 text-[13px]">
      <span aria-hidden className="flex size-4 flex-none items-center justify-center">
        <span className={`dot size-1.5 ${failed ? "" : "dot-pulse"}`} style={{ background: failed ? "var(--error)" : "var(--sage-deep)" }} />
      </span>
      <span className={`min-w-0 flex-1 truncate ${failed ? "text-error" : "text-ink-muted"}`}>{name}</span>
      {failed ? (
        <>
          <button type="button" onClick={onRetry} className="ui-trans flex-none text-[12.5px] text-ink-muted hover:text-ink">
            Retry
          </button>
          <IconButton icon="close" label="Dismiss" size={22} iconSize={10} onClick={onDismiss} />
        </>
      ) : (
        <span className="flex-none text-[12px] text-ink-faint">uploading</span>
      )}
    </div>
  );
}
