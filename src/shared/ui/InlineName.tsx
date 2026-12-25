import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { AnimatePresence, motion, useAnimate } from "motion/react";
import { focusApp } from "../desktop/browser";
import { HINT, NAME_LINE, SHAKE } from "../motion";
import { failureFacts } from "../states/failure";

/** What can take the keyboard back from a field that has gone: a row of a keyboard list, a tree, a button. */
const FOCUSABLE = '[data-nav], [tabindex="0"], button:not(:disabled)';

/** Props of {@link InlineName}. */
export type InlineNameProps = {
  /** The name it starts from: the current name of a rename, or the default of something new ("New folder"). */
  value: string;
  /** The field's accessible name ("File name"). */
  label: string;
  /**
   * Keep the name typed. It gets the trimmed name; a returned promise holds the field (quietly busy) until it settles, and a
   * rejection keeps the field open with its reason under it.
   */
  onSubmit: (name: string) => Promise<unknown> | void;
  /** Leave the old name: Escape, or the name left as it was. Not called for something new, which keeps its default instead. */
  onCancel: () => void;
  /** Create-then-name: Escape, an empty field or the name left as it was keep {@link value} rather than cancel, since the thing already stands there. */
  create?: boolean;
  /** What is chosen as the field opens: all of it, or the name before its extension ("report" of "report.pdf"), as Finder does. */
  select?: "all" | "stem";
  /** A reason the name cannot be kept, said before anything is sent ("There is already a file named …"); null when it can. */
  validate?: (name: string) => string | null;
  /** The type of the text it stands in for (size, weight, line height, tracking), so the name does not move by a pixel when it becomes editable. */
  className?: string;
  maxLength?: number;
  /** Hears each change of the text, for a caller that shows the name elsewhere as it is typed (the sidebar's heading). */
  onType?: (text: string) => void;
  /**
   * Subscribes to presses this document never sees (the native page view of a browser tab), which count as leaving the field;
   * returns the unsubscribe. A press anywhere in the app is already a blur.
   */
  away?: (leave: () => void) => () => void;
  /** Tab completes the text (a path's last folder name): resolves with the longer text, or null to leave it as typed. */
  complete?: (text: string) => Promise<string | null>;
};

/**
 * A name edited where it stands: the label itself becomes editable, with no box, fill or border; the same type in the same
 * place, the name (or its stem) chosen, a caret, and a hairline drawn under the text as the one cue. A press anywhere on the
 * row it sits in places the caret (before the name when left of it, after it otherwise) rather than activating the row.
 * Enter or leaving keeps the name; Escape keeps the old one (or the default of something new). A refused name shakes once,
 * turns the text and its line the error tone, and says why under it; it stays editable until it is right. Its keys and
 * presses stay with it, so the row or tree around it does not navigate, activate or drag.
 */
