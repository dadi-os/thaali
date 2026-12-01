import { useEffect, useState } from "react";
import { pushToast } from "../../contexts/toasts";
import { copyText } from "../../shared/desktop/clipboard";
import { Tooltip } from "../../shared/overlay/Tooltip";
import { Icon } from "../../shared/ui/Icon";

/** How long the tooltip says "Copied" before it shows the text again. */
const COPIED_MS = 1_500;

/** Props of {@link CopyValue}. */
export type CopyValueProps = {
  /** What the row reads: the place's name and room, or the passcode itself. */
  label: string;
  /** What the click copies and the tooltip shows; the label is plain text when there is none. */
  text: string | null;
  /** What is copied, for the button's name and an error: "address", "passcode". */
  noun: string;
};

/**
 * A plan fact that copies on click and opens nothing: the Where row's place (its address) and the Passcode row. Hovering or focusing
 * it shows the text with a copy glyph; once copied the tooltip says "Copied" with a check, then shows the text again.
 */
export function CopyValue({ label, text, noun }: CopyValueProps) {
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), COPIED_MS);
    return () => window.clearTimeout(timer);
  }, [copied]);
  if (text === null) return <span>{label}</span>;
  return (
    <Tooltip
      side="top"
      stayOnClick
      content={
        <span className="inline-flex items-center gap-1.5">
          {copied ? <Icon name="check" size={12} /> : null}
          {copied ? "Copied" : text}
          {copied ? null : <Icon name="copy" size={12} />}
        </span>
      }
    >
      <button
        type="button"
        data-keep-open
        aria-label={`Copy ${noun}`}
        onClick={() =>
          copyText(text).then(
            () => setCopied(true),
            (error: unknown) => pushToast({ key: `planner:copy-${noun}`, tone: "error", title: `Couldn’t copy the ${noun}`, body: error instanceof Error ? error.message : String(error) }),
          )
        }
        className="ui-hover-fill ui-trans -mx-1.5 cursor-pointer rounded-md px-1.5 text-left text-ink underline decoration-ink-ghost decoration-dotted underline-offset-4"
      >
        {label}
      </button>
    </Tooltip>
  );
}
