import { Component, useState, type ReactNode } from "react";
import { Button, IconButton } from "../../../../shared/ui/Button";
import { openWithDefaultApp } from "../../../../shared/desktop/download";
import { logLine } from "../../../../shared/lib/log";
import type { FileSource } from "./source";

/** What a failed or unsupported viewer says, in words a person can act on. */
function sentence(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** Opens the file in the computer's default app; the icon turns into a check once it was handed over, and a failure shows its reason beside it. */
export function OpenWithButton({
  source,
  size = 36,
  labeled = false,
}: {
  source: FileSource;
  size?: number;
  labeled?: boolean;
}) {
  const [state, setState] = useState<"idle" | "opening" | "opened">("idle");
  const [error, setError] = useState<string | null>(null);
  const open = async () => {
    setError(null);
    setState("opening");
    try {
      await openWithDefaultApp(source.name, await source.loadBlob());
      setState("opened");
    } catch (err: unknown) {
      setState("idle");
      setError(sentence(err));
      logLine(
        "error",
        `could not open ${source.name} with the default app: ${sentence(err)}`,
        "open_with_failed",
      );
    }
  };
  return (
    <span className="inline-flex items-center gap-1">
      {error ? (
        <span
          role="alert"
          data-selectable
          className="max-w-[16rem] truncate text-[11px] text-error"
          title={error}
        >
          Could not open: {error}
        </span>
      ) : null}
      {labeled ? (
        <Button
          tone="fill"
          size="sm"
          disabled={state === "opening"}
          onClick={() => void open()}
        >
          {state === "opened" ? "Opened" : "Open with default app"}
        </Button>
      ) : (
        <IconButton
          icon={state === "opened" ? "check" : "external"}
          label={
            state === "opened"
              ? "Opened"
              : `Open ${source.name} with the default app`
          }
          size={size}
          iconSize={15}
          disabled={state === "opening"}
          onClick={() => void open()}
          className={
            state === "opened" ? "text-sage-deep" : error ? "text-error" : ""
          }
        />
      )}
    </span>
  );
}

/** A viewer that cannot show its file: the specific reason, and the way out through the default app. Never a blank panel. */
export function ViewerNotice({
  source,
  title,
  detail,
}: {
  source: FileSource;
  title: string;
  detail?: string;
}) {
  return (
    <div
      role="status"
      className="flex h-full flex-col items-center justify-center gap-2 px-6 text-center"
    >
      <p data-selectable className="text-[14px] text-ink">
        {title}
      </p>
      {detail ? (
        <p data-selectable className="max-w-[34rem] text-[12px] text-ink-muted">
          {detail}
        </p>
      ) : null}
      <p className="text-[12px] text-ink-ghost">
        Or download it from the toolbar.
      </p>
      <OpenWithButton source={source} labeled />
    </div>
  );
}

type BoundaryProps = { source: FileSource; what: string; children: ReactNode };

/** Keeps a viewer's failure (a chunk that did not load, a file it could not parse) inside the panel as a specific message with the default-app button. */
export class ViewerBoundary extends Component<
  BoundaryProps,
  { error: unknown }
> {
  state = { error: null as unknown };

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  componentDidCatch(error: unknown) {
    logLine(
      "error",
      `viewer for ${this.props.source.name} failed: ${sentence(error)}`,
      "viewer_failed",
    );
  }

  render() {
    if (this.state.error !== null) {
      return (
        <ViewerNotice
          source={this.props.source}
          title={`Could not show this ${this.props.what}`}
          detail={sentence(this.state.error)}
        />
      );
    }
    return this.props.children;
  }
}
