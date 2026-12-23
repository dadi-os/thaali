import type { ReactNode } from "react";
import { Icon, type IconName } from "../../../shared/ui/Icon";
import type { NasWebTab } from "../../../types/nas";
import { fillOf, type TabCardModel } from "../tips";
import { TabMark } from "./rows";

/** A bar that shows how much of something is used or left: a track and a fill, the fill's width the measure. `warn` turns it to the error ink when it is nearly out. */
function Meter({ share, warn = false, label }: { share: number; warn?: boolean; label: string }) {
  return (
    <span className="tab-meter" role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)} data-warn={warn ? "" : undefined}>
      <i style={{ width: `${Math.round(share * 100)}%` }} />
    </span>
  );
}

/** One line of the card: a glyph, its bar when it has one, and its value. */
function Line({ icon, label, value, children }: { icon: IconName; label: string; value: ReactNode; children?: ReactNode }) {
  return (
    <span className="tab-card-line" aria-label={label}>
      <Icon name={icon} size={13} />
      {children ?? <span className="tab-card-grow" />}
      <span className="tab-card-value">{value}</span>
    </span>
  );
}

const keepWords = (left: number): string => {
  const minutes = Math.max(1, Math.round(left / 60_000));
  return minutes < 60 ? `${minutes} min` : `${Math.round(minutes / 60)} h`;
};

/**
 * What a tab's tooltip draws: a header (its mark, title, host), then only what carries information, as small measures and glyphs: loaded or not, memory against the warm budget and the processor
 * when the engine reports them, the countdown as a draining bar (a pinned tab shows a pin instead), when it was last opened, and for a pinned tab that has left its bookmark the bookmark with how to return.
 */
export function TabCard({ tab, card }: { tab: NasWebTab; card: TabCardModel }) {
  const { usage, expiry } = card;
  const state = card.state === "loaded" ? "Loaded" : card.state === "crashed" ? "Crashed" : "Not loaded";
  return (
    <span className="tab-card">
      <span className="tab-card-head">
        <TabMark tab={tab} size={22} />
        <span className="tab-card-title">
          <span className="tab-card-name">{card.title}</span>
          {card.host === "" ? null : <span className="tab-card-host">{card.host}</span>}
        </span>
      </span>
      {card.pinnedTo === undefined ? null : (
        <span className="tab-card-away">
          <Icon name="reply" size={13} />
          <span className="tab-card-title">
            <span className="tab-card-host">Pinned to {card.pinnedTo}</span>
            <span className="tab-card-hint">Double-click to return</span>
          </span>
        </span>
      )}
      <Line icon={card.state === "crashed" ? "alert" : card.state === "loaded" ? "bolt" : "power"} label={state} value={state} />
      {usage === undefined ? null : (
        <Line icon="database" label="Memory" value={`${Math.round(usage.memoryMb)} MB`}>
          <Meter share={fillOf(usage.memoryMb, usage.budgetMb)} warn={usage.memoryMb > usage.budgetMb * 0.85} label="Memory against the budget for one warm tab" />
        </Line>
      )}
      {usage?.cpu === undefined ? null : (
        <Line icon="chart" label="Processor" value={`${Math.round(usage.cpu * 100)}%`}>
          <Meter share={Math.min(1, usage.cpu)} warn={usage.cpu > 0.85} label="Processor" />
        </Line>
      )}
      {card.tier === "pinned" ? (
        <Line icon="pin" label="Pinned: never closes by itself" value="Pinned" />
      ) : expiry === null ? null : (
        <Line icon="clock" label={expiry.kind === "agent" ? "Closes an hour after its last use" : "Closes 36 hours after its last use"} value={expiry.left === 0 ? "Closing" : keepWords(expiry.left)}>
          <Meter share={expiry.share} warn={expiry.share < 0.1} label="Time left" />
        </Line>
      )}
      {card.lastOpened === undefined && card.lastUsed === undefined ? null : <Line icon="eye" label="Last opened" value={card.lastOpened ?? card.lastUsed} />}
      {card.sound === undefined ? null : <Line icon={card.sound === "playing" ? "volume" : "volume-off"} label="Sound" value={card.sound === "playing" ? "Playing" : "Muted"} />}
      {card.helper === undefined ? null : <span className="tab-card-hint">Helper working: {card.helper}</span>}
      {card.owner === undefined ? null : <span className="tab-card-hint">{card.owner}’s tab</span>}
      {card.workspace === undefined ? null : <span className="tab-card-hint">In {card.workspace}</span>}
    </span>
  );
}
