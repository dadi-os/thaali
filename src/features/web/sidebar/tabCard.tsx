import type { NasWebTab } from "../../../types/nas";
import type { TabCardModel } from "../tips";
import { TabMark } from "./rows";

/**
 * What a tab's tooltip draws: the header (its mark, title, host) and the lines {@link TabCardModel} lists, label quiet on the left and value on the right. The rule for which lines
 * a tab has is the table on that type; nothing here decides what is shown.
 */
export function TabCard({ tab, card }: { tab: NasWebTab; card: TabCardModel }) {
  return (
    <span className="tab-card">
      <span className="tab-card-head">
        <TabMark tab={tab} size={22} />
        <span className="tab-card-title">
          <span className="tab-card-name">{card.title}</span>
          {card.host === "" ? null : <span className="tab-card-host">{card.host}</span>}
        </span>
      </span>
      {card.lines.map((line) => (
        <span key={line.label} className="tab-card-line" aria-label={line.label}>
          <span className="tab-card-label">{line.label}</span>
          <span className="tab-card-value">{line.value}</span>
        </span>
      ))}
    </span>
  );
}
