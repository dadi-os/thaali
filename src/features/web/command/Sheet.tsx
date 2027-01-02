import { useLayoutEffect, useRef, type ReactNode } from "react";
import { motion } from "motion/react";
import { CandidateMark } from "../../../shared/components/LinkMenu/CandidateMark";
import { pressDrag } from "../../../shared/interaction/drag";
import { UNROLL } from "../../../shared/motion";
import { Icon } from "../../../shared/ui/Icon";
import { ANY_PLACEHOLDER, BAR_KINDS, type BarMode } from "./grammar";
import type { BarRow } from "./rows";

/** What the sheet draws of a row: the bar's rows and the `@` menu's candidates both read as this. */
export type SheetRow = Pick<BarRow, "key" | "group" | "mark" | "label" | "at" | "labelMono" | "detail" | "detailPath" | "trail" | "carry">;

/** Everything the sheet draws, as plain data: the same value is drawn under the bar and sent to the view above a running page. */
export type SheetModel = {
  rows: SheetRow[];
  /** The row the cursor is on. */
  active: number;
  /** Keys of rows that arrived after the list was first shown, which settle in with a small motion. */
  fresh: string[];
  /** What to say in place of rows, or null. */
  none: string | null;
  /** What Enter does, in words; null when it does nothing. */
  enter: string | null;
  /** Tab completes the row, and Cmd+Enter opens it beside. */
  hints: { complete: boolean; beside: boolean };
  /** A word on where the list came from when that matters: dadi is being asked, is far, cannot be reached. */
  status: string | null;
  /** dadi is being asked: a line runs across the foot. */
  pending: boolean;
};

/** Props of {@link Sheet}. */
export type SheetProps = {
  model: SheetModel;
  open: boolean;
  /** The id of the listbox, which the field names as what it controls. */
  id: string;
  /** What the list is, for assistive tech. */
  label?: string;
  /** How the sheet hangs: under the bar it belongs to (the default), above a composer, or as the whole of a view of its own. */
  hang?: "under" | "up" | "view";
  /** Where the bar it hangs from is, which sets its edge. */
  place?: "hero" | "dock";
  /** What Enter says for a row; the default is to open. */
  onHover: (index: number) => void;
  onChoose: (index: number, beside: boolean) => void;
  /** The list was scrolled near its end. */
  onNearEnd?: () => void;
};

const Key = ({ children }: { children: ReactNode }) => <kbd className="cmd-kbd">{children}</kbd>;

/** A label with the characters the text matched set in the sage of a match. */
function Marked({ text, at }: { text: string; at: readonly number[] }) {
  if (at.length === 0) {
    return <>{text}</>;
  }
  const hit = new Set(at);
  const runs: Array<{ text: string; hit: boolean }> = [];
  [...text].forEach((char, index) => {
    const last = runs[runs.length - 1];
    if (last !== undefined && last.hit === hit.has(index)) {
      last.text += char;
    } else {
      runs.push({ text: char, hit: hit.has(index) });
    }
  });
  return <>{runs.map((run, index) => (run.hit ? <b key={index}>{run.text}</b> : run.text))}</>;
}

/**
 * The bar's list: rows under quiet headings, one cursor that slides between them, and a foot that says what Enter will do for the row it is on. It is one sheet with the bar it hangs from. The pointer
 * moves the cursor and a press chooses; a row that is a file, a folder or a tab can be dragged onto a composer, where it is a link; the keyboard stays in the field, which is the caller's. It holds no state of its own, so the same sheet is drawn in the page and in the view above a running one.
 */
