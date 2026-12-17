import type { ReactNode } from "react";
import { motion } from "motion/react";
import { FADE } from "../../../shared/motion";
import { Button } from "../../../shared/ui/Button";
import { Icon, type IconName } from "../../../shared/ui/Icon";
import type { ViewerStatus } from "./status";

/** A quiet pill at the page's foot: the page is still there, and this says what is happening to it. */
function Pill({ children, pulse = false }: { children: ReactNode; pulse?: boolean }) {
  return (
    <motion.div {...FADE} role="status" className="floating pointer-events-none absolute bottom-4 left-1/2 w-max max-w-[90%] -translate-x-1/2 rounded-full px-4 py-2 text-[13px] text-ink">
      <span className="flex items-center gap-2 whitespace-nowrap">
        <span className={`size-1.5 flex-none rounded-full bg-sage-deep ${pulse ? "dot-pulse" : ""}`} />
        {children}
      </span>
    </motion.div>
  );
}

/** A card centred on the page for a state that needs words and a next step. */
function Card({ icon, title, detail, children }: { icon: IconName; title: string; detail?: string; children?: ReactNode }) {
  return (
    <motion.div {...FADE} role="status" className="absolute inset-0 flex items-center justify-center p-6">
      <div className="floating flex w-[320px] flex-col items-center gap-3 rounded-[22px] px-6 py-6 text-center">
        <span className="flex size-10 items-center justify-center rounded-[12px] bg-sage-fill text-sage-text">
          <Icon name={icon} size={18} />
        </span>
        <div className="flex flex-col gap-1">
          <span className="text-[15px] font-semibold text-ink">{title}</span>
          {detail === undefined ? null : (
            <span data-selectable className="text-[13px] leading-[19px] text-ink-muted [overflow-wrap:anywhere]">
              {detail}
            </span>
          )}
        </div>
        {children}
      </div>
    </motion.div>
  );
}

/** Why Nas refused a wake, in words: `busy` is the box having no memory for another workspace. */
function refusal(code: string, message: string): { title: string; detail: string } {
  return code === "busy" ? { title: "No memory to wake it", detail: "Another workspace has to rest first. Try again in a moment." } : { title: "It would not wake", detail: message };
}

/** What the viewport says of its status over the page: nothing while live, a pill while connecting, reconnecting or waking (the last picture or the snapshot stays), a card where the person has to act. */
export function StatusLayer({ status, onWake, onRetry }: { status: ViewerStatus; onWake: () => void; onRetry: () => void }) {
  switch (status.kind) {
    case "live":
      return null;
    case "connecting":
      return <Pill pulse>Connecting</Pill>;
    case "reconnecting":
      return <Pill pulse>Reconnecting. The last picture stays until it is back.</Pill>;
    case "waking":
      return <Pill pulse>Waking the page</Pill>;
    case "failed":
      return (
        <Card icon="alert" title="The picture stopped" detail={status.error}>
          <Button tone="fill" size="md" icon="retry" onClick={onRetry}>
            Retry
          </Button>
        </Card>
      );
    case "refused":
      return (
        <Card icon="alert" title={status.code === "stream_limit" ? "Two pages are already streaming" : "The box cannot stream video now"} detail={status.code === "stream_limit" ? "Freeze or close one of them, then try again." : "Its video encoder is not available. Try again in a moment."}>
          <Button tone="fill" size="md" icon="retry" onClick={onRetry}>
            Try again
          </Button>
        </Card>
      );
    case "frozen":
      return (
        <Card icon="snow" title="Frozen to save memory" detail="This is its last picture. Press anywhere to wake it.">
          <Button tone="fill" size="md" onClick={onWake}>
            Wake
          </Button>
        </Card>
      );
    case "wake-refused": {
      const words = refusal(status.code, status.message);
      return (
        <Card icon="snow" title={words.title} detail={words.detail}>
          <Button tone="fill" size="md" icon="retry" onClick={onWake}>
            Try again
          </Button>
        </Card>
      );
    }
    case "crashed":
      return (
        <Card icon="alert" title="The page crashed" detail={crashDetail(status.reason)}>
          <Button tone="fill" size="md" icon="retry" onClick={onWake}>
            Reload
          </Button>
        </Card>
      );
    case "unreachable":
      return <Card icon="wifiOff" title="The box is unreachable" detail="Waiting for the mesh to reconnect. The tab keeps its place." />;
  }
}

/** The pill for what keeps input from the page while it is still visible: a helper working in the tab, or input that is not getting through. */
export function InputNotice({ reason, inputDown }: { reason: string | null; inputDown: boolean }) {
  if (inputDown) {
    return <Pill>Input is not reaching the page</Pill>;
  }
  return reason === null ? null : <Pill>{reason}</Pill>;
}

/** The quiet sign that Chaavi filled the field: a small key at its right edge that fades by itself. The value is never shown. */
export function FilledMark({ rect }: { rect: { x: number; y: number; width: number; height: number } }) {
  return (
    <motion.span {...FADE} role="status" aria-label="Filled from Chaavi" className="pointer-events-none absolute flex size-5 items-center justify-center rounded-full bg-sage-fill text-sage-text" style={{ left: rect.x + rect.width - 26, top: rect.y + (rect.height - 20) / 2 }}>
      <Icon name="key" size={11} />
    </motion.span>
  );
}

/** What a crash reason from Nas (`process_exit`, `oom`) says to a person. */
function crashDetail(reason: string | null | undefined): string | undefined {
  if (reason === "process_exit") {
    return "The workspace's browser stopped. Reload to open the page again.";
  }
  if (reason === "oom") {
    return "The page ran out of memory.";
  }
  return reason ?? undefined;
}
