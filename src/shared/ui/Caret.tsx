import { Icon } from "./Icon";

/** Props of {@link Caret}. */
export type CaretProps = {
  /** Where it points: right (closed), down (open, or a descending sort), up (an ascending sort). */
  points: "right" | "down" | "up";
  /** The text beside it, whose x-height centre it is nudged onto (`.caret--<line>` in primitives.css). */
  line: "card" | "row" | "folder" | "head";
  className?: string;
};

const TURN = { right: 0, down: 90, up: -90 } as const;

/**
 * The one caret: a 12 px chevron centred in the box its caller gives it (a text line tall), nudged onto the x-height
 * centre of the text beside it, and turning about its own centre on the fast ease. Disclosures and sortable column heads use it.
 */
export function Caret({ points, line, className = "" }: CaretProps) {
  return (
    <span data-caret aria-hidden className={`caret caret--${line} ${className}`} style={{ rotate: `${TURN[points]}deg` }}>
      <Icon name="chevron" size={12} />
    </span>
  );
}
