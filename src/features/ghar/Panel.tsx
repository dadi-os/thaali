import type { ReactNode } from "react";
import { Card } from "../../shared/ui/Card";
import { IconButton } from "../../shared/ui/Button";
import { Truncate } from "../../shared/ui/Truncate";

/** Props of {@link GharPanel}. */
export type GharPanelProps = {
  title: string;
  subtitle?: string;
  width: number;
  /** Work is in flight: the panel cannot be closed yet. */
  locked?: boolean;
  /** Puts the panel away; left out when the footer's own button is the way out. */
  onClose?: () => void;
  children: ReactNode;
  /** The last row, usually the buttons. */
  footer?: ReactNode;
};

/**
 * A side panel of the Ghar page, in the slot the device inspector uses (beside the list, a drawer when the page is narrow):
 * adding a device and choosing a tag's devices happen here, beside the house, instead of in a dialog over it.
 */
export function GharPanel({ title, subtitle, width, locked = false, onClose, children, footer }: GharPanelProps) {
  return (
    <Card role="region" aria-label={title} style={{ width, flex: "none", background: "var(--glass-solid)", minHeight: 0, maxWidth: "100%" }}>
      <div style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: "18px 18px 12px", flex: "none" }}>
        <div style={{ display: "flex", flexDirection: "column", flex: 1, minWidth: 0, gap: 4 }}>
          <Truncate text={title} style={{ fontSize: 20, fontWeight: 600, letterSpacing: "-0.015em" }} />
          {subtitle === undefined ? null : <span style={{ fontSize: 13, color: "var(--ink-muted)" }}>{subtitle}</span>}
        </div>
        {onClose === undefined ? null : <IconButton icon="close" label="Close" disabled={locked} onClick={onClose} />}
      </div>
      <div className="scroll" style={{ flex: 1, minHeight: 0, padding: "0 18px 18px", display: "flex", flexDirection: "column", gap: 14 }}>
        {children}
      </div>
      {footer === undefined ? null : <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "12px 18px 18px", borderTop: "1px solid var(--rule)", flex: "none" }}>{footer}</div>}
    </Card>
  );
}
