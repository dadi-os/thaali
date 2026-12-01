import { useState, type CSSProperties } from "react";
import type { ActionList } from "../interaction/actions";
import { Icon, type IconName } from "../ui/Icon";
import { AnchoredMenu } from "./AnchoredMenu";

/** Props of {@link MenuSelect}. */
export type MenuSelectProps = {
  /** The choices, each with `selected` on the one shown (and `count` when it narrows to that many); a row's `run` picks it. */
  actions: ActionList;
  /** What the button says: the choice shown. */
  value: string;
  /** The button's accessible name, such as "Show: People". */
  label: string;
  /** A glyph before the words, sage while `narrowed`. */
  icon?: IconName;
  /** A choice other than the default is shown. */
  narrowed?: boolean;
  /** Fold to the glyph and chevron in a narrow window (the words stay the accessible name). */
  folds?: boolean;
  /** The menu's width in px. */
  width?: number;
  style?: CSSProperties;
};

/**
 * The one dropdown select: a button in the search field's shape saying the choice shown, with a chevron, that opens the shared
 * menu of choices under it (a check on the one shown, counts at the ends). Yaad's kinds and the logs' services use it.
 */
export function MenuSelect({ actions, value, label, icon, narrowed = false, folds = false, width = 200, style }: MenuSelectProps) {
  const [anchor, setAnchor] = useState<DOMRect | null>(null);
  return (
    <>
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={anchor !== null}
        aria-label={label}
        className="menu-select ui-trans"
        data-narrowed={narrowed ? "" : undefined}
        data-folds={folds ? "" : undefined}
        style={style}
        onClick={(event) => setAnchor(anchor === null ? event.currentTarget.getBoundingClientRect() : null)}
      >
        {icon === undefined ? null : <Icon name={icon} size={15} />}
        <span className="menu-select__label">{value}</span>
        <Icon name="chevDown" size={13} />
      </button>
      <AnchoredMenu actions={actions} anchor={anchor} onClose={() => setAnchor(null)} width={width} />
    </>
  );
}
