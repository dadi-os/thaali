import { lazy, Suspense } from "react";
import type { NasWebTab } from "../../../types/nas";
import { Loading, Notice } from "./Notice";
import { targetOf } from "./target";

export { FileHost } from "./FileHost";

const Ide = lazy(() => import("./ide"));

/** Props of {@link FileTab}. */
export type FileTabProps = {
  tab: NasWebTab;
};

/**
 * The surface of a `file` tab: an integrated coding IDE on a file or a folder of the box (see `ide/`). It is a chunk of its own, so a page tab never loads it.
 */
export function FileTab({ tab }: FileTabProps) {
  try {
    targetOf(tab);
  } catch (error) {
    return <Notice tone="error" title="This tab names no file" detail={error instanceof Error ? error.message : String(error)} />;
  }
  return (
    <Suspense fallback={<Loading label="Opening" />}>
      <Ide key={tab.id} tab={tab} />
    </Suspense>
  );
}
