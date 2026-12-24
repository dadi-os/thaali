import { useState } from "react";
import type { OverlayPrompt } from "../desktop/overlay";
import { Button } from "../ui/Button";
import { Icon } from "../ui/Icon";
import { Clamp } from "../ui/Truncate";

/** The card's width, in px: the three answers of the login offer fit on one row. */
const WIDTH = 320;

/**
 * The card of a question asked in place: the question, a line to edit when it has one, then its answers. It has no close button: it is answered, or goes by
 * itself. Drawn in the app, or in an overlay view above a page.
 */
export function PromptCard({ prompt, onPress, onSubmit }: { prompt: OverlayPrompt; onPress: (index: number) => void; onSubmit: (value: string) => void }) {
  const [draft, setDraft] = useState(prompt.edit?.value ?? "");
  const edit = prompt.edit;
  return (
    <div className="floating" style={{ width: WIDTH, padding: 12, gap: 10, borderRadius: 16 }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 10 }}>
        <span style={{ width: 24, height: 24, borderRadius: 8, display: "flex", alignItems: "center", justifyContent: "center", background: "var(--sage-fill)", color: "var(--sage-text)", flex: "none" }}>
          <Icon name={prompt.module === "chaavi" ? "key" : edit === null ? "shield" : "thumbtack"} size={14} />
        </span>
        <div style={{ flex: 1, minWidth: 0 }}>
          <p style={{ margin: 0, fontSize: 14, fontWeight: 600, lineHeight: "24px", overflowWrap: "anywhere" }}>{prompt.title}</p>
          {prompt.body === null ? null : <Clamp text={prompt.body} lines={2} style={{ fontSize: 13, lineHeight: "17px", color: "var(--ink-muted)" }} />}
        </div>
      </div>
      {edit === null ? null : (
        <form
          style={{ display: "flex", flexDirection: "column", gap: 6 }}
          onSubmit={(event) => {
            event.preventDefault();
            onSubmit(draft);
          }}
        >
          <input
            value={draft}
            autoFocus
            aria-label={prompt.title}
            aria-invalid={edit.error === null ? undefined : true}
            spellCheck={false}
            autoCapitalize="off"
            autoCorrect="off"
            onChange={(event) => setDraft(event.target.value)}
            style={{ width: "100%", height: 32, padding: "0 12px", borderRadius: 16, fontSize: 13, background: "var(--bone)", border: "1px solid var(--rule)", outline: "none" }}
          />
          {edit.error === null ? null : (
            <span role="alert" style={{ fontSize: 12, color: "var(--error)" }}>
              {edit.error}
            </span>
          )}
          <div style={{ display: "flex", justifyContent: "flex-end" }}>
            <Button type="submit" size="sm" pill>
              {edit.confirmLabel}
            </Button>
          </div>
        </form>
      )}
      {prompt.actions.length === 0 ? null : (
        <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "flex-end", gap: 6 }}>
          {prompt.actions.map((action, index) => (
            <Button key={action.label} size="sm" pill tone={action.fill === true ? "sage" : "quiet"} onClick={() => onPress(index)}>
              {action.label}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
}
