import { lazy, Suspense } from "react";
import type { NasWebTab } from "../../../types/nas";
import { Loading, Notice } from "./Notice";
import { targetOf, type FileTarget } from "./target";
import { crumbs, rootOf } from "./ide/model";
import { StageDisplay } from "../command/stage";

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
  let target: FileTarget;
  try {
    target = targetOf(tab);
  } catch (error) {
    return <Notice tone="error" title="This tab names no file" detail={error instanceof Error ? error.message : String(error)} />;
  }
  return (
    <Suspense
      fallback={
        <>
          <Address target={target} />
          <Loading label="Opening" />
        </>
      }
    >
      <Ide key={tab.id} tab={tab} />
    </Suspense>
  );
}

/** Where the tab is, in the bar, until the IDE has loaded and draws it itself: the same words in the same places, so the bar is never empty on its way to the header. */
function Address({ target }: { target: FileTarget }) {
  const parts = crumbs(rootOf(target), target.path);
  return (
    <StageDisplay>
      <span className="flex min-w-0 flex-1 items-baseline overflow-hidden whitespace-nowrap">
        {parts.map((part, index) =>
          index === parts.length - 1 ? (
            <span key={part.path} className="cmd-disp__strong">
              {part.name}
            </span>
          ) : (
            <span key={part.path} className="flex-none">
              <span className="cmd-disp__crumb">{part.name}</span>
              <span aria-hidden className="cmd-disp__slash">
                /
              </span>
            </span>
          ),
        )}
      </span>
    </StageDisplay>
  );
}
