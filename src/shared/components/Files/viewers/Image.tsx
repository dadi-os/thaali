import { useState } from "react";
import { ViewerNotice } from "./Notice";
import type { FileSource } from "./source";

/** An image on a checkerboard; SVG draws through an `img`, so its scripts never run. A format the webview cannot draw (HEIC on some systems) says so. */
export function ImageView({ source }: { source: FileSource }) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <ViewerNotice
        source={source}
        title={`This computer's viewer cannot draw ${source.name}`}
        detail={`The ${source.mediaType || "image"} format is not one the app's web view decodes.`}
      />
    );
  }
  return (
    <div className="file-sheet__canvas flex items-center justify-center">
      <img
        src={source.url()}
        alt={source.name}
        onError={() => setFailed(true)}
        className="block max-h-[calc(88vh-3rem)] max-w-full object-contain"
      />
    </div>
  );
}
