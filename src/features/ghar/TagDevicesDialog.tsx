import { useState } from "react";
import { Dialog } from "../../shared/overlay/Dialog";
import { Button } from "../../shared/ui/Button";
import { TextField } from "../../shared/ui/Field";
import { Icon } from "../../shared/ui/Icon";
import type { GharDevice, GharTag } from "../../types/ghar";
import { CheckRow } from "./checklist";
import { stateLine } from "./model";
import { kindGlyph } from "./Pebble";

/** What the dialog is for: a new tag (with the devices to tick at the start), or more devices for a tag there is. */
export type TagDevicesTarget = { kind: "new"; preselected: string[] } | { kind: "add"; tag: GharTag };

export type TagDevicesDialogProps = {
  open: boolean;
  target: TagDevicesTarget;
  /** The devices to choose from: every device for a new tag, the ones not under the tag when adding. */
  devices: GharDevice[];
  /** The names tags already have, which a new tag cannot take. */
  taken: string[];
  /** Why Ghar refused the last attempt. */
  error: string | null;
  /** Ghar is unreachable: nothing can be sent. */
  disabled: boolean;
  onClose: () => void;
  /** Send it; resolves true when Ghar accepted, which closes the dialog. `name` is the new tag's name, or the tag's own when adding. */
  onSubmit: (name: string, deviceIds: string[]) => Promise<boolean>;
};

/**
 * Choose devices for a tag: a new tag gets a name and at least one device (Ghar keeps no tag without a device), a tag there is
 * gets more of the devices it does not hold yet. It stays open with Ghar's reason when Ghar refuses.
 */
export function TagDevicesDialog({ open, target, devices, taken, error, disabled, onClose, onSubmit }: TagDevicesDialogProps) {
  const [name, setName] = useState("");
  const [chosen, setChosen] = useState<string[]>(target.kind === "new" ? target.preselected : []);
  const [sending, setSending] = useState(false);
  const trimmed = name.trim();
  const clash = target.kind === "new" && taken.some((other) => other.toLowerCase() === trimmed.toLowerCase());
  const ready = !disabled && !sending && chosen.length > 0 && (target.kind === "add" || (trimmed.length > 0 && !clash));
  const submit = async () => {
    setSending(true);
    const accepted = await onSubmit(target.kind === "new" ? trimmed : target.tag.name, chosen);
    setSending(false);
    if (accepted) {
      onClose();
    }
  };
  return (
    <Dialog
      open={open}
      onClose={onClose}
      locked={sending}
      scoped={false}
      width={420}
      title={target.kind === "new" ? "New tag" : `Add to ${target.tag.name}`}
      subtitle={target.kind === "new" ? "A tag groups devices so they switch and dim together." : undefined}
      footer={
        <>
          <span role={error ? "alert" : undefined} data-selectable style={{ flex: 1, minWidth: 0, fontSize: 13, color: "var(--error)" }}>
            {clash ? "A tag has that name" : (error ?? "")}
          </span>
          <Button tone="quiet" size="lg" disabled={sending} onClick={onClose}>
            Cancel
          </Button>
          <Button tone="fill" size="lg" disabled={!ready} onClick={() => void submit()}>
            {target.kind === "new" ? "Create tag" : chosen.length > 1 ? `Add ${chosen.length} devices` : "Add device"}
          </Button>
        </>
      }
    >
      {target.kind === "new" ? <TextField label="Name" value={name} onChange={setName} invalid={clash} autoFocus /> : null}
      {devices.length === 0 ? (
        <span style={{ fontSize: 14, color: "var(--ink-muted)" }}>Every device is already under this tag.</span>
      ) : (
        <div role="group" aria-label="Devices" className="scroll" style={{ display: "flex", flexDirection: "column", maxHeight: 320, margin: "0 -10px" }}>
          {devices.map((device) => (
            <CheckRow
              key={device.id}
              name={device.name}
              note={stateLine(device)}
              mark={<Icon name={kindGlyph(device.kind)} size={16} style={{ color: "var(--ink-muted)" }} />}
              checked={chosen.includes(device.id)}
              onChange={(checked) => setChosen(checked ? [...chosen, device.id] : chosen.filter((id) => id !== device.id))}
            />
          ))}
        </div>
      )}
    </Dialog>
  );
}
