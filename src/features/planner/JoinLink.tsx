import { pushToast } from "../../contexts/toasts";
import { note } from "../../contexts/note";
import { openExternal } from "../../shared/desktop/open";
import { copyText } from "../../shared/desktop/clipboard";
import { useContextActions } from "../../shared/interaction/contextMenu";
import { Tooltip } from "../../shared/overlay/Tooltip";
import { Icon } from "../../shared/ui/Icon";
import type { MeetingLink } from "./meeting";

/** Props of {@link CallLink}. */
export type CallLinkProps = {
  link: MeetingLink;
};

/** What a Join button says: "Join Zoom", or "Video call" for a service without a friendlier name. */
export function joinLabel(link: MeetingLink): string {
  return link.service === "Video call" ? "Video call" : `Join ${link.service}`;
}

/** Opens the call, its address exactly as given (a Zoom `pwd` included), saying so plainly when it cannot. */
export function joinCall(link: MeetingLink): void {
  void openExternal(link.url).catch((error: unknown) => pushToast({ key: "planner:join", tone: "error", title: "Couldn’t open the call", body: error instanceof Error ? error.message : String(error) }));
}

/** Copies the call's address exactly as given, saying so plainly when it cannot. */
function copyCall(link: MeetingLink): Promise<boolean> {
  return copyText(link.url).then(
    () => true,
    (error: unknown) => {
      pushToast({ key: "planner:copy-link", tone: "error", title: "Couldn’t copy the link", body: error instanceof Error ? error.message : String(error) });
      return false;
    },
  );
}

/**
 * A plan's Link value: the video glyph and the platform's name ("Zoom", "Microsoft Teams", "Video call"), an inline link in sage
 * sized to its words. Hovering or focusing it shows the full address; a click or Return opens the call; right-click offers Open
 * link and Copy link.
 */
export function CallLink({ link }: CallLinkProps) {
  const context = useContextActions(() => [
    { id: "open-link", label: "Open link", icon: "video", run: () => joinCall(link) },
    { id: "copy-link", label: "Copy link", icon: "copy", run: () => copyCall(link).then((copied) => (copied ? note("Link copied") : undefined)) },
  ]);
  return (
    <Tooltip side="top" content={<span className="break-all">{link.url}</span>}>
      <a
        {...context}
        href={link.url}
        aria-label={`${link.service}, ${link.host}`}
        onClick={(event) => {
          event.preventDefault();
          joinCall(link);
        }}
        className="inline-flex cursor-pointer items-center gap-1.5 rounded-sm whitespace-nowrap text-sage-text no-underline decoration-sage-line underline-offset-4 hover:underline focus-visible:underline"
      >
        <Icon name="video" size={14} />
        {link.service}
      </a>
    </Tooltip>
  );
}
