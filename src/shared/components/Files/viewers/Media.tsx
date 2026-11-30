import { useState } from "react";
import { ViewerNotice } from "./Notice";
import type { FileSource } from "./source";

/** Video or audio through the webview's own player, streamed from the box with range requests; a format the webview cannot play says so. */
export function MediaView({
  source,
  kind,
}: {
  source: FileSource;
  kind: "video" | "audio";
}) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <ViewerNotice
        source={source}
        title={`This computer's viewer cannot play ${source.name}`}
        detail={`The ${source.mediaType || "file"} format is not one the app's web view decodes.`}
      />
    );
  }
  return (
    <div className="flex h-full items-center justify-center bg-black/90 p-4">
      {kind === "video" ? (
        <video
          src={source.url()}
          controls
          preload="metadata"
          onError={() => setFailed(true)}
          className="max-h-full max-w-full"
        />
      ) : (
        <audio
          src={source.url()}
          controls
          preload="metadata"
          onError={() => setFailed(true)}
          className="w-full max-w-[32rem]"
        />
      )}
    </div>
  );
}
