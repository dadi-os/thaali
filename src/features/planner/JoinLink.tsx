import { useEffect, useState } from "react";
import { pushToast } from "../../contexts/toasts";
import { openExternal } from "../../shared/desktop/open";
import { Tooltip } from "../../shared/overlay/Tooltip";
import { copyText } from "../../shared/desktop/clipboard";
import { IconButton } from "../../shared/ui/Button";
import { Icon } from "../../shared/ui/Icon";
import type { MeetingLink } from "./meeting";

/** Props of {@link JoinValue}. */
export type JoinLinkProps = {
  link: MeetingLink;
};

/** What the Join row says: "Join Zoom" with the video glyph, or "Video call" for a service without a friendlier name. */
export function joinLabel(link: MeetingLink): string {
  return link.service === "Video call" ? "Video call" : `Join ${link.service}`;
}

/** Opens the call in the browser (the system's on the desktop), saying so plainly when it cannot. */
export function joinCall(link: MeetingLink): void {
  void openExternal(link.url).catch((error: unknown) => pushToast({ key: "planner:join", tone: "error", title: "Couldn’t open the call", body: error instanceof Error ? error.message : String(error) }));
}

/** The Join row's value: the video glyph and its words; the row itself is the button (see PlanCard). */
export function JoinValue({ link }: JoinLinkProps) {
  return (
    <span className="inline-flex items-center gap-1.5 font-medium whitespace-nowrap">
      <Icon name="video" size={14} />
      {joinLabel(link)}
    </span>
  );
}

/** How long the tooltip says "Copied" before it offers "Copy link" again. */
const COPIED_MS = 1_500;

/** The copy button beside a Join row: its tooltip reads "Copy link", then a check and "Copied" for a moment after the click. */
export function CopyLinkButton({ link }: JoinLinkProps) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), COPIED_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);
  return (
    <Tooltip
      side="top"
      stayOnClick
      content={
        <span className="inline-flex items-center gap-1.5">
          {copied ? <Icon name="check" size={12} /> : null}
          {copied ? "Copied" : "Copy link"}
        </span>
      }
    >
      <IconButton
        icon={copied ? "check" : "copy"}
        label="Copy link"
        title={undefined}
        data-keep-open
        size={28}
        iconSize={14}
        onClick={() =>
          copyText(link.url).then(
            () => setCopied(true),
            (error: unknown) => pushToast({ key: "planner:copy-link", tone: "error", title: "Couldn’t copy the link", body: error instanceof Error ? error.message : String(error) }),
          )
        }
      />
    </Tooltip>
  );
}