export function InlineName({ value, label, onSubmit, onCancel, create = false, select = "all", validate, className = "", maxLength = 255, onType, away, complete }: InlineNameProps) {
  const input = useRef<HTMLInputElement>(null);
  const [scope, animate] = useAnimate<HTMLSpanElement>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [place, setPlace] = useState<{ left: number; top: number } | null>(null);
  const [text, setText] = useState(value);
  const settled = useRef(false);
  const latest = useRef<(typed: string | null) => Promise<void>>(async () => undefined);

  // The app's webview takes the keyboard first (a native page view may hold it), then the field on the next frame.
  useEffect(() => {
    let current = true;
    void focusApp()
      .catch(() => undefined)
      .then(() =>
        requestAnimationFrame(() => {
          const field = input.current;
          if (!current || field === null) {
            return;
          }
          field.focus({ preventScroll: true });
          const dot = field.value.lastIndexOf(".");
          field.setSelectionRange(0, select === "stem" && dot > 0 ? dot : field.value.length);
        }),
      );
    const stop = away?.(() => void latest.current(input.current?.value ?? null));
    // The row around the name is part of it while it is editable: a press there places the caret instead of choosing, opening or dragging the row.
    const row = scope.current?.parentElement ?? null;
    const place = (event: PointerEvent) => {
      const field = input.current;
      if (field === null || event.target === field || !(event.target instanceof Node) || !row?.contains(event.target)) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      field.focus({ preventScroll: true });
      const at = event.clientX < field.getBoundingClientRect().left ? 0 : field.value.length;
      field.setSelectionRange(at, at);
    };
    const swallow = (event: Event) => {
      if (event.target !== input.current) {
        event.stopPropagation();
      }
    };
    row?.addEventListener("pointerdown", place, true);
    row?.addEventListener("mousedown", place as EventListener, true);
    row?.addEventListener("click", swallow, true);
    row?.addEventListener("dblclick", swallow, true);
    return () => {
      current = false;
      stop?.();
      row?.removeEventListener("pointerdown", place, true);
      row?.removeEventListener("mousedown", place as EventListener, true);
      row?.removeEventListener("click", swallow, true);
      row?.removeEventListener("dblclick", swallow, true);
    };
    // The field opens once; a new value while it is open is the caller's draft, not a reason to reselect.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useLayoutEffect(() => {
    const box = error === null ? null : input.current?.getBoundingClientRect();
    setPlace(box == null ? null : { left: box.left, top: box.bottom + 6 });
  }, [error]);

  const refuse = (reason: string) => {
    setError(reason);
    if (scope.current !== null) {
      void animate(scope.current, { x: [...SHAKE.x] }, SHAKE.transition);
    }
  };

  const settle = async (typed: string | null) => {
    if (settled.current || busy) {
      return;
    }
    const name = typed?.trim() ?? "";
    const kept = typed === null || name === "" || name === value;
    if (kept && !create) {
      settled.current = true;
      onCancel();
      return;
    }
    const next = kept ? value : name;
    const reason = validate?.(next) ?? null;
    if (reason !== null) {
      refuse(reason);
      return;
    }
    const pending = onSubmit(next);
    if (!(pending instanceof Promise)) {
      settled.current = true;
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await pending;
      settled.current = true;
    } catch (failure) {
      setBusy(false);
      refuse(failureFacts(failure).message);
      requestAnimationFrame(() => input.current?.focus({ preventScroll: true }));
    }
  };

  latest.current = settle;

  // When the field goes, the keyboard goes back to the row or list it stood in (the nearest of its ancestors still on screen that takes focus), not to the page.
  useEffect(() => {
    const chain: HTMLElement[] = [];
    for (let at = scope.current?.parentElement ?? null; at !== null && chain.length < 8; at = at.parentElement) {
      chain.push(at);
    }
    return () => {
      requestAnimationFrame(() => {
        if (document.activeElement !== null && document.activeElement !== document.body) {
          return;
        }
        const kept = chain.filter((at) => at.isConnected);
        const target = kept.find((at) => at.matches(FOCUSABLE)) ?? kept[0]?.querySelector<HTMLElement>(FOCUSABLE);
        target?.focus({ preventScroll: true });
      });
    };
    // The ancestors are read once, as the field opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <span ref={scope} className="relative flex min-w-0 flex-1 items-center self-stretch">
      <input
        ref={input}
        type="text"
        defaultValue={value}
        aria-label={label}
        aria-invalid={error === null ? undefined : true}
        aria-busy={busy || undefined}
        readOnly={busy}
        autoComplete="off"
        autoCapitalize="off"
        autoCorrect="off"
        spellCheck={false}
        maxLength={maxLength}
        data-selectable
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => event.stopPropagation()}
        onDoubleClick={(event) => event.stopPropagation()}
        onDragStart={(event) => event.preventDefault()}
        onChange={(event) => {
          setError(null);
          setText(event.currentTarget.value);
          onType?.(event.currentTarget.value);
        }}
        onBlur={(event) => {
          // The window losing focus (another app, a native view) is not leaving the field: it settles on a real move away.
          if (document.hasFocus()) {
            void settle(event.currentTarget.value);
          }
        }}
        onKeyDown={(event) => {
          event.stopPropagation();
          if (event.key === "Tab" && complete !== undefined && !event.shiftKey) {
            event.preventDefault();
            const field = event.currentTarget;
            void complete(field.value).then((longer) => {
              if (longer !== null && longer !== field.value && field.isConnected) {
                field.value = longer;
                field.setSelectionRange(longer.length, longer.length);
                setError(null);
                setText(longer);
                onType?.(longer);
              }
            });
          } else if (event.key === "Enter") {
            event.preventDefault();
            void settle(event.currentTarget.value);
          } else if (event.key === "Escape") {
            event.preventDefault();
            void settle(null);
          }
        }}
        className={`inline-name min-w-0 flex-1 border-0 bg-transparent p-0 outline-none ${busy ? "dot-pulse" : ""} ${className}`}
      />
      {/* The one cue that the name is editable: its own underline, drawn under exactly the typed text (a transparent copy in the same type). */}
      <span aria-hidden className={`pointer-events-none absolute inset-y-0 left-0 flex max-w-full items-center overflow-x-clip whitespace-pre text-transparent ${className}`}>
        <motion.span {...NAME_LINE} className={`inline-name-line origin-left ${error === null ? "" : "inline-name-line--error"}`}>
          {text === "" ? "\u00a0" : text}
        </motion.span>
      </span>
      {createPortal(
        <AnimatePresence>
          {error !== null && place !== null ? (
            <motion.div key="why" role="alert" {...HINT} className="tooltip-bubble pointer-events-none fixed" style={{ left: place.left, top: place.top, zIndex: "var(--z-tooltip)", color: "var(--error)" }}>
              {error}
            </motion.div>
          ) : null}
        </AnimatePresence>,
        document.body,
      )}
    </span>
  );
}