export function Sheet({ model: given, open, id, label = "Results", hang = "under", place = "hero", onHover, onChoose, onNearEnd }: SheetProps) {
  // A sheet that is closing rolls up with what it held: its rows do not leave before it does.
  const last = useRef(given);
  if (open) {
    last.current = given;
  }
  const model = open ? given : last.current;
  const list = useRef<HTMLDivElement>(null);
  const cursor = useRef<HTMLDivElement>(null);
  const fresh = new Set(model.fresh);
  useLayoutEffect(() => {
    const box = list.current;
    const mark = cursor.current;
    if (box === null || mark === null) {
      return;
    }
    const on = box.querySelector<HTMLElement>("[aria-selected=true]");
    if (on === null) {
      mark.style.opacity = "0";
      return;
    }
    mark.style.opacity = "1";
    mark.style.transform = `translateY(${on.offsetTop}px)`;
    if (model.active === 0) {
      box.scrollTop = 0;
    } else if (on.offsetTop < box.scrollTop) {
      box.scrollTop = on.offsetTop - 6;
    } else if (on.offsetTop + on.offsetHeight > box.scrollTop + box.clientHeight) {
      box.scrollTop = on.offsetTop + on.offsetHeight - box.clientHeight + 6;
    }
  }, [model.active, model.rows, open]);
  const row = model.rows[model.active];
  const body = (
    <>
      <div ref={list} id={id} role="listbox" aria-label={label} className="cmd-list scroll" onScroll={onNearEnd === undefined ? undefined : (event) => event.currentTarget.scrollHeight - event.currentTarget.scrollTop - event.currentTarget.clientHeight < 400 && onNearEnd()}>
        <div ref={cursor} className="cmd-cursor" aria-hidden />
        {model.rows.map((entry, index) => (
          <div key={entry.key} role="presentation">
            {entry.group === model.rows[index - 1]?.group ? null : (
              <p role="presentation" className="cmd-group">
                {entry.group}
              </p>
            )}
            <div
              id={`${id}-${index}`}
              role="option"
              aria-selected={index === model.active}
              data-new={fresh.has(entry.key) ? "" : undefined}
              className="cmd-row"
              onPointerMove={() => (index === model.active ? undefined : onHover(index))}
              onPointerDown={entry.carry === undefined ? undefined : (event) => pressDrag(event, entry.carry!)}
              onMouseDown={(event) => {
                // The field keeps the keyboard. In a view of its own the press is the choice: the view may be put away before a click is made of it.
                event.preventDefault();
                // A double press is one choice: its second half never chooses again.
                if (hang === "view" && event.detail <= 1) {
                  onChoose(index, event.metaKey || event.ctrlKey);
                }
              }}
              onClick={hang === "view" ? undefined : (event) => (event.detail > 1 ? undefined : onChoose(index, event.metaKey || event.ctrlKey))}
            >
              <span className="cmd-row__mark">
                <CandidateMark mark={entry.mark} size={17} />
              </span>
              <span className="cmd-row__label" data-mono={entry.labelMono ? "" : undefined}>
                <Marked text={entry.label} at={entry.at} />
              </span>
              <span className="cmd-row__detail" data-mono={entry.detailPath ? "" : undefined} dir={entry.detailPath ? "rtl" : undefined}>
                <bdi>{entry.detail}</bdi>
              </span>
              {entry.trail === undefined ? null : <span className="cmd-row__trail">{entry.trail}</span>}
            </div>
          </div>
        ))}
        {model.none === null ? null : (
          <p role="status" className="cmd-none">
            {model.none}
          </p>
        )}
      </div>
      <div className="cmd-foot" aria-live="polite">
        <span className="cmd-foot__enter">
          {model.enter === null ? null : (
            <>
              <Key>↵</Key>
              <span>{model.enter}</span>
            </>
          )}
        </span>
        <span className="cmd-foot__hints">
          {model.status !== null ? (
            <span>{model.status}</span>
          ) : row === undefined || (model.enter ?? "").length >= 46 ? null : (
            <>
              {model.hints.complete ? (
                <span>
                  <Key>⇥</Key>complete
                </span>
              ) : null}
              {model.hints.beside ? (
                <span>
                  <Key>⌘↵</Key>beside
                </span>
              ) : null}
            </>
          )}
        </span>
      </div>
    </>
  );
  if (hang === "view") {
    return (
      <motion.div {...UNROLL} className="cmd-sheet" data-view="" data-place={place}>
        {body}
      </motion.div>
    );
  }
  return (
    <div className="cmd-sheet" data-open={open ? "" : undefined} data-up={hang === "up" ? "" : undefined} data-place={place} aria-hidden={open ? undefined : true}>
      {body}
    </div>
  );
}

/** Props of {@link KindSheet}. */
export type KindSheetProps = {
  mode: BarMode;
  open: boolean;
  /** Drawn as the whole of a view of its own above a running page. */
  view?: boolean;
  onPick: (mode: BarMode) => void;
};

/** How wide the kind menu is, in px: the same compact menu under every bar, and the width of the view it is drawn in above a running page. */
export const KINDS_WIDTH = 236;

/** The type selector's choices: anything, or one kind, each with the command that sets it from the keyboard. */
export function KindSheet({ mode, open, view = false, onPick }: KindSheetProps) {
  const options: Array<{ mode: BarMode; icon: "search" | (typeof BAR_KINDS)[number]["icon"]; name: string; verb: string }> = [{ mode: null, icon: "search", name: "Anything", verb: "" }, ...BAR_KINDS.map((info) => ({ mode: info.kind, icon: info.icon, name: info.name, verb: `:${info.verb}` }))];
  const body = options.map((option) => (
    <button key={option.name} type="button" role="menuitemradio" aria-checked={mode === option.mode} tabIndex={-1} data-on={mode === option.mode ? "" : undefined} className="cmd-kind" onMouseDown={(event) => (event.preventDefault(), view ? onPick(option.mode) : undefined)} onClick={view ? undefined : () => onPick(option.mode)}>
      <Icon name={option.icon} size={16} />
      <span>{option.name}</span>
      <span className="cmd-kind__verb">{option.verb}</span>
      <span className="cmd-kind__check">{mode === option.mode ? <Icon name="check" size={13} /> : null}</span>
    </button>
  ));
  if (view) {
    return (
      <motion.div {...UNROLL} role="menu" aria-label="What kind of tab" className="cmd-sheet" data-view="" data-kinds="" style={{ width: KINDS_WIDTH }}>
        {body}
      </motion.div>
    );
  }
  return (
    <div role="menu" aria-label="What kind of tab" aria-hidden={open ? undefined : true} className="cmd-sheet" data-kinds="" data-open={open ? "" : undefined} style={{ width: KINDS_WIDTH }}>
      {body}
    </div>
  );
}

export { ANY_PLACEHOLDER };
