import { useEffect, useRef, useState } from "react";
import { BytesFrame } from "./Frame";
import { ViewerNotice } from "./Notice";
import { useBytes } from "./useBytes";
import type { FileSource } from "./source";

/** The slides drawn by pptx-preview, one after another at the panel's width. Shapes, text, pictures and charts draw; animations and some effects do not. */
function Slides({ source, bytes }: { source: FileSource; bytes: Uint8Array }) {
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const node = host.current;
    if (node === null) {
      return;
    }
    let live = true;
    void import("pptx-preview")
      .then(async ({ init }) => {
        const previewer = init(node, {
          width: Math.max(320, Math.min(960, node.clientWidth - 32)),
          mode: "list",
        });
        await previewer.preview(bytes.slice().buffer);
      })
      .catch(
        (err: unknown) =>
          live && setError(err instanceof Error ? err.message : String(err)),
      );
    return () => {
      live = false;
      node.replaceChildren();
    };
  }, [bytes]);
  if (error !== null) {
    return (
      <ViewerNotice
        source={source}
        title="Could not read this presentation"
        detail={error}
      />
    );
  }
  return (
    <div
      ref={host}
      data-selectable
      style={{ color: "#1a1a1a" }}
      className="pptx-view flex flex-col items-center gap-3 bg-rule/40 px-4 py-4"
    />
  );
}

/** A PowerPoint presentation (.pptx) in the viewer. */
export default function PptxView({ source }: { source: FileSource }) {
  const bytes = useBytes(source);
  return (
    <BytesFrame source={source} what="presentation" bytes={bytes}>
      {(data) => <Slides source={source} bytes={data} />}
    </BytesFrame>
  );
}
