import { useEffect, useRef } from "react";
import { registerDropZone, useDragState, type Carried, type DragState, type DropAt, type Landing, type Verdict } from "./drag";

export { dragKey, dragProps, pressDrag, useDragState, type Carried, type DragState, type DropAt, type DropEdge, type Landing, type LinkPayload, type Verdict } from "./drag";

/** What {@link useDragReorder} is asked: the targets of one surface. */
export type DragReorderOptions<Target> = {
  /** Reads a target from a `data-drop` value; null for a value that names none of this surface's targets. */
  parseTarget: (key: string) => Target | null;
  /** What releasing `carried` on the target would do; null when the target is no business of this drag, so nothing is said and what lies under it is asked; `"stay"` when the thing is already there. */
  plan: (carried: Carried, target: Target, at: DropAt) => Verdict | "stay" | null;
  /** The thing was released over a target whose plan took it. The change is made at once and recorded for Cmd-Z where it is written. Answers where the thing now is when that is not the row it was carried from (see {@link Landing}). */
  onDrop: (carried: Carried, target: Target, verdict: Exclude<Verdict, { type: "refuse" }>, at: DropAt) => Landing | void;
};

/**
 * A surface's side of the one drag (`drag.ts`): its `data-drop` targets take what is carried, whether that is a reorder (the plan's edge says where the thing
 * lands among its siblings) or a drop onto a target as a whole. The sources are any rows given `dragProps` or `pressDrag`. Returns the drag under way for the
 * surface to read (it changes when the target does, not as the pointer moves); the engine draws everything else.
 */
export function useDragReorder<Target>(options: DragReorderOptions<Target>): DragState | null {
  const latest = useRef(options);
  latest.current = options;
  useEffect(
    () =>
      registerDropZone({
        plan: (carried, key, at) => {
          const target = latest.current.parseTarget(key);
          return target === null ? null : latest.current.plan(carried, target, at);
        },
        drop: (carried, key, verdict, at) => {
          const target = latest.current.parseTarget(key);
          return target === null ? undefined : latest.current.onDrop(carried, target, verdict, at);
        },
      }),
    [],
  );
  return useDragState();
}
