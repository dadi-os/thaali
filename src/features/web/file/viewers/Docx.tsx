import { useEffect, useRef, useState } from "react";
import { BytesFrame } from "./Frame";
import { ViewerNotice } from "./Notice";
import { useBytes } from "./useBytes";
import { openExternal } from "../../../../shared/desktop/open";
import type { FileSource } from "./source";

/** The Word document drawn as pages by docx-preview. It builds DOM from the file's XML and runs no script; links open outside the app instead of navigating it. */
function Pages({ source, bytes }: { source: FileSource; bytes: Uint8Array }) {
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    const node = host.current;
    if (node === null) {
      return;
    }
    let live = true;
    void import("docx-preview")
      .then(({ renderAsync }) =>
        renderAsync(bytes.slice().buffer, node, undefined, {
          inWrapper: true,
          breakPages: true,
          ignoreLastRenderedPageBreak: true,
          useBase64URL: true,
          renderHeaders: true,
          renderFooters: true,
        }),
      )
      .catch(
        (err: unknown) =>
          live && setError(err instanceof Error ? err.message : String(err)),
      );
    const onClick = (event: MouseEvent) => {
      const link = (event.target as Element).closest("a");
      if (link === null) {
        return;
      }
      event.preventDefault();
      const href = link.getAttribute("href") ?? "";
      if (/^https?:/i.test(href)) {
        void openExternal(href);
      }
    };
    node.addEventListener("click", onClick);
    return () => {
      live = false;
      node.removeEventListener("click", onClick);
      node.replaceChildren();
    };
  }, [bytes]);
  if (error !== null) {
    return (
      <ViewerNotice
        source={source}
        title="Could not read this document"
        detail={error}
      />
    );
  }
  return <div ref={host} data-selectable className="docx-view" />;
}

/** A Word document (.docx) in the viewer. */
export default function DocxView({ source }: { source: FileSource }) {
  const bytes = useBytes(source);
  return (
    <BytesFrame source={source} what="document" bytes={bytes}>
      {(data) => <Pages source={source} bytes={data} />}
    </BytesFrame>
  );
}
