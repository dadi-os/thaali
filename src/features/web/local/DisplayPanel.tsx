import { Button } from "../../../shared/ui/Button";

/** The question a page's screen share request puts to the person: what would be shared, with whom, and a choice. */
export function DisplayPanel({ origin, onAnswer }: { origin: string; onAnswer: (share: boolean) => void }) {
  return (
    <div className="dialog-panel floating" role="dialog" aria-label="Share your screen" style={{ width: 380 }}>
      <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
        <span style={{ fontSize: 17, fontWeight: 600 }}>Share your screen</span>
        <span data-selectable style={{ fontSize: 13, color: "var(--ink-muted)", overflowWrap: "anywhere" }}>
          {origin.replace(/^https?:\/\//, "").replace(/\/$/, "")} wants to see your whole screen, without sound.
        </span>
      </div>
      <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
        <Button tone="quiet" size="md" onClick={() => onAnswer(false)}>
          Not now
        </Button>
        <Button tone="sage" size="md" autoFocus onClick={() => onAnswer(true)}>
          Share screen
        </Button>
      </div>
    </div>
  );
}
