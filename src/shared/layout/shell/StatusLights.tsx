import { useEffect, useState, useSyncExternalStore } from "react";
import { useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import { getWarnings, subscribeWarnings, type Warning } from "../../../contexts/health";
import { getNote, subscribeNote } from "../../../contexts/note";
import { usingMesh } from "../../api";
import { useConnection } from "../../hooks/useConnection";
import { FADE } from "../../motion";
import { Popover } from "../../overlay/Popover";
import { Icon, type IconName } from "../../ui/Icon";
import { openTarget } from "./Toaster";

const MARK: Record<Warning["module"], IconName> = { ghar: "home", chaavi: "key", yaad: "brain", hath: "graph", system: "server", planner: "cal", dadi: "send" };

/** The light for dadi itself being out of reach: the mesh reconnecting, or a connection that was up and dropped (a browser build only; the desktop app shows onboarding then). */
function useLinkWarning(): Warning | null {
  const { state } = useConnection();
  const [wasConnected, setWasConnected] = useState(false);
  useEffect(() => {
    if (state === "connected") {
      setWasConnected(true);
    }
  }, [state]);
  if (state === "reconnecting") {
    return { key: "mesh", tone: "error", module: "dadi", label: "Reconnecting", detail: "Reconnecting to dadi. Pages keep their last answers." };
  }
  if (state === "disconnected" && wasConnected && !usingMesh) {
    return { key: "mesh", tone: "error", module: "dadi", label: "Unreachable", detail: "dadi is unreachable. Pages keep their last answers." };
  }
  return null;
}

/**
 * Beside the wordmark: a light for each thing wrong with dadi, like a car's dashboard, and the quiet note. Nothing is drawn
 * while all is well. A light opens what is wrong, with its log.
 */
export function StatusLights() {
  const warnings = useSyncExternalStore(subscribeWarnings, getWarnings);
  const note = useSyncExternalStore(subscribeNote, getNote);
  const link = useLinkWarning();
  const navigate = useNavigate();
  const lit = link === null ? warnings : [link, ...warnings];
  const [open, setOpen] = useState<{ key: string; x: number; y: number } | null>(null);
  const shown = open === null ? undefined : lit.find((warning) => warning.key === open.key);
  // With many lit at once only the newest keeps its words; the rest are their marks.
  const worded = lit.length <= 2;
  return (
    <div role="status" className="flex items-center gap-1.5">
      <AnimatePresence initial={false}>
        {lit.map((warning, index) => (
          <motion.button
            key={warning.key}
            type="button"
            {...FADE}
            aria-label={warning.label}
            title={warning.label}
            aria-expanded={open?.key === warning.key}
            onDoubleClick={(event) => event.stopPropagation()}
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect();
              setOpen(open?.key === warning.key ? null : { key: warning.key, x: box.left + box.width / 2, y: box.bottom });
            }}
            className="ui-trans ui-hover-fill flex h-7 items-center gap-1.5 rounded-full border px-2 text-[12px] whitespace-nowrap text-ink-muted"
            style={{ borderColor: warning.tone === "error" ? "var(--error-line)" : "var(--sage-line)", background: "var(--bone)" }}
          >
            <span className="flex" style={{ color: warning.tone === "error" ? "var(--error)" : "var(--sage-text)" }}>
              <Icon name={MARK[warning.module]} size={13} />
            </span>
            {worded || index === lit.length - 1 ? warning.label : null}
          </motion.button>
        ))}
        {note === null ? null : (
          <motion.span key={`note-${note.id}`} {...FADE} className="flex h-7 items-center gap-1.5 px-1 text-[12px] whitespace-nowrap text-ink-muted">
            <span className="flex text-sage-deep">
              <Icon name="check" size={13} />
            </span>
            {note.text}
          </motion.span>
        )}
      </AnimatePresence>
      <Popover open={shown !== undefined} anchor={{ x: open?.x ?? 0, y: open?.y ?? 0, radius: 0 }} aria-label="What is wrong" widthPx={300} reserveRoom={false} below onClose={() => setOpen(null)}>
        {shown === undefined ? null : (
          <div className="flex flex-col gap-2 p-4">
            <span className="text-[14px] font-semibold">{shown.label}</span>
            <span className="text-[13px] leading-[18px] text-ink-muted">{shown.detail}</span>
            {shown.action === undefined && shown.target === undefined ? null : (
              <div className="flex gap-2 pt-1">
                {shown.action === undefined ? null : (
                  <button type="button" className="ui-trans ui-hover-fill h-7 rounded-full bg-sage-fill px-3 text-[13px] font-semibold text-sage-text" onClick={() => (setOpen(null), shown.action?.run())}>
                    {shown.action.label}
                  </button>
                )}
                {shown.target === undefined ? null : (
                  <button type="button" className="ui-trans ui-hover-fill h-7 rounded-full px-3 text-[13px] font-semibold text-ink-muted" onClick={() => (setOpen(null), openTarget(shown.target!, navigate))}>
                    Open logs
                  </button>
                )}
              </div>
            )}
          </div>
        )}
      </Popover>
    </div>
  );
}
