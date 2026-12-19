import { useSyncExternalStore } from "react";
import { getSkew, subscribeSkew } from "../../../contexts/skew";
import { isTauriRuntime } from "../../desktop/runtime";
import { useDesktopUpdate } from "../../desktop/useDesktopUpdate";
import { Button } from "../../ui/Button";

/**
 * Says so when this app met something the box sends that it cannot read (a newer kind, a changed shape): the unreadable part is shown as
 * unsupported, and this strip offers the update that fixes it. The facts of what was not understood are in its tooltip.
 */
export function SkewBanner() {
  const notes = useSyncExternalStore(subscribeSkew, getSkew);
  const { phase, check } = useDesktopUpdate();
  if (notes.length === 0) {
    return null;
  }
  const working = phase.phase === "checking" || phase.phase === "downloading" || phase.phase === "installing";
  return (
    <div role="alert" title={notes.map((note) => `${note.source}: ${note.detail}`).join("\n")} className="flex items-center justify-center gap-3 px-4 py-1.5 text-[13px] text-ink">
      <span>This version of Dadi is out of date.</span>
      {isTauriRuntime() ? (
        <Button tone="sage" size="md" pill disabled={working} onClick={check}>
          {working ? "Updating…" : "Update"}
        </Button>
      ) : null}
    </div>
  );
}
